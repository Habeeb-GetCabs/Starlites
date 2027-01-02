import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { extractSafeDbErrorInfo } from './dbConfig.ts';
import { db, getPoolStats } from './index.ts';
import {
  banners,
  categories,
  coupons,
  mediaAssets,
  orderItems,
  orders,
  paymentWebhookEvents,
  productImages,
  productVariants,
  products,
  stockAdjustments,
  stockReservations,
  storeSettings,
  users,
} from './schema.ts';
import { ensureStoreSeeded } from './seed.ts';
import {
  computeAdjustedStock,
  STOCK_ADJUSTMENT_REASONS,
} from '../services/inventoryLogic.ts';
import {
  evaluateCouponDiscount,
} from '../services/pricingLogic.ts';
import {
  generateOrderCode,
  getInitialPaymentStatusForMethod,
  normalizeIndianPhone,
  validateCheckoutInput,
} from '../services/orderLogic.ts';
import {
  createRazorpayOrderOnServer,
  getRazorpayConfigStatus,
} from '../lib/razorpay.ts';
import type {
  Banner,
  CategoryInfo,
  Coupon,
  CustomerSummary,
  Order,
  OrderItem,
  OrderPaymentMethod,
  OrderStatus,
  OrderTrackingInfo,
  PaymentStatus,
  Product,
  ProductColor,
  ProductImageRef,
  ProductSize,
  ProductStatus,
  ProductVariant,
  StockAdjustmentRecord,
  StoreSettings,
} from '../types/store.ts';
import type { AuthUserRecord } from '../middleware/auth.ts';

export class HttpError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

type DbExecutor = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>;

async function releaseExpiredReservationsTx(tx: DbExecutor): Promise<void> {
  const now = new Date();
  const expired = await tx
    .update(stockReservations)
    .set({ status: 'expired' })
    .where(and(eq(stockReservations.status, 'active'), lt(stockReservations.expiresAt, now)))
    .returning({ orderId: stockReservations.orderId });

  if (expired.length > 0) {
    const expiredOrderIds = Array.from(new Set(expired.map((r) => r.orderId)));
    await tx
      .update(orders)
      .set({
        status: 'cancelled',
        paymentStatus: 'failed',
        adminNote: 'Razorpay checkout session expired before payment completion.',
        updatedAt: now,
      })
      .where(
        and(
          inArray(orders.id, expiredOrderIds),
          eq(orders.paymentMethod, 'razorpay'),
          eq(orders.paymentStatus, 'pending'),
          eq(orders.stockDeducted, false)
        )
      );
  }
}

async function getActiveReservedByVariant(tx: DbExecutor): Promise<Record<number, number>> {
  const now = new Date();
  const rows = await tx
    .select({
      variantId: stockReservations.variantId,
      qty: stockReservations.quantity,
      expiresAt: stockReservations.expiresAt,
    })
    .from(stockReservations)
    .where(eq(stockReservations.status, 'active'));

  const reservedMap: Record<number, number> = {};
  for (const r of rows) {
    if (r.expiresAt >= now) {
      reservedMap[r.variantId] = (reservedMap[r.variantId] ?? 0) + r.qty;
    }
  }
  return reservedMap;
}

function hydrateProduct(
  row: typeof products.$inferSelect,
  variantRows: (typeof productVariants.$inferSelect)[],
  imageRows: (typeof productImages.$inferSelect)[],
  reservedMap: Record<number, number>
): Product {
  const activeVariants = variantRows.filter((v) => v.isActive);
  const variantsForDisplay = variantRows;

  const variants: ProductVariant[] = variantsForDisplay.map((v) => {
    const reserved = reservedMap[v.id] ?? 0;
    return {
      id: v.id,
      productId: v.productId,
      size: v.size as ProductSize,
      colorName: v.colorName,
      colorHex: v.colorHex,
      sku: v.sku,
      stockQuantity: v.stockQuantity,
      availableStock: Math.max(0, v.stockQuantity - reserved),
      priceOverride: v.priceOverride,
      isActive: v.isActive,
    };
  });

  const sizeSet = new Set<ProductSize>();
  const colorMap = new Map<string, ProductColor>();
  for (const v of activeVariants.length > 0 ? activeVariants : variantRows) {
    sizeSet.add(v.size as ProductSize);
    if (!colorMap.has(v.colorName)) {
      colorMap.set(v.colorName, { name: v.colorName, hex: v.colorHex });
    }
  }

  const totalStock = variants
    .filter((v) => v.isActive)
    .reduce((sum, v) => sum + v.availableStock, 0);

  const images: ProductImageRef[] = imageRows
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((img) => ({
      id: String(img.id),
      source: img.source === 'asset' ? 'asset' : 'url',
      assetKey: img.assetKey || undefined,
      url: img.url || undefined,
      isPrimary: img.isPrimary,
      sortOrder: img.sortOrder,
      alt: img.alt || row.name,
    }));

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.categorySlug,
    description: row.description,
    fabricCare: row.fabricCare,
    sellingPrice: row.salePrice,
    originalPrice: row.regularPrice,
    sizes: Array.from(sizeSet),
    colors: Array.from(colorMap.values()),
    variants,
    totalStock,
    status: row.status as ProductStatus,
    isFeatured: row.isFeatured,
    isNewArrival: row.isNewArrival,
    isBestSeller: row.isBestSeller,
    popularityScore: row.popularityScore,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    images,
  };
}

function mapCategory(row: typeof categories.$inferSelect): CategoryInfo {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    shortName: row.shortName,
    subtitle: row.subtitle || undefined,
    description: row.description,
    assetKey: row.assetKey,
    imageUrl: row.imageUrl || undefined,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
  };
}

function mapBanner(row: typeof banners.$inferSelect): Banner {
  return {
    id: row.id,
    kicker: row.kicker,
    title: row.title,
    subtitle: row.subtitle,
    ctaLabel: row.ctaLabel,
    ctaLink: row.ctaLink,
    placement: row.placement === 'promo' ? 'promo' : 'hero',
    imageSource: row.imageSource === 'url' ? 'url' : 'asset',
    assetKey: row.assetKey,
    imageUrl: row.imageUrl,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
  };
}

function mapCoupon(row: typeof coupons.$inferSelect): Coupon {
  return {
    id: row.id,
    code: row.code,
    description: row.description,
    discountType: row.discountType === 'flat' ? 'flat' : 'percent',
    discountValue: row.discountValue,
    minOrderAmount: row.minOrderAmount,
    maxDiscountAmount: row.maxDiscountAmount,
    usageLimit: row.usageLimit,
    usedCount: row.usedCount,
    startsAt: row.startsAt ? row.startsAt.toISOString() : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    isActive: row.isActive,
  };
}

