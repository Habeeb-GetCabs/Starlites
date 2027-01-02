import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  LogIn,
  Package,
  Search,
  Truck,
  XCircle,
} from 'lucide-react';
import {
  cancelMyOrderApi,
  fetchMyOrdersApi,
  trackOrderPublicApi,
} from '../services/apiClient';
import {
  formatAuthErrorMessage,
  signInWithGoogle,
  type AuthSessionState,
} from '../services/authService';
import {
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  canCustomerCancelOrder,
} from '../services/orderLogic';
import { formatINR } from '../services/pricingLogic';
import type {
  AppRoute,
  Order,
  OrderStatus,
  OrderTrackingInfo,
  PaymentStatus,
  StoreSettings,
} from '../types/store';

interface OrdersPageProps {
  authState: AuthSessionState;
  settings?: StoreSettings;
  initialOrderCode?: string;
  onNavigate: (route: AppRoute) => void;
}

const STATUS_BADGE_STYLES: Record<OrderStatus, string> = {
  enquiry: 'bg-[#F4EFF2] text-[#5A0D3F]',
  pending: 'bg-[#FDF4E6] text-[#8C5B12]',
  confirmed: 'bg-[#F8EEF2] text-[#5A0D3F]',
  processing: 'bg-[#EFE8F6] text-[#46297A]',
  packed: 'bg-[#EDE9F7] text-[#46297A]',
  shipped: 'bg-[#E6F2FA] text-[#1A557D]',
  delivered: 'bg-[#EEF7F1] text-[#21593A]',
  cancelled: 'bg-[#FDF0F3] text-[#A81D63]',
};

const PAYMENT_BADGE_STYLES: Record<PaymentStatus, string> = {
  pending: 'bg-white border border-[#E5D3DC] text-[#4E2A3E]',
  pending_verification: 'bg-[#FDF4E6] border border-[#DFB968] text-[#8C5B12]',
  paid: 'bg-[#EEF7F1] border border-[#B5DAC3] text-[#21593A]',
  failed: 'bg-[#FDF0F3] border border-[#E7B5C6] text-[#A81D63]',
  refunded: 'bg-[#EDE9F7] border border-[#D4CCE9] text-[#46297A]',
  cancelled: 'bg-[#FDF0F3] border border-[#E7B5C6] text-[#8C1D5E]',
};

