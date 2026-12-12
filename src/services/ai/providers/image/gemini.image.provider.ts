/**
 * Deprecated client-side Gemini image provider.
 *
 * Keep provider API keys on the server. Implement the image adapter under
 * server/src/ai/providers and configure its key in the backend secret manager.
 */
import { IImageProvider } from '../../ImageGenerationService';
import { ImageGenerationRequest, ImageGenerationResult } from '../../../../types';

export class GeminiImageProvider implements IImageProvider {
  readonly name = 'gemini-image' as const;
  isAvailable(): boolean { return false; }
  async generate(_request: ImageGenerationRequest): Promise<ImageGenerationResult> {
    return {
      success: false,
      images: [],
      error: 'Gemini image generation is available only through the secure TailorBook AI Gateway.',
    };
  }
}