function mapSettings(row: typeof storeSettings.$inferSelect): StoreSettings {
  return {
    id: row.id,
    storeName: row.storeName,
    tagline: row.tagline,
    supportEmail: row.supportEmail,
    supportPhone: row.supportPhone,
    whatsappNumber: row.whatsappNumber,
    whatsappNotificationsEnabled: row.whatsappNotificationsEnabled,
    businessAddress: row.businessAddress,
    flatShippingFee: row.flatShippingFee,
    freeShippingThreshold: row.freeShippingThreshold,
    taxEnabled: row.taxEnabled,
    taxRatePercent: row.taxRatePercent,
    upiQrEnabled: row.upiQrEnabled,
    upiQrImageUrl: row.upiQrImageUrl,
    upiIdEnabled: row.upiIdEnabled,
    upiId: row.upiId,
    bankTransferEnabled: row.bankTransferEnabled,
    bankAccountName: row.bankAccountName,
    bankName: row.bankName,
    bankAccountNumber: row.bankAccountNumber,
    bankIfscCode: row.bankIfscCode,
    bankBranch: row.bankBranch,
    codEnabled: row.codEnabled,
    razorpayEnabled: row.razorpayEnabled,
    announcementText: row.announcementText,
    razorpayConfigured: getRazorpayConfigStatus().configured,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapOrder(
  row: typeof orders.$inferSelect,
  items: (typeof orderItems.$inferSelect)[]
): Order {
  return {
    id: row.id,
    orderCode: row.orderCode,
    isGuest: row.isGuest,
    customerUid: row.customerUid,
    customerEmail: row.customerEmail,
    customerName: row.customerName,
    phone: row.phone,
    address: row.address,
    city: row.city,
    pincode: row.pincode,
    notes: row.notes,
    paymentMethod: row.paymentMethod as OrderPaymentMethod,
    paymentStatus: row.paymentStatus as PaymentStatus,
    paymentReference: row.paymentReference || undefined,
    status: row.status as OrderStatus,
    razorpayOrderId: row.razorpayOrderId,
    razorpayPaymentId: row.razorpayPaymentId,
    couponCode: row.couponCode,
    discountAmount: row.discountAmount,
    itemCount: row.itemCount,
    subtotal: row.subtotal,
    shippingFee: row.shippingFee,
    taxAmount: row.taxAmount,
    grandTotal: row.grandTotal,
    courierName: row.courierName,
    trackingNumber: row.trackingNumber,
    trackingUrl: row.trackingUrl,
    adminNote: row.adminNote,
    stockDeducted: row.stockDeducted,
    paidAt: row.paidAt ? row.paidAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    items: items.map((item) => ({
      id: item.id,
      orderId: item.orderId,
      productId: item.productId,
      variantId: item.variantId,
      productName: item.productName,
      size: item.size as ProductSize,
      colorName: item.colorName,
      colorHex: item.colorHex,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      lineTotal: item.lineTotal,
    })),
  };
}

export async function getStorefrontBundle(includeDrafts = false): Promise<{
  categories: CategoryInfo[];
  products: Product[];
  banners: Banner[];
  settings: StoreSettings;
}> {
  await ensureStoreSeeded();
  try {
    await releaseExpiredReservationsTx(db);

    const [catRows, prodRows, variantRows, imageRows, bannerRows, settingsRows, reservedMap] =
      await Promise.all([
        db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.id)),
        db.select().from(products).orderBy(desc(products.createdAt)),
        db.select().from(productVariants).orderBy(asc(productVariants.id)),
        db.select().from(productImages).orderBy(asc(productImages.sortOrder), asc(productImages.id)),
        db.select().from(banners).orderBy(asc(banners.sortOrder), asc(banners.id)),
        db.select().from(storeSettings).where(eq(storeSettings.id, 'default')).limit(1),
        getActiveReservedByVariant(db),
      ]);

    const variantsByProduct = new Map<string, (typeof productVariants.$inferSelect)[]>();
    for (const v of variantRows) {
      const list = variantsByProduct.get(v.productId) ?? [];
      list.push(v);
      variantsByProduct.set(v.productId, list);
    }

    const imagesByProduct = new Map<string, (typeof productImages.$inferSelect)[]>();
    for (const img of imageRows) {
      const list = imagesByProduct.get(img.productId) ?? [];
      list.push(img);
      imagesByProduct.set(img.productId, list);
    }

    const hydratedProducts = prodRows
      .filter((p) => includeDrafts || p.status !== 'draft')
      .map((p) =>
        hydrateProduct(
          p,
          variantsByProduct.get(p.id) ?? [],
          imagesByProduct.get(p.id) ?? [],
          reservedMap
        )
      );

    const filteredCategories = includeDrafts
      ? catRows.map(mapCategory)
      : catRows.filter((c) => c.isActive).map(mapCategory);

    const filteredBanners = includeDrafts
      ? bannerRows.map(mapBanner)
      : bannerRows.filter((b) => b.isActive).map(mapBanner);

    const settingsRow = settingsRows[0];
    if (!settingsRow) {
      throw new Error('Store settings row missing after seed.');
    }

    return {
      categories: filteredCategories,
      products: hydratedProducts,
      banners: filteredBanners,
      settings: mapSettings(settingsRow),
    };
  } catch (error) {
    console.error('Database failed to load storefront bundle:', {
      ...extractSafeDbErrorInfo(error),
      pool: getPoolStats(),
    });
    throw new Error('Unable to load store catalog right now.', { cause: error });
  }
}

export async function validateCouponForSubtotal(
  codeRaw: string,
  subtotal: number
): Promise<{ coupon: Coupon; discountAmount: number }> {
  await ensureStoreSeeded();
  const normalizedCode = codeRaw.trim().toUpperCase();
  if (!normalizedCode) {
    throw new HttpError(400, 'Please enter a coupon code.');
  }
  const [row] = await db
    .select()
    .from(coupons)
    .where(eq(coupons.code, normalizedCode))
    .limit(1);

  if (!row) {
    throw new HttpError(404, `Coupon "${normalizedCode}" was not found.`);
  }
  const mapped = mapCoupon(row);
  const evalResult = evaluateCouponDiscount(mapped, subtotal);
  if (!evalResult.valid) {
    throw new HttpError(400, evalResult.reason || 'Coupon is not valid for this order.');
  }
  return { coupon: mapped, discountAmount: evalResult.discountAmount };
}

export interface PrepareCheckoutPayload {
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
    size: string;
    colorName: string;
    quantity: number;
  }[];
}

const VALID_PAYMENT_METHODS = new Set<OrderPaymentMethod>([
  'upi_qr',
  'upi_id',
  'bank_transfer',
  'cod',
  'razorpay',
  'upi_manual',
]);

const VALID_PAYMENT_STATUSES = new Set<PaymentStatus>([
  'pending',
  'pending_verification',
  'paid',
  'failed',
  'refunded',
  'cancelled',
]);

const VALID_ORDER_STATUSES = new Set<OrderStatus>([
  'enquiry',
  'pending',
  'confirmed',
  'processing',
  'packed',
  'shipped',
  'delivered',
  'cancelled',
]);

const STOCK_DEDUCTING_ORDER_STATUSES = new Set<OrderStatus>([
  'confirmed',
  'processing',
  'packed',
  'shipped',
  'delivered',
]);

function isMissingRelationError(err: unknown): boolean {
  let cur: unknown = err;
  for (let i = 0; i < 4; i++) {
    if (!cur || typeof cur !== 'object') break;
    const obj = cur as { code?: unknown; message?: unknown; cause?: unknown };
    if (obj.code === '42P01') return true;
    if (typeof obj.message === 'string' && /relation .* does not exist/i.test(obj.message)) {
      return true;
    }
    cur = obj.cause;
  }
  return false;
}

async function tryRecordStockAdjustmentTx(
  tx: Pick<typeof db, 'insert' | 'execute'>,
  entry: {
    productId: string;
    variantId: number;
    size: string;
    colorName: string;
    previousQuantity: number;
    newQuantity: number;
    reason: string;
    note?: string;
    adminUid?: string;
    adminEmail?: string;
  }
): Promise<boolean> {
  try {
    await tx.execute(sql`SAVEPOINT sp_stock_audit`);
    await tx.insert(stockAdjustments).values({
      productId: entry.productId,
      variantId: entry.variantId,
      size: entry.size,
      colorName: entry.colorName,
      previousQuantity: entry.previousQuantity,
      newQuantity: entry.newQuantity,
      quantityDelta: entry.newQuantity - entry.previousQuantity,
      reason: entry.reason.slice(0, 120),
      note: (entry.note ?? '').trim().slice(0, 400),
      adminUid: (entry.adminUid ?? '').slice(0, 128),
      adminEmail: (entry.adminEmail ?? '').slice(0, 160),
    });
    await tx.execute(sql`RELEASE SAVEPOINT sp_stock_audit`);
    return true;
  } catch (err) {
    await tx.execute(sql`ROLLBACK TO SAVEPOINT sp_stock_audit`).catch(() => {});
    if (isMissingRelationError(err)) {
      return false;
    }
    throw err;
  }
}

