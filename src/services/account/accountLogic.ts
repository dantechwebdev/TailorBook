// Account logic — pure, no React Native imports.
// Unit-tested in test/sync-account.test.mjs.
//
// Plain language is a hard rule: nothing here may hand the tailor a
// technical word. Server replies are mapped to sentences a busy tailor
// understands, and unknown failures fall back to honest generic copy.

export interface AccountUser {
  id: string;
  email: string;
  displayName?: string;
  provider: 'email' | 'google';
}

export interface AccountSession {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds when the access token stops working. */
  expiresAt: number;
  user: AccountUser;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const value = normalizeEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 254;
}

/** Plain problem sentence for an email field, or null when it looks fine. */
export function emailProblem(email: string): string | null {
  if (!email.trim()) return 'Type your email address.';
  if (!isValidEmail(email)) return 'That email does not look complete. Check it and try again.';
  return null;
}

export function passwordProblem(password: string): string | null {
  if (!password) return 'Choose a password.';
  if (password.length < 8) return 'Use at least 8 characters so your account stays safe.';
  return null;
}

export function codeProblem(code: string): string | null {
  const digits = code.replace(/\D/g, '');
  if (!digits) return 'Type the 6 numbers we sent to your email.';
  if (digits.length !== 6) return 'The code is 6 numbers. Check your email and type all 6.';
  return null;
}

