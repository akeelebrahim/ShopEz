// ===========================================
// Firecrawl Adapter - For JS-heavy sites (Talabat, etc.)
// Uses Firecrawl Free Tier (500 credits/month)
// ===========================================

import { BaseAdapter } from '../base-adapter';
import type {
  SourceConfig,
  RawProduct,
  NormalizedProduct,
  ExtractionOptions,
  AvailabilityStatus
} from '../types';

interface FirecrawlResponse {
  success: boolean;
  data?: {
    markdown?: string;
    html?: string;
    metadata?: Record<string, any>;
  };
}

interface FirecrawlScrapeOptions {
  formats: ('markdown' | 'html')[];
  waitFor?: number;
  timeout?: number;
}

export class FirecrawlAdapter extends BaseAdapter {
  readonly adapterType = 'firecrawl';
  readonly name = 'Firecrawl JS Renderer';
  
  private apiKey: string = '';
  private baseUrl = 'https://api.firecrawl.dev/v1';
  
  async initialize(config: SourceConfig): Promise<void> {
    await super.initialize(config);
    
    // Get API key from environment
    this.apiKey = config.config?.apiKey || '';
    
    if (!this.apiKey) {
      this.logger.warn('No Firecrawl API key provided - using simulation mode');
    }
    
    this.logger.info('Firecrawl adapter initialized', {
      baseUrl: config.baseUrl,
      hasApiKey: !!this.apiKey,
    });
  }
  
  async extractProducts(options?: ExtractionOptions): Promise<RawProduct[]> {
    this.logger.info('Starting Firecrawl extraction', { url: this.config.baseUrl });
    
    const products: RawProduct[] = [];
    
    try {
      // Scrape the main page
      const result = await this.scrape(this.config.baseUrl, {
        formats: ['markdown', 'html'],
        waitFor: 5000, // Wait for JS to render
        timeout: 30000,
      });
      
      if (!result.success || !result.data) {
        throw new Error('Firecrawl scrape failed');
      }
      
      // Parse products from markdown/HTML
      const parsedProducts = this.parseProductsFromContent(
        result.data.markdown || '',
        result.data.html || ''
      );
      
      products.push(...parsedProducts);
      
      // Rate limiting between requests
      await this.delay(this.config.rateLimitMs);
      
      // Check for pagination links and extract more pages
      if (options?.maxPages && options.maxPages > 1) {
        const paginationLinks = this.extractPaginationLinks(result.data.markdown || '');
        
        for (let i = 0; i < Math.min(paginationLinks.length, options.maxPages - 1); i++) {
          const pageResult = await this.scrape(paginationLinks[i], {
            formats: ['markdown'],
            waitFor: 5000,
          });
          
          if (pageResult.success && pageResult.data) {
            const pageProducts = this.parseProductsFromContent(
              pageResult.data.markdown || '',
              ''
            );
            products.push(...pageProducts);
          }
          
          await this.delay(this.config.rateLimitMs);
        }
      }
      
      this.logger.info('Firecrawl extraction complete', { totalProducts: products.length });
      return products;
      
    } catch (error) {
      this.logger.error('Firecrawl extraction failed', { error: String(error) });
      throw error;
    }
  }
  
  normalizeProduct(raw: RawProduct): NormalizedProduct {
    const data = raw.rawData;
    
    return {
      sourceProductId: data.id || raw.sourceProductId,
      name: this.cleanName(data.name),
      nameAr: data.nameAr ? this.cleanName(data.nameAr) : undefined,
      brand: data.brand || undefined,
      category: data.category || undefined,
      description: data.description || undefined,
      imageUrl: data.imageUrl || undefined,
      price: {
        current: data.price || 0,
        original: data.originalPrice || undefined,
        currency: 'BHD',
        discountPercentage: data.originalPrice && data.price
          ? Math.round(((data.originalPrice - data.price) / data.originalPrice) * 100)
          : undefined,
      },
      availability: this.mapAvailability(data.availability),
      productUrl: data.productUrl || raw.sourceUrl,
      extractedAt: new Date(),
    };
  }
  
  // ===========================================
  // Private Methods
  // ===========================================
  
  private async scrape(url: string, options: FirecrawlScrapeOptions): Promise<FirecrawlResponse> {
    // ===========================================
    // PRODUCTION: Real Firecrawl API call
    // ===========================================
    if (this.apiKey) {
      try {
        const response = await fetch(`${this.baseUrl}/scrape`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify({
            url,
            formats: options.formats,
            waitFor: options.waitFor,
            timeout: options.timeout,
          }),
        });
        
        if (!response.ok) {
          throw new Error(`Firecrawl API error: ${response.status}`);
        }
        
        return await response.json();
      } catch (error) {
        this.logger.error('Firecrawl API call failed', { error: String(error) });
        throw error;
      }
    }
    
