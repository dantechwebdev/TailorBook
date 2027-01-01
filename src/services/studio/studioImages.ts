// Tailor Studio image handling: permanent storage for generated samples,
// downscaling reference photos before upload, gallery save and sharing.
//
// Generated images are written under documentDirectory/studio/ (permanent
// app storage, like photoStorage's photos/) so concept URIs survive cache
// clears and are embedded by local backups.

import * as FileSystem from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import {
  base64ToBytes,
  contentHashFileName,
  sha256Hex,
} from '../sync/syncLogic';

export const STUDIO_DIR = `${FileSystem.documentDirectory ?? ''}studio/`;

/** Reference photos are capped at this many pixels on the longest side. */
export const REFERENCE_MAX_DIMENSION = 500;
export const REFERENCE_JPEG_QUALITY = 0.8;

export function extensionForMimeType(mimeType: string): string {
  switch (mimeType.toLowerCase()) {
    case 'image/png': return 'png';
    case 'image/webp': return 'webp';
    case 'image/jpeg':
    case 'image/jpg': return 'jpg';
    default: return 'jpg';
  }
}

export function mimeTypeForUri(uri: string): string {
  const clean = uri.split('?')[0].toLowerCase();
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

async function ensureStudioDir(): Promise<string> {
  if (!FileSystem.documentDirectory) {
    throw new Error('Permanent storage is not available on this device, so the design cannot be saved.');
  }
  const info = await FileSystem.getInfoAsync(STUDIO_DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(STUDIO_DIR, { intermediates: true });
  }
  return STUDIO_DIR;
}

/**
 * Write a generated image (base64 from the worker) to permanent storage
 * and return its file URI for StudioConcept.images / job_images.
 */
export async function saveGeneratedImage(base64: string, mimeType: string): Promise<string> {
  const cleanBase64 = base64.replace(/^data:[^;]+;base64,/, '');
  if (Platform.OS === 'web' || !FileSystem.documentDirectory) {
    // Web preview has no permanent file storage; keep the sample as a
    // data URI so the conversation still works end to end.
    if (!cleanBase64) throw new Error('The generated image was empty and could not be saved.');
    return `data:${mimeType};base64,${cleanBase64}`;
  }
  const dir = await ensureStudioDir();
  if (!cleanBase64) throw new Error('The generated image was empty and could not be saved.');
  // Content-hash name, same as job photos: identical samples dedupe and the
  // online key (media/<hash>.<ext>) is known before any upload.
  const hash = sha256Hex(base64ToBytes(cleanBase64));
  const uri = `${dir}${contentHashFileName(hash, extensionForMimeType(mimeType))}`;
  const existing = await FileSystem.getInfoAsync(uri);
  if (!existing.exists) {
    await FileSystem.writeAsStringAsync(uri, cleanBase64, {
      encoding: FileSystem.EncodingType.Base64,
    });
  }
  return uri;
}

export interface DownscaledReference {
  base64: string;
  mimeType: 'image/jpeg';
  /** URI of the downscaled copy (cache) — not permanent storage. */
  uri: string;
  width: number;
  height: number;
}

/**
 * Downscale a reference photo to at most REFERENCE_MAX_DIMENSION on its
 * longest side and re-encode as JPEG, keeping uploads small on limited
 * data. Always returns JPEG base64 ready for the worker payload.
 */
export async function downscaleReference(
  uri: string,
  maxDimension: number = REFERENCE_MAX_DIMENSION
): Promise<DownscaledReference> {
  // First pass reads the true dimensions (and normalizes the format).
  const probe = await ImageManipulator.manipulateAsync(uri, [], {
    compress: 1,
    format: ImageManipulator.SaveFormat.JPEG,
  });
  const longest = Math.max(probe.width, probe.height);
  const actions: ImageManipulator.Action[] =
    longest > maxDimension
      ? [{ resize: probe.width >= probe.height ? { width: maxDimension } : { height: maxDimension } }]
      : [];
  const result = await ImageManipulator.manipulateAsync(uri, actions, {
    compress: REFERENCE_JPEG_QUALITY,
    format: ImageManipulator.SaveFormat.JPEG,
    base64: true,
  });
  if (!result.base64) {
    throw new Error('That photo could not be prepared for upload. Try a different photo.');
  }
  return {
    base64: result.base64,
    mimeType: 'image/jpeg',
    uri: result.uri,
    width: result.width,
    height: result.height,
  };
}

/**
 * Read an image as base64 for the worker, downscaling first so reference
 * and parent images stay small. Returns JPEG regardless of source format.
 */
export async function readImageBase64(
  uri: string
): Promise<{ base64: string; mimeType: 'image/jpeg' }> {
  const downscaled = await downscaleReference(uri);
  return { base64: downscaled.base64, mimeType: downscaled.mimeType };
}

/**
 * Save a design sample to the phone gallery. Returns the media asset id.
 * Throws a tailor-readable error when permission is refused.
 */
export async function saveToGallery(uri: string): Promise<string> {
  const permission = await MediaLibrary.requestPermissionsAsync(true);
  if (!permission.granted) {
    throw new Error(
      'TailorBook does not have permission to save to your gallery. Allow photo access in your phone settings, then try again.'
    );
  }
  const asset = await MediaLibrary.createAssetAsync(uri);
  return asset.id;
}

export interface ShareImageResult {
  shared: true;
  /** The caption the caller wanted attached (see captionNote). */
  caption?: string;
  /**
   * Set when a caption was supplied: Android's share sheet cannot attach
   * text to an image share, so the tailor pastes it after choosing the
   * app (e.g. WhatsApp). The UI should show/copy the caption.
   */
  captionNote?: string;
}

/** Share a design sample via the system share sheet (WhatsApp etc.). */
export async function shareImage(uri: string, caption?: string): Promise<ShareImageResult> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is not available on this device.');
  }
  await Sharing.shareAsync(uri, {
    mimeType: mimeTypeForUri(uri),
    dialogTitle: 'Share design sample',
  });
  return {
    shared: true,
    caption,
    captionNote: caption
      ? 'The caption cannot be attached automatically — paste it in the chat after sending the picture.'
      : undefined,
  };
}
