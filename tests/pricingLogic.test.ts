import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCouponDiscount } from '../src/services/pricingLogic';

const baseCoupon = {
  code: 'SHINE10',
  discountType: 'percent' as const,
  discountValue: 10,
  minOrderAmount: 0,
  maxDiscountAmount: null,
  usageLimit: null,
  usedCount: 0,
  startsAt: null,
  expiresAt: null,
  isActive: true,
};

const now = new Date('2026-12-28T10:00:00.000Z');

test('calculates percentage coupon discount', () => {
  const result = evaluateCouponDiscount(baseCoupon, 2000, now);
  assert.equal(result.valid, true);
  assert.equal(result.discountAmount, 200);
});

test('respects maximum discount cap', () => {
  const result = evaluateCouponDiscount({ ...baseCoupon, maxDiscountAmount: 150 }, 2000, now);
  assert.equal(result.discountAmount, 150);
});

test('rejects inactive, not-yet-active, and expired coupons', () => {
  assert.equal(evaluateCouponDiscount({ ...baseCoupon, isActive: false }, 1000, now).valid, false);
  assert.equal(evaluateCouponDiscount({ ...baseCoupon, startsAt: '2027-01-01T00:00:00Z' }, 1000, now).valid, false);
  assert.equal(evaluateCouponDiscount({ ...baseCoupon, expiresAt: '2026-12-01T00:00:00Z' }, 1000, now).valid, false);
});

test('rejects coupons below minimum order and at usage limit', () => {
  assert.equal(evaluateCouponDiscount({ ...baseCoupon, minOrderAmount: 1500 }, 1000, now).valid, false);
  assert.equal(evaluateCouponDiscount({ ...baseCoupon, usageLimit: 5, usedCount: 5 }, 1000, now).valid, false);
});

test('flat discount never exceeds subtotal', () => {
  const result = evaluateCouponDiscount({ ...baseCoupon, discountType: 'flat', discountValue: 900 }, 500, now);
  assert.equal(result.valid, true);
  assert.equal(result.discountAmount, 500);
});
