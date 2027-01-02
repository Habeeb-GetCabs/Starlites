import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  buildPoolConfig,
  extractSafeDbErrorInfo,
  isTransientDbError,
  resolveSqlHost,
} from '../db/dbConfig.ts';
import {
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature,
} from '../lib/razorpay.ts';
import type { Coupon, Product } from '../types/store.ts';
import {
  buildApiUrl,
  formatApiHttpError,
  normalizeApiBaseUrl,
  resolveMediaUrl,
} from './apiConfig.ts';
import { addItemToCart, removeCartItem, toggleWishlistId, updateCartItemQty } from './cartLogic.ts';
import {
  CATEGORIES,
  filterProducts,
  getAvailableStockForSelection,
  getPrimaryImage,
  getRelatedProducts,
  isProductPurchasable,
  sortProducts,
} from './catalogLogic.ts';
import {
  LOW_STOCK_THRESHOLD,
  STOCK_ADJUSTMENT_REASONS,
  classifyVariantStock,
  computeAdjustedStock,
  summarizeInventory,
} from './inventoryLogic.ts';
import {
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  buildCustomerTrackingWhatsAppUrl,
  buildOrderWhatsAppUrl,
  buildProductEnquiryWhatsAppUrl,
  buildWhatsAppBookingMessage,
  buildWhatsAppBookingUrl,
  canCustomerCancelOrder,
  generateOrderCode,
  getEnabledPaymentMethods,
  getInitialPaymentStatusForMethod,
  isManualVerificationPaymentMethod,
  normalizeIndianPhone,
  validateCheckoutInput,
} from './orderLogic.ts';
import {
  FREE_SHIPPING_THRESHOLD_INR,
  STANDARD_SHIPPING_FEE_INR,
  calculateCartTotals,
  calculateDiscountPercent,
  evaluateCouponDiscount,
  formatINR,
} from './pricingLogic.ts';

function makeProduct(overrides: Partial<Product>): Product {
  return {
    id: 'p1',
    slug: 'p1',
    name: 'Sample Top',
    category: 'tops-14-plus',
    description: 'Comfortable cotton everyday wear',
    fabricCare: '100% Cotton',
    sellingPrice: 599,
    originalPrice: 799,
    sizes: ['S', 'M', 'L'],
    colors: [{ name: 'Rose Pink', hex: '#C66B8E' }],
    status: 'active',
    isNewArrival: true,
    isBestSeller: false,
    popularityScore: 80,
    createdAt: '2026-01-10T10:00:00.000Z',
    images: [{ id: 'img1', source: 'asset', assetKey: 'cat_tops_14plus', isPrimary: true }],
    ...overrides,
  };
}

test('pricingLogic computes discount percentage, INR formatting, and free shipping threshold', () => {
  assert.equal(calculateDiscountPercent(599, 799), 25);
  assert.equal(calculateDiscountPercent(1000, 1000), 0);
  assert.equal(calculateDiscountPercent(500, 0), 0);
  assert.equal(formatINR(1599), '₹1,599');

  const p1 = makeProduct({ id: 'p1', sellingPrice: 599 });
  const p2 = makeProduct({ id: 'p2', sellingPrice: 499 });
  const byId = { p1, p2 };

  const belowFree = calculateCartTotals(
    [
      {
        key: 'p1__M__Rose',
        productId: 'p1',
        size: 'M',
        colorName: 'Rose',
        colorHex: '#C66B8E',
        quantity: 1,
        addedAt: '2026-01-01',
      },
    ],
    byId
  );
  assert.equal(belowFree.subtotal, 599);
  assert.equal(belowFree.shippingFee, STANDARD_SHIPPING_FEE_INR);
  assert.equal(belowFree.taxAmount, 0);
  assert.equal(belowFree.grandTotal, 599 + STANDARD_SHIPPING_FEE_INR);
  assert.equal(belowFree.amountToFreeShipping, FREE_SHIPPING_THRESHOLD_INR - 599);

  const aboveFree = calculateCartTotals(
    [
      {
        key: 'p1__M__Rose',
        productId: 'p1',
        size: 'M',
        colorName: 'Rose',
        colorHex: '#C66B8E',
        quantity: 1,
        addedAt: '2026-01-01',
      },
      {
        key: 'p2__L__Plum',
        productId: 'p2',
        size: 'L',
        colorName: 'Plum',
        colorHex: '#5A0D3F',
        quantity: 1,
        addedAt: '2026-01-01',
      },
    ],
    byId
  );
  assert.equal(aboveFree.subtotal, 1098);
  assert.equal(aboveFree.shippingFee, 0);
  assert.equal(aboveFree.grandTotal, 1098);
  assert.equal(aboveFree.totalItems, 2);
});

