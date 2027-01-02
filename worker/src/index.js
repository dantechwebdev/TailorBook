// TailorBook Tailor Studio pilot Worker.
//
// Plain JavaScript ESM, no dependencies. Runs on Cloudflare Workers with:
//   - env.AI          Workers AI binding
//   - env.STUDIO_KV   KV namespace for daily usage counters
//   - env.PILOT_TOKENS secret: "token1:reginald,token2:tailorId2"
//   - device auto-connect passes (POST /v1/register, see deviceAuth.js);
//     env.REVOKED_DEVICES optionally lists revoked deviceIds
//
// Model: @cf/black-forest-labs/flux-2-klein-4b
// Verified against Cloudflare docs: multipart form input is required even
// for text-only prompts, reference images are binary input_image_0..3
// (max 4, each smaller than 512x512), prompt/width/height/seed/guidance
// are supported, steps are fixed at 4, and the output is
// { image: "<base64 string>" }. Binary/other shapes are handled
// defensively in extractImage() below.

import { nigerianPromptHardening } from './nigerianStyles.js';
import { refineBrief, bumpMetric, colourRolesText, placementFragments, PLACEMENT_ZONES, PLACEMENT_MOTIFS } from './refiner.js';
import {
  STYLE_TAXONOMY, FABRIC_TAXONOMY, NATIVE_STYLE_TAXONOMY,
  MODERN_STYLE_TAXONOMY, SHARED_STYLE_TAXONOMY,
  ensureSchema, createDesign, getDesign,
  listDesigns, setDesignStatus, updateDesign, matchReference,
  recordFeedback, applyReferencePriority, getImage,
} from './gallery.js';
import { ADMIN_HTML } from './adminPage.js';
import { CONSOLE_HTML } from './consolePage.js';
import { ConsoleError, handleConsoleApi } from './console.js';
import {
  handleAnnouncementRoutes, isAnnouncementPath,
} from './announcements.js';
import {
  DeviceAuthError, authenticateDevice, clientIpFromRequest, registerDevice,
} from './deviceAuth.js';
import {
  CloudError, cloudDb, googleOnlyPilot, handleCloud, incrementCounter, isCloudPath,
  linkDeviceToAccount, listFlags, optionalAccountId,
} from './cloud.js';

export {
  parseRevokedDevices, isDeviceRevoked, revokeDevice, validateDeviceId,
} from './deviceAuth.js';

export const MODEL_ID = '@cf/black-forest-labs/flux-2-klein-4b';
export const SERVICE_NAME = 'tailorbook-studio';

export const DEFAULT_GLOBAL_DAILY_CAP = 80;
export const DEFAULT_PER_TAILOR_DAILY_CAP = 24;

const GUIDANCE = '3.5';
const USAGE_TTL_SECONDS = 2 * 24 * 60 * 60; // ~2 days
const MAX_BODY_BYTES = 9_000_000;
const MAX_IMAGE_BYTES = Math.floor(1.5 * 1024 * 1024); // ~1.5 MB decoded
const MAX_REFERENCE_IMAGES = 4;
const MAX_TOTAL_INPUT_IMAGES = 4;
const DEFAULT_ASPECT_RATIO = '3:4';
const DEFAULT_COUNT = 4;

export const ASPECT_RATIOS = {
  '3:4': { width: 768, height: 1024 },
  '1:1': { width: 1024, height: 1024 },
  '4:3': { width: 1024, height: 768 },
  '9:16': { width: 576, height: 1024 },
  '16:9': { width: 1024, height: 576 },
};

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MIME_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

// Brief fields the app may send, with per-field length caps.
const BRIEF_FIELDS = [
  ['outfitType', 'Garment / outfit type', 500],
  ['style', 'Style', 500],
  ['fabric', 'Fabric', 500],
  ['colour', 'Colour', 500],
  ['occasion', 'Occasion', 500],
  ['styleMode', 'Style mode', 500],
  ['fitLanguage', 'Fit', 500],
  ['notes', 'Tailor notes', 1000],
];

// Customer-identifying fields must never reach the image provider.
const PII_FIELDS = new Set([
  'customername',
  'name',
  'phone',
  'whatsappphone',
  'email',
  'address',
]);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

class HttpError extends Error {
  constructor(status, error, message, extra = {}) {
    super(message);
    this.status = status;
    this.error = error;
    this.extra = extra;
  }
}

function validationError(message) {
  return new HttpError(400, 'validation', message);
}

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

