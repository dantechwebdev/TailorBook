/**
 * AIService
 *
 * Provider-agnostic AI foundation for TailorBook.
 * Screens and components call this service directly — they never know
 * which AI provider is running underneath. Switching providers requires
 * only a config change.
 *
 * Philosophy:
 *   - AI assists the tailor. It never commands.
 *   - AI is silent unless it has something useful to say.
 *   - Every suggestion must be dismissible with one tap.
 *   - AI never makes changes — it proposes, the tailor decides.
 *
 * Real provider calls are sent through the authenticated TailorBook AI Gateway.
 * Provider API keys and provider SDKs belong on the server, never in Expo.
 * Connect the app's short-lived access-token provider with configureAIGatewayAuth().
 */

import { AICompletionRequest, AICompletionResponse, AIProvider, AIMessage } from '../../types';
import { createLogger } from '../../utils/logger';
import { formatMoney } from '../../utils/money';
import { aiGatewayClient } from './gateway/AIGatewayClient';

const log = createLogger('AIService');

// ─── Provider Interface ───────────────────────────────────────────────────────
// Every AI provider must implement this contract.

export interface IAIProvider {
  readonly name: AIProvider;
  isAvailable(): boolean;
  complete(request: AICompletionRequest): Promise<AICompletionResponse>;
}

// ─── Provider Registry ────────────────────────────────────────────────────────
// Providers register themselves here. The service picks the first available one.

class AIProviderRegistry {
  private providers: Map<AIProvider, IAIProvider> = new Map();
  private preferredProvider: AIProvider = 'mock';

  register(provider: IAIProvider): void {
    this.providers.set(provider.name, provider);
    log.debug(`Registered AI provider: ${provider.name}`);
  }

  setPreferred(name: AIProvider): void {
    this.preferredProvider = name;
  }

  getActive(): IAIProvider {
    // Try preferred first
    const preferred = this.providers.get(this.preferredProvider);
    if (preferred?.isAvailable()) return preferred;

    // Fall through to first available real provider
    for (const [, provider] of this.providers) {
      if (provider.name !== 'mock' && provider.isAvailable()) return provider;
    }

    // Always fall back to mock — never crash
    const mock = this.providers.get('mock');
    if (mock) return mock;

    throw new Error('No AI provider registered. Did you call AIService.initialize()?');
  }

  getAll(): IAIProvider[] {
    return Array.from(this.providers.values());
  }
}

export const aiProviderRegistry = new AIProviderRegistry();

// ─── AI Service ───────────────────────────────────────────────────────────────

class AIService {
  private initialized = false;

  // ─── Initialize ────────────────────────────────────────────────────────

  async initialize(): Promise<void> {
    if (this.initialized) return;

    // Provider credentials are never loaded in Expo. Real requests go through
    // the authenticated server-side gateway; the mock exists for local UI work.
    const { MockAIProvider } = await import('./providers/mock.provider');
    aiProviderRegistry.register(new MockAIProvider());

    this.initialized = true;
    log.info(`AI service initialized. Gateway configured: ${aiGatewayClient.isConfigured}`);
  }

  // ─── Core Completion ───────────────────────────────────────────────────

  async complete(request: AICompletionRequest): Promise<AICompletionResponse> {
    if (!this.initialized) await this.initialize();

    if (aiGatewayClient.isReady) {
      const response = await aiGatewayClient.relay({
        task: 'chat',
        prompt: aiGatewayClient.formatCompletion(request),
        context: request.context as unknown as Record<string, unknown> | undefined,
      });
      return {
        content: response.output?.text ?? '',
        provider: 'gateway',
      };
    }

    // Mock mode is intentionally limited to development. A configured gateway
    // failure is surfaced to the caller and is never disguised as a mock answer.
    if (!__DEV__) {
      throw new Error('TailorBook AI Gateway authentication is not configured.');
    }
    const mock = aiProviderRegistry.getActive();
    log.debug(`AI request via development provider ${mock.name}`, { messageCount: request.messages.length });
    return mock.complete(request);
  }

  // ─── Context-aware Helpers ─────────────────────────────────────────────
  // These pre-build the prompt with TailorBook context so screens
  // can call a single method without knowing about prompt engineering.

  async getJobInsight(jobContext: {
    outfitType: string;
    status: string;
    customerName: string;
    deliveryDate: string;
    daysUntilDue: number;
    price: number;
    balance: number;
    hasPhoto: boolean;
    hasMeasurements: boolean;
    currency?: string;
  }): Promise<string | null> {
    if (!this.initialized) await this.initialize();

    // Only generate insight if there's something useful to say
    const hasUrgentInfo =
      jobContext.daysUntilDue <= 1 ||
      jobContext.balance > 0 ||
      !jobContext.hasMeasurements;

    if (!hasUrgentInfo) return null;

    const messages: AIMessage[] = [
      { role: 'system', content: systemPrompt(jobContext.currency), timestamp: new Date().toISOString() },
      {
        role: 'user',
        content: buildJobInsightPrompt(jobContext),
        timestamp: new Date().toISOString(),
      },
    ];

    const response = await this.complete({ messages, maxTokens: 80, temperature: 0.4 });
    return response.content.trim() || null;
  }