export function normalizeCode(code: string): string {
  return code.replace(/\D/g, '').slice(0, 6);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

export function parseAccountUser(body: unknown): AccountUser | null {
  const root = isRecord(body) ? body : {};
  const raw = isRecord(root.user) ? root.user : isRecord(root.account) ? root.account : root;
  const email = asString(raw.email);
  if (!email) return null;
  const providerRaw = asString(raw.provider)?.toLowerCase();
  return {
    id: asString(raw.id) ?? email,
    email,
    displayName: asString(raw.displayName) ?? asString(raw.name),
    provider: providerRaw === 'google' ? 'google' : 'email',
  };
}

/**
 * Read a session out of an auth reply. Accepts the contract shape
 * { accessToken, refreshToken, expiresIn, user } and close variants so a
 * small backend naming difference never strands the tailor.
 */
export function parseSession(body: unknown, nowMs: number = Date.now()): AccountSession | null {
  if (!isRecord(body)) return null;
  const nested = isRecord(body.session) ? body.session : body;
  const accessToken =
    asString(nested.accessToken) ?? asString(nested.access_token) ?? asString(nested.token);
  const refreshToken =
    asString(nested.refreshToken) ?? asString(nested.refresh_token) ?? accessToken;
  const user = parseAccountUser(body) ?? parseAccountUser(nested);
  if (!accessToken || !refreshToken || !user) return null;

  let expiresAt = nowMs + 60 * 60 * 1000;
  const expiresIn = nested.expiresIn ?? nested.expires_in;
  if (typeof expiresIn === 'number' && expiresIn > 0) {
    expiresAt = nowMs + expiresIn * 1000;
  } else if (typeof nested.expiresAt === 'number' && nested.expiresAt > 0) {
    expiresAt = nested.expiresAt > 1e12 ? nested.expiresAt : nested.expiresAt * 1000;
  } else if (typeof nested.expiresAt === 'string') {
    const parsed = Date.parse(nested.expiresAt);
    if (!Number.isNaN(parsed)) expiresAt = parsed;
  }
  return { accessToken, refreshToken, expiresAt, user };
}

/** True when an auth reply is asking for the email code step. */
export function needsVerification(body: unknown): boolean {
  if (!isRecord(body)) return false;
  if (body.needsVerification === true || body.verificationRequired === true) return true;
  const code = asString(body.code)?.toLowerCase() ?? '';
  const error = asString(body.error)?.toLowerCase() ?? '';
  return (
    code.includes('verif') ||
    error.includes('verif') ||
    error.includes('confirm your email') ||
    error.includes('check your email')
  );
}

const TECHNICAL_WORDS =
  /\b(token|worker|api|server|url|json|database|endpoint|sqlite|sync|provider|oauth|jwt|http|status code)\b/i;

/**
 * Turn a failed account reply into one plain sentence. A short, plain
 * message from the service is kept; anything technical is replaced.
 */
export function plainAuthError(
  status: number,
  body: unknown,
  context: 'create' | 'signIn' | 'code' | 'google' | 'delete' | 'save'
): string {
  const raw = isRecord(body)
    ? asString(body.message) ?? asString(body.error)
    : undefined;
  const code = isRecord(body) ? (asString(body.code)?.toLowerCase() ?? '') : '';
  const haystack = `${code} ${raw ?? ''}`.toLowerCase();

  if (status === 0) {
    return 'No internet connection right now. Your records are safe on this phone — try again when you are back online.';
  }
  if (haystack.includes('already') && (haystack.includes('exist') || haystack.includes('registered') || haystack.includes('account'))) {
    return 'An account with this email already exists. Sign in instead.';
  }
  if (
    (haystack.includes('invalid') && haystack.includes('code')) ||
    haystack.includes('wrong code') ||
    (haystack.includes('expired') && haystack.includes('code'))
  ) {
    return 'That code is not right, or it has expired. Check your email, or ask for a new code.';
  }
  if (status === 401 || status === 403) {
    if (context === 'signIn') return 'That email or password is not right. Check both and try again.';
    if (context === 'code') return 'That code is not right, or it has expired. Check your email, or ask for a new code.';
    if (context === 'google') return 'Google sign-in did not finish. Try again, or use email below.';
    return 'Please sign in again to continue.';
  }
  if (status === 404 && context === 'signIn') {
    return 'We could not find an account with this email. Create a free account instead.';
  }
  if (status === 409) {
    return 'An account with this email already exists. Sign in instead.';
  }
  if (status === 429) {
    return 'Too many tries just now. Wait a few minutes, then try again.';
  }
  if (status >= 500) {
    return 'Something went wrong on our side. Your records are safe on this phone — try again in a few minutes.';
  }
  if (raw && raw.length <= 140 && !TECHNICAL_WORDS.test(raw)) {
    return raw.endsWith('.') || raw.endsWith('!') ? raw : `${raw}.`;
  }
  switch (context) {
    case 'create':
      return 'We could not create your account just now. Check your email and password, then try again.';
    case 'signIn':
      return 'We could not sign you in just now. Check your email and password, then try again.';
    case 'code':
      return 'That code did not work. Check your email, or ask for a new code.';
    case 'google':
      return 'Google sign-in did not finish. Try again, or use email below.';
    case 'delete':
      return 'We could not delete your account just now. Try again in a few minutes.';
    case 'save':
      return 'Your records are safe on this phone and will save online when the connection is back.';
  }
}

export interface SaveStatus {
  label: 'Saved online' | 'Waiting';
  detail: string;
}

/** Plain save-online status for the signed-in card. */
export function saveStatus(pendingCount: number, lastSavedAt: string | null): SaveStatus {
  if (pendingCount > 0) {
    return {
      label: 'Waiting',
      detail:
        pendingCount === 1
          ? '1 change is waiting to save online. It will go by itself when you have internet.'
          : `${pendingCount} changes are waiting to save online. They will go by themselves when you have internet.`,
    };
  }
  if (lastSavedAt) {
    const when = new Date(lastSavedAt);
    const today = new Date();
    const sameDay =
      when.getFullYear() === today.getFullYear() &&
      when.getMonth() === today.getMonth() &&
      when.getDate() === today.getDate();
    const time = when.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' });
    return {
      label: 'Saved online',
      detail: sameDay
        ? `A safe copy of your records was saved online today at ${time}.`
        : `A safe copy of your records was saved online on ${when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at ${time}.`,
    };
  }
  return {
    label: 'Saved online',
    detail: 'A safe copy of your records is kept online with your account.',
  };
}

/** Ids the service confirmed from a save reply; null means "all sent". */
export function acceptedEntryIds(body: unknown): string[] | null {
  if (!isRecord(body)) return null;
  const list = body.accepted ?? body.saved ?? body.received;
  if (!Array.isArray(list)) return null;
  return list.filter((id): id is string => typeof id === 'string');
}