function errorResponse(err) {
  if (err instanceof HttpError || err instanceof DeviceAuthError || err instanceof CloudError || err instanceof ConsoleError) {
    return jsonResponse(err.status, {
      error: err.error,
      message: err.message,
      ...err.extra,
    });
  }
  return jsonResponse(500, {
    error: 'server_error',
    message: 'Unexpected server error.',
  });
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

/**
 * Parse env.PILOT_TOKENS ("token1:reginald,token2:tailorId2") into a list
 * of { token, tailorId }. Malformed entries are ignored. The tailorId is
 * taken after the last colon so tokens may themselves contain colons.
 */
export function parsePilotTokens(raw) {
  if (typeof raw !== 'string') return [];
  const entries = [];
  for (const part of raw.split(',')) {
    const entry = part.trim();
    if (!entry) continue;
    const sep = entry.lastIndexOf(':');
    if (sep <= 0 || sep === entry.length - 1) continue;
    const token = entry.slice(0, sep).trim();
    const tailorId = entry.slice(sep + 1).trim();
    if (token && tailorId) entries.push({ token, tailorId });
  }
  return entries;
}

// Timing-safe-ish comparison: always scans the full length of both strings
// and folds the length difference into the result instead of returning early.
export function timingSafeEqual(a, b) {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i += 1) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

/** Returns the tailorId for a valid Bearer token, or null. */
export function authenticate(request, env) {
  const header = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return null;
  const presented = match[1].trim();
  if (!presented) return null;

  let tailorId = null;
  // Compare against every configured token; do not stop at the first match.
  for (const entry of parsePilotTokens(env?.PILOT_TOKENS)) {
    if (timingSafeEqual(presented, entry.token)) {
      tailorId = entry.tailorId;
    }
  }
  return tailorId;
}

// Pilot tokens (existing installs) resolve synchronously; device passes
// from POST /v1/register resolve via KV. Both return the tailorId that
// caps/feedback are keyed by ("device:<deviceId>" for auto-connect).
async function requireAuth(request, env) {
  const pilotTailorId = authenticate(request, env);
  if (pilotTailorId) return pilotTailorId;
  const device = await authenticateDevice(request, env);
  if (device) return device.tailorId;
  throw new HttpError(
    401,
    'unauthorized',
    'A valid Studio pass is required. Register the device (POST /v1/register) ' +
      'or send a pilot token as: Authorization: Bearer <pass>.',
  );
}

// ---------------------------------------------------------------------------
// Caps / credits (KV daily counters, UTC day)
// ---------------------------------------------------------------------------

function parseCap(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function capsFromEnv(env) {
  return {
    globalCap: parseCap(env?.GLOBAL_DAILY_CAP, DEFAULT_GLOBAL_DAILY_CAP),
    perTailorCap: parseCap(
      env?.PER_TAILOR_DAILY_CAP,
      DEFAULT_PER_TAILOR_DAILY_CAP,
    ),
  };
}

export function utcDateKey(now = new Date()) {
  return now.toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
}

export function nextUtcMidnight(now = new Date()) {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  );
}

export function usageKeys(tailorId, now = new Date()) {
  const day = utcDateKey(now);
  return {
    global: `usage:${day}:global`,
    tailor: `usage:${day}:${tailorId}`,
  };
}

function parseUsage(value) {
  const n = Number.parseInt(value, 10);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

export function creditsObject({ tailorId, usedToday, globalUsedToday, env, now }) {
  const { globalCap, perTailorCap } = capsFromEnv(env);
  return {
    tailorId,
    usedToday,
    perTailorCap,
    remainingToday: Math.max(0, perTailorCap - usedToday),
    globalUsedToday,
    globalCap,
    globalRemainingToday: Math.max(0, globalCap - globalUsedToday),
    resetsAt: nextUtcMidnight(now).toISOString(),
  };
}

function requireKv(env) {
  if (!env?.STUDIO_KV || typeof env.STUDIO_KV.get !== 'function') {
    throw new HttpError(
      500,
      'server_error',
      'Usage storage (STUDIO_KV) is not configured on this Worker.',
    );
  }
  return env.STUDIO_KV;
}

async function readUsage(env, tailorId, now) {
  const kv = requireKv(env);
  const keys = usageKeys(tailorId, now);
  const [tailorValue, globalValue] = await Promise.all([
    kv.get(keys.tailor),
    kv.get(keys.global),
  ]);
  return {
    keys,
    usedToday: parseUsage(tailorValue),
    globalUsedToday: parseUsage(globalValue),
  };
}

// Charge only for images that were actually generated successfully.
// KV is eventually consistent, so concurrent requests can briefly read
// stale counters; the caps are pilot guardrails, not hard billing limits.
async function chargeUsage(env, keys, usedToday, globalUsedToday, amount) {
  if (amount <= 0) return;
  const kv = requireKv(env);
  await Promise.all([
    kv.put(keys.tailor, String(usedToday + amount), {
      expirationTtl: USAGE_TTL_SECONDS,
    }),
    kv.put(keys.global, String(globalUsedToday + amount), {
      expirationTtl: USAGE_TTL_SECONDS,
    }),
  ]);
}

// ---------------------------------------------------------------------------
// Prompt building (server-side, structured)
// ---------------------------------------------------------------------------

function cleanText(value) {
  return value.replace(/\s+/g, ' ').trim();
}

const PRESENTATION =
  'Presentation: invisible ghost mannequin product photography, the garment ' +
  'holds its worn shape with nobody inside it, front view, centred in frame, ' +
  'the complete garment fully visible from neckline to hem with breathing room ' +
  'around it, plain light background, soft even lighting, realistic ' +
  'fabric drape, seams and construction detail. ' +
  'Absolutely no person, no head, no face, no neck, no arms, no hands, no legs, ' +
  'no feet, no skin, no visible mannequin parts, no hanger. ' +
  'No text, no watermark, no logos, no brand marks, no sewing pattern, ' +
  'no flat pattern pieces, no measurement markings. ' +
  'This is a visual design concept sample for discussion, not a sewing pattern.';

/**
 * Build the structured generation prompt from a validated brief.
 * options: { editInstruction, hasParentImage, referenceRoles: [] }
 */
export function buildPrompt(brief = {}, options = {}) {
  const {
    editInstruction, hasParentImage = false, referenceRoles = [],
    refinedFragment = '', referenceNotes = '',
  } = options;
  const parts = [];

  // Nigerian style glossary hardening (Western Shirt/Trouser/Suit exempt
  // unless the brief explicitly signals Nigerian styling). Applied to
  // iteration too, so edits cannot drift into a Western silhouette.
  const hardening = nigerianPromptHardening(brief, editInstruction || '');
  const hardeningText = hardening.fragments.length
    ? `Garment construction: ${hardening.fragments.join('; ')}.`
    : '';
  const negativeText = hardening.negatives.length
    ? `Avoid: ${[...new Set(hardening.negatives)].join('; ')}.`
    : '';

  if (editInstruction && (hasParentImage || referenceRoles.length > 0)) {
    const instruction = cleanText(editInstruction).replace(/\.+$/, '');
    parts.push(
      `Edit the reference design sample: ${instruction}. ` +
        'Change only this; keep fabric pattern, colours, silhouette and all other details identical.',
    );
    if (refinedFragment) parts.push(refinedFragment);
    else {
      if (hardeningText) parts.push(hardeningText);
      if (negativeText) parts.push(negativeText);
    }
  } else {
    parts.push('Tailoring design concept sample.');
    for (const [field, label] of BRIEF_FIELDS) {
      const value = brief?.[field];
      if (typeof value === 'string' && value.trim()) {
        parts.push(`${label}: ${cleanText(value)}.`);
      }
    }
    const colours=colourRolesText(brief?.colours); if(colours) parts.push(`Colour roles: ${colours}.`);
    for(const f of placementFragments(brief?.placements)) parts.push(`Design placement: ${f}.`);
    if (refinedFragment) parts.push(refinedFragment);
    else {
      if (hardeningText) parts.push(hardeningText);
      if (negativeText) parts.push(negativeText);
    }
    if (editInstruction) {
      parts.push(`Requested change: ${cleanText(editInstruction)}.`);
    }
  }

  if (referenceRoles.length > 0) {
    const roleText = referenceRoles
      .map((role, i) => {
        const index = i + (hasParentImage ? 1 : 0);
        if (role === 'fabric') return `image ${index} shows the fabric pattern and colours to use`;
        if (role === 'style-reference') return `image ${index} is a Nigerian style reference: follow its construction and silhouette, change fabric pattern, colours and details per the brief, do not reproduce the exact design`;
        return `image ${index} shows the outfit style and silhouette to follow`;
      })
      .join('; ');
    parts.push(`Reference images: ${roleText}.`);
  }

  if (referenceNotes) {
    parts.push(`Reference construction notes: ${cleanText(referenceNotes).slice(0, 400)}.`);
  }
  parts.push(PRESENTATION);
  return parts.join(' ');
}

// ---------------------------------------------------------------------------
// Request validation
// ---------------------------------------------------------------------------

function rejectPiiFields(obj, where) {
  if (!obj || typeof obj !== 'object') return;
  for (const key of Object.keys(obj)) {
    if (PII_FIELDS.has(key.toLowerCase())) {
      throw validationError(
        `Field "${key}" must not be sent in ${where}; customer details are not accepted by Tailor Studio.`,
      );
    }
  }
}

function validateBrief(brief, { required }) {
  if (brief === undefined || brief === null) {
    if (required) throw validationError('A brief object is required.');
    return {};
  }
  if (typeof brief !== 'object' || Array.isArray(brief)) {
    throw validationError('brief must be an object.');
  }
  rejectPiiFields(brief, 'brief');

  const cleaned = {};
  for (const [field, , maxLength] of BRIEF_FIELDS) {
    const value = brief[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string') {
      throw validationError(`brief.${field} must be a string.`);
    }
    if (value.length > maxLength) {
      throw validationError(
        `brief.${field} must be at most ${maxLength} characters.`,
      );
    }
    if (value.trim()) cleaned[field] = value.trim();
  }
  if (brief.colours !== undefined) {
    if (!brief.colours || typeof brief.colours!=='object' || Array.isArray(brief.colours)) throw validationError('brief.colours must be an object.');
    rejectPiiFields(brief.colours,'brief.colours');
    cleaned.colours={};
    for(const role of ['main','accent','extra']){const v=brief.colours[role]; if(v===undefined||v===null)continue; if(typeof v!=='string'||v.length>80) throw validationError(`brief.colours.${role} must be a short colour name.`); if(v.trim()) cleaned.colours[role]=v.trim();}
    if(!Object.keys(cleaned.colours).length) delete cleaned.colours;
  }
  if (brief.placements !== undefined) {
    if(!Array.isArray(brief.placements)||brief.placements.length>3) throw validationError('brief.placements must be a list of at most 3 design placements.');
    cleaned.placements=brief.placements.map((pl,i)=>{
      if(!pl||typeof pl!=='object') throw validationError(`brief.placements[${i}] must be an object.`);
      rejectPiiFields(pl,'brief.placements');
      const zone=PLACEMENT_ZONES.find(z=>z.toLowerCase()===String(pl.zone||'').toLowerCase());
      const motif=PLACEMENT_MOTIFS.find(m=>m.toLowerCase()===String(pl.motif||'').toLowerCase());
      if(!zone||!motif) throw validationError(`brief.placements[${i}] needs a known zone and motif.`);
      const intensity=['subtle','balanced','bold'].includes(pl.intensity)?pl.intensity:'balanced';
      return {zone,motif,intensity};
    });
    if(!cleaned.placements.length) delete cleaned.placements;
  }
  if (brief.entryMode==='job'||brief.entryMode==='free') cleaned.entryMode=brief.entryMode;
  return cleaned;
}

function stripDataUri(base64) {
  const match = /^data:[^;,]+;base64,(.*)$/s.exec(base64.trim());
  return (match ? match[1] : base64).replace(/\s+/g, '');
}

function decodeBase64(base64, label) {
  const cleaned = stripDataUri(base64);
  if (!cleaned || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    throw validationError(`${label}.base64 is not valid base64.`);
  }
  // Decoded size estimate before decoding: 3 bytes per 4 chars, minus padding.
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  const estimatedBytes = Math.floor((cleaned.length * 3) / 4) - padding;
  if (estimatedBytes > MAX_IMAGE_BYTES) {
    throw validationError(
      `${label} is too large; each image must be at most about 1.5 MB. Resize reference images below 512x512 before sending.`,
    );
  }
  let binary;
  try {
    binary = atob(cleaned);
  } catch {
    throw validationError(`${label}.base64 is not valid base64.`);
  }
  if (binary.length > MAX_IMAGE_BYTES) {
    throw validationError(
      `${label} is too large; each image must be at most about 1.5 MB.`,
    );
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function validateImage(image, label, { withRole = false } = {}) {
  if (!image || typeof image !== 'object' || Array.isArray(image)) {
    throw validationError(`${label} must be an object with base64 and mimeType.`);
  }
  if (typeof image.base64 !== 'string' || !image.base64.trim()) {
    throw validationError(`${label}.base64 is required.`);
  }
  if (!ALLOWED_MIME_TYPES.has(image.mimeType)) {
    throw validationError(
      `${label}.mimeType must be one of image/jpeg, image/png, image/webp.`,
    );
  }
  let role;
  if (withRole) {
    role = image.role === undefined ? 'outfit' : image.role;
    if (role !== 'outfit' && role !== 'fabric') {
      throw validationError(`${label}.role must be "outfit" or "fabric".`);
    }
  }
  const bytes = decodeBase64(image.base64, label);
  return { bytes, mimeType: image.mimeType, role };
}

/**
 * Validate a POST /v1/design body. Returns the normalized request:
 * { brief, editInstruction, count, aspectRatio, dimensions, inputImages }
 * where inputImages is parent-first, then references, capped at 4 total.
 */
export function validateDesignBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw validationError('Request body must be a JSON object.');
  }
  rejectPiiFields(body, 'the request body');

  let editInstruction;
  if (body.editInstruction !== undefined && body.editInstruction !== null) {
    if (typeof body.editInstruction !== 'string') {
      throw validationError('editInstruction must be a string.');
    }
    if (body.editInstruction.length > 1000) {
      throw validationError('editInstruction must be at most 1000 characters.');
    }
    if (body.editInstruction.trim()) {
      editInstruction = body.editInstruction.trim();
    }
  }

  const hasParent = body.parentImage !== undefined && body.parentImage !== null;
  const brief = validateBrief(body.brief, {
    required: !(hasParent && editInstruction),
  });
  if (
    Object.keys(brief).length === 0 &&
    !editInstruction &&
    !hasParent &&
    !(Array.isArray(body.referenceImages) && body.referenceImages.length > 0)
  ) {
    throw validationError(
      'Describe the design in brief (for example outfitType, fabric, colour), or send a parentImage with an editInstruction.',
    );
  }

  let count = DEFAULT_COUNT;
  if (body.count !== undefined && body.count !== null) {
    if (!Number.isInteger(body.count) || body.count < 1 || body.count > 4) {
      throw validationError('count must be an integer between 1 and 4.');
    }
    count = body.count;
  }

  const aspectRatio =
    body.aspectRatio === undefined || body.aspectRatio === null
      ? DEFAULT_ASPECT_RATIO
      : body.aspectRatio;
  if (!Object.prototype.hasOwnProperty.call(ASPECT_RATIOS, aspectRatio)) {
    throw validationError(
      `aspectRatio must be one of ${Object.keys(ASPECT_RATIOS).join(', ')}.`,
    );
  }

  const inputImages = [];
  let parentImage = null;
  if (hasParent) {
    parentImage = validateImage(body.parentImage, 'parentImage');
    parentImage.role = 'parent';
    inputImages.push(parentImage);
  }

  const referenceRoles = [];
  if (body.referenceImages !== undefined && body.referenceImages !== null) {
    if (!Array.isArray(body.referenceImages)) {
      throw validationError('referenceImages must be an array.');
    }
    if (body.referenceImages.length > MAX_REFERENCE_IMAGES) {
      throw validationError(
        `referenceImages must contain at most ${MAX_REFERENCE_IMAGES} images.`,
      );
    }
    body.referenceImages.forEach((image, i) => {
      const validated = validateImage(image, `referenceImages[${i}]`, {
        withRole: true,
      });
      // Parent image is input_image_0; references follow, max 4 total.
      if (inputImages.length < MAX_TOTAL_INPUT_IMAGES) {
        inputImages.push(validated);
        referenceRoles.push(validated.role);
      }
    });
  }

  return {
    brief,
    editInstruction,
    count,
    aspectRatio,
    dimensions: ASPECT_RATIOS[aspectRatio],
    inputImages,
    hasParentImage: Boolean(parentImage),
    referenceRoles,
  };
}

// ---------------------------------------------------------------------------
// Image generation
// ---------------------------------------------------------------------------

function sniffMimeType(bytes) {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return 'image/webp';
  }
  return 'image/png';
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function imageFromBase64(base64) {
  const cleaned = stripDataUri(base64);
  if (!cleaned || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) return null;
  let mimeType = 'image/png';
  try {
    const head = atob(cleaned.slice(0, 64));
    const bytes = new Uint8Array(head.length);
    for (let i = 0; i < head.length; i += 1) bytes[i] = head.charCodeAt(i);
    mimeType = sniffMimeType(bytes);
  } catch {
    return null;
  }
  return { base64: cleaned, mimeType };
}

async function imageFromBinary(value) {
  let bytes = null;
  if (value instanceof Uint8Array) {
    bytes = value;
  } else if (value instanceof ArrayBuffer) {
    bytes = new Uint8Array(value);
  } else if (typeof Blob !== 'undefined' && value instanceof Blob) {
    bytes = new Uint8Array(await value.arrayBuffer());
  } else if (
    value &&
    typeof value === 'object' &&
    typeof value.getReader === 'function'
  ) {
    bytes = new Uint8Array(await new Response(value).arrayBuffer());
  }
  if (!bytes || bytes.length === 0) return null;
  return { base64: bytesToBase64(bytes), mimeType: sniffMimeType(bytes) };
}

/**
 * Normalize a Workers AI result into { base64, mimeType }, or null.
 * Documented shape for this model is { image: "<base64>" }; binary and
 * REST-envelope shapes are accepted defensively.
 */
export async function extractImage(result) {
  if (!result) return null;
  if (typeof result === 'string') return imageFromBase64(result);

  const candidate =
    result.image !== undefined
      ? result.image
      : result.result && typeof result.result === 'object'
        ? result.result.image
        : undefined;

  if (typeof candidate === 'string') return imageFromBase64(candidate);
  if (candidate !== undefined && candidate !== null) {
    return imageFromBinary(candidate);
  }
  return imageFromBinary(result);
}

function randomSeedBase() {
  try {
    const values = new Uint32Array(1);
    crypto.getRandomValues(values);
    return values[0] % 2147483647;
  } catch {
    return Math.floor(Math.random() * 2147483647);
  }
}

export function seedForIndex(baseSeed, index) {
  return (baseSeed + index * 7919) % 2147483647;
}

/**
 * Build the multipart payload for one generation. A fresh FormData (and
 * serialized stream) is needed per call because the body stream is
 * consumed by env.AI.run.
 */
export function buildMultipart({ prompt, dimensions, inputImages, seed }) {
  const form = new FormData();
  form.append('prompt', prompt);
  form.append('width', String(dimensions.width));
  form.append('height', String(dimensions.height));
  form.append('seed', String(seed));
  form.append('guidance', GUIDANCE);
  inputImages.forEach((image, i) => {
    const blob = new Blob([image.bytes], { type: image.mimeType });
    const extension = MIME_EXTENSIONS[image.mimeType] || 'png';
    form.append(`input_image_${i}`, blob, `input_image_${i}.${extension}`);
  });
  // FormData does not expose its serialized body or boundary; passing it
  // through a Response serializes it and generates the Content-Type header
  // (with boundary) that Workers AI needs to parse the multipart fields.
  const serialized = new Response(form);
  return {
    body: serialized.body,
    contentType: serialized.headers.get('content-type'),
  };
}

async function generateOne(env, { prompt, dimensions, inputImages, seed }) {
  if (!env?.AI || typeof env.AI.run !== 'function') {
    throw new Error('Workers AI binding (AI) is not configured.');
  }
  const multipart = buildMultipart({ prompt, dimensions, inputImages, seed });
  const result = await env.AI.run(MODEL_ID, { multipart });
  const image = await extractImage(result);
  if (!image) {
    throw new Error('Image provider returned no usable image.');
  }
  return image;
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

export function handleHealth(env = {}) {
  // Presence booleans only — never secret values.
  return jsonResponse(200, {
    ok: true, service: SERVICE_NAME, model: MODEL_ID,
    cloud: {
      dbBound: Boolean(cloudDb(env)),
      authConfigured: typeof env?.AUTH_SECRET === 'string'
        && env.AUTH_SECRET.length >= 32,
      googleConfigured: Boolean(env?.GOOGLE_CLIENT_ID),
      emailConfigured: Boolean(env?.RESEND_API_KEY),
      googleOnlyPilot: googleOnlyPilot(env),
    },
  });
}

export async function handleCredits(request, env, now = new Date()) {
  const tailorId = await requireAuth(request, env);
  const { usedToday, globalUsedToday } = await readUsage(env, tailorId, now);
  return jsonResponse(
    200,
    creditsObject({ tailorId, usedToday, globalUsedToday, env, now }),
  );
}

// POST /v1/register { deviceId, appVersion } -> 201 { pass, deviceId,
// tailorId, credits }. The pass is shown once; only its SHA-256 hash is
// stored. Re-registering the same deviceId rotates the pass.
export async function handleRegister(request, env, now = new Date()) {
  const body = await readJsonBody(request);
  // If the app is signed in, it sends the account access token here and
  // the Studio device pass is linked to that account (devices.account_id
  // + KV mirror). Anonymous registration is unchanged.
  const accountId = await optionalAccountId(request, env, now);
  const registered = await registerDevice({
    env,
    body,
    ip: clientIpFromRequest(request),
    now,
    accountId,
  });
  if (registered.accountId) {
    await linkDeviceToAccount(env, {
      deviceId: registered.deviceId,
      accountId: registered.accountId,
      appVersion: typeof body.appVersion === 'string' ? body.appVersion : null,
      now,
    }).catch(() => {}); // link is best effort; the pass must still issue
  }
  const { usedToday, globalUsedToday } = await readUsage(
    env,
    registered.tailorId,
    now,
  );
  return jsonResponse(201, {
    pass: registered.pass,
    deviceId: registered.deviceId,
    tailorId: registered.tailorId,
    accountId: registered.accountId,
    credits: creditsObject({
      tailorId: registered.tailorId,
      usedToday,
      globalUsedToday,
      env,
      now,
    }),
  });
}

export async function handleDesign(request, env, now = new Date()) {
  const tailorId = await requireAuth(request, env);

  const contentLength = Number.parseInt(
    request.headers.get('Content-Length') || '',
    10,
  );
  if (Number.isInteger(contentLength) && contentLength > MAX_BODY_BYTES) {
    throw validationError('Request body is too large.');
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    throw validationError('Request body is too large.');
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw validationError('Request body must be valid JSON.');
  }

  const design = validateDesignBody(body);

  const { keys, usedToday, globalUsedToday } = await readUsage(
    env,
    tailorId,
    now,
  );
  const creditsBefore = creditsObject({
    tailorId,
    usedToday,
    globalUsedToday,
    env,
    now,
  });
  const remaining = Math.min(
    creditsBefore.remainingToday,
    creditsBefore.globalRemainingToday,
  );

  if (remaining <= 0) {
    return jsonResponse(429, {
      error: 'daily_limit',
      message:
        'Daily Tailor Studio limit reached. Credits reset at 00:00 UTC.',
      resetsAt: creditsBefore.resetsAt,
      credits: creditsBefore,
    });
  }

  // Refiner + gallery reference (both fail-soft: generation never blocks).
  let refinement = null;
  try {
    refinement = await refineBrief(env, {
      brief: design.brief, editInstruction: design.editInstruction,
    }, { now });
  } catch { refinement = null; }
  let reference = null;
  try {
    await ensureSchema(env);
    reference = await matchReference(env, design.brief, design.editInstruction || '');
  } catch { reference = null; }
  const prioritized = applyReferencePriority(
    design.inputImages, reference?.image || null,
  );
  const inputImages = prioritized.images;
  const referenceUsed = prioritized.galleryUsed && reference ? reference.design.id : null;
  const prompt = buildPrompt(design.brief, {
    editInstruction: design.editInstruction,
    hasParentImage: design.hasParentImage,
    referenceRoles: inputImages.filter((i) => i.role !== 'parent').map((i) => i.role),
    refinedFragment: refinement?.ok ? refinement.promptFragment : '',
    referenceNotes: referenceUsed ? reference.design.construction_notes : '',
  });

  // Honest partial generation: if fewer credits remain than requested,
  // generate only what the remaining credits allow.
  const toGenerate = Math.min(design.count, remaining);
  const baseSeed = randomSeedBase();
  const settled = await Promise.allSettled(
    Array.from({ length: toGenerate }, (_, i) =>
      generateOne(env, {
        prompt,
        dimensions: design.dimensions,
        inputImages,
        seed: seedForIndex(baseSeed, i),
      }),
    ),
  );

  const images = [];
  let failures = 0;
  for (const outcome of settled) {
    if (outcome.status === 'fulfilled') {
      images.push(outcome.value);
    } else {
      failures += 1;
    }
  }

  if (images.length === 0) {
    // Charge nothing when every generation failed.
    return jsonResponse(502, {
      error: 'provider_failure',
      message:
        'The image provider could not generate a design sample. No credits were charged; please try again.',
    });
  }

  // Charge per successful image only. If the KV write itself fails, the
  // tailor still gets their images; counters are pilot guardrails.
  try {
    await chargeUsage(env, keys, usedToday, globalUsedToday, images.length);
  } catch {
    // Intentionally ignored; see note above.
  }
  // Exact D1 counters of record alongside the KV guardrails (best effort;
  // KV can undercount under rapid-fire requests, D1 increments are atomic).
  await Promise.all([
    incrementCounter(env, {
      subjectType: 'global', subjectId: 'global', kind: 'samples',
      amount: images.length, now,
    }),
    incrementCounter(env, {
      subjectType: 'tailor', subjectId: tailorId, kind: 'samples',
      amount: images.length, now,
    }),
  ]).catch(() => {});

  const credits = creditsObject({
    tailorId,
    usedToday: usedToday + images.length,
    globalUsedToday: globalUsedToday + images.length,
    env,
    now,
  });

  bumpMetric(env, 'generations', now).catch(() => {});
  const payload = {
    images, prompt, credits,
    refinedSummary: refinement?.refined?.plainSummary || null,
    refinerUsed: Boolean(refinement?.ok),
    refinerCacheHit: Boolean(refinement?.cacheHit),
    referenceUsed,
  };
  if (refinement && !refinement.ok) payload.refinerFallback = refinement.fallbackReason || 'fallback';
  if (images.length < design.count) payload.partial = true;
  if (failures > 0) payload.failures = failures;
  return jsonResponse(200, payload);
}


async function readJsonBody(request) {
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    throw validationError('Request body is too large.');
  }
  try { return JSON.parse(text); } catch {
    throw validationError('Request body must be valid JSON.');
  }
}

export async function handleRefine(request, env, now = new Date()) {
  await requireAuth(request, env);
  const body = await readJsonBody(request);
  rejectPiiFields(body, 'the request body');
  const brief = validateBrief(body.brief, { required: false });
  let editInstruction;
  if (typeof body.editInstruction === 'string' && body.editInstruction.trim()) {
    if (body.editInstruction.length > 1000) throw validationError('editInstruction must be at most 1000 characters.');
    editInstruction = body.editInstruction.trim();
  }
  if (Object.keys(brief).length === 0 && !editInstruction) {
    throw validationError('Describe the design in brief, or send an editInstruction.');
  }
  const refinement = await refineBrief(env, { brief, editInstruction }, { now });
  return jsonResponse(200, {
    refined: refinement.refined,
    plainSummary: refinement.refined?.plainSummary || null,
    refinerUsed: Boolean(refinement.ok),
    cacheHit: Boolean(refinement.cacheHit),
    ...(refinement.ok ? {} : { refinerFallback: refinement.fallbackReason || 'fallback' }),
  });
}

export async function handleFeedback(request, env, now = new Date()) {
  const tailorId = await requireAuth(request, env);
  const body = await readJsonBody(request);
  await ensureSchema(env).catch(() => {});
  const result = await recordFeedback(env, {
    referenceId: String(body.referenceId || ''), tailorId,
    outcome: String(body.outcome || ''), now,
  });
  if (!result.ok) throw validationError(result.reason);
  return jsonResponse(200, { ok: true });
}

export async function handleReferenceMatch(request, env) {
  await requireAuth(request, env);
  const body = await readJsonBody(request);
  rejectPiiFields(body, 'the request body');
  const brief = validateBrief(body.brief, { required: false });
  await ensureSchema(env).catch(() => {});
  const reference = await matchReference(env, brief, body.editInstruction || '').catch(() => null);
  if (!reference) return jsonResponse(200, { reference: null });
  return jsonResponse(200, {
    reference: {
      id: reference.design.id,
      constructionNotes: reference.design.construction_notes,
      styleTags: reference.design.styleTags,
      fabricTags: reference.design.fabricTags,
    },
  });
}

// --- Admin (reference gallery) -------------------------------------------
export function requireAdmin(request, env) {
  if (!env?.ADMIN_TOKEN) {
    throw new HttpError(503, 'setup_required',
      'Admin is not set up yet. In the Cloudflare dashboard: Workers & Pages → tailorbook-studio → Settings → Variables and Secrets → Add → type Secret, name ADMIN_TOKEN, value = a strong password you choose → Deploy. Then reload /admin and enter that value.');
  }
  const header = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match || !timingSafeEqual(match[1].trim(), env.ADMIN_TOKEN)) {
    throw new HttpError(401, 'unauthorized', 'Valid admin token required.');
  }
}

export async function handleAdmin(request, env, pathname, now = new Date()) {
  // Unified owner console shell; the reference-gallery admin is embedded
  // as its AI Studio content section and also reachable directly.
  if (pathname === '/admin' || pathname === '/admin/') {
    return new Response(CONSOLE_HTML, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  if (pathname === '/admin/gallery' || pathname === '/admin/gallery/') {
    return new Response(ADMIN_HTML, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  if (pathname.startsWith('/admin/api/console')) {
    const result = await handleConsoleApi(request, env, pathname, now, {
      requireAdmin,
    });
    return jsonResponse(result.status, result.payload);
  }
  requireAdmin(request, env);
  await ensureSchema(env).catch(() => {});
  const url = new URL(request.url);

  if (pathname === '/admin/api/taxonomy' && request.method === 'GET') {
    return jsonResponse(200, {
      style: STYLE_TAXONOMY, fabric: FABRIC_TAXONOMY,
      native: NATIVE_STYLE_TAXONOMY, modern: MODERN_STYLE_TAXONOMY,
      shared: SHARED_STYLE_TAXONOMY,
    });
  }
  if (pathname === '/admin/api/designs' && request.method === 'GET') {
    const designs = await listDesigns(env, { status: url.searchParams.get('status') || undefined });
    return jsonResponse(200, { designs });
  }
  if (pathname === '/admin/api/designs' && request.method === 'POST') {
    const body = await readJsonBody(request);
    const mimeType = ALLOWED_MIME_TYPES.has(body.mimeType) ? body.mimeType : 'image/jpeg';
    if (typeof body.referenceBase64 !== 'string') throw validationError('referenceBase64 is required.');
    const referenceBytes = decodeBase64(body.referenceBase64, 'reference image');
    const originalBytes = typeof body.originalBase64 === 'string'
      ? decodeBase64(body.originalBase64, 'original image') : null;
    const result = await createDesign(env, body, { originalBytes, referenceBytes, mimeType, now });
    if (!result.ok) throw validationError(result.errors.join('; '));
    return jsonResponse(201, { ok: true, id: result.id, status: 'draft' });
  }
  const m = /^\/admin\/api\/designs\/([^/]+)(?:\/(approve|retire|image))?$/.exec(pathname);
  if (m) {
    const [, id, action] = m;
    if (action === 'image' && request.method === 'GET') {
      const design = await getDesign(env, id);
      if (!design?.image_ref_key) throw new HttpError(404, 'not_found', 'No image for this design.');
      const image = await getImage(env, design.image_ref_key);
      if (!image) throw new HttpError(404, 'not_found', 'Image missing from storage.');
      return new Response(image.bytes, {
        status: 200,
        headers: { 'Content-Type': design.image_mime || image.mimeType, 'Cache-Control': 'no-store' },
      });
    }
    if ((action === 'approve' || action === 'retire') && request.method === 'POST') {
      const result = await setDesignStatus(env, id, action === 'approve' ? 'approved' : 'retired', now);
      if (!result.ok) throw validationError(result.reason);
      return jsonResponse(200, { ok: true, id, status: action === 'approve' ? 'approved' : 'retired' });
    }
    if (!action && request.method === 'PATCH') {
      const body = await readJsonBody(request);
      const result = await updateDesign(env, id, body, now);
      if (!result.ok) throw validationError(result.reason || (result.errors || []).join('; '));
      return jsonResponse(200, { ok: true, id });
    }
    if (!action && request.method === 'GET') {
      const design = await getDesign(env, id);
      if (!design) throw new HttpError(404, 'not_found', 'Design not found.');
      return jsonResponse(200, { design });
    }
  }
  throw new HttpError(404, 'not_found', `No admin route for ${pathname}.`);
}

export async function handleRequest(request, env, now = new Date()) {
  try {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const { pathname } = new URL(request.url);

    if (pathname === '/health') {
      if (request.method !== 'GET') {
        throw new HttpError(405, 'method_not_allowed', 'Use GET for /health.');
      }
      return handleHealth(env);
    }

    if (pathname === '/v1/register') {
      if (request.method !== 'POST') {
        throw new HttpError(
          405,
          'method_not_allowed',
          'Use POST for /v1/register.',
        );
      }
      return await handleRegister(request, env, now);
    }

    if (pathname === '/v1/credits') {
      if (request.method !== 'GET') {
        throw new HttpError(
          405,
          'method_not_allowed',
          'Use GET for /v1/credits.',
        );
      }
      return await handleCredits(request, env, now);
    }

    if (pathname === '/v1/design') {
      if (request.method !== 'POST') {
        throw new HttpError(
          405,
          'method_not_allowed',
          'Use POST for /v1/design.',
        );
      }
      return await handleDesign(request, env, now);
    }

    if (pathname === '/v1/refine') {
      if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed', 'Use POST for /v1/refine.');
      return await handleRefine(request, env, now);
    }
    if (pathname === '/v1/feedback' || pathname === '/v1/references/feedback') {
      if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed', 'Use POST for feedback.');
      return await handleFeedback(request, env, now);
    }
    if (pathname === '/v1/references/match') {
      if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed', 'Use POST for /v1/references/match.');
      return await handleReferenceMatch(request, env);
    }
    if (pathname === '/v1/flags') {
      if (request.method !== 'GET') {
        throw new HttpError(405, 'method_not_allowed', 'Use GET for /v1/flags.');
      }
      const flags = await listFlags(env).catch(() => null);
      return jsonResponse(200, {
        flags: flags
          ? Object.fromEntries(flags.map((f) => [f.key, f.enabled]))
          : {},
      });
    }
    if (isAnnouncementPath(pathname)) {
      const result = await handleAnnouncementRoutes(request, env, now);
      return jsonResponse(result.status, result.payload);
    }
    if (isCloudPath(pathname)) {
      const result = await handleCloud(request, env, now);
      return jsonResponse(result.status, result.payload);
    }
    if (pathname === '/console' || pathname === '/console/') {
      return new Response(null, {
        status: 302,
        headers: { Location: '/admin', 'Cache-Control': 'no-store' },
      });
    }
    if (pathname === '/admin' || pathname.startsWith('/admin/')) {
      return await handleAdmin(request, env, pathname, now);
    }

    throw new HttpError(404, 'not_found', `No route for ${pathname}.`);
  } catch (err) {
    return errorResponse(err);
  }
}

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
};
