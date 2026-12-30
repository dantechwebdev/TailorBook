// Worker URL normalization — pure, no RN imports (unit-tested).
//
// Rules: trim, assume https:// when no scheme is typed, strip trailing
// slashes, require https except for localhost / 127.0.0.1 (local dev
// worker), reject credentials, query strings and fragments. Returns the
// normalized URL, or null when the input cannot be a worker address.

export function normalizeWorkerUrl(input: string | null | undefined): string | null {
  if (typeof input !== 'string') return null;
  let raw = input.trim();
  if (!raw) return null;
  if (/\s/.test(raw)) return null;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw)) {
    raw = `https://${raw}`;
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const isLocalhost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (url.protocol !== 'https:' && !(isLocalhost && url.protocol === 'http:')) return null;
  if (!host) return null;
  if (url.username || url.password) return null;
  if (url.search || url.hash) return null;
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.protocol}//${url.host}${path}`;
}

export function isValidWorkerUrl(input: string | null | undefined): boolean {
  return normalizeWorkerUrl(input) !== null;
}
