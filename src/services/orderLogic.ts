import type {
  OrderItem,
  OrderPaymentMethod,
  OrderStatus,
  PaymentStatus,
  StoreSettings,
} from '../types/store';

export interface CheckoutFormInput {
  customerName: string;
  phone: string;
  address: string;
  city: string;
  pincode: string;
  notes: string;
  paymentReference?: string;
  paymentMethod: OrderPaymentMethod;
  itemCount: number;
}

export interface CheckoutValidationResult {
  valid: boolean;
  error?: string;
}

export interface ConfigurablePaymentOption {
  id: Exclude<OrderPaymentMethod, 'upi_manual'>;
  label: string;
  shortDescription: string;
  requiresManualVerification: boolean;
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  enquiry: 'Enquiry',
  pending: 'Pending Confirmation',
  confirmed: 'Confirmed',
  processing: 'Processing',
  packed: 'Packed',
  shipped: 'Dispatched',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pending: 'Pending',
  pending_verification: 'Pending Verification',
  paid: 'Paid',
  failed: 'Failed',
  refunded: 'Refunded',
  cancelled: 'Cancelled',
};

export const PAYMENT_METHOD_LABELS: Record<OrderPaymentMethod, string> = {
  upi_qr: 'Manual UPI QR',
  upi_id: 'UPI ID Payment',
  bank_transfer: 'Manual Bank Transfer',
  cod: 'Cash on Delivery (COD)',
  razorpay: 'Razorpay Online',
  upi_manual: 'Manual UPI',
};

export function isManualVerificationPaymentMethod(method: OrderPaymentMethod): boolean {
  return (
    method === 'upi_qr' ||
    method === 'upi_id' ||
    method === 'bank_transfer' ||
    method === 'upi_manual'
  );
}

export function getInitialPaymentStatusForMethod(method: OrderPaymentMethod): PaymentStatus {
  return isManualVerificationPaymentMethod(method) ? 'pending_verification' : 'pending';
}

export function getEnabledPaymentMethods(settings?: Partial<StoreSettings>): ConfigurablePaymentOption[] {
  const options: ConfigurablePaymentOption[] = [];

  if (settings?.upiQrEnabled !== false) {
    options.push({
      id: 'upi_qr',
      label: 'Manual UPI QR',
      shortDescription: 'Scan store UPI QR & pay; verified by store team.',
      requiresManualVerification: true,
    });
  }

  if (settings?.upiIdEnabled !== false) {
    options.push({
      id: 'upi_id',
      label: 'UPI ID Payment',
      shortDescription: 'Transfer to store UPI ID; verified by store team.',
      requiresManualVerification: true,
    });
  }

  if (settings?.bankTransferEnabled !== false) {
    options.push({
      id: 'bank_transfer',
      label: 'Bank Transfer (NEFT / IMPS)',
      shortDescription: 'Transfer to store bank account; verified by store team.',
      requiresManualVerification: true,
    });
  }

  if (settings?.codEnabled !== false) {
    options.push({
      id: 'cod',
      label: 'Cash on Delivery',
      shortDescription: 'Pay in cash or UPI at your doorstep.',
      requiresManualVerification: false,
    });
  }

  if (settings?.razorpayEnabled !== false) {
    options.push({
      id: 'razorpay',
      label: 'Razorpay Online',
      shortDescription:
        settings?.razorpayConfigured === false
          ? 'UPI, Cards & NetBanking (awaiting merchant keys).'
          : 'Instant UPI, Cards, NetBanking & Wallets.',
      requiresManualVerification: false,
    });
  }

  return options;
}

export function generateOrderCode(now: Date = new Date()): string {
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const rand = Math.random()
    .toString(36)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4)
    .padEnd(4, '7');
  return `SL-${yy}${mm}${dd}-${rand}`;
}

export function normalizeIndianPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits.slice(0, 15);
}

