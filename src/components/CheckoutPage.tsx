import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  LogIn,
  MessageCircle,
  PackageCheck,
  QrCode,
  ShieldAlert,
  Smartphone,
  Tag,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { resolveMediaUrl } from '../services/apiConfig';
import {
  cancelRazorpayCheckout,
  prepareCheckout,
  validateCouponCode,
  verifyRazorpayPayment,
} from '../services/apiClient';
import {
  formatAuthErrorMessage,
  signInWithGoogle,
  type AuthSessionState,
} from '../services/authService';
import { getPrimaryImage } from '../services/catalogLogic';
import {
  buildOrderWhatsAppUrl,
  getEnabledPaymentMethods,
  isManualVerificationPaymentMethod,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  validateCheckoutInput,
} from '../services/orderLogic';
import {
  calculateCartTotals,
  formatINR,
  FREE_SHIPPING_THRESHOLD_INR,
  getUnitPriceForCartItem,
  STANDARD_SHIPPING_FEE_INR,
} from '../services/pricingLogic';
import type {
  AppRoute,
  CartItem,
  Coupon,
  Order,
  OrderPaymentMethod,
  PaymentStatus,
  Product,
  StoreSettings,
} from '../types/store';
import { ResolvedImage } from './ResolvedImage';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
    };
  }
}

async function ensureRazorpayScriptLoaded(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (window.Razorpay) return;

  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Unable to load Razorpay Checkout.')), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Unable to load Razorpay Checkout.'));
    document.head.appendChild(script);
  });
}

interface CheckoutPageProps {
  items: CartItem[];
  productsById: Record<string, Product | undefined>;
  authState: AuthSessionState;
  settings?: StoreSettings;
  onClearCart: () => void;
  onRefreshStorefront?: () => void;
  onNavigate: (route: AppRoute) => void;
}

