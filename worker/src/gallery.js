// Tailor Studio reference gallery: D1 metadata + image storage.
// Storage: R2 (env.GALLERY_R2) when bound; otherwise KV fallback
// (env.STUDIO_KV keys gallery-img:<id>:original|reference) — R2 requires
// dashboard enablement on the account, KV keeps the pilot free meanwhile.
// References are private: only the Worker reads them; the app receives an
// id, never a URL.

import { detectNigerianTerms } from './nigerianStyles.js';

// Native + modern designer taxonomy (Reginald, 2026-12-31): the gallery
// feeds native tailors and modern designers equally.
export const NATIVE_STYLE_TAXONOMY = [
  'agbada', 'senator', 'kaftan', 'danshiki', 'isiagu', 'babariga',
  'iro-buba', 'gele', 'boubou', 'aso-ebi', 'fila', 'jalabiya', 'buba-sokoto',
];
export const MODERN_STYLE_TAXONOMY = [
  'suit', 'tuxedo', 'blazer', 'shirt', 'trousers', 'chino', 'cargo',
  'palazzo', 'wide-leg', 'evening-gown', 'cocktail-dress', 'bodycon',
  'jumpsuit', 'co-ord', 'corporate', 'streetwear', 'jacket', 'coat',
  'modern-skirt', 'modern-blouse', 'double-breasted', 'single-breasted',
  'slim-fit',
];
export const SHARED_STYLE_TAXONOMY = [
  'peplum', 'mermaid', 'a-line', 'princess', 'corset', 'off-shoulder',
  'puff-sleeve', 'gown', 'skirt', 'blouse',
];
export const STYLE_TAXONOMY = [
  ...NATIVE_STYLE_TAXONOMY, ...MODERN_STYLE_TAXONOMY, ...SHARED_STYLE_TAXONOMY,
];
export const FABRIC_TAXONOMY = [
  'ankara', 'aso-oke', 'lace', 'adire', 'george', 'guinea', 'brocade',
  'senator-material', 'cashmere', 'crepe', 'chiffon', 'organza',
  'tulle', 'satin', 'velvet', 'sequin', 'cotton', 'wool-blend', 'linen',
  'denim', 'polyester',
];
export const SOURCE_TYPES = ['own-generated', 'licensed-stock', 'tailor-submitted'];

