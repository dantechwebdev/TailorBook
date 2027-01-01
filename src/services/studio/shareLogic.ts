// Design-picture sharing — pure logic (no RN imports, unit-tested).
//
// Why a share sheet and not a WhatsApp link: wa.me links carry text only,
// they can never attach a picture. Forcing WhatsApp alone on Android
// would need a native intent aimed at WhatsApp's package with a
// file-provider grant — no installed dependency can do that, and adding
// one means a native rebuild. The system share sheet is the honest
// route: the picture file is attached, and WhatsApp is one of the apps
// offered wherever it is installed.

export type ShareImageSource = 'file' | 'data' | 'remote' | 'content' | 'unsupported';

export interface ShareImagePlan {
  source: ShareImageSource;
  /** Lower-case extension without the dot, e.g. "jpg". */
  extension: string;
  mimeType: string;
  /** True when WhatsApp and friends reliably accept this format as-is. */
  shareReadyFormat: boolean;
}

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  bmp: 'image/bmp',
};

const EXTENSION_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

const SHARE_READY_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp']);

/** Extension for a mime type; unknown image types fall back to jpg. */
export function extensionForMimeType(mimeType: string): string {
  return EXTENSION_BY_MIME[mimeType.trim().toLowerCase()] ?? 'jpg';
}

/** Extension from a path/URI, ignoring query and fragment; '' when none. */
export function extensionOfUri(uri: string): string {
  const clean = uri.split(/[?#]/)[0];
  const lastSegment = clean.split('/').pop() ?? '';
  const dot = lastSegment.lastIndexOf('.');
  if (dot <= 0) return '';
  const ext = lastSegment.slice(dot + 1).toLowerCase();
  return /^[a-z0-9]{2,5}$/.test(ext) ? ext : '';
}

/** Mime type for a URI; unknown or missing extensions read as JPEG. */
export function mimeTypeForUri(uri: string): string {
  if (uri.startsWith('data:')) {
    const mime = uri.slice(5).split(/[;,]/)[0].trim().toLowerCase();
    if (mime) return mime;
  }
  return MIME_BY_EXTENSION[extensionOfUri(uri)] ?? 'image/jpeg';
}

/** iOS uniform type identifier for a mime type. */
export function utiForMimeType(mimeType: string): string {
  switch (mimeType.trim().toLowerCase()) {
    case 'image/png': return 'public.png';
    case 'image/webp': return 'org.webmproject.webp';
    case 'image/gif': return 'com.compuserve.gif';
    default: return 'public.jpeg';
  }
}

/**
 * Work out what a stored picture URI is and whether it can be shared
 * as-is. Cache copies and odd formats still need work before sharing —
 * see needsPermanentCopy / shareReadyFormat.
 */
export function planShareImage(uri: string): ShareImagePlan {
  const trimmed = (uri ?? '').trim();
  let source: ShareImageSource = 'unsupported';
  if (trimmed.startsWith('data:image/')) source = 'data';
  else if (/^https?:\/\//i.test(trimmed)) source = 'remote';
  else if (trimmed.startsWith('content://')) source = 'content';
  else if (trimmed.startsWith('file://') || trimmed.startsWith('/')) source = 'file';

  const mimeType = mimeTypeForUri(trimmed);
  const extension =
    source === 'data'
      ? extensionForMimeType(mimeType)
      : extensionOfUri(trimmed) || extensionForMimeType(mimeType);
  return {
    source,
    extension: extension === 'jpeg' ? 'jpg' : extension,
    mimeType,
    shareReadyFormat: SHARE_READY_EXTENSIONS.has(extension),
  };
}

/** True when the URI already lives in the app's permanent storage. */
export function isPermanentUri(uri: string, documentDirectory?: string | null): boolean {
  return !!documentDirectory && uri.startsWith(documentDirectory);
}

/** True when the URI sits in cache storage the phone may clear. */
export function isCacheUri(uri: string, cacheDirectory?: string | null): boolean {
  return !!cacheDirectory && uri.startsWith(cacheDirectory);
}

/**
 * A stored picture must be copied into permanent storage before sharing
 * when it is not already there (cache, data, remote, content) or when
 * its format needs converting first.
 */
export function needsPermanentCopy(
  uri: string,
  dirs: { documentDirectory?: string | null; cacheDirectory?: string | null } = {}
): boolean {
  const plan = planShareImage(uri);
  if (plan.source !== 'file') return true;
  if (!plan.shareReadyFormat) return true;
  if (isCacheUri(uri, dirs.cacheDirectory)) return true;
  return !isPermanentUri(uri, dirs.documentDirectory);
}

function slugPart(value?: string): string {
  return (value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '');
}

/**
 * Friendly file name for the shared picture, e.g.
 * "adaeze-gown-design.jpg". Falls back to "tailorbook-design.jpg".
 */
export function shareFileName(input: {
  customerName?: string;
  outfitType?: string;
  extension?: string;
} = {}): string {
  const firstName = input.customerName?.trim().split(/\s+/)[0];
  const named = [slugPart(firstName), slugPart(input.outfitType)].filter(Boolean);
  const parts = named.length ? [...named, 'design'] : ['tailorbook', 'design'];
  const extension = (input.extension ?? 'jpg').toLowerCase().replace(/^\./, '');
  const safeExtension = /^[a-z0-9]{2,5}$/.test(extension) ? extension : 'jpg';
  return `${parts.join('-')}.${safeExtension}`;
}

export interface ShareCaptionInput {
  customerName?: string;
  outfitType?: string;
  shopName?: string;
  /** "design" for an AI sample, "picture" for any other job picture. */
  kind?: 'design' | 'picture';
}

/**
 * Short message to go with the picture — customer and garment named,
 * AI-sample honesty kept, no text wall. On Android the share sheet
 * cannot carry this text with the picture, so the sheet shows it for
 * the tailor to add in the chat; on iOS it rides along.
 */
export function buildShareCaption(input: ShareCaptionInput = {}): string {
  const firstName = input.customerName?.trim().split(/\s+/)[0];
  const greeting = firstName ? `Hello ${firstName}!` : 'Hello!';
  const outfit = input.outfitType?.trim();
  const signOff = input.shopName?.trim() ? ` — ${input.shopName.trim()}` : '';
  if (input.kind === 'picture') {
    const subject = outfit ? `your ${outfit} job` : 'your job';
    return `${greeting} Here is a picture for ${subject}. Please take a look.${signOff}`;
  }
  const subject = outfit ? `your ${outfit}` : 'your outfit';
  return (
    `${greeting} Here is a design sample for ${subject}. ` +
    `Tell me if you love this direction or what to change. ` +
    `(AI-generated sample — final fabric and fit may vary.)${signOff}`
  );
}
