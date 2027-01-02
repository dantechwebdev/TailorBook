import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import {
  base64ToBytes,
  contentHashFileName,
  sha256Hex,
} from '../services/sync/syncLogic';

// Picked/captured photos come back as cache URIs that Android may purge.
// Copy every photo into the app's permanent document storage before its URI
// is saved anywhere, so job/profile photos survive cache clears and are
// there when a backup is made.

export const PHOTOS_DIR = `${FileSystem.documentDirectory ?? ''}photos/`;

export async function ensurePhotosDir(): Promise<string> {
  const info = await FileSystem.getInfoAsync(PHOTOS_DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(PHOTOS_DIR, { intermediates: true });
  }
  return PHOTOS_DIR;
}

function extensionOf(uri: string): string {
  const clean = uri.split('?')[0];
  const ext = clean.includes('.') ? clean.split('.').pop()!.toLowerCase() : '';
  return /^[a-z0-9]{2,5}$/.test(ext) ? ext : 'jpg';
}

export function isPermanentPhotoUri(uri: string): boolean {
  return !!FileSystem.documentDirectory && uri.startsWith(PHOTOS_DIR);
}

/**
 * Copy a picked/captured photo into permanent storage and return the new
 * URI. Already-permanent URIs and web/blob URIs are returned unchanged.
 * If the copy fails, the original URI is returned (photo still shows for
 * now) rather than losing the pick entirely.
 */
export async function persistPhoto(uri: string): Promise<string> {
  if (!uri || Platform.OS === 'web' || !FileSystem.documentDirectory) return uri;
  if (isPermanentPhotoUri(uri) || !uri.startsWith('file://')) return uri;
  try {
    await ensurePhotosDir();
    // Content-hash name: the same photo picked twice is one file, and its
    // online key (media/<hash>.<ext>) is known before any upload.
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const hash = sha256Hex(base64ToBytes(base64));
    const dest = `${PHOTOS_DIR}${contentHashFileName(hash, extensionOf(uri))}`;
    const existing = await FileSystem.getInfoAsync(dest);
    if (!existing.exists) {
      await FileSystem.copyAsync({ from: uri, to: dest });
    }
    return dest;
  } catch {
    return uri;
  }
}

export async function persistPhotos(uris: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const uri of uris) out.push(await persistPhoto(uri));
  return out;
}