export const GALLERY_SCHEMA = `
CREATE TABLE IF NOT EXISTS designs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  construction_notes TEXT NOT NULL DEFAULT '',
  style_tags TEXT NOT NULL DEFAULT '[]',
  fabric_tags TEXT NOT NULL DEFAULT '[]',
  occasion TEXT NOT NULL DEFAULT '',
  gender TEXT NOT NULL DEFAULT '',
  colour_family TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL,
  rights_status TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  photographer TEXT NOT NULL DEFAULT '',
  consent_ref TEXT NOT NULL DEFAULT '',
  quality_rating INTEGER NOT NULL DEFAULT 3,
  status TEXT NOT NULL DEFAULT 'draft',
  image_original_key TEXT NOT NULL DEFAULT '',
  image_ref_key TEXT NOT NULL DEFAULT '',
  image_mime TEXT NOT NULL DEFAULT 'image/jpeg',
  usage_count INTEGER NOT NULL DEFAULT 0,
  approved_count INTEGER NOT NULL DEFAULT 0,
  rejected_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_designs_status ON designs(status);
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reference_id TEXT NOT NULL,
  tailor_id TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

function cleanTags(value, taxonomy) {
  if (!Array.isArray(value)) return [];
  const allowed = new Set(taxonomy);
  return [...new Set(value.map((v) => String(v).toLowerCase().trim()))]
    .filter((v) => allowed.has(v))
    .slice(0, 12);
}

export function validateDesignInput(input = {}) {
  const errors = [];
  const sourceType = String(input.sourceType || '');
  if (!SOURCE_TYPES.includes(sourceType)) {
    errors.push(`sourceType must be one of ${SOURCE_TYPES.join(', ')}`);
  }
  const quality = Number.parseInt(input.qualityRating, 10);
  const design = {
    title: String(input.title || '').slice(0, 160),
    constructionNotes: String(input.constructionNotes || '').slice(0, 1000),
    styleTags: cleanTags(input.styleTags, STYLE_TAXONOMY),
    fabricTags: cleanTags(input.fabricTags, FABRIC_TAXONOMY),
    occasion: String(input.occasion || '').slice(0, 80),
    gender: ['men', 'women', 'unisex', ''].includes(String(input.gender || ''))
      ? String(input.gender || '')
      : '',
    colourFamily: String(input.colourFamily || '').slice(0, 80),
    sourceType,
    rightsStatus: String(input.rightsStatus || '').slice(0, 300),
    sourceUrl: String(input.sourceUrl || '').slice(0, 500),
    photographer: String(input.photographer || '').slice(0, 160),
    consentRef: String(input.consentRef || '').slice(0, 300),
    qualityRating: Number.isInteger(quality) ? Math.min(5, Math.max(1, quality)) : 3,
  };
  if (design.styleTags.length === 0) errors.push('at least one style tag is required');
  return { design, errors };
}

/** Rights gate: nothing approves without rights status + source/consent. */
export function canApprove(row) {
  if (!row) return { ok: false, reason: 'not found' };
  if (!row.rights_status) return { ok: false, reason: 'rightsStatus is required before approval' };
  if (row.source_type === 'licensed-stock' && !row.source_url) {
    return { ok: false, reason: 'licensed-stock requires sourceUrl' };
  }
  if (row.source_type === 'tailor-submitted' && !row.consent_ref) {
    return { ok: false, reason: 'tailor-submitted requires consentRef' };
  }
  if (!row.image_ref_key) return { ok: false, reason: 'reference image missing' };
  return { ok: true };
}

// --- storage abstraction -------------------------------------------------
export function storageKeys(id) {
  return {
    original: `gallery/${id}/original`,
    reference: `gallery/${id}/reference`,
  };
}
function kvKey(key) {
  return `gallery-img:${key}`;
}
export async function putImage(env, key, bytes, mimeType) {
  if (env?.GALLERY_R2) {
    await env.GALLERY_R2.put(key, bytes, { httpMetadata: { contentType: mimeType } });
    return 'r2';
  }
  await env.STUDIO_KV.put(kvKey(key), bytes, { metadata: { mimeType } });
  return 'kv';
}
export async function getImage(env, key) {
  if (env?.GALLERY_R2) {
    const obj = await env.GALLERY_R2.get(key);
    if (!obj) return null;
    return { bytes: new Uint8Array(await obj.arrayBuffer()), mimeType: obj.httpMetadata?.contentType || 'image/jpeg' };
  }
  const value = await env.STUDIO_KV.get(kvKey(key), 'arrayBuffer');
  if (!value) return null;
  return { bytes: new Uint8Array(value), mimeType: 'image/jpeg' };
}
export async function deleteImage(env, key) {
  if (env?.GALLERY_R2) await env.GALLERY_R2.delete(key);
  else await env.STUDIO_KV.delete(kvKey(key));
}

// --- D1 helpers ------------------------------------------------------------
function rowToDesign(row) {
  if (!row) return null;
  return {
    ...row,
    styleTags: JSON.parse(row.style_tags || '[]'),
    fabricTags: JSON.parse(row.fabric_tags || '[]'),
  };
}

export async function ensureSchema(env) {
  if (!env?.DB) return false;
  await env.DB.exec(GALLERY_SCHEMA.replace(/\n/g, ' '));
  return true;
}

export async function createDesign(env, input, { originalBytes, referenceBytes, mimeType, id, now = new Date() }) {
  const { design, errors } = validateDesignInput(input);
  if (errors.length) return { ok: false, errors };
  if (!referenceBytes?.length) return { ok: false, errors: ['reference image required'] };
  const designId = id || `d_${crypto.randomUUID().slice(0, 12)}`;
  const keys = storageKeys(designId);
  await putImage(env, keys.reference, referenceBytes, mimeType || 'image/jpeg');
  if (originalBytes?.length) await putImage(env, keys.original, originalBytes, mimeType || 'image/jpeg');
  const ts = now.toISOString();
  await env.DB.prepare(
    `INSERT INTO designs (id,title,construction_notes,style_tags,fabric_tags,occasion,gender,colour_family,source_type,rights_status,source_url,photographer,consent_ref,quality_rating,status,image_original_key,image_ref_key,image_mime,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(
    designId, design.title, design.constructionNotes,
    JSON.stringify(design.styleTags), JSON.stringify(design.fabricTags),
    design.occasion, design.gender, design.colourFamily, design.sourceType,
    design.rightsStatus, design.sourceUrl, design.photographer, design.consentRef,
    design.qualityRating, 'draft',
    originalBytes?.length ? keys.original : '', keys.reference,
    mimeType || 'image/jpeg', ts, ts,
  ).run();
  return { ok: true, id: designId };
}

