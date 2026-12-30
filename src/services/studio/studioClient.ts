// Tailor Studio worker client — the only place that talks to the worker.
// Reads workerUrl + pilot token from studioConfig (SecureStore) on every
// call, so settings changes take effect immediately. All failures surface
// as typed StudioError (see studioTypes) with tailor-readable messages.

import { getStudioConfig } from './studioConfig';
import { normalizeWorkerUrl } from './workerUrl';
import {
  StudioError,
  defaultStudioErrorMessage,
  mapStudioFetchError,
  mapStudioHttpError,
} from './studioTypes';
import type {
  GenerateDesignInput,
  GenerateDesignResult,
  StudioCredits,
  StudioHealth,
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
  StudioHealth,
  StudioParentImage,
  StudioReferenceImage,
} from './studioTypes';

/** Image generation can be slow; credits/health should answer fast. */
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

async function requireConfig(): Promise<{ workerUrl: string; pilotToken: string }> {
  const { workerUrl, pilotToken } = await getStudioConfig();
  if (!workerUrl || !pilotToken) {
    throw new StudioError('not_configured', defaultStudioErrorMessage('not_configured'));
  }
  return { workerUrl, pilotToken };
}

/**
 * Generate design sample(s) from a brief, optionally with reference
 * images (outfit/fabric) or a parent image + edit instruction for
 * fine-tune iterations. Throws StudioError on any failure.
 */
export async function generateDesign(input: GenerateDesignInput): Promise<GenerateDesignResult> {
  const { workerUrl, pilotToken } = await requireConfig();
  const body: Record<string, unknown> = { brief: input.brief };
  if (input.referenceImages && input.referenceImages.length > 0) {
    body.referenceImages = input.referenceImages;
  }
  if (input.parentImage) body.parentImage = input.parentImage;
  if (input.editInstruction) body.editInstruction = input.editInstruction;
  if (input.count !== undefined) body.count = input.count;
  if (input.aspectRatio) body.aspectRatio = input.aspectRatio;

  const response = await fetchWithTimeout(
    `${workerUrl}/v1/design`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pilotToken}`,
      },
      body: JSON.stringify(body),
    },
    DESIGN_TIMEOUT_MS
  );
  const data = await readJsonBody(response);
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
    throw new StudioError(
      'provider_failure',
      defaultStudioErrorMessage('provider_failure'),
      { status: response.status }
    );
  }
  return {
    images,
    prompt: typeof record.prompt === 'string' ? record.prompt : '',
    credits: record.credits as StudioCredits,
    partial: record.partial === true ? true : undefined,
    failures: Array.isArray(record.failures)
      ? record.failures.filter((f): f is string => typeof f === 'string')
      : undefined,
  };
}

/** Today's generation allowance for this tailor. Throws StudioError. */
export async function fetchCredits(): Promise<StudioCredits> {
  const { workerUrl, pilotToken } = await requireConfig();
  const response = await fetchWithTimeout(
    `${workerUrl}/v1/credits`,
    { method: 'GET', headers: { Authorization: `Bearer ${pilotToken}` } },
    QUICK_TIMEOUT_MS
  );
  const data = await readJsonBody(response);
  if (!response.ok) throw mapStudioHttpError(response.status, data);
  // Accept both a bare credits object and { credits: {…} }.
  const record = (data ?? {}) as Record<string, unknown>;
  const credits = (
    typeof record.credits === 'object' && record.credits !== null ? record.credits : record
  ) as StudioCredits;
  return credits;
}

/**
 * Check the worker is reachable. Pass a URL to test one typed into
 * settings before saving; without it, the saved URL is used. No token is
 * sent. Resolves { ok: false, status } on an HTTP error response;
 * throws StudioError only when not configured or unreachable.
 */
export async function checkHealth(workerUrlOverride?: string): Promise<StudioHealth> {
  const workerUrl = workerUrlOverride
    ? normalizeWorkerUrl(workerUrlOverride)
    : (await getStudioConfig()).workerUrl;
  if (!workerUrl) {
    throw new StudioError(
      'not_configured',
      workerUrlOverride
        ? 'That worker address does not look right. Enter the full https address.'
        : defaultStudioErrorMessage('not_configured')
    );
  }
  const response = await fetchWithTimeout(`${workerUrl}/health`, { method: 'GET' }, QUICK_TIMEOUT_MS);
  const data = await readJsonBody(response);
  const record = (data ?? {}) as Record<string, unknown>;
  const message = typeof record.message === 'string' ? record.message : undefined;
  return { ok: response.ok, status: response.status, message };
}
