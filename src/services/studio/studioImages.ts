// Tailor Studio image handling: permanent storage for generated samples,
// downscaling reference photos before upload, gallery save and sharing.
//
// Generated images are written under documentDirectory/studio/ (permanent
// app storage, like photoStorage's photos/) so concept URIs survive cache
// clears and are embedded by local backups.

import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { Platform, Share } from 'react-native';
import {
  extensionForMimeType,
  mimeTypeForUri,
  needsPermanentCopy,
  planShareImage,
  shareFileName,
  utiForMimeType,
} from './shareLogic';

export { extensionForMimeType, mimeTypeForUri } from './shareLogic';
import {
  base64ToBytes,
  contentHashFileName,
  sha256Hex,
} from '../sync/syncLogic';

export const STUDIO_DIR = `${FileSystem.documentDirectory ?? ''}studio/`;

/** Reference photos are capped at this many pixels on the longest side. */
export const REFERENCE_MAX_DIMENSION = 500;
export const REFERENCE_JPEG_QUALITY = 0.8;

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

export class SharePictureError extends Error {
  code: 'missing' | 'unavailable' | 'unsupported';
  constructor(code: SharePictureError['code'], message: string) {
    super(message);
    this.name = 'SharePictureError';
    this.code = code;
  }
}

export interface PreparedShareImage {
  uri: string;
  mimeType: string;
  extension: string;
  fileName: string;
  /** True when a fresh permanent copy was made for sharing. */
  copied: boolean;
}

async function ensureShareDir(): Promise<string> {
  const dir = await ensureStudioDir();
  const shareDir = `${dir}share/`;
  const info = await FileSystem.getInfoAsync(shareDir);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(shareDir, { intermediates: true });
  }
  return shareDir;
}

async function assertFileReady(uri: string): Promise<void> {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists || (info.size ?? 0) <= 0) {
    throw new SharePictureError(
      'missing',
      'That picture file is missing on this phone, so it cannot be shared. Make the sample again, then share it.'
    );
  }
}

/**
 * Make a stored picture safe to share: a real file, in permanent
 * storage (never cache), with an extension and type WhatsApp accepts.
 * Data, remote, content and cache pictures are copied in; odd formats
 * (HEIC, GIF, no extension…) are converted to JPEG. Throws a
 * tailor-readable SharePictureError when the picture is gone.
 */