test('pricingLogic handles coupons, variant price overrides, 0% GST default, and optional GST', () => {
  const couponPercent: Coupon = {
    id: 1,
    code: 'SHINE10',
    description: '10% off up to ₹300',
    discountType: 'percent',
    discountValue: 10,
    minOrderAmount: 500,
    maxDiscountAmount: 300,
    usageLimit: null,
    usedCount: 0,
    startsAt: null,
    expiresAt: null,
    isActive: true,
  };

  const valid = evaluateCouponDiscount(couponPercent, 1200);
  assert.equal(valid.valid, true);
  assert.equal(valid.discountAmount, 120);

  const capped = evaluateCouponDiscount(couponPercent, 5000);
  assert.equal(capped.discountAmount, 300);

  const tooLow = evaluateCouponDiscount(couponPercent, 399);
  assert.equal(tooLow.valid, false);

  const expired = evaluateCouponDiscount(
    { ...couponPercent, expiresAt: '2020-01-01T00:00:00.000Z' },
    1000,
    new Date('2026-01-01T00:00:00.000Z')
  );
  assert.equal(expired.valid, false);

  const variantProduct = makeProduct({
    id: 'vp1',
    sellingPrice: 999,
    variants: [
      {
        id: 11,
        productId: 'vp1',
        size: 'XXL',
        colorName: 'Rose Pink',
        colorHex: '#C66B8E',
        sku: 'VP1-XXL',
        stockQuantity: 5,
        availableStock: 5,
        priceOverride: 1099,
        isActive: true,
      },
    ],
  });

  const noGst = calculateCartTotals(
    [
      {
        key: 'vp1__XXL__rose pink',
        productId: 'vp1',
        size: 'XXL',
        colorName: 'Rose Pink',
        colorHex: '#C66B8E',
        quantity: 1,
        addedAt: '2026-01-01',
      },
    ],
    { vp1: variantProduct },
    {
      freeShippingThreshold: 999,
      flatShippingFee: 79,
      taxEnabled: false,
      taxRatePercent: 0,
      coupon: couponPercent,
    }
  );
  assert.equal(noGst.subtotal, 1099);
  assert.equal(noGst.discountAmount, 110);
  assert.equal(noGst.discountedSubtotal, 989);
  // Since discountedSubtotal 989 < 999, shipping fee applies
  assert.equal(noGst.shippingFee, 79);
  assert.equal(noGst.taxAmount, 0);
  assert.equal(noGst.grandTotal, 989 + 79);

  const withGst = calculateCartTotals(
    [
      {
        key: 'vp1__XXL__rose pink',
        productId: 'vp1',
        size: 'XXL',
        colorName: 'Rose Pink',
        colorHex: '#C66B8E',
        quantity: 2,
        addedAt: '2026-01-01',
      },
    ],
    { vp1: variantProduct },
    {
      freeShippingThreshold: 999,
      flatShippingFee: 79,
      taxEnabled: true,
      taxRatePercent: 5,
    }
  );
  assert.equal(withGst.subtotal, 2198);
  assert.equal(withGst.shippingFee, 0);
  assert.equal(withGst.taxAmount, 110);
  assert.equal(withGst.grandTotal, 2308);
});

