// ===========================================
// Scraping Pipeline - Orchestrates the full scraping process
// ===========================================

import { adapterRegistry } from './registry';
import type {
  SourceConfig,
  NormalizedProduct,
  RawProduct,
  ScrapingResult,
  ExtractionOptions
} from './types';

export class ScrapingPipeline {
  private source: SourceConfig;
  private results: {
    found: number;
    added: number;
    updated: number;
    errored: number;
    errors: string[];
  };
  
  constructor(source: SourceConfig) {
    this.source = source;
    this.results = {
      found: 0,
      added: 0,
      updated: 0,
      errored: 0,
      errors: [],
    };
  }
  
  async execute(options?: ExtractionOptions): Promise<ScrapingResult> {
    const startTime = Date.now();
    
    console.log(`[Pipeline] Starting scrape for ${this.source.name}`);
    
    try {
      // 1. Create adapter
      const adapter = adapterRegistry.create(this.source.adapterType);
      
      // 2. Initialize adapter
      await adapter.initialize(this.source);
      
      // 3. Extract raw products
      const rawProducts = await adapter.extractProducts(options);
      this.results.found = rawProducts.length;
      
      console.log(`[Pipeline] Extracted ${rawProducts.length} raw products`);
      
      // 4. Process each product
      const normalizedProducts: NormalizedProduct[] = [];
      
      for (const raw of rawProducts) {
        try {
          // Normalize
          const normalized = adapter.normalizeProduct(raw);
          
          // Validate
          const validation = adapter.validateProduct(normalized);
          
          if (!validation.isValid) {
            this.results.errored++;
            this.results.errors.push(
              `Product ${raw.sourceProductId}: ${validation.errors.join(', ')}`
            );
            continue;
          }
          
          // Log warnings
          if (validation.warnings.length > 0) {
            console.warn(`[Pipeline] Product ${normalized.name}: ${validation.warnings.join(', ')}`);
          }
          
          normalizedProducts.push(normalized);
          
        } catch (error) {
          this.results.errored++;
          this.results.errors.push(
            `Product ${raw.sourceProductId}: ${String(error)}`
          );
        }
      }
      
      console.log(`[Pipeline] Normalized ${normalizedProducts.length} products`);
      
      // 5. Deduplicate
      const uniqueProducts = this.deduplicate(normalizedProducts);
      console.log(`[Pipeline] ${uniqueProducts.length} unique products after deduplication`);
      
      // 6. Upsert to database (simulated in browser, real in worker)
      await this.upsertProducts(uniqueProducts);
      
      // 7. Cleanup
      await adapter.destroy();
      
      const duration = Date.now() - startTime;
      
      const result: ScrapingResult = {
        success: true,
        productsFound: this.results.found,
        productsAdded: this.results.added,
        productsUpdated: this.results.updated,
        productsErrored: this.results.errored,
        duration,
      };
      
      console.log(`[Pipeline] Complete in ${duration}ms`, result);
      return result;
      
    } catch (error) {
      const duration = Date.now() - startTime;
      
      console.error(`[Pipeline] Failed:`, error);
      
      return {
        success: false,
        productsFound: this.results.found,
        productsAdded: this.results.added,
        productsUpdated: this.results.updated,
        productsErrored: this.results.errored,
        errorMessage: String(error),
        duration,
      };
    }
  }
  
  // ===========================================
  // Private Methods
  // ===========================================
  
  private deduplicate(products: NormalizedProduct[]): NormalizedProduct[] {
    const seen = new Map<string, NormalizedProduct>();
    
    for (const product of products) {
      // Create unique key based on name + brand + price
      const key = `${product.name}|${product.brand}|${product.price.current}`.toLowerCase();
      
      if (!seen.has(key)) {
        seen.set(key, product);
      }
    }
    
    return Array.from(seen.values());
  }
  
  private async upsertProducts(products: NormalizedProduct[]): Promise<void> {
    // ===========================================
    // PRODUCTION (Render Worker):
    // Would use Supabase service role to:
    // 1. Check if product exists (by source_product_id + source_id)
    // 2. If exists: UPDATE price, availability, last_verified_at
    // 3. If not: INSERT new source_product + possibly new canonical product
    // 4. Record price history if price changed
    // ===========================================
    
    // ===========================================
    // DEVELOPMENT (Browser):
    // Simulate upsert and log results
    // ===========================================
    
    for (const product of products) {
      // Simulate: 70% new, 30% updates
      const isNew = Math.random() > 0.3;
      
      if (isNew) {
        this.results.added++;
        console.log(`[Pipeline] Added: ${product.name} - BHD ${product.price.current}`);
      } else {
        this.results.updated++;
        console.log(`[Pipeline] Updated: ${product.name} - BHD ${product.price.current}`);
      }
    }
  }
}

// ===========================================
// Convenience function
// ===========================================

export async function runScrapingJob(
  source: SourceConfig,
  options?: ExtractionOptions
): Promise<ScrapingResult> {
  const pipeline = new ScrapingPipeline(source);
  return pipeline.execute(options);
}