export function formatWhatsAppPhone(raw: string, fallback = '918807732182'): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return fallback;
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export function validateCheckoutInput(input: CheckoutFormInput): CheckoutValidationResult {
  if (input.itemCount <= 0) {
    return { valid: false, error: 'Your shopping bag is empty.' };
  }
  if (input.itemCount > 30) {
    return { valid: false, error: 'A maximum of 30 items can be placed in a single online order.' };
  }

  const name = input.customerName.trim();
  if (name.length < 2 || name.length > 120) {
    return { valid: false, error: 'Please enter a valid full name (at least 2 characters).' };
  }

  const digits = normalizeIndianPhone(input.phone);
  if (digits.length < 10) {
    return { valid: false, error: 'Please enter a valid 10-digit mobile number for order updates.' };
  }

  const address = input.address.trim();
  if (address.length < 5 || address.length > 400) {
    return { valid: false, error: 'Please enter your complete street/door delivery address.' };
  }

  const city = input.city.trim();
  if (city.length < 2 || city.length > 100) {
    return { valid: false, error: 'Please enter your city and state.' };
  }

  const pincode = input.pincode.trim();
  if (pincode.length < 4 || pincode.length > 12) {
    return { valid: false, error: 'Please enter a valid delivery PIN code.' };
  }

  if (input.notes.trim().length > 400) {
    return { valid: false, error: 'Delivery notes must be 400 characters or fewer.' };
  }

  if ((input.paymentReference ?? '').trim().length > 120) {
    return { valid: false, error: 'Payment reference must be 120 characters or fewer.' };
  }

  return { valid: true };
}

export function canCustomerCancelOrder(status: OrderStatus): boolean {
  return status === 'pending' || status === 'enquiry';
}

