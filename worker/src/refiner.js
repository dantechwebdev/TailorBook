// Prompt refiner for Tailor Studio.
//
// Turns a tailor's brief (often Nigerian tailor/customer slang: "senator
// up-and-down, Chinese collar, stone work, complete") into precise visual
// construction language for the image model, using a Workers AI text model.
//
// Pipeline (never throws — the caller can always fall back to its
// deterministic prompt):
//   1. Glossary detection via nigerianStyles.js (deterministic, first).
//   2. KV cache lookup (env.STUDIO_KV), key = sha256 hex of the normalized
//      brief + editInstruction, 7-day TTL. A hit skips the LLM entirely.
//   3. LLM call (env.AI.run) with a 4s timeout; invalid output retries once
//      on the fallback model; still invalid -> { ok: false, ... } with a
//      deterministic glossary-built refined object the caller may ignore.
//   4. Deterministic validator on whatever the LLM produced: glossary
//      negatives re-added if dropped, PII scrubbed, sleeve contradictions
//      resolved toward the editInstruction / later instruction, length
//      caps, and the Western exception enforced (Suit/Shirt/Trouser with no
//      explicit native/ankara/agbada signal get no Nigerian hardening,
//      even if the LLM invents it).
//
// Presentation language (ghost mannequin, background, framing) is added by
// the caller elsewhere and is deliberately NOT part of this module.
//
// Model ids verified 2026-12-31 against Cloudflare docs (cloudflare docs
// search): "@cf/meta/llama-3.1-8b-instruct-fp8-fast" appears in the Workers AI models
// changelog; "@cf/openai/gpt-oss-20b" appears in the Agents /
// Workers AI provider docs.

import { incrementCounter } from './cloud.js';
import {
  detectNigerianTerms,
  nigerianPromptHardening,
} from './nigerianStyles.js';

export const REFINER_MODEL_ID = '@cf/meta/llama-3.1-8b-instruct-fp8-fast';
export const FALLBACK_MODEL_ID = '@cf/openai/gpt-oss-20b';

const CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
const LLM_TIMEOUT_MS = 4000;
const MAX_TOKENS = 400;
const TEMPERATURE = 0.2;

const BRIEF_FIELDS = [
  'outfitType',
  'style',
  'fabric',
  'colour',
  'occasion',
  'styleMode',
  'fitLanguage',
  'notes',
];

const LIMITS = {
  construction: 600,
  fabric: 300,
  details: 8,
  detailItem: 120,
  negatives: 10,
  negativeItem: 200,
  plainSummary: 240,
  promptFragment: 900,
};

const METRIC_NAMES = new Set(['refinements', 'fallbacks', 'cache_hits']);

// ---------------------------------------------------------------------------
// Small text helpers
// ---------------------------------------------------------------------------

function asCleanString(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function capText(text, max) {
  const clean = asCleanString(text);
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut)
    .replace(/[\s,;:.-]+$/, '')
    .trim();
}

/**
 * Strip PII from a string: email addresses, URLs, and phone/long digit
 * runs (7+ digits, allowing common separators and a leading +).
 */
export function scrubPii(text) {
  if (typeof text !== 'string') return '';
  let out = text;
  out = out.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, ' ');
  out = out.replace(/\b(?:https?:\/\/|www\.)[^\s]+/gi, ' ');
  // Digit runs with separators: keep only if total digits < 7.
  out = out.replace(/\+?\d[\d\s().-]{5,}\d/g, (match) =>
    match.replace(/\D/g, '').length >= 7 ? ' ' : match,
  );
  out = out.replace(/\d{7,}/g, ' ');
  return out
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/^[\s,;:.-]+|[\s,;:]+$/g, '')
    .trim();
}

function dedupeStrings(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const clean = asCleanString(item);
    if (!clean) continue;
    const key = clean.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}