export const CheckoutPage: React.FC<CheckoutPageProps> = ({
  items,
  productsById,
  authState,
  settings,
  onClearCart,
  onRefreshStorefront,
  onNavigate,
}) => {
  const enabledPaymentMethods = useMemo(
    () => getEnabledPaymentMethods(settings),
    [settings]
  );

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('Tiruchirappalli, Tamil Nadu');
  const [pincode, setPincode] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<OrderPaymentMethod>(
    () => enabledPaymentMethods[0]?.id ?? 'cod'
  );

  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [couponFeedback, setCouponFeedback] = useState<{ type: 'error' | 'ok'; text: string } | null>(
    null
  );
  const [applyingCoupon, setApplyingCoupon] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<Order | null>(null);

  useEffect(() => {
    if (enabledPaymentMethods.length === 0) return;
    if (!enabledPaymentMethods.some((opt) => opt.id === paymentMethod)) {
      setPaymentMethod(enabledPaymentMethods[0].id);
    }
  }, [enabledPaymentMethods, paymentMethod]);

  const handleCopyText = async (key: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Ignore clipboard permission denials
    }
  };

  useEffect(() => {
    const profile = authState.profile;
    const user = authState.user;
    if (!user && !profile) return;

    setFullName((prev) => prev || profile?.displayName || user?.displayName || '');
    setPhone((prev) => prev || profile?.phone || '');
    setAddress((prev) => prev || profile?.defaultAddress || '');
    setCity((prev) => prev || profile?.defaultCity || 'Tiruchirappalli, Tamil Nadu');
    setPincode((prev) => prev || profile?.defaultPincode || '');
  }, [authState.profile, authState.user]);

  const totals = calculateCartTotals(items, productsById, {
    freeShippingThreshold: settings?.freeShippingThreshold ?? FREE_SHIPPING_THRESHOLD_INR,
    flatShippingFee: settings?.flatShippingFee ?? STANDARD_SHIPPING_FEE_INR,
    taxEnabled: settings?.taxEnabled,
    taxRatePercent: settings?.taxRatePercent,
    coupon: appliedCoupon,
  });

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setErrorMsg('');
    try {
      await signInWithGoogle();
    } catch (err) {
      const formatted = formatAuthErrorMessage(err);
      if (formatted) {
        setErrorMsg(formatted);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleApplyCoupon = async (codeOverride?: string) => {
    const code = (codeOverride ?? couponInput).trim().toUpperCase();
    if (!code) {
      setCouponFeedback({ type: 'error', text: 'Please enter a coupon code.' });
      return;
    }
    setApplyingCoupon(true);
    setCouponFeedback(null);
    try {
      const result = await validateCouponCode(code, totals.subtotal);
      setAppliedCoupon(result.coupon);
      setCouponInput(result.coupon.code);
      setCouponFeedback({
        type: 'ok',
        text: `Coupon ${result.coupon.code} applied — you save ${formatINR(result.discountAmount)}!`,
      });
    } catch (err) {
      setAppliedCoupon(null);
      setCouponFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Invalid or expired coupon code.',
      });
    } finally {
      setApplyingCoupon(false);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (enabledPaymentMethods.length === 0) {
      setErrorMsg('No payment method is currently active. Please contact the store.');
      return;
    }

    const validation = validateCheckoutInput({
      customerName: fullName,
      phone,
      address,
      city,
      pincode,
      notes,
      paymentReference,
      paymentMethod,
      itemCount: totals.totalItems,
    });

    if (!validation.valid) {
      setErrorMsg(validation.error || 'Please check your delivery details.');
      return;
    }

    setErrorMsg('');
    setSubmitting(true);

    try {
      const prep = await prepareCheckout({
        customerName: fullName,
        phone,
        address,
        city,
        pincode,
        notes,
        paymentReference: isManualVerificationPaymentMethod(paymentMethod)
          ? paymentReference
          : undefined,
        couponCode: appliedCoupon?.code,
        paymentMethod,
        items: items.map((item) => ({
          productId: item.productId,
          size: item.size,
          colorName: item.colorName,
          quantity: item.quantity,
        })),
      });

      if (paymentMethod !== 'razorpay') {
        setPlacedOrder(prep.order);
        onClearCart();
        onRefreshStorefront?.();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        setSubmitting(false);
        return;
      }

      if (!prep.razorpay) {
        throw new Error('Razorpay payment session could not be initialized.');
      }

      await ensureRazorpayScriptLoaded();
      if (!window.Razorpay) {
        throw new Error('Razorpay Checkout failed to load. Please retry or use COD.');
      }

      const rzp = new window.Razorpay({
        key: prep.razorpay.keyId,
        amount: prep.razorpay.amountPaise,
        currency: prep.razorpay.currency,
        name: settings?.storeName || 'STARLITES CLOTHING',
        description: `Order ${prep.order.orderCode}`,
        order_id: prep.razorpay.razorpayOrderId,
        prefill: {
          name: fullName.trim(),
          contact: phone.trim(),
          email: authState.user?.email || undefined,
        },
        notes: {
          orderCode: prep.order.orderCode,
        },
        theme: {
          color: '#5A0D3F',
        },
        handler: async (response: {
          razorpay_order_id?: string;
          razorpay_payment_id?: string;
          razorpay_signature?: string;
        }) => {
          try {
            const verified = await verifyRazorpayPayment({
              razorpayOrderId: response.razorpay_order_id || prep.razorpay!.razorpayOrderId,
              razorpayPaymentId: response.razorpay_payment_id || '',
              razorpaySignature: response.razorpay_signature || '',
            });
            setPlacedOrder(verified.order);
            onClearCart();
            onRefreshStorefront?.();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } catch (verifyErr) {
            setErrorMsg(
              verifyErr instanceof Error
                ? verifyErr.message
                : 'Payment verification failed. Contact support with your order code.'
            );
          } finally {
            setSubmitting(false);
          }
        },
        modal: {
          ondismiss: async () => {
            await cancelRazorpayCheckout(prep.order.id).catch(() => undefined);
            setErrorMsg('Online payment was cancelled. Your shopping bag is still saved.');
            setSubmitting(false);
          },
        },
      });

      rzp.open();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to submit your order right now. Please check your details and try again.'
      );
      setSubmitting(false);
    }
  };

  if (placedOrder) {
    const whatsappEnabled = settings?.whatsappNotificationsEnabled !== false;
    const whatsappHref = buildOrderWhatsAppUrl({
      whatsappNumber: settings?.whatsappNumber || '918807732182',
      storeName: settings?.storeName || 'STARLITES CLOTHING',
      orderCode: placedOrder.orderCode,
      customerName: placedOrder.customerName,
      phone: placedOrder.phone,
      address: placedOrder.address,
      city: placedOrder.city,
      pincode: placedOrder.pincode,
      paymentMethod: placedOrder.paymentMethod,
      paymentStatus: placedOrder.paymentStatus,
      grandTotal: placedOrder.grandTotal,
      items: placedOrder.items || [],
    });

    return (
      <div className="mx-auto max-w-3xl px-4 sm:px-6 py-10 sm:py-14">
        <div className="rounded-3xl bg-white p-7 sm:p-10 border border-[#EFE3E9] shadow-sm">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#EEF7F1] text-[#21593A]">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#21593A]">
                {placedOrder.paymentStatus === 'paid'
                  ? 'Order Confirmed & Payment Verified'
                  : placedOrder.paymentStatus === 'pending_verification'
                  ? 'Order Placed — Payment Pending Verification'
                  : 'Order Placed Successfully'}
              </p>
              <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[#5A0D3F]">
                Thank you, {placedOrder.customerName}!
              </h1>
              <p className="mt-1 text-sm text-[#4E2A3E]">
                Your order code is{' '}
                <strong
                  data-testid="placed-order-code"
                  className="font-mono text-[#5A0D3F] bg-[#F8EEF2] px-2 py-0.5 rounded"
                >
                  {placedOrder.orderCode}
                </strong>
                . Use your order code and mobile number to track live dispatch status anytime.
              </p>
            </div>
          </div>

          {isManualVerificationPaymentMethod(placedOrder.paymentMethod) && (
            <div className="mt-6 rounded-2xl border border-[#DFB968] bg-[#FDF7E8] p-5 text-xs text-[#563B0A] space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="font-semibold text-sm">
                  Complete Your {PAYMENT_METHOD_LABELS[placedOrder.paymentMethod]} (
                  {formatINR(placedOrder.grandTotal)})
                </p>
                <span
                  data-testid="placed-payment-status"
                  className="rounded-full bg-white border border-[#DFB968] px-3 py-0.5 text-[11px] font-semibold text-[#8C5B12]"
                >
                  {PAYMENT_STATUS_LABELS[placedOrder.paymentStatus]}
                </span>
              </div>

              {placedOrder.paymentMethod === 'upi_qr' && (
                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  {settings?.upiQrImageUrl ? (
                    <img
                      src={resolveMediaUrl(settings.upiQrImageUrl)}
                      alt="Store UPI QR Code"
                      className="h-36 w-36 rounded-xl border border-[#DFB968] bg-white p-1.5 object-contain shrink-0"
                    />
                  ) : null}
                  <div className="space-y-1.5">
                    <p>
                      {settings?.upiQrImageUrl
                        ? `Scan the store QR code above and pay ${formatINR(placedOrder.grandTotal)}. Mention Order Code ${placedOrder.orderCode} in your UPI payment note.`
                        : `Tap the WhatsApp button below to receive our store UPI QR code and complete your payment of ${formatINR(placedOrder.grandTotal)}.`}
                    </p>
                    {settings?.upiId && (
                      <p>
                        Backup UPI ID: <strong className="font-mono">{settings.upiId}</strong>
                      </p>
                    )}
                  </div>
                </div>
              )}

              {placedOrder.paymentMethod === 'upi_id' && (
                <p>
                  {settings?.upiId ? (
                    <>
                      Transfer <strong>{formatINR(placedOrder.grandTotal)}</strong> to store UPI ID{' '}
                      <strong className="font-mono">{settings.upiId}</strong> with note{' '}
                      <strong>{placedOrder.orderCode}</strong>.
                    </>
                  ) : (
                    <>
                      Tap the WhatsApp button below so {settings?.storeName || 'our team'} can
                      share our official UPI ID for <strong>{formatINR(placedOrder.grandTotal)}</strong>.
                    </>
                  )}
                </p>
              )}

              {placedOrder.paymentMethod === 'bank_transfer' && (
                <div className="rounded-xl bg-white/80 border border-[#E7D4A6] p-3.5 space-y-1">
                  <p>
                    Account Name:{' '}
                    <strong>{settings?.bankAccountName || 'STARLITES CLOTHING'}</strong>
                  </p>
                  <p>
                    Bank: <strong>{settings?.bankName || 'Shared via WhatsApp'}</strong>
                    {settings?.bankBranch ? ` (${settings.bankBranch})` : ''}
                  </p>
                  {settings?.bankAccountNumber && (
                    <p className="font-mono">
                      Account No: <strong>{settings.bankAccountNumber}</strong> · IFSC:{' '}
                      <strong>{settings.bankIfscCode}</strong>
                    </p>
                  )}
                </div>
              )}

              <p className="text-[11px] font-medium">
                Important: Your order stays in <strong>Pending Verification</strong> until our store
                administrator confirms actual receipt of funds in our bank or UPI statement.
              </p>
            </div>
          )}

          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-5 border-y border-[#EFE3E9] py-5 text-sm">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5B6B]">
                Delivery Details
              </p>
              <p className="mt-1.5 font-semibold text-[#2A1121]">{placedOrder.customerName}</p>
              <p className="text-xs text-[#4E2A3E]">{placedOrder.address}</p>
              <p className="text-xs text-[#4E2A3E]">
                {placedOrder.city} – {placedOrder.pincode}
              </p>
              <p className="mt-1 text-xs text-[#4E2A3E] tabular-nums">
                Mobile: {placedOrder.phone}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5B6B]">
                Payment &amp; Totals
              </p>
              <p className="mt-1.5 text-xs text-[#4E2A3E]">
                Method:{' '}
                <strong className="text-[#2A1121]">
                  {PAYMENT_METHOD_LABELS[placedOrder.paymentMethod] ?? placedOrder.paymentMethod}
                </strong>
              </p>
              <p className="text-xs text-[#4E2A3E]">
                Payment Status:{' '}
                <strong
                  className={
                    placedOrder.paymentStatus === 'paid'
                      ? 'text-[#21593A]'
                      : placedOrder.paymentStatus === 'pending_verification'
                      ? 'text-[#8C5B12]'
                      : 'text-[#5A0D3F]'
                  }
                >
                  {PAYMENT_STATUS_LABELS[placedOrder.paymentStatus as PaymentStatus]}
                </strong>
              </p>
              {placedOrder.paymentReference && (
                <p className="text-xs text-[#4E2A3E]">
                  Reference Noted:{' '}
                  <span className="font-mono text-[#2A1121]">{placedOrder.paymentReference}</span>{' '}
                  <span className="text-[11px] text-[#7A5B6B]">(Awaiting verification)</span>
                </p>
              )}
              <p className="text-xs text-[#4E2A3E] tabular-nums">
                Subtotal: {formatINR(placedOrder.subtotal)}
                {placedOrder.discountAmount > 0 && (
                  <> · Discount: −{formatINR(placedOrder.discountAmount)}</>
                )}{' '}
                · Shipping:{' '}
                {placedOrder.shippingFee === 0 ? 'FREE' : formatINR(placedOrder.shippingFee)}
              </p>
              <p className="pt-1 text-base font-bold text-[#5A0D3F] tabular-nums">
                Grand Total: {formatINR(placedOrder.grandTotal)}
              </p>
            </div>
          </div>

          {placedOrder.items && placedOrder.items.length > 0 && (
            <div className="mt-5 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5B6B]">
                Ordered Styles
              </p>
              {placedOrder.items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between text-xs py-2 border-b border-[#F6EDF1]"
                >
                  <span className="text-[#2A1121] font-medium">
                    {item.productName} ({item.size}, {item.colorName}) × {item.quantity}
                  </span>
                  <span className="font-semibold text-[#5A0D3F] tabular-nums">
                    {formatINR(item.lineTotal)}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="mt-7 flex flex-wrap gap-3">
            {whatsappEnabled && (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full bg-[#21593A] px-6 py-3 text-xs font-semibold text-white hover:bg-[#19452D] transition-colors"
              >
                <MessageCircle className="h-4 w-4" />
                <span>Send Order on WhatsApp</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => onNavigate({ view: 'orders', orderCode: placedOrder.orderCode })}
              className="inline-flex items-center gap-2 rounded-full border border-[#5A0D3F] px-6 py-3 text-xs font-semibold text-[#5A0D3F] hover:bg-[#F8EEF2]"
            >
              <PackageCheck className="h-4 w-4" />
              <span>Track Order Status</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate({ view: 'home' })}
              className="rounded-full border border-[#E5D3DC] px-6 py-3 text-xs font-semibold text-[#4E2A3E] hover:bg-[#F8EEF2]"
            >
              Continue Shopping
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-14 text-center">
        <h1 className="font-serif text-3xl font-semibold text-[#5A0D3F]">Checkout</h1>
        <p className="mt-2 text-sm text-[#7A5B6B]">
          Your shopping bag is currently empty. Add styles to your bag before checking out.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate({ view: 'shop', category: 'all' })}
            className="rounded-full bg-[#5A0D3F] px-7 py-3 text-sm font-semibold text-white hover:bg-[#7A1554]"
          >
            Explore Collections
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ view: 'orders' })}
            className="rounded-full border border-[#5A0D3F] px-7 py-3 text-sm font-semibold text-[#5A0D3F] hover:bg-[#F8EEF2]"
          >
            Track Existing Order
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
      <button
        type="button"
        onClick={() => onNavigate({ view: 'home' })}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5A0D3F] hover:underline mb-5"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Back to Storefront</span>
      </button>

      {/* Account Choice Banner */}
      <div className="mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-[#EFE3E9] bg-white px-5 py-4">
        {authState.user ? (
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EEF7F1] text-[#21593A]">
              <UserCheck className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#2A1121]">
                Signed in as {authState.user.displayName || authState.user.email}
              </p>
              <p className="text-[11px] text-[#7A5B6B]">
                This order will be saved to your account so you can view &amp; track it anytime.
              </p>
            </div>
          </div>
        ) : (
          <>
            <div>
              <p className="text-xs font-semibold text-[#5A0D3F]">
                Express Guest Checkout Enabled — Buy directly without login
              </p>
              <p className="mt-0.5 text-[11px] text-[#7A5B6B]">
                Sign in with Google to save your address and order history, or continue as a guest.
              </p>
            </div>
            <button
              type="button"
              disabled={signingIn}
              onClick={handleGoogleSignIn}
              className="inline-flex shrink-0 items-center gap-2 rounded-full border border-[#5A0D3F] bg-[#F8EEF2] px-4 py-2 text-xs font-semibold text-[#5A0D3F] hover:bg-[#5A0D3F] hover:text-white transition-colors"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>{signingIn ? 'Signing in...' : 'Sign in with Google (Optional)'}</span>
            </button>
          </>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Shipping & Payment Form */}
        <form
          onSubmit={handlePlaceOrder}
          className="lg:col-span-7 rounded-3xl bg-white p-6 sm:p-8 border border-[#EFE3E9] space-y-6"
          noValidate
        >
          <div>
            <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[#5A0D3F]">
              Delivery &amp; Payment
            </h1>
            <p className="mt-1 text-xs text-[#7A5B6B]">
              Complete your shipping details to place your order with{' '}
              {settings?.storeName || 'STARLITES CLOTHING'}.
            </p>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-[#E7B5C6] bg-[#FDF0F3] px-4 py-3 text-xs font-medium text-[#8C1D5E]"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="chk-name" className="block text-xs font-semibold text-[#2A1121] mb-1.5">
                Full Name *
              </label>
              <input
                id="chk-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g., Kavya Natarajan"
                className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-4 py-2.5 text-sm focus:border-[#5A0D3F] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="chk-phone" className="block text-xs font-semibold text-[#2A1121] mb-1.5">
                Mobile / WhatsApp Number *
              </label>
              <input
                id="chk-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g., 9876543210"
                className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-4 py-2.5 text-sm tabular-nums focus:border-[#5A0D3F] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="chk-address" className="block text-xs font-semibold text-[#2A1121] mb-1.5">
              Delivery Address *
            </label>
            <textarea
              id="chk-address"
              rows={2}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="House / Flat No., Street, Area, Landmark"
              className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-4 py-2.5 text-sm focus:border-[#5A0D3F] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="chk-city" className="block text-xs font-semibold text-[#2A1121] mb-1.5">
                City &amp; State *
              </label>
              <input
                id="chk-city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-4 py-2.5 text-sm focus:border-[#5A0D3F] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="chk-pincode" className="block text-xs font-semibold text-[#2A1121] mb-1.5">
                PIN Code *
              </label>
              <input
                id="chk-pincode"
                type="text"
                value={pincode}
                onChange={(e) => setPincode(e.target.value)}
                placeholder="e.g., 620012"
                className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-4 py-2.5 text-sm tabular-nums focus:border-[#5A0D3F] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="chk-notes" className="block text-xs font-semibold text-[#2A1121] mb-1.5">
              Order Notes (Optional)
            </label>
            <input
              id="chk-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Preferred delivery time or alteration request"
              className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-4 py-2.5 text-sm focus:border-[#5A0D3F] focus:bg-white focus:outline-none"
            />
          </div>

          {/* Configurable Payment Method Selection */}
          <div className="pt-4 border-t border-[#EFE3E9] space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-[#2A1121] mb-1">Select Payment Method</h2>
              <p className="text-xs text-[#7A5B6B]">
                Choose your preferred payment option below.
              </p>
            </div>

            {enabledPaymentMethods.length === 0 ? (
              <div className="rounded-2xl border border-[#E7B5C6] bg-[#FDF0F3] p-4 text-xs text-[#8C1D5E]">
                Checkout payments are temporarily paused. Please reach out on WhatsApp (
                {settings?.supportPhone || '8807732182'}) to place your order.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {enabledPaymentMethods.map((option) => {
                  const selected = paymentMethod === option.id;
                  const icon =
                    option.id === 'upi_qr' ? (
                      <QrCode className="h-5 w-5 shrink-0 mt-0.5" />
                    ) : option.id === 'upi_id' ? (
                      <Smartphone className="h-5 w-5 shrink-0 mt-0.5" />
                    ) : option.id === 'bank_transfer' ? (
                      <Building2 className="h-5 w-5 shrink-0 mt-0.5" />
                    ) : option.id === 'cod' ? (
                      <Truck className="h-5 w-5 shrink-0 mt-0.5" />
                    ) : (
                      <CreditCard className="h-5 w-5 shrink-0 mt-0.5" />
                    );

                  return (
                    <button
                      key={option.id}
                      type="button"
                      data-testid={`pay-${option.id}`}
                      onClick={() => setPaymentMethod(option.id)}
                      className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
                        selected
                          ? 'border-[#5A0D3F] bg-[#F8EEF2] text-[#5A0D3F]'
                          : 'border-[#E5D3DC] bg-white text-[#4E2A3E] hover:border-[#5A0D3F]/60'
                      }`}
                    >
                      {icon}
                      <div>
                        <p className="text-xs font-semibold">{option.label}</p>
                        <p className="mt-0.5 text-[11px] opacity-85">{option.shortDescription}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Dynamic Payment Instructions Panel for Manual Verification Methods */}
            {paymentMethod === 'upi_qr' && (
              <div className="rounded-2xl border border-[#DFC9D4] bg-[#FDFBF9] p-4 space-y-3 text-xs text-[#2A1121]">
                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  {settings?.upiQrImageUrl ? (
                    <img
                      src={resolveMediaUrl(settings.upiQrImageUrl)}
                      alt="Store UPI QR Code"
                      className="h-32 w-32 rounded-xl border border-[#DFC9D4] bg-white p-1.5 object-contain shrink-0"
                    />
                  ) : null}
                  <div className="space-y-1.5">
                    <p className="font-semibold text-[#5A0D3F]">Manual UPI QR Payment</p>
                    <p className="text-[#4E2A3E]">
                      {settings?.upiQrImageUrl
                        ? `Scan this QR code in any UPI app (GPay, PhonePe, Paytm) to pay ${formatINR(totals.grandTotal)}.`
                        : `Place your order now and use the store UPI QR shared on confirmation / WhatsApp to transfer ${formatINR(totals.grandTotal)}.`}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {paymentMethod === 'upi_id' && (
              <div className="rounded-2xl border border-[#DFC9D4] bg-[#FDFBF9] p-4 space-y-2 text-xs text-[#2A1121]">
                <p className="font-semibold text-[#5A0D3F]">Pay via Store UPI ID</p>
                {settings?.upiId ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white border border-[#DFC9D4] px-3.5 py-2.5">
                    <span className="font-mono font-semibold text-[#5A0D3F]">
                      {settings.upiId}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyText('upi', settings.upiId)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#F8EEF2] px-3 py-1 text-[11px] font-semibold text-[#5A0D3F]"
                    >
                      {copiedField === 'upi' ? (
                        <>
                          <Check className="h-3 w-3" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy UPI ID</span>
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <p className="text-[#4E2A3E]">
                    Place your order and send a quick WhatsApp message to receive our store UPI ID.
                  </p>
                )}
              </div>
            )}

            {paymentMethod === 'bank_transfer' && (
              <div className="rounded-2xl border border-[#DFC9D4] bg-[#FDFBF9] p-4 space-y-2 text-xs text-[#2A1121]">
                <p className="font-semibold text-[#5A0D3F]">Manual Bank Transfer (NEFT / IMPS)</p>
                {settings?.bankAccountNumber ? (
                  <div className="rounded-xl bg-white border border-[#DFC9D4] p-3.5 space-y-1">
                    <p>
                      Account Name: <strong>{settings.bankAccountName || 'STARLITES CLOTHING'}</strong>
                    </p>
                    <p>
                      Bank: <strong>{settings.bankName || '—'}</strong>
                      {settings.bankBranch ? ` · ${settings.bankBranch}` : ''}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="font-mono">
                        A/C: <strong>{settings.bankAccountNumber}</strong> · IFSC:{' '}
                        <strong>{settings.bankIfscCode}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyText('bank', settings.bankAccountNumber)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#F8EEF2] px-3 py-1 text-[11px] font-semibold text-[#5A0D3F]"
                      >
                        {copiedField === 'bank' ? (
                          <>
                            <Check className="h-3 w-3" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>Copy A/C</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-[#4E2A3E]">
                    Bank account details are being finalized—place your order to receive account
                    transfer instructions via WhatsApp.
                  </p>
                )}
              </div>
            )}

            {paymentMethod === 'razorpay' && !settings?.razorpayConfigured && (
              <div
                data-testid="razorpay-pending-keys-notice"
                className="rounded-2xl border border-[#DFB968] bg-[#FDF7E8] p-4 text-xs text-[#563B0A] space-y-1"
              >
                <p className="font-semibold text-[#5A0D3F]">
                  Razorpay Online Checkout Ready for Activation
                </p>
                <p className="leading-relaxed">
                  Razorpay is enabled and will accept instant UPI, cards, and NetBanking here as
                  soon as your merchant keys are configured on the server. Please select Manual UPI
                  QR, UPI ID, Bank Transfer, or Cash on Delivery to place orders right now.
                </p>
              </div>
            )}

            {isManualVerificationPaymentMethod(paymentMethod) && (
              <div className="space-y-3 rounded-2xl border border-[#DFB968] bg-[#FDF7E8] p-4">
                <div className="flex items-start gap-2 text-xs text-[#563B0A]">
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong>Verification Required:</strong> Manual UPI and bank transfer orders
                    stay in <strong>Pending Verification</strong> until our store administrator
                    confirms actual receipt of funds. Payment screenshots are not used as automatic
                    proof of payment.
                  </p>
                </div>
                <div>
                  <label
                    htmlFor="chk-pay-ref"
                    className="block text-[11px] font-semibold text-[#563B0A] mb-1"
                  >
                    UTR / Transaction Reference (Optional — subject to store verification)
                  </label>
                  <input
                    id="chk-pay-ref"
                    type="text"
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value)}
                    placeholder="Optional 12-digit UTR if already transferred"
                    className="w-full rounded-xl border border-[#DFB968] bg-white px-3.5 py-2 text-xs font-mono"
                  />
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={
              submitting ||
              enabledPaymentMethods.length === 0 ||
              (paymentMethod === 'razorpay' && !settings?.razorpayConfigured)
            }
            data-testid="place-order-btn"
            className="w-full rounded-full bg-[#5A0D3F] py-3.5 px-6 text-sm font-semibold text-white hover:bg-[#7A1554] transition-colors disabled:opacity-60"
          >
            {submitting
              ? paymentMethod === 'razorpay'
                ? 'Opening Razorpay Checkout...'
                : 'Placing Your Order...'
              : paymentMethod === 'razorpay' && !settings?.razorpayConfigured
              ? 'Razorpay Awaiting Merchant Keys — Select Another Option'
              : paymentMethod === 'razorpay'
              ? `Pay Online · ${formatINR(totals.grandTotal)}`
              : `Place Order · ${formatINR(totals.grandTotal)}`}
          </button>
        </form>

        {/* Right: Bag Summary & Coupon Code */}
        <aside className="lg:col-span-5 rounded-3xl bg-white p-6 sm:p-7 border border-[#EFE3E9] space-y-4">
          <h2 className="font-serif text-xl font-semibold text-[#5A0D3F]">
            Bag Summary ({totals.totalItems} {totals.totalItems === 1 ? 'item' : 'items'})
          </h2>

          <div className="divide-y divide-[#F4EAEF] max-h-72 overflow-y-auto pr-1">
            {items.map((item) => {
              const product = productsById[item.productId];
              if (!product) return null;
              const unitPrice = getUnitPriceForCartItem(product, item);
              return (
                <div key={item.key} className="flex items-center gap-3 py-3">
                  <div className="h-16 w-12 shrink-0 overflow-hidden rounded-lg bg-[#F8F3EF]">
                    <ResolvedImage
                      image={getPrimaryImage(product)}
                      alt={product.name}
                      className="h-full w-full object-cover object-top"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-[#2A1121] truncate">{product.name}</p>
                    <p className="text-[11px] text-[#7A5B6B]">
                      Size {item.size} · {item.colorName} · Qty {item.quantity}
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#5A0D3F] tabular-nums">
                    {formatINR(unitPrice * item.quantity)}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Coupon Code Form */}
          <div className="pt-3 border-t border-[#EFE3E9] space-y-2">
            <label htmlFor="chk-coupon" className="flex items-center gap-1.5 text-xs font-semibold text-[#5A0D3F]">
              <Tag className="h-3.5 w-3.5" />
              <span>Promo / Coupon Code</span>
            </label>
            <div className="flex gap-2">
              <input
                id="chk-coupon"
                type="text"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                placeholder="Try SHINE10"
                className="flex-1 rounded-full border border-[#DFC9D4] bg-[#FDFBF9] px-4 py-2 text-xs font-mono uppercase focus:border-[#5A0D3F] focus:bg-white focus:outline-none"
              />
              {appliedCoupon ? (
                <button
                  type="button"
                  onClick={() => {
                    setAppliedCoupon(null);
                    setCouponInput('');
                    setCouponFeedback(null);
                  }}
                  aria-label="Remove coupon"
                  className="inline-flex items-center gap-1 rounded-full border border-[#E7B5C6] px-4 py-2 text-xs font-semibold text-[#A81D63] hover:bg-[#FDF0F3]"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Remove</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={applyingCoupon}
                  onClick={() => handleApplyCoupon()}
                  data-testid="apply-coupon-btn"
                  className="rounded-full bg-[#5A0D3F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7A1554] disabled:opacity-60"
                >
                  {applyingCoupon ? 'Checking...' : 'Apply'}
                </button>
              )}
            </div>

            {couponFeedback && (
              <p
                className={`text-[11px] font-medium ${
                  couponFeedback.type === 'ok' ? 'text-[#21593A]' : 'text-[#A81D63]'
                }`}
              >
                {couponFeedback.text}
              </p>
            )}
          </div>

          <div className="pt-4 border-t border-[#EFE3E9] space-y-2 text-sm">
            <div className="flex justify-between text-[#4E2A3E]">
              <span>Subtotal</span>
              <span className="tabular-nums font-medium">{formatINR(totals.subtotal)}</span>
            </div>

            {totals.discountAmount > 0 && (
              <div className="flex justify-between text-[#21593A] font-medium">
                <span>Coupon ({totals.appliedCouponCode})</span>
                <span className="tabular-nums">−{formatINR(totals.discountAmount)}</span>
              </div>
            )}

            <div className="flex justify-between text-[#4E2A3E]">
              <span>Shipping</span>
              <span className="tabular-nums font-medium">
                {totals.shippingFee === 0 ? 'FREE' : formatINR(totals.shippingFee)}
              </span>
            </div>

            <div className="flex justify-between text-xs text-[#7A5B6B]">
              <span>{totals.taxRatePercent > 0 ? `GST (${totals.taxRatePercent}%)` : 'GST / Tax'}</span>
              <span className="tabular-nums">
                {totals.taxAmount > 0 ? formatINR(totals.taxAmount) : '₹0 (No GST)'}
              </span>
            </div>

            <div className="flex justify-between pt-2 border-t border-[#F4EAEF] text-base font-bold text-[#5A0D3F]">
              <span>Total Payable</span>
              <span data-testid="checkout-grand-total" className="tabular-nums">
                {formatINR(totals.grandTotal)}
              </span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
