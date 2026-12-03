// ===========================================
// Playwright Adapter - Free, handles JS-rendered sites
// ===========================================

import { BaseAdapter } from '../base-adapter';
import type {
  SourceConfig,
  RawProduct,
  NormalizedProduct,
  ExtractionOptions,
  AvailabilityStatus
} from '../types';

// Note: In browser environment, we simulate Playwright behavior
// In production (Render worker), actual Playwright would be used

interface PlaywrightProductData {
  id: string;
  name: string;
  nameAr?: string;
  brand?: string;
  category?: string;
  price: number;
  originalPrice?: number;
  imageUrl?: string;
  productUrl: string;
  availability?: string;
  size?: string;
}

export class PlaywrightAdapter extends BaseAdapter {
  readonly adapterType = 'playwright';
  readonly name = 'Playwright Generic';
  
  private selectors: ProductSelectors = DEFAULT_SELECTORS;
  
  async initialize(config: SourceConfig): Promise<void> {
    await super.initialize(config);
    
    // Load source-specific selectors if provided
    if (config.config?.selectors) {
      this.selectors = { ...DEFAULT_SELECTORS, ...config.config.selectors };
    }
    
    this.logger.info('Playwright adapter initialized', {
      baseUrl: config.baseUrl,
      rateLimit: config.rateLimitMs,
    });
  }
  