test('catalogLogic defines all 9 required categories, variant stock checks, and filtering', () => {
  assert.equal(CATEGORIES.length, 9);
  const slugs = CATEGORIES.map((c) => c.slug);
  for (const expected of [
    'innerwear',
    'tops-14-plus',
    'two-piece-sets',
    'three-piece-sets',
    'nightwear-nighties',
    'pajamas',
    'maternity-wear',
    'umbrella-long-tops',
    'maxi-dresses',
  ]) {
    assert.ok(slugs.includes(expected as Product['category']), `Missing category ${expected}`);
  }

  const catalog: Product[] = [
    makeProduct({ id: 'a', name: 'Floral Top', category: 'tops-14-plus', sellingPrice: 599, sizes: ['S', 'M'] }),
    makeProduct({
      id: 'b',
      name: 'Comfort Nightie',
      category: 'nightwear-nighties',
      sellingPrice: 899,
      sizes: ['L', 'XL'],
      colors: [{ name: 'Deep Plum', hex: '#5A0D3F' }],
      variants: [
        {
          id: 1,
          productId: 'b',
          size: 'L',
          colorName: 'Deep Plum',
          colorHex: '#5A0D3F',
          sku: 'B-L',
          stockQuantity: 4,
          availableStock: 3,
          priceOverride: null,
          isActive: true,
        },
        {
          id: 2,
          productId: 'b',
          size: 'XL',
          colorName: 'Deep Plum',
          colorHex: '#5A0D3F',
          sku: 'B-XL',
          stockQuantity: 0,
          availableStock: 0,
          priceOverride: null,
          isActive: true,
        },
      ],
    }),
    makeProduct({ id: 'c', name: 'Draft Item', category: 'maxi-dresses', status: 'draft', sellingPrice: 1299 }),
  ];

  assert.equal(getAvailableStockForSelection(catalog[1], 'L', 'Deep Plum'), 3);
  assert.equal(getAvailableStockForSelection(catalog[1], 'XL', 'Deep Plum'), 0);
  assert.equal(isProductPurchasable(catalog[1]), true);
  assert.equal(isProductPurchasable(catalog[2]), false);

  const publicOnly = filterProducts(catalog, {
    category: 'all',
    query: '',
    sizes: [],
    colors: [],
    minPrice: null,
    maxPrice: null,
  });
  assert.equal(publicOnly.length, 2);

  const byQuery = filterProducts(catalog, {
    category: 'all',
    query: 'nightie',
    sizes: [],
    colors: [],
    minPrice: null,
    maxPrice: null,
  });
  assert.deepEqual(byQuery.map((p) => p.id), ['b']);

  const bySizeAndPrice = filterProducts(catalog, {
    category: 'all',
    query: '',
    sizes: ['L'],
    colors: ['Deep Plum'],
    minPrice: 800,
    maxPrice: 1000,
  });
  assert.deepEqual(bySizeAndPrice.map((p) => p.id), ['b']);
});

test('catalogLogic sorting, primary image selection, and related products work consistently', () => {
  const p1 = makeProduct({
    id: 'p1',
    sellingPrice: 999,
    popularityScore: 70,
    createdAt: '2026-01-01T00:00:00.000Z',
    images: [
      { id: 'i1', source: 'asset', assetKey: 'k1', isPrimary: false },
      { id: 'i2', source: 'asset', assetKey: 'k2', isPrimary: true },
    ],
  });
  const p2 = makeProduct({
    id: 'p2',
    sellingPrice: 499,
    popularityScore: 98,
    createdAt: '2026-02-01T00:00:00.000Z',
  });

  assert.equal(getPrimaryImage(p1)?.id, 'i2');
  assert.deepEqual(sortProducts([p1, p2], 'price-asc').map((p) => p.id), ['p2', 'p1']);
  assert.deepEqual(sortProducts([p1, p2], 'price-desc').map((p) => p.id), ['p1', 'p2']);
  assert.deepEqual(sortProducts([p1, p2], 'popularity').map((p) => p.id), ['p2', 'p1']);
  assert.deepEqual(sortProducts([p1, p2], 'newest').map((p) => p.id), ['p2', 'p1']);
  assert.deepEqual(getRelatedProducts([p1, p2], p1, 4).map((p) => p.id), ['p2']);
});

test('cartLogic merges identical variant lines, increments/decrements, and toggles wishlist', () => {
  let cart = addItemToCart([], {
    productId: 'p1',
    size: 'M',
    colorName: 'Rose Pink',
    colorHex: '#C66B8E',
    quantity: 1,
  });
  assert.equal(cart.length, 1);
  assert.equal(cart[0].quantity, 1);

  cart = addItemToCart(cart, {
    productId: 'p1',
    size: 'M',
    colorName: 'Rose Pink',
    colorHex: '#C66B8E',
    quantity: 2,
  });
  assert.equal(cart.length, 1);
  assert.equal(cart[0].quantity, 3);

  cart = addItemToCart(cart, {
    productId: 'p1',
    size: 'L',
    colorName: 'Rose Pink',
    colorHex: '#C66B8E',
    quantity: 1,
  });
  assert.equal(cart.length, 2);

  cart = updateCartItemQty(cart, cart[0].key, -3);
  assert.equal(cart.length, 1);

  cart = removeCartItem(cart, cart[0].key);
  assert.equal(cart.length, 0);

  const w1 = toggleWishlistId([], 'p1');
  assert.deepEqual(w1, ['p1']);
  const w2 = toggleWishlistId(w1, 'p1');
  assert.deepEqual(w2, []);
});

