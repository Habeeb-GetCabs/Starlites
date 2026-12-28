import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getInitialPaymentStatusForMethod,
  normalizeIndianPhone,
  validateCheckoutInput,
} from '../src/services/orderLogic';

const validInput = {
  customerName: 'Nandhini',
  phone: '9876543210',
  address: '12 Example Street',
  city: 'Coimbatore',
  pincode: '641001',
  notes: '',
  paymentMethod: 'upi_qr' as const,
  itemCount: 2,
};

test('manual payment methods require verification', () => {
  for (const method of ['upi_qr', 'upi_id', 'bank_transfer', 'upi_manual'] as const) {
    assert.equal(getInitialPaymentStatusForMethod(method), 'pending_verification');
  }
});

test('COD and Razorpay start pending', () => {
  assert.equal(getInitialPaymentStatusForMethod('cod'), 'pending');
  assert.equal(getInitialPaymentStatusForMethod('razorpay'), 'pending');
});

test('normalizes Indian phone numbers with or without country code', () => {
  assert.equal(normalizeIndianPhone('+91 98765 43210'), '9876543210');
  assert.equal(normalizeIndianPhone('98765-43210'), '9876543210');
});

test('accepts a valid checkout form', () => {
  assert.deepEqual(validateCheckoutInput(validInput), { valid: true });
});

test('rejects an empty cart and invalid mobile number', () => {
  assert.equal(validateCheckoutInput({ ...validInput, itemCount: 0 }).valid, false);
  assert.equal(validateCheckoutInput({ ...validInput, phone: '12345' }).valid, false);
});

test('rejects oversized orders and overlong delivery notes', () => {
  assert.equal(validateCheckoutInput({ ...validInput, itemCount: 31 }).valid, false);
  assert.equal(validateCheckoutInput({ ...validInput, notes: 'x'.repeat(401) }).valid, false);
});