export async function getDesign(env, id) {
  const row = await env.DB.prepare('SELECT * FROM designs WHERE id = ?').bind(id).first();
  return rowToDesign(row);
}

export async function listDesigns(env, { status, limit = 100 } = {}) {
  const stmt = status
    ? env.DB.prepare('SELECT * FROM designs WHERE status = ? ORDER BY created_at DESC LIMIT ?').bind(status, limit)
    : env.DB.prepare('SELECT * FROM designs ORDER BY created_at DESC LIMIT ?').bind(limit);
  const { results } = await stmt.all();
  return (results || []).map(rowToDesign);
}

export async function setDesignStatus(env, id, status, now = new Date()) {
  const row = await env.DB.prepare('SELECT * FROM designs WHERE id = ?').bind(id).first();
  if (!row) return { ok: false, reason: 'not found' };
  if (status === 'approved') {
    const gate = canApprove(row);
    if (!gate.ok) return { ok: false, reason: gate.reason };
  }
  if (status === 'retired') {
    // Takedown: purge images, keep tombstone row.
    if (row.image_original_key) await deleteImage(env, row.image_original_key).catch(() => {});
    if (row.image_ref_key) await deleteImage(env, row.image_ref_key).catch(() => {});
    await env.DB.prepare(
      "UPDATE designs SET status='retired', image_original_key='', image_ref_key='', title='', construction_notes='', updated_at=? WHERE id=?",
    ).bind(now.toISOString(), id).run();
    return { ok: true };
  }
  await env.DB.prepare('UPDATE designs SET status=?, updated_at=? WHERE id=?')
    .bind(status, now.toISOString(), id).run();
  return { ok: true };
}

export async function updateDesign(env, id, input, now = new Date()) {
  const existing = await getDesign(env, id);
  if (!existing) return { ok: false, reason: 'not found' };
  const merged = {
    title: input.title ?? existing.title,
    constructionNotes: input.constructionNotes ?? existing.construction_notes,
    styleTags: input.styleTags ?? existing.styleTags,
    fabricTags: input.fabricTags ?? existing.fabricTags,
    occasion: input.occasion ?? existing.occasion,
    gender: input.gender ?? existing.gender,
    colourFamily: input.colourFamily ?? existing.colour_family,
    sourceType: input.sourceType ?? existing.source_type,
    rightsStatus: input.rightsStatus ?? existing.rights_status,
    sourceUrl: input.sourceUrl ?? existing.source_url,
    photographer: input.photographer ?? existing.photographer,
    consentRef: input.consentRef ?? existing.consent_ref,
    qualityRating: input.qualityRating ?? existing.quality_rating,
  };
  const { design, errors } = validateDesignInput(merged);
  if (errors.length) return { ok: false, errors };
  await env.DB.prepare(
    `UPDATE designs SET title=?,construction_notes=?,style_tags=?,fabric_tags=?,occasion=?,gender=?,colour_family=?,source_type=?,rights_status=?,source_url=?,photographer=?,consent_ref=?,quality_rating=?,updated_at=? WHERE id=?`,
  ).bind(
    design.title, design.constructionNotes, JSON.stringify(design.styleTags),
    JSON.stringify(design.fabricTags), design.occasion, design.gender,
    design.colourFamily, design.sourceType, design.rightsStatus, design.sourceUrl,
    design.photographer, design.consentRef, design.qualityRating,
    now.toISOString(), id,
  ).run();
  return { ok: true };
}

