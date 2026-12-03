// ===========================================
// Development Mock Data
// WARNING: This is for development UI testing only.
// Never use as production data.
// ===========================================

import type {
  Profile, Product, ProductCategory, SourceProduct, ProductSource,
  ShoppingList, ShoppingListItem, ShoppingListMember, Notification,
  ItemPriceSnapshot, ScrapingJob
} from '@/types';

export const mockCurrentUser: Profile = {
  id: 'user-1',
  email: 'ahmed@example.com',
  username: 'ahmed',
  display_name: 'Ahmed Al-Sabah',
  avatar_url: null,
  role: 'admin',
  is_active: true,
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-15T00:00:00Z',
};

export const mockUser2: Profile = {
  id: 'user-2',
  email: 'fatima@example.com',
  username: 'fatima',
  display_name: 'Fatima Ali',
  avatar_url: null,
  role: 'user',
  is_active: true,
  created_at: '2024-01-05T00:00:00Z',
  updated_at: '2024-01-20T00:00:00Z',
};

export const mockCategories: ProductCategory[] = [
  { id: 'cat-dairy', name: 'Dairy & Eggs', name_ar: 'ألبان وبيض', slug: 'dairy-eggs', parent_id: null, icon: '🥛', sort_order: 1 },
  { id: 'cat-bakery', name: 'Bread & Bakery', name_ar: 'مخبوزات', slug: 'bread-bakery', parent_id: null, icon: '🍞', sort_order: 2 },
  { id: 'cat-fruits', name: 'Fruits & Vegetables', name_ar: 'فواكه وخضروات', slug: 'fruits-vegetables', parent_id: null, icon: '🥬', sort_order: 3 },
  { id: 'cat-meat', name: 'Meat & Poultry', name_ar: 'لحوم ودواجن', slug: 'meat-poultry', parent_id: null, icon: '🥩', sort_order: 4 },
  { id: 'cat-beverages', name: 'Beverages', name_ar: 'مشروبات', slug: 'beverages', parent_id: null, icon: '🥤', sort_order: 5 },
  { id: 'cat-snacks', name: 'Snacks & Biscuits', name_ar: 'وجبات خفيفة', slug: 'snacks-biscuits', parent_id: null, icon: '🍪', sort_order: 6 },
  { id: 'cat-cereals', name: 'Cereals & Breakfast', name_ar: 'حبوب وفطور', slug: 'cereals-breakfast', parent_id: null, icon: '🥣', sort_order: 7 },
  { id: 'cat-canned', name: 'Canned & Packaged', name_ar: 'معلبات', slug: 'canned-packaged', parent_id: null, icon: '🥫', sort_order: 8 },
  { id: 'cat-frozen', name: 'Frozen Food', name_ar: 'مجمدات', slug: 'frozen-food', parent_id: null, icon: '🧊', sort_order: 9 },
  { id: 'cat-cleaning', name: 'Household Cleaning', name_ar: 'تنظيف منزلي', slug: 'household-cleaning', parent_id: null, icon: '🧹', sort_order: 10 },
  { id: 'cat-personal', name: 'Personal Care', name_ar: 'عناية شخصية', slug: 'personal-care', parent_id: null, icon: '🧴', sort_order: 11 },
  { id: 'cat-baby', name: 'Baby Products', name_ar: 'منتجات أطفال', slug: 'baby-products', parent_id: null, icon: '🍼', sort_order: 12 },
];

export const mockSources: ProductSource[] = [
  { id: 'source-1', name: 'Hypermarket Bahrain', base_url: 'https://hypermarket-bh.com', adapter_type: 'generic', is_enabled: true, scrape_frequency_hours: 24, rate_limit_ms: 2000, last_sync_at: '2024-01-20T03:00:00Z', status: 'idle', config: {} },
  { id: 'source-2', name: 'Mart Express', base_url: 'https://martexpress.bh', adapter_type: 'generic', is_enabled: true, scrape_frequency_hours: 24, rate_limit_ms: 2000, last_sync_at: '2024-01-20T04:00:00Z', status: 'idle', config: {} },
  { id: 'source-3', name: 'Fresh Market', base_url: 'https://freshmarket.bh', adapter_type: 'generic', is_enabled: true, scrape_frequency_hours: 12, rate_limit_ms: 3000, last_sync_at: '2024-01-20T06:00:00Z', status: 'idle', config: {} },
];