export const OrdersPage: React.FC<OrdersPageProps> = ({
  authState,
  settings,
  initialOrderCode = '',
  onNavigate,
}) => {
  const [trackingCode, setTrackingCode] = useState(initialOrderCode);
  const [trackingPhone, setTrackingPhone] = useState('');
  const [trackingResult, setTrackingResult] = useState<OrderTrackingInfo | null>(null);
  const [trackingError, setTrackingError] = useState('');
  const [trackingLoading, setTrackingLoading] = useState(false);

  const [customerOrders, setCustomerOrders] = useState<Order[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [busyOrderCode, setBusyOrderCode] = useState<string | null>(null);
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    if (initialOrderCode) {
      setTrackingCode(initialOrderCode);
    }
  }, [initialOrderCode]);

  useEffect(() => {
    if (!authState.ready || !authState.user) {
      setCustomerOrders([]);
      return;
    }
    setOrdersLoading(true);
    fetchMyOrdersApi()
      .then(setCustomerOrders)
      .catch(() => setCustomerOrders([]))
      .finally(() => setOrdersLoading(false));
  }, [authState.ready, authState.user]);

  const handleTrackSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trackingCode.trim() || !trackingPhone.trim()) {
      setTrackingError('Please enter both your Order Code and 10-digit Mobile Number.');
      setTrackingResult(null);
      return;
    }
    setTrackingLoading(true);
    setTrackingError('');
    try {
      const result = await trackOrderPublicApi(trackingCode, trackingPhone);
      setTrackingResult(result);
    } catch (err) {
      setTrackingResult(null);
      setTrackingError(
        err instanceof Error
          ? err.message
          : `No matching order found. Contact ${settings?.supportPhone || '8807732182'} for help.`
      );
    } finally {
      setTrackingLoading(false);
    }
  };

  const handleCancelOrder = async (order: Order) => {
    setBusyOrderCode(order.orderCode);
    try {
      const updated = await cancelMyOrderApi(order.orderCode);
      setCustomerOrders((prev) =>
        prev.map((item) => (item.orderCode === order.orderCode ? updated : item))
      );
    } finally {
      setBusyOrderCode(null);
    }
  };

  return (
    <div className="mx-auto max-w-[1100px] px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <button
        type="button"
        onClick={() => onNavigate({ view: 'home' })}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5A0D3F] hover:underline mb-5"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Back to Storefront</span>
      </button>

      <div className="mb-8">
        <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#5A0D3F]">
          Orders &amp; Tracking
        </h1>
        <p className="mt-1 text-sm text-[#7A5B6B]">
          Track any order with your Order Code and Mobile Number, or sign in to view your account
          order history.
        </p>
      </div>

      {/* Track by Order Code + Mobile Number */}
      <section className="rounded-3xl bg-white p-6 sm:p-7 border border-[#EFE3E9] mb-8">
        <h2 className="font-serif text-xl font-semibold text-[#5A0D3F] mb-3">
          Track Your Order
        </h2>
        <form onSubmit={handleTrackSearch} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-5">
            <input
              type="text"
              value={trackingCode}
              onChange={(e) => setTrackingCode(e.target.value.toUpperCase())}
              placeholder="Order Code (e.g., SL-261217-A1B2)"
              aria-label="Order Code"
              data-testid="track-code-input"
              className="w-full rounded-full border border-[#DFC9D4] bg-[#FDFBF9] px-5 py-2.5 text-sm font-mono uppercase focus:border-[#5A0D3F] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="sm:col-span-4">
            <input
              type="tel"
              value={trackingPhone}
              onChange={(e) => setTrackingPhone(e.target.value)}
              placeholder="Mobile Number (10 digits)"
              aria-label="Mobile Number"
              data-testid="track-phone-input"
              className="w-full rounded-full border border-[#DFC9D4] bg-[#FDFBF9] px-5 py-2.5 text-sm tabular-nums focus:border-[#5A0D3F] focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={trackingLoading}
            data-testid="track-submit-btn"
            className="sm:col-span-3 inline-flex items-center justify-center gap-2 rounded-full bg-[#5A0D3F] px-6 py-2.5 text-xs font-semibold text-white hover:bg-[#7A1554] disabled:opacity-60"
          >
            <Search className="h-4 w-4" />
            <span>{trackingLoading ? 'Checking...' : 'Check Status'}</span>
          </button>
        </form>

        {trackingError && (
          <p className="mt-4 rounded-xl bg-[#FDF0F3] border border-[#E7B5C6] px-4 py-3 text-xs text-[#8C1D5E]">
            {trackingError}
          </p>
        )}

        {trackingResult && (
          <div
            data-testid="tracking-result-card"
            className="mt-5 rounded-2xl bg-[#FDFBF9] border border-[#EFE3E9] p-5 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono text-sm font-bold text-[#5A0D3F]">
                    {trackingResult.orderCode}
                  </span>
                  <span
                    className={`rounded-full px-3 py-0.5 text-[11px] font-semibold ${
                      STATUS_BADGE_STYLES[trackingResult.status]
                    }`}
                  >
                    {ORDER_STATUS_LABELS[trackingResult.status]}
                  </span>
                  <span
                    data-testid="tracking-payment-status"
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      PAYMENT_BADGE_STYLES[trackingResult.paymentStatus]
                    }`}
                  >
                    {PAYMENT_STATUS_LABELS[trackingResult.paymentStatus]}
                  </span>
                </div>
                <p className="text-xs text-[#7A5B6B]">
                  {trackingResult.itemCount} {trackingResult.itemCount === 1 ? 'item' : 'items'} ·{' '}
                  {PAYMENT_METHOD_LABELS[trackingResult.paymentMethod] ?? trackingResult.paymentMethod}{' '}
                  · Placed {new Date(trackingResult.createdAt).toLocaleDateString('en-IN')}
                </p>
              </div>
              <div className="text-left sm:text-right">
                <p className="text-xs text-[#7A5B6B]">Order Total</p>
                <p className="text-lg font-bold text-[#5A0D3F] tabular-nums">
                  {formatINR(trackingResult.grandTotal)}
                </p>
              </div>
            </div>

            {(trackingResult.courierName || trackingResult.trackingNumber) && (
              <div className="rounded-xl bg-white border border-[#EFE3E9] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-[#2A1121]">
                  <Truck className="h-4 w-4 text-[#5A0D3F]" />
                  <span>
                    Courier: <strong>{trackingResult.courierName || 'Shipping Partner'}</strong> ·
                    Tracking ID: <strong className="font-mono">{trackingResult.trackingNumber}</strong>
                  </span>
                </div>
                {trackingResult.trackingUrl && (
                  <a
                    href={trackingResult.trackingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#5A0D3F] hover:underline"
                  >
                    <span>Open Courier Link</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            )}

            {trackingResult.items && trackingResult.items.length > 0 && (
              <div className="pt-3 border-t border-[#EFE3E9] space-y-1.5">
                {trackingResult.items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between text-xs py-1">
                    <span className="text-[#2A1121]">
                      <strong>{item.productName}</strong> ({item.size}, {item.colorName}) ×{' '}
                      {item.quantity}
                    </span>
                    <span className="font-semibold text-[#5A0D3F] tabular-nums">
                      {formatINR(item.lineTotal)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Signed-In Customer Orders */}
      {authState.user ? (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-2xl font-semibold text-[#5A0D3F]">
              Your Orders ({customerOrders.length})
            </h2>
            <span className="text-xs text-[#7A5B6B]">{authState.user.email}</span>
          </div>

          {ordersLoading ? (
            <p className="text-sm text-[#7A5B6B]">Loading your order history...</p>
          ) : customerOrders.length === 0 ? (
            <div className="rounded-3xl bg-white p-10 text-center border border-[#EFE3E9]">
              <Package className="mx-auto h-8 w-8 text-[#C59B48]" />
              <p className="mt-3 font-serif text-xl font-semibold text-[#5A0D3F]">
                No orders yet
              </p>
              <p className="mt-1 text-xs text-[#7A5B6B]">
                Orders placed while signed in appear here with live courier tracking.
              </p>
              <button
                type="button"
                onClick={() => onNavigate({ view: 'shop', category: 'all' })}
                className="mt-5 rounded-full bg-[#5A0D3F] px-6 py-2.5 text-xs font-semibold text-white hover:bg-[#7A1554]"
              >
                Start Shopping
              </button>
            </div>
          ) : (
            customerOrders.map((order) => {
              const isExpanded = expandedOrderId === order.id;

              return (
                <article
                  key={order.id}
                  className="rounded-3xl bg-white p-5 sm:p-6 border border-[#EFE3E9]"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono text-sm font-bold text-[#5A0D3F]">
                          {order.orderCode}
                        </span>
                        <span
                          className={`rounded-full px-3 py-0.5 text-[11px] font-semibold ${
                            STATUS_BADGE_STYLES[order.status]
                          }`}
                        >
                          {ORDER_STATUS_LABELS[order.status]}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            PAYMENT_BADGE_STYLES[order.paymentStatus]
                          }`}
                        >
                          {PAYMENT_STATUS_LABELS[order.paymentStatus]}
                        </span>
                      </div>
                      <p className="text-xs text-[#7A5B6B]">
                        Placed {new Date(order.createdAt).toLocaleString('en-IN')} ·{' '}
                        {PAYMENT_METHOD_LABELS[order.paymentMethod] ?? order.paymentMethod}
                      </p>
                      <p className="text-xs text-[#4E2A3E]">
                        Deliver to: {order.customerName}, {order.address}, {order.city} –{' '}
                        {order.pincode}
                      </p>
                      {(order.courierName || order.trackingNumber) && (
                        <p className="text-xs text-[#1A557D] font-medium">
                          Courier: {order.courierName || 'Partner'} · Tracking:{' '}
                          <span className="font-mono">{order.trackingNumber}</span>
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 self-start sm:self-center">
                      <span className="text-base font-bold text-[#5A0D3F] tabular-nums">
                        {formatINR(order.grandTotal)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedOrderId(isExpanded ? null : order.id)}
                        className="rounded-full border border-[#D4B4C4] px-4 py-1.5 text-xs font-semibold text-[#5A0D3F] hover:bg-[#F8EEF2]"
                      >
                        {isExpanded ? 'Hide Items' : `View Items (${order.itemCount})`}
                      </button>
                      {canCustomerCancelOrder(order.status) && (
                        <button
                          type="button"
                          disabled={busyOrderCode === order.orderCode}
                          onClick={() => handleCancelOrder(order)}
                          className="inline-flex items-center gap-1 rounded-full border border-[#E7B5C6] px-3.5 py-1.5 text-xs font-medium text-[#A81D63] hover:bg-[#FDF0F3]"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>
                            {busyOrderCode === order.orderCode ? 'Cancelling...' : 'Cancel'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && order.items && (
                    <div className="mt-4 pt-4 border-t border-[#F4EAEF] space-y-2">
                      {order.items.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between text-xs py-1"
                        >
                          <span className="text-[#2A1121]">
                            <strong>{item.productName}</strong> · Size {item.size} ·{' '}
                            {item.colorName} × {item.quantity}
                          </span>
                          <span className="font-semibold text-[#5A0D3F] tabular-nums">
                            {formatINR(item.lineTotal)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </section>
      ) : (
        <section className="rounded-2xl bg-[#F8EEF2] border border-[#E5D3DC] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#5A0D3F]">
              Want to view all your past orders in one place?
            </p>
            <p className="text-[11px] text-[#4E2A3E] mt-0.5">
              Sign in with Google to view every order associated with your account, or use the
              Order Code + Mobile tracker above anytime.
            </p>
            {authError && (
              <p className="mt-2 text-xs text-[#A81D63]">{authError}</p>
            )}
          </div>
          <button
            type="button"
            onClick={async () => {
              setAuthError('');
              try {
                await signInWithGoogle();
              } catch (err) {
                const formatted = formatAuthErrorMessage(err);
                if (formatted) setAuthError(formatted);
              }
            }}
            className="inline-flex shrink-0 items-center gap-2 rounded-full bg-[#5A0D3F] px-5 py-2 text-xs font-semibold text-white hover:bg-[#7A1554]"
          >
            <LogIn className="h-3.5 w-3.5" />
            <span>Sign in with Google</span>
          </button>
        </section>
      )}
    </div>
  );
};
