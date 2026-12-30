// Tailor Studio pure logic — no RN imports (unit-tested).
// Brief building, fine-tune chips, concept status transitions and the
// WhatsApp caption. Nothing here touches the network, disk or UI.

import type { Job, Measurements, StudioConcept, StudioConceptStatus } from '../../types';
import { deriveFitLanguage } from './fitLanguage';
import type { StudioBrief } from './studioTypes';

export type { StudioBrief } from './studioTypes';

// ─── Brief building ───────────────────────────────────────────────────────────

export interface BriefOverrides extends Partial<StudioBrief> {}

/**
 * Remove anything identifying from free-text notes before they join a
 * brief: the customer's name, their phone, and any long digit run
 * (phone numbers, account numbers) the tailor may have typed.
 */
export function scrubBriefNotes(notes: string, job?: Pick<Job, 'customerName' | 'customerPhone'>): string {
  let out = notes;
  if (job?.customerName) {
    for (const part of job.customerName.split(/\s+/)) {
      if (part.length >= 3) out = out.split(part).join('');
    }
  }
  if (job?.customerPhone) out = out.split(job.customerPhone).join('');
  out = out.replace(/\+?\d[\d\s-]{6,}\d/g, '');
  return out.replace(/\s{2,}/g, ' ').trim();
}

/**
 * Build the worker brief from a job + measurements. Customer name, phone
 * and address are never included; job notes are scrubbed of identifiers.
 * Studio-screen fields (colour, occasion, styleMode, design notes) come
 * in through `overrides` and win over job-derived values.
 */
export function buildBriefFromJob(
  job: Job,
  measurements?: Measurements[],
  overrides?: BriefOverrides
): StudioBrief {
  const brief: StudioBrief = {
    outfitType: job.outfitType || undefined,
    style: job.style || undefined,
    fabric: job.fabric || undefined,
    fitLanguage: deriveFitLanguage(measurements, job.outfitType) || undefined,
    notes: job.notes ? scrubBriefNotes(job.notes, job) || undefined : undefined,
  };
  if (overrides) {
    for (const [key, value] of Object.entries(overrides)) {
      if (value !== undefined && value !== '') {
        (brief as Record<string, unknown>)[key] = value;
      }
    }
  }
  // Drop empty fields so the worker payload stays clean.
  for (const key of Object.keys(brief) as Array<keyof StudioBrief>) {
    if (brief[key] === undefined || brief[key] === '') delete brief[key];
  }
  return brief;
}

/** Serialize a brief for StudioConcept.briefJson. */
export function serializeBrief(brief: StudioBrief): string {
  return JSON.stringify(brief);
}

/** Parse StudioConcept.briefJson back; null when absent/unreadable. */
export function parseBriefJson(briefJson: string | null | undefined): StudioBrief | null {
  if (!briefJson) return null;
  try {
    const parsed = JSON.parse(briefJson);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    const brief: StudioBrief = {};
    const stringFields = ['outfitType', 'style', 'fabric', 'colour', 'occasion', 'fitLanguage', 'notes'] as const;
    for (const field of stringFields) {
      if (typeof parsed[field] === 'string' && parsed[field]) brief[field] = parsed[field];
    }
    const modes = ['luxury', 'minimalist', 'traditional', 'modern', 'streetwear'];
    if (typeof parsed.styleMode === 'string' && modes.includes(parsed.styleMode)) {
      brief.styleMode = parsed.styleMode as StudioBrief['styleMode'];
    }
    return brief;
  } catch {
    return null;
  }
}

// ─── Fine-tune chips ──────────────────────────────────────────────────────────

export type FineTuneCategory =
  | 'neckline'
  | 'sleeves'
  | 'embroidery'
  | 'colour'
  | 'fabric'
  | 'length'
  | 'fit';

export interface FineTuneChip {
  id: string;
  label: string;
  category: FineTuneCategory;
  /**
   * Edit instruction sent to the worker with the parent image. `{value}`
   * is filled from tailor input (e.g. the new colour) via
   * applyChipInstruction; chips without it need no input.
   */
  instruction: string;
  needsValue?: boolean;
  valuePlaceholder?: string;
}

const KEEP_REST = 'Keep everything else in the design exactly the same.';

