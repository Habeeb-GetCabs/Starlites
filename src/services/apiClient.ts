import { buildApiUrl, formatApiHttpError } from './apiConfig';
import { authFetch, optionalAuthFetch } from './authService';
import type {
  Banner,
  CategoryInfo,
  Coupon,
  CustomerSummary,
  Order,
  OrderPaymentMethod,
  OrderStatus,
  OrderTrackingInfo,
  PaymentStatus,
  Product,
  ProductSize,
  ProductStatus,
  StockAdjustmentRecord,
  StoreSettings,
} from '../types/store';

export interface StorefrontBundle {
  categories: CategoryInfo[];
  products: Product[];
  banners: Banner[];
  settings: StoreSettings;
}

export interface AdminBootstrapData {
  categories: CategoryInfo[];
  products: Product[];
  orders: Order[];
  customers: CustomerSummary[];
  banners: Banner[];
  coupons: Coupon[];
  settings: StoreSettings;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
  const isJson = contentType.includes('application/json');
  const data = isJson ? await res.json().catch(() => ({})) : {};
  if (!res.ok) {
    throw new Error(
      formatApiHttpError(res.status, data?.error, res.url || '/api')
    );
  }
  if (!isJson) {
    throw new Error(
      `API endpoint ${res.url || '/api'} returned ${contentType || 'non-JSON'} instead of JSON. Set VITE_API_BASE_URL to your deployed Google Cloud Run backend URL and redeploy.`
    );
  }
  return data as T;
}

export async function fetchStorefrontBundle(): Promise<StorefrontBundle> {
  const res = await fetch(buildApiUrl('/api/storefront'));
  return parseJsonOrThrow<StorefrontBundle>(res);
}

export async function validateCouponCode(
  code: string,
  subtotal: number
): Promise<{ coupon: Coupon; discountAmount: number }> {
  const res = await fetch(buildApiUrl('/api/coupons/validate'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, subtotal }),
  });
  return parseJsonOrThrow(res);
}