test('orderLogic validates checkout input, normalizes phone, generates order codes, and builds WhatsApp links', () => {
  const code = generateOrderCode(new Date('2026-11-12T12:00:00.000Z'));
  assert.match(code, /^SL-\d{6}-[A-Z0-9]{4}$/);

  assert.equal(normalizeIndianPhone('+91 88077-32182'), '8807732182');

  const invalidPhone = validateCheckoutInput({
    customerName: 'Ananya',
    phone: '12345',
    address: '12 Main Street',
    city: 'Tiruchirappalli',
    pincode: '620017',
    notes: '',
    paymentMethod: 'cod',
    itemCount: 1,
  });
  assert.equal(invalidPhone.valid, false);

  const valid = validateCheckoutInput({
    customerName: 'Ananya Krishnan',
    phone: '9876543210',
    address: '12 Anna Nagar Main Road',
    city: 'Tiruchirappalli, Tamil Nadu',
    pincode: '620017',
    notes: 'Call before delivery',
    paymentMethod: 'razorpay',
    itemCount: 2,
  });
  assert.equal(valid.valid, true);

  assert.equal(canCustomerCancelOrder('pending'), true);
  assert.equal(canCustomerCancelOrder('confirmed'), false);
  assert.equal(canCustomerCancelOrder('delivered'), false);

  const waUrl = buildOrderWhatsAppUrl({
    orderCode: 'SL-261112-AB12',
    customerName: 'Ananya',
    phone: '9876543210',
    address: '12 Anna Nagar',
    city: 'Trichy',
    pincode: '620017',
    paymentMethod: 'cod',
    grandTotal: 1099,
    items: [
      {
        productName: 'Botanical Cotton 2-Piece Set',
        size: 'M',
        colorName: 'Blush Rose',
        quantity: 1,
        lineTotal: 1099,
      },
    ],
  });
  assert.ok(waUrl.startsWith('https://wa.me/918807732182?text='));
  assert.ok(decodeURIComponent(waUrl).includes('SL-261112-AB12'));

  const custWa = buildCustomerTrackingWhatsAppUrl({
    customerPhone: '9876543210',
    orderCode: 'SL-261112-AB12',
    customerName: 'Ananya',
    status: 'shipped',
    courierName: 'ST Courier',
    trackingNumber: 'ST123456',
  });
  assert.ok(custWa.startsWith('https://wa.me/919876543210?text='));
  assert.ok(decodeURIComponent(custWa).includes('ST123456'));
});

test('razorpay crypto verifies checkout HMAC and webhook HMAC signatures strictly', () => {
  const keySecret = 'test_rzp_secret_123456';
  const orderId = 'order_Test123456';
  const paymentId = 'pay_Test987654';
  const validSig = crypto
    .createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  assert.equal(
    verifyRazorpayCheckoutSignature({
      razorpayOrderId: orderId,
      razorpayPaymentId: paymentId,
      razorpaySignature: validSig,
      keySecret,
    }),
    true
  );

  assert.equal(
    verifyRazorpayCheckoutSignature({
      razorpayOrderId: orderId,
      razorpayPaymentId: paymentId,
      razorpaySignature: '0'.repeat(validSig.length),
      keySecret,
    }),
    false
  );

  const webhookSecret = 'whsec_test_999';
  const rawBody = Buffer.from(
    JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: paymentId, order_id: orderId } } } })
  );
  const validWebhookSig = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');

  assert.equal(
    verifyRazorpayWebhookSignature({
      rawBody,
      signatureHeader: validWebhookSig,
      webhookSecret,
    }),
    true
  );

  assert.equal(
    verifyRazorpayWebhookSignature({
      rawBody,
      signatureHeader: 'tampered',
      webhookSecret,
    }),
    false
  );
});

