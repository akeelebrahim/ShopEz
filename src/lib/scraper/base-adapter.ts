// ===========================================
// Base Adapter - Abstract class for all scrapers
// ===========================================

import type {
  ScrapingAdapter,
  SourceConfig,
  RawProduct,
  NormalizedProduct,
  ValidationResult,
  ExtractionOptions
} from './types';

export abstract class BaseAdapter implements ScrapingAdapter {
  abstract readonly adapterType: string;
  abstract readonly name: string;
  
  protected config!: SourceConfig;
  protected logger: ScraperLogger;
  
  constructor() {
    this.logger = new ScraperLogger('BaseAdapter');
  }
  
  async initialize(config: SourceConfig): Promise<void> {
    this.config = config;
    this.logger = new ScraperLogger(config.name);
    this.logger.info('Adapter initialized', { adapterType: this.adapterType });
  }
  
  abstract extractProducts(options?: ExtractionOptions): Promise<RawProduct[]>;
  abstract normalizeProduct(raw: RawProduct): NormalizedProduct;
  
  validateProduct(product: NormalizedProduct): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];
    
    // Required fields
    if (!product.name || product.name.trim() === '') {
      errors.push('Product name is required');
    }
    
    if (!product.sourceProductId) {
      errors.push('Source product ID is required');
    }
    
    // Price validation
    if (product.price.current <= 0) {
      errors.push('Price must be positive');
    }
    
    if (product.price.current > 9999) {
      warnings.push('Unusually high price detected');
    }
    
    if (product.price.current < 0.001) {
      warnings.push('Unusually low price detected');
    }
    
    // URL validation
    if (!product.productUrl) {
      errors.push('Product URL is required');
    }
    
    // Optional field warnings
    if (!product.imageUrl) {
      warnings.push('No product image available');
    }
    
    if (!product.brand) {
      warnings.push('No brand information');
    }
    
    if (!product.category) {
      warnings.push('No category information');
    }
    
    return {
      isValid: errors.length === 0,
      errors,
      warnings,
    };
  }
  
  async destroy(): Promise<void> {
    this.logger.info('Adapter destroyed');
  }
  
  // Utility: Delay between requests (rate limiting)
  protected async delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
  
  // Utility: Clean price string to number
  protected cleanPrice(priceStr: string | number | null | undefined): number {
    if (typeof priceStr === 'number') return priceStr;
    if (!priceStr) return 0;
    
    // Remove currency symbols, commas, spaces
    const cleaned = priceStr
      .toString()
      .replace(/[BHD\b\.د\.ب\s,]/gi, '')
      .replace(/[^\d.]/g, '');
    
    const parsed = parseFloat(cleaned);
    return isNaN(parsed) ? 0 : parsed;
  }
  
  // Utility: Clean product name
  protected cleanName(name: string | null | undefined): string {
    if (!name) return '';
    return name
      .replace(/\s+/g, ' ')
      .replace(/[^\w\s\u0600-\u06FF\-\.']/gi, '')
      .trim();
  }
}

// ===========================================
// Logger
// ===========================================

class ScraperLogger {
  private source: string;
  
  constructor(source: string) {
    this.source = source;
  }
  
  info(message: string, data?: Record<string, any>) {
    console.log(`[${this.source}] INFO: ${message}`, data || '');
  }
  
  warn(message: string, data?: Record<string, any>) {
    console.warn(`[${this.source}] WARN: ${message}`, data || '');
  }
  
  error(message: string, data?: Record<string, any>) {
    console.error(`[${this.source}] ERROR: ${message}`, data || '');
  }
  
  debug(message: string, data?: Record<string, any>) {
    if (process.env.NODE_ENV === 'development') {
      console.debug(`[${this.source}] DEBUG: ${message}`, data || '');
    }
  }
}