export async function prepareCheckout(payload: {
  customerName: string;
  phone: string;
  address: string;
  city: string;
  pincode: string;
  notes?: string;
  paymentReference?: string;
  couponCode?: string;
  paymentMethod: OrderPaymentMethod;
  items: {
    productId: string;
    size: ProductSize;
    colorName: string;
    quantity: number;
  }[];
}): Promise<{
  order: Order;
  razorpay?: {
    keyId: string;
    razorpayOrderId: string;
    amountPaise: number;
    currency: string;
  };
}> {
  const res = await optionalAuthFetch('/api/checkout/prepare', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function verifyRazorpayPayment(payload: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): Promise<{ verified: boolean; alreadyProcessed: boolean; order: Order }> {
  const res = await fetch(buildApiUrl('/api/payments/razorpay/verify'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function cancelRazorpayCheckout(orderId: string): Promise<void> {
  await fetch(buildApiUrl('/api/payments/razorpay/cancel'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId }),
  });
}

export async function trackOrderPublicApi(
  code: string,
  phone: string
): Promise<OrderTrackingInfo> {
  const qs = new URLSearchParams({
    code: code.trim().toUpperCase(),
    phone: phone.trim(),
  });
  const res = await fetch(buildApiUrl(`/api/orders/track?${qs.toString()}`));
  const data = await parseJsonOrThrow<{ tracking: OrderTrackingInfo }>(res);
  return data.tracking;
}

export async function fetchMyOrdersApi(): Promise<Order[]> {
  const res = await authFetch('/api/my/orders');
  const data = await parseJsonOrThrow<{ orders: Order[] }>(res);
  return data.orders;
}

export async function cancelMyOrderApi(orderCode: string): Promise<Order> {
  const res = await authFetch(`/api/my/orders/${encodeURIComponent(orderCode)}/cancel`, {
    method: 'POST',
  });
  const data = await parseJsonOrThrow<{ order: Order }>(res);
  return data.order;
}

// ---------- Admin APIs ----------

export async function fetchAdminBootstrap(): Promise<AdminBootstrapData> {
  const res = await authFetch('/api/admin/bootstrap');
  return parseJsonOrThrow<AdminBootstrapData>(res);
}

export async function uploadAdminMedia(file: File): Promise<{ id: string; url: string }> {
  const formData = new FormData();
  formData.append('file', file);
  const res = await authFetch('/api/admin/media', {
    method: 'POST',
    body: formData,
  });
  return parseJsonOrThrow<{ id: string; url: string }>(res);
}

export async function saveAdminProduct(payload: {
  id?: string;
  slug: string;
  name: string;
  category: string;
  description: string;
  fabricCare: string;
  sellingPrice: number;
  originalPrice: number;
  status: ProductStatus;
  isFeatured?: boolean;
  isNewArrival: boolean;
  isBestSeller: boolean;
  popularityScore: number;
  variants: {
    size: ProductSize;
    colorName: string;
    colorHex: string;
    sku?: string;
    stockQuantity: number;
    priceOverride?: number | null;
    isActive?: boolean;
  }[];
  images: {
    source: 'asset' | 'url';
    assetKey?: string;
    url?: string;
    isPrimary: boolean;
    alt?: string;
  }[];
}): Promise<Product> {
  const url = payload.id
    ? `/api/admin/products/${encodeURIComponent(payload.id)}`
    : '/api/admin/products';
  const res = await authFetch(url, {
    method: payload.id ? 'PUT' : 'POST',
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ product: Product }>(res);
  return data.product;
}

export async function deleteAdminProduct(id: string): Promise<void> {
  const res = await authFetch(`/api/admin/products/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await parseJsonOrThrow(res);
}

export async function saveAdminCategory(payload: {
  slug: string;
  name: string;
  shortName: string;
  subtitle?: string;
  description: string;
  assetKey?: string;
  imageUrl?: string;
  sortOrder?: number;
  isActive?: boolean;
}): Promise<CategoryInfo> {
  const res = await authFetch('/api/admin/categories', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ category: CategoryInfo }>(res);
  return data.category;
}

export async function deleteAdminCategory(slug: string): Promise<void> {
  const res = await authFetch(`/api/admin/categories/${encodeURIComponent(slug)}`, {
    method: 'DELETE',
  });
  await parseJsonOrThrow(res);
}

export async function updateAdminOrder(
  orderId: string,
  updates: {
    status?: OrderStatus;
    paymentStatus?: PaymentStatus;
    courierName?: string;
    trackingNumber?: string;
    trackingUrl?: string;
    adminNote?: string;
  }
): Promise<Order> {
  const res = await authFetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  const data = await parseJsonOrThrow<{ order: Order }>(res);
  return data.order;
}

export async function saveAdminBanner(
  payload: Partial<Banner> & { title: string }
): Promise<Banner> {
  const url = payload.id ? `/api/admin/banners/${payload.id}` : '/api/admin/banners';
  const res = await authFetch(url, {
    method: payload.id ? 'PUT' : 'POST',
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ banner: Banner }>(res);
  return data.banner;
}

export async function deleteAdminBanner(id: number): Promise<void> {
  const res = await authFetch(`/api/admin/banners/${id}`, { method: 'DELETE' });
  await parseJsonOrThrow(res);
}

export async function saveAdminCoupon(
  payload: Partial<Coupon> & { code: string; discountValue: number }
): Promise<Coupon> {
  const url = payload.id ? `/api/admin/coupons/${payload.id}` : '/api/admin/coupons';
  const res = await authFetch(url, {
    method: payload.id ? 'PUT' : 'POST',
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ coupon: Coupon }>(res);
  return data.coupon;
}

export async function deleteAdminCoupon(id: number): Promise<void> {
  const res = await authFetch(`/api/admin/coupons/${id}`, { method: 'DELETE' });
  await parseJsonOrThrow(res);
}

export async function updateAdminSettings(
  payload: Partial<StoreSettings>
): Promise<StoreSettings> {
  const res = await authFetch('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ settings: StoreSettings }>(res);
  return data.settings;
}

export async function updateAdminProductStatus(
  productId: string,
  status: ProductStatus
): Promise<{ id: string; status: ProductStatus }> {
  const res = await authFetch(`/api/admin/products/${encodeURIComponent(productId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  const data = await parseJsonOrThrow<{ product: { id: string; status: ProductStatus } }>(res);
  return data.product;
}

export async function adjustAdminVariantStock(
  variantId: number,
  payload: {
    stockQuantity?: number;
    delta?: number;
    expectedStock?: number;
    reason?: string;
    note?: string;
  }
): Promise<{
  variant: {
    id: number;
    productId: string;
    productName: string;
    size: string;
    colorName: string;
    previousStock: number;
    stockQuantity: number;
    delta: number;
    updatedAt: string;
  };
  auditRecorded: boolean;
}> {
  const res = await authFetch(`/api/admin/variants/${encodeURIComponent(String(variantId))}/stock`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function fetchAdminInventoryHistory(params?: {
  variantId?: number;
  productId?: string;
  limit?: number;
}): Promise<{ history: StockAdjustmentRecord[]; tableReady: boolean }> {
  const qs = new URLSearchParams();
  if (params?.variantId) qs.set('variantId', String(params.variantId));
  if (params?.productId) qs.set('productId', params.productId);
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await authFetch(`/api/admin/inventory/history${suffix}`);
  return parseJsonOrThrow(res);
}

export async function createAdminManualOrder(payload: {
  customerName: string;
  phone: string;
  address: string;
  city: string;
  pincode: string;
  notes?: string;
  paymentMethod?: OrderPaymentMethod;
  paymentStatus?: PaymentStatus;
  paymentReference?: string;
  status?: OrderStatus;
  shippingFee?: number;
  discountAmount?: number;
  adminNote?: string;
  items: { variantId: number; quantity: number }[];
}): Promise<Order> {
  const res = await authFetch('/api/admin/orders/manual', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ order: Order }>(res);
  return data.order;
}

