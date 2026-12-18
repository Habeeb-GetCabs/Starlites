import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { updateAdminSettings } from '../../services/apiClient';
import type { StoreSettings } from '../../types/store';

interface AdminSettingsTabProps {
  settings: StoreSettings;
  onReload: () => Promise<void>;
}

export const AdminSettingsTab: React.FC<AdminSettingsTabProps> = ({ settings, onReload }) => {
  const [form, setForm] = useState<StoreSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    setErrorMsg(null);
    try {
      await updateAdminSettings(form);
      await onReload();
      setSavedMsg('Store, shipping, tax, and WhatsApp settings saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-3xl bg-white p-6 sm:p-8 border border-[#EFE3E9] space-y-6"
    >
      {savedMsg && (
        <p className="rounded-2xl bg-[#EEF7F1] border border-[#B5DAC3] px-4 py-2.5 text-xs text-[#21593A]">
          {savedMsg}
        </p>
      )}
      {errorMsg && (
        <p className="rounded-2xl bg-[#FDF0F3] border border-[#E7B5C6] px-4 py-2.5 text-xs text-[#8C1D5E]">
          {errorMsg}
        </p>
      )}

      <div>
        <h2 className="font-serif text-xl font-semibold text-[#5A0D3F]">
          Store Profile &amp; Contact Configuration
        </h2>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Store Name</label>
            <input
              type="text"
              value={form.storeName}
              onChange={(e) => setForm({ ...form, storeName: e.target.value })}
              className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Tagline</label>
            <input
              type="text"
              value={form.tagline}
              onChange={(e) => setForm({ ...form, tagline: e.target.value })}
              className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Support Email</label>
            <input
              type="email"
              value={form.supportEmail}
              onChange={(e) => setForm({ ...form, supportEmail: e.target.value })}
              className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Support Phone</label>
            <input
              type="text"
              value={form.supportPhone}
              onChange={(e) => setForm({ ...form, supportPhone: e.target.value })}
              className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs tabular-nums"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold mb-1">Business Address</label>
            <input
              type="text"
              value={form.businessAddress}
              onChange={(e) => setForm({ ...form, businessAddress: e.target.value })}
              className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold mb-1">
              Top Announcement Bar Text (separate segments with |)
            </label>
            <input
              type="text"
              value={form.announcementText}
              onChange={(e) => setForm({ ...form, announcementText: e.target.value })}
              className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
          </div>
        </div>
      </div>

      <div className="pt-4 border-t border-[#EFE3E9]">
        <h2 className="font-serif text-xl font-semibold text-[#5A0D3F]">
          WhatsApp Notifications Configuration
        </h2>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold mb-1">
              WhatsApp Order Notification Number (with country code, e.g. 918807732182)
            </label>
            <input
              type="text"
              value={form.whatsappNumber}
              onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value })}
              className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs tabular-nums"
            />
          </div>
          <div className="flex items-end">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#2A1121] pb-2">
              <input
                type="checkbox"
                checked={form.whatsappNotificationsEnabled}
                onChange={(e) =>
                  setForm({ ...form, whatsappNotificationsEnabled: e.target.checked })
                }
                className="accent-[#5A0D3F]"
              />
              <span>Enable WhatsApp order &amp; tracking messages</span>
            </label>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-[#7A5B6B]">
          To manage Manual UPI QR, UPI ID, Bank Transfer details, COD, or Razorpay activation, open
          the <strong>Payments</strong> tab above.
        </p>
      </div>

      <div className="pt-4 border-t border-[#EFE3E9]">
        <h2 className="font-serif text-xl font-semibold text-[#5A0D3F]">
          Shipping &amp; GST Tax Rules
        </h2>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Flat Shipping Fee (₹)</label>
            <input
              type="number"
              min={0}
              value={form.flatShippingFee}
              onChange={(e) =>
                setForm({ ...form, flatShippingFee: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">
              Free Shipping Above (₹)
            </label>
            <input
              type="number"
              min={0}
              value={form.freeShippingThreshold}
              onChange={(e) =>
                setForm({
                  ...form,
                  freeShippingThreshold: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">GST / Tax Rate (%)</label>
            <input
              type="number"
              min={0}
              max={28}
              value={form.taxRatePercent}
              onChange={(e) =>
                setForm({ ...form, taxRatePercent: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs tabular-nums"
            />
          </div>
        </div>
        <label className="mt-3 inline-flex items-center gap-2 text-xs font-medium text-[#2A1121]">
          <input
            type="checkbox"
            checked={form.taxEnabled}
            onChange={(e) => setForm({ ...form, taxEnabled: e.target.checked })}
            className="accent-[#5A0D3F]"
          />
          <span>Apply GST tax percentage at checkout (currently off / 0% when unchecked)</span>
        </label>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#5A0D3F] px-7 py-2.5 text-xs font-semibold text-white hover:bg-[#7A1554] disabled:opacity-60"
        >
          <Check className="h-4 w-4" />
          <span>{saving ? 'Saving Settings...' : 'Save Settings'}</span>
        </button>
      </div>
    </form>
  );
};
