import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Mail,
  MessageCircle,
  Phone,
  ShieldCheck,
  Tag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { validateCouponCode } from '../services/apiClient';
import { type AuthSessionState } from '../services/authService';
import { getAvailableStockForSelection, getPrimaryImage } from '../services/catalogLogic';
import {
  buildWhatsAppBookingMessage,
  buildWhatsAppBookingUrl,
  formatWhatsAppPhone,
  PAYMENT_METHOD_LABELS,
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
  OrderPaymentMethod,
  Product,
  StoreSettings,
} from '../types/store';
import { ResolvedImage } from './ResolvedImage';

interface CheckoutPageProps {
  items: CartItem[];
  productsById: Record<string, Product | undefined>;
  authState: AuthSessionState;
  settings?: StoreSettings;
  onClearCart: () => void;
  onRefreshStorefront?: () => void;
  onNavigate: (route: AppRoute) => void;
}

const WHATSAPP_PAYMENT_PREFERENCES: { id: OrderPaymentMethod; label: string; desc: string }[] = [
  { id: 'cod', label: 'Cash on Delivery (COD)', desc: 'Pay in cash or UPI upon delivery (where available).' },
  { id: 'upi_qr', label: 'Manual UPI / QR', desc: 'Store team shares QR on WhatsApp after confirming stock.' },
  { id: 'upi_id', label: 'UPI ID Transfer', desc: 'Pay via GPay / PhonePe / Paytm after confirmation.' },
  { id: 'bank_transfer', label: 'Bank Transfer (NEFT/IMPS)', desc: 'Account details confirmed directly on WhatsApp.' },
];

