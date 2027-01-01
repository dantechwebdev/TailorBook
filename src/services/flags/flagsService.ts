// Feature flags fetch + cache. Asked once when the account screen opens
// (and after sign-in); the last good answer is kept on the phone so pilot
// copy survives offline days. No answer ever invents a badge or a cap.

import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { STUDIO_SERVICE_URL } from '../studio/studioConfig';
import { loadSession } from '../account/accountService';
import { DEFAULT_FLAGS, FeatureFlags, parseFlags } from './flagsLogic';

const FLAGS_KEY = 'tailorbook.flags.cache';

async function readCache(): Promise<FeatureFlags | null> {
  try {
    let raw: string | null = null;
    if (Platform.OS === 'web') {
      raw = globalThis.localStorage?.getItem(FLAGS_KEY) ?? null;
    } else if (await SecureStore.isAvailableAsync()) {
      raw = await SecureStore.getItemAsync(FLAGS_KEY);
    }
    if (!raw) return null;
    return parseFlags(JSON.parse(raw));
  } catch {
    return null;
  }
}

async function writeCache(flags: FeatureFlags): Promise<void> {
  try {
    const raw = JSON.stringify(flags);
    if (Platform.OS === 'web') {
      globalThis.localStorage?.setItem(FLAGS_KEY, raw);
    } else {
      await SecureStore.setItemAsync(FLAGS_KEY, raw);
    }
  } catch {
    // Cache is best effort.
  }
}

/**
 * Current flags: fresh from GET /v1/flags when reachable (with the
 * account attached when signed in, so pilot cohort can be per-account),
 * otherwise the last cached answer, otherwise honest defaults.
 */
export async function fetchFlags(): Promise<FeatureFlags> {
  try {
    const session = await loadSession();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const response = await fetch(`${STUDIO_SERVICE_URL}/v1/flags`, {
      headers: session
        ? { Authorization: `Bearer ${session.accessToken}` }
        : undefined,
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (response.ok) {
      const flags = parseFlags(await response.json().catch(() => null));
      await writeCache(flags);
      return flags;
    }
  } catch {
    // Offline: fall through to cache / defaults.
  }
  return (await readCache()) ?? { ...DEFAULT_FLAGS, switches: {} };
}
