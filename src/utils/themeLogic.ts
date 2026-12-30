// Pure appearance resolution — unit-tested in test/theme.test.mjs.
export type AppearanceMode = 'system' | 'light' | 'dark';
export type SystemScheme = 'light' | 'dark' | null | undefined;

export function normalizeAppearance(value: unknown): AppearanceMode {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

/** The user's explicit selection always wins; only 'system' follows the OS. */
export function resolveIsDark(appearance: unknown, systemScheme: SystemScheme): boolean {
  const mode = normalizeAppearance(appearance);
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return systemScheme === 'dark';
}

/**
 * Merge a partial settings update over current settings without dropping
 * keys the caller didn't mention (appearance, notificationsEnabled, …).
 * Undefined values never overwrite a stored value.
 */
export function mergeSettings<T extends Record<string, unknown>>(current: T, patch: Partial<T>): T {
  const next: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) next[key] = value;
  }
  return next as T;
}