export async function prepareCheckoutOrder(
  payload: PrepareCheckoutPayload,
  authUser?: AuthUserRecord
): Promise<{
  order: Order;
  razorpay?: {
    keyId: string;
    razorpayOrderId: string;
    amountPaise: number;
    currency: string;
  };
}> {
  await ensureStoreSeeded();

  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    throw new HttpError(400, 'Your shopping bag is empty.');
  }

  if (!VALID_PAYMENT_METHODS.has(payload.paymentMethod)) {
    throw new HttpError(400, 'Invalid payment method selected.');
  }

  const totalUnits = payload.items.reduce((s, it) => s + Math.max(0, Number(it.quantity) || 0), 0);
  const validation = validateCheckoutInput({
    customerName: payload.customerName ?? '',
    phone: payload.phone ?? '',
    address: payload.address ?? '',
    city: payload.city ?? '',
    pincode: payload.pincode ?? '',
    notes: payload.notes ?? '',
    paymentReference: payload.paymentReference ?? '',
    paymentMethod: payload.paymentMethod,
    itemCount: totalUnits,
  });

  if (!validation.valid) {
    throw new HttpError(400, validation.error ?? 'Invalid checkout details.');
  }

  const normalizedPhone = normalizeIndianPhone(payload.phone);

  const txResult = await db.transaction(async (tx) => {
    await releaseExpiredReservationsTx(tx);

    const [settingsRow] = await tx
      .select()
      .from(storeSettings)
      .where(eq(storeSettings.id, 'default'))
      .limit(1);

    // Server-side validation that selected payment method is enabled in Admin Payment Settings
    const method = payload.paymentMethod;
    if (
      (method === 'upi_qr' && settingsRow?.upiQrEnabled === false) ||
      (method === 'upi_id' && settingsRow?.upiIdEnabled === false) ||
      (method === 'bank_transfer' && settingsRow?.bankTransferEnabled === false) ||
      (method === 'cod' && settingsRow?.codEnabled === false)
    ) {
      throw new HttpError(400, 'The selected payment method is currently unavailable.');
    }

    if (method === 'razorpay') {
      if (!settingsRow?.razorpayEnabled) {
        throw new HttpError(400, 'Razorpay online checkout is currently disabled by store settings.');
      }
      if (!getRazorpayConfigStatus().configured) {
        throw new HttpError(
          503,
          'Razorpay online checkout is awaiting server merchant credentials.'
        );
      }
    }

    const freeThreshold = settingsRow?.freeShippingThreshold ?? 999;
    const flatShipping = settingsRow?.flatShippingFee ?? 79;
    const taxRate =
      settingsRow?.taxEnabled && (settingsRow.taxRatePercent ?? 0) > 0
        ? settingsRow.taxRatePercent
        : 0;

    const reservedMap = await getActiveReservedByVariant(tx);

    // Aggregate quantities by variant key so duplicate cart entries sum cleanly
    const resolvedLines: {
      productId: string;
      variantId: number;
      productName: string;
      size: string;
      colorName: string;
      colorHex: string;
      unitPrice: number;
      quantity: number;
      lineTotal: number;
    }[] = [];

    let subtotal = 0;

    // Acquire variant row locks in a stable order across all checkouts.
    // This reduces deadlocks when two customers have overlapping multi-item carts.
    const checkoutItems = [...payload.items].sort((a, b) =>
      a.productId.localeCompare(b.productId) ||
      a.size.localeCompare(b.size) ||
      a.colorName.localeCompare(b.colorName)
    );

    for (const reqItem of checkoutItems) {
      const qty = Math.floor(Number(reqItem.quantity) || 0);
      if (qty <= 0) {
        throw new HttpError(400, 'Item quantity must be at least 1.');
      }

      const [prod] = await tx
        .select()
        .from(products)
        .where(eq(products.id, reqItem.productId))
        .limit(1);

      if (!prod || prod.status !== 'active') {
        throw new HttpError(
          400,
          'One or more items in your bag are currently unavailable for purchase.'
        );
      }

      const lockedVariants = await tx
        .select()
        .from(productVariants)
        .where(
          and(
            eq(productVariants.productId, reqItem.productId),
            eq(productVariants.size, reqItem.size),
            eq(productVariants.colorName, reqItem.colorName)
          )
        )
        .for('update');

      const variant = lockedVariants[0];
      if (!variant || !variant.isActive) {
        throw new HttpError(
          409,
          `${prod.name} (${reqItem.size}, ${reqItem.colorName}) is no longer available.`
        );
      }

      // Re-read reservations after acquiring the variant row lock. A checkout
      // may have waited for another transaction, so the map loaded before the
      // lock can be stale under READ COMMITTED isolation.
      const latestReservations = await tx
        .select({
          quantity: stockReservations.quantity,
          expiresAt: stockReservations.expiresAt,
        })
        .from(stockReservations)
        .where(
          and(
            eq(stockReservations.variantId, variant.id),
            eq(stockReservations.status, 'active')
          )
        );
      const committedReserved = latestReservations.reduce(
        (total, reservation) =>
          reservation.expiresAt >= new Date() ? total + reservation.quantity : total,
        0
      );
      const alreadyReserved = Math.max(
        committedReserved,
        reservedMap[variant.id] ?? 0
      );
      reservedMap[variant.id] = alreadyReserved;
      const available = variant.stockQuantity - alreadyReserved;
      if (available < qty) {
        throw new HttpError(
          409,
          available <= 0
            ? `${prod.name} (${variant.size}, ${variant.colorName}) just went out of stock.`
            : `Only ${available} piece(s) remaining for ${prod.name} (${variant.size}, ${variant.colorName}).`
        );
      }

      reservedMap[variant.id] = alreadyReserved + qty;

      const unitPrice =
        variant.priceOverride && variant.priceOverride > 0
          ? variant.priceOverride
          : prod.salePrice;
      const lineTotal = unitPrice * qty;
      subtotal += lineTotal;

      resolvedLines.push({
        productId: prod.id,
        variantId: variant.id,
        productName: prod.name,
        size: variant.size,
        colorName: variant.colorName,
        colorHex: variant.colorHex,
        unitPrice,
        quantity: qty,
        lineTotal,
      });
    }

    let couponCode: string | null = null;
    let discountAmount = 0;
    let lockedCouponId: number | null = null;

    if (payload.couponCode && payload.couponCode.trim()) {
      const normalizedCoupon = payload.couponCode.trim().toUpperCase();
      const [couponRow] = await tx
        .select()
        .from(coupons)
        .where(eq(coupons.code, normalizedCoupon))
        .for('update');

      if (!couponRow) {
        throw new HttpError(400, `Coupon "${normalizedCoupon}" does not exist.`);
      }
      const evalRes = evaluateCouponDiscount(mapCoupon(couponRow), subtotal);
      if (!evalRes.valid) {
        throw new HttpError(400, evalRes.reason ?? 'Coupon is not eligible for this order.');
      }
      couponCode = couponRow.code;
      discountAmount = evalRes.discountAmount;
      lockedCouponId = couponRow.id;
    }

    const discountedSubtotal = Math.max(0, subtotal - discountAmount);
    const shippingFee = discountedSubtotal >= freeThreshold ? 0 : flatShipping;
    const taxAmount = taxRate > 0 ? Math.round((discountedSubtotal * taxRate) / 100) : 0;
    const grandTotal = discountedSubtotal + shippingFee + taxAmount;

    const orderId = crypto.randomUUID();
    const orderCode = generateOrderCode();
    const isDirectConfirm = payload.paymentMethod !== 'razorpay';
    const initialStatus: OrderStatus =
      payload.paymentMethod === 'cod' ? 'confirmed' : 'pending';
    // Server always enforces initial paymentStatus regardless of client input:
    // Manual UPI QR / UPI ID / Bank Transfer MUST stay 'pending_verification' until admin verifies receipt of funds.
    const initialPaymentStatus = getInitialPaymentStatusForMethod(payload.paymentMethod);

    const [insertedOrder] = await tx
      .insert(orders)
      .values({
        id: orderId,
        orderCode,
        userId: authUser?.id ?? null,
        customerUid: authUser?.uid ?? null,
        isGuest: !authUser,
        customerEmail: authUser?.email ?? null,
        customerName: payload.customerName.trim().slice(0, 120),
        phone: normalizedPhone,
        address: payload.address.trim().slice(0, 400),
        city: payload.city.trim().slice(0, 100),
        pincode: payload.pincode.trim().slice(0, 12),
        notes: (payload.notes ?? '').trim().slice(0, 400),
        paymentMethod: payload.paymentMethod,
        paymentStatus: initialPaymentStatus,
        paymentReference: (payload.paymentReference ?? '').trim().slice(0, 120),
        status: initialStatus,
        couponCode,
        discountAmount,
        itemCount: totalUnits,
        subtotal,
        shippingFee,
        taxAmount,
        grandTotal,
        stockDeducted: isDirectConfirm,
      })
      .returning();

    const insertedItems = await tx
      .insert(orderItems)
      .values(
        resolvedLines.map((l) => ({
          orderId,
          productId: l.productId,
          variantId: l.variantId,
          productName: l.productName,
          size: l.size,
          colorName: l.colorName,
          colorHex: l.colorHex,
          unitPrice: l.unitPrice,
          quantity: l.quantity,
          lineTotal: l.lineTotal,
        }))
      )
      .returning();

    if (isDirectConfirm) {
      for (const line of resolvedLines) {
        await tx
          .update(productVariants)
          .set({
            stockQuantity: sql`GREATEST(0, ${productVariants.stockQuantity} - ${line.quantity})`,
            updatedAt: new Date(),
          })
          .where(eq(productVariants.id, line.variantId));
      }
      if (lockedCouponId) {
        await tx
          .update(coupons)
          .set({
            usedCount: sql`${coupons.usedCount} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(coupons.id, lockedCouponId));
      }
    } else {
      // Reserve stock for 15 minutes during Razorpay modal flow
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
      await tx.insert(stockReservations).values(
        resolvedLines.map((l) => ({
          orderId,
          variantId: l.variantId,
          quantity: l.quantity,
          status: 'active',
          expiresAt,
        }))
      );
    }

    if (authUser) {
      await tx
        .update(users)
        .set({
          displayName: payload.customerName.trim().slice(0, 120),
          phone: normalizedPhone,
          defaultAddress: payload.address.trim().slice(0, 400),
          defaultCity: payload.city.trim().slice(0, 100),
          defaultPincode: payload.pincode.trim().slice(0, 12),
          updatedAt: new Date(),
        })
        .where(eq(users.id, authUser.id));
    }

    return { orderRow: insertedOrder, itemRows: insertedItems };
  });

  // For COD / Manual UPI we are finished
  if (payload.paymentMethod !== 'razorpay') {
    return { order: mapOrder(txResult.orderRow, txResult.itemRows) };
  }

  // Create Razorpay Order on server
  try {
    const rzpOrder = await createRazorpayOrderOnServer({
      amountInRupees: txResult.orderRow.grandTotal,
      receipt: txResult.orderRow.orderCode,
      notes: {
        orderId: txResult.orderRow.id,
        orderCode: txResult.orderRow.orderCode,
      },
    });

    const [updatedOrder] = await db
      .update(orders)
      .set({
        razorpayOrderId: rzpOrder.id,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, txResult.orderRow.id))
      .returning();

    const keyId = getRazorpayConfigStatus().keyId!;
    return {
      order: mapOrder(updatedOrder ?? txResult.orderRow, txResult.itemRows),
      razorpay: {
        keyId,
        razorpayOrderId: rzpOrder.id,
        amountPaise: rzpOrder.amount,
        currency: rzpOrder.currency,
      },
    };
  } catch (err) {
    // Release stock reservations immediately if Razorpay order initialization failed
    await releaseRazorpayReservation(txResult.orderRow.id, 'Razorpay initialization failed.');
    throw err instanceof HttpError
      ? err
      : new HttpError(502, 'Unable to initialize Razorpay checkout. Please try again.');
  }
}

export async function releaseRazorpayReservation(
  orderId: string,
  reason = 'Checkout cancelled before payment.'
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(stockReservations)
      .set({ status: 'released' })
      .where(
        and(eq(stockReservations.orderId, orderId), eq(stockReservations.status, 'active'))
      );

    await tx
      .update(orders)
      .set({
        paymentStatus: 'cancelled',
        status: 'cancelled',
        adminNote: reason,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(orders.id, orderId),
          eq(orders.paymentStatus, 'pending'),
          eq(orders.stockDeducted, false)
        )
      );
  });
}

export async function finalizePaidRazorpayOrder(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature?: string;
  eventKey: string;
  eventType: string;
  rawPayload: string;
}): Promise<{ order: Order | null; alreadyProcessed: boolean }> {
  await ensureStoreSeeded();

  return db.transaction(async (tx) => {
    const insertedEvents = await tx
      .insert(paymentWebhookEvents)
      .values({
        eventKey: params.eventKey,
        eventType: params.eventType,
        razorpayOrderId: params.razorpayOrderId,
        razorpayPaymentId: params.razorpayPaymentId,
        payloadJson: params.rawPayload,
      })
      .onConflictDoNothing()
      .returning({ id: paymentWebhookEvents.id });

    const [lockedOrder] = await tx
      .select()
      .from(orders)
      .where(eq(orders.razorpayOrderId, params.razorpayOrderId))
      .for('update');

    if (!lockedOrder) {
      return { order: null, alreadyProcessed: false };
    }

    const items = await tx
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, lockedOrder.id));

    if (
      insertedEvents.length === 0 ||
      (lockedOrder.paymentStatus === 'paid' && lockedOrder.stockDeducted)
    ) {
      return { order: mapOrder(lockedOrder, items), alreadyProcessed: true };
    }

    // Consume active reservations and atomically deduct variant stock
    if (!lockedOrder.stockDeducted) {
      await tx
        .update(stockReservations)
        .set({ status: 'consumed' })
        .where(
          and(
            eq(stockReservations.orderId, lockedOrder.id),
            eq(stockReservations.status, 'active')
          )
        );

      for (const line of items) {
        if (line.variantId) {
          await tx
            .update(productVariants)
            .set({
              stockQuantity: sql`GREATEST(0, ${productVariants.stockQuantity} - ${line.quantity})`,
              updatedAt: new Date(),
            })
            .where(eq(productVariants.id, line.variantId));
        }
      }

      if (lockedOrder.couponCode) {
        await tx
          .update(coupons)
          .set({
            usedCount: sql`${coupons.usedCount} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(coupons.code, lockedOrder.couponCode));
      }
    }

    const [updated] = await tx
      .update(orders)
      .set({
        paymentStatus: 'paid',
        status: lockedOrder.status === 'pending' || lockedOrder.status === 'cancelled'
          ? 'confirmed'
          : lockedOrder.status,
        razorpayPaymentId: params.razorpayPaymentId,
        razorpaySignature: params.razorpaySignature ?? lockedOrder.razorpaySignature,
        stockDeducted: true,
        paidAt: lockedOrder.paidAt ?? new Date(),
        updatedAt: new Date(),
      })
      .where(eq(orders.id, lockedOrder.id))
      .returning();

    return { order: mapOrder(updated, items), alreadyProcessed: false };
  });
}

