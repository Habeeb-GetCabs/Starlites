import crypto from 'node:crypto';

export interface RazorpayConfigStatus {
  configured: boolean;
  keyId: string | null;
  webhookSecretConfigured: boolean;
}

export function getRazorpayConfigStatus(): RazorpayConfigStatus {
  const keyId = process.env['RAZORPAY_KEY_ID']?.trim() || '';
  const keySecret = process.env['RAZORPAY_KEY_SECRET']?.trim() || '';
  const webhookSecret = process.env['RAZORPAY_WEBHOOK_SECRET']?.trim() || '';
  return {
    configured: Boolean(keyId && keySecret),
    keyId: keyId || null,
    webhookSecretConfigured: Boolean(webhookSecret),
  };
}

export interface CreateRazorpayOrderParams {
  amountInRupees: number;
  receipt: string;
  notes?: Record<string, string>;
}

export interface RazorpayOrderResponse {
  id: string;
  entity: string;
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string;
  status: string;
}

export async function createRazorpayOrderOnServer(
  params: CreateRazorpayOrderParams
): Promise<RazorpayOrderResponse> {
  const keyId = process.env['RAZORPAY_KEY_ID']?.trim();
  const keySecret = process.env['RAZORPAY_KEY_SECRET']?.trim();

  if (!keyId || !keySecret) {
    throw new Error('Razorpay payment keys are not configured on the server.');
  }

  const amountPaise = Math.max(100, Math.round(params.amountInRupees * 100));
  const authToken = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${authToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: 'INR',
      receipt: params.receipt.slice(0, 40),
      payment_capture: 1,
      notes: params.notes ?? {},
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    console.error('Razorpay order creation failed:', response.status, errText);
    throw new Error('Unable to initialize Razorpay payment order right now.');
  }

  return (await response.json()) as RazorpayOrderResponse;
}

function timingSafeHexEquals(expectedHex: string, receivedHex: string): boolean {
  const normalizedExpected = expectedHex.trim().toLowerCase();
  const normalizedReceived = receivedHex.trim().toLowerCase();
  if (
    !normalizedExpected ||
    !normalizedReceived ||
    normalizedExpected.length !== normalizedReceived.length
  ) {
    return false;
  }
  const a = Buffer.from(normalizedExpected, 'utf8');
  const b = Buffer.from(normalizedReceived, 'utf8');
  return crypto.timingSafeEqual(a, b);
}

export function verifyRazorpayCheckoutSignature(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  keySecret?: string;
}): boolean {
  const secret = (params.keySecret ?? process.env['RAZORPAY_KEY_SECRET'] ?? '').trim();
  if (!secret || !params.razorpayOrderId || !params.razorpayPaymentId || !params.razorpaySignature) {
    return false;
  }
  const payload = `${params.razorpayOrderId}|${params.razorpayPaymentId}`;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return timingSafeHexEquals(expected, params.razorpaySignature);
}

export function verifyRazorpayWebhookSignature(params: {
  rawBody: string | Buffer;
  signatureHeader: string;
  webhookSecret?: string;
}): boolean {
  const secret = (params.webhookSecret ?? process.env['RAZORPAY_WEBHOOK_SECRET'] ?? '').trim();
  if (!secret || !params.signatureHeader) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', secret)
    .update(params.rawBody)
    .digest('hex');
  return timingSafeHexEquals(expected, params.signatureHeader);
}