export async function prepareShareableImage(
  uri: string,
  naming: { customerName?: string; outfitType?: string } = {}
): Promise<PreparedShareImage> {
  const trimmed = (uri ?? '').trim();
  const plan = planShareImage(trimmed);
  if (!trimmed || plan.source === 'unsupported') {
    throw new SharePictureError(
      'unsupported',
      'That picture cannot be shared from here. Save it to your gallery instead.'
    );
  }
  if (Platform.OS === 'web' || !FileSystem.documentDirectory) {
    throw new SharePictureError(
      'unavailable',
      'Sharing a picture works in the phone app. Save the picture here, then send it from your gallery.'
    );
  }

  const dirs = {
    documentDirectory: FileSystem.documentDirectory,
    cacheDirectory: FileSystem.cacheDirectory,
  };
  if (plan.source === 'file' && !needsPermanentCopy(trimmed, dirs)) {
    await assertFileReady(trimmed);
    return {
      uri: trimmed,
      mimeType: plan.mimeType,
      extension: plan.extension,
      fileName: shareFileName({ ...naming, extension: plan.extension }),
      copied: false,
    };
  }

  const shareDir = await ensureShareDir();
  // Formats WhatsApp may refuse are converted to JPEG first; the
  // converted copy lands in cache, then moves to permanent storage.
  let sourceUri = trimmed;
  let extension = plan.extension;
  let mimeType = plan.mimeType;
  if (!plan.shareReadyFormat && plan.source !== 'data') {
    const converted = await ImageManipulator.manipulateAsync(trimmed, [], {
      compress: 0.92,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    sourceUri = converted.uri;
    extension = 'jpg';
    mimeType = 'image/jpeg';
  }
  const fileName = shareFileName({ ...naming, extension });
  // Deterministic name: sharing the same picture again reuses its
  // permanent copy instead of piling up duplicates.
  const stamp = sha256Hex(trimmed).slice(0, 12);
  const dest = `${shareDir}${stamp}-${fileName}`;

  const existingDest = await FileSystem.getInfoAsync(dest);
  if (existingDest.exists && (existingDest.size ?? 0) > 0 && plan.shareReadyFormat) {
    return { uri: dest, mimeType, extension, fileName, copied: false };
  }
  if (plan.source === 'data') {
    const base64 = trimmed.replace(/^data:[^;]+;base64,/, '');
    if (!base64 || base64 === trimmed) {
      throw new SharePictureError('missing', 'That picture is empty, so it cannot be shared.');
    }
    await FileSystem.writeAsStringAsync(dest, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
  } else if (plan.source === 'remote' && sourceUri === trimmed) {
    const downloaded = await FileSystem.downloadAsync(trimmed, dest);
    if (downloaded.status < 200 || downloaded.status >= 300) {
      await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {});
      throw new SharePictureError(
        'missing',
        'That picture could not be fetched for sharing. Check your data, then try again.'
      );
    }
  } else {
    if (plan.source === 'file') await assertFileReady(sourceUri);
    try {
      await FileSystem.copyAsync({ from: sourceUri, to: dest });
    } catch {
      // Some content:// pictures refuse a plain copy; re-encoding reads
      // them fine and gives a share-ready JPEG.
      const converted = await ImageManipulator.manipulateAsync(sourceUri, [], {
        compress: 0.92,
        format: ImageManipulator.SaveFormat.JPEG,
      });
      const jpegDest = dest.replace(/\.[a-z0-9]+$/i, '.jpg');
      await FileSystem.copyAsync({ from: converted.uri, to: jpegDest });
      await assertFileReady(jpegDest);
      return {
        uri: jpegDest,
        mimeType: 'image/jpeg',
        extension: 'jpg',
        fileName: shareFileName({ ...naming, extension: 'jpg' }),
        copied: true,
      };
    }
  }
  await assertFileReady(dest);
  return { uri: dest, mimeType, extension, fileName, copied: true };
}

/**
 * Save a design sample to the phone gallery. Returns the media asset id.
 * The picture is made permanent first, so cache/data pictures save too.
 * Throws a tailor-readable error when permission is refused.
 */
export async function saveToGallery(
  uri: string,
  naming: { customerName?: string; outfitType?: string } = {}
): Promise<string> {
  const permission = await MediaLibrary.requestPermissionsAsync(true);
  if (!permission.granted) {
    throw new Error(
      'TailorBook does not have permission to save to your gallery. Allow photo access in your phone settings, then try again.'
    );
  }
  const prepared = await prepareShareableImage(uri, naming);
  const asset = await MediaLibrary.createAssetAsync(prepared.uri);
  return asset.id;
}

export interface ShareImageResult {
  shared: true;
  /** Permanent file that was handed to the share sheet. */
  uri: string;
  mimeType: string;
  /** The caption the caller wanted attached (see captionNote). */
  caption?: string;
  /** True when the caption travelled with the picture (iOS). */
  captionAttached: boolean;
  /**
   * Set on Android, where the share sheet carries the picture only:
   * the tailor adds the message in the chat. The UI shows the caption
   * before sharing so it is easy to copy.
   */
  captionNote?: string;
}

/**
 * Share a design picture through the system share sheet, picture file
 * attached. WhatsApp appears in the sheet wherever it is installed;
 * it cannot be forced as the only target without a native intent
 * dependency, and wa.me links cannot attach pictures at all.
 */
export async function shareImage(
  uri: string,
  caption?: string,
  naming: { customerName?: string; outfitType?: string } = {}
): Promise<ShareImageResult> {
  const prepared = await prepareShareableImage(uri, naming);
  if (!(await Sharing.isAvailableAsync())) {
    throw new SharePictureError(
      'unavailable',
      'Sharing is not available on this phone. Save the picture to your gallery, then send it from there.'
    );
  }
  if (Platform.OS === 'ios') {
    // iOS carries the file and the message together.
    await Share.share(
      { url: prepared.uri, message: caption, title: 'Share design picture' },
      { subject: 'Design sample' }
    );
    return { shared: true, uri: prepared.uri, mimeType: prepared.mimeType, caption, captionAttached: !!caption };
  }
  await Sharing.shareAsync(prepared.uri, {
    mimeType: prepared.mimeType,
    UTI: utiForMimeType(prepared.mimeType),
    dialogTitle: 'Share design picture',
  });
  return {
    shared: true,
    uri: prepared.uri,
    mimeType: prepared.mimeType,
    caption,
    captionAttached: false,
    captionNote: caption
      ? 'The picture goes with your share. Add your message in the chat before sending.'
      : undefined,
  };
}
