// Tailor Studio service client — the only place that talks to Studio.
// Connection is automatic (see studioConfig): the tailor just opens Studio
// and uses it. If a saved pass is refused, the phone quietly re-registers
// once and the request is retried — the tailor sees nothing unless the
// retry also fails, and then only plain language.

import { ensureStudioConnection, reconnectStudio } from './studioConfig';
import {
  StudioError,
  defaultStudioErrorMessage,
  mapStudioFetchError,
  mapStudioHttpError,
} from './studioTypes';
import type {
  GenerateDesignInput,
  GenerateDesignResult,
  StudioBrief,
  StudioCredits,
} from './studioTypes';

export { StudioError, mapStudioHttpError, mapStudioFetchError } from './studioTypes';
export type {
  GenerateDesignInput,
  GenerateDesignResult,
  StudioAspectRatio,
  StudioBrief,
  StudioCredits,
  StudioErrorKind,
  StudioGeneratedImageData,
  StudioParentImage,
  StudioReferenceImage,
} from './studioTypes';

const DESIGN_TIMEOUT_MS = 120_000;
const QUICK_TIMEOUT_MS = 30_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    throw mapStudioFetchError(error);
  } finally {
    clearTimeout(timer);
  }
}

async function readJsonBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** Authenticated Studio request with one silent reconnect-and-retry. */
async function studioRequest(
  path: string,
  init: { method: string; body?: unknown },
  timeoutMs: number
): Promise<{ response: Response; data: unknown }> {
  const attempt = async (connection: { serviceUrl: string; pass: string }) => {
    const response = await fetchWithTimeout(
      `${connection.serviceUrl}${path}`,
      {
        method: init.method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${connection.pass}`,
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      },
      timeoutMs
    );
    return { response, data: await readJsonBody(response) };
  };

  let connection;
  try {
    connection = await ensureStudioConnection();
  } catch (error) {
    throw new StudioError(
      'offline',
      error instanceof Error ? error.message : defaultStudioErrorMessage('offline')
    );
  }
  const first = await attempt(connection);
  if (first.response.status !== 401) return first;
  // Pass refused — reconnect this phone once and retry silently.
  try {
    const fresh = await reconnectStudio();
    return await attempt(fresh);
  } catch {
    return first;
  }
}

/**
 * Generate design sample(s) from a brief, optionally with reference
 * photos or a parent sample + edit instruction for fine-tuning.
 */
export async function generateDesign(input: GenerateDesignInput): Promise<GenerateDesignResult> {
  const body: Record<string, unknown> = { brief: input.brief };
  if (input.referenceImages && input.referenceImages.length > 0) {
    body.referenceImages = input.referenceImages;
  }
  if (input.parentImage) body.parentImage = input.parentImage;
  if (input.editInstruction) body.editInstruction = input.editInstruction;
  if (input.count !== undefined) body.count = input.count;
  if (input.aspectRatio) body.aspectRatio = input.aspectRatio;

  const { response, data } = await studioRequest(
    '/v1/design',
    { method: 'POST', body },
    DESIGN_TIMEOUT_MS
  );
  if (!response.ok) throw mapStudioHttpError(response.status, data);

  const record = (data ?? {}) as Record<string, unknown>;
  const images = Array.isArray(record.images)
    ? record.images.filter(
        (img): img is { base64: string; mimeType: string } =>
          typeof img === 'object' && img !== null &&
          typeof (img as Record<string, unknown>).base64 === 'string' &&
          typeof (img as Record<string, unknown>).mimeType === 'string'
      )
    : [];
  if (images.length === 0) {
    throw new StudioError('provider_failure', defaultStudioErrorMessage('provider_failure'), {
      status: response.status,
    });
  }
  return {
    images,
    prompt: typeof record.prompt === 'string' ? record.prompt : '',
    credits: record.credits as StudioCredits,
    refinedSummary:
      typeof record.refinedSummary === 'string' ? record.refinedSummary : undefined,
    referenceUsed: record.referenceUsed ? true : undefined,
    partial: record.partial === true ? true : undefined,
    failures: Array.isArray(record.failures)
      ? record.failures.filter((f): f is string => typeof f === 'string')
      : undefined,
  };
}

/** Today's free design samples for this phone. */
export async function fetchCredits(): Promise<StudioCredits> {
  const { response, data } = await studioRequest('/v1/credits', { method: 'GET' }, QUICK_TIMEOUT_MS);
  if (!response.ok) throw mapStudioHttpError(response.status, data);
  const record = (data ?? {}) as Record<string, unknown>;
  return (
    typeof record.credits === 'object' && record.credits !== null ? record.credits : record
  ) as StudioCredits;
}

export interface RefinedBrief {
  /** Plain-language summary the tailor confirms before samples are made. */
  plainSummary: string;
}

/**
 * Ask Studio how it understands the brief, in plain language, so the
 * tailor can confirm or edit before any samples are made.
 */
export async function refineBrief(brief: StudioBrief): Promise<RefinedBrief> {
  const { response, data } = await studioRequest(
    '/v1/refine',
    { method: 'POST', body: { brief } },
    QUICK_TIMEOUT_MS
  );
  if (!response.ok) throw mapStudioHttpError(response.status, data);
  const record = (data ?? {}) as Record<string, unknown>;
  const refined =
    typeof record.refined === 'object' && record.refined !== null
      ? (record.refined as Record<string, unknown>)
      : record;
  const plainSummary =
    typeof refined.plainSummary === 'string'
      ? refined.plainSummary
      : typeof record.plainSummary === 'string'
        ? record.plainSummary
        : '';
  if (!plainSummary) {
    throw new StudioError('provider_failure', defaultStudioErrorMessage('provider_failure'));
  }
  return { plainSummary };
}

/** Tell Studio whether a sample worked, so future samples improve. */
export async function sendStudioFeedback(
  outcome: 'approved' | 'rejected',
  referenceId?: string
): Promise<void> {
  try {
    await studioRequest(
      '/v1/feedback',
      { method: 'POST', body: { outcome, ...(referenceId ? { referenceId } : {}) } },
      QUICK_TIMEOUT_MS
    );
  } catch {
    // Feedback is best-effort; never interrupt the tailor for it.
  }
}