test('configurable payment methods expose all 5 enabled methods including Razorpay and hide disabled ones cleanly', () => {
  const defaultWithKeysPending = getEnabledPaymentMethods({
    upiQrEnabled: true,
    upiIdEnabled: true,
    bankTransferEnabled: true,
    codEnabled: true,
    razorpayEnabled: true,
    razorpayConfigured: false,
  });
  assert.deepEqual(
    defaultWithKeysPending.map((m) => m.id),
    ['upi_qr', 'upi_id', 'bank_transfer', 'cod', 'razorpay']
  );
  assert.match(defaultWithKeysPending[4].shortDescription, /awaiting merchant keys/i);

  // Toggling Razorpay off removes it cleanly from checkout options
  const razorpayDisabled = getEnabledPaymentMethods({
    upiQrEnabled: true,
    upiIdEnabled: true,
    bankTransferEnabled: true,
    codEnabled: true,
    razorpayEnabled: false,
    razorpayConfigured: true,
  });
  assert.deepEqual(
    razorpayDisabled.map((m) => m.id),
    ['upi_qr', 'upi_id', 'bank_transfer', 'cod']
  );

  // Fully configured Razorpay switches description automatically with zero checkout rebuild
  const enabledWithKeys = getEnabledPaymentMethods({
    upiQrEnabled: true,
    upiIdEnabled: true,
    bankTransferEnabled: true,
    codEnabled: true,
    razorpayEnabled: true,
    razorpayConfigured: true,
  });
  assert.deepEqual(
    enabledWithKeys.map((m) => m.id),
    ['upi_qr', 'upi_id', 'bank_transfer', 'cod', 'razorpay']
  );
  assert.match(enabledWithKeys[4].shortDescription, /Instant UPI/i);

  // Manual transfer verification status rules
  assert.equal(isManualVerificationPaymentMethod('upi_qr'), true);
  assert.equal(isManualVerificationPaymentMethod('upi_id'), true);
  assert.equal(isManualVerificationPaymentMethod('bank_transfer'), true);
  assert.equal(isManualVerificationPaymentMethod('cod'), false);
  assert.equal(isManualVerificationPaymentMethod('razorpay'), false);

  assert.equal(getInitialPaymentStatusForMethod('upi_qr'), 'pending_verification');
  assert.equal(getInitialPaymentStatusForMethod('upi_id'), 'pending_verification');
  assert.equal(getInitialPaymentStatusForMethod('bank_transfer'), 'pending_verification');
  assert.equal(getInitialPaymentStatusForMethod('cod'), 'pending');
  assert.equal(getInitialPaymentStatusForMethod('razorpay'), 'pending');

  // All 6 required payment states present with labels
  assert.deepEqual(Object.keys(PAYMENT_STATUS_LABELS).sort(), [
    'cancelled',
    'failed',
    'paid',
    'pending',
    'pending_verification',
    'refunded',
  ]);
  assert.equal(PAYMENT_METHOD_LABELS.bank_transfer, 'Manual Bank Transfer');
});

test('apiConfig normalizes backend URLs, resolves /api/media paths, rejects unsafe schemes, and formats errors clearly', () => {
  assert.equal(normalizeApiBaseUrl(''), '');
  assert.equal(normalizeApiBaseUrl('https://api.starlites.in/'), 'https://api.starlites.in');
  assert.equal(
    normalizeApiBaseUrl('https://api.starlites.in/v1///'),
    'https://api.starlites.in/v1'
  );
  assert.equal(normalizeApiBaseUrl('javascript:alert(1)'), '');
  assert.equal(normalizeApiBaseUrl('not-a-url'), '');

  assert.equal(buildApiUrl('/api/admin/bootstrap', ''), '/api/admin/bootstrap');
  assert.equal(
    buildApiUrl('/api/admin/bootstrap', 'https://api.starlites.in/'),
    'https://api.starlites.in/api/admin/bootstrap'
  );
  assert.equal(
    buildApiUrl('api/storefront', 'https://api.starlites.in'),
    'https://api.starlites.in/api/storefront'
  );
  assert.equal(
    buildApiUrl('https://other.example/custom', 'https://api.starlites.in'),
    'https://other.example/custom'
  );

  assert.equal(
    resolveMediaUrl('/api/media/med-123', 'https://api.starlites.in'),
    'https://api.starlites.in/api/media/med-123'
  );
  assert.equal(
    resolveMediaUrl('https://cdn.example.com/photo.jpg', 'https://api.starlites.in'),
    'https://cdn.example.com/photo.jpg'
  );
  assert.equal(resolveMediaUrl('javascript:alert(1)', 'https://api.starlites.in'), '');

  assert.equal(
    formatApiHttpError(404, 'Order not found.', 'https://api.starlites.in/api/orders/1'),
    'Order not found.'
  );
  assert.equal(
    formatApiHttpError(404, undefined, 'https://api.starlites.in/api/admin/bootstrap', ''),
    'Request failed (404) at https://api.starlites.in/api/admin/bootstrap.'
  );
  assert.match(
    formatApiHttpError(502, undefined, 'https://api.starlites.in/api/admin/bootstrap', ''),
    /502.*starting up/i
  );
  assert.equal(
    formatApiHttpError(500, undefined, 'https://api.starlites.in/api/admin/products', ''),
    'Request failed (500) at https://api.starlites.in/api/admin/products.'
  );
});

