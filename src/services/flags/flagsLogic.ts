// Feature flags groundwork — pure logic, no React Native imports.
// Unit-tested in test/sync-account.test.mjs.
//
// GET /v1/flags tells the app about the free pilot: whether this account
// is in the pilot cohort and what plain caps apply (for example AI Studio
// samples per day). Offline or unanswered, the defaults are honest: core
// TailorBook stays free on this phone, no pilot badge is claimed, and no
// cap is invented.

export interface FeatureFlags {
  /** Account is in the free pilot cohort. */
  pilotCohort: boolean;
  /** AI Studio samples per day for this account, when the service says. */
  studioDailyCap?: number;
  /** Any other boolean switches the service sends, kept for later use. */
  switches: Record<string, boolean>;
}

export const DEFAULT_FLAGS: FeatureFlags = {
  pilotCohort: false,
  switches: {},
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asPositiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : undefined;
}

/**
 * Read GET /v1/flags. Accepts { pilotCohort, studioDailyCap, flags: {...} }
 * and close variants (pilot, cohort, caps.studioDaily). Anything unknown
 * or malformed falls back to the honest defaults.
 */
export function parseFlags(body: unknown): FeatureFlags {
  if (!isRecord(body)) return { ...DEFAULT_FLAGS, switches: {} };
  const root = isRecord(body.flags) && !('pilotCohort' in body) && !('pilot' in body)
    ? { ...body, ...(body.flags as Record<string, unknown>) }
    : body;
  const nested = isRecord(root.flags) ? root.flags : {};
  const caps = isRecord(root.caps) ? root.caps : {};

  const switches: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(nested)) {
    if (typeof value === 'boolean') switches[key] = value;
  }

  const pilotCohort =
    root.pilotCohort === true ||
    root.pilot === true ||
    root.cohort === 'pilot' ||
    switches.pilotCohort === true ||
    switches.pilot === true;

  const studioDailyCap =
    asPositiveInt(root.studioDailyCap) ??
    asPositiveInt(caps.studioDaily) ??
    asPositiveInt(caps.studioDailyCap) ??
    asPositiveInt(root.studioCap);

  return { pilotCohort, studioDailyCap, switches };
}

/** Plain caps sentence, or null when the service set no cap. */
export function plainCapMessage(flags: FeatureFlags): string | null {
  if (!flags.studioDailyCap) return null;
  return flags.pilotCohort
    ? `Early free group: up to ${flags.studioDailyCap} AI Studio samples a day on your account.`
    : `Up to ${flags.studioDailyCap} AI Studio samples a day on your account.`;
}

/** Plain pilot line for the signed-in card, or null outside the pilot. */
export function pilotMessage(flags: FeatureFlags): string | null {
  if (!flags.pilotCohort) return null;
  return "You're in the early free group. Everything on this phone stays free while we test together.";
}