export const CheckoutPage: React.FC<CheckoutPageProps> = ({
  items,
  productsById,
  authState,
  settings,
  onClearCart,
  onNavigate,
}) => {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('Tiruchirappalli, Tamil Nadu');
  const [pincode, setPincode] = useState('');
  const [notes, setNotes] = useState('');
  const [preferredPayment, setPreferredPayment] = useState<OrderPaymentMethod>('cod');

  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [couponFeedback, setCouponFeedback] = useState<{ type: 'error' | 'ok'; text: string } | null>(
    null
  );
  const [applyingCoupon, setApplyingCoupon] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [preparedRequest, setPreparedRequest] = useState<{
    message: string;
    whatsappUrl: string;
    generatedAt: string;
    popupBlocked: boolean;
  } | null>(null);
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [confirmClearBag, setConfirmClearBag] = useState(false);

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

  const freeThreshold = settings?.freeShippingThreshold ?? FREE_SHIPPING_THRESHOLD_INR;
  const flatShipping = settings?.flatShippingFee ?? STANDARD_SHIPPING_FEE_INR;

  const totals = calculateCartTotals(items, productsById, {
    freeShippingThreshold: freeThreshold,
    flatShippingFee: flatShipping,
    taxEnabled: settings?.taxEnabled,
    taxRatePercent: settings?.taxRatePercent,
    coupon: appliedCoupon,
  });

  const stockIssues = useMemo(() => {
    const warnings: string[] = [];
    for (const item of items) {
      const product = productsById[item.productId];
      if (!product || product.status === 'draft') {
        warnings.push('One or more items in your bag are no longer available.');
        continue;
      }
      if (product.status === 'out_of_stock') {
        warnings.push(`${product.name} is currently out of stock.`);
        continue;
      }
      const available = getAvailableStockForSelection(product, item.size, item.colorName);
      if (available <= 0) {
        warnings.push(`${product.name} (${item.size}, ${item.colorName}) is currently out of stock.`);
      } else if (item.quantity > available) {
        warnings.push(
          `${product.name} (${item.size}, ${item.colorName}): only ${available} piece(s) currently available (you selected ${item.quantity}).`
        );
      }
    }
    return warnings;
  }, [items, productsById]);

  const availablePaymentPrefs = useMemo(() => {
    const filtered = WHATSAPP_PAYMENT_PREFERENCES.filter((opt) => {
      if (opt.id === 'cod') return settings?.codEnabled !== false;
      if (opt.id === 'upi_qr') return settings?.upiQrEnabled !== false;
      if (opt.id === 'upi_id') return settings?.upiIdEnabled !== false;
      if (opt.id === 'bank_transfer') return settings?.bankTransferEnabled !== false;
      return true;
    });
    return filtered.length > 0 ? filtered : [WHATSAPP_PAYMENT_PREFERENCES[0]];
  }, [settings]);

  useEffect(() => {
    if (!availablePaymentPrefs.some((p) => p.id === preferredPayment)) {
      setPreferredPayment(availablePaymentPrefs[0].id);
    }
  }, [availablePaymentPrefs, preferredPayment]);

  const storeWhatsAppDigits = formatWhatsAppPhone(settings?.whatsappNumber ?? '918807732182');
  const supportPhone = (settings?.supportPhone || storeWhatsAppDigits.replace(/^91/, '') || '8807732182').trim();
  const supportEmail = (settings?.supportEmail || 'starlitesclothing@gmail.com').trim();

  const handleApplyCoupon = async () => {
    const code = couponInput.trim().toUpperCase();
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
        text: `Coupon ${result.coupon.code} estimated savings: ${formatINR(result.discountAmount)} (confirmed on WhatsApp).`,
      });
    } catch (err) {
      setAppliedCoupon(null);
      setCouponFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to validate coupon right now.',
      });
    } finally {
      setApplyingCoupon(false);
    }
  };

  const handleCopyMessage = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsg(true);
      window.setTimeout(() => setCopiedMsg(false), 2000);
    } catch {
      setCopiedMsg(false);
    }
  };

  const handleOrderViaWhatsApp = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (stockIssues.length > 0) {
      setErrorMsg('Please adjust unavailable or out-of-stock items in your bag before sending your WhatsApp order request.');
      return;
    }

    const validation = validateCheckoutInput({
      customerName: fullName,
      phone,
      address,
      city,
      pincode,
      notes,
      paymentMethod: preferredPayment,
      itemCount: totals.totalItems,
    });

    if (!validation.valid) {
      setErrorMsg(validation.error || 'Please review your delivery details.');
      return;
    }

    const bookingItems = items
      .map((item) => {
        const product = productsById[item.productId];
        if (!product) return null;
        const unitPrice = getUnitPriceForCartItem(product, item);
        return {
          productId: product.id,
          variantId: item.variantId ?? null,
          productName: product.name,
          size: item.size,
          colorName: item.colorName,
          quantity: item.quantity,
          unitPrice,
          lineTotal: unitPrice * item.quantity,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const payload = {
      storeName: settings?.storeName,
      customerName: fullName,
      phone,
      address,
      city,
      pincode,
      notes,
      preferredPayment,
      couponCode: appliedCoupon?.code,
      discountAmount: totals.discountAmount,
      subtotal: totals.subtotal,
      estimatedShipping: totals.shippingFee,
      estimatedTax: totals.taxAmount,
      estimatedTotal: totals.grandTotal,
      items: bookingItems,
    };

    const message = buildWhatsAppBookingMessage(payload);
    const whatsappUrl = buildWhatsAppBookingUrl({
      whatsappNumber: settings?.whatsappNumber,
      ...payload,
    });

    // Do NOT clear the cart or mark the order confirmed/reserved automatically.
    // The customer must manually press Send in WhatsApp and wait for store confirmation.
    let popupBlocked = false;
    try {
      const opened = window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
      if (!opened) {
        popupBlocked = true;
      }
    } catch {
      popupBlocked = true;
    }

    setPreparedRequest({
      message,
      whatsappUrl,
      generatedAt: new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      }),
      popupBlocked,
    });
  };

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-3xl bg-white p-10 border border-[#EFE3E9] space-y-4">
          <MessageCircle className="mx-auto h-10 w-10 text-[#5A0D3F]" />
          <h1 className="font-serif text-3xl font-semibold text-[#5A0D3F]">
            Your shopping bag is empty
          </h1>
          <p className="text-sm text-[#7A5B6B]">
            Add your favourite styles, choose size and colour, and send your order request directly on WhatsApp — no login or payment gateway required.
          </p>
          <button
            type="button"
            onClick={() => onNavigate({ view: 'shop', category: 'all' })}
            className="mt-2 rounded-full bg-[#5A0D3F] px-7 py-3 text-sm font-semibold text-white hover:bg-[#7A1554]"
          >
            Explore Collection
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
      <button
        type="button"
        onClick={() => onNavigate({ view: 'shop', category: 'all' })}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5A0D3F] hover:underline mb-4"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Continue Shopping</span>
      </button>

      <div className="mb-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#9A742B]">
          Simple Boutique Booking · No Account Required
        </p>
        <h1 className="mt-1 font-serif text-3xl sm:text-4xl font-semibold text-[#5A0D3F]">
          Order via WhatsApp
        </h1>
        <p className="mt-1.5 text-sm text-[#6B4D5D] max-w-2xl">
          Fill in your delivery details below to prepare your order request. Our store team will personally confirm stock availability, final delivery charges, and payment details on WhatsApp.
        </p>
      </div>

      {/* Stock / Availability Alert */}
      {stockIssues.length > 0 && (
        <div
          role="alert"
          className="mb-6 rounded-2xl border border-[#E7B5C6] bg-[#FDF0F3] p-4 space-y-1 text-xs text-[#8C1D5E]"
        >
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Availability check needed before ordering</span>
          </div>
          <ul className="list-disc pl-6 space-y-0.5">
            {stockIssues.map((msg, i) => (
              <li key={i}>{msg}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Prepared WhatsApp Request Confirmation & Fallback Panel */}
      {preparedRequest && (
        <section
          data-testid="whatsapp-booking-ready"
          className="mb-8 rounded-3xl border border-[#C59B48]/70 bg-[#FBF6EA] p-6 space-y-4"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-6 w-6 text-[#21593A] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="font-serif text-xl font-semibold text-[#2A1121]">
                Your WhatsApp Order Message Is Ready ({preparedRequest.generatedAt})
              </h2>
              <p className="text-xs leading-relaxed text-[#4E2A3E]">
                <strong>Important:</strong> Opening WhatsApp does <strong>not</strong> confirm your order or reserve stock automatically. Please tap <strong>Send</strong> inside WhatsApp and wait for our team&apos;s reply before making any payment. Your shopping bag is kept safely below until you choose to clear it.
              </p>
              {preparedRequest.popupBlocked && (
                <p className="text-xs font-semibold text-[#8C5B12]">
                  Your browser blocked opening WhatsApp automatically. Tap &ldquo;Open WhatsApp Again&rdquo; below or copy the message.
                </p>
              )}
            </div>
          </div>

          <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-[#E5D7B6] bg-white p-4 font-sans text-xs leading-relaxed text-[#2A1121]">
            {preparedRequest.message}
          </pre>

          <div className="flex flex-wrap gap-2.5">
            <a
              href={preparedRequest.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-full bg-[#21593A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#19452D]"
            >
              <MessageCircle className="h-4 w-4" />
              <span>Open WhatsApp Again</span>
            </a>

            <button
              type="button"
              onClick={() => handleCopyMessage(preparedRequest.message)}
              className="inline-flex items-center gap-2 rounded-full border border-[#5A0D3F] bg-white px-5 py-2.5 text-xs font-semibold text-[#5A0D3F] hover:bg-[#F8EEF2]"
            >
              {copiedMsg ? <Check className="h-4 w-4 text-[#21593A]" /> : <Copy className="h-4 w-4" />}
              <span>{copiedMsg ? 'Message Copied!' : 'Copy Order Message'}</span>
            </button>

            <a
              href={`tel:+91${supportPhone.replace(/\D/g, '').slice(-10)}`}
              className="inline-flex items-center gap-2 rounded-full border border-[#DFC9D4] bg-white px-4 py-2.5 text-xs font-semibold text-[#4E2A3E] hover:bg-[#F8EEF2]"
            >
              <Phone className="h-3.5 w-3.5" />
              <span>Call {supportPhone}</span>
            </a>

            <a
              href={`mailto:${supportEmail}?subject=${encodeURIComponent('STARLITES CLOTHING Order Request')}&body=${encodeURIComponent(preparedRequest.message)}`}
              className="inline-flex items-center gap-2 rounded-full border border-[#DFC9D4] bg-white px-4 py-2.5 text-xs font-semibold text-[#4E2A3E] hover:bg-[#F8EEF2]"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Email Order</span>
            </a>
          </div>

          <div className="pt-2 border-t border-[#E5D7B6] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B4D5D]">
            <span>Already sent your message in WhatsApp?</span>
            {confirmClearBag ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClearCart();
                    setConfirmClearBag(false);
                    setPreparedRequest(null);
                  }}
                  className="rounded-full bg-[#A81D63] px-3 py-1 font-semibold text-white"
                >
                  Confirm Clear Bag
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearBag(false)}
                  className="rounded-full border border-[#DFC9D4] bg-white px-3 py-1 font-semibold text-[#4E2A3E]"
                >
                  Keep Bag
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearBag(true)}
                className="inline-flex items-center gap-1 font-semibold text-[#5A0D3F] hover:underline"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear Shopping Bag</span>
              </button>
            )}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Delivery Details & Payment Preference */}
        <form onSubmit={handleOrderViaWhatsApp} className="lg:col-span-7 space-y-6">
          <div className="rounded-3xl bg-white p-6 border border-[#EFE3E9] space-y-4">
            <h2 className="font-serif text-xl font-semibold text-[#5A0D3F]">
              1. Delivery Information
            </h2>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-[#E7B5C6] bg-[#FDF0F3] px-4 py-3 text-xs font-medium text-[#8C1D5E]"
              >
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#2A1121] mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Ananya Krishnan"
                  className="w-full rounded-xl border border-[#DFC9D4] px-3.5 py-2.5 text-sm focus:border-[#5A0D3F] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#2A1121] mb-1">
                  Mobile / WhatsApp Number *
                </label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="w-full rounded-xl border border-[#DFC9D4] px-3.5 py-2.5 text-sm focus:border-[#5A0D3F] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#2A1121] mb-1">
                Complete Delivery Address *
              </label>
              <textarea
                rows={2}
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Door number, street name, landmark"
                className="w-full rounded-xl border border-[#DFC9D4] px-3.5 py-2.5 text-sm focus:border-[#5A0D3F] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#2A1121] mb-1">
                  City &amp; State *
                </label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Tiruchirappalli, Tamil Nadu"
                  className="w-full rounded-xl border border-[#DFC9D4] px-3.5 py-2.5 text-sm focus:border-[#5A0D3F] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#2A1121] mb-1">
                  PIN Code *
                </label>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value)}
                  placeholder="620017"
                  className="w-full rounded-xl border border-[#DFC9D4] px-3.5 py-2.5 text-sm focus:border-[#5A0D3F] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#2A1121] mb-1">
                Special Instructions / Delivery Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Preferred delivery time, gift note, size questions..."
                className="w-full rounded-xl border border-[#DFC9D4] px-3.5 py-2.5 text-sm focus:border-[#5A0D3F] focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-3xl bg-white p-6 border border-[#EFE3E9] space-y-4">
            <div>
              <h2 className="font-serif text-xl font-semibold text-[#5A0D3F]">
                2. Preferred Payment Option
              </h2>
              <p className="mt-1 text-xs text-[#7A5B6B]">
                No online payment is charged on this website. Choose how you would like to pay after our team confirms your order on WhatsApp.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {availablePaymentPrefs.map((opt) => {
                const selected = preferredPayment === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPreferredPayment(opt.id)}
                    className={`rounded-2xl border p-3.5 text-left transition-colors ${
                      selected
                        ? 'border-[#5A0D3F] bg-[#F8EEF2]'
                        : 'border-[#EFE3E9] bg-[#FDFBF9] hover:border-[#C59B48]'
                    }`}
                  >
                    <p className="text-xs font-semibold text-[#2A1121]">
                      {PAYMENT_METHOD_LABELS[opt.id] ?? opt.label}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#7A5B6B]">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-[#E7DCC4] bg-[#FBF6EA] p-4 flex items-start gap-2.5 text-xs text-[#5A3D18]">
            <ShieldCheck className="h-4 w-4 text-[#9A742B] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Opening WhatsApp prepares your booking message only. Your order is confirmed only after you tap <strong>Send</strong> in WhatsApp and our store team confirms product availability, final delivery charges, and order acceptance.
            </p>
          </div>

          <button
            type="submit"
            disabled={stockIssues.length > 0}
            className={`w-full inline-flex items-center justify-center gap-2.5 rounded-full py-4 px-6 text-sm font-bold tracking-wide transition-colors ${
              stockIssues.length > 0
                ? 'cursor-not-allowed bg-[#E5D7DF] text-[#7A5B6B]'
                : 'bg-[#21593A] text-white hover:bg-[#19452D] shadow-sm'
            }`}
          >
            <MessageCircle className="h-5 w-5" />
            <span>ORDER VIA WHATSAPP · {formatINR(totals.grandTotal)}</span>
          </button>

          <p className="text-center text-xs text-[#7A5B6B]">
            Need help? Call{' '}
            <a href={`tel:+91${supportPhone.replace(/\D/g, '').slice(-10)}`} className="font-semibold text-[#5A0D3F] hover:underline">
              {supportPhone}
            </a>{' '}
            or email{' '}
            <a href={`mailto:${supportEmail}`} className="font-semibold text-[#5A0D3F] hover:underline">
              {supportEmail}
            </a>
          </p>
        </form>

        {/* Right: Order Summary */}
        <aside className="lg:col-span-5 lg:sticky lg:top-28 rounded-3xl bg-white p-6 border border-[#EFE3E9] space-y-5">
          <h2 className="font-serif text-xl font-semibold text-[#5A0D3F]">
            Order Summary ({totals.totalItems} {totals.totalItems === 1 ? 'item' : 'items'})
          </h2>

          <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
            {items.map((item) => {
              const product = productsById[item.productId];
              if (!product) return null;
              const img = getPrimaryImage(product);
              const unitPrice = getUnitPriceForCartItem(product, item);
              const lineTotal = unitPrice * item.quantity;

              return (
                <div key={item.key} className="flex gap-3 border-b border-[#F4EAEF] pb-3 last:border-b-0">
                  <div className="h-18 w-14 shrink-0 overflow-hidden rounded-xl bg-[#F8F3EF]">
                    <ResolvedImage image={img} alt={product.name} className="h-full w-full object-cover object-top" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-[#2A1121] line-clamp-1">{product.name}</p>
                    <p className="mt-0.5 text-[11px] text-[#7A5B6B]">
                      {item.size} · {item.colorName}
                      {item.variantId ? ` · #${item.variantId}` : ''}
                    </p>
                    <div className="mt-1 flex items-center justify-between text-xs tabular-nums">
                      <span className="text-[#7A5B6B]">
                        {formatINR(unitPrice)} × {item.quantity}
                      </span>
                      <span className="font-semibold text-[#5A0D3F]">{formatINR(lineTotal)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Optional Coupon Estimate */}
          <div className="pt-3 border-t border-[#EFE3E9] space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-[#2A1121]">
              <Tag className="h-3.5 w-3.5 text-[#9A742B]" />
              <span>Coupon Code (Estimate)</span>
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                placeholder="e.g. SHINE10"
                className="flex-1 rounded-full border border-[#DFC9D4] px-3.5 py-2 text-xs uppercase focus:border-[#5A0D3F] focus:outline-none"
              />
              <button
                type="button"
                disabled={applyingCoupon}
                onClick={handleApplyCoupon}
                className="rounded-full border border-[#5A0D3F] px-4 py-2 text-xs font-semibold text-[#5A0D3F] hover:bg-[#F8EEF2] disabled:opacity-50"
              >
                {applyingCoupon ? 'Checking...' : 'Apply'}
              </button>
              {appliedCoupon && (
                <button
                  type="button"
                  onClick={() => {
                    setAppliedCoupon(null);
                    setCouponInput('');
                    setCouponFeedback(null);
                  }}
                  aria-label="Remove coupon"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#DFC9D4] text-[#7A5B6B]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {couponFeedback && (
              <p className={`text-[11px] font-medium ${couponFeedback.type === 'ok' ? 'text-[#21593A]' : 'text-[#A81D63]'}`}>
                {couponFeedback.text}
              </p>
            )}
          </div>

          <div className="pt-3 border-t border-[#EFE3E9] space-y-2 text-sm">
            <div className="flex justify-between text-[#4E2A3E]">
              <span>Subtotal</span>
              <span className="font-semibold tabular-nums">{formatINR(totals.subtotal)}</span>
            </div>
            {totals.discountAmount > 0 && (
              <div className="flex justify-between text-xs text-[#21593A]">
                <span>Coupon Discount ({appliedCoupon?.code})</span>
                <span className="font-semibold tabular-nums">−{formatINR(totals.discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-xs text-[#6B4D5D]">
              <span className="inline-flex items-center gap-1">
                <Truck className="h-3.5 w-3.5" />
                Estimated Shipping
              </span>
              <span className="tabular-nums">
                {totals.shippingFee === 0 ? 'FREE' : formatINR(totals.shippingFee)}
              </span>
            </div>
            {totals.taxAmount > 0 && (
              <div className="flex justify-between text-xs text-[#6B4D5D]">
                <span>Estimated GST ({settings?.taxRatePercent}%)</span>
                <span className="tabular-nums">{formatINR(totals.taxAmount)}</span>
              </div>
            )}
            <div className="pt-2 border-t border-[#F4EAEF] flex justify-between text-base font-bold text-[#5A0D3F]">
              <span>Estimated Total</span>
              <span className="tabular-nums">{formatINR(totals.grandTotal)}</span>
            </div>
            <p className="text-[11px] text-[#7A5B6B]">
              Final availability, delivery charges, and payment instructions will be confirmed on WhatsApp.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
};