test('dbConfig resolves Cloud Run and local Cloud SQL sockets, preserves passwords, and unwraps Drizzle errors safely', () => {
  const instance = 'project-ea0992c2-694d-4ef6-826:us-west1:ai-studio-870b427c';
  const localPath = `/app/cloudsql/${instance}`;
  const cloudRunPath = `/cloudsql/${instance}`;

  const onlyLocalExists = (p: string) =>
    p === localPath || p === `${localPath}/.s.PGSQL.5432`;
  const onlyCloudRunExists = (p: string) =>
    p === cloudRunPath || p === `${cloudRunPath}/.s.PGSQL.5432`;
  const noneExist = () => false;

  // Switches transparently between /app/cloudsql and /cloudsql based on what exists
  assert.equal(resolveSqlHost(cloudRunPath, onlyLocalExists), localPath);
  assert.equal(resolveSqlHost(localPath, onlyCloudRunExists), cloudRunPath);
  assert.equal(resolveSqlHost(cloudRunPath, noneExist), cloudRunPath);

  // Strips trailing slash and accidental /.s.PGSQL.5432 socket filename
  assert.equal(resolveSqlHost(`${cloudRunPath}/.s.PGSQL.5432`, onlyCloudRunExists), cloudRunPath);
  assert.equal(resolveSqlHost(`  ${localPath}///  `, onlyLocalExists), localPath);

  // Converts bare instance connection name
  assert.equal(resolveSqlHost(instance, onlyCloudRunExists), cloudRunPath);
  assert.equal(resolveSqlHost(instance, onlyLocalExists), localPath);
  assert.equal(resolveSqlHost(instance, noneExist), cloudRunPath);

  // Unix socket disables pg-level TLS, preserves intentional password whitespace, tunes pool & keepAlive
  const unixPool = buildPoolConfig(
    {
      SQL_HOST: localPath,
      SQL_USER: 'ai_studio_app_user',
      SQL_PASSWORD: '  secret with spaces  ',
      SQL_DB_NAME: 'cloud_sql_development_database',
    },
    onlyCloudRunExists
  );
  assert.equal(unixPool.mode, 'unix_socket');
  assert.equal(unixPool.config.host, cloudRunPath);
  assert.equal(unixPool.config.password, '  secret with spaces  ');
  assert.equal(unixPool.config.ssl, false);
  assert.equal(unixPool.config.max, 5);
  assert.equal(unixPool.config.idleTimeoutMillis, 15000);
  assert.equal(unixPool.config.connectionTimeoutMillis, 20000);
  assert.equal(unixPool.config.keepAlive, true);
  assert.equal(unixPool.socketDirExists, true);
  assert.equal(unixPool.socketFileExists, true);
  assert.equal(unixPool.socketPathPrefix, '/cloudsql/');
  assert.equal(unixPool.hasPgSslMode, false);
  assert.deepEqual(unixPool.missingKeys, []);

  // Missing env keys report names only, never values, and respect PG_POOL_MAX & PGSSLMODE flag
  const missingPool = buildPoolConfig(
    { SQL_HOST: cloudRunPath, PG_POOL_MAX: '8', PGSSLMODE: 'require' },
    noneExist
  );
  assert.equal(missingPool.mode, 'unix_socket');
  assert.equal(missingPool.config.max, 8);
  assert.equal(missingPool.socketDirExists, false);
  assert.equal(missingPool.socketFileExists, false);
  assert.equal(missingPool.hasPgSslMode, true);
  assert.deepEqual(missingPool.missingKeys, ['SQL_USER', 'SQL_PASSWORD', 'SQL_DB_NAME']);

  // DATABASE_URL fallback activates only when SQL_HOST is unset
  const urlPool = buildPoolConfig(
    { DATABASE_URL: 'postgresql://user:pass@db.example:5432/app' },
    noneExist
  );
  assert.equal(urlPool.mode, 'database_url');
  assert.equal(urlPool.config.connectionString, 'postgresql://user:pass@db.example:5432/app');
  assert.deepEqual(urlPool.missingKeys, []);

  // Unwraps DrizzleQueryError.cause with pg error code (non-transient auth error)
  const pgAuthErr = Object.assign(
    new Error('password authentication failed for user "ai_studio_app_user"'),
    { code: '28P01' }
  );
  const drizzleErr = Object.assign(new Error('Failed query: SELECT 1'), { cause: pgAuthErr });
  assert.deepEqual(extractSafeDbErrorInfo(drizzleErr), {
    code: '28P01',
    message: 'password authentication failed for user "ai_studio_app_user"',
    transient: false,
  });

  // Preserves codeless Drizzle cause message ("Connection terminated unexpectedly") and flags transient
  const terminatedCause = new Error('Connection terminated unexpectedly');
  const drizzleTerminated = Object.assign(
    new Error('Failed query: select count(*) from "store_settings"'),
    { cause: terminatedCause }
  );
  assert.equal(isTransientDbError(drizzleTerminated), true);
  assert.deepEqual(extractSafeDbErrorInfo(drizzleTerminated), {
    code: 'UNKNOWN',
    message: 'Failed query: select count(*) from "store_settings"',
    causeName: 'Error',
    causeMessage: 'Connection terminated unexpectedly',
    transient: true,
  });

  // Unwraps AggregateError.errors[0] and preserves syscall
  const enoentErr = Object.assign(
    new Error('connect ENOENT /cloudsql/example/.s.PGSQL.5432'),
    { code: 'ENOENT', syscall: 'connect' }
  );
  const aggErr = { message: 'All attempts failed', errors: [enoentErr] };
  assert.deepEqual(extractSafeDbErrorInfo(aggErr), {
    code: 'ENOENT',
    message: 'connect ENOENT /cloudsql/example/.s.PGSQL.5432',
    syscall: 'connect',
    transient: false,
  });

  // Redacts credentials inside PostgreSQL URLs and flags ETIMEDOUT as transient
  const urlErr = Object.assign(
    new Error('failed connecting to postgresql://admin:supersecret@10.0.0.1:5432/prod'),
    { code: 'ETIMEDOUT' }
  );
  assert.deepEqual(extractSafeDbErrorInfo(urlErr), {
    code: 'ETIMEDOUT',
    message: 'failed connecting to postgresql://[redacted]',
    transient: true,
  });
});

