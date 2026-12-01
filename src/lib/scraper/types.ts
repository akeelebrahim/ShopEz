// ===========================================
// Scraping Types & Interfaces
// ===========================================

export interface SourceConfig {
  id: string;
  name: string;
  baseUrl: string;
  adapterType: 'playwright' | 'firecrawl';
  isEnabled: boolean;
  scrapeFrequencyHours: number;
  rateLimitMs: number;
  lastSyncAt: string | null;
  status: 'idle' | 'running' | 'error' | 'disabled';
  config: Record<string, any>;
}

export interface RawProduct {
  sourceProductId: string;
  rawData: Record<string, any>;
  sourceUrl: string;
}

export interface NormalizedProduct {
  sourceProductId: string;
  name: string;
  nameAr?: string;
  brand?: string;
  category?: string;
  description?: string;
  imageUrl?: string;
  price: PriceInfo;
  availability: AvailabilityStatus;
  productUrl: string;
  extractedAt: Date;
}

export interface PriceInfo {
  current: number;
  original?: number;
  currency: 'BHD';
  discountPercentage?: number;
}

export type AvailabilityStatus = 'in_stock' | 'out_of_stock' | 'limited' | 'unknown';

export interface ValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

export interface ExtractionOptions {
  maxPages?: number;
  startPage?: number;
  categories?: string[];
  signal?: AbortSignal;
}

export interface ScrapingResult {
  success: boolean;
  productsFound: number;
  productsAdded: number;
  productsUpdated: number;
  productsErrored: number;
  errorMessage?: string;
  duration: number;
}

export interface ScrapingAdapter {
  readonly adapterType: string;
  readonly name: string;
  
  initialize(config: SourceConfig): Promise<void>;
  extractProducts(options?: ExtractionOptions): Promise<RawProduct[]>;
  normalizeProduct(raw: RawProduct): NormalizedProduct;
  validateProduct(product: NormalizedProduct): ValidationResult;
  destroy(): Promise<void>;
}
