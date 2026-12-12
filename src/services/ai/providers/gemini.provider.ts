/**
 * Deprecated client-side Gemini provider.
 *
 * Provider credentials must never be embedded in an Expo application.
 * Implement Gemini as a server adapter under server/src/ai/providers and
 * configure its key in the backend secret manager.
 */
import { IAIProvider } from '../AIService';
import { AICompletionRequest, AICompletionResponse } from '../../../types';

export class GeminiProvider implements IAIProvider {
  readonly name = 'gemini' as const;
  isAvailable(): boolean { return false; }
  async complete(_request: AICompletionRequest): Promise<AICompletionResponse> {
    throw new Error('Gemini is available only through the secure TailorBook AI Gateway.');
  }
}