export interface WhatsAppBookingLine {
  productName: string;
  productId?: string;
  variantId?: number | null;
  size: string;
  colorName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export function buildWhatsAppBookingMessage(params: {
  storeName?: string;
  customerName: string;
  phone: string;
  address: string;
  city: string;
  pincode: string;
  notes?: string;
  preferredPayment?: OrderPaymentMethod;
  couponCode?: string;
  discountAmount?: number;
  subtotal: number;
  estimatedShipping: number;
  estimatedTax?: number;
  estimatedTotal: number;
  items: WhatsAppBookingLine[];
}): string {
  const storeTitle = params.storeName?.trim() || 'STARLITES CLOTHING';
  const itemLines = params.items.map((item, idx) => {
    const variantRef = item.variantId ? ` [Variant #${item.variantId}]` : '';
    return [
      `${idx + 1}. ${item.productName}${variantRef}`,
      `   Size: ${item.size} | Colour: ${item.colorName} | Qty: ${item.quantity}`,
      `   Unit Price: ₹${item.unitPrice.toLocaleString('en-IN')} | Line Total: ₹${item.lineTotal.toLocaleString('en-IN')}`,
    ].join('\n');
  });

  const lines = [
    `*${storeTitle} — ORDER REQUEST*`,
    ``,
    `*Customer Details:*`,
    `Name: ${params.customerName.trim()}`,
    `Mobile: ${params.phone.trim()}`,
    `Address: ${params.address.trim()}`,
    `City: ${params.city.trim()}`,
    `PIN Code: ${params.pincode.trim()}`,
    ``,
    `*Selected Items:*`,
    ...itemLines,
    ``,
    `*Price Summary (Estimate):*`,
    `Subtotal: ₹${params.subtotal.toLocaleString('en-IN')}`,
  ];

  if (params.discountAmount && params.discountAmount > 0) {
    lines.push(
      `Coupon (${params.couponCode || 'Applied'}): -₹${params.discountAmount.toLocaleString('en-IN')}`
    );
  }

  lines.push(
    `Estimated Shipping: ${params.estimatedShipping === 0 ? 'FREE' : `₹${params.estimatedShipping.toLocaleString('en-IN')}`}`
  );

  if (params.estimatedTax && params.estimatedTax > 0) {
    lines.push(`Estimated Tax: ₹${params.estimatedTax.toLocaleString('en-IN')}`);
  }

  lines.push(`*Estimated Total: ₹${params.estimatedTotal.toLocaleString('en-IN')}*`);

  if (params.preferredPayment) {
    lines.push(
      `Preferred Payment: ${PAYMENT_METHOD_LABELS[params.preferredPayment] ?? params.preferredPayment}`
    );
  }

  if (params.notes && params.notes.trim()) {
    lines.push(``, `*Special Instructions:*`, params.notes.trim());
  }

  lines.push(
    ``,
    `Please confirm product availability, final delivery charges and order acceptance before payment.`
  );

  return lines.join('\n');
}

export function buildWhatsAppBookingUrl(params: {
  whatsappNumber?: string;
  storeName?: string;
  customerName: string;
  phone: string;
  address: string;
  city: string;
  pincode: string;
  notes?: string;
  preferredPayment?: OrderPaymentMethod;
  couponCode?: string;
  discountAmount?: number;
  subtotal: number;
  estimatedShipping: number;
  estimatedTax?: number;
  estimatedTotal: number;
  items: WhatsAppBookingLine[];
}): string {
  const targetNumber = formatWhatsAppPhone(params.whatsappNumber ?? '918807732182');
  const message = buildWhatsAppBookingMessage(params);
  return `https://wa.me/${targetNumber}?text=${encodeURIComponent(message)}`;
}

export function buildProductEnquiryWhatsAppUrl(params: {
  whatsappNumber?: string;
  storeName?: string;
  productName: string;
  variantId?: number;
  size?: string | null;
  colorName?: string;
  unitPrice: number;
}): string {
  const targetNumber = formatWhatsAppPhone(params.whatsappNumber ?? '918807732182');
  const storeTitle = params.storeName?.trim() || 'STARLITES CLOTHING';
  const details = [
    `Hello ${storeTitle}! I would like to check availability for:`,
    `*${params.productName}*${params.variantId ? ` [Variant #${params.variantId}]` : ''}`,
    params.size ? `Size: ${params.size}` : null,
    params.colorName ? `Colour: ${params.colorName}` : null,
    `Listed Price: ₹${params.unitPrice.toLocaleString('en-IN')}`,
    ``,
    `Please confirm product availability, final delivery charges and order acceptance before payment.`,
  ].filter(Boolean);
  return `https://wa.me/${targetNumber}?text=${encodeURIComponent(details.join('\n'))}`;
}

export function buildOrderWhatsAppUrl(params: {
  whatsappNumber?: string;
  storeName?: string;
  orderCode: string;
  customerName: string;
  phone: string;
  address: string;
  city: string;
  pincode: string;
  paymentMethod: OrderPaymentMethod;
  paymentStatus?: PaymentStatus;
  grandTotal: number;
  courierName?: string;
  trackingNumber?: string;
  items: Pick<OrderItem, 'productName' | 'size' | 'colorName' | 'quantity' | 'lineTotal'>[];
}): string {
  const targetNumber = formatWhatsAppPhone(params.whatsappNumber ?? '918807732182');
  const storeTitle = params.storeName?.trim() || 'STARLITES CLOTHING';

  const methodTitle = PAYMENT_METHOD_LABELS[params.paymentMethod] ?? params.paymentMethod;
  const statusTitle = params.paymentStatus
    ? PAYMENT_STATUS_LABELS[params.paymentStatus] ?? params.paymentStatus
    : 'Pending';
  const paymentLabel = `${methodTitle} (${statusTitle})`;

  const itemLines = params.items
    .map(
      (item, idx) =>
        `${idx + 1}. ${item.productName} (${item.size}, ${item.colorName}) x${item.quantity} - ₹${item.lineTotal.toLocaleString('en-IN')}`
    )
    .join('\n');

  const lines = [
    `Hello ${storeTitle}!`,
    `Order Reference: *${params.orderCode}*`,
    ``,
    `*Items:*`,
    itemLines,
    ``,
    `*Total:* ₹${params.grandTotal.toLocaleString('en-IN')}`,
    `*Payment:* ${paymentLabel}`,
    `*Customer:* ${params.customerName} (${params.phone})`,
    `*Delivery:* ${params.address}, ${params.city} - ${params.pincode}`,
  ];

  if (params.courierName || params.trackingNumber) {
    lines.push(
      `*Tracking:* ${[params.courierName, params.trackingNumber].filter(Boolean).join(' · ')}`
    );
  }

  return `https://wa.me/${targetNumber}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildCustomerTrackingWhatsAppUrl(params: {
  customerPhone: string;
  storeName?: string;
  orderCode: string;
  customerName: string;
  status: OrderStatus;
  courierName?: string;
  trackingNumber?: string;
  trackingUrl?: string;
}): string {
  const customerDigits = formatWhatsAppPhone(params.customerPhone, '');
  const storeTitle = params.storeName?.trim() || 'STARLITES CLOTHING';
  const statusLabel = ORDER_STATUS_LABELS[params.status] ?? params.status;

  const lines = [
    `Hi ${params.customerName}, thank you for shopping with *${storeTitle}*!`,
    `Your order *${params.orderCode}* is currently *${statusLabel}*.`,
  ];

  if (params.courierName || params.trackingNumber) {
    lines.push(
      `Courier: ${params.courierName || 'Dispatch Partner'} · Tracking ID: *${params.trackingNumber || 'Pending'}*`
    );
  }
  if (params.trackingUrl) {
    lines.push(`Track here: ${params.trackingUrl}`);
  }

  const base = customerDigits ? `https://wa.me/${customerDigits}` : 'https://wa.me/918807732182';
  return `${base}?text=${encodeURIComponent(lines.join('\n'))}`;
}
