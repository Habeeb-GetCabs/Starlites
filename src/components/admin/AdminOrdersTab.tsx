import React, { useMemo, useState } from 'react';
import { Check, MessageCircle, Plus, Search, Trash2, Truck, X } from 'lucide-react';
import { createAdminManualOrder, updateAdminOrder } from '../../services/apiClient';
import {
  buildCustomerTrackingWhatsAppUrl,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
} from '../../services/orderLogic';
import { formatINR } from '../../services/pricingLogic';
import type {
  Order,
  OrderPaymentMethod,
  OrderStatus,
  PaymentStatus,
  Product,
  StoreSettings,
} from '../../types/store';

interface AdminOrdersTabProps {
  orders: Order[];
  products: Product[];
  settings: StoreSettings;
  onReload: () => Promise<void>;
}

const ORDER_STATUSES: OrderStatus[] = [
  'enquiry',
  'pending',
  'confirmed',
  'processing',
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
  products,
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
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Manual WhatsApp Order Recording state
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [manualCity, setManualCity] = useState('Tiruchirappalli');
  const [manualPincode, setManualPincode] = useState('620001');
  const [manualPaymentMethod, setManualPaymentMethod] = useState<OrderPaymentMethod>('cod');
  const [manualPaymentStatus, setManualPaymentStatus] = useState<PaymentStatus>('pending');
  const [manualStatus, setManualStatus] = useState<OrderStatus>('enquiry');
  const [manualShippingFee, setManualShippingFee] = useState('0');
  const [manualDiscount, setManualDiscount] = useState('0');
  const [manualNotes, setManualNotes] = useState('');
  const [manualLines, setManualLines] = useState<{ variantId: number; quantity: number }[]>([]);
  const [pickerVariantId, setPickerVariantId] = useState<number>(0);

  const allVariantOptions = useMemo(() => {
    const list: {
      variantId: number;
      label: string;
      price: number;
      stock: number;
    }[] = [];
    for (const p of products) {
      for (const v of p.variants ?? []) {
        if (!v.isActive) continue;
        const unitPrice = v.priceOverride && v.priceOverride > 0 ? v.priceOverride : p.sellingPrice;
        list.push({
          variantId: v.id,
          label: `${p.name} — ${v.size}, ${v.colorName} (${v.stockQuantity} left · ₹${unitPrice})`,
          price: unitPrice,
          stock: v.stockQuantity,
        });
      }
    }
    return list;
  }, [products]);

  const variantOptionMap = useMemo(
    () => new Map(allVariantOptions.map((v) => [v.variantId, v])),
    [allVariantOptions]
  );

  const manualSubtotal = useMemo(
    () =>
      manualLines.reduce(
        (sum, line) => sum + (variantOptionMap.get(line.variantId)?.price ?? 0) * line.quantity,
        0
      ),
    [manualLines, variantOptionMap]
  );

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
      setFeedback({ type: 'ok', text: 'Order status & courier tracking updated.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update order.',
      });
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
        status:
          order.status === 'pending' || order.status === 'enquiry' ? 'confirmed' : order.status,
      });
      await onReload();
      setFeedback({
        type: 'ok',
        text: `Payment verified and marked Paid for ${order.orderCode}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to verify payment.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAddManualLine = () => {
    const vid = pickerVariantId || allVariantOptions[0]?.variantId || 0;
    if (!vid) return;
    setManualLines((prev) => {
      const existing = prev.find((l) => l.variantId === vid);
      if (existing) {
        return prev.map((l) =>
          l.variantId === vid ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      return [...prev, { variantId: vid, quantity: 1 }];
    });
  };

  const handleCreateManualOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualLines.length) {
      setFeedback({ type: 'err', text: 'Add at least one variant to record a WhatsApp order.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const created = await createAdminManualOrder({
        customerName: manualName.trim(),
        phone: manualPhone.trim(),
        address: manualAddress.trim() || 'WhatsApp Order',
        city: manualCity.trim() || 'Tiruchirappalli',
        pincode: manualPincode.trim() || '620001',
        notes: manualNotes.trim(),
        paymentMethod: manualPaymentMethod,
        paymentStatus: manualPaymentStatus,
        status: manualStatus,
        shippingFee: Math.max(0, Math.round(Number(manualShippingFee) || 0)),
        discountAmount: Math.max(0, Math.round(Number(manualDiscount) || 0)),
        items: manualLines,
      });
      await onReload();
      setShowManualForm(false);
      setManualName('');
      setManualPhone('');
      setManualAddress('');
      setManualNotes('');
      setManualLines([]);
      setManualShippingFee('0');
      setManualDiscount('0');
      setManualStatus('enquiry');
      setFeedback({
        type: 'ok',
        text: `Recorded WhatsApp order ${created.orderCode} (${ORDER_STATUS_LABELS[created.status]}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to record WhatsApp order.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs font-medium ${
            feedback.type === 'ok'
              ? 'border-[#B5DAC3] bg-[#EEF7F1] text-[#21593A]'
              : 'border-[#E7B5C6] bg-[#FDF0F3] text-[#8C1D5E]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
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

        <button
          type="button"
          onClick={() => setShowManualForm((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#21593A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#19452D]"
        >
          {showManualForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
          <span>{showManualForm ? 'Close Form' : 'Record WhatsApp Order'}</span>
        </button>
      </div>

      {showManualForm && (
        <form
          onSubmit={handleCreateManualOrder}
          className="rounded-3xl bg-white border border-[#C9DEC9] p-5 sm:p-6 space-y-4"
        >
          <div className="border-b border-[#EFE3E9] pb-3">
            <h3 className="font-serif text-xl font-semibold text-[#5A0D3F]">
              Record WhatsApp Order / Enquiry
            </h3>
            <p className="text-xs text-[#7A5B6B]">
              <strong>Enquiry</strong> and <strong>Pending Confirmation</strong> do not deduct
              stock. Choosing <strong>Confirmed</strong> or later deducts stock atomically.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              placeholder="Customer Name *"
              className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
            <input
              type="tel"
              required
              value={manualPhone}
              onChange={(e) => setManualPhone(e.target.value)}
              placeholder="10-digit Mobile Number *"
              className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
            <input
              type="text"
              value={manualCity}
              onChange={(e) => setManualCity(e.target.value)}
              placeholder="City"
              className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
            <input
              type="text"
              value={manualAddress}
              onChange={(e) => setManualAddress(e.target.value)}
              placeholder="Delivery Address"
              className="sm:col-span-2 rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
            <input
              type="text"
              value={manualPincode}
              onChange={(e) => setManualPincode(e.target.value)}
              placeholder="PIN Code"
              className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
          </div>

          {/* Item Picker */}
          <div className="rounded-2xl bg-[#FDFBF9] border border-[#EFE3E9] p-4 space-y-3">
            <p className="text-xs font-semibold text-[#5A0D3F]">Select Product Variants</p>
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={pickerVariantId || allVariantOptions[0]?.variantId || 0}
                onChange={(e) => setPickerVariantId(Number(e.target.value))}
                className="flex-1 rounded-xl border border-[#DFC9D4] bg-white px-3 py-2 text-xs"
              >
                {allVariantOptions.map((opt) => (
                  <option key={opt.variantId} value={opt.variantId}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAddManualLine}
                className="inline-flex items-center justify-center gap-1 rounded-full border border-[#5A0D3F] bg-white px-4 py-2 text-xs font-semibold text-[#5A0D3F] hover:bg-[#F8EEF2]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Item</span>
              </button>
            </div>

            {manualLines.length > 0 && (
              <div className="space-y-2 pt-1">
                {manualLines.map((line) => {
                  const opt = variantOptionMap.get(line.variantId);
                  return (
                    <div
                      key={line.variantId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white border border-[#EFE3E9] px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-[#2A1121] flex-1 min-w-[160px]">
                        {opt?.label ?? `Variant #${line.variantId}`}
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          value={line.quantity}
                          onChange={(e) => {
                            const qty = Math.max(1, Math.floor(Number(e.target.value) || 1));
                            setManualLines((prev) =>
                              prev.map((l) =>
                                l.variantId === line.variantId ? { ...l, quantity: qty } : l
                              )
                            );
                          }}
                          className="w-16 rounded-lg border border-[#DFC9D4] px-2 py-1 text-center text-xs tabular-nums"
                        />
                        <span className="font-semibold tabular-nums w-16 text-right">
                          {formatINR((opt?.price ?? 0) * line.quantity)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setManualLines((prev) =>
                              prev.filter((l) => l.variantId !== line.variantId)
                            )
                          }
                          className="text-[#A81D63] hover:opacity-80"
                          aria-label="Remove item"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#2A1121] mb-1">
                Order Status
              </label>
              <select
                value={manualStatus}
                onChange={(e) => setManualStatus(e.target.value as OrderStatus)}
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
                Payment Method
              </label>
              <select
                value={manualPaymentMethod}
                onChange={(e) => setManualPaymentMethod(e.target.value as OrderPaymentMethod)}
                className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3 py-2 text-xs"
              >
                <option value="cod">Cash on Delivery</option>
                <option value="upi_qr">Manual UPI QR</option>
                <option value="upi_id">UPI ID Payment</option>
                <option value="bank_transfer">Bank Transfer</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#2A1121] mb-1">
                Payment Status
              </label>
              <select
                value={manualPaymentStatus}
                onChange={(e) => setManualPaymentStatus(e.target.value as PaymentStatus)}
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
                Shipping (₹)
              </label>
              <input
                type="number"
                min={0}
                value={manualShippingFee}
                onChange={(e) => setManualShippingFee(e.target.value)}
                className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3 py-2 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#2A1121] mb-1">
                Discount (₹)
              </label>
              <input
                type="number"
                min={0}
                value={manualDiscount}
                onChange={(e) => setManualDiscount(e.target.value)}
                className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3 py-2 text-xs tabular-nums"
              />
            </div>
          </div>

          <input
            type="text"
            value={manualNotes}
            onChange={(e) => setManualNotes(e.target.value)}
            placeholder="Special instructions or WhatsApp conversation note (optional)"
            className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
          />

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-[#4E2A3E] tabular-nums">
              Estimated Total:{' '}
              <strong className="text-sm text-[#5A0D3F]">
                {formatINR(
                  Math.max(
                    0,
                    manualSubtotal -
                      (Number(manualDiscount) || 0) +
                      (Number(manualShippingFee) || 0)
                  )
                )}
              </strong>
            </p>
            <button
              type="submit"
              disabled={saving || manualLines.length === 0}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#21593A] px-6 py-2.5 text-xs font-semibold text-white hover:bg-[#19452D] disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{saving ? 'Recording...' : 'Save WhatsApp Order'}</span>
            </button>
          </div>
        </form>
      )}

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
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          order.stockDeducted
                            ? 'bg-[#EEF7F1] text-[#21593A]'
                            : 'bg-[#F4EFF2] text-[#6E5262]'
                        }`}
                      >
                        {order.stockDeducted ? 'Stock deducted' : 'No stock deducted'}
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
