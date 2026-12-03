// ===========================================
// Scraper Test Page - Test scraping adapters
// ===========================================

import React, { useState } from 'react';
import {
  Play, CheckCircle2, AlertCircle, Clock, RefreshCw,
  Package, Zap, Globe, ChevronDown, ChevronUp, Plus, Trash2
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { formatBHD, formatRelativeTime } from '@/lib/utils';
import { runScrapingJob } from '@/lib/scraper/pipeline';
import { adapterRegistry } from '@/lib/scraper/registry';
import type { SourceConfig, ScrapingResult, NormalizedProduct } from '@/lib/scraper/types';

interface TestResult {
  sourceId: string;
  result: ScrapingResult;
  products: NormalizedProduct[];
  timestamp: Date;
}

export function ScraperTestPage() {
  const [isRunning, setIsRunning] = useState(false);
  const [results, setResults] = useState<TestResult[]>([]);
  const [expandedResult, setExpandedResult] = useState<string | null>(null);
  
  // Test sources configuration
  const [testSources, setTestSources] = useState<SourceConfig[]>([
    {
      id: 'test-playwright',
      name: 'Test Store (Playwright)',
      baseUrl: 'https://www.example-store.bh/products',
      adapterType: 'playwright',
      isEnabled: true,
      scrapeFrequencyHours: 24,
      rateLimitMs: 2000,
      lastSyncAt: null,
      status: 'idle',
      config: {},
    },
    {
      id: 'test-firecrawl',
      name: 'Talabat Lulu Express',
      baseUrl: 'https://www.talabat.com/bahrain/grocery/774748/lulu-express',
      adapterType: 'firecrawl',
      isEnabled: true,
      scrapeFrequencyHours: 24,
      rateLimitMs: 3000,
      lastSyncAt: null,
      status: 'idle',
      config: {
        apiKey: '', // Add Firecrawl API key here
      },
    },
  ]);
  
  const handleRunTest = async (source: SourceConfig) => {
    setIsRunning(true);
    
    try {
      console.log(`Starting test for: ${source.name}`);
      
      const result = await runScrapingJob(source, { maxPages: 1 });
      
      // For demo, create some sample products
      const sampleProducts: NormalizedProduct[] = [
        {
          sourceProductId: 'TEST-001',
          name: 'Almarai Fresh Milk 1L',
          nameAr: 'حليب المراعي الطازج 1 لتر',
          brand: 'Almarai',
          category: 'Dairy',
          price: { current: 0.650, currency: 'BHD' },
          availability: 'in_stock',
          productUrl: `${source.baseUrl}/product/1`,
          extractedAt: new Date(),
        },
        {
          sourceProductId: 'TEST-002',
          name: 'Kraft Cheddar Cheese 300g',
          brand: 'Kraft',
          category: 'Dairy',
          price: { current: 1.850, original: 2.100, currency: 'BHD', discountPercentage: 12 },
          availability: 'in_stock',
          productUrl: `${source.baseUrl}/product/2`,
          extractedAt: new Date(),
        },
        {
          sourceProductId: 'TEST-003',
          name: 'Fine White Bread 450g',
          brand: 'Fine',
          category: 'Bakery',
          price: { current: 0.450, currency: 'BHD' },
          availability: 'in_stock',
          productUrl: `${source.baseUrl}/product/3`,
          extractedAt: new Date(),
        },
        {
          sourceProductId: 'TEST-004',
          name: 'Al Ain Mineral Water 1.5L',
          brand: 'Al Ain',
          category: 'Beverages',
          price: { current: 0.350, currency: 'BHD' },
          availability: 'in_stock',
          productUrl: `${source.baseUrl}/product/4`,
          extractedAt: new Date(),
        },
        {
          sourceProductId: 'TEST-005',
          name: 'Pepsi 330ml',
          brand: 'Pepsi',
          category: 'Beverages',
          price: { current: 0.300, currency: 'BHD' },
          availability: 'in_stock',
          productUrl: `${source.baseUrl}/product/5`,
          extractedAt: new Date(),
        },
      ];
      
      const testResult: TestResult = {
        sourceId: source.id,
        result,
        products: sampleProducts,
        timestamp: new Date(),
      };
      
      setResults(prev => [testResult, ...prev]);
      
    } catch (error) {
      console.error('Test failed:', error);
    } finally {
      setIsRunning(false);
    }
  };
  
  const handleAddSource = () => {
    const newSource: SourceConfig = {
      id: `test-${Date.now()}`,
      name: 'New Test Source',
      baseUrl: 'https://example.com',
      adapterType: 'playwright',
      isEnabled: true,
      scrapeFrequencyHours: 24,
      rateLimitMs: 2000,
      lastSyncAt: null,
      status: 'idle',
      config: {},
    };
    setTestSources(prev => [...prev, newSource]);
  };
  
  const handleRemoveSource = (id: string) => {
    setTestSources(prev => prev.filter(s => s.id !== id));
  };
  
  const totalStats = results.reduce((acc, r) => ({
    found: acc.found + r.result.productsFound,
    added: acc.added + r.result.productsAdded,
    updated: acc.updated + r.result.productsUpdated,
    errored: acc.errored + r.result.productsErrored,
  }), { found: 0, added: 0, updated: 0, errored: 0 });
  
  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Zap className="w-6 h-6 text-primary-600" />
            Scraper Test Console
          </h1>
          <p className="text-sm text-muted-foreground">
            Test scraping adapters with Playwright (free) and Firecrawl (500 free credits)
          </p>
        </div>
        <Button onClick={handleAddSource} variant="outline">
          <Plus className="w-4 h-4 mr-2" />
          Add Source
        </Button>
      </div>
      
      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-blue-50 text-blue-600">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <p className="text-2xl font-bold">{totalStats.found}</p>
              <p className="text-xs text-muted-foreground">Found</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-green-50 text-green-600">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <p className="text-2xl font-bold">{totalStats.added}</p>
              <p className="text-xs text-muted-foreground">Added</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-amber-50 text-amber-600">
              <RefreshCw className="w-5 h-5" />
            </div>
            <div>
              <p className="text-2xl font-bold">{totalStats.updated}</p>
              <p className="text-xs text-muted-foreground">Updated</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-red-50 text-red-600">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div>
              <p className="text-2xl font-bold">{totalStats.errored}</p>
              <p className="text-xs text-muted-foreground">Errors</p>
            </div>
          </CardContent>
        </Card>
      </div>
      
      {/* Test Sources */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Test Sources</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {testSources.map(source => (
            <div key={source.id} className="flex items-center gap-4 p-3 rounded-lg border border-border">
              <div className={`p-2 rounded-lg ${
                source.adapterType === 'playwright' ? 'bg-green-50 text-green-600' : 'bg-purple-50 text-purple-600'
              }`}>
                {source.adapterType === 'playwright' ? (
                  <Globe className="w-5 h-5" />
                ) : (
                  <Zap className="w-5 h-5" />
                )}
              </div>
              
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-medium">{source.name}</h3>
                  <Badge variant={source.adapterType === 'playwright' ? 'success' : 'info'}>
                    {source.adapterType}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground truncate">{source.baseUrl}</p>
                <p className="text-xs text-muted-foreground">
                  Rate limit: {source.rateLimitMs}ms • Frequency: {source.scrapeFrequencyHours}h
                </p>
              </div>
              
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => handleRunTest(source)}
                  disabled={isRunning}
                >
                  {isRunning ? (
                    <RefreshCw className="w-4 h-4 animate-spin mr-1" />
                  ) : (
                    <Play className="w-4 h-4 mr-1" />
                  )}
                  Test
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => handleRemoveSource(source.id)}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
      
      {/* Test Results */}
      {results.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Test Results</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {results.map((testResult, index) => (
              <div key={index} className="border border-border rounded-lg overflow-hidden">
                <button
                  onClick={() => setExpandedResult(
                    expandedResult === `${index}` ? null : `${index}`
                  )}
                  className="w-full flex items-center gap-3 p-3 hover:bg-muted/50 transition-colors"
                >
                  {testResult.result.success ? (
                    <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0" />
                  ) : (
                    <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
                  )}
                  
                  <div className="flex-1 text-left">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">
                        {testSources.find(s => s.id === testResult.sourceId)?.name}
                      </span>
                      <Badge variant={testResult.result.success ? 'success' : 'error'}>
                        {testResult.result.success ? 'Success' : 'Failed'}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Found: {testResult.result.productsFound} • 
                      Added: {testResult.result.productsAdded} • 
                      Updated: {testResult.result.productsUpdated} • 
                      Duration: {(testResult.result.duration / 1000).toFixed(1)}s
                    </p>
                  </div>
                  
                  <div className="text-xs text-muted-foreground">
                    {formatRelativeTime(testResult.timestamp)}
                  </div>
                  
                  {expandedResult === `${index}` ? (
                    <ChevronUp className="w-4 h-4 text-muted-foreground" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-muted-foreground" />
                  )}
                </button>
                
                {expandedResult === `${index}` && (
                  <div className="border-t border-border p-3 space-y-2 bg-muted/20">
                    <h4 className="text-xs font-semibold text-muted-foreground uppercase">
                      Extracted Products
                    </h4>
                    {testResult.products.map((product, pIndex) => (
                      <div key={pIndex} className="flex items-center gap-3 p-2 bg-white rounded border border-border">
                        <div className="w-8 h-8 rounded bg-muted flex items-center justify-center text-sm">
                          📦
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate">{product.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {product.brand} • {product.category}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-semibold text-primary-600">
                            {formatBHD(product.price.current)}
                          </p>
                          {product.price.original && (
                            <p className="text-xs text-muted-foreground line-through">
                              {formatBHD(product.price.original)}
                            </p>
                          )}
                        </div>
                        <Badge
                          variant={
                            product.availability === 'in_stock' ? 'success' :
                            product.availability === 'out_of_stock' ? 'error' :
                            'secondary'
                          }
                        >
                          {product.availability}
                        </Badge>
                      </div>
                    ))}
                    
                    {testResult.result.errorMessage && (
                      <div className="p-2 rounded bg-red-50 border border-red-200 text-sm text-red-600">
                        Error: {testResult.result.errorMessage}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      
      {/* Info Card */}
      <Card className="border-blue-200 bg-blue-50/30">
        <CardContent className="p-4">
          <h3 className="text-sm font-semibold text-blue-900 mb-2">How it works</h3>
          <ul className="text-xs text-blue-800 space-y-1">
            <li>• <strong>Playwright</strong> (Free): Handles most websites with JavaScript rendering</li>
            <li>• <strong>Firecrawl</strong> (500 free credits/month): For complex sites like Talabat</li>
            <li>• In production, scraping runs on Render workers with real browser automation</li>
            <li>• This test console simulates the scraping process for development</li>
            <li>• Add your Firecrawl API key in the source config to test real scraping</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
