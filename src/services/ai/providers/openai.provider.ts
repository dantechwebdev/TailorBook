/**
 * Deprecated client-side OpenAI provider.
 *
 * Provider credentials must never be embedded in an Expo application.
 * Implement OpenAI as a server adapter under server/src/ai/providers and
 * configure its key in the backend secret manager.
 */
import { IAIProvider } from '../AIService';
import { AICompletionRequest, AICompletionResponse } from '../../../types';

export class OpenAIProvider implements IAIProvider {
  readonly name = 'openai' as const;
  isAvailable(): boolean { return false; }
  async complete(_request: AICompletionRequest): Promise<AICompletionResponse> {
    throw new Error('OpenAI is available only through the secure TailorBook AI Gateway.');
  }
}