export async function markRazorpayWebhookFailed(params: {
  razorpayOrderId: string;
  razorpayPaymentId?: string;
  eventKey: string;
  rawPayload: string;
}): Promise<void> {
  await ensureStoreSeeded();
  await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(paymentWebhookEvents)
      .values({
        eventKey: params.eventKey,
        eventType: 'payment.failed',
        razorpayOrderId: params.razorpayOrderId,
        razorpayPaymentId: params.razorpayPaymentId ?? null,
        payloadJson: params.rawPayload,
      })
      .onConflictDoNothing()
      .returning({ id: paymentWebhookEvents.id });

    if (inserted.length === 0) return;

    const [orderRow] = await tx
      .select()
      .from(orders)
      .where(eq(orders.razorpayOrderId, params.razorpayOrderId))
      .for('update');

    if (!orderRow || orderRow.paymentStatus === 'paid') return;

    await tx
      .update(stockReservations)
      .set({ status: 'released' })
      .where(
        and(eq(stockReservations.orderId, orderRow.id), eq(stockReservations.status, 'active'))
      );

    await tx
      .update(orders)
      .set({
        paymentStatus: 'failed',
        status: orderRow.status === 'pending' ? 'cancelled' : orderRow.status,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, orderRow.id));
  });
}

export async function trackOrderPublic(
  orderCodeRaw: string,
  phoneRaw: string
): Promise<OrderTrackingInfo | null> {
  await ensureStoreSeeded();
  const normalizedCode = orderCodeRaw.trim().toUpperCase();
  const normalizedPhone = normalizeIndianPhone(phoneRaw);

  if (!normalizedCode || normalizedPhone.length < 10) {
    return null;
  }

  const [orderRow] = await db
    .select()
    .from(orders)
    .where(eq(orders.orderCode, normalizedCode))
    .limit(1);

  if (!orderRow) return null;
  if (normalizeIndianPhone(orderRow.phone) !== normalizedPhone) {
    return null;
  }

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, orderRow.id));

  return {
    orderId: orderRow.id,
    orderCode: orderRow.orderCode,
    status: orderRow.status as OrderStatus,
    paymentStatus: orderRow.paymentStatus as PaymentStatus,
    paymentMethod: orderRow.paymentMethod as OrderPaymentMethod,
    paymentReference: orderRow.paymentReference || undefined,
    itemCount: orderRow.itemCount,
    subtotal: orderRow.subtotal,
    discountAmount: orderRow.discountAmount,
    shippingFee: orderRow.shippingFee,
    taxAmount: orderRow.taxAmount,
    grandTotal: orderRow.grandTotal,
    courierName: orderRow.courierName,
    trackingNumber: orderRow.trackingNumber,
    trackingUrl: orderRow.trackingUrl,
    createdAt: orderRow.createdAt.toISOString(),
    updatedAt: orderRow.updatedAt.toISOString(),
    items: items.map((item) => ({
      id: item.id,
      orderId: item.orderId,
      productId: item.productId,
      variantId: item.variantId,
      productName: item.productName,
      size: item.size as ProductSize,
      colorName: item.colorName,
      colorHex: item.colorHex,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      lineTotal: item.lineTotal,
    })),
  };
}

export async function listOrdersForCustomer(
  uid: string,
  email?: string | null,
  emailVerified = false
): Promise<Order[]> {
  await ensureStoreSeeded();
  const condition =
    email && emailVerified
      ? or(eq(orders.customerUid, uid), eq(orders.customerEmail, email))
      : eq(orders.customerUid, uid);

  const orderRows = await db
    .select()
    .from(orders)
    .where(condition)
    .orderBy(desc(orders.createdAt));

  if (orderRows.length === 0) return [];
  const orderIds = orderRows.map((o) => o.id);
  const allItems = await db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderIds));

  const itemsByOrder = new Map<string, (typeof orderItems.$inferSelect)[]>();
  for (const item of allItems) {
    const arr = itemsByOrder.get(item.orderId) ?? [];
    arr.push(item);
    itemsByOrder.set(item.orderId, arr);
  }

  return orderRows.map((o) => mapOrder(o, itemsByOrder.get(o.id) ?? []));
}

