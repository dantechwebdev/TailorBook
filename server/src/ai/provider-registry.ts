import type { AIProviderAdapter } from './contracts.js';

class ProviderRegistry {
  private readonly adapters = new Map<string, AIProviderAdapter>();

  register(adapter: AIProviderAdapter) {
    this.adapters.set(adapter.id, adapter);
  }

  get(id: string) {
    return this.adapters.get(id);
  }

  list() {
    return [...this.adapters.keys()];
  }
}

export const providerRegistry = new ProviderRegistry();