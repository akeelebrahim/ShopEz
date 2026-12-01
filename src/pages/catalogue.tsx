import React, { useState, useMemo } from 'react';
import { Search, Filter, SlidersHorizontal, Grid3X3, List, X, ChevronDown, Star } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { cn, formatBHD, formatRelativeTime, debounce } from '@/lib/utils';
import { mockProducts, mockCategories, mockSources } from '@/lib/mock-data';
import type { Product } from '@/types';

function ProductCard({ product, onAddToList }: { product: Product; onAddToList: (p: Product) => void }) {
  const lowestPrice = product.store_listings
    ? Math.min(...product.store_listings.map(sp => sp.current_price))
    : 0;
  const storeCount = product.store_listings?.length || 0;
  const hasDiscount = product.store_listings?.some(sp => sp.discount_percentage);
  const discountPct = product.store_listings?.find(sp => sp.discount_percentage)?.discount_percentage;

  return (
    <Card className="group hover:shadow-md transition-all duration-200 overflow-hidden">
      <div className="aspect-square bg-muted/50 flex items-center justify-center relative">
        <span className="text-5xl">{product.category?.icon || '📦'}</span>
        {hasDiscount && (
          <Badge variant="error" className="absolute top-2 left-2">
            -{discountPct?.toFixed(0)}%
          </Badge>
        )}
      </div>
      <CardContent className="p-3">
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-1">
            <h3 className="text-sm font-medium leading-tight line-clamp-2">{product.name}</h3>
          </div>
          {product.brand && (
            <p className="text-xs text-muted-foreground">{product.brand}</p>
          )}
          <div className="flex items-center gap-1.5">
            <span className="text-lg font-bold text-primary-600">{formatBHD(lowestPrice)}</span>
            <span className="text-xs text-muted-foreground">from {storeCount} {storeCount === 1 ? 'store' : 'stores'}</span>
          </div>
          <div className="flex items-center justify-between pt-1">
            <Badge variant="secondary" className="text-[10px]">
              {product.category?.name}
            </Badge>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 text-xs text-primary-600 hover:text-primary-700 hover:bg-primary-50"
              onClick={() => onAddToList(product)}
            >
              + Add to List
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function CataloguePage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedBrand, setSelectedBrand] = useState<string | null>(null);
  const [selectedStore, setSelectedStore] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'price-asc' | 'price-desc' | 'name' | 'updated'>('price-asc');
  const [showFilters, setShowFilters] = useState(false);
  const [addedProducts, setAddedProducts] = useState<Set<string>>(new Set());

  const brands = useMemo(() => {
    const brandSet = new Set(mockProducts.map(p => p.brand).filter(Boolean));
    return Array.from(brandSet) as string[];
  }, []);

  const filteredProducts = useMemo(() => {
    let result = [...mockProducts];

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter(p =>
        p.name.toLowerCase().includes(q) ||
        p.brand?.toLowerCase().includes(q) ||
        p.description?.toLowerCase().includes(q)
      );
    }

    if (selectedCategory) {
      result = result.filter(p => p.category_id === selectedCategory);
    }

    if (selectedBrand) {
      result = result.filter(p => p.brand === selectedBrand);
    }

    if (selectedStore) {
      result = result.filter(p =>
        p.store_listings?.some(sp => sp.source_id === selectedStore)
      );
    }

    switch (sortBy) {
      case 'price-asc':
        result.sort((a, b) => {
          const aPrice = Math.min(...(a.store_listings?.map(sp => sp.current_price) || [0]));
          const bPrice = Math.min(...(b.store_listings?.map(sp => sp.current_price) || [0]));
          return aPrice - bPrice;
        });
        break;
      case 'price-desc':
        result.sort((a, b) => {
          const aPrice = Math.max(...(a.store_listings?.map(sp => sp.current_price) || [0]));
          const bPrice = Math.max(...(b.store_listings?.map(sp => sp.current_price) || [0]));
          return bPrice - aPrice;
        });
        break;
      case 'name':
        result.sort((a, b) => a.name.localeCompare(b.name));
        break;
      case 'updated':
        result.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
        break;
    }

    return result;
  }, [searchQuery, selectedCategory, selectedBrand, selectedStore, sortBy]);

  const handleAddToList = (product: Product) => {
    setAddedProducts(prev => new Set(prev).add(product.id));
    setTimeout(() => {
      setAddedProducts(prev => {
        const next = new Set(prev);
        next.delete(product.id);
        return next;
      });
    }, 2000);
  };

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedCategory(null);
    setSelectedBrand(null);
    setSelectedStore(null);
  };

  const hasActiveFilters = selectedCategory || selectedBrand || selectedStore;

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Product Catalogue</h1>
          <p className="text-sm text-muted-foreground">
            {filteredProducts.length} products from {mockSources.length} stores
          </p>
        </div>
      </div>

      {/* Search Bar */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search products, brands..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-11"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <Button
          variant={showFilters ? 'default' : 'outline'}
          size="icon"
          className="h-11 w-11 shrink-0"
          onClick={() => setShowFilters(!showFilters)}
        >
          <SlidersHorizontal className="w-4 h-4" />
        </Button>
      </div>

      {/* Filters Panel */}
      {showFilters && (
        <Card className="animate-fade-in">
          <CardContent className="p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Filters</h3>
              {hasActiveFilters && (
                <Button variant="ghost" size="sm" onClick={clearFilters}>
                  Clear all
                </Button>
              )}
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              {/* Category Filter */}
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Category</label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => setSelectedCategory(null)}
                    className={cn(
                      'px-2.5 py-1 rounded-full text-xs font-medium transition-colors',
                      !selectedCategory ? 'bg-primary-600 text-white' : 'bg-muted text-muted-foreground hover:bg-muted/80'
                    )}
                  >
                    All
                  </button>
                  {mockCategories.map(cat => (
                    <button
                      key={cat.id}
                      onClick={() => setSelectedCategory(selectedCategory === cat.id ? null : cat.id)}
                      className={cn(
                        'px-2.5 py-1 rounded-full text-xs font-medium transition-colors',
                        selectedCategory === cat.id ? 'bg-primary-600 text-white' : 'bg-muted text-muted-foreground hover:bg-muted/80'
                      )}
                    >
                      {cat.icon} {cat.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Brand Filter */}
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Brand</label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => setSelectedBrand(null)}
                    className={cn(
                      'px-2.5 py-1 rounded-full text-xs font-medium transition-colors',
                      !selectedBrand ? 'bg-primary-600 text-white' : 'bg-muted text-muted-foreground hover:bg-muted/80'
                    )}
                  >
                    All
                  </button>
                  {brands.map(brand => (
                    <button
                      key={brand}
                      onClick={() => setSelectedBrand(selectedBrand === brand ? null : brand)}
                      className={cn(
                        'px-2.5 py-1 rounded-full text-xs font-medium transition-colors',
                        selectedBrand === brand ? 'bg-primary-600 text-white' : 'bg-muted text-muted-foreground hover:bg-muted/80'
                      )}
                    >
                      {brand}
                    </button>
                  ))}
                </div>
              </div>

              {/* Store Filter */}
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Store</label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => setSelectedStore(null)}
                    className={cn(
                      'px-2.5 py-1 rounded-full text-xs font-medium transition-colors',
                      !selectedStore ? 'bg-primary-600 text-white' : 'bg-muted text-muted-foreground hover:bg-muted/80'
                    )}
                  >
                    All
                  </button>
                  {mockSources.map(source => (
                    <button
                      key={source.id}
                      onClick={() => setSelectedStore(selectedStore === source.id ? null : source.id)}
                      className={cn(
                        'px-2.5 py-1 rounded-full text-xs font-medium transition-colors',
                        selectedStore === source.id ? 'bg-primary-600 text-white' : 'bg-muted text-muted-foreground hover:bg-muted/80'
                      )}
                    >
                      {source.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Sort */}
            <div className="flex items-center gap-2 pt-2 border-t border-border">
              <span className="text-xs font-medium text-muted-foreground">Sort by:</span>
              {[
                { value: 'price-asc', label: 'Price: Low to High' },
                { value: 'price-desc', label: 'Price: High to Low' },
                { value: 'name', label: 'Name A-Z' },
                { value: 'updated', label: 'Recently Updated' },
              ].map(option => (
                <button
                  key={option.value}
                  onClick={() => setSortBy(option.value as any)}
                  className={cn(
                    'px-2.5 py-1 rounded-full text-xs font-medium transition-colors',
                    sortBy === option.value ? 'bg-primary-600 text-white' : 'bg-muted text-muted-foreground hover:bg-muted/80'
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Product Grid */}
      {filteredProducts.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
          {filteredProducts.map(product => (
            <ProductCard
              key={product.id}
              product={product}
              onAddToList={handleAddToList}
            />
          ))}
        </div>
      ) : (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <Search className="w-12 h-12 text-muted-foreground/50 mb-4" />
            <h3 className="text-lg font-semibold mb-1">No products found</h3>
            <p className="text-sm text-muted-foreground text-center max-w-md">
              Try adjusting your search or filters to find what you're looking for.
            </p>
            {hasActiveFilters && (
              <Button variant="outline" className="mt-4" onClick={clearFilters}>
                Clear all filters
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Added to list toast */}
      {addedProducts.size > 0 && (
        <div className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 animate-fade-in">
          <div className="bg-foreground text-background px-4 py-2.5 rounded-lg shadow-lg text-sm font-medium flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-primary-600 flex items-center justify-center text-white text-xs">✓</span>
            Added to shopping list
          </div>
        </div>
      )}
    </div>
  );
}
