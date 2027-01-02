// TailorBook account — Google sign-in or email + password, with an email
// code to confirm new email accounts. No SMS, ever.
//
// Talks to the same service as AI Studio. Session details live in secure
// storage on the phone; the tailor only ever sees plain sentences.
//
// Contract:
//   POST   /v1/auth/google   { idToken }
//   POST   /v1/auth/register { email, password }   -> sends email code
//   POST   /v1/auth/verify   { email, code }       -> session
//   POST   /v1/auth/login    { email, password }   -> session
//   POST   /v1/auth/refresh  { refreshToken }      -> session
//   GET    /v1/account                             -> account
//   DELETE /v1/account
//   POST   /v1/sync/push     { entries: [...] }    -> { accepted: [ids] }

import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { GoogleSignin, isErrorWithCode, statusCodes } from '@react-native-google-signin/google-signin';
import { STUDIO_SERVICE_URL } from '../studio/studioConfig';
import {
  AccountSession,
  AccountUser,
  acceptedEntryIds,
  needsVerification,
  normalizeCode,
  normalizeEmail,
  parseAccountUser,
  parseSession,
  plainAuthError,
} from './accountLogic';
import {
  countOutboxEntries,
  getOutboxEntries,
  getSettings,
  markOutboxAttempts,
  removeOutboxEntries,
  saveSettings,
} from '../../utils/database';

const SESSION_KEY = 'tailorbook.account.session';

/**
 * Native Google sign-in. The app is configured with the Web client ID
 * (EXPO_PUBLIC_GOOGLE_CLIENT_ID, set in eas.json build profiles and
 * documented in .env.example) so the ID token's audience is the Web
 * client, which the Worker verifies. The Android OAuth client
 * (package + signing SHA-1) authorizes this app to request it.
 * Client IDs are not secrets; no client secret is used anywhere.
 */
export function googleClientId(): string {
  return (process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID ?? '').trim();
}

export function googleSignInReady(): boolean {
  return googleClientId().length > 0;
}

// ─── Session storage ──────────────────────────────────────────────────────────

async function readStoredSession(): Promise<AccountSession | null> {
  try {
    let raw: string | null = null;
    if (Platform.OS === 'web') {
      raw = globalThis.localStorage?.getItem(SESSION_KEY) ?? null;
    } else if (await SecureStore.isAvailableAsync()) {
      raw = await SecureStore.getItemAsync(SESSION_KEY);
    }
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AccountSession;
    if (!parsed?.accessToken || !parsed?.refreshToken || !parsed?.user?.email) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function storeSession(session: AccountSession | null): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (session) globalThis.localStorage?.setItem(SESSION_KEY, JSON.stringify(session));
      else globalThis.localStorage?.removeItem(SESSION_KEY);
      return;
    }
    if (session) await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
    else await SecureStore.deleteItemAsync(SESSION_KEY);
  } catch {
    // Best effort: a session that cannot be stored still works this visit.
  }
}

export async function loadSession(): Promise<AccountSession | null> {
  return readStoredSession();
}

export async function signOut(): Promise<void> {
  await storeSession(null);
  if (Platform.OS !== 'web') {
    try {
      configureGoogleSignIn();
      await GoogleSignin.signOut();
    } catch {
      // Already signed out of Google, or Play Services unavailable.
      // The TailorBook session above is what matters.
    }
  }
}

// ─── HTTP ─────────────────────────────────────────────────────────────────────

interface Reply {
  status: number;
  body: unknown;
}