  async extractProducts(options?: ExtractionOptions): Promise<RawProduct[]> {
    this.logger.info('Starting product extraction', { options });
    
    const products: RawProduct[] = [];
    const maxPages = options?.maxPages || 5;
    
    try {
      // In production, this would use actual Playwright:
      // const browser = await chromium.launch({ headless: true });
      // const page = await browser.newPage();
      
      // For now, simulate the extraction process
      // This demonstrates the architecture - actual implementation
      // would run on Render worker with real Playwright
      
      for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
        this.logger.info(`Extracting page ${pageNum}/${maxPages}`);
        
        // Simulate page navigation
        const pageUrl = this.buildPageUrl(pageNum);
        
        // In production:
        // await page.goto(pageUrl, { waitUntil: 'networkidle' });
        // await page.waitForSelector(this.selectors.productCard);
        
        // Extract products from page
        const pageProducts = await this.extractFromPage(pageUrl, pageNum);
        products.push(...pageProducts);
        
        // Rate limiting
        await this.delay(this.config.rateLimitMs);
        
        // Check if we should stop (no more products)
        if (pageProducts.length === 0) {
          this.logger.info('No more products found, stopping pagination');
          break;
        }
      }
      
      this.logger.info('Extraction complete', { totalProducts: products.length });
      return products;
      
    } catch (error) {
      this.logger.error('Extraction failed', { error: String(error) });
      throw error;
    }
  }
  
  normalizeProduct(raw: RawProduct): NormalizedProduct {
    const data = raw.rawData as PlaywrightProductData;
    
    return {
      sourceProductId: data.id || raw.sourceProductId,
      name: this.cleanName(data.name),
      nameAr: data.nameAr ? this.cleanName(data.nameAr) : undefined,
      brand: data.brand || undefined,
      category: data.category || undefined,
      description: undefined, // Would be extracted from product page
      imageUrl: data.imageUrl || undefined,
      price: {
        current: data.price,
        original: data.originalPrice || undefined,
        currency: 'BHD',
        discountPercentage: data.originalPrice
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
  
  private buildPageUrl(page: number): string {
    const baseUrl = this.config.baseUrl;
    // Different sites have different pagination patterns
    // This is configurable per source
    if (this.config.config?.paginationPattern === 'query') {
      return `${baseUrl}?page=${page}`;
    }
    if (this.config.config?.paginationPattern === 'path') {
      return `${baseUrl}/page/${page}`;
    }
    return baseUrl;
  }
  
  private async extractFromPage(url: string, pageNum: number): Promise<RawProduct[]> {
    // ===========================================
    // PRODUCTION IMPLEMENTATION (Render Worker):
    // ===========================================
    // 
    // const browser = await chromium.launch({ headless: true });
    // const context = await browser.newContext({
    //   userAgent: 'SmartShoppingBH/1.0 (Product Catalogue)',
    //   viewport: { width: 1920, height: 1080 },
    // });
    // const page = await context.newPage();
    //
    // await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
    // await page.waitForSelector(this.selectors.productCard, { timeout: 10000 });
    //
    // const products = await page.evaluate((selectors) => {
    //   const cards = document.querySelectorAll(selectors.productCard);
    //   return Array.from(cards).map(card => ({
    //     id: card.querySelector(selectors.productId)?.getAttribute('data-id') || '',
    //     name: card.querySelector(selectors.productName)?.textContent?.trim() || '',
    //     brand: card.querySelector(selectors.brand)?.textContent?.trim() || '',
    //     price: parseFloat(card.querySelector(selectors.price)?.textContent?.replace(/[^\d.]/g, '') || '0'),
    //     originalPrice: card.querySelector(selectors.originalPrice)?.textContent
    //       ? parseFloat(card.querySelector(selectors.originalPrice).textContent.replace(/[^\d.]/g, ''))
    //       : undefined,
    //     imageUrl: card.querySelector(selectors.image)?.getAttribute('src') || '',
    //     productUrl: card.querySelector(selectors.productLink)?.getAttribute('href') || '',
    //     availability: card.querySelector(selectors.availability)?.textContent?.trim() || 'in_stock',
    //   }));
    // }, this.selectors);
    //
    // await browser.close();
    //
    // return products.map(p => ({
    //   sourceProductId: p.id,
    //   rawData: p,
    //   sourceUrl: url,
    // }));
    
    // ===========================================
    // DEVELOPMENT SIMULATION:
    // Returns mock data for testing the architecture
    // ===========================================
    
    this.logger.info(`Simulating extraction from page ${pageNum}: ${url}`);
    
    // Simulate some products for development/testing
    const simulatedProducts: RawProduct[] = pageNum === 1 ? [
      {
        sourceProductId: 'PW-001',
        rawData: {
          id: 'PW-001',
          name: 'Almarai Fresh Milk 1L',
          nameAr: 'حليب المراعي الطازج 1 لتر',
          brand: 'Almarai',
          category: 'Dairy',
          price: 0.650,
          imageUrl: 'https://example.com/almarai-milk.jpg',
          productUrl: `${url}/product/PW-001`,
          availability: 'in_stock',
        },
        sourceUrl: url,
      },
      {
        sourceProductId: 'PW-002',
        rawData: {
          id: 'PW-002',
          name: 'Kraft Cheddar Cheese 300g',
          nameAr: 'جبنة كرافت شيدر 300 غ',
          brand: 'Kraft',
          category: 'Dairy',
          price: 1.850,
          originalPrice: 2.100,
          imageUrl: 'https://example.com/kraft-cheese.jpg',
          productUrl: `${url}/product/PW-002`,
          availability: 'in_stock',
        },
        sourceUrl: url,
      },
      {
        sourceProductId: 'PW-003',
        rawData: {
          id: 'PW-003',
          name: 'Fine White Bread 450g',
          brand: 'Fine',
          category: 'Bakery',
          price: 0.450,
          imageUrl: 'https://example.com/fine-bread.jpg',
          productUrl: `${url}/product/PW-003`,
          availability: 'in_stock',
        },
        sourceUrl: url,
      },
    ] : [];
    
    return simulatedProducts;
  }
  
  private mapAvailability(raw?: string): AvailabilityStatus {
    if (!raw) return 'unknown';
    
    const lower = raw.toLowerCase();
    
    if (lower.includes('out') || lower.includes('unavailable') || lower.includes('نفذ')) {
      return 'out_of_stock';
    }
    if (lower.includes('limited') || lower.includes('few') || lower.includes('limited')) {
      return 'limited';
    }
    if (lower.includes('in') || lower.includes('stock') || lower.includes('available') || lower.includes('متوفر')) {
      return 'in_stock';
    }
    
    return 'unknown';
  }
}

// ===========================================
// Selectors Configuration
// ===========================================

interface ProductSelectors {
  productCard: string;
  productId: string;
  productName: string;
  brand: string;
  price: string;
  originalPrice: string;
  image: string;
  productLink: string;
  availability: string;
  category: string;
  pagination: string;
}

const DEFAULT_SELECTORS: ProductSelectors = {
  productCard: '[data-testid="product-card"], .product-card, .product-item, .product-tile',
  productId: '[data-product-id], [data-id]',
  productName: '.product-name, .product-title, h3, h4, [data-testid="product-name"]',
  brand: '.product-brand, .brand-name, [data-testid="product-brand"]',
  price: '.product-price, .price, .current-price, [data-testid="product-price"]',
  originalPrice: '.original-price, .was-price, .old-price, [data-testid="original-price"]',
  image: 'img.product-image, .product-img img, [data-testid="product-image"]',
  productLink: 'a.product-link, a[href*="product"], .product-card a',
  availability: '.availability, .stock-status, [data-testid="availability"]',
  category: '.category, .product-category',
  pagination: '.pagination .next, [data-testid="next-page"]',
};