export async function cancelOrderByCustomer(
  orderCode: string,
  uid: string
): Promise<Order> {
  await ensureStoreSeeded();
  return db.transaction(async (tx) => {
    const [orderRow] = await tx
      .select()
      .from(orders)
      .where(eq(orders.orderCode, orderCode.trim().toUpperCase()))
      .for('update');

    if (!orderRow || orderRow.customerUid !== uid) {
      throw new HttpError(404, 'Order not found for your account.');
    }
    if (orderRow.status !== 'pending' && orderRow.status !== 'enquiry') {
      throw new HttpError(400, 'Only enquiries or orders awaiting confirmation can be cancelled online.');
    }

    const items = await tx
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, orderRow.id));

    await tx
      .update(stockReservations)
      .set({ status: 'released' })
      .where(
        and(eq(stockReservations.orderId, orderRow.id), eq(stockReservations.status, 'active'))
      );

    if (orderRow.stockDeducted) {
      for (const line of items) {
        if (line.variantId) {
          await tx
            .update(productVariants)
            .set({
              stockQuantity: sql`${productVariants.stockQuantity} + ${line.quantity}`,
              updatedAt: new Date(),
            })
            .where(eq(productVariants.id, line.variantId));
        }
      }
    }

    const [updated] = await tx
      .update(orders)
      .set({
        status: 'cancelled',
        paymentStatus: orderRow.paymentStatus === 'paid' ? 'paid' : 'cancelled',
        stockDeducted: false,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, orderRow.id))
      .returning();

    return mapOrder(updated, items);
  });
}

// ---------- Admin Services ----------

export async function getAdminDashboardBootstrap(): Promise<{
  categories: CategoryInfo[];
  products: Product[];
  orders: Order[];
  customers: CustomerSummary[];
  banners: Banner[];
  coupons: Coupon[];
  settings: StoreSettings;
}> {
  await ensureStoreSeeded();
  const bundle = await getStorefrontBundle(true);

  const [orderRows, allItems, userRows, bannerRows, couponRows] = await Promise.all([
    db.select().from(orders).orderBy(desc(orders.createdAt)),
    db.select().from(orderItems),
    db.select().from(users).orderBy(desc(users.createdAt)),
    db.select().from(banners).orderBy(asc(banners.sortOrder), asc(banners.id)),
    db.select().from(coupons).orderBy(desc(coupons.createdAt)),
  ]);

  const itemsByOrder = new Map<string, (typeof orderItems.$inferSelect)[]>();
  for (const item of allItems) {
    const arr = itemsByOrder.get(item.orderId) ?? [];
    arr.push(item);
    itemsByOrder.set(item.orderId, arr);
  }

  const hydratedOrders = orderRows.map((o) => mapOrder(o, itemsByOrder.get(o.id) ?? []));

  const customerSummaries: CustomerSummary[] = userRows.map((u) => {
    const uOrders = hydratedOrders.filter(
      (o) =>
        o.customerUid === u.uid ||
        (o.customerEmail && u.email && o.customerEmail.toLowerCase() === u.email.toLowerCase())
    );
    const totalSpent = uOrders
      .filter((o) => o.status !== 'cancelled')
      .reduce((sum, o) => sum + o.grandTotal, 0);
    return {
      id: u.id,
      uid: u.uid,
      email: u.email,
      displayName: u.displayName,
      role: u.role,
      phone: u.phone,
      defaultAddress: u.defaultAddress,
      defaultCity: u.defaultCity,
      defaultPincode: u.defaultPincode,
      orderCount: uOrders.length,
      totalSpent,
      lastOrderAt: uOrders[0]?.createdAt ?? null,
      createdAt: u.createdAt.toISOString(),
    };
  });

  return {
    categories: bundle.categories,
    products: bundle.products,
    orders: hydratedOrders,
    customers: customerSummaries,
    banners: bannerRows.map(mapBanner),
    coupons: couponRows.map(mapCoupon),
    settings: bundle.settings,
  };
}

export interface UpsertProductPayload {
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
}

export async function adminUpsertProduct(payload: UpsertProductPayload): Promise<Product> {
  await ensureStoreSeeded();
  const id = payload.id?.trim() || `sl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const slug =
    payload.slug.trim() ||
    `${payload.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')}-${id.slice(-4)}`;

  if (!payload.name.trim()) {
    throw new HttpError(400, 'Product name is required.');
  }
  if (!payload.variants || payload.variants.length === 0) {
    throw new HttpError(400, 'At least one size and colour inventory variant is required.');
  }

  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(products).where(eq(products.id, id)).limit(1);

    const productValues = {
      id,
      slug,
      name: payload.name.trim(),
      categorySlug: payload.category,
      description: payload.description.trim(),
      fabricCare: payload.fabricCare.trim(),
      regularPrice: Math.max(1, Math.round(payload.originalPrice)),
      salePrice: Math.max(1, Math.round(payload.sellingPrice)),
      status: payload.status,
      isFeatured: Boolean(payload.isFeatured ?? (payload.isBestSeller || payload.isNewArrival)),
      isNewArrival: Boolean(payload.isNewArrival),
      isBestSeller: Boolean(payload.isBestSeller),
      popularityScore: Math.max(0, Math.round(payload.popularityScore ?? 60)),
      updatedAt: new Date(),
    };

    let savedProd: typeof products.$inferSelect;
    if (existing) {
      const [updated] = await tx
        .update(products)
        .set(productValues)
        .where(eq(products.id, id))
        .returning();
      savedProd = updated;
    } else {
      const [inserted] = await tx.insert(products).values(productValues).returning();
      savedProd = inserted;
    }

    // Upsert variants carefully so existing variant IDs linked to past orders remain valid!
    const existingVariants = await tx
      .select()
      .from(productVariants)
      .where(eq(productVariants.productId, id));

    const incomingKeys = new Set<string>();
    const savedVariants: (typeof productVariants.$inferSelect)[] = [];

    for (const v of payload.variants) {
      const key = `${v.size}::${v.colorName.toLowerCase()}`;
      incomingKeys.add(key);
      const match = existingVariants.find(
        (ev) => ev.size === v.size && ev.colorName.toLowerCase() === v.colorName.toLowerCase()
      );
      const cleanSku =
        v.sku?.trim() ||
        `${id.toUpperCase().slice(0, 8)}-${v.size.replace(/\s+/g, '')}-${v.colorName
          .replace(/[^A-Za-z0-9]/g, '')
          .toUpperCase()
          .slice(0, 4)}`;

      if (match) {
        const [u] = await tx
          .update(productVariants)
          .set({
            colorHex: v.colorHex,
            sku: cleanSku,
            stockQuantity: Math.max(0, Math.floor(v.stockQuantity)),
            priceOverride: v.priceOverride && v.priceOverride > 0 ? Math.round(v.priceOverride) : null,
            isActive: v.isActive !== false,
            updatedAt: new Date(),
          })
          .where(eq(productVariants.id, match.id))
          .returning();
        savedVariants.push(u);
      } else {
        const [ins] = await tx
          .insert(productVariants)
          .values({
            productId: id,
            size: v.size,
            colorName: v.colorName,
            colorHex: v.colorHex,
            sku: cleanSku,
            stockQuantity: Math.max(0, Math.floor(v.stockQuantity)),
            priceOverride: v.priceOverride && v.priceOverride > 0 ? Math.round(v.priceOverride) : null,
            isActive: v.isActive !== false,
          })
          .returning();
        savedVariants.push(ins);
      }
    }

    // Deactivate removed variants rather than hard-deleting to keep historical order FK references intact
    for (const ev of existingVariants) {
      const key = `${ev.size}::${ev.colorName.toLowerCase()}`;
      if (!incomingKeys.has(key)) {
        await tx
          .update(productVariants)
          .set({ isActive: false, stockQuantity: 0, updatedAt: new Date() })
          .where(eq(productVariants.id, ev.id));
      }
    }

    // Replace product images cleanly
    await tx.delete(productImages).where(eq(productImages.productId, id));
    const imagesToInsert =
      payload.images.length > 0
        ? payload.images.map((img, idx) => ({
            productId: id,
            source: img.source === 'asset' ? 'asset' : 'url',
            assetKey: img.assetKey ?? '',
            url: img.url ?? '',
            alt: img.alt ?? payload.name,
            isPrimary: img.isPrimary || idx === 0,
            sortOrder: idx,
          }))
        : [
            {
              productId: id,
              source: 'asset',
              assetKey: 'prod_story_rack',
              url: '',
              alt: payload.name,
              isPrimary: true,
              sortOrder: 0,
            },
          ];

    const savedImages = await tx.insert(productImages).values(imagesToInsert).returning();
    const reservedMap = await getActiveReservedByVariant(tx);

    return hydrateProduct(savedProd, savedVariants, savedImages, reservedMap);
  });
}

export async function adminDeleteProduct(productId: string): Promise<void> {
  await ensureStoreSeeded();
  // Archive instead of deleting: keep variants and historical order references
  // intact so the administrator can restore this same product after restocking.
  const [archived] = await db
    .update(products)
    .set({ status: 'draft', updatedAt: new Date() })
    .where(eq(products.id, productId))
    .returning({ id: products.id });
  if (!archived) {
    throw new HttpError(404, 'Product not found.');
  }
}