async function call(
  path: string,
  options: { method?: string; body?: unknown; accessToken?: string } = {}
): Promise<Reply> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(`${STUDIO_SERVICE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(options.accessToken
          ? { Authorization: `Bearer ${options.accessToken}` }
          : {}),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    });
    const body = await response.json().catch(() => null);
    return { status: response.status, body };
  } catch {
    return { status: 0, body: null };
  } finally {
    clearTimeout(timer);
  }
}

function isOk(status: number): boolean {
  return status >= 200 && status < 300;
}

async function finishSignIn(
  reply: Reply,
  context: 'create' | 'signIn' | 'code' | 'google'
): Promise<AccountSession> {
  const session = isOk(reply.status) ? parseSession(reply.body) : null;
  if (!session) {
    throw new Error(plainAuthError(reply.status, reply.body, context));
  }
  await storeSession(session);
  return session;
}

// ─── Email + password ─────────────────────────────────────────────────────────

export type RegisterOutcome =
  | { kind: 'verify' }
  | { kind: 'session'; session: AccountSession };

/** Create an account. Normally replies 'verify' — a code goes to the email. */
export async function register(email: string, password: string): Promise<RegisterOutcome> {
  const reply = await call('/v1/auth/register', {
    method: 'POST',
    body: { email: normalizeEmail(email), password },
  });
  if (isOk(reply.status)) {
    const session = parseSession(reply.body);
    if (session) {
      await storeSession(session);
      return { kind: 'session', session };
    }
    return { kind: 'verify' };
  }
  throw new Error(plainAuthError(reply.status, reply.body, 'create'));
}

/** Ask for a fresh email code (same door as register, no new password). */
export async function resendCode(email: string, password: string): Promise<void> {
  await register(email, password);
}

export async function verifyCode(email: string, code: string): Promise<AccountSession> {
  const reply = await call('/v1/auth/verify', {
    method: 'POST',
    body: { email: normalizeEmail(email), code: normalizeCode(code) },
  });
  return finishSignIn(reply, 'code');
}

export type LoginOutcome =
  | { kind: 'verify' }
  | { kind: 'session'; session: AccountSession };

export async function login(email: string, password: string): Promise<LoginOutcome> {
  const reply = await call('/v1/auth/login', {
    method: 'POST',
    body: { email: normalizeEmail(email), password },
  });
  if (isOk(reply.status)) {
    const session = parseSession(reply.body);
    if (session) {
      await storeSession(session);
      return { kind: 'session', session };
    }
  }
  if (needsVerification(reply.body)) return { kind: 'verify' };
  throw new Error(plainAuthError(reply.status, reply.body, 'signIn'));
}

// ─── Google ───────────────────────────────────────────────────────────────────

let googleConfigured = false;

function configureGoogleSignIn(): void {
  if (googleConfigured) return;
  GoogleSignin.configure({ webClientId: googleClientId() });
  googleConfigured = true;
}

export async function signInWithGoogle(): Promise<AccountSession> {
  if (!googleClientId() || Platform.OS === 'web') {
    throw new Error('Google sign-in is not ready yet. Your records stay safe on this phone.');
  }
  let idToken: string | null;
  try {
    configureGoogleSignIn();
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (response.type === 'cancelled') {
      throw new Error(
        'Google sign-in was cancelled. Nothing changed — your records are safe on this phone.'
      );
    }
    idToken = response.data.idToken;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Google sign-in')) throw error;
    if (isErrorWithCode(error) && error.code === statusCodes.SIGN_IN_CANCELLED) {
      throw new Error(
        'Google sign-in was cancelled. Nothing changed — your records are safe on this phone.'
      );
    }
    if (isErrorWithCode(error) && error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
      throw new Error(
        'Google sign-in needs Google Play services on this phone. Your records stay safe on this phone.'
      );
    }
    throw new Error('Google sign-in did not finish. Try again in a few minutes.');
  }
  if (!idToken) {
    throw new Error('Google sign-in did not finish. Try again in a few minutes.');
  }
  const reply = await call('/v1/auth/google', {
    method: 'POST',
    body: { idToken },
  });
  return finishSignIn(reply, 'google');
}

// ─── Session upkeep ───────────────────────────────────────────────────────────

async function refreshSession(session: AccountSession): Promise<AccountSession | null> {
  const reply = await call('/v1/auth/refresh', {
    method: 'POST',
    body: { refreshToken: session.refreshToken },
  });
  if (!isOk(reply.status)) return null;
  const next = parseSession(reply.body);
  if (!next) return null;
  // Some services rotate only the access half; keep the known identity.
  const merged: AccountSession = {
    ...next,
    refreshToken: next.refreshToken || session.refreshToken,
    user: next.user.email ? next.user : session.user,
  };
  await storeSession(merged);
  return merged;
}

/** A session whose access half is fresh, refreshing quietly when needed. */
export async function freshSession(): Promise<AccountSession | null> {
  const session = await readStoredSession();
  if (!session) return null;
  if (session.expiresAt > Date.now() + 60_000) return session;
  const refreshed = await refreshSession(session);
  if (refreshed) return refreshed;
  // Refresh failed (offline or revoked). Keep the stored session so the
  // tailor still sees their account; saving online will retry and only a
  // clear refusal signs them out.
  return session;
}

export async function getAccount(): Promise<AccountUser | null> {
  const session = await freshSession();
  if (!session) return null;
  let reply = await call('/v1/account', { accessToken: session.accessToken });
  if (reply.status === 401) {
    const refreshed = await refreshSession(session);
    if (!refreshed) {
      await storeSession(null);
      return null;
    }
    reply = await call('/v1/account', { accessToken: refreshed.accessToken });
  }
  if (!isOk(reply.status)) return session.user;
  return parseAccountUser(reply.body) ?? session.user;
}

export async function deleteAccount(): Promise<void> {
  const session = await freshSession();
  if (!session) return;
  let reply = await call('/v1/account', {
    method: 'DELETE',
    accessToken: session.accessToken,
  });
  if (reply.status === 401) {
    const refreshed = await refreshSession(session);
    if (refreshed) {
      reply = await call('/v1/account', {
        method: 'DELETE',
        accessToken: refreshed.accessToken,
      });
    }
  }
  if (!isOk(reply.status) && reply.status !== 404) {
    throw new Error(plainAuthError(reply.status, reply.body, 'delete'));
  }
  await storeSession(null);
}

// ─── Saving records online (outbox drain) ─────────────────────────────────────

export interface DrainResult {
  saved: number;
  pending: number;
  signedIn: boolean;
}

/**
 * Send waiting record changes to the account, oldest first, in batches.
 * Confirmed entries leave the outbox; anything unconfirmed stays waiting.
 * Safe to call often — signed out or offline it simply reports waiting.
 */
export async function drainOutbox(): Promise<DrainResult> {
  let session = await freshSession();
  const pendingAtStart = await countOutboxEntries();
  if (!session) return { saved: 0, pending: pendingAtStart, signedIn: false };

  let saved = 0;
  for (let round = 0; round < 50; round++) {
    const entries = await getOutboxEntries(100);
    if (entries.length === 0) break;
    const payloadEntries = entries.map((entry) => {
      let payload: unknown = null;
      try { payload = JSON.parse(entry.payloadJson); } catch { payload = null; }
      const updatedAt =
        payload && typeof payload === 'object' && 'updatedAt' in payload
          ? String((payload as { updatedAt: unknown }).updatedAt)
          : entry.createdAt;
      return {
        id: entry.id,
        tableName: entry.tableName,
        recordId: entry.recordId,
        operation: entry.operation,
        payload,
        updatedAt,
        createdAt: entry.createdAt,
      };
    });

    let reply = await call('/v1/sync/push', {
      method: 'POST',
      accessToken: session.accessToken,
      body: { entries: payloadEntries },
    });
    if (reply.status === 401) {
      const refreshed = await refreshSession(session);
      if (!refreshed) {
        await storeSession(null);
        return { saved, pending: await countOutboxEntries(), signedIn: false };
      }
      session = refreshed;
      reply = await call('/v1/sync/push', {
        method: 'POST',
        accessToken: session.accessToken,
        body: { entries: payloadEntries },
      });
    }

    if (!isOk(reply.status)) {
      await markOutboxAttempts(entries.map((e) => e.id));
      break;
    }
    const accepted = acceptedEntryIds(reply.body);
    const confirmed = accepted ?? entries.map((e) => e.id);
    const confirmedHere = confirmed.filter((id) => entries.some((e) => e.id === id));
    if (confirmedHere.length === 0) {
      await markOutboxAttempts(entries.map((e) => e.id));
      break;
    }
    await removeOutboxEntries(confirmedHere);
    saved += confirmedHere.length;
    if (confirmedHere.length < entries.length) break;
  }

  const pending = await countOutboxEntries();
  if (pending === 0) {
    try {
      await saveSettings({ lastSyncAt: new Date().toISOString() });
    } catch {
      // The stamp is only for the status line.
    }
  }
  return { saved, pending, signedIn: true };
}

export interface SaveState {
  pending: number;
  lastSavedAt: string | null;
}

export async function getSaveState(): Promise<SaveState> {
  const [pending, settings] = await Promise.all([countOutboxEntries(), getSettings()]);
  return { pending, lastSavedAt: settings.lastSyncAt ?? null };
}
