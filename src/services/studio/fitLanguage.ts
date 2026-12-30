// Fit language — pure, no RN imports (unit-tested).
//
// Turns a customer's measurements into proportion WORDS for the design
// brief ("gently tapered waist, broad shoulders, floor-length") so the
// image model gets silhouette guidance without any raw numbers, names or
// other personal data ever leaving the phone. The output never contains
// digits.
//
// Measurement keys vary by template (chest/bust, waist/trouserWaist,
// topLength/shirtLength/jacketLength, gownLength/agbadaLength, …) and
// custom templates can use anything, so keys are matched generically.
// Values are assumed inches; implausibly large values are treated as
// centimetres and converted.

import type { Measurements } from '../../types';

type Fields = Record<string, number>;

function parseValue(raw: string): number | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;
  // "36 1/2" style fractions.
  const fraction = text.match(/^(\d+(?:\.\d+)?)\s+(\d+)\s*\/\s*(\d+)$/);
  let value: number;
  if (fraction) {
    value = Number(fraction[1]) + Number(fraction[2]) / Number(fraction[3]);
  } else {
    const match = text.match(/-?\d+(?:\.\d+)?/);
    if (!match) return null;
    value = Number(match[0]);
  }
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

/** Merge measurement records into one numeric field map (later wins). */
function collectFields(measurements: Measurements[] | undefined): Fields {
  const fields: Fields = {};
  if (!measurements) return fields;
  for (const record of measurements) {
    if (!record || typeof record.data !== 'object' || record.data === null) continue;
    const parsed: Fields = {};
    for (const [key, raw] of Object.entries(record.data)) {
      const value = parseValue(raw as string);
      if (value !== null) parsed[key.toLowerCase()] = value;
    }
    // No body measurement in inches exceeds this — a record containing
    // such a value was entered in centimetres, so convert the whole
    // record (converting field-by-field would distort proportions).
    const isCentimetres = Object.values(parsed).some((v) => v > 75);
    for (const [key, value] of Object.entries(parsed)) {
      fields[key] = isCentimetres ? value / 2.54 : value;
    }
  }
  return fields;
}

function pick(fields: Fields, ...keys: string[]): number | undefined {
  for (const key of keys) {
    const value = fields[key.toLowerCase()];
    if (value !== undefined) return value;
  }
  return undefined;
}

/**
 * Derive proportion descriptors for the brief. Returns '' when there is
 * nothing usable to describe — the caller simply omits fitLanguage.
 */
export function deriveFitLanguage(
  measurements: Measurements[] | undefined,
  outfitType?: string
): string {
  const f = collectFields(measurements);
  const outfit = (outfitType ?? '').toLowerCase();
  const parts: string[] = [];

  const chest = pick(f, 'chest', 'bust', 'chestSize', 'bustSize');
  const waist = pick(f, 'waist', 'trouserWaist', 'waistSize');
  const hip = pick(f, 'hip', 'hips', 'hipSize');
  const shoulder = pick(f, 'shoulder', 'shoulderWidth', 'shoulders');

  // Overall build from chest/bust.
  if (chest !== undefined) {
    if (chest >= 46) parts.push('fuller build');
    else if (chest <= 34) parts.push('slim build');
  }

  // Torso taper: how much the waist draws in from the chest/bust.
  if (chest !== undefined && waist !== undefined) {
    const taper = chest - waist;
    if (taper >= 7) parts.push('strongly tapered waist with a defined silhouette');
    else if (taper >= 3) parts.push('gently tapered waist');
    else if (taper <= 0) parts.push('straight, relaxed fit through the torso');
  } else if (waist !== undefined && hip !== undefined) {
    const curve = hip - waist;
    if (curve >= 10) parts.push('curved hip line with a defined waist');
    else if (curve >= 6) parts.push('softly curved hip line');
    else if (curve <= 2) parts.push('straight hip line');
  }

  if (shoulder !== undefined) {
    if (shoulder >= 19) parts.push('broad shoulders');
    else if (shoulder <= 15) parts.push('narrow shoulders');
  }

  // Sleeve length.
  const sleeve = pick(f, 'sleeveLength', 'sleeve', 'agbadaSleeve', 'armLength');
  if (sleeve !== undefined) {
    if (sleeve <= 14) parts.push('short sleeves');
    else if (sleeve <= 21) parts.push('three-quarter sleeves');
    else if (sleeve >= 27) parts.push('extra-long sleeves');
    else parts.push('full-length sleeves');
  }

  const isLongGarment =
    outfit.includes('gown') || outfit.includes('agbada') || outfit.includes('kaftan') ||
    outfit.includes('dress') || outfit.includes('skirt');
  const garmentLength = pick(
    f, 'gownLength', 'agbadaLength', 'dressLength', 'skirtLength', 'kaftanLength', 'fullLength'
  );
  const topLength = pick(
    f, 'topLength', 'shirtLength', 'jacketLength', 'innerwearLength', 'blouseLength'
  );
  const trouserLength = pick(f, 'trouserLength', 'pantLength', 'legLength');

  if (garmentLength !== undefined && (isLongGarment || topLength === undefined)) {
    if (garmentLength >= 58) parts.push('floor-length garment');
    else if (garmentLength >= 50) parts.push('ankle-length garment');
    else if (garmentLength >= 42) parts.push('calf-length garment');
    else if (garmentLength >= 36) parts.push('knee-length garment');
    else parts.push('above-the-knee garment');
  } else if (topLength !== undefined) {
    if (topLength >= 33) parts.push('long top falling past the hips');
    else if (topLength >= 27) parts.push('regular-length top');
    else parts.push('shorter, cropped-style top');
  }

  if (trouserLength !== undefined && !isLongGarment) {
    if (trouserLength >= 44) parts.push('extra-long trousers');
    else if (trouserLength <= 38) parts.push('cropped, ankle-grazing trousers');
    else parts.push('full-length trousers');
  }

  return parts.join(', ');
}
