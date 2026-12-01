// ===========================================
// Core Types for Smart Shopping Bahrain
// ===========================================

export type UserRole = 'user' | 'admin';

export type ListStatus = 'draft' | 'active' | 'shopping' | 'completed' | 'archived';
export type MemberRole = 'owner' | 'planner' | 'shopper';
export type MemberStatus = 'pending' | 'accepted' | 'rejected';
export type ItemStatus = 'pending' | 'purchased' | 'unavailable' | 'substituted' | 'skipped';
export type AvailabilityStatus = 'in_stock' | 'out_of_stock' | 'limited' | 'unknown';
export type SourceStatus = 'idle' | 'running' | 'error' | 'disabled';
export type JobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
export type NotificationType = 
  | 'list_assigned' | 'list_accepted' | 'list_rejected'
  | 'item_purchased' | 'item_unavailable' | 'list_completed'
  | 'price_drop' | 'system';

export interface Profile {
  id: string;
  email: string;
  username: string | null;
  display_name: string;
  avatar_url: string | null;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Notification {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  message: string;
  data: Record<string, any>;
  is_read: boolean;
  created_at: string;
}

export interface ProductCategory {
  id: string;
  name: string;
  name_ar: string | null;
  slug: string;
  parent_id: string | null;
  icon: string | null;
  sort_order: number;
  children?: ProductCategory[];
}

export interface Product {
  id: string;
  name: string;
  name_ar: string | null;
  brand: string | null;
  category_id: string | null;
  description: string | null;
  base_image_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  category?: ProductCategory;
  variants?: ProductVariant[];
  store_listings?: SourceProduct[];
}

export interface ProductVariant {
  id: string;
  product_id: string;
  name: string;
  size_weight: string | null;
  color_flavor: string | null;
  barcode: string | null;
  sku: string | null;
}

export interface ProductSource {
  id: string;
  name: string;
  base_url: string;
  adapter_type: string;
  is_enabled: boolean;
  scrape_frequency_hours: number;
  rate_limit_ms: number;
  last_sync_at: string | null;
  status: SourceStatus;
  config: Record<string, any>;
}

export interface SourceProduct {
  id: string;
  product_id: string;
  source_id: string;
  variant_id: string | null;
  source_product_id: string;
  current_price: number;
  original_price: number | null;
  currency: string;
  discount_percentage: number | null;
  availability: AvailabilityStatus;
  product_url: string;
  image_url: string | null;
  is_available: boolean;
  last_verified_at: string;
  last_success_at: string;
  source?: ProductSource;
}

export interface PriceHistory {
  id: string;
  source_product_id: string;
  price: number;
  original_price: number | null;
  availability: AvailabilityStatus;
  recorded_at: string;
}

export interface ShoppingList {
  id: string;
  owner_id: string;
  name: string;
  description: string | null;
  status: ListStatus;
  estimated_total: number;
  actual_total: number;
  is_template: boolean;
  archived_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  owner?: Profile;
  members?: ShoppingListMember[];
  items?: ShoppingListItem[];
  item_count?: number;
  purchased_count?: number;
}

export interface ShoppingListMember {
  id: string;
  list_id: string;
  user_id: string;
  role: MemberRole;
  assigned_by: string | null;
  status: MemberStatus;
  accepted_at: string | null;
  created_at: string;
  user?: Profile;
}

export interface ShoppingListItem {
  id: string;
  list_id: string;
  product_id: string | null;
  variant_id: string | null;
  custom_name: string | null;
  quantity: number;
  unit: string;
  preferred_source_id: string | null;
  preferred_brand: string | null;
  max_price: number | null;
  notes: string | null;
  sort_order: number;
  category_sort: number;
  status: ItemStatus;
  purchased_quantity: number | null;
  actual_price: number | null;
  replacement_text: string | null;
  shopper_notes: string | null;
  created_at: string;
  updated_at: string;
  product?: Product;
  variant?: ProductVariant;
  price_snapshot?: ItemPriceSnapshot;
  preferred_source?: ProductSource;
}

export interface ItemPriceSnapshot {
  id: string;
  item_id: string;
  estimated_price: number;
  estimated_source_id: string | null;
  estimated_at: string;
  current_price: number | null;
  current_at: string | null;
}

export interface ItemActivityLog {
  id: string;
  item_id: string;
  user_id: string;
  action: string;
  details: Record<string, any>;
  created_at: string;
  user?: Profile;
}

export interface ScrapingJob {
  id: string;
  source_id: string;
  status: JobStatus;
  started_at: string | null;
  completed_at: string | null;
  products_found: number;
  products_added: number;
  products_updated: number;
  products_errored: number;
  error_message: string | null;
  created_at: string;
  source?: ProductSource;
}

export interface DashboardStats {
  activeLists: number;
  sharedLists: number;
  completedThisMonth: number;
  totalSpent: number;
  recentProducts: number;
}