export const mockProducts: Product[] = [
  {
    id: 'prod-001', name: 'Almarai Fresh Milk 1L', name_ar: 'حليب المراعي الطازج 1 لتر', brand: 'Almarai',
    category_id: 'cat-dairy', description: 'Fresh pasteurized full cream milk', base_image_url: null,
    is_active: true, created_at: '2024-01-01T00:00:00Z', updated_at: '2024-01-20T00:00:00Z',
    category: mockCategories[0],
    store_listings: [
      { id: 'sp-1', product_id: 'prod-001', source_id: 'source-1', variant_id: null, source_product_id: 'HMB-001', current_price: 0.650, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T03:00:00Z', last_success_at: '2024-01-20T03:00:00Z' },
      { id: 'sp-2', product_id: 'prod-001', source_id: 'source-2', variant_id: null, source_product_id: 'ME-001', current_price: 0.700, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T04:00:00Z', last_success_at: '2024-01-20T04:00:00Z' },
      { id: 'sp-3', product_id: 'prod-001', source_id: 'source-3', variant_id: null, source_product_id: 'FM-001', current_price: 0.625, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T06:00:00Z', last_success_at: '2024-01-20T06:00:00Z' },
    ]
  },
  {
    id: 'prod-002', name: 'Almarai Fresh Milk 2L', name_ar: 'حليب المراعي الطازج 2 لتر', brand: 'Almarai',
    category_id: 'cat-dairy', description: 'Fresh pasteurized full cream milk family size', base_image_url: null,
    is_active: true, created_at: '2024-01-01T00:00:00Z', updated_at: '2024-01-20T00:00:00Z',
    category: mockCategories[0],
    store_listings: [
      { id: 'sp-4', product_id: 'prod-002', source_id: 'source-1', variant_id: null, source_product_id: 'HMB-002', current_price: 1.150, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T03:00:00Z', last_success_at: '2024-01-20T03:00:00Z' },
    ]
  },
  {
    id: 'prod-003', name: 'Kraft Cheddar Cheese Slices 300g', name_ar: 'جبنة كرافت شيدر شرائح 300 غ', brand: 'Kraft',
    category_id: 'cat-dairy', description: 'Processed cheddar cheese slices', base_image_url: null,
    is_active: true, created_at: '2024-01-01T00:00:00Z', updated_at: '2024-01-20T00:00:00Z',
    category: mockCategories[0],
    store_listings: [
      { id: 'sp-5', product_id: 'prod-003', source_id: 'source-1', variant_id: null, source_product_id: 'HMB-003', current_price: 1.850, original_price: 2.100, currency: 'BHD', discount_percentage: 11.9, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T03:00:00Z', last_success_at: '2024-01-20T03:00:00Z' },
      { id: 'sp-6', product_id: 'prod-003', source_id: 'source-2', variant_id: null, source_product_id: 'ME-003', current_price: 1.950, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T04:00:00Z', last_success_at: '2024-01-20T04:00:00Z' },
    ]
  },
  {
    id: 'prod-004', name: 'Fine White Bread 450g', name_ar: 'خبز فاين أبيض 450 غ', brand: 'Fine',
    category_id: 'cat-bakery', description: 'White sandwich bread', base_image_url: null,
    is_active: true, created_at: '2024-01-01T00:00:00Z', updated_at: '2024-01-20T00:00:00Z',
    category: mockCategories[1],
    store_listings: [
      { id: 'sp-7', product_id: 'prod-004', source_id: 'source-1', variant_id: null, source_product_id: 'HMB-004', current_price: 0.450, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T03:00:00Z', last_success_at: '2024-01-20T03:00:00Z' },
    ]
  },
  {
    id: 'prod-005', name: 'Al Ain Mineral Water 1.5L', name_ar: 'مياه العين 1.5 لتر', brand: 'Al Ain',
    category_id: 'cat-beverages', description: 'Natural mineral water', base_image_url: null,
    is_active: true, created_at: '2024-01-01T00:00:00Z', updated_at: '2024-01-20T00:00:00Z',
    category: mockCategories[4],
    store_listings: [
      { id: 'sp-8', product_id: 'prod-005', source_id: 'source-1', variant_id: null, source_product_id: 'HMB-005', current_price: 0.350, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T03:00:00Z', last_success_at: '2024-01-20T03:00:00Z' },
      { id: 'sp-9', product_id: 'prod-005', source_id: 'source-2', variant_id: null, source_product_id: 'ME-005', current_price: 0.300, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T04:00:00Z', last_success_at: '2024-01-20T04:00:00Z' },
    ]
  },
  {
    id: 'prod-006', name: 'Pepsi 330ml', name_ar: 'بيبسي 330 مل', brand: 'Pepsi',
    category_id: 'cat-beverages', description: 'Carbonated soft drink', base_image_url: null,
    is_active: true, created_at: '2024-01-01T00:00:00Z', updated_at: '2024-01-20T00:00:00Z',
    category: mockCategories[4],
    store_listings: [
      { id: 'sp-10', product_id: 'prod-006', source_id: 'source-1', variant_id: null, source_product_id: 'HMB-006', current_price: 0.300, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T03:00:00Z', last_success_at: '2024-01-20T03:00:00Z' },
      { id: 'sp-11', product_id: 'prod-006', source_id: 'source-3', variant_id: null, source_product_id: 'FM-006', current_price: 0.280, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T06:00:00Z', last_success_at: '2024-01-20T06:00:00Z' },
    ]
  },
  {
    id: 'prod-007', name: 'Lays Classic Chips 170g', name_ar: 'ليز بطاطس كلاسيك 170 غ', brand: 'Lays',
    category_id: 'cat-snacks', description: 'Classic salted potato chips', base_image_url: null,
    is_active: true, created_at: '2024-01-01T00:00:00Z', updated_at: '2024-01-20T00:00:00Z',
    category: mockCategories[5],
    store_listings: [
      { id: 'sp-12', product_id: 'prod-007', source_id: 'source-1', variant_id: null, source_product_id: 'HMB-007', current_price: 1.250, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T03:00:00Z', last_success_at: '2024-01-20T03:00:00Z' },
    ]
  },
  {
    id: 'prod-008', name: 'Oreo Original 154g', name_ar: 'أوريو أصلي 154 غ', brand: 'Oreo',
    category_id: 'cat-snacks', description: 'Chocolate sandwich cookies', base_image_url: null,
    is_active: true, created_at: '2024-01-01T00:00:00Z', updated_at: '2024-01-20T00:00:00Z',
    category: mockCategories[5],
    store_listings: [
      { id: 'sp-13', product_id: 'prod-008', source_id: 'source-1', variant_id: null, source_product_id: 'HMB-008', current_price: 0.950, original_price: 1.100, currency: 'BHD', discount_percentage: 13.6, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T03:00:00Z', last_success_at: '2024-01-20T03:00:00Z' },
      { id: 'sp-14', product_id: 'prod-008', source_id: 'source-2', variant_id: null, source_product_id: 'ME-008', current_price: 0.990, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T04:00:00Z', last_success_at: '2024-01-20T04:00:00Z' },
    ]
  },
  {
    id: 'prod-009', name: 'Americana Chicken Nuggets 400g', name_ar: 'أمريكانا ناجت دجاج 400 غ', brand: 'Americana',
    category_id: 'cat-frozen', description: 'Breaded chicken nuggets', base_image_url: null,
    is_active: true, created_at: '2024-01-01T00:00:00Z', updated_at: '2024-01-20T00:00:00Z',
    category: mockCategories[8],
    store_listings: [
      { id: 'sp-15', product_id: 'prod-009', source_id: 'source-1', variant_id: null, source_product_id: 'HMB-009', current_price: 2.500, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T03:00:00Z', last_success_at: '2024-01-20T03:00:00Z' },
    ]
  },
  {
    id: 'prod-010', name: 'Banana (1kg)', name_ar: 'موز (1 كغ)', brand: null,
    category_id: 'cat-fruits', description: 'Fresh bananas per kg', base_image_url: null,
    is_active: true, created_at: '2024-01-01T00:00:00Z', updated_at: '2024-01-20T00:00:00Z',
    category: mockCategories[2],
    store_listings: [
      { id: 'sp-16', product_id: 'prod-010', source_id: 'source-1', variant_id: null, source_product_id: 'HMB-010', current_price: 0.699, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T03:00:00Z', last_success_at: '2024-01-20T03:00:00Z' },
      { id: 'sp-17', product_id: 'prod-010', source_id: 'source-3', variant_id: null, source_product_id: 'FM-010', current_price: 0.599, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T06:00:00Z', last_success_at: '2024-01-20T06:00:00Z' },
    ]
  },
  {
    id: 'prod-011', name: 'Nadoca Butter 200g', name_ar: 'زبدة نادوكا 200 غ', brand: 'Nadoca',
    category_id: 'cat-dairy', description: 'Salted butter', base_image_url: null,
    is_active: true, created_at: '2024-01-01T00:00:00Z', updated_at: '2024-01-20T00:00:00Z',
    category: mockCategories[0],
    store_listings: [
      { id: 'sp-18', product_id: 'prod-011', source_id: 'source-1', variant_id: null, source_product_id: 'HMB-011', current_price: 0.850, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T03:00:00Z', last_success_at: '2024-01-20T03:00:00Z' },
    ]
  },
  {
    id: 'prod-012', name: 'Al Bayda Fresh Eggs 30pk', name_ar: 'بيض البيضاء الطازج 30 حبة', brand: 'Al Bayda',
    category_id: 'cat-dairy', description: 'Fresh table eggs 30 pack', base_image_url: null,
    is_active: true, created_at: '2024-01-01T00:00:00Z', updated_at: '2024-01-20T00:00:00Z',
    category: mockCategories[0],
    store_listings: [
      { id: 'sp-19', product_id: 'prod-012', source_id: 'source-1', variant_id: null, source_product_id: 'HMB-012', current_price: 2.250, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T03:00:00Z', last_success_at: '2024-01-20T03:00:00Z' },
      { id: 'sp-20', product_id: 'prod-012', source_id: 'source-2', variant_id: null, source_product_id: 'ME-012', current_price: 2.150, original_price: null, currency: 'BHD', discount_percentage: null, availability: 'in_stock', product_url: '#', image_url: null, is_available: true, last_verified_at: '2024-01-20T04:00:00Z', last_success_at: '2024-01-20T04:00:00Z' },
    ]
  },
];

export const mockShoppingLists: ShoppingList[] = [
  {
    id: 'list-1', owner_id: 'user-1', name: 'Weekly Groceries', description: 'Regular weekly shopping',
    status: 'shopping', estimated_total: 12.500, actual_total: 8.750, is_template: false,
    archived_at: null, completed_at: null, created_at: '2024-01-18T10:00:00Z', updated_at: '2024-01-20T08:00:00Z',
    owner: mockCurrentUser, item_count: 10, purchased_count: 7,
  },
  {
    id: 'list-2', owner_id: 'user-1', name: 'Party Supplies', description: 'Birthday party items',
    status: 'active', estimated_total: 25.000, actual_total: 0, is_template: false,
    archived_at: null, completed_at: null, created_at: '2024-01-19T14:00:00Z', updated_at: '2024-01-19T14:00:00Z',
    owner: mockCurrentUser, item_count: 15, purchased_count: 0,
  },
  {
    id: 'list-3', owner_id: 'user-1', name: 'Monthly Essentials', description: null,
    status: 'completed', estimated_total: 45.000, actual_total: 43.250, is_template: false,
    archived_at: null, completed_at: '2024-01-15T16:00:00Z', created_at: '2024-01-10T09:00:00Z', updated_at: '2024-01-15T16:00:00Z',
    owner: mockCurrentUser, item_count: 20, purchased_count: 20,
  },
];

export const mockShoppingListItems: ShoppingListItem[] = [
  {
    id: 'item-1', list_id: 'list-1', product_id: 'prod-001', variant_id: null, custom_name: null,
    quantity: 2, unit: 'piece', preferred_source_id: 'source-3', preferred_brand: null, max_price: 0.700,
    notes: 'Check expiry date', sort_order: 1, category_sort: 1, status: 'purchased',
    purchased_quantity: 2, actual_price: 0.625, replacement_text: null, shopper_notes: null,
    created_at: '2024-01-18T10:00:00Z', updated_at: '2024-01-20T08:00:00Z',
    product: mockProducts[0],
    price_snapshot: { id: 'snap-1', item_id: 'item-1', estimated_price: 0.650, estimated_source_id: 'source-1', estimated_at: '2024-01-18T10:00:00Z', current_price: 0.625, current_at: '2024-01-20T06:00:00Z' }
  },
  {
    id: 'item-2', list_id: 'list-1', product_id: 'prod-003', variant_id: null, custom_name: null,
    quantity: 1, unit: 'piece', preferred_source_id: 'source-1', preferred_brand: 'Kraft', max_price: 2.000,
    notes: null, sort_order: 2, category_sort: 1, status: 'purchased',
    purchased_quantity: 1, actual_price: 1.850, replacement_text: null, shopper_notes: null,
    created_at: '2024-01-18T10:00:00Z', updated_at: '2024-01-20T08:15:00Z',
    product: mockProducts[2],
    price_snapshot: { id: 'snap-2', item_id: 'item-2', estimated_price: 1.850, estimated_source_id: 'source-1', estimated_at: '2024-01-18T10:00:00Z', current_price: 1.850, current_at: '2024-01-20T03:00:00Z' }
  },
  {
    id: 'item-3', list_id: 'list-1', product_id: 'prod-004', variant_id: null, custom_name: null,
    quantity: 2, unit: 'piece', preferred_source_id: null, preferred_brand: null, max_price: null,
    notes: 'Whole wheat if available', sort_order: 3, category_sort: 2, status: 'purchased',
    purchased_quantity: 2, actual_price: 0.450, replacement_text: null, shopper_notes: 'Only white available',
    created_at: '2024-01-18T10:00:00Z', updated_at: '2024-01-20T08:20:00Z',
    product: mockProducts[3],
    price_snapshot: { id: 'snap-3', item_id: 'item-3', estimated_price: 0.450, estimated_source_id: 'source-1', estimated_at: '2024-01-18T10:00:00Z', current_price: 0.450, current_at: '2024-01-20T03:00:00Z' }
  },
  {
    id: 'item-4', list_id: 'list-1', product_id: 'prod-005', variant_id: null, custom_name: null,
    quantity: 6, unit: 'piece', preferred_source_id: 'source-2', preferred_brand: null, max_price: 0.350,
    notes: null, sort_order: 4, category_sort: 5, status: 'purchased',
    purchased_quantity: 6, actual_price: 0.300, replacement_text: null, shopper_notes: null,
    created_at: '2024-01-18T10:00:00Z', updated_at: '2024-01-20T08:30:00Z',
    product: mockProducts[4],
    price_snapshot: { id: 'snap-4', item_id: 'item-4', estimated_price: 0.300, estimated_source_id: 'source-2', estimated_at: '2024-01-18T10:00:00Z', current_price: 0.300, current_at: '2024-01-20T04:00:00Z' }
  },
  {
    id: 'item-5', list_id: 'list-1', product_id: 'prod-012', variant_id: null, custom_name: null,
    quantity: 1, unit: 'piece', preferred_source_id: 'source-2', preferred_brand: null, max_price: 2.300,
    notes: null, sort_order: 5, category_sort: 1, status: 'purchased',
    purchased_quantity: 1, actual_price: 2.150, replacement_text: null, shopper_notes: null,
    created_at: '2024-01-18T10:00:00Z', updated_at: '2024-01-20T08:35:00Z',
    product: mockProducts[11],
    price_snapshot: { id: 'snap-5', item_id: 'item-5', estimated_price: 2.150, estimated_source_id: 'source-2', estimated_at: '2024-01-18T10:00:00Z', current_price: 2.150, current_at: '2024-01-20T04:00:00Z' }
  },
  {
    id: 'item-6', list_id: 'list-1', product_id: 'prod-010', variant_id: null, custom_name: null,
    quantity: 1, unit: 'kg', preferred_source_id: null, preferred_brand: null, max_price: 0.700,
    notes: 'Not too ripe', sort_order: 6, category_sort: 3, status: 'purchased',
    purchased_quantity: 1, actual_price: 0.599, replacement_text: null, shopper_notes: null,
    created_at: '2024-01-18T10:00:00Z', updated_at: '2024-01-20T08:40:00Z',
    product: mockProducts[9],
    price_snapshot: { id: 'snap-6', item_id: 'item-6', estimated_price: 0.599, estimated_source_id: 'source-3', estimated_at: '2024-01-18T10:00:00Z', current_price: 0.599, current_at: '2024-01-20T06:00:00Z' }
  },
  {
    id: 'item-7', list_id: 'list-1', product_id: 'prod-011', variant_id: null, custom_name: null,
    quantity: 1, unit: 'piece', preferred_source_id: null, preferred_brand: 'Nadoca', max_price: null,
    notes: null, sort_order: 7, category_sort: 1, status: 'purchased',
    purchased_quantity: 1, actual_price: 0.850, replacement_text: null, shopper_notes: null,
    created_at: '2024-01-18T10:00:00Z', updated_at: '2024-01-20T08:45:00Z',
    product: mockProducts[10],
    price_snapshot: { id: 'snap-7', item_id: 'item-7', estimated_price: 0.850, estimated_source_id: 'source-1', estimated_at: '2024-01-18T10:00:00Z', current_price: 0.850, current_at: '2024-01-20T03:00:00Z' }
  },
  {
    id: 'item-8', list_id: 'list-1', product_id: 'prod-006', variant_id: null, custom_name: null,
    quantity: 4, unit: 'piece', preferred_source_id: null, preferred_brand: null, max_price: 0.350,
    notes: null, sort_order: 8, category_sort: 5, status: 'pending',
    purchased_quantity: null, actual_price: null, replacement_text: null, shopper_notes: null,
    created_at: '2024-01-18T10:00:00Z', updated_at: '2024-01-18T10:00:00Z',
    product: mockProducts[5],
    price_snapshot: { id: 'snap-8', item_id: 'item-8', estimated_price: 0.280, estimated_source_id: 'source-3', estimated_at: '2024-01-18T10:00:00Z', current_price: 0.280, current_at: '2024-01-20T06:00:00Z' }
  },
  {
    id: 'item-9', list_id: 'list-1', product_id: 'prod-007', variant_id: null, custom_name: null,
    quantity: 2, unit: 'piece', preferred_source_id: null, preferred_brand: null, max_price: null,
    notes: 'Large pack', sort_order: 9, category_sort: 6, status: 'pending',
    purchased_quantity: null, actual_price: null, replacement_text: null, shopper_notes: null,
    created_at: '2024-01-18T10:00:00Z', updated_at: '2024-01-18T10:00:00Z',
    product: mockProducts[6],
    price_snapshot: { id: 'snap-9', item_id: 'item-9', estimated_price: 1.250, estimated_source_id: 'source-1', estimated_at: '2024-01-18T10:00:00Z', current_price: 1.250, current_at: '2024-01-20T03:00:00Z' }
  },
  {
    id: 'item-10', list_id: 'list-1', product_id: 'prod-009', variant_id: null, custom_name: null,
    quantity: 1, unit: 'piece', preferred_source_id: null, preferred_brand: null, max_price: 3.000,
    notes: null, sort_order: 10, category_sort: 9, status: 'pending',
    purchased_quantity: null, actual_price: null, replacement_text: null, shopper_notes: null,
    created_at: '2024-01-18T10:00:00Z', updated_at: '2024-01-18T10:00:00Z',
    product: mockProducts[8],
    price_snapshot: { id: 'snap-10', item_id: 'item-10', estimated_price: 2.500, estimated_source_id: 'source-1', estimated_at: '2024-01-18T10:00:00Z', current_price: 2.500, current_at: '2024-01-20T03:00:00Z' }
  },
];

export const mockNotifications: Notification[] = [
  { id: 'notif-1', user_id: 'user-1', type: 'item_purchased', title: 'Item Purchased', message: 'Almarai Fresh Milk 1L was purchased for BHD 0.625', data: { list_id: 'list-1', item_id: 'item-1' }, is_read: false, created_at: '2024-01-20T08:00:00Z' },
  { id: 'notif-2', user_id: 'user-1', type: 'list_completed', title: 'Shopping Progress', message: '7 of 10 items purchased in Weekly Groceries', data: { list_id: 'list-1' }, is_read: false, created_at: '2024-01-20T08:45:00Z' },
  { id: 'notif-3', user_id: 'user-1', type: 'system', title: 'Price Drop Alert', message: 'Kraft Cheddar Cheese is now 11.9% off at Hypermarket Bahrain', data: { product_id: 'prod-003' }, is_read: true, created_at: '2024-01-19T12:00:00Z' },
];

export const mockScrapingJobs: ScrapingJob[] = [
  { id: 'job-1', source_id: 'source-1', status: 'completed', started_at: '2024-01-20T03:00:00Z', completed_at: '2024-01-20T03:45:00Z', products_found: 150, products_added: 5, products_updated: 145, products_errored: 0, error_message: null, created_at: '2024-01-20T03:00:00Z', source: mockSources[0] },
  { id: 'job-2', source_id: 'source-2', status: 'completed', started_at: '2024-01-20T04:00:00Z', completed_at: '2024-01-20T04:30:00Z', products_found: 120, products_added: 2, products_updated: 118, products_errored: 0, error_message: null, created_at: '2024-01-20T04:00:00Z', source: mockSources[1] },
  { id: 'job-3', source_id: 'source-3', status: 'failed', started_at: '2024-01-20T06:00:00Z', completed_at: '2024-01-20T06:15:00Z', products_found: 45, products_added: 0, products_updated: 45, products_errored: 12, error_message: 'Connection timeout after 3 retries', created_at: '2024-01-20T06:00:00Z', source: mockSources[2] },
];

export const mockListMembers: ShoppingListMember[] = [
  { id: 'member-1', list_id: 'list-1', user_id: 'user-1', role: 'owner', assigned_by: null, status: 'accepted', accepted_at: '2024-01-18T10:00:00Z', created_at: '2024-01-18T10:00:00Z', user: mockCurrentUser },
  { id: 'member-2', list_id: 'list-1', user_id: 'user-2', role: 'shopper', assigned_by: 'user-1', status: 'accepted', accepted_at: '2024-01-18T11:00:00Z', created_at: '2024-01-18T10:30:00Z', user: mockUser2 },
];