export async function adminUpsertCategory(payload: {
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
  await ensureStoreSeeded();
  const slug = payload.slug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug || !payload.name.trim()) {
    throw new HttpError(400, 'Category slug and name are required.');
  }

  const [saved] = await db
    .insert(categories)
    .values({
      slug,
      name: payload.name.trim(),
      shortName: (payload.shortName || payload.name).trim(),
      subtitle: payload.subtitle?.trim() ?? '',
      description: payload.description.trim(),
      assetKey: payload.assetKey?.trim() ?? '',
      imageUrl: payload.imageUrl?.trim() ?? '',
      sortOrder: Math.round(payload.sortOrder ?? 10),
      isActive: payload.isActive !== false,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: categories.slug,
      set: {
        name: payload.name.trim(),
        shortName: (payload.shortName || payload.name).trim(),
        subtitle: payload.subtitle?.trim() ?? '',
        description: payload.description.trim(),
        assetKey: payload.assetKey?.trim() ?? '',
        imageUrl: payload.imageUrl?.trim() ?? '',
        sortOrder: Math.round(payload.sortOrder ?? 10),
        isActive: payload.isActive !== false,
        updatedAt: new Date(),
      },
    })
    .returning();

  return mapCategory(saved);
}

export async function adminDeleteCategory(slug: string): Promise<void> {
  await ensureStoreSeeded();
  const [used] = await db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.categorySlug, slug))
    .limit(1);

  if (used) {
    throw new HttpError(
      400,
      'Cannot delete a category that still has assigned products. Move or delete its products first.'
    );
  }
  await db.delete(categories).where(eq(categories.slug, slug));
}

export async function adminUpdateOrder(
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
  await ensureStoreSeeded();
  if (updates.status && !VALID_ORDER_STATUSES.has(updates.status)) {
    throw new HttpError(400, 'Invalid order status value.');
  }
  if (updates.paymentStatus && !VALID_PAYMENT_STATUSES.has(updates.paymentStatus)) {
    throw new HttpError(400, 'Invalid payment status value.');
  }

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .for('update');

    if (!existing) {
      throw new HttpError(404, 'Order not found.');
    }

    const items = await tx
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, existing.id));

    // Confirm pending manual payment orders automatically once admin verifies receipt of funds ('paid')
    const resolvedStatus: OrderStatus =
      updates.status !== undefined
        ? updates.status
        : updates.paymentStatus === 'paid' &&
          (existing.status === 'pending' || existing.status === 'enquiry')
        ? 'confirmed'
        : (existing.status as OrderStatus);

    let nextStockDeducted = existing.stockDeducted;
    if (resolvedStatus === 'cancelled' && existing.status !== 'cancelled') {
      await tx
        .update(stockReservations)
        .set({ status: 'released' })
        .where(
          and(eq(stockReservations.orderId, existing.id), eq(stockReservations.status, 'active'))
        );
      if (existing.stockDeducted) {
        for (const item of items) {
          if (item.variantId) {
            const [lockedVariant] = await tx
              .select()
              .from(productVariants)
              .where(eq(productVariants.id, item.variantId))
              .for('update');
            if (lockedVariant) {
              const nextQty = lockedVariant.stockQuantity + item.quantity;
              await tx
                .update(productVariants)
                .set({
                  stockQuantity: nextQty,
                  updatedAt: new Date(),
                })
                .where(eq(productVariants.id, item.variantId));
              await tryRecordStockAdjustmentTx(tx, {
                productId: item.productId,
                variantId: lockedVariant.id,
                size: lockedVariant.size,
                colorName: lockedVariant.colorName,
                previousQuantity: lockedVariant.stockQuantity,
                newQuantity: nextQty,
                reason: 'Return',
                note: `Order ${existing.orderCode} cancelled — stock restored`,
              });
            }
          }
        }
        nextStockDeducted = false;
      }
    } else if (
      STOCK_DEDUCTING_ORDER_STATUSES.has(resolvedStatus) &&
      !existing.stockDeducted
    ) {
      // Transitioning from enquiry/pending -> confirmed/processing/dispatched deducts stock atomically
      const reservedMap = await getActiveReservedByVariant(tx);
      for (const item of items) {
        if (!item.variantId) continue;
        const [lockedVariant] = await tx
          .select()
          .from(productVariants)
          .where(eq(productVariants.id, item.variantId))
          .for('update');
        if (!lockedVariant) {
          throw new HttpError(409, `Variant for "${item.productName}" no longer exists.`);
        }
        const reserved = reservedMap[lockedVariant.id] ?? 0;
        const available = lockedVariant.stockQuantity - reserved;
        if (available < item.quantity) {
          throw new HttpError(
            409,
            `Insufficient stock for ${item.productName} (${item.size}, ${item.colorName}): ${Math.max(0, available)} available, ${item.quantity} needed.`
          );
        }
        const nextQty = lockedVariant.stockQuantity - item.quantity;
        await tx
          .update(productVariants)
          .set({
            stockQuantity: nextQty,
            updatedAt: new Date(),
          })
          .where(eq(productVariants.id, lockedVariant.id));
        await tryRecordStockAdjustmentTx(tx, {
          productId: item.productId,
          variantId: lockedVariant.id,
          size: lockedVariant.size,
          colorName: lockedVariant.colorName,
          previousQuantity: lockedVariant.stockQuantity,
          newQuantity: nextQty,
          reason: 'Manual correction',
          note: `Order ${existing.orderCode} confirmed`,
        });
      }
      nextStockDeducted = true;
    }

    const resolvedPaymentStatus: PaymentStatus =
      updates.paymentStatus !== undefined
        ? updates.paymentStatus
        : resolvedStatus === 'cancelled' &&
          (existing.paymentStatus === 'pending' || existing.paymentStatus === 'pending_verification')
        ? 'cancelled'
        : (existing.paymentStatus as PaymentStatus);

    const [updated] = await tx
      .update(orders)
      .set({
        status: resolvedStatus,
        paymentStatus: resolvedPaymentStatus,
        courierName: updates.courierName !== undefined ? updates.courierName.trim() : existing.courierName,
        trackingNumber:
          updates.trackingNumber !== undefined ? updates.trackingNumber.trim() : existing.trackingNumber,
        trackingUrl: updates.trackingUrl !== undefined ? updates.trackingUrl.trim() : existing.trackingUrl,
        adminNote: updates.adminNote !== undefined ? updates.adminNote.trim() : existing.adminNote,
        stockDeducted: nextStockDeducted,
        paidAt:
          resolvedPaymentStatus === 'paid' && !existing.paidAt ? new Date() : existing.paidAt,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, existing.id))
      .returning();

    return mapOrder(updated, items);
  });
}

export async function adminUpsertBanner(payload: Partial<Banner> & { title: string }): Promise<Banner> {
  await ensureStoreSeeded();
  if (!payload.title?.trim()) {
    throw new HttpError(400, 'Banner title is required.');
  }
  const values = {
    kicker: payload.kicker?.trim() ?? '',
    title: payload.title.trim(),
    subtitle: payload.subtitle?.trim() ?? '',
    ctaLabel: payload.ctaLabel?.trim() || 'Shop Collection',
    ctaLink: payload.ctaLink?.trim() || '#/shop',
    placement: payload.placement === 'promo' ? 'promo' : 'hero',
    imageSource: payload.imageSource === 'url' || payload.imageUrl ? 'url' : 'asset',
    assetKey: payload.assetKey?.trim() ?? '',
    imageUrl: payload.imageUrl?.trim() ?? '',
    sortOrder: Math.round(payload.sortOrder ?? 1),
    isActive: payload.isActive !== false,
    updatedAt: new Date(),
  };

  if (payload.id) {
    const [updated] = await db
      .update(banners)
      .set(values)
      .where(eq(banners.id, payload.id))
      .returning();
    if (!updated) throw new HttpError(404, 'Banner not found.');
    return mapBanner(updated);
  }
  const [inserted] = await db.insert(banners).values(values).returning();
  return mapBanner(inserted);
}

export async function adminDeleteBanner(id: number): Promise<void> {
  await db.delete(banners).where(eq(banners.id, id));
}

export async function adminUpsertCoupon(
  payload: Partial<Coupon> & { code: string; discountValue: number }
): Promise<Coupon> {
  await ensureStoreSeeded();
  const code = payload.code.trim().toUpperCase().replace(/\s+/g, '');
  if (!code) {
    throw new HttpError(400, 'Coupon code is required.');
  }
  const values = {
    code,
    description: payload.description?.trim() ?? '',
    discountType: payload.discountType === 'flat' ? 'flat' : 'percent',
    discountValue: Math.max(1, Math.round(payload.discountValue)),
    minOrderAmount: Math.max(0, Math.round(payload.minOrderAmount ?? 0)),
    maxDiscountAmount:
      payload.maxDiscountAmount && payload.maxDiscountAmount > 0
        ? Math.round(payload.maxDiscountAmount)
        : null,
    usageLimit:
      payload.usageLimit && payload.usageLimit > 0 ? Math.round(payload.usageLimit) : null,
    startsAt: payload.startsAt ? new Date(payload.startsAt) : null,
    expiresAt: payload.expiresAt ? new Date(payload.expiresAt) : null,
    isActive: payload.isActive !== false,
    updatedAt: new Date(),
  };

  if (payload.id) {
    const [updated] = await db
      .update(coupons)
      .set(values)
      .where(eq(coupons.id, payload.id))
      .returning();
    if (!updated) throw new HttpError(404, 'Coupon not found.');
    return mapCoupon(updated);
  }
  const [inserted] = await db
    .insert(coupons)
    .values(values)
    .onConflictDoUpdate({
      target: coupons.code,
      set: values,
    })
    .returning();
  return mapCoupon(inserted);
}

