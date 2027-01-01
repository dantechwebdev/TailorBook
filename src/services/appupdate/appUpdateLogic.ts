// App update prompt — pure logic, no React Native imports.
// Unit-tested in test/sync-account.test.mjs.
//
// On launch the app asks the service what the newest TailorBook is and
// what the oldest still-supported version is. A newer version earns one
// plain, dismissible card. Only falling below the minimum supported
// version blocks the app, with the honest reason shown. No countdowns,
// no fake urgency, nothing shown when already up to date.

export interface AppUpdateInfo {
  latestVersion: string;
  minSupportedVersion?: string;
  storeUrl?: string;
  /** Optional plain message from the owner, shown as-is when present. */
  message?: string;
  /** Honest reason for the minimum version, when the owner set one. */
  reason?: string;
}

export interface DismissedUpdate {
  version: string;
  dismissedAt: number;
}

export type UpdateDecision =
  | { kind: 'none' }
  | { kind: 'optional'; info: AppUpdateInfo }
  | { kind: 'blocking'; info: AppUpdateInfo };

/** Dismissing the optional card hides it for this long (per version). */
export const UPDATE_DISMISS_MS = 3 * 24 * 60 * 60 * 1000;

export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const length = Math.max(pa.length, pb.length);
  for (let i = 0; i < length; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function asVersion(value: unknown): string | undefined {
  const raw = asString(value);
  if (!raw) return undefined;
  return /^v?\d+(\.\d+){0,3}$/.test(raw) ? raw.replace(/^v/i, '') : undefined;
}

/**
 * Read GET /v1/app-update. Accepts the contract shape
 * { latestVersion, minSupportedVersion, storeUrl, message, reason }
 * and close variants. Returns null when there is nothing trustworthy
 * to act on — the honest empty state is showing nothing.
 */
export function parseAppUpdate(body: unknown): AppUpdateInfo | null {
  if (!isRecord(body)) return null;
  const root = isRecord(body.update) ? body.update : body;
  const latestVersion =
    asVersion(root.latestVersion) ?? asVersion(root.latest) ?? asVersion(root.version);
  if (!latestVersion) return null;
  const storeUrl =
    asString(root.storeUrl) ?? asString(root.androidUrl) ?? asString(root.url);
  return {
    latestVersion,
    minSupportedVersion:
      asVersion(root.minSupportedVersion) ??
      asVersion(root.minimumSupportedVersion) ??
      asVersion(root.minVersion),
    storeUrl: storeUrl && /^https:\/\//.test(storeUrl) ? storeUrl : undefined,
    message: asString(root.message),
    reason: asString(root.reason),
  };
}

export function updateDecision(
  installedVersion: string,
  info: AppUpdateInfo | null,
  dismissed: DismissedUpdate | null,
  nowMs: number = Date.now()
): UpdateDecision {
  if (!info) return { kind: 'none' };
  if (
    info.minSupportedVersion &&
    compareVersions(installedVersion, info.minSupportedVersion) < 0
  ) {
    return { kind: 'blocking', info };
  }
  if (compareVersions(installedVersion, info.latestVersion) >= 0) {
    return { kind: 'none' };
  }
  if (
    dismissed &&
    dismissed.version === info.latestVersion &&
    nowMs - dismissed.dismissedAt < UPDATE_DISMISS_MS
  ) {
    return { kind: 'none' };
  }
  return { kind: 'optional', info };
}