// --- retrieval -------------------------------------------------------------
/** Tags implied by a brief, via glossary detection + outfit type. */
export function briefTags(brief = {}, editInstruction = '') {
  const text = [brief.outfitType, brief.style, brief.fabric, brief.colour,
    brief.occasion, brief.notes, editInstruction].filter(Boolean).join(' ');
  const briefText = [brief.style, brief.fabric, brief.colour,
    brief.occasion, brief.notes, editInstruction].filter(Boolean).join(' ');
  const keys = detectNigerianTerms(text).map((e) => e.key);
  const briefKeys = detectNigerianTerms(briefText).map((e) => e.key);
  const outfit = String(brief.outfitType || '').toLowerCase();
  const outfitTag = { trouser: 'trousers' }[outfit] || outfit;
  const nativeInBrief = briefKeys.some((k) => NATIVE_STYLE_TAXONOMY.includes(k));
  const modernInBrief = briefKeys.some((k) => MODERN_STYLE_TAXONOMY.includes(k));
  // Mode decides retrieval family: modern briefs must not pull senator
  // references (and vice versa) on a shared fabric tag alone.
  let mode = 'shared';
  if (['suit', 'shirt', 'trousers'].includes(outfitTag)) {
    mode = nativeInBrief && !modernInBrief ? 'native' : 'modern';
  } else if (NATIVE_STYLE_TAXONOMY.includes(outfitTag) || nativeInBrief) {
    mode = 'native';
  } else if (modernInBrief) {
    mode = 'modern';
  }
  let styleTags = keys.filter((k) => STYLE_TAXONOMY.includes(k));
  if (mode === 'modern') {
    styleTags = styleTags.filter((k) => !NATIVE_STYLE_TAXONOMY.includes(k));
  } else if (mode === 'native') {
    styleTags = styleTags.filter((k) => !MODERN_STYLE_TAXONOMY.includes(k));
  }
  if (STYLE_TAXONOMY.includes(outfitTag) && !styleTags.includes(outfitTag)
      && !(mode === 'native' && MODERN_STYLE_TAXONOMY.includes(outfitTag))) {
    styleTags.unshift(outfitTag);
  }
  const fabricTags = keys.filter((k) => FABRIC_TAXONOMY.includes(k));
  const family = mode === 'modern' ? MODERN_STYLE_TAXONOMY
    : mode === 'native' ? NATIVE_STYLE_TAXONOMY : [];
  const primaryStyleTag =
    styleTags.find((t) => family.includes(t)) || styleTags[0] || '';
  styleTags.sort((a, b) =>
    (b === primaryStyleTag) - (a === primaryStyleTag));
  return {
    styleTags, fabricTags, mode, primaryStyleTag,
    occasion: String(brief.occasion || '').toLowerCase(),
  };
}