export async function adminDeleteCoupon(id: number): Promise<void> {
  await db.delete(coupons).where(eq(coupons.id, id));
}

export async function adminUpdateStoreSettings(
  payload: Partial<StoreSettings>
): Promise<StoreSettings> {
  await ensureStoreSeeded();
  const [existing] = await db
    .select()
    .from(storeSettings)
    .where(eq(storeSettings.id, 'default'))
    .limit(1);

  const nextQrImageUrl =
    payload.upiQrImageUrl !== undefined
      ? payload.upiQrImageUrl.trim().slice(0, 500)
      : existing?.upiQrImageUrl ?? '';

  if (
    nextQrImageUrl &&
    !nextQrImageUrl.startsWith('/api/media/') &&
    !nextQrImageUrl.startsWith('https://') &&
    !nextQrImageUrl.startsWith('http://')
  ) {
    throw new HttpError(400, 'UPI QR image URL must be an uploaded media path or valid URL.');
  }

  const nextValues = {
    storeName: payload.storeName?.trim() || existing?.storeName || 'STARLITES CLOTHING',
    tagline: payload.tagline?.trim() || existing?.tagline || 'TOGETHER WE SHINE',
    supportEmail:
      payload.supportEmail?.trim() || existing?.supportEmail || 'starlitesclothing@gmail.com',
    supportPhone: payload.supportPhone?.trim() || existing?.supportPhone || '8807732182',
    whatsappNumber: payload.whatsappNumber?.trim() || existing?.whatsappNumber || '918807732182',
    whatsappNotificationsEnabled:
      payload.whatsappNotificationsEnabled ?? existing?.whatsappNotificationsEnabled ?? true,
    businessAddress:
      payload.businessAddress?.trim() ||
      existing?.businessAddress ||
      'E-Pudur, Tiruchirappalli, Tamil Nadu, India',
    flatShippingFee: Math.max(
      0,
      Math.round(payload.flatShippingFee ?? existing?.flatShippingFee ?? 79)
    ),
    freeShippingThreshold: Math.max(
      0,
      Math.round(payload.freeShippingThreshold ?? existing?.freeShippingThreshold ?? 999)
    ),
    taxEnabled: payload.taxEnabled ?? existing?.taxEnabled ?? false,
    taxRatePercent: Math.max(
      0,
      Math.min(28, Math.round(payload.taxRatePercent ?? existing?.taxRatePercent ?? 0))
    ),
    upiQrEnabled: payload.upiQrEnabled ?? existing?.upiQrEnabled ?? true,
    upiQrImageUrl: nextQrImageUrl,
    upiIdEnabled: payload.upiIdEnabled ?? existing?.upiIdEnabled ?? true,
    upiId: payload.upiId !== undefined ? payload.upiId.trim().slice(0, 120) : existing?.upiId ?? '',
    bankTransferEnabled: payload.bankTransferEnabled ?? existing?.bankTransferEnabled ?? true,
    bankAccountName:
      payload.bankAccountName !== undefined
        ? payload.bankAccountName.trim().slice(0, 160)
        : existing?.bankAccountName ?? 'STARLITES CLOTHING',
    bankName:
      payload.bankName !== undefined ? payload.bankName.trim().slice(0, 160) : existing?.bankName ?? '',
    bankAccountNumber:
      payload.bankAccountNumber !== undefined
        ? payload.bankAccountNumber.trim().slice(0, 64)
        : existing?.bankAccountNumber ?? '',
    bankIfscCode:
      payload.bankIfscCode !== undefined
        ? payload.bankIfscCode.trim().toUpperCase().slice(0, 24)
        : existing?.bankIfscCode ?? '',
    bankBranch:
      payload.bankBranch !== undefined
        ? payload.bankBranch.trim().slice(0, 160)
        : existing?.bankBranch ?? '',
    codEnabled: payload.codEnabled ?? existing?.codEnabled ?? true,
    razorpayEnabled: payload.razorpayEnabled ?? existing?.razorpayEnabled ?? true,
    announcementText:
      payload.announcementText?.trim() ||
      existing?.announcementText ||
      'New Arrivals Are Here | Flat 10% Off First Order: SHINE10 | Free Shipping Above ₹999',
    updatedAt: new Date(),
  };

  const [saved] = await db
    .update(storeSettings)
    .set(nextValues)
    .where(eq(storeSettings.id, 'default'))
    .returning();

  return mapSettings(saved);
}

export async function saveMediaAsset(params: {
  filename: string;
  mimeType: string;
  buffer: Buffer;
  uploadedByUid: string;
}): Promise<{ id: string; url: string }> {
  const id = `med-${Date.now()}-${crypto.randomBytes(5).toString('hex')}`;
  await db.insert(mediaAssets).values({
    id,
    filename: params.filename.slice(0, 160),
    mimeType: params.mimeType,
    byteSize: params.buffer.length,
    dataBase64: params.buffer.toString('base64'),
    uploadedByUid: params.uploadedByUid,
  });
  return { id, url: `/api/media/${id}` };
}

export async function getMediaAssetById(
  id: string
): Promise<{ mimeType: string; buffer: Buffer } | null> {
  const [row] = await db
    .select({
      mimeType: mediaAssets.mimeType,
      dataBase64: mediaAssets.dataBase64,
    })
    .from(mediaAssets)
    .where(eq(mediaAssets.id, id))
    .limit(1);

  if (!row) return null;
  return {
    mimeType: row.mimeType,
    buffer: Buffer.from(row.dataBase64, 'base64'),
  };
}

// ---------- Inventory Quick Stock Adjustment & Audit History ----------

const ALLOWED_REASONS_SET = new Set<string>(STOCK_ADJUSTMENT_REASONS);

export async function adminAdjustVariantStock(params: {
  variantId: number;
  stockQuantity?: number;
  delta?: number;
  expectedStock?: number;
  reason?: string;
  note?: string;
  adminUid: string;
  adminEmail: string;
}): Promise<{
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
  if (!Number.isInteger(params.variantId) || params.variantId <= 0) {
    throw new HttpError(400, 'Invalid variant ID.');
  }

  const hasExact = params.stockQuantity !== undefined;
  const hasDelta = params.delta !== undefined;
  if (!hasExact && !hasDelta) {
    throw new HttpError(400, 'Provide either stockQuantity or delta.');
  }

  const rawReason = (params.reason ?? 'Manual correction').trim();
  const reason = ALLOWED_REASONS_SET.has(rawReason) ? rawReason : 'Other';
  const note = (params.note ?? '').trim().slice(0, 400);

  return db.transaction(async (tx) => {
    const [variant] = await tx
      .select()
      .from(productVariants)
      .where(eq(productVariants.id, params.variantId))
      .for('update');

    if (!variant) {
      throw new HttpError(404, 'Product variant not found.');
    }

    if (
      params.expectedStock !== undefined &&
      Number.isInteger(params.expectedStock) &&
      variant.stockQuantity !== params.expectedStock
    ) {
      throw new HttpError(
        409,
        `Stock changed in another session (expected ${params.expectedStock}, current is ${variant.stockQuantity}). Refresh and try again.`
      );
    }

    const computed = computeAdjustedStock({
      currentStock: variant.stockQuantity,
      mode: hasExact ? 'set' : 'delta',
      value: hasExact ? Number(params.stockQuantity) : Number(params.delta),
    });

    if (!computed.valid) {
      throw new HttpError(400, computed.error ?? 'Invalid stock quantity.');
    }

    const now = new Date();
    const [updated] = await tx
      .update(productVariants)
      .set({
        stockQuantity: computed.nextStock,
        updatedAt: now,
      })
      .where(eq(productVariants.id, variant.id))
      .returning();

    const [prod] = await tx
      .select({ name: products.name })
      .from(products)
      .where(eq(products.id, variant.productId))
      .limit(1);

    const auditRecorded = await tryRecordStockAdjustmentTx(tx, {
      productId: variant.productId,
      variantId: variant.id,
      size: variant.size,
      colorName: variant.colorName,
      previousQuantity: variant.stockQuantity,
      newQuantity: computed.nextStock,
      reason,
      note: note || (rawReason && rawReason !== reason ? rawReason : ''),
      adminUid: params.adminUid,
      adminEmail: params.adminEmail,
    });

    return {
      variant: {
        id: updated.id,
        productId: updated.productId,
        productName: prod?.name ?? updated.productId,
        size: updated.size,
        colorName: updated.colorName,
        previousStock: variant.stockQuantity,
        stockQuantity: updated.stockQuantity,
        delta: computed.delta,
        updatedAt: updated.updatedAt.toISOString(),
      },
      auditRecorded,
    };
  });
}

