import type { CartItem, Coupon, Product } from '../types/store';

export const FREE_SHIPPING_THRESHOLD_INR = 999;
export const STANDARD_SHIPPING_FEE_INR = 79;

export function calculateDiscountPercent(sellingPrice: number, originalPrice: number): number {
  if (originalPrice <= 0 || sellingPrice <= 0 || sellingPrice >= originalPrice) {
    return 0;
  }
  return Math.round(((originalPrice - sellingPrice) / originalPrice) * 100);
}

export function formatINR(amount: number): string {
  const safe = Math.max(0, Math.round(amount));
  return `₹${safe.toLocaleString('en-IN')}`;
}

export function evaluateCouponDiscount(
  coupon: Pick<
    Coupon,
    | 'code'
    | 'discountType'
    | 'discountValue'
    | 'minOrderAmount'
    | 'maxDiscountAmount'
    | 'usageLimit'
    | 'usedCount'
    | 'startsAt'
    | 'expiresAt'
    | 'isActive'
  >,
  subtotal: number,
  now: Date = new Date()
): { valid: boolean; discountAmount: number; reason?: string } {
  if (!coupon.isActive) {
    return { valid: false, discountAmount: 0, reason: 'This coupon is currently inactive.' };
  }
  if (coupon.startsAt && now < new Date(coupon.startsAt)) {
    return { valid: false, discountAmount: 0, reason: 'This coupon is not active yet.' };
  }
  if (coupon.expiresAt && now > new Date(coupon.expiresAt)) {
    return { valid: false, discountAmount: 0, reason: 'This coupon has expired.' };
  }
  if (
    coupon.usageLimit !== null &&
    coupon.usageLimit !== undefined &&
    coupon.usedCount >= coupon.usageLimit
  ) {
    return { valid: false, discountAmount: 0, reason: 'This coupon has reached its usage limit.' };
  }
  if (subtotal < coupon.minOrderAmount) {
    return {
      valid: false,
      discountAmount: 0,
      reason: `Minimum order of ${formatINR(coupon.minOrderAmount)} required for ${coupon.code}.`,
    };
  }

  let discount = 0;
  if (coupon.discountType === 'percent') {
    discount = Math.round((subtotal * coupon.discountValue) / 100);
    if (coupon.maxDiscountAmount && coupon.maxDiscountAmount > 0) {
      discount = Math.min(discount, coupon.maxDiscountAmount);
    }
  } else {
    discount = coupon.discountValue;
  }

  discount = Math.max(0, Math.min(discount, subtotal));
  return { valid: true, discountAmount: discount };
}

export interface CartTotalsOptions {
  freeShippingThreshold?: number;
  flatShippingFee?: number;
  taxEnabled?: boolean;
  taxRatePercent?: number;
  coupon?: Coupon | null;
}

export interface CartTotals {
  subtotal: number;
  totalItems: number;
  totalSavings: number;
  discountAmount: number;
  appliedCouponCode: string | null;
  couponError: string | null;
  discountedSubtotal: number;
  qualifiesForFreeShipping: boolean;
  shippingFee: number;
  amountToFreeShipping: number;
  taxAmount: number;
  taxRatePercent: number;
  grandTotal: number;
}

export function getUnitPriceForCartItem(product: Product, item: CartItem): number {
  if (product.variants && product.variants.length > 0) {
    const matched = product.variants.find(
      (v) =>
        v.size === item.size &&
        v.colorName.toLowerCase() === item.colorName.toLowerCase()
    );
    if (matched && matched.priceOverride !== null && matched.priceOverride > 0) {
      return matched.priceOverride;
    }
  }
  return product.sellingPrice;
}

export function calculateCartTotals(
  items: CartItem[],
  productsById: Record<string, Product | undefined>,
  freeShippingThresholdOrOptions: number | CartTotalsOptions = FREE_SHIPPING_THRESHOLD_INR
): CartTotals {
  const options: CartTotalsOptions =
    typeof freeShippingThresholdOrOptions === 'number'
      ? { freeShippingThreshold: freeShippingThresholdOrOptions }
      : freeShippingThresholdOrOptions;

  const freeShippingThreshold =
    options.freeShippingThreshold ?? FREE_SHIPPING_THRESHOLD_INR;
  const flatShippingFee = options.flatShippingFee ?? STANDARD_SHIPPING_FEE_INR;
  const taxRatePercent =
    options.taxEnabled && options.taxRatePercent && options.taxRatePercent > 0
      ? options.taxRatePercent
      : 0;

  let subtotal = 0;
  let totalItems = 0;
  let totalSavings = 0;

  for (const item of items) {
    const product = productsById[item.productId];
    if (!product || item.quantity <= 0) continue;

    const unitPrice = getUnitPriceForCartItem(product, item);
    subtotal += unitPrice * item.quantity;
    totalItems += item.quantity;

    if (product.originalPrice > unitPrice) {
      totalSavings += (product.originalPrice - unitPrice) * item.quantity;
    }
  }

  let discountAmount = 0;
  let appliedCouponCode: string | null = null;
  let couponError: string | null = null;

  if (options.coupon && totalItems > 0) {
    const evalResult = evaluateCouponDiscount(options.coupon, subtotal);
    if (evalResult.valid) {
      discountAmount = evalResult.discountAmount;
      appliedCouponCode = options.coupon.code;
    } else {
      couponError = evalResult.reason ?? 'Coupon is not applicable.';
    }
  }

  const discountedSubtotal = Math.max(0, subtotal - discountAmount);
  const qualifiesForFreeShipping =
    totalItems === 0 || discountedSubtotal >= freeShippingThreshold;
  const shippingFee =
    totalItems === 0 || qualifiesForFreeShipping ? 0 : flatShippingFee;
  const amountToFreeShipping =
    totalItems === 0
      ? freeShippingThreshold
      : Math.max(0, freeShippingThreshold - discountedSubtotal);

  const taxAmount =
    totalItems > 0 && taxRatePercent > 0
      ? Math.round((discountedSubtotal * taxRatePercent) / 100)
      : 0;

  return {
    subtotal,
    totalItems,
    totalSavings: totalSavings + discountAmount,
    discountAmount,
    appliedCouponCode,
    couponError,
    discountedSubtotal,
    qualifiesForFreeShipping,
    shippingFee,
    amountToFreeShipping,
    taxAmount,
    taxRatePercent,
    grandTotal: discountedSubtotal + shippingFee + taxAmount,
  };
}
