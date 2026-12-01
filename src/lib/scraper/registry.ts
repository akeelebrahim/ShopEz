// ===========================================
// Adapter Registry - Maps adapter types to implementations
// ===========================================

import { PlaywrightAdapter } from './adapters/playwright-adapter';
import { FirecrawlAdapter } from './adapters/firecrawl-adapter';
import type { ScrapingAdapter } from './types';

type AdapterConstructor = new () => ScrapingAdapter;

class AdapterRegistry {
  private adapters: Map<string, AdapterConstructor> = new Map();
  
  constructor() {
    // Register built-in adapters
    this.register('playwright', PlaywrightAdapter as unknown as AdapterConstructor);
    this.register('firecrawl', FirecrawlAdapter as unknown as AdapterConstructor);
  }
  
  register(type: string, adapterClass: AdapterConstructor): void {
    this.adapters.set(type, adapterClass);
  }
  
  create(type: string): ScrapingAdapter {
    const AdapterClass = this.adapters.get(type);
    if (!AdapterClass) {
      throw new Error(`Unknown adapter type: ${type}. Available: ${this.getAvailableTypes().join(', ')}`);
    }
    return new AdapterClass();
  }
  
  getAvailableTypes(): string[] {
    return Array.from(this.adapters.keys());
  }
  
  has(type: string): boolean {
    return this.adapters.has(type);
  }
}

// Singleton instance
export const adapterRegistry = new AdapterRegistry();
