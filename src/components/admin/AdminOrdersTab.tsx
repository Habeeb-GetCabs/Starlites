import React, { useMemo, useState } from 'react';
import { Check, MessageCircle, Search, Truck } from 'lucide-react';
import { updateAdminOrder } from '../../services/apiClient';
import {
  buildCustomerTrackingWhatsAppUrl,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
} from '../../services/orderLogic';
import { formatINR } from '../../services/pricingLogic';
import type {
  Order,
  OrderStatus,
  PaymentStatus,
  StoreSettings,
} from '../../types/store';

interface AdminOrdersTabProps {
  orders: Order[];
  settings: StoreSettings;
  onReload: () => Promise<void>;
}

const ORDER_STATUSES: OrderStatus[] = [
  'pending',
  'confirmed',
  'packed',
  'shipped',
  'delivered',
  'cancelled',
];

const PAYMENT_STATUSES: PaymentStatus[] = [
  'pending',
  'pending_verification',
  'paid',
  'failed',
  'refunded',
  'cancelled',
];

const PAYMENT_BADGE_STYLES: Record<PaymentStatus, string> = {
  pending: 'bg-[#F4EFF2] text-[#4E2A3E]',
  pending_verification: 'bg-[#FDF4E6] text-[#8C5B12] border border-[#DFB968]',
  paid: 'bg-[#EEF7F1] text-[#21593A]',
  failed: 'bg-[#FDF0F3] text-[#A81D63]',
  refunded: 'bg-[#EDE9F7] text-[#46297A]',
  cancelled: 'bg-[#FDF0F3] text-[#8C1D5E]',
};

