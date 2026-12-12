/**
 * ImageGenerationService
 *
 * Mirrors AIService's provider-agnostic architecture exactly, but for image
 * generation instead of text completion. The AI never generates images
 * itself — it invokes GenerateDesignPreviewTool, which calls this service,
 * which delegates to whichever provider is active (Mock/Gemini/OpenAI).
 *
 * Switching image providers requires zero changes to the tool or the AI
 * orchestrator — only a new provider file plus one registration line, same
 * as AIService's text-completion providers.
 */

import { ImageGenerationRequest, ImageGenerationResult, ImageProviderName } from '../../types';
import { createLogger } from '../../utils/logger';
import { aiGatewayClient } from './gateway/AIGatewayClient';

const log = createLogger('ImageGenerationService');

// ─── Provider Interface ────────────────────────────────────────────────────────

export interface IImageProvider {
  readonly name: ImageProviderName;
  isAvailable(): boolean;
  generate(request: ImageGenerationRequest): Promise<ImageGenerationResult>;
}

// ─── Provider Registry ─────────────────────────────────────────────────────────

class ImageProviderRegistry {
  private providers: Map<ImageProviderName, IImageProvider> = new Map();
  private preferred: ImageProviderName = 'mock-image';

  register(provider: IImageProvider): void {
    this.providers.set(provider.name, provider);
    log.debug(`Registered image provider: ${provider.name}`);
  }

  setPreferred(name: ImageProviderName): void {
    this.preferred = name;
  }

  getActive(): IImageProvider {
    const preferred = this.providers.get(this.preferred);
    if (preferred?.isAvailable()) return preferred;

    for (const [, provider] of this.providers) {
      if (provider.name !== 'mock-image' && provider.isAvailable()) return provider;
    }

    const mock = this.providers.get('mock-image');
    if (mock) return mock;

    throw new Error('No image provider registered. Did you call imageGenerationService.initialize()?');
  }
}

export const imageProviderRegistry = new ImageProviderRegistry();

// ─── Service ───────────────────────────────────────────────────────────────────

class ImageGenerationService {
  private initialized = false;

  async initialize(): Promise<void> {
    if (this.initialized) return;

    // Expo never loads image-provider credentials. Real generation is delegated
    // to the authenticated server gateway; mock images are development-only.
    const { MockImageProvider } = await import('./providers/image/mock.image.provider');
    imageProviderRegistry.register(new MockImageProvider());

    this.initialized = true;
    log.info(`Image generation initialized. Gateway configured: ${aiGatewayClient.isConfigured}`);
  }

  async generate(request: ImageGenerationRequest): Promise<ImageGenerationResult> {
    if (!this.initialized) await this.initialize();

    if (aiGatewayClient.isReady) {
      try {
        const response = await aiGatewayClient.relay({
          task: 'design',
          prompt: request.prompt,
          referenceImages: request.referenceImages,
        });
        const imageData = response.output?.imageData;
        if (!imageData) {
          return { success: false, images: [], error: 'The AI gateway did not return an image. Check that the design-stage provider supports image generation.' };
        }
        const mimeType = response.output?.mimeType ?? 'image/png';
        return {
          success: true,
          images: [{
            id: `gateway_${Date.now()}`,
            uri: `data:${mimeType};base64,${imageData}`,
            prompt: request.prompt,
            provider: 'gateway-image',
            createdAt: new Date().toISOString(),
          }],
        };
      } catch (err) {
        log.warn('AI gateway image generation failed', err);
        return { success: false, images: [], error: err instanceof Error ? err.message : 'AI gateway image generation failed.' };
      }
    }

    if (!__DEV__) {
      return { success: false, images: [], error: 'TailorBook AI Gateway authentication is not configured.' };
    }

    const provider = imageProviderRegistry.getActive();
    log.debug(`Image generation via development provider ${provider.name}`, { prompt: request.prompt });
    return provider.generate(request);
  }

  get isRealProviderAvailable(): boolean {
    if (!this.initialized) return false;
    return aiGatewayClient.isReady;
  }
}

export const imageGenerationService = new ImageGenerationService();
