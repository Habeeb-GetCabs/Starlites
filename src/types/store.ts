export type CategorySlug = string;

export type ProductSize = 'XS' | 'S' | 'M' | 'L' | 'XL' | 'XXL' | '3XL' | 'Free Size';

export type ProductStatus = 'active' | 'draft' | 'out_of_stock';

export type SortOption = 'newest' | 'price-asc' | 'price-desc' | 'popularity';

export type OrderPaymentMethod =
  | 'upi_qr'
  | 'upi_id'
  | 'bank_transfer'
  | 'cod'
  | 'razorpay'
  | 'upi_manual';

export type PaymentStatus =
  | 'pending'
  | 'pending_verification'
  | 'paid'
  | 'failed'
  | 'refunded'
  | 'cancelled';

export type OrderStatus =
  | 'enquiry'
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'packed'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export interface ProductColor {
  name: string;
  hex: string;
}

export interface ProductVariant {
  id: number;
  productId: string;
  size: ProductSize;
  colorName: string;
  colorHex: string;
  sku: string;
  stockQuantity: number;
  availableStock: number; // stockQuantity minus unexpired reservations
  priceOverride: number | null;
  isActive: boolean;
}

export interface ProductImageRef {
  id: string;
  source: 'asset' | 'indexeddb' | 'firestore_media' | 'url';
  assetKey?: string;
  url?: string;
  isPrimary: boolean;
  sortOrder?: number;
  alt?: string;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  category: CategorySlug;
  description: string;
  fabricCare: string;
  sellingPrice: number;
  originalPrice: number;
  sizes: ProductSize[];
  colors: ProductColor[];
  variants?: ProductVariant[];
  totalStock?: number;
  status: ProductStatus;
  isFeatured?: boolean;
  isNewArrival: boolean;
  isBestSeller: boolean;
  popularityScore: number;
  createdAt: string;
  updatedAt?: string;
  images: ProductImageRef[];
}

export interface CategoryInfo {
  id?: number;
  slug: CategorySlug;
  name: string;
  shortName: string;
  subtitle?: string;
  description: string;
  assetKey: string;
  imageUrl?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface Banner {
  id: number;
  kicker: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaLink: string;
  placement: 'hero' | 'promo';
  imageSource: 'asset' | 'url';
  assetKey: string;
  imageUrl: string;
  sortOrder: number;
  isActive: boolean;
}

export interface Coupon {
  id: number;
  code: string;
  description: string;
  discountType: 'percent' | 'flat';
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount: number | null;
  usageLimit: number | null;
  usedCount: number;
  startsAt: string | null;
  expiresAt: string | null;
  isActive: boolean;
}

export interface StoreSettings {
  id: string;
  storeName: string;
  tagline: string;
  supportEmail: string;
  supportPhone: string;
  whatsappNumber: string;
  whatsappNotificationsEnabled: boolean;
  businessAddress: string;
  flatShippingFee: number;
  freeShippingThreshold: number;
  taxEnabled: boolean;
  taxRatePercent: number;
  upiQrEnabled: boolean;
  upiQrImageUrl: string;
  upiIdEnabled: boolean;
  upiId: string;
  bankTransferEnabled: boolean;
  bankAccountName: string;
  bankName: string;
  bankAccountNumber: string;
  bankIfscCode: string;
  bankBranch: string;
  codEnabled: boolean;
  razorpayEnabled: boolean;
  announcementText: string;
  razorpayConfigured?: boolean;
  updatedAt?: string;
}

export interface CartItem {
  key: string;
  productId: string;
  variantId?: number;
  size: ProductSize;
  colorName: string;
  colorHex: string;
  quantity: number;
  addedAt: string;
}

export interface OrderItem {
  id: string | number;
  orderId: string;
  customerUid?: string | null;
  productId: string;
  variantId?: number | null;
  productName: string;
  size: ProductSize;
  colorName: string;
  colorHex: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface Order {
  id: string;
  orderCode: string;
  isGuest: boolean;
  customerUid: string | null;
  customerEmail: string | null;
  customerName: string;
  phone: string;
  address: string;
  city: string;
  pincode: string;
  notes: string;
  paymentMethod: OrderPaymentMethod;
  paymentStatus: PaymentStatus;
  status: OrderStatus;
  razorpayOrderId?: string | null;
  razorpayPaymentId?: string | null;
  couponCode?: string | null;
  discountAmount: number;
  itemCount: number;
  subtotal: number;
  shippingFee: number;
  taxAmount: number;
  grandTotal: number;
  courierName?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  paymentReference?: string;
  adminNote?: string;
  stockDeducted?: boolean;
  paidAt?: string | null;
  createdAt: string;
  updatedAt: string;
  items?: OrderItem[];
}

export interface OrderTrackingInfo {
  orderId: string;
  orderCode: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: OrderPaymentMethod;
  paymentReference?: string;
  itemCount: number;
  subtotal: number;
  discountAmount: number;
  shippingFee: number;
  taxAmount: number;
  grandTotal: number;
  courierName: string;
  trackingNumber: string;
  trackingUrl: string;
  createdAt: string;
  updatedAt: string;
  items?: OrderItem[];
}

export interface CustomerSummary {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  role: string;
  phone: string;
  defaultAddress: string;
  defaultCity: string;
  defaultPincode: string;
  orderCount: number;
  totalSpent: number;
  lastOrderAt: string | null;
  createdAt: string;
}

export interface UserProfile {
  uid: string;
  displayName?: string;
  email: string;
  role?: string;
  phone?: string;
  defaultAddress?: string;
  defaultCity?: string;
  defaultPincode?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductFilterState {
  category: CategorySlug | 'all';
  query: string;
  sizes: ProductSize[];
  colors: string[];
  minPrice: number | null;
  maxPrice: number | null;
  onlyNewArrivals?: boolean;
  onlyBestSellers?: boolean;
  includeNonActive?: boolean;
}

export type AppRoute =
  | { view: 'home' }
  | { view: 'shop'; category?: CategorySlug | 'all'; collection?: 'new' | 'best'; query?: string }
  | { view: 'product'; productId: string }
  | { view: 'checkout' }
  | { view: 'orders'; orderCode?: string }
  | { view: 'admin' }
  | {
      view: 'info';
      page:
        | 'story'
        | 'size-guide'
        | 'care'
        | 'shipping'
        | 'returns'
        | 'privacy'
        | 'terms'
        | 'faq'
        | 'contact';
    };

export type StockAdjustmentReason =
  | 'Physical shop sale'
  | 'New stock received'
  | 'Damaged product'
  | 'Return'
  | 'Manual correction'
  | 'Other';

export interface StockAdjustmentRecord {
  id: number;
  productId: string;
  productName: string;
  variantId: number;
  size: string;
  colorName: string;
  previousQuantity: number;
  newQuantity: number;
  quantityDelta: number;
  reason: string;
  note: string;
  adminEmail: string;
  adminUid: string;
  createdAt: string;
}

export interface InventorySummary {
  totalProducts: number;
  activeProducts: number;
  archivedProducts: number;
  totalVariants: number;
  totalStockUnits: number;
  lowStockVariants: number;
  outOfStockVariants: number;
}