export const AdminOrdersTab: React.FC<AdminOrdersTabProps> = ({
  orders,
  settings,
  onReload,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{
    status: OrderStatus;
    paymentStatus: PaymentStatus;
    courierName: string;
    trackingNumber: string;
    trackingUrl: string;
    adminNote: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (
        q &&
        !`${o.orderCode} ${o.customerName} ${o.phone} ${o.city}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [orders, search, statusFilter]);

  const startEdit = (order: Order) => {
    if (editingOrderId === order.id) {
      setEditingOrderId(null);
      setDraft(null);
      return;
    }
    setEditingOrderId(order.id);
    setDraft({
      status: order.status,
      paymentStatus: order.paymentStatus,
      courierName: order.courierName || '',
      trackingNumber: order.trackingNumber || '',
      trackingUrl: order.trackingUrl || '',
      adminNote: order.adminNote || '',
    });
  };

  const handleSave = async (orderId: string) => {
    if (!draft) return;
    setSaving(true);
    setFeedback(null);
    try {
      await updateAdminOrder(orderId, draft);
      await onReload();
      setEditingOrderId(null);
      setDraft(null);
      setFeedback('Order status & courier tracking updated.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to update order.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmFundsReceived = async (order: Order) => {
    setSaving(true);
    setFeedback(null);
    try {
      await updateAdminOrder(order.id, {
        paymentStatus: 'paid',
        status: order.status === 'pending' ? 'confirmed' : order.status,
      });
      await onReload();
      setFeedback(`Payment verified and marked Paid for ${order.orderCode}.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to verify payment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {feedback && (
        <div className="rounded-2xl border border-[#B5DAC3] bg-[#EEF7F1] px-4 py-3 text-xs font-medium text-[#21593A]">
          {feedback}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="h-4 w-4 text-[#8E6F80] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order code, customer, phone..."
            className="w-full rounded-full border border-[#DFC9D4] bg-white pl-9 pr-4 py-2 text-xs focus:border-[#5A0D3F] focus:outline-none"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | OrderStatus)}
          className="rounded-full border border-[#DFC9D4] bg-white px-4 py-2 text-xs focus:border-[#5A0D3F] focus:outline-none"
        >
          <option value="all">All Order Statuses ({orders.length})</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {ORDER_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-3xl bg-white p-10 text-center border border-[#EFE3E9] text-sm text-[#7A5B6B]">
          No orders match your filters yet.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((order) => {
            const isEditing = editingOrderId === order.id && draft !== null;
            const customerWaHref = buildCustomerTrackingWhatsAppUrl({
              customerPhone: order.phone,
              storeName: settings.storeName,
              orderCode: order.orderCode,
              customerName: order.customerName,
              status: order.status,
              courierName: order.courierName,
              trackingNumber: order.trackingNumber,
              trackingUrl: order.trackingUrl,
            });

            return (
              <article
                key={order.id}
                className="rounded-2xl bg-white p-5 border border-[#EFE3E9] space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-[#5A0D3F]">
                        {order.orderCode}
                      </span>
                      <span className="rounded-full bg-[#F8EEF2] px-2.5 py-0.5 text-[11px] font-semibold text-[#5A0D3F]">
                        {ORDER_STATUS_LABELS[order.status]}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          PAYMENT_BADGE_STYLES[order.paymentStatus]
                        }`}
                      >
                        {PAYMENT_STATUS_LABELS[order.paymentStatus]}
                      </span>
                      <span className="text-[11px] font-medium text-[#7A5B6B]">
                        ({PAYMENT_METHOD_LABELS[order.paymentMethod] ?? order.paymentMethod})
                      </span>
                    </div>
                    <p className="text-xs text-[#2A1121]">
                      <strong>{order.customerName}</strong> · {order.phone} ·{' '}
                      <span className="text-[#7A5B6B]">
                        {order.address}, {order.city} – {order.pincode}
                      </span>
                    </p>
                    <p className="text-[11px] text-[#7A5B6B]">
                      Placed {new Date(order.createdAt).toLocaleString('en-IN')}
                      {order.couponCode && <> · Coupon: {order.couponCode}</>}
                      {order.paymentReference && (
                        <> · Customer Ref (verify in bank/UPI): <span className="font-mono font-semibold text-[#5A0D3F]">{order.paymentReference}</span></>
                      )}
                      {order.trackingNumber && (
                        <> · Tracking: {order.courierName} ({order.trackingNumber})</>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <span className="text-base font-bold text-[#5A0D3F] tabular-nums mr-2">
                      {formatINR(order.grandTotal)}
                    </span>
                    {order.paymentStatus === 'pending_verification' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleConfirmFundsReceived(order)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#5A0D3F] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#7A1554] disabled:opacity-60"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Verify &amp; Mark Paid</span>
                      </button>
                    )}
                    <a
                      href={customerWaHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-full bg-[#21593A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#19452D]"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>WhatsApp Customer</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => startEdit(order)}
                      className="inline-flex items-center gap-1 rounded-full border border-[#5A0D3F] px-3.5 py-1.5 text-xs font-semibold text-[#5A0D3F] hover:bg-[#F8EEF2]"
                    >
                      <Truck className="h-3.5 w-3.5" />
                      <span>{isEditing ? 'Close' : 'Manage & Track'}</span>
                    </button>
                  </div>
                </div>

                {order.items && order.items.length > 0 && (
                  <div className="rounded-xl bg-[#FDFBF9] px-3.5 py-2.5 text-xs space-y-1">
                    {order.items.map((item) => (
                      <div key={item.id} className="flex justify-between">
                        <span>
                          {item.productName} ({item.size}, {item.colorName}) × {item.quantity}
                        </span>
                        <span className="font-semibold tabular-nums">
                          {formatINR(item.lineTotal)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {isEditing && draft && (
                  <div className="rounded-2xl border border-[#DFC9D4] bg-[#FDFBF9] p-4 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#2A1121] mb-1">
                          Order Status
                        </label>
                        <select
                          value={draft.status}
                          onChange={(e) =>
                            setDraft({ ...draft, status: e.target.value as OrderStatus })
                          }
                          className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3 py-2 text-xs"
                        >
                          {ORDER_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {ORDER_STATUS_LABELS[s]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#2A1121] mb-1">
                          Payment Status
                        </label>
                        <select
                          value={draft.paymentStatus}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              paymentStatus: e.target.value as PaymentStatus,
                            })
                          }
                          className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3 py-2 text-xs"
                        >
                          {PAYMENT_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {PAYMENT_STATUS_LABELS[s]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#2A1121] mb-1">
                          Courier Name
                        </label>
                        <input
                          type="text"
                          value={draft.courierName}
                          onChange={(e) => setDraft({ ...draft, courierName: e.target.value })}
                          placeholder="e.g., ST Courier / Delhivery"
                          className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#2A1121] mb-1">
                          Tracking Number
                        </label>
                        <input
                          type="text"
                          value={draft.trackingNumber}
                          onChange={(e) => setDraft({ ...draft, trackingNumber: e.target.value })}
                          placeholder="e.g., ST88219401IN"
                          className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3 py-2 text-xs font-mono"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="url"
                        value={draft.trackingUrl}
                        onChange={(e) => setDraft({ ...draft, trackingUrl: e.target.value })}
                        placeholder="Courier Tracking URL (optional)"
                        className="rounded-xl border border-[#DFC9D4] bg-white px-3 py-2 text-xs"
                      />
                      <input
                        type="text"
                        value={draft.adminNote}
                        onChange={(e) => setDraft({ ...draft, adminNote: e.target.value })}
                        placeholder="Internal Admin Note"
                        className="rounded-xl border border-[#DFC9D4] bg-white px-3 py-2 text-xs"
                      />
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleSave(order.id)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#5A0D3F] px-5 py-2 text-xs font-semibold text-white hover:bg-[#7A1554] disabled:opacity-60"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{saving ? 'Saving...' : 'Save Order Update'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
