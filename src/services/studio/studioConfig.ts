// Tailor Studio pilot configuration — worker URL + pilot token, kept in
// expo-secure-store (Keychain/Keystore), never in SQLite or backups.
//
// Web: SecureStore is unavailable, so reads honestly return null and
// writes throw — Studio generation is a native-only pilot feature.

import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { normalizeWorkerUrl } from './workerUrl';

export { normalizeWorkerUrl, isValidWorkerUrl } from './workerUrl';

export const STUDIO_WORKER_URL_KEY = 'tailorbook.studio.workerUrl';
export const STUDIO_TOKEN_KEY = 'tailorbook.studio.token';

export interface StudioConfig {
  workerUrl: string | null;
  pilotToken: string | null;
}

async function secureStoreAvailable(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    return await SecureStore.isAvailableAsync();
  } catch {
    return false;
  }
}

async function readKey(key: string): Promise<string | null> {
  if (!(await secureStoreAvailable())) return null;
  try {
    const value = await SecureStore.getItemAsync(key);
    return value && value.trim() ? value : null;
  } catch {
    return null;
  }
}

async function writeKey(key: string, value: string): Promise<void> {
  if (!(await secureStoreAvailable())) {
    throw new Error(
      'Secure storage is not available on this device, so Tailor Studio settings cannot be saved here.'
    );
  }
  await SecureStore.setItemAsync(key, value);
}

export async function getStudioConfig(): Promise<StudioConfig> {
  const [workerUrl, pilotToken] = await Promise.all([
    readKey(STUDIO_WORKER_URL_KEY),
    readKey(STUDIO_TOKEN_KEY),
  ]);
  return { workerUrl: normalizeWorkerUrl(workerUrl), pilotToken };
}

export async function getWorkerUrl(): Promise<string | null> {
  return normalizeWorkerUrl(await readKey(STUDIO_WORKER_URL_KEY));
}

export async function getPilotToken(): Promise<string | null> {
  return readKey(STUDIO_TOKEN_KEY);
}

/**
 * Save worker URL + pilot token. The URL is normalized (https required,
 * except localhost for dev) and the normalized value is returned so the
 * settings screen can show exactly what was stored.
 */
export async function setStudioConfig(config: {
  workerUrl: string;
  pilotToken: string;
}): Promise<{ workerUrl: string }> {
  const workerUrl = normalizeWorkerUrl(config.workerUrl);
  if (!workerUrl) {
    throw new Error(
      'That worker address does not look right. Enter the full https address, e.g. https://tailor-studio.example.workers.dev'
    );
  }
  const pilotToken = config.pilotToken.trim();
  if (!pilotToken) throw new Error('Enter the pilot token.');
  await writeKey(STUDIO_WORKER_URL_KEY, workerUrl);
  await writeKey(STUDIO_TOKEN_KEY, pilotToken);
  return { workerUrl };
}

export async function setWorkerUrl(workerUrl: string): Promise<{ workerUrl: string }> {
  const normalized = normalizeWorkerUrl(workerUrl);
  if (!normalized) {
    throw new Error(
      'That worker address does not look right. Enter the full https address, e.g. https://tailor-studio.example.workers.dev'
    );
  }
  await writeKey(STUDIO_WORKER_URL_KEY, normalized);
  return { workerUrl: normalized };
}

export async function setPilotToken(pilotToken: string): Promise<void> {
  const trimmed = pilotToken.trim();
  if (!trimmed) throw new Error('Enter the pilot token.');
  await writeKey(STUDIO_TOKEN_KEY, trimmed);
}

/** Remove both values. Returns false when secure storage is unavailable. */
export async function clearStudioConfig(): Promise<boolean> {
  if (!(await secureStoreAvailable())) return false;
  try {
    await SecureStore.deleteItemAsync(STUDIO_WORKER_URL_KEY);
    await SecureStore.deleteItemAsync(STUDIO_TOKEN_KEY);
    return true;
  } catch {
    return false;
  }
}

/** True only when both a valid worker URL and a pilot token are saved. */
export async function isStudioConfigured(): Promise<boolean> {
  const { workerUrl, pilotToken } = await getStudioConfig();
  return !!workerUrl && !!pilotToken;
}
