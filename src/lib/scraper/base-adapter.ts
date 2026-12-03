// ===========================================
// Base Adapter - Abstract class for all scrapers
// ===========================================

import { parseBhd } from '../money';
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
    
    // Price validation. A price that is not a finite, positive amount
    // expressible in whole fils is an error, not a warning: persisting it
    // would show a shopper a wrong price.
    const parsedPrice = parseBhd(product.price.current);
    if (!parsedPrice.ok) {
      errors.push(`Price is not a usable BHD amount (${parsedPrice.reason})`);
    } else if (parsedPrice.value.fils <= 0) {
      errors.push('Price must be positive');
    } else if (parsedPrice.value.fils > 9_999_000) {
      warnings.push('Unusually high price detected');
    }

    if (product.price.currency !== 'BHD') {
      errors.push(`Currency must be BHD, received ${String(product.price.currency)}`);
    }

    if (product.price.original !== undefined) {
      const parsedOriginal = parseBhd(product.price.original);
      if (!parsedOriginal.ok) {
        errors.push(`Original price is not a usable BHD amount (${parsedOriginal.reason})`);
      }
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
  
  /**
   * Parses a scraped price into exact integer fils, or returns null when the
   * text cannot be read unambiguously.
   *
   * Returning null matters: the previous implementation returned 0 on failure,
   * which would persist a free product. A null tells the caller to keep the
   * last known-good price and mark the record stale.
   *
   * See `src/lib/money.ts` for the parsing rules.
   */
  protected parsePriceToFils(priceText: string | number | null | undefined): number | null {
    const result = parseBhd(priceText);
    if (result.ok) return result.value.fils;
    this.logger.warn('Rejected an unreadable price', {
      reason: result.reason,
      raw: result.raw.slice(0, 120),
    });
    return null;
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