export async function listStockAdjustments(params?: {
  variantId?: number;
  productId?: string;
  limit?: number;
}): Promise<{ history: StockAdjustmentRecord[]; tableReady: boolean }> {
  const safeLimit = Math.min(Math.max(Number(params?.limit) || 60, 1), 200);
  try {
    const conditions = [];
    if (params?.variantId && Number.isInteger(params.variantId) && params.variantId > 0) {
      conditions.push(eq(stockAdjustments.variantId, params.variantId));
    }
    if (params?.productId && params.productId.trim()) {
      conditions.push(eq(stockAdjustments.productId, params.productId.trim()));
    }

    const rows = conditions.length > 0
      ? await db
          .select()
          .from(stockAdjustments)
          .where(and(...conditions))
          .orderBy(desc(stockAdjustments.createdAt), desc(stockAdjustments.id))
          .limit(safeLimit)
      : await db
          .select()
          .from(stockAdjustments)
          .orderBy(desc(stockAdjustments.createdAt), desc(stockAdjustments.id))
          .limit(safeLimit);

    const productIds = Array.from(new Set(rows.map((r) => r.productId)));
    const prodRows = productIds.length > 0
      ? await db
          .select({ id: products.id, name: products.name })
          .from(products)
          .where(inArray(products.id, productIds))
      : [];
    const prodNameMap = new Map(prodRows.map((p) => [p.id, p.name]));

    return {
      tableReady: true,
      history: rows.map((r) => ({
        id: r.id,
        productId: r.productId,
        productName: prodNameMap.get(r.productId) ?? r.productId,
        variantId: r.variantId ?? 0,
        size: r.size,
        colorName: r.colorName,
        previousQuantity: r.previousQuantity,
        newQuantity: r.newQuantity,
        quantityDelta: r.quantityDelta,
        reason: r.reason,
        note: r.note,
        adminEmail: r.adminEmail,
        adminUid: r.adminUid,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  } catch (err) {
    if (isMissingRelationError(err)) {
      return { history: [], tableReady: false };
    }
    throw err;
  }
}

export async function adminUpdateProductStatus(
  productId: string,
  status: ProductStatus
): Promise<{ id: string; status: ProductStatus }> {
  if (!['active', 'draft', 'out_of_stock'].includes(status)) {
    throw new HttpError(400, 'Invalid product status.');
  }
  const [updated] = await db
    .update(products)
    .set({ status, updatedAt: new Date() })
    .where(eq(products.id, productId))
    .returning({ id: products.id, status: products.status });
  if (!updated) {
    throw new HttpError(404, 'Product not found.');
  }
  return { id: updated.id, status: updated.status as ProductStatus };
}

export interface ManualOrderPayload {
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
  items: {
    variantId: number;
    quantity: number;
  }[];
}

export async function adminCreateManualOrder(
  payload: ManualOrderPayload,
  admin: { uid: string; email: string }
): Promise<Order> {
  await ensureStoreSeeded();

  const status: OrderStatus = payload.status && VALID_ORDER_STATUSES.has(payload.status)
    ? payload.status
    : 'enquiry';
  const paymentMethod: OrderPaymentMethod =
    payload.paymentMethod && VALID_PAYMENT_METHODS.has(payload.paymentMethod)
      ? payload.paymentMethod
      : 'cod';
  const paymentStatus: PaymentStatus =
    payload.paymentStatus && VALID_PAYMENT_STATUSES.has(payload.paymentStatus)
      ? payload.paymentStatus
      : paymentMethod === 'cod'
      ? 'pending'
      : 'pending_verification';

  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    throw new HttpError(400, 'Please add at least one product variant to record an order.');
  }

  const name = (payload.customerName ?? '').trim();
  const phone = normalizeIndianPhone(payload.phone ?? '');
  if (name.length < 2) {
    throw new HttpError(400, 'Customer name is required.');
  }
  if (phone.length < 10) {
    throw new HttpError(400, 'A valid 10-digit customer mobile number is required.');
  }

  const shouldDeductStock = STOCK_DEDUCTING_ORDER_STATUSES.has(status);

  return db.transaction(async (tx) => {
    const reservedMap = await getActiveReservedByVariant(tx);
    const resolvedLines: {
      productId: string;
      variantId: number;
      productName: string;
      size: string;
      colorName: string;
      colorHex: string;
      unitPrice: number;
      quantity: number;
      lineTotal: number;
      previousStock: number;
    }[] = [];

    let subtotal = 0;
    let totalUnits = 0;

    for (const reqItem of payload.items) {
      const variantId = Number(reqItem.variantId);
      const qty = Math.floor(Number(reqItem.quantity) || 0);
      if (!Number.isInteger(variantId) || variantId <= 0 || qty <= 0) {
        throw new HttpError(400, 'Each order item requires a valid variant and quantity >= 1.');
      }

      const [variant] = await tx
        .select()
        .from(productVariants)
        .where(eq(productVariants.id, variantId))
        .for('update');
      if (!variant) {
        throw new HttpError(404, `Variant #${variantId} not found.`);
      }

      const [prod] = await tx
        .select()
        .from(products)
        .where(eq(products.id, variant.productId))
        .limit(1);
      if (!prod) {
        throw new HttpError(404, `Product for variant #${variantId} not found.`);
      }

      if (shouldDeductStock) {
        const reserved = reservedMap[variant.id] ?? 0;
        const available = variant.stockQuantity - reserved;
        if (available < qty) {
          throw new HttpError(
            409,
            `Insufficient stock for ${prod.name} (${variant.size}, ${variant.colorName}): ${Math.max(0, available)} available, ${qty} needed.`
          );
        }
      }

      const unitPrice =
        variant.priceOverride && variant.priceOverride > 0
          ? variant.priceOverride
          : prod.salePrice;
      const lineTotal = unitPrice * qty;
      subtotal += lineTotal;
      totalUnits += qty;

      resolvedLines.push({
        productId: prod.id,
        variantId: variant.id,
        productName: prod.name,
        size: variant.size,
        colorName: variant.colorName,
        colorHex: variant.colorHex,
        unitPrice,
        quantity: qty,
        lineTotal,
        previousStock: variant.stockQuantity,
      });
    }

    const discountAmount = Math.max(0, Math.min(subtotal, Math.round(Number(payload.discountAmount) || 0)));
    const shippingFee = Math.max(0, Math.round(Number(payload.shippingFee) || 0));
    const grandTotal = Math.max(0, subtotal - discountAmount + shippingFee);

    const orderId = crypto.randomUUID();
    const orderCode = generateOrderCode();

    const [insertedOrder] = await tx
      .insert(orders)
      .values({
        id: orderId,
        orderCode,
        isGuest: true,
        customerName: name.slice(0, 120),
        phone,
        address: (payload.address ?? 'WhatsApp Order').trim().slice(0, 400) || 'WhatsApp Order',
        city: (payload.city ?? '').trim().slice(0, 100) || 'Tiruchirappalli',
        pincode: (payload.pincode ?? '').trim().slice(0, 12) || '620001',
        notes: (payload.notes ?? '').trim().slice(0, 400),
        paymentMethod,
        paymentStatus,
        paymentReference: (payload.paymentReference ?? '').trim().slice(0, 120),
        status,
        discountAmount,
        itemCount: totalUnits,
        subtotal,
        shippingFee,
        taxAmount: 0,
        grandTotal,
        adminNote: (payload.adminNote ?? 'Manually recorded WhatsApp order').trim().slice(0, 500),
        stockDeducted: shouldDeductStock,
        paidAt: paymentStatus === 'paid' ? new Date() : null,
      })
      .returning();

    const insertedItems = await tx
      .insert(orderItems)
      .values(
        resolvedLines.map((l) => ({
          orderId,
          productId: l.productId,
          variantId: l.variantId,
          productName: l.productName,
          size: l.size,
          colorName: l.colorName,
          colorHex: l.colorHex,
          unitPrice: l.unitPrice,
          quantity: l.quantity,
          lineTotal: l.lineTotal,
        }))
      )
      .returning();

    if (shouldDeductStock) {
      for (const line of resolvedLines) {
        const nextQty = Math.max(0, line.previousStock - line.quantity);
        await tx
          .update(productVariants)
          .set({
            stockQuantity: nextQty,
            updatedAt: new Date(),
          })
          .where(eq(productVariants.id, line.variantId));

        await tryRecordStockAdjustmentTx(tx, {
          productId: line.productId,
          variantId: line.variantId,
          size: line.size,
          colorName: line.colorName,
          previousQuantity: line.previousStock,
          newQuantity: nextQty,
          reason: 'Manual correction',
          note: `WhatsApp order ${orderCode} confirmed`,
          adminUid: admin.uid,
          adminEmail: admin.email,
        });
      }
    }

    return mapOrder(insertedOrder, insertedItems);
  });
}