export function scoreDesign(design, tags) {
  let score = 0;
  for (const t of tags.styleTags) {
    if (design.styleTags.includes(t)) score += t === tags.primaryStyleTag ? 16 : 10;
  }
  for (const t of tags.fabricTags) if (design.fabricTags.includes(t)) score += 4;
  if (tags.occasion && design.occasion && tags.occasion.includes(design.occasion.toLowerCase())) score += 2;
  // Cross-family guard: a modern brief should not be anchored by a native
  // reference (or vice versa) unless it also carries the primary style.
  const designNative = design.styleTags.some((t) => NATIVE_STYLE_TAXONOMY.includes(t));
  const designModern = design.styleTags.some((t) => MODERN_STYLE_TAXONOMY.includes(t));
  if (tags.mode === 'modern' && designNative && !designModern) score -= 12;
  if (tags.mode === 'native' && designModern && !designNative) score -= 12;
  score += (design.quality_rating || 3);
  const total = (design.approved_count || 0) + (design.rejected_count || 0);
  if (total > 0) score += ((design.approved_count || 0) / total) * 4 - 2;
  return score;
}

export async function matchReference(env, brief, editInstruction = '') {
  if (!env?.DB) return null;
  const tags = briefTags(brief, editInstruction);
  if (tags.styleTags.length === 0 && tags.fabricTags.length === 0) return null;
  const approved = await listDesigns(env, { status: 'approved', limit: 500 });
  let best = null;
  let bestScore = 0;
  for (const design of approved) {
    const score = scoreDesign(design, tags);
    // Require at least one style or fabric overlap beyond quality baseline.
    const overlap = tags.styleTags.some((t) => design.styleTags.includes(t))
      || tags.fabricTags.some((t) => design.fabricTags.includes(t));
    if (overlap && score > bestScore) { best = design; bestScore = score; }
  }
  if (!best) return null;
  const image = await getImage(env, best.image_ref_key).catch(() => null);
  if (!image) return null;
  await env.DB.prepare('UPDATE designs SET usage_count = usage_count + 1 WHERE id = ?')
    .bind(best.id).run().catch(() => {});
  return { design: best, image, score: bestScore, tags };
}

export async function recordFeedback(env, { referenceId, tailorId, outcome, now = new Date() }) {
  if (!['approved', 'rejected', 'iterated'].includes(outcome)) {
    return { ok: false, reason: 'outcome must be approved, rejected or iterated' };
  }
  const row = await env.DB.prepare('SELECT id FROM designs WHERE id = ?').bind(referenceId).first();
  if (!row) return { ok: false, reason: 'reference not found' };
  await env.DB.prepare('INSERT INTO feedback (reference_id, tailor_id, outcome, created_at) VALUES (?,?,?,?)')
    .bind(referenceId, tailorId || '', outcome, now.toISOString()).run();
  if (outcome === 'approved') {
    await env.DB.prepare('UPDATE designs SET approved_count = approved_count + 1 WHERE id = ?').bind(referenceId).run();
  } else if (outcome === 'rejected') {
    await env.DB.prepare('UPDATE designs SET rejected_count = rejected_count + 1 WHERE id = ?').bind(referenceId).run();
  }
  return { ok: true };
}

/**
 * Input-image priority (max 4): parent > fabric > gallery style > outfit.
 * existing: [{bytes,mimeType,role}] with parent flagged role 'parent'.
 * Returns ordered list capped at 4 with gallery inserted by priority.
 */
export function applyReferencePriority(existing, galleryImage) {
  const parent = existing.filter((i) => i.role === 'parent');
  const fabric = existing.filter((i) => i.role === 'fabric');
  const outfit = existing.filter((i) => i.role !== 'parent' && i.role !== 'fabric');
  const ordered = [...parent, ...fabric];
  let galleryUsed = false;
  if (galleryImage && ordered.length < 4) {
    ordered.push({ bytes: galleryImage.bytes, mimeType: galleryImage.mimeType, role: 'style-reference' });
    galleryUsed = true;
  }
  for (const img of outfit) {
    if (ordered.length >= 4) break;
    ordered.push(img);
  }
  return { images: ordered.slice(0, 4), galleryUsed };
}
