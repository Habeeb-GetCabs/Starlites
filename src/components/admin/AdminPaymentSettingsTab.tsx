import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  CreditCard,
  QrCode,
  ShieldCheck,
  Smartphone,
  Trash2,
  Truck,
  Upload,
} from 'lucide-react';
import { resolveMediaUrl } from '../../services/apiConfig';
import { updateAdminSettings, uploadAdminMedia } from '../../services/apiClient';
import type { StoreSettings } from '../../types/store';

interface AdminPaymentSettingsTabProps {
  settings: StoreSettings;
  onReload: () => Promise<void>;
}

export const AdminPaymentSettingsTab: React.FC<AdminPaymentSettingsTabProps> = ({
  settings,
  onReload,
}) => {
  const [form, setForm] = useState<StoreSettings>(settings);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const handleUploadQr = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingQr(true);
    setErrorMsg(null);
    setSavedMsg(null);
    try {
      const uploaded = await uploadAdminMedia(file);
      setForm((prev) => ({ ...prev, upiQrImageUrl: uploaded.url }));
      setSavedMsg('UPI QR code image uploaded. Click "Save Payment Settings" to publish.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to upload UPI QR image.');
    } finally {
      setUploadingQr(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedMsg(null);
    setErrorMsg(null);

    const anyEnabled =
      form.upiQrEnabled ||
      form.upiIdEnabled ||
      form.bankTransferEnabled ||
      form.codEnabled ||
      form.razorpayEnabled;

    if (!anyEnabled) {
      setErrorMsg('Keep at least one payment method enabled so customers can complete checkout.');
      return;
    }

    setSaving(true);
    try {
      await updateAdminSettings({
        upiQrEnabled: form.upiQrEnabled,
        upiQrImageUrl: form.upiQrImageUrl,
        upiIdEnabled: form.upiIdEnabled,
        upiId: form.upiId,
        bankTransferEnabled: form.bankTransferEnabled,
        bankAccountName: form.bankAccountName,
        bankName: form.bankName,
        bankAccountNumber: form.bankAccountNumber,
        bankIfscCode: form.bankIfscCode,
        bankBranch: form.bankBranch,
        codEnabled: form.codEnabled,
        razorpayEnabled: form.razorpayEnabled,
      });
      await onReload();
      setSavedMsg('Payment method configuration saved cleanly.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save payment settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-3xl bg-white p-6 sm:p-8 border border-[#EFE3E9] space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-[#EFE3E9] pb-5">
        <div>
          <h2 className="font-serif text-2xl font-semibold text-[#5A0D3F]">
            Configurable Payment Methods
          </h2>
          <p className="mt-1 text-xs text-[#7A5B6B] max-w-2xl leading-relaxed">
            Control which payment options customers see at checkout. Manual UPI QR, UPI ID, and
            Bank Transfer orders automatically enter <strong>Pending Verification</strong> and remain
            pending until you verify actual receipt of funds in your bank or UPI statement.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-2xl bg-[#FDF7E8] border border-[#DFB968] px-3.5 py-2 text-[11px] font-medium text-[#563B0A] shrink-0">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>Manual transfers never mark Paid without admin confirmation</span>
        </div>
      </div>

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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Manual UPI QR Payment */}
        <section className="rounded-2xl border border-[#EFE3E9] bg-[#FDFBF9] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F8EEF2] text-[#5A0D3F]">
                <QrCode className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#2A1121]">1. Manual UPI QR Payment</h3>
                <p className="text-[11px] text-[#7A5B6B]">
                  Display your store UPI QR image at checkout &amp; order confirmation.
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#5A0D3F] cursor-pointer">
              <input
                type="checkbox"
                checked={form.upiQrEnabled}
                onChange={(e) => setForm({ ...form, upiQrEnabled: e.target.checked })}
                className="accent-[#5A0D3F] h-4 w-4"
              />
              <span>{form.upiQrEnabled ? 'Enabled' : 'Disabled'}</span>
            </label>
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 pt-2">
            {form.upiQrImageUrl ? (
              <div className="relative h-32 w-32 shrink-0 overflow-hidden rounded-2xl border border-[#DFC9D4] bg-white p-1.5">
                <img
                  src={resolveMediaUrl(form.upiQrImageUrl)}
                  alt="Store UPI QR Code"
                  className="h-full w-full object-contain"
                />
              </div>
            ) : (
              <div className="flex h-32 w-32 shrink-0 flex-col items-center justify-center rounded-2xl border border-dashed border-[#DFC9D4] bg-white px-3 text-center text-[11px] text-[#7A5B6B]">
                <QrCode className="h-6 w-6 mb-1 text-[#C59B48]" />
                <span>No QR uploaded yet</span>
              </div>
            )}

            <div className="space-y-2.5 flex-1">
              <div className="flex flex-wrap gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-full bg-[#5A0D3F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7A1554] cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{uploadingQr ? 'Uploading...' : 'Upload QR Image'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploadingQr}
                    onChange={handleUploadQr}
                    className="sr-only"
                  />
                </label>

                {form.upiQrImageUrl && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, upiQrImageUrl: '' })}
                    className="inline-flex items-center gap-1 rounded-full border border-[#E7B5C6] bg-white px-3.5 py-2 text-xs font-semibold text-[#A81D63] hover:bg-[#FDF0F3]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[#7A5B6B]">
                Upload a clean PNG/JPG UPI QR screenshot from PhonePe, GPay, Paytm, or your
                merchant bank app (stored securely in Cloud SQL media).
              </p>
            </div>
          </div>
        </section>

        {/* 2. UPI ID Payment */}
        <section className="rounded-2xl border border-[#EFE3E9] bg-[#FDFBF9] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F8EEF2] text-[#5A0D3F]">
                <Smartphone className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#2A1121]">2. UPI ID Payment</h3>
                <p className="text-[11px] text-[#7A5B6B]">
                  Customers copy your VPA / UPI ID and pay from any UPI app.
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#5A0D3F] cursor-pointer">
              <input
                type="checkbox"
                checked={form.upiIdEnabled}
                onChange={(e) => setForm({ ...form, upiIdEnabled: e.target.checked })}
                className="accent-[#5A0D3F] h-4 w-4"
              />
              <span>{form.upiIdEnabled ? 'Enabled' : 'Disabled'}</span>
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#2A1121] mb-1">
              Store Merchant UPI ID
            </label>
            <input
              type="text"
              value={form.upiId}
              onChange={(e) => setForm({ ...form, upiId: e.target.value })}
              placeholder="e.g., starlitesclothing@okicici"
              className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3.5 py-2.5 text-xs font-mono"
            />
            <p className="mt-1.5 text-[11px] text-[#7A5B6B]">
              Displayed at checkout &amp; on order confirmation with a one-tap copy button.
            </p>
          </div>
        </section>

        {/* 3. Manual Bank Transfer */}
        <section className="rounded-2xl border border-[#EFE3E9] bg-[#FDFBF9] p-5 space-y-4 lg:col-span-2">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F8EEF2] text-[#5A0D3F]">
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#2A1121]">3. Manual Bank Transfer</h3>
                <p className="text-[11px] text-[#7A5B6B]">
                  Accept NEFT / IMPS / RTGS transfers with bank verification before dispatch.
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#5A0D3F] cursor-pointer">
              <input
                type="checkbox"
                checked={form.bankTransferEnabled}
                onChange={(e) => setForm({ ...form, bankTransferEnabled: e.target.checked })}
                className="accent-[#5A0D3F] h-4 w-4"
              />
              <span>{form.bankTransferEnabled ? 'Enabled' : 'Disabled'}</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#2A1121] mb-1">
                Account Holder Name
              </label>
              <input
                type="text"
                value={form.bankAccountName}
                onChange={(e) => setForm({ ...form, bankAccountName: e.target.value })}
                placeholder="STARLITES CLOTHING"
                className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#2A1121] mb-1">Bank Name</label>
              <input
                type="text"
                value={form.bankName}
                onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                placeholder="e.g., HDFC Bank / State Bank of India"
                className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#2A1121] mb-1">
                Account Number
              </label>
              <input
                type="text"
                value={form.bankAccountNumber}
                onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })}
                placeholder="e.g., 50200012345678"
                className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3.5 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#2A1121] mb-1">IFSC Code</label>
              <input
                type="text"
                value={form.bankIfscCode}
                onChange={(e) => setForm({ ...form, bankIfscCode: e.target.value.toUpperCase() })}
                placeholder="e.g., HDFC0001234"
                className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3.5 py-2 text-xs font-mono uppercase"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#2A1121] mb-1">
                Branch Name (Optional)
              </label>
              <input
                type="text"
                value={form.bankBranch}
                onChange={(e) => setForm({ ...form, bankBranch: e.target.value })}
                placeholder="e.g., E-Pudur / Tiruchirappalli Main"
                className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3.5 py-2 text-xs"
              />
            </div>
          </div>
        </section>

        {/* 4. Cash on Delivery */}
        <section className="rounded-2xl border border-[#EFE3E9] bg-[#FDFBF9] p-5 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F8EEF2] text-[#5A0D3F]">
                <Truck className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#2A1121]">4. Cash on Delivery (COD)</h3>
                <p className="text-[11px] text-[#7A5B6B]">
                  Allow customers to pay cash or UPI when the parcel arrives.
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#5A0D3F] cursor-pointer">
              <input
                type="checkbox"
                checked={form.codEnabled}
                onChange={(e) => setForm({ ...form, codEnabled: e.target.checked })}
                className="accent-[#5A0D3F] h-4 w-4"
              />
              <span>{form.codEnabled ? 'Enabled' : 'Disabled'}</span>
            </label>
          </div>
          <p className="text-[11px] text-[#7A5B6B]">
            COD orders are confirmed right away with payment status marked <strong>Pending</strong>{' '}
            until delivery collection.
          </p>
        </section>

        {/* 5. Razorpay Online Gateway */}
        <section className="rounded-2xl border border-[#EFE3E9] bg-[#FDFBF9] p-5 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F8EEF2] text-[#5A0D3F]">
                <CreditCard className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#2A1121]">
                  5. Razorpay Online Checkout
                </h3>
                <p className="text-[11px] text-[#7A5B6B]">
                  Enabled at checkout. Processes live UPI, cards, and NetBanking automatically as
                  soon as server merchant keys are configured.
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#5A0D3F] cursor-pointer">
              <input
                type="checkbox"
                checked={form.razorpayEnabled}
                onChange={(e) => setForm({ ...form, razorpayEnabled: e.target.checked })}
                className="accent-[#5A0D3F] h-4 w-4"
              />
              <span>{form.razorpayEnabled ? 'Enabled' : 'Disabled'}</span>
            </label>
          </div>

          <div
            className={`rounded-xl px-3 py-2 text-[11px] ${
              settings.razorpayConfigured
                ? 'bg-[#EEF7F1] border border-[#B5DAC3] text-[#21593A]'
                : 'bg-[#FDF7E8] border border-[#DFB968] text-[#563B0A]'
            }`}
          >
            Server Credentials:{' '}
            <strong>
              {settings.razorpayConfigured
                ? 'Configured (RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET active)'
                : 'Awaiting RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET — ready for instant activation once added'}
            </strong>
          </div>
        </section>
      </div>

      <div className="flex justify-end pt-2">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#5A0D3F] px-7 py-2.5 text-xs font-semibold text-white hover:bg-[#7A1554] disabled:opacity-60"
        >
          <Check className="h-4 w-4" />
          <span>{saving ? 'Saving Payment Settings...' : 'Save Payment Settings'}</span>
        </button>
      </div>
    </form>
  );
};
