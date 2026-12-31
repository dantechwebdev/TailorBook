// Tailor Studio connection — automatic, invisible to the tailor.
//
// The tailor never sees a setup screen, address, or code. On first use the
// app quietly registers this phone with the Studio service and keeps the
// private pass it receives in secure storage. Older installs that already
// saved a pilot pass keep working with it. No shared secret lives in the
// app itself: every phone gets its own pass, which can be cut off on the
// service side without affecting anyone else.

import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export { normalizeWorkerUrl, isValidWorkerUrl } from './workerUrl';

/** Built-in Studio service address — never shown or typed by the tailor. */
export const STUDIO_SERVICE_URL = 'https://tailorbook-studio.draymond754.workers.dev';

const DEVICE_ID_KEY = 'tailorbook.studio.deviceId';
const DEVICE_PASS_KEY = 'tailorbook.studio.devicePass';
// Legacy keys from the pilot setup screen (kept working, never shown again).
const LEGACY_URL_KEY = 'tailorbook.studio.workerUrl';
const LEGACY_PASS_KEY = 'tailorbook.studio.token';

async function readKey(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      const value = globalThis.localStorage?.getItem(key);
      return value && value.trim() ? value : null;
    } catch {
      return null;
    }
  }
  try {
    if (!(await SecureStore.isAvailableAsync())) return null;
    const value = await SecureStore.getItemAsync(key);
    return value && value.trim() ? value : null;
  } catch {
    return null;
  }
}

async function writeKey(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      globalThis.localStorage?.setItem(key, value);
    } catch {
      // Best effort on web; the pass is re-issued next visit.
    }
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function deleteKey(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      globalThis.localStorage?.removeItem(key);
    } catch {
      /* ignore */
    }
    return;
  }
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    /* ignore */
  }
}

function randomUuid(): string {
  const bytes = new Uint8Array(16);
  const cryptoObj = (globalThis as { crypto?: Crypto }).crypto;
  if (cryptoObj?.getRandomValues) {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function getOrCreateDeviceId(): Promise<string> {
  const existing = await readKey(DEVICE_ID_KEY);
  if (existing) return existing;
  const deviceId = randomUuid();
  await writeKey(DEVICE_ID_KEY, deviceId);
  return deviceId;
}

export interface StudioConnection {
  serviceUrl: string;
  pass: string;
}

let connectInFlight: Promise<StudioConnection> | null = null;

async function registerDevice(): Promise<StudioConnection> {
  const deviceId = await getOrCreateDeviceId();
  const appVersion = '1.0.5';
  const response = await fetch(`${STUDIO_SERVICE_URL}/v1/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId, appVersion }),
  });
  const data = (await response.json().catch(() => null)) as
    | { pass?: string; message?: string }
    | null;
  if (!response.ok || !data?.pass) {
    throw new Error(
      response.status === 429
        ? 'Studio has had many new phones today. Please try again tomorrow.'
        : 'Studio could not connect on this phone. Check your internet connection and try again.'
    );
  }
  await writeKey(DEVICE_PASS_KEY, data.pass);
  return { serviceUrl: STUDIO_SERVICE_URL, pass: data.pass };
}

/**
 * Return a working Studio connection, connecting this phone automatically
 * the first time. Legacy pilot passes are honoured so existing installs
 * keep working without the tailor doing anything.
 */
export async function ensureStudioConnection(): Promise<StudioConnection> {
  const legacyPass = await readKey(LEGACY_PASS_KEY);
  if (legacyPass) {
    const legacyUrl = await readKey(LEGACY_URL_KEY);
    return { serviceUrl: legacyUrl?.replace(/\/+$/, '') || STUDIO_SERVICE_URL, pass: legacyPass };
  }
  const savedPass = await readKey(DEVICE_PASS_KEY);
  if (savedPass) return { serviceUrl: STUDIO_SERVICE_URL, pass: savedPass };
  if (!connectInFlight) {
    connectInFlight = registerDevice().finally(() => {
      connectInFlight = null;
    });
  }
  return connectInFlight;
}

/**
 * The saved pass was refused (rotated or cut off). Re-register the same
 * phone once for a fresh pass. Legacy passes are dropped so the phone
 * moves onto its own pass.
 */
export async function reconnectStudio(): Promise<StudioConnection> {
  await deleteKey(LEGACY_PASS_KEY);
  await deleteKey(LEGACY_URL_KEY);
  await deleteKey(DEVICE_PASS_KEY);
  if (!connectInFlight) {
    connectInFlight = registerDevice().finally(() => {
      connectInFlight = null;
    });
  }
  return connectInFlight;
}
