/**
 * Garment-aware workflow logic — the app carries context forward instead of
 * re-interviewing the tailor. Pure functions, unit-tested.
 */

export const GARMENT_TEMPLATE_MAP: Record<string, string> = {
  Senator: 'mens_senator',
  Suit: 'suit',
  Kaftan: 'kaftan',
  Gown: 'womens_gown',
  Shirt: 'shirt',
  Trouser: 'trouser',
  Blouse: 'blouse',
  Skirt: 'skirt',
  Agbada: 'agbada',
  Other: 'custom',
};

/** Template for a garment; unknown/custom garment names get the generic set. */
export function templateForGarment(outfitType: string): string {
  return GARMENT_TEMPLATE_MAP[outfitType] ?? 'custom';
}

/**
 * Switching templates merges by field key — typed values are never wiped.
 * Existing non-empty values win; incoming fills the gaps.
 */
export function mergeMeasurementData(
  current: Record<string, string>,
  incoming: Record<string, string>,
): Record<string, string> {
  const merged = { ...incoming };
  for (const [key, value] of Object.entries(current)) {
    if (value.trim().length > 0) merged[key] = value;
  }
  return merged;
}

export interface PricedJob {
  outfitType: string;
  price: number;
}

/** Median price the tailor actually charged for this garment, or null. */
export function medianPriceForGarment(jobs: PricedJob[], outfitType: string): number | null {
  const prices = jobs
    .filter((j) => j.outfitType === outfitType && j.price > 0)
    .map((j) => j.price)
    .sort((a, b) => a - b);
  if (prices.length === 0) return null;
  const mid = Math.floor(prices.length / 2);
  return prices.length % 2 === 1 ? prices[mid] : Math.round((prices[mid - 1] + prices[mid]) / 2);
}

const FALLBACK_PRICES = [15000, 25000, 35000, 50000, 75000, 100000];

/**
 * Quick-price chips around the tailor's own median for this garment
 * (rounded to the nearest ₦1,000), or the generic ladder with no history.
 */
export function suggestedPrices(jobs: PricedJob[], outfitType: string): number[] {
  const median = medianPriceForGarment(jobs, outfitType);
  if (!median) return FALLBACK_PRICES;
  const round = (n: number) => Math.max(1000, Math.round(n / 1000) * 1000);
  const chips = [0.7, 0.85, 1, 1.2, 1.5].map((f) => round(median * f));
  return [...new Set(chips)].sort((a, b) => a - b);
}

/** Sensible default delivery window (days) per garment complexity. */
export function defaultDeliveryDays(outfitType: string): number {
  switch (outfitType) {
    case 'Trouser':
    case 'Skirt':
    case 'Shirt':
    case 'Blouse':
      return 7;
    case 'Senator':
    case 'Kaftan':
      return 14;
    case 'Suit':
    case 'Gown':
      return 21;
    case 'Agbada':
      return 30;
    default:
      return 14;
  }
}

/** The slice of the new-job draft that decides whose measurements attach. */
export interface DraftMeasurementContext {
  customer: { id: string } | null;
  isNewCustomer: boolean;
  newCustomerName: string;
  newCustomerPhone: string;
  outfitType: string;
  measurementId: string;
  draftMeasurement: { template: string } | null;
}

/**
 * Apply a patch to the new-job draft without ever carrying one person's
 * (or one garment's) measurements onto another.
 *
 * Changing the customer — a different saved customer, switching between a
 * saved and a brand-new customer, or retyping the new customer's name/phone
 * after measurements were taken — clears the attached set. Changing the
 * garment to one that uses a different measurement template clears it too,
 * so the measurements step reloads the right saved set for the new
 * customer + garment instead of silently keeping the old one. Renaming a
 * custom garment (same template) keeps the typed values.
 */
export function applyDraftPatch<T extends DraftMeasurementContext>(
  prev: T,
  patch: Partial<T>,
): T {
  const next = { ...prev, ...patch };
  const customerChanged =
    next.customer?.id !== prev.customer?.id ||
    next.isNewCustomer !== prev.isNewCustomer ||
    (next.isNewCustomer &&
      (next.newCustomerName.trim() !== prev.newCustomerName.trim() ||
        next.newCustomerPhone.trim() !== prev.newCustomerPhone.trim()));
  const garmentTemplateChanged =
    templateForGarment(next.outfitType) !== templateForGarment(prev.outfitType);
  const measurementPatchInSameUpdate =
    'measurementId' in patch || 'draftMeasurement' in patch;
  if ((customerChanged || garmentTemplateChanged) && !measurementPatchInSameUpdate) {
    next.measurementId = '' as T['measurementId'];
    next.draftMeasurement = null;
  }
  return next;
}

/**
 * Last line of defence at save time: a saved measurement set may only
 * attach to a job for the customer it belongs to. Returns the id to store,
 * or undefined when the set belongs to someone else (or is gone).
 */
export function attachableMeasurementId(
  measurementId: string | undefined,
  customerId: string,
  sets: { id: string; customerId: string }[],
): string | undefined {
  if (!measurementId) return undefined;
  const set = sets.find((m) => m.id === measurementId);
  return set && set.customerId === customerId ? set.id : undefined;
}