  async getCustomerInsight(customerContext: {
    name: string;
    totalJobs: number;
    activeJobs: number;
    outstandingBalance: number;
    lastOrderDate: string | null;
    topOutfitType: string | null;
    currency?: string;
  }): Promise<string | null> {
    if (!this.initialized) await this.initialize();

    // Only surface insight when there's something actionable
    if (customerContext.activeJobs === 0 && customerContext.outstandingBalance === 0) return null;

    const messages: AIMessage[] = [
      { role: 'system', content: systemPrompt(customerContext.currency), timestamp: new Date().toISOString() },
      {
        role: 'user',
        content: buildCustomerInsightPrompt(customerContext),
        timestamp: new Date().toISOString(),
      },
    ];

    const response = await this.complete({ messages, maxTokens: 80, temperature: 0.4 });
    return response.content.trim() || null;
  }

  async getBusinessInsight(businessContext: {
    totalRevenue: number;
    totalOutstanding: number;
    overdueCount: number;
    completionRate: number;
    topOutfitType: string | null;
    period: string;
    currency?: string;
  }): Promise<string | null> {
    if (!this.initialized) await this.initialize();

    const messages: AIMessage[] = [
      { role: 'system', content: systemPrompt(businessContext.currency), timestamp: new Date().toISOString() },
      {
        role: 'user',
        content: buildBusinessInsightPrompt(businessContext),
        timestamp: new Date().toISOString(),
      },
    ];

    const response = await this.complete({ messages, maxTokens: 100, temperature: 0.5 });
    return response.content.trim() || null;
  }

  // ─── Chat (for the floating assistant) ────────────────────────────────

  async chat(
    messages: AIMessage[],
    screenContext: string
  ): Promise<AICompletionResponse> {
    if (!this.initialized) await this.initialize();

    const systemMessage: AIMessage = {
      role: 'system',
      content: `${systemPrompt()}\n\nThe tailor is currently on: ${screenContext}`,
      timestamp: new Date().toISOString(),
    };

    return this.complete({
      messages: [systemMessage, ...messages],
      maxTokens: 200,
      temperature: 0.6,
    });
  }

  get activeProviderName(): AIProvider {
    if (!this.initialized) return 'mock';
    return aiGatewayClient.isReady ? 'gateway' : aiProviderRegistry.getActive().name;
  }

  get isRealAIAvailable(): boolean {
    if (!this.initialized) return false;
    return aiGatewayClient.isReady;
  }
}

// ─── System Prompt ────────────────────────────────────────────────────────────

const systemPrompt = (currency = '₦') => `You are a calm, intelligent workshop assistant for TailorBook — a business tool used by tailors and fashion designers in Nigeria and Africa.

Your role:
- Give brief, actionable suggestions (1–2 sentences maximum)
- Speak like a knowledgeable colleague, not a corporate assistant
- Use the shop's currency (${currency}) when mentioning money
- Never lecture. Never repeat what the tailor already knows.
- If you have nothing useful to add, say nothing (return empty string)
- Focus on what the tailor should DO next, not what they already know

Tone: calm, practical, direct, helpful.`;

// ─── Prompt Builders ──────────────────────────────────────────────────────────

function buildJobInsightPrompt(ctx: {
  outfitType: string;
  status: string;
  customerName: string;
  deliveryDate: string;
  daysUntilDue: number;
  price: number;
  balance: number;
  hasPhoto: boolean;
  hasMeasurements: boolean;
  currency?: string;
}): string {
  const parts: string[] = [
    `Job: ${ctx.customerName}'s ${ctx.outfitType}`,
    `Status: ${ctx.status}`,
    `Delivery: ${ctx.deliveryDate} (${ctx.daysUntilDue} days from now)`,
    `Balance: ${formatMoney(ctx.balance, ctx.currency)} outstanding`,
  ];

  if (!ctx.hasMeasurements) parts.push('No measurements recorded');
  if (!ctx.hasPhoto) parts.push('No reference photo');

  parts.push('\nGive one brief, actionable suggestion for the tailor. If everything looks fine, say nothing (empty response).');
  return parts.join('\n');
}

function buildCustomerInsightPrompt(ctx: {
  name: string;
  totalJobs: number;
  activeJobs: number;
  outstandingBalance: number;
  lastOrderDate: string | null;
  topOutfitType: string | null;
  currency?: string;
}): string {
  return [
    `Customer: ${ctx.name}`,
    `Total jobs: ${ctx.totalJobs}, Active: ${ctx.activeJobs}`,
    `Outstanding balance: ${formatMoney(ctx.outstandingBalance, ctx.currency)}`,
    ctx.lastOrderDate ? `Last order: ${ctx.lastOrderDate}` : 'No previous orders',
    ctx.topOutfitType ? `Most ordered: ${ctx.topOutfitType}` : '',
    '\nGive one brief suggestion about this customer relationship. Focus only on what needs attention.',
  ].filter(Boolean).join('\n');
}

function buildBusinessInsightPrompt(ctx: {
  totalRevenue: number;
  totalOutstanding: number;
  overdueCount: number;
  completionRate: number;
  topOutfitType: string | null;
  period: string;
  currency?: string;
}): string {
  return [
    `Period: ${ctx.period}`,
    `Revenue: ${formatMoney(ctx.totalRevenue, ctx.currency)}`,
    `Outstanding: ${formatMoney(ctx.totalOutstanding, ctx.currency)}`,
    `Overdue jobs: ${ctx.overdueCount}`,
    `Completion rate: ${ctx.completionRate}%`,
    ctx.topOutfitType ? `Top seller: ${ctx.topOutfitType}` : '',
    '\nGive one sentence of business insight. Be specific and actionable. No generic advice.',
  ].filter(Boolean).join('\n');
}

// ─── Singleton Export ─────────────────────────────────────────────────────────

export const aiService = new AIService();