export const PLACEMENT_ZONES=['Front chest','Breast pocket','Collar','Cuffs','Sleeves','Hem','Side slits','Back','Full body'];
export const PLACEMENT_MOTIFS=['Embroidery','Stone work','Print or pattern','Plain contrast','Buttons'];
export function colourRolesText(colours){
  if(!colours||typeof colours!=='object') return '';
  return [['main','main colour'],['accent','accent colour for embroidery, trims and buttons'],['extra','extra colour for lining or matching accessory']]
    .map(([k,label])=>{const v=scrubPii(asCleanString(colours[k])).slice(0,80); return v?`${v} as the ${label}`:''}).filter(Boolean).join('; ');
}
export function placementFragments(placements){
  if(!Array.isArray(placements)) return [];
  return placements.slice(0,3).map(p=>{
    const zone=PLACEMENT_ZONES.find(z=>z.toLowerCase()===asCleanString(p?.zone).toLowerCase());
    const motif=PLACEMENT_MOTIFS.find(m=>m.toLowerCase()===asCleanString(p?.motif).toLowerCase());
    if(!zone||!motif) return '';
    const intensity=['subtle','balanced','bold'].includes(p?.intensity)?p.intensity:'balanced';
    const zoneText={'Front chest':'across the front chest','Breast pocket':'at the breast pocket','Collar':'around the collar','Cuffs':'on both cuffs, matching each other','Sleeves':'along the sleeves','Hem':'along the hem','Side slits':'edging the side slits','Back':'across the back','Full body':'distributed across the full garment'}[zone];
    const motifText={'Embroidery':'embroidered design','Stone work':'hand-applied stone work crystals','Print or pattern':'print/pattern panel','Plain contrast':'plain contrast fabric panel','Buttons':'decorative buttons'}[motif];
    return `${intensity} ${motifText} ${zoneText}, coherent with the garment colours`;
  }).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Metrics (best-effort, pilot-grade read-modify-write; never throws)
// ---------------------------------------------------------------------------

export async function bumpMetric(env, name, now = new Date()) {
  try {
    if (!METRIC_NAMES.has(name)) return;
    const kv = env?.STUDIO_KV;
    if (!kv || typeof kv.get !== 'function' || typeof kv.put !== 'function') {
      return;
    }
    const date = now instanceof Date ? now : new Date(now);
    const day = Number.isNaN(date.getTime())
      ? new Date().toISOString().slice(0, 10)
      : date.toISOString().slice(0, 10);
    const key = `metrics:${day}:${name}`;
    const current = Number.parseInt(await kv.get(key), 10);
    await kv.put(key, String((Number.isFinite(current) ? current : 0) + 1));
    // Exact D1 counter of record alongside the KV guardrail.
    await incrementCounter(env, {
      subjectType: 'global', subjectId: 'global', kind: name, now: date,
    });
  } catch {
    // Metrics must never break a refinement.
  }
}

// ---------------------------------------------------------------------------
// Cache key
// ---------------------------------------------------------------------------

function normalizedBrief(brief) {
  const out = {};
  for (const field of BRIEF_FIELDS) out[field] = asCleanString(brief?.[field]).toLowerCase();
  out.colours={}; for(const r of ['main','accent','extra']) out.colours[r]=asCleanString(brief?.colours?.[r]).toLowerCase();
  out.placements=placementFragments(brief?.placements).map(x=>x.toLowerCase());
  out.entryMode=brief?.entryMode==='job'?'job':'free';
  return out;
}

async function cacheKeyFor(brief, editInstruction) {
  const payload = JSON.stringify({
    v: 3, // colour roles + placements
    brief: normalizedBrief(brief),
    editInstruction: asCleanString(editInstruction).toLowerCase(),
  });
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(payload),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

// ---------------------------------------------------------------------------
// LLM prompting
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = [
  'You are an expert Nigerian tailor and garment-construction translator, equally fluent in Nigerian native wear and modern/Western designer wear (suits, blazers, shirts, trousers, evening gowns, jumpsuits, co-ord sets, corporate and streetwear). Both families are first-class: never force native styling onto a modern brief, and never Westernise a native brief.',
  'You translate tailor/customer slang into precise visual garment-construction language for an image model.',
  'Slang you must understand includes: "up-and-down" / "complete" (matching top and trousers cut from the same fabric, shown as one outfit), "senator" / "native" (elongated tunic top with band/mandarin stand collar or clean round neck, concealed placket, side slits, matching tapered trousers — never a Western suit), "Chinese collar" (short upright mandarin band collar that does not fold over), "stone work" (hand-applied crystals/beading), "senator material" (plain matte suiting-weight cashmere-feel fabric in a solid colour), "agbada" (voluminous wide-sleeved robe over inner tunic and sokoto trousers), "aso ebi", "ankara", "lace", "gele", "iro and buba", "kaftan", "danshiki", "isiagu", "peplum", "mermaid/trumpet", "princess cut", "free gown/bubu".',
  'Modern/Western briefs: if the outfit is Suit, Shirt or Trouser, or the brief asks for blazer/tuxedo/jumpsuit/co-ord/corporate/streetwear/evening gown, use modern construction language (lapel types, single/double-breasted, slim/tapered fit, pleats, chino/cargo/palazzo/wide-leg trousers, bodycon/cocktail silhouettes). Nigerian fabric in a modern brief is a hybrid to preserve exactly (ankara suit = modern suit cut in ankara fabric; lace blazer = modern blazer in lace) — keep the fabric, keep the modern cut. Only explicit native garment language (senator/agbada/kaftan/native) makes it native wear.',
  'Describe only the garment construction, fabric and details. Do not mention presentation, background, mannequins, models, people, photography or framing; that is added elsewhere.',
  'Never include personal data: no names, phone numbers, email addresses or addresses, even if they appear in the brief.',
  'Preserve every glossary fragment and negative constraint you are given; do not drop or contradict them.',
  'Colour roles are strict: main colour is the garment body, accent colour is only for embroidery/trims/buttons, extra colour only for lining or matching accessory. Design placements are strict: put each motif only in its named zone at its named intensity, nowhere else.',
  'If instructions conflict (for example short sleeves vs long sleeves), the edit instruction wins; otherwise the later instruction wins.',
  'Output ONLY a single JSON object, no markdown, no code fences, no reasoning, no <think> blocks, exactly this schema:',
  '{"construction": string (max 600 chars), "fabric": string (max 300 chars), "details": string[] (max 8 items, each max 120 chars), "negatives": string[] (max 10 short "no ..." constraints), "plainSummary": string (max 240 chars, plain-language summary a tailor can read back to a customer)}',
].join('\n');

function buildUserPrompt(brief, editInstruction, hardening, detectedKeys) {
  const lines = ['Brief:'];
  for (const field of BRIEF_FIELDS) {
    const value = capText(scrubPii(asCleanString(brief?.[field])), 500);
    if (value) lines.push(`- ${field}: ${value}`);
  }
  const colours=colourRolesText(brief?.colours); if(colours) lines.push(`- colourRoles: ${colours}`);
  for(const f of placementFragments(brief?.placements)) lines.push(`- designPlacement: ${f}`);
  const edit = capText(scrubPii(asCleanString(editInstruction)), 500);
  if (edit) lines.push(`- editInstruction (wins over the brief): ${edit}`);
  if (detectedKeys.length) {
    lines.push(`Detected glossary terms: ${detectedKeys.join(', ')}`);
  }
  if (hardening.fragments.length) {
    lines.push(
      'Glossary construction fragments to preserve and build on:',
      ...hardening.fragments.map((fragment) => `- ${fragment}`),
    );
  }
  if (hardening.negatives.length) {
    lines.push(
      'Glossary negative constraints to preserve verbatim in "negatives":',
      ...hardening.negatives.map((negative) => `- ${negative}`),
    );
  }
  if (hardening.western) {
    lines.push(
      'This is a Western outfit with no Nigerian signal: keep Western construction, add no Nigerian/native constraints.',
    );
  }
  lines.push('Return only the JSON object. /no_think');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Defensive parsing + schema validation
// ---------------------------------------------------------------------------

function extractResponseText(result) {
  if (typeof result === 'string') return result;
  if (!result || typeof result !== 'object') return '';
  if (typeof result.response === 'string') return result.response;
  if (typeof result.result === 'string') return result.result;
  if (typeof result.result?.response === 'string') {
    return result.result.response;
  }
  const choice = result.choices?.[0]?.message?.content;
  if (typeof choice === 'string') return choice;
  return '';
}

/**
 * Parse + schema-validate an LLM result. Returns the refined object or null.
 * Over-length or wrongly-typed fields are rejected (not truncated) so a
 * rambling model triggers the fallback model instead of a clipped prompt.
 */
export function parseRefinedResponse(result) {
  let text = extractResponseText(result).trim();
  if (!text) return null;
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  text = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;

  let parsed;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const { construction, fabric, details, negatives, plainSummary } = parsed;
  if (typeof construction !== 'string' || !construction.trim()) return null;
  if (construction.length > LIMITS.construction) return null;
  if (typeof fabric !== 'string' || fabric.length > LIMITS.fabric) {
    return null;
  }
  if (typeof plainSummary !== 'string') return null;
  if (plainSummary.length > LIMITS.plainSummary) return null;
  if (!Array.isArray(details) || details.length > LIMITS.details) return null;
  if (
    details.some(
      (item) =>
        typeof item !== 'string' ||
        !item.trim() ||
        item.length > LIMITS.detailItem,
    )
  ) {
    return null;
  }
  if (!Array.isArray(negatives) || negatives.length > LIMITS.negatives) {
    return null;
  }
  if (
    negatives.some(
      (item) =>
        typeof item !== 'string' ||
        !item.trim() ||
        item.length > LIMITS.negativeItem,
    )
  ) {
    return null;
  }

  return {
    construction: asCleanString(construction),
    fabric: asCleanString(fabric),
    details: details.map(asCleanString),
    negatives: negatives.map(asCleanString),
    plainSummary: asCleanString(plainSummary),
  };
}

// ---------------------------------------------------------------------------
// Deterministic validator
// ---------------------------------------------------------------------------

const NIGERIAN_NEGATIVE_PATTERNS = [
  /lapel/i,
  /western suit/i,
  /blazer/i,
  /flap pockets?/i,
  /shirt[-\s]and[-\s]tie/i,
  /folded (shirt )?collar/i,
  /\b(senator|agbada|kaftan|danshiki|isiagu|babariga|native wear|native outfit)\b/i,
];

const NIGERIAN_CONSTRUCTION_TERMS =
  /\b(senator|agbada|kaftan|danshiki|dashiki|isiagu|babariga|babban riga|sokoto|iro and buba|aso ebi|gele|native (two-piece|tunic|wear|outfit)|mandarin collar|chinese collar)\b/i;

function stripNigerianSentences(text) {
  const sentences = String(text || '')
    .split(/(?<=[.;])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
    .filter((sentence) => !NIGERIAN_CONSTRUCTION_TERMS.test(sentence));
  return sentences.join(' ');
}

function desiredSleeve(brief, editInstruction, construction) {
  const findLast = (text) => {
    const haystack = String(text || '').toLowerCase();
    const shortAt = Math.max(
      haystack.lastIndexOf('short sleeve'),
      haystack.lastIndexOf('half sleeve'),
      haystack.lastIndexOf('three-quarter sleeve'),
      haystack.lastIndexOf('three quarter sleeve'),
    );
    const longAt = Math.max(
      haystack.lastIndexOf('long sleeve'),
      haystack.lastIndexOf('full sleeve'),
    );
    if (shortAt === -1 && longAt === -1) return null;
    return shortAt > longAt ? 'short' : 'long';
  };
  // Edit instruction wins, then the later brief field, then whatever the
  // LLM said last in its own construction text.
  return (
    findLast(editInstruction) ||
    findLast(brief?.notes) ||
    findLast(brief?.fitLanguage) ||
    findLast(brief?.style) ||
    findLast(construction)
  );
}

function resolveSleeveContradiction(refined, sleeve) {
  if (!sleeve) return refined;
  const fixText = (text) => {
    if (sleeve === 'short') {
      return text
        .replace(/\b(full[-\s]?length|full|long)[-\s]sleeves?\b/gi, 'short sleeves')
        .replace(/\bsleeves? (reaching|extending|down) to the wrist\b/gi, 'sleeves ending above the elbow');
    }
    return text
      .replace(/\b(short|half)[-\s]sleeves?\b/gi, 'long sleeves')
      .replace(/\bsleeves? ending above the elbow\b/gi, 'sleeves reaching the wrist');
  };
  refined.construction = fixText(refined.construction);
  refined.details = refined.details.map(fixText);
  const banned =
    sleeve === 'short' ? /\bno short sleeves?\b/i : /\bno long sleeves?\b/i;
  refined.negatives = refined.negatives.filter(
    (negative) => !banned.test(negative),
  );
  return refined;
}

/**
 * Apply the deterministic rules to a schema-valid refined object.
 * Mutates and returns a fresh object; never throws on well-typed input.
 */
export function validateRefined(refined, { brief = {}, editInstruction = '', hardening } = {}) {
  const out = {
    construction: scrubPii(refined.construction),
    fabric: scrubPii(refined.fabric),
    details: refined.details.map(scrubPii).filter(Boolean),
    negatives: refined.negatives.map(scrubPii).filter(Boolean),
    plainSummary: scrubPii(refined.plainSummary),
  };

  if (hardening?.western) {
    // Western exception: remove Nigerian-specific constraints/fragments the
    // LLM invented. A "no tie" the brief itself asked for is kept.
    const briefText = [
      ...BRIEF_FIELDS.map((field) => brief?.[field]),
      editInstruction,
    ]
      .filter((value) => typeof value === 'string')
      .join(' ');
    out.negatives = out.negatives.filter((negative) => {
      if (NIGERIAN_NEGATIVE_PATTERNS.some((pattern) => pattern.test(negative))) {
        return false;
      }
      if (/\bno (neck)?tie\b/i.test(negative) && !/\btie\b/i.test(briefText)) {
        return false;
      }
      return true;
    });
    out.construction = stripNigerianSentences(out.construction);
    if (!out.construction) {
      out.construction = hardening.fragments[0] || 'Western tailored garment';
    }
    out.details = out.details.filter(
      (detail) => !NIGERIAN_CONSTRUCTION_TERMS.test(detail),
    );
    const inventedNativeFabric =
      /\b(ankara|aso[-\s]?oke|adire|george)\b/i.test(out.fabric)
      && !/\b(ankara|aso[-\s]?oke|adire|george)\b/i.test(briefText);
    if (NIGERIAN_CONSTRUCTION_TERMS.test(out.fabric) || inventedNativeFabric) {
      out.fabric = capText(
        [brief?.fabric, brief?.colour].filter(Boolean).join(', '),
        LIMITS.fabric,
      );
    }
  } else if (hardening?.negatives?.length) {
    // Glossary negatives are non-negotiable: re-add any the LLM dropped,
    // ahead of the LLM's own so the cap below cannot squeeze them out.
    out.negatives = [...hardening.negatives, ...out.negatives];
  }

  const placementDetails=placementFragments(brief?.placements);
  const colourDetail=colourRolesText(brief?.colours);
  out.details=[...placementDetails, ...(colourDetail?[`Colours: ${colourDetail}`]:[]), ...out.details];
  if(colourDetail && !out.fabric.toLowerCase().includes(asCleanString(brief?.colours?.main).toLowerCase())) out.fabric=capText([out.fabric,colourDetail].filter(Boolean).join('; '),LIMITS.fabric);
  resolveSleeveContradiction(
    out,
    desiredSleeve(brief, editInstruction, out.construction),
  );

  out.construction = capText(out.construction, LIMITS.construction);
  out.fabric = capText(out.fabric, LIMITS.fabric);
  out.details = dedupeStrings(out.details)
    .slice(0, LIMITS.details)
    .map((detail) => capText(detail, LIMITS.detailItem));
  out.negatives = dedupeStrings(out.negatives)
    .slice(0, LIMITS.negatives)
    .map((negative) => capText(negative, LIMITS.negativeItem));
  out.plainSummary = capText(out.plainSummary, LIMITS.plainSummary);
  if (!out.plainSummary) {
    out.plainSummary = capText(
      [brief?.outfitType, brief?.fabric, brief?.colours?.main?`${brief.colours.main} main`:brief?.colour, brief?.colours?.accent?`${brief.colours.accent} accent`:'', ...placementFragments(brief?.placements)]
        .filter((value) => typeof value === 'string' && value.trim())
        .join(', ') || 'Tailored outfit',
      LIMITS.plainSummary,
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// Prompt fragment composition
// ---------------------------------------------------------------------------

export function composePromptFragment(refined) {
  const main = [
    refined.construction,
    refined.fabric ? `Fabric: ${refined.fabric}` : '',
    ...refined.details,
  ]
    .map(asCleanString)
    .filter(Boolean)
    .join('. ')
    .replace(/\.\./g, '.');
  const avoid = refined.negatives.length
    ? `Avoid: ${refined.negatives.join('; ')}`
    : '';
  if (!avoid) return capText(main, LIMITS.promptFragment);
  // Reserve room for the negatives; they carry the anti-Western-suit bans.
  const avoidCapped = capText(avoid, Math.min(avoid.length, 360));
  const mainBudget = LIMITS.promptFragment - avoidCapped.length - 2;
  return `${capText(main, Math.max(mainBudget, 0))}. ${avoidCapped}`
    .replace(/^\.\s*/, '')
    .trim();
}

// ---------------------------------------------------------------------------
// Deterministic fallback refined object (glossary only, no LLM)
// ---------------------------------------------------------------------------

function deterministicRefined(brief, editInstruction, hardening) {
  const [first, ...rest] = hardening.fragments;
  const refined = {
    construction: first || 'Tailored garment as described in the brief',
    fabric: [brief?.fabric, colourRolesText(brief?.colours)||brief?.colour]
      .filter((value) => typeof value === 'string' && value.trim())
      .join(', '),
    details: rest.slice(0, LIMITS.details),
    negatives: [...hardening.negatives],
    plainSummary: [brief?.outfitType, brief?.fabric, brief?.colours?.main?`${brief.colours.main} main`:brief?.colour, brief?.colours?.accent?`${brief.colours.accent} accent`:'', ...placementFragments(brief?.placements)]
      .filter((value) => typeof value === 'string' && value.trim())
      .join(', '),
  };
  return validateRefined(
    {
      ...refined,
      construction: capText(refined.construction, LIMITS.construction),
      fabric: capText(refined.fabric, LIMITS.fabric),
      details: refined.details.map((detail) =>
        capText(detail, LIMITS.detailItem),
      ),
      plainSummary: capText(refined.plainSummary, LIMITS.plainSummary),
    },
    { brief, editInstruction, hardening },
  );
}

// ---------------------------------------------------------------------------
// LLM call with timeout
// ---------------------------------------------------------------------------

async function callModel(env, model, messages, timeoutMs) {
  if (!env?.AI || typeof env.AI.run !== 'function') {
    return { refined: null, reason: 'ai_binding_missing' };
  }
  let timer;
  const run = Promise.resolve().then(() =>
    env.AI.run(model, {
      messages,
      max_tokens: MAX_TOKENS,
      temperature: TEMPERATURE,
    }),
  );
  run.catch(() => {}); // avoid unhandled rejection if the timeout wins
  try {
    const result = await Promise.race([
      run,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('refiner_timeout')),
          timeoutMs,
        );
      }),
    ]);
    const refined = parseRefinedResponse(result);
    return refined
      ? { refined, reason: null }
      : { refined: null, reason: 'invalid_model_output' };
  } catch (error) {
    return {
      refined: null,
      reason:
        error?.message === 'refiner_timeout' ? 'timeout' : 'ai_error',
    };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

/**
 * Refine a brief into construction language. Never throws.
 *
 * @param {object} env Worker env ({ AI, STUDIO_KV } bindings; either may be
 *   absent, in which case cache/LLM steps degrade gracefully).
 * @param {{brief?: object, editInstruction?: string}} input
 * @param {{timeoutMs?: number, now?: Date}} [options] test/ops overrides.
 * @returns {Promise<{ok: boolean, refined: object, promptFragment: string,
 *   cacheHit: boolean, modelUsed: string|null, fallbackReason?: string}>}
 *   On ok:false, `refined`/`promptFragment` hold the deterministic
 *   glossary-only version and `fallbackReason` says why the LLM path failed.
 */
export async function refineBrief(env, input = {}, options = {}) {
  const brief =
    input?.brief && typeof input.brief === 'object' ? input.brief : {};
  const editInstruction =
    typeof input?.editInstruction === 'string' ? input.editInstruction : '';
  const timeoutMs =
    Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : LLM_TIMEOUT_MS;
  const now = options.now instanceof Date ? options.now : new Date();

  // 1. Glossary detection first — it drives both the prompt and validator.
  const hardening = nigerianPromptHardening(brief, editInstruction);
  const detectedKeys = detectNigerianTerms(
    [
      brief.outfitType,
      ...BRIEF_FIELDS.slice(1).map((field) => brief[field]),
      editInstruction,
    ]
      .filter((value) => typeof value === 'string')
      .join(' '),
  ).map((entry) => entry.key);

  const kv =
    env?.STUDIO_KV &&
    typeof env.STUDIO_KV.get === 'function' &&
    typeof env.STUDIO_KV.put === 'function'
      ? env.STUDIO_KV
      : null;

  // 2. Cache lookup.
  let cacheKey = null;
  if (kv) {
    try {
      cacheKey = await cacheKeyFor(brief, editInstruction);
      const cached = await kv.get(cacheKey);
      if (cached) {
        const parsed = parseRefinedResponse({
          response: typeof cached === 'string' ? cached : JSON.stringify(cached),
        });
        if (parsed) {
          const refined = validateRefined(parsed, {
            brief,
            editInstruction,
            hardening,
          });
          await bumpMetric(env, 'refinements', now);
          await bumpMetric(env, 'cache_hits', now);
          return {
            ok: true,
            refined,
            promptFragment: composePromptFragment(refined),
            cacheHit: true,
            modelUsed: null,
          };
        }
      }
    } catch {
      // Cache is best-effort; fall through to the LLM.
    }
  }

  // 3. LLM: primary, then fallback model once.
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: buildUserPrompt(brief, editInstruction, hardening, detectedKeys),
    },
  ];

  let attempt = await callModel(env, REFINER_MODEL_ID, messages, timeoutMs);
  let modelUsed = REFINER_MODEL_ID;
  let fallbackReason;
  if (!attempt.refined) {
    fallbackReason = attempt.reason;
    await bumpMetric(env, 'fallbacks', now);
    attempt = await callModel(env, FALLBACK_MODEL_ID, messages, timeoutMs);
    modelUsed = FALLBACK_MODEL_ID;
    if (!attempt.refined) {
      const refined = deterministicRefined(brief, editInstruction, hardening);
      return {
        ok: false,
        refined,
        promptFragment: composePromptFragment(refined),
        cacheHit: false,
        modelUsed: null,
        fallbackReason:
          attempt.reason === fallbackReason
            ? fallbackReason
            : `${fallbackReason}; fallback: ${attempt.reason}`,
      };
    }
  }

  // 4. Deterministic validation, cache store, metrics.
  const refined = validateRefined(attempt.refined, {
    brief,
    editInstruction,
    hardening,
  });

  if (kv && cacheKey) {
    try {
      await kv.put(cacheKey, JSON.stringify(refined), {
        expirationTtl: CACHE_TTL_SECONDS,
        metadata: { kind: 'refiner' },
      });
    } catch {
      // A failed cache write must not fail the refinement.
    }
  }
  await bumpMetric(env, 'refinements', now);

  const result = {
    ok: true,
    refined,
    promptFragment: composePromptFragment(refined),
    cacheHit: false,
    modelUsed,
  };
  if (fallbackReason) result.fallbackReason = fallbackReason;
  return result;
}
