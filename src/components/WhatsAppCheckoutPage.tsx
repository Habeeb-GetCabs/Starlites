import React, { useMemo, useState } from 'react';
import { ArrowLeft, MessageCircle, ShieldCheck, ShoppingBag } from 'lucide-react';
import { calculateCartTotals, formatINR, getUnitPriceForCartItem, FREE_SHIPPING_THRESHOLD_INR, STANDARD_SHIPPING_FEE_INR } from '../services/pricingLogic';
import type { AppRoute, CartItem, Product, StoreSettings } from '../types/store';
import { getPrimaryImage } from '../services/catalogLogic';
import { ResolvedImage } from './ResolvedImage';

interface WhatsAppCheckoutPageProps {
  items: CartItem[];
  productsById: Record<string, Product | undefined>;
  settings?: StoreSettings;
  onClearCart: () => void;
  onNavigate: (route: AppRoute) => void;
}

export const WhatsAppCheckoutPage: React.FC<WhatsAppCheckoutPageProps> = ({
  items, productsById, settings, onClearCart, onNavigate,
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  const totals = useMemo(() => calculateCartTotals(items, productsById, {
    freeShippingThreshold: settings?.freeShippingThreshold ?? FREE_SHIPPING_THRESHOLD_INR,
    flatShippingFee: settings?.flatShippingFee ?? STANDARD_SHIPPING_FEE_INR,
    taxEnabled: settings?.taxEnabled,
    taxRatePercent: settings?.taxRatePercent,
  }), [items, productsById, settings]);

  const submitToWhatsApp = () => {
    setError('');
    if (!items.length) { setError('Your shopping bag is empty.'); return; }
    if (!name.trim() || !/^\\+?[0-9\\s-]{10,15}$/.test(phone.trim()) || !address.trim() || !city.trim() || !/^\\d{6}$/.test(pincode.trim())) {
      setError('Please enter your name, valid mobile number, complete address, city and 6-digit PIN code.');
      return;
    }
    const unavailable = items.filter((item) => {
      const product = productsById[item.productId];
      const variant = product?.variants?.find(v => v.id === item.variantId || (v.size === item.size && v.colorName === item.colorName));
      return !product || product.status !== 'active' || (variant && variant.availableStock < item.quantity);
    });
    if (unavailable.length) { setError('Some items may no longer be available. Please return to your bag and review them.'); return; }

    const lines = items.map((item) => {
      const product = productsById[item.productId];
      const unit = getUnitPriceForCartItem(item, productsById);
      return `• ${product?.name ?? 'Product'} | Size: ${item.size} | Colour: ${item.colorName} | Qty: ${item.quantity} | ${formatINR(unit)} each = ${formatINR(unit * item.quantity)}`;
    });
    const message = [
      `Hello ${settings?.storeName || 'STARLITES CLOTHING'}! I'd like to place an order:`,
      '',
      ...lines,
      '',
      `Subtotal: ${formatINR(totals.subtotal)}`,
      `Shipping: ${totals.shippingFee === 0 ? 'FREE' : formatINR(totals.shippingFee)}`,
      totals.taxAmount > 0 ? `Tax: ${formatINR(totals.taxAmount)}` : '',
      `Estimated total: ${formatINR(totals.grandTotal)}`,
      '',
      'CUSTOMER DETAILS',
      `Name: ${name.trim()}`,
      `Mobile: ${phone.trim()}`,
      `Address: ${address.trim()}`,
      `City: ${city.trim()}`,
      `PIN: ${pincode.trim()}`,
      notes.trim() ? `Notes: ${notes.trim()}` : '',
      '',
      'Please confirm stock availability, final delivery charges and order acceptance before payment.',
    ].filter(Boolean).join('\\n');
    const number = (settings?.whatsappNumber || settings?.supportPhone || '').replace(/\\D/g, '');
    if (!number) { setError('The store WhatsApp number has not been configured. Please contact the store.'); return; }
    const whatsappWindow = window.open(`https://wa.me/${number}?text=${encodeURIComponent(message)}`, '_blank');
    if (!whatsappWindow) { setError('Your browser blocked the WhatsApp window. Allow pop-ups and try again; your bag has been kept.'); return; }
    onClearCart();
  };

  return (
    <section className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <button type="button" onClick={() => onNavigate({ view: 'shop' })} className="mb-6 inline-flex items-center gap-2 text-sm font-semibold text-[#5A0D3F]"><ArrowLeft size={16}/> Continue shopping</button>
      <div className="grid gap-8 lg:grid-cols-[1.1fr_.9fr]">
        <div className="rounded-3xl border border-[#EFE3E9] bg-white p-6 sm:p-8">
          <div className="mb-6 flex items-center gap-3"><MessageCircle className="text-[#18864B]"/><div><h1 className="font-serif text-2xl font-semibold text-[#5A0D3F]">Send your order on WhatsApp</h1><p className="text-sm text-[#7A5B6B]">We'll receive your selected items and delivery details.</p></div></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium">Full name<input value={name} onChange={e=>setName(e.target.value)} autoComplete="name" className="mt-1 w-full rounded-xl border border-[#E7DCE2] p-3" /></label>
            <label className="text-sm font-medium">Mobile number<input value={phone} onChange={e=>setPhone(e.target.value)} inputMode="tel" autoComplete="tel" className="mt-1 w-full rounded-xl border border-[#E7DCE2] p-3" /></label>
            <label className="text-sm font-medium sm:col-span-2">Delivery address<textarea value={address} onChange={e=>setAddress(e.target.value)} autoComplete="street-address" rows={3} className="mt-1 w-full rounded-xl border border-[#E7DCE2] p-3" /></label>
            <label className="text-sm font-medium">City<input value={city} onChange={e=>setCity(e.target.value)} autoComplete="address-level2" className="mt-1 w-full rounded-xl border border-[#E7DCE2] p-3" /></label>
            <label className="text-sm font-medium">PIN code<input value={pincode} onChange={e=>setPincode(e.target.value)} inputMode="numeric" maxLength={6} autoComplete="postal-code" className="mt-1 w-full rounded-xl border border-[#E7DCE2] p-3" /></label>
            <label className="text-sm font-medium sm:col-span-2">Order notes (optional)<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={2} className="mt-1 w-full rounded-xl border border-[#E7DCE2] p-3" /></label>
          </div>
          {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          <button type="button" onClick={submitToWhatsApp} className="mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-[#18864B] px-6 py-4 font-semibold text-white hover:bg-[#126C3B]"><MessageCircle size={19}/> Send order to WhatsApp</button>
          <p className="mt-3 text-center text-xs text-[#7A5B6B]">Your WhatsApp app will open. You must press Send there to submit the order.</p>
        </div>
        <aside className="h-fit rounded-3xl border border-[#EFE3E9] bg-white p-6">
          <h2 className="mb-5 flex items-center gap-2 font-serif text-xl font-semibold text-[#5A0D3F]"><ShoppingBag size={19}/> Order summary ({totals.totalItems})</h2>
          <div className="space-y-4">
            {items.map(item => {
              const product = productsById[item.productId];
              const image = product ? getPrimaryImage(product) : undefined;
              const unit = getUnitPriceForCartItem(item, productsById);
              return <div key={item.key} className="flex gap-3 border-b border-[#F0E8EC] pb-4"><div className="h-16 w-14 overflow-hidden rounded-lg bg-[#F8F3F5]">{image && <ResolvedImage image={image} alt={product?.name || 'Product'} className="h-full w-full object-cover"/>}</div><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{product?.name || 'Product'}</p><p className="text-xs text-[#7A5B6B]">{item.size} · {item.colorName} · Qty {item.quantity}</p><p className="mt-1 text-sm font-semibold">{formatINR(unit * item.quantity)}</p></div></div>;
            })}
          </div>
          <div className="mt-5 space-y-2 text-sm"><div className="flex justify-between"><span>Subtotal</span><span>{formatINR(totals.subtotal)}</span></div><div className="flex justify-between"><span>Shipping</span><span>{totals.shippingFee === 0 ? 'FREE' : formatINR(totals.shippingFee)}</span></div>{totals.taxAmount > 0 && <div className="flex justify-between"><span>Tax</span><span>{formatINR(totals.taxAmount)}</span></div>}<div className="flex justify-between border-t border-[#EFE3E9] pt-3 text-base font-bold text-[#5A0D3F]"><span>Estimated total</span><span>{formatINR(totals.grandTotal)}</span></div></div>
          <div className="mt-5 flex gap-2 rounded-xl bg-[#F7F4EF] p-3 text-xs text-[#654F38]"><ShieldCheck size={17} className="shrink-0"/><p>Order requests are confirmed only after STARLITES verifies stock and replies to you. No payment is collected on this page.</p></div>
        </aside>
      </div>
    </section>
  );
};