test('inventoryLogic validates exact/delta adjustments, prevents negatives, flags large reductions, and summarizes stock', () => {
  assert.ok(STOCK_ADJUSTMENT_REASONS.includes('Physical shop sale'));
  assert.equal(classifyVariantStock(0), 'out');
  assert.equal(classifyVariantStock(LOW_STOCK_THRESHOLD), 'low');
  assert.equal(classifyVariantStock(LOW_STOCK_THRESHOLD + 1), 'in');

  // Delta decrease (small, no confirmation needed)
  const smallDec = computeAdjustedStock({ currentStock: 12, mode: 'delta', value: -2 });
  assert.equal(smallDec.valid, true);
  assert.equal(smallDec.nextStock, 10);
  assert.equal(smallDec.delta, -2);
  assert.equal(smallDec.requiresConfirmation, false);

  // Delta decrease >= 5 requires confirmation
  const largeDec = computeAdjustedStock({ currentStock: 12, mode: 'delta', value: -5 });
  assert.equal(largeDec.valid, true);
  assert.equal(largeDec.nextStock, 7);
  assert.equal(largeDec.delta, -5);
  assert.equal(largeDec.requiresConfirmation, true);

  // Dropping to zero requires confirmation
  const toZero = computeAdjustedStock({ currentStock: 2, mode: 'set', value: 0 });
  assert.equal(toZero.valid, true);
  assert.equal(toZero.nextStock, 0);
  assert.equal(toZero.requiresConfirmation, true);
  assert.match(toZero.confirmationReason ?? '', /OUT OF STOCK/i);

  // Negative & decimal rejected
  assert.equal(computeAdjustedStock({ currentStock: 3, mode: 'delta', value: -4 }).valid, false);
  assert.equal(computeAdjustedStock({ currentStock: 3, mode: 'set', value: -1 }).valid, false);
  assert.equal(computeAdjustedStock({ currentStock: 3, mode: 'delta', value: 1.5 }).valid, false);
  assert.equal(computeAdjustedStock({ currentStock: 3, mode: 'set', value: 200000 }).valid, false);

  // Exact increase works without confirmation
  const exactInc = computeAdjustedStock({ currentStock: 4, mode: 'set', value: 15 });
  assert.equal(exactInc.valid, true);
  assert.equal(exactInc.delta, 11);
  assert.equal(exactInc.requiresConfirmation, false);

  // Summary across active & archived products
  const products: Product[] = [
    makeProduct({
      id: 'inv-1',
      status: 'active',
      variants: [
        {
          id: 1,
          productId: 'inv-1',
          size: 'S',
          colorName: 'Plum',
          colorHex: '#5A0D3F',
          sku: 'INV1-S',
          stockQuantity: 0,
          availableStock: 0,
          priceOverride: null,
          isActive: true,
        },
        {
          id: 2,
          productId: 'inv-1',
          size: 'M',
          colorName: 'Plum',
          colorHex: '#5A0D3F',
          sku: 'INV1-M',
          stockQuantity: 3,
          availableStock: 3,
          priceOverride: null,
          isActive: true,
        },
        {
          id: 3,
          productId: 'inv-1',
          size: 'L',
          colorName: 'Plum',
          colorHex: '#5A0D3F',
          sku: 'INV1-L',
          stockQuantity: 10,
          availableStock: 10,
          priceOverride: null,
          isActive: true,
        },
      ],
    }),
    makeProduct({
      id: 'inv-2',
      status: 'draft',
      variants: [
        {
          id: 4,
          productId: 'inv-2',
          size: 'M',
          colorName: 'Ivory',
          colorHex: '#FDFBF9',
          sku: 'INV2-M',
          stockQuantity: 7,
          availableStock: 7,
          priceOverride: null,
          isActive: true,
        },
      ],
    }),
  ];

  assert.deepEqual(summarizeInventory(products), {
    totalProducts: 2,
    activeProducts: 1,
    archivedProducts: 1,
    totalVariants: 4,
    totalStockUnits: 20,
    lowStockVariants: 1,
    outOfStockVariants: 1,
  });
});

