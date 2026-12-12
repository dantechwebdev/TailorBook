import { AICompletionRequest, ImageGenerationReference } from '../../../types';

type RelayTask = 'chat' | 'design';
type TokenProvider = () => Promise<string | null>;

class AIGatewayClient {
  private tokenProvider: TokenProvider | null = null;
  private readonly baseUrl = (process.env.EXPO_PUBLIC_AI_GATEWAY_URL ?? '').replace(/\/$/, '');

  configureAuth(provider: TokenProvider) {
    this.tokenProvider = provider;
  }

  get isConfigured() {
    return this.baseUrl.length > 0;
  }

  get isReady() {
    return this.isConfigured && this.tokenProvider !== null;
  }

  async relay(input: {
    task: RelayTask;
    prompt: string;
    context?: Record<string, unknown>;
    referenceImages?: ImageGenerationReference[];
  }): Promise<{ output?: { text?: string; imageData?: string; mimeType?: string }; stages?: unknown[] }> {
    if (!this.baseUrl) throw new Error('TailorBook AI Gateway URL is not configured.');
    if (!this.tokenProvider) throw new Error('AI authentication is not connected. Sign in and configure the gateway session first.');

    const token = await this.tokenProvider();
    if (!token) throw new Error('Your sign-in session has expired. Please sign in again.');

    const response = await fetch(`${this.baseUrl}/v1/ai/relay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(input),
    });

    const payload = await response.json().catch(() => ({})) as {
      output?: { text?: string; imageData?: string; mimeType?: string };
      stages?: unknown[];
      error?: { message?: string; code?: string; requestId?: string };
    };

    if (!response.ok) {
      const message = payload.error?.message ?? `AI gateway request failed (${response.status}).`;
      throw new Error(payload.error?.requestId ? `${message} Reference: ${payload.error.requestId}` : message);
    }

    return payload;
  }

  formatCompletion(request: AICompletionRequest) {
    return request.messages.map((message) => `${message.role.toUpperCase()}: ${message.content}`).join('\n\n');
  }
}

export const aiGatewayClient = new AIGatewayClient();

/**
 * Connect this to the app's authenticated session once sign-in is implemented.
 * The callback must return a short-lived user access token, never a provider API key.
 */
export function configureAIGatewayAuth(provider: TokenProvider) {
  aiGatewayClient.configureAuth(provider);
}
