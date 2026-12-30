// Tailor Studio worker wire types + typed errors — pure, no RN imports.
// Unit-tested in test/studio.test.mjs (compiled with tsconfig.test.json).
//
// Worker contract:
//   POST {workerUrl}/v1/design   Bearer pilot token
//     body { brief, referenceImages?, parentImage?, editInstruction?,
//            count?, aspectRatio? }
//     ->   { images: [{ base64, mimeType }], prompt, credits,
//            partial?, failures? }
//   GET  {workerUrl}/v1/credits  Bearer pilot token -> credits object
//   GET  {workerUrl}/health
//   errors { error: 'unauthorized' | 'daily_limit' | 'validation'
//                  | 'provider_failure', message, resetsAt? }

import type { StudioStyleMode } from '../../types';

/** Design brief sent to the worker. Never contains customer name/phone. */
export interface StudioBrief {
  outfitType?: string;
  style?: string;
  fabric?: string;
  colour?: string;
  occasion?: string;
  styleMode?: StudioStyleMode;
  /** Proportion words derived from measurements — no raw numbers. */
  fitLanguage?: string;
  notes?: string;
}

export interface StudioReferenceImage {
  base64: string;
  mimeType: string;
  role: 'outfit' | 'fabric';
}

export interface StudioParentImage {
  base64: string;
  mimeType: string;
}

export type StudioAspectRatio = '1:1' | '3:4' | '4:3' | '9:16' | '16:9';

export interface GenerateDesignInput {
  brief: StudioBrief;
  referenceImages?: StudioReferenceImage[];
  /** The concept image being fine-tuned, for edit iterations. */
  parentImage?: StudioParentImage;
  editInstruction?: string;
  count?: number;
  aspectRatio?: StudioAspectRatio;
}

export interface StudioGeneratedImageData {
  base64: string;
  mimeType: string;
}

export interface StudioCredits {
  tailorId: string;
  usedToday: number;
  perTailorCap: number;
  remainingToday: number;
  globalUsedToday: number;
  globalCap: number;
  globalRemainingToday: number;
  /** ISO timestamp when the daily allowance resets. */
  resetsAt: string;
}

export interface GenerateDesignResult {
  images: StudioGeneratedImageData[];
  prompt: string;
  credits: StudioCredits;
  /** True when fewer images than requested came back. */
  partial?: boolean;
  failures?: string[];
}

export interface StudioHealth {
  ok: boolean;
  status: number;
  message?: string;
}

// ─── Typed errors ─────────────────────────────────────────────────────────────

export type StudioErrorKind =
  | 'not_configured'    // No worker URL / pilot token saved yet
  | 'offline'           // Network failure or timeout reaching the worker
  | 'unauthorized'      // Pilot token rejected
  | 'daily_limit'       // Daily generation allowance used up
  | 'validation'        // Worker rejected the request as invalid
  | 'provider_failure'  // Image provider failed upstream
  | 'unknown';

export class StudioError extends Error {
  readonly kind: StudioErrorKind;
  readonly resetsAt?: string;
  readonly status?: number;

  constructor(kind: StudioErrorKind, message: string, opts?: { resetsAt?: string; status?: number }) {
    super(message);
    this.name = 'StudioError';
    this.kind = kind;
    this.resetsAt = opts?.resetsAt;
    this.status = opts?.status;
  }
}

const DEFAULT_MESSAGES: Record<StudioErrorKind, string> = {
  not_configured: 'Tailor Studio is not set up yet. Add the worker address and pilot token in Studio settings.',
  offline: 'Could not reach the Tailor Studio service. Check your internet connection and try again.',
  unauthorized: 'The pilot token was not accepted. Check it in Studio settings.',
  daily_limit: 'Today\u2019s design allowance is used up. It resets tomorrow.',
  validation: 'The design request was not valid. Adjust the brief and try again.',
  provider_failure: 'The image service failed to generate a design. Please try again in a moment.',
  unknown: 'Something went wrong generating the design. Please try again.',
};

export function defaultStudioErrorMessage(kind: StudioErrorKind): string {
  return DEFAULT_MESSAGES[kind];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const WORKER_ERROR_KINDS: Record<string, StudioErrorKind> = {
  unauthorized: 'unauthorized',
  daily_limit: 'daily_limit',
  validation: 'validation',
  provider_failure: 'provider_failure',
};

/**
 * Map a worker HTTP error response to a typed StudioError. Pure so the
 * mapping is unit-tested without a network. The worker's own `error` code
 * wins; the HTTP status is the fallback when the body is missing/odd.
 */
export function mapStudioHttpError(status: number, body: unknown): StudioError {
  const record = isRecord(body) ? body : {};
  const code = typeof record.error === 'string' ? record.error : '';
  let kind: StudioErrorKind = WORKER_ERROR_KINDS[code] ?? 'unknown';
  if (kind === 'unknown') {
    if (status === 401 || status === 403) kind = 'unauthorized';
    else if (status === 429) kind = 'daily_limit';
    else if (status === 400 || status === 413 || status === 422) kind = 'validation';
    else if (status === 502 || status === 503 || status === 504) kind = 'provider_failure';
  }
  const message =
    typeof record.message === 'string' && record.message.trim()
      ? record.message.trim()
      : DEFAULT_MESSAGES[kind];
  const resetsAt = typeof record.resetsAt === 'string' ? record.resetsAt : undefined;
  return new StudioError(kind, message, { resetsAt, status });
}

/** Map a thrown fetch failure (offline, DNS, abort/timeout) to StudioError. */
export function mapStudioFetchError(error: unknown): StudioError {
  if (error instanceof StudioError) return error;
  const name = isRecord(error) && typeof error.name === 'string' ? error.name : '';
  if (name === 'AbortError') {
    return new StudioError(
      'offline',
      'The design service took too long to respond. Check your connection and try again.'
    );
  }
  return new StudioError('offline', DEFAULT_MESSAGES.offline);
}