test('orderLogic builds dynamic WhatsApp-first booking & product enquiry messages safely', () => {
  assert.equal(ORDER_STATUS_LABELS.enquiry, 'Enquiry');
  assert.equal(ORDER_STATUS_LABELS.processing, 'Processing');
  assert.equal(ORDER_STATUS_LABELS.shipped, 'Dispatched');
  assert.equal(canCustomerCancelOrder('enquiry'), true);
  assert.equal(canCustomerCancelOrder('pending'), true);
  assert.equal(canCustomerCancelOrder('processing'), false);

  const msg = buildWhatsAppBookingMessage({
    storeName: 'STARLITES CLOTHING',
    customerName: 'Meera Sundar',
    phone: '9876543210',
    address: '24 Bharathidasan Salai',
    city: 'Tiruchirappalli',
    pincode: '620001',
    notes: 'Deliver after 5 PM',
    preferredPayment: 'cod',
    couponCode: 'SHINE10',
    discountAmount: 100,
    subtotal: 1200,
    estimatedShipping: 0,
    estimatedTax: 0,
    estimatedTotal: 1100,
    items: [
      {
        productName: 'Rose Cotton Maxi Dress',
        variantId: 42,
        size: 'L',
        colorName: 'Rose',
        quantity: 2,
        unitPrice: 600,
        lineTotal: 1200,
      },
    ],
  });

  assert.ok(msg.includes('[Variant #42]'));
  assert.ok(msg.includes('Unit Price: ₹600 | Line Total: ₹1,200'));
  assert.ok(msg.includes('Coupon (SHINE10): -₹100'));
  assert.ok(msg.includes('Estimated Shipping: FREE'));
  assert.ok(msg.includes('*Estimated Total: ₹1,100*'));
  assert.ok(msg.includes('Deliver after 5 PM'));
  assert.ok(
    msg.includes(
      'Please confirm product availability, final delivery charges and order acceptance before payment.'
    )
  );

  const bookingUrl = buildWhatsAppBookingUrl({
    whatsappNumber: '9840012345',
    customerName: 'Meera',
    phone: '9876543210',
    address: '24 Main St',
    city: 'Trichy',
    pincode: '620001',
    subtotal: 600,
    estimatedShipping: 79,
    estimatedTotal: 679,
    items: [
      {
        productName: 'Rose Cotton Maxi Dress',
        variantId: 42,
        size: 'L',
        colorName: 'Rose',
        quantity: 1,
        unitPrice: 600,
        lineTotal: 600,
      },
    ],
  });
  assert.ok(bookingUrl.startsWith('https://wa.me/919840012345?text='));

  const enquiryUrl = buildProductEnquiryWhatsAppUrl({
    whatsappNumber: '+91 90000 11111',
    productName: 'Ivory Kurti Set',
    variantId: 19,
    size: 'XL',
    colorName: 'Ivory',
    unitPrice: 899,
  });
  assert.ok(enquiryUrl.startsWith('https://wa.me/919000011111?text='));
  assert.ok(decodeURIComponent(enquiryUrl).includes('[Variant #19]'));
});