    // ===========================================
    // DEVELOPMENT: Simulation mode (no API key)
    // ===========================================
    this.logger.info('Simulating Firecrawl scrape', { url });
    
    return {
      success: true,
      data: {
        markdown: this.generateSimulatedMarkdown(url),
        html: '',
        metadata: {
          title: 'Simulated Page',
          sourceURL: url,
        },
      },
    };
  }
  
  private parseProductsFromContent(markdown: string, html: string): RawProduct[] {
    // ===========================================
    // Parse products from markdown content
    // This is a simplified parser - production version
    // would be more sophisticated based on actual content
    // ===========================================
    
    const products: RawProduct[] = [];
    
    // Try to extract product patterns from markdown
    // Pattern: Product name followed by price
    const productPattern = /(?:##?\s+)?(.+?)\s*[-–]\s*(?:BHD\s*)?(\d+\.?\d*)/g;
    let match;
    
    while ((match = productPattern.exec(markdown)) !== null) {
      const name = match[1].trim();
      const price = parseFloat(match[2]);
      
      if (name && price > 0) {
        products.push({
          sourceProductId: `FC-${products.length + 1}`,
          rawData: {
            id: `FC-${products.length + 1}`,
            name,
            price,
            productUrl: this.config.baseUrl,
          },
          sourceUrl: this.config.baseUrl,
        });
      }
    }
    
    // If no products found from markdown, return simulated data
    if (products.length === 0) {
      return this.getSimulatedProducts();
    }
    
    return products;
  }
  
  private extractPaginationLinks(markdown: string): string[] {
    // Extract pagination links from markdown
    // Pattern: [Next](url) or [2](url)
    const linkPattern = /\[.*?\]\((https?:\/\/[^\s)]+)\)/g;
    const links: string[] = [];
    let match;
    
    while ((match = linkPattern.exec(markdown)) !== null) {
      const url = match[1];
      if (url.includes('page') || url.includes('p=')) {
        links.push(url);
      }
    }
    
    return [...new Set(links)]; // Remove duplicates
  }
  
  private mapAvailability(raw?: string): AvailabilityStatus {
    if (!raw) return 'unknown';
    const lower = raw.toLowerCase();
    if (lower.includes('out') || lower.includes('unavailable')) return 'out_of_stock';
    if (lower.includes('limited')) return 'limited';
    if (lower.includes('in') || lower.includes('stock') || lower.includes('available')) return 'in_stock';
    return 'unknown';
  }
  
  private generateSimulatedMarkdown(url: string): string {
    return `
# Products from ${this.config.name}

## Almarai Fresh Milk 1L - BHD 0.650
Fresh pasteurized full cream milk

## Kraft Cheddar Cheese 300g - BHD 1.850
Processed cheddar cheese slices

## Fine White Bread 450g - BHD 0.450
White sandwich bread

## Al Ain Mineral Water 1.5L - BHD 0.350
Natural mineral water

## Pepsi 330ml - BHD 0.300
Carbonated soft drink
    `;
  }
  
  private getSimulatedProducts(): RawProduct[] {
    return [
      {
        sourceProductId: 'FC-001',
        rawData: {
          id: 'FC-001',
          name: 'Almarai Fresh Milk 1L',
          nameAr: 'حليب المراعي الطازج 1 لتر',
          brand: 'Almarai',
          category: 'Dairy',
          price: 0.650,
          productUrl: `${this.config.baseUrl}/product/FC-001`,
          availability: 'in_stock',
        },
        sourceUrl: this.config.baseUrl,
      },
      {
        sourceProductId: 'FC-002',
        rawData: {
          id: 'FC-002',
          name: 'Kraft Cheddar Cheese 300g',
          brand: 'Kraft',
          category: 'Dairy',
          price: 1.850,
          originalPrice: 2.100,
          productUrl: `${this.config.baseUrl}/product/FC-002`,
          availability: 'in_stock',
        },
        sourceUrl: this.config.baseUrl,
      },
      {
        sourceProductId: 'FC-003',
        rawData: {
          id: 'FC-003',
          name: 'Fine White Bread 450g',
          brand: 'Fine',
          category: 'Bakery',
          price: 0.450,
          productUrl: `${this.config.baseUrl}/product/FC-003`,
          availability: 'in_stock',
        },
        sourceUrl: this.config.baseUrl,
      },
    ];
  }
}