export const FINE_TUNE_CHIPS: FineTuneChip[] = [
  // Neckline
  { id: 'neckline-round', label: 'Round neck', category: 'neckline',
    instruction: `Change the neckline to a clean round neck. ${KEEP_REST}` },
  { id: 'neckline-v', label: 'V-neck', category: 'neckline',
    instruction: `Change the neckline to an elegant V-neck. ${KEEP_REST}` },
  { id: 'neckline-mandarin', label: 'Mandarin collar', category: 'neckline',
    instruction: `Change the collar to a mandarin collar. ${KEEP_REST}` },
  { id: 'neckline-boat', label: 'Boat neck', category: 'neckline',
    instruction: `Change the neckline to a wide boat neck. ${KEEP_REST}` },
  // Sleeves
  { id: 'sleeves-long', label: 'Long sleeves', category: 'sleeves',
    instruction: `Change to full-length long sleeves. ${KEEP_REST}` },
  { id: 'sleeves-short', label: 'Short sleeves', category: 'sleeves',
    instruction: `Change to short sleeves. ${KEEP_REST}` },
  { id: 'sleeves-three-quarter', label: 'Three-quarter sleeves', category: 'sleeves',
    instruction: `Change to three-quarter sleeves ending below the elbow. ${KEEP_REST}` },
  { id: 'sleeves-wide', label: 'Wide flowing sleeves', category: 'sleeves',
    instruction: `Change to wide, flowing sleeves in the agbada style. ${KEEP_REST}` },
  { id: 'sleeves-sleeveless', label: 'Sleeveless', category: 'sleeves',
    instruction: `Make the design sleeveless with a clean armhole finish. ${KEEP_REST}` },
  // Embroidery
  { id: 'embroidery-add-chest', label: 'Add chest embroidery', category: 'embroidery',
    instruction: `Add refined embroidery across the chest and neckline. ${KEEP_REST}` },
  { id: 'embroidery-cuffs', label: 'Embroidery on cuffs', category: 'embroidery',
    instruction: `Add matching embroidery detail on the cuffs. ${KEEP_REST}` },
  { id: 'embroidery-reduce', label: 'Reduce embroidery', category: 'embroidery',
    instruction: `Reduce the embroidery to a subtle, minimal detail. ${KEEP_REST}` },
  { id: 'embroidery-remove', label: 'No embroidery', category: 'embroidery',
    instruction: `Remove all embroidery for a clean, plain finish. ${KEEP_REST}` },
  // Colour / fabric swaps (tailor supplies the value)
  { id: 'colour-swap', label: 'Change colour', category: 'colour',
    instruction: `Change the main colour of the outfit to {value}. ${KEEP_REST}`,
    needsValue: true, valuePlaceholder: 'e.g. deep emerald green' },
  { id: 'fabric-swap', label: 'Change fabric', category: 'fabric',
    instruction: `Change the fabric to {value}, showing its real texture and drape. ${KEEP_REST}`,
    needsValue: true, valuePlaceholder: 'e.g. lace, ankara, guinea brocade' },
  // Length
  { id: 'length-longer', label: 'Make it longer', category: 'length',
    instruction: `Make the garment noticeably longer. ${KEEP_REST}` },
  { id: 'length-shorter', label: 'Make it shorter', category: 'length',
    instruction: `Make the garment noticeably shorter. ${KEEP_REST}` },
  // Fit
  { id: 'fit-tapered', label: 'More tapered fit', category: 'fit',
    instruction: `Make the fit more tapered and shaped to the body. ${KEEP_REST}` },
  { id: 'fit-relaxed', label: 'More relaxed fit', category: 'fit',
    instruction: `Make the fit more relaxed with extra ease through the body. ${KEEP_REST}` },
];

/** Fill a chip's instruction template with the tailor's value, if any. */
export function applyChipInstruction(chip: FineTuneChip, value?: string): string {
  const trimmed = value?.trim();
  if (chip.instruction.includes('{value}')) {
    if (!trimmed) throw new Error(`"${chip.label}" needs a value first (e.g. ${chip.valuePlaceholder ?? 'your choice'}).`);
    return chip.instruction.replace('{value}', trimmed);
  }
  return trimmed ? `${chip.instruction} Detail: ${trimmed}.` : chip.instruction;
}

// ─── Concept status transitions ───────────────────────────────────────────────

const STATUS_TRANSITIONS: Record<StudioConceptStatus, StudioConceptStatus[]> = {
  draft: ['sent', 'approved'],
  sent: ['approved', 'changes_requested', 'draft'],
  changes_requested: ['draft', 'sent'],
  approved: ['draft', 'changes_requested'],
};

export function conceptStatusOf(concept: Pick<StudioConcept, 'status'>): StudioConceptStatus {
  return concept.status ?? 'draft';
}

/** Statuses the UI may offer next for a concept in `from` (same = no-op). */
export function nextConceptStatuses(from: StudioConceptStatus): StudioConceptStatus[] {
  return [...STATUS_TRANSITIONS[from]];
}

export function canTransitionConceptStatus(
  from: StudioConceptStatus,
  to: StudioConceptStatus
): boolean {
  return from === to || STATUS_TRANSITIONS[from].includes(to);
}

/**
 * Return a copy of the concept moved to `to`. Throws on an invalid
 * transition so UI bugs surface instead of silently corrupting state.
 */
export function applyConceptStatus<T extends StudioConcept>(concept: T, to: StudioConceptStatus): T {
  const from = conceptStatusOf(concept);
  if (!canTransitionConceptStatus(from, to)) {
    throw new Error(`A concept that is "${from}" cannot move directly to "${to}".`);
  }
  return { ...concept, status: to };
}

export function conceptStatusLabel(status: StudioConceptStatus): string {
  switch (status) {
    case 'draft': return 'Draft';
    case 'sent': return 'Sent to customer';
    case 'approved': return 'Approved';
    case 'changes_requested': return 'Changes requested';
  }
}

// ─── WhatsApp caption ─────────────────────────────────────────────────────────

export interface WhatsAppCaptionInput {
  customerName?: string;
  outfitType?: string;
  shopName?: string;
}

/**
 * Caption to accompany a design sample sent to the customer. Includes the
 * AI-sample disclaimer so expectations stay honest: it previews the
 * direction, it is not a photo of the finished garment.
 */
export function whatsappCaption(input: WhatsAppCaptionInput = {}): string {
  const firstName = input.customerName?.trim().split(/\s+/)[0];
  const greeting = firstName ? `Hello ${firstName}!` : 'Hello!';
  const outfit = input.outfitType?.trim();
  const subject = outfit ? `your ${outfit}` : 'your outfit';
  const signOff = input.shopName?.trim() ? `\n\n— ${input.shopName.trim()}` : '';
  return (
    `${greeting} Here is a design sample for ${subject}. ` +
    `Please take a look and tell me if you love this direction, or what you would like changed ` +
    `(colour, neckline, sleeves, embroidery…).\n\n` +
    `Please note: this is an AI-generated sample to preview the design — ` +
    `the final fabric, fit and finishing may vary slightly from the picture.${signOff}`
  );
}
