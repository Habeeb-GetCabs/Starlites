import React, { useState } from 'react';
import { Check, ImagePlus, Plus, Trash2 } from 'lucide-react';
import {
  deleteAdminBanner,
  deleteAdminCategory,
  deleteAdminCoupon,
  saveAdminBanner,
  saveAdminCategory,
  saveAdminCoupon,
  uploadAdminMedia,
} from '../../services/apiClient';
import { formatINR } from '../../services/pricingLogic';
import type {
  Banner,
  CategoryInfo,
  Coupon,
  CustomerSummary,
} from '../../types/store';

interface AdminCatalogMarketingTabProps {
  section: 'categories' | 'banners' | 'coupons' | 'customers';
  categories: CategoryInfo[];
  banners: Banner[];
  coupons: Coupon[];
  customers: CustomerSummary[];
  onReload: () => Promise<void>;
}

export const AdminCatalogMarketingTab: React.FC<AdminCatalogMarketingTabProps> = ({
  section,
  categories,
  banners,
  coupons,
  customers,
  onReload,
}) => {
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Category state
  const [catSlug, setCatSlug] = useState('');
  const [catName, setCatName] = useState('');
  const [catShortName, setCatShortName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catImageUrl, setCatImageUrl] = useState('');
  const [catOrder, setCatOrder] = useState('10');

  // Banner state
  const [bannerTitle, setBannerTitle] = useState('');
  const [bannerKicker, setBannerKicker] = useState('TOGETHER WE SHINE');
  const [bannerSubtitle, setBannerSubtitle] = useState('');
  const [bannerCtaLabel, setBannerCtaLabel] = useState('Shop Now');
  const [bannerCtaLink, setBannerCtaLink] = useState('/shop');
  const [bannerPlacement, setBannerPlacement] = useState<'hero' | 'promo'>('hero');
  const [bannerImageUrl, setBannerImageUrl] = useState('');

  // Coupon state
  const [couponCode, setCouponCode] = useState('');
  const [couponDesc, setCouponDesc] = useState('');
  const [couponType, setCouponType] = useState<'percent' | 'flat'>('percent');
  const [couponValue, setCouponValue] = useState('10');
  const [couponMinOrder, setCouponMinOrder] = useState('500');
  const [couponMaxDisc, setCouponMaxDisc] = useState('300');

  const [busy, setBusy] = useState(false);

  const handleUploadFor = async (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (url: string) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const saved = await uploadAdminMedia(file);
      setter(saved.url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  if (section === 'categories') {
    return (
      <div className="space-y-6">
        {feedback && (
          <p className="rounded-2xl bg-[#EEF7F1] border border-[#B5DAC3] px-4 py-2.5 text-xs text-[#21593A]">
            {feedback}
          </p>
        )}
        {errorMsg && (
          <p className="rounded-2xl bg-[#FDF0F3] border border-[#E7B5C6] px-4 py-2.5 text-xs text-[#8C1D5E]">
            {errorMsg}
          </p>
        )}

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!catName.trim()) return;
            setBusy(true);
            setErrorMsg(null);
            try {
              const slug =
                catSlug.trim() ||
                catName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
              await saveAdminCategory({
                slug,
                name: catName.trim(),
                shortName: catShortName.trim() || catName.trim(),
                description: catDesc.trim() || catName.trim(),
                imageUrl: catImageUrl.trim(),
                assetKey: 'cat_tops_14plus',
                sortOrder: Number(catOrder) || 10,
                isActive: true,
              });
              await onReload();
              setCatSlug('');
              setCatName('');
              setCatShortName('');
              setCatDesc('');
              setCatImageUrl('');
              setFeedback('Category saved.');
            } catch (err) {
              setErrorMsg(err instanceof Error ? err.message : 'Unable to save category.');
            } finally {
              setBusy(false);
            }
          }}
          className="rounded-3xl bg-white p-6 border border-[#EFE3E9] space-y-4"
        >
          <h2 className="font-serif text-xl font-semibold text-[#5A0D3F]">
            Add or Update Category
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Category Name *"
              className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
            <input
              type="text"
              value={catShortName}
              onChange={(e) => setCatShortName(e.target.value)}
              placeholder="Nav Short Label"
              className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
            <input
              type="text"
              value={catSlug}
              onChange={(e) => setCatSlug(e.target.value)}
              placeholder="Slug (auto if blank)"
              className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs font-mono"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
            <input
              type="text"
              value={catDesc}
              onChange={(e) => setCatDesc(e.target.value)}
              placeholder="Description"
              className="sm:col-span-2 rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
            <div className="flex items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#5A0D3F] px-3.5 py-2 text-xs font-semibold text-[#5A0D3F]">
                <ImagePlus className="h-3.5 w-3.5" />
                <span>{catImageUrl ? 'Photo Ready' : 'Upload Photo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleUploadFor(e, setCatImageUrl)}
                  className="hidden"
                />
              </label>
              <input
                type="number"
                value={catOrder}
                onChange={(e) => setCatOrder(e.target.value)}
                placeholder="Order"
                className="w-16 rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-2.5 py-2 text-xs"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#5A0D3F] px-5 py-2 text-xs font-semibold text-white hover:bg-[#7A1554]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Save Category</span>
          </button>
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {categories.map((cat) => (
            <div
              key={cat.slug}
              className="rounded-2xl bg-white p-4 border border-[#EFE3E9] flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#2A1121] truncate">{cat.name}</p>
                <p className="text-[11px] font-mono text-[#7A5B6B]">{cat.slug}</p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  setErrorMsg(null);
                  try {
                    await deleteAdminCategory(cat.slug);
                    await onReload();
                    setFeedback(`Removed category ${cat.shortName}.`);
                  } catch (err) {
                    setErrorMsg(err instanceof Error ? err.message : 'Cannot delete category.');
                  }
                }}
                className="rounded-full border border-[#E7B5C6] p-2 text-[#A81D63] hover:bg-[#FDF0F3]"
                aria-label={`Delete ${cat.name}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (section === 'banners') {
    return (
      <div className="space-y-6">
        {feedback && (
          <p className="rounded-2xl bg-[#EEF7F1] border border-[#B5DAC3] px-4 py-2.5 text-xs text-[#21593A]">
            {feedback}
          </p>
        )}
        {errorMsg && (
          <p className="rounded-2xl bg-[#FDF0F3] border border-[#E7B5C6] px-4 py-2.5 text-xs text-[#8C1D5E]">
            {errorMsg}
          </p>
        )}

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!bannerTitle.trim()) return;
            setBusy(true);
            try {
              await saveAdminBanner({
                kicker: bannerKicker.trim(),
                title: bannerTitle.trim(),
                subtitle: bannerSubtitle.trim(),
                ctaLabel: bannerCtaLabel.trim() || 'Shop Now',
                ctaLink: bannerCtaLink.trim() || '/shop',
                placement: bannerPlacement,
                imageSource: bannerImageUrl ? 'url' : 'asset',
                imageUrl: bannerImageUrl,
                assetKey: 'hero_starlites_editorial',
                isActive: true,
                sortOrder: banners.length + 1,
              });
              await onReload();
              setBannerTitle('');
              setBannerSubtitle('');
              setBannerImageUrl('');
              setFeedback('Homepage banner added.');
            } catch (err) {
              setErrorMsg(err instanceof Error ? err.message : 'Unable to save banner.');
            } finally {
              setBusy(false);
            }
          }}
          className="rounded-3xl bg-white p-6 border border-[#EFE3E9] space-y-4"
        >
          <h2 className="font-serif text-xl font-semibold text-[#5A0D3F]">
            Add Homepage Banner
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={bannerTitle}
              onChange={(e) => setBannerTitle(e.target.value)}
              placeholder="Banner Headline *"
              className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
            <input
              type="text"
              value={bannerKicker}
              onChange={(e) => setBannerKicker(e.target.value)}
              placeholder="Top Kicker Label"
              className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
            <input
              type="text"
              value={bannerSubtitle}
              onChange={(e) => setBannerSubtitle(e.target.value)}
              placeholder="Subtitle / Description"
              className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                value={bannerPlacement}
                onChange={(e) => setBannerPlacement(e.target.value as 'hero' | 'promo')}
                className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-2.5 py-2 text-xs"
              >
                <option value="hero">Hero Slider</option>
                <option value="promo">Promo Strip</option>
              </select>
              <input
                type="text"
                value={bannerCtaLabel}
                onChange={(e) => setBannerCtaLabel(e.target.value)}
                placeholder="CTA Label"
                className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-2.5 py-2 text-xs"
              />
              <input
                type="text"
                value={bannerCtaLink}
                onChange={(e) => setBannerCtaLink(e.target.value)}
                placeholder="/shop"
                className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-2.5 py-2 text-xs"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#5A0D3F] px-4 py-2 text-xs font-semibold text-[#5A0D3F]">
              <ImagePlus className="h-3.5 w-3.5" />
              <span>{bannerImageUrl ? 'Uploaded Banner Image' : 'Upload Banner Image'}</span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleUploadFor(e, setBannerImageUrl)}
                className="hidden"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#5A0D3F] px-5 py-2 text-xs font-semibold text-white hover:bg-[#7A1554]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Banner</span>
            </button>
          </div>
        </form>

        <div className="space-y-3">
          {banners.map((b) => (
            <div
              key={b.id}
              className="rounded-2xl bg-white p-4 border border-[#EFE3E9] flex items-center justify-between gap-4"
            >
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[#8C1D5E] font-semibold">
                  {b.placement} · {b.kicker}
                </p>
                <p className="text-sm font-semibold text-[#2A1121]">{b.title}</p>
                <p className="text-xs text-[#7A5B6B]">{b.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await deleteAdminBanner(b.id);
                  await onReload();
                }}
                className="rounded-full border border-[#E7B5C6] p-2 text-[#A81D63] hover:bg-[#FDF0F3]"
                aria-label={`Delete banner ${b.title}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (section === 'coupons') {
    return (
      <div className="space-y-6">
        {feedback && (
          <p className="rounded-2xl bg-[#EEF7F1] border border-[#B5DAC3] px-4 py-2.5 text-xs text-[#21593A]">
            {feedback}
          </p>
        )}
        {errorMsg && (
          <p className="rounded-2xl bg-[#FDF0F3] border border-[#E7B5C6] px-4 py-2.5 text-xs text-[#8C1D5E]">
            {errorMsg}
          </p>
        )}

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!couponCode.trim()) return;
            setBusy(true);
            try {
              await saveAdminCoupon({
                code: couponCode.trim().toUpperCase(),
                description: couponDesc.trim() || 'Seasonal store discount',
                discountType: couponType,
                discountValue: Math.max(1, Number(couponValue) || 10),
                minOrderAmount: Math.max(0, Number(couponMinOrder) || 0),
                maxDiscountAmount: couponMaxDisc.trim() ? Number(couponMaxDisc) : null,
                isActive: true,
              });
              await onReload();
              setCouponCode('');
              setCouponDesc('');
              setFeedback('Coupon saved.');
            } catch (err) {
              setErrorMsg(err instanceof Error ? err.message : 'Unable to save coupon.');
            } finally {
              setBusy(false);
            }
          }}
          className="rounded-3xl bg-white p-6 border border-[#EFE3E9] space-y-4"
        >
          <h2 className="font-serif text-xl font-semibold text-[#5A0D3F]">Create Coupon</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
              placeholder="Coupon Code (e.g., FESTIVE15)"
              className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs font-mono uppercase"
            />
            <select
              value={couponType}
              onChange={(e) => setCouponType(e.target.value as 'percent' | 'flat')}
              className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            >
              <option value="percent">Percentage (%)</option>
              <option value="flat">Flat INR (₹)</option>
            </select>
            <input
              type="number"
              value={couponValue}
              onChange={(e) => setCouponValue(e.target.value)}
              placeholder="Discount Value"
              className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs tabular-nums"
            />
            <input
              type="number"
              value={couponMinOrder}
              onChange={(e) => setCouponMinOrder(e.target.value)}
              placeholder="Min Order Amount (₹)"
              className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs tabular-nums"
            />
            <input
              type="number"
              value={couponMaxDisc}
              onChange={(e) => setCouponMaxDisc(e.target.value)}
              placeholder="Max Discount Cap (₹)"
              className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs tabular-nums"
            />
            <input
              type="text"
              value={couponDesc}
              onChange={(e) => setCouponDesc(e.target.value)}
              placeholder="Short description"
              className="rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#5A0D3F] px-5 py-2 text-xs font-semibold text-white hover:bg-[#7A1554]"
          >
            <Check className="h-3.5 w-3.5" />
            <span>Save Coupon</span>
          </button>
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {coupons.map((c) => (
            <div
              key={c.id}
              className="rounded-2xl bg-white p-4 border border-[#EFE3E9] flex items-center justify-between gap-3"
            >
              <div>
                <p className="font-mono text-sm font-bold text-[#5A0D3F]">
                  {c.code}{' '}
                  <span className="font-sans text-xs font-medium text-[#21593A]">
                    ({c.discountType === 'percent' ? `${c.discountValue}% off` : `${formatINR(c.discountValue)} off`})
                  </span>
                </p>
                <p className="text-xs text-[#7A5B6B]">
                  {c.description} · Min {formatINR(c.minOrderAmount)} · Used {c.usedCount} times
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await deleteAdminCoupon(c.id);
                  await onReload();
                }}
                className="rounded-full border border-[#E7B5C6] p-2 text-[#A81D63] hover:bg-[#FDF0F3]"
                aria-label={`Delete coupon ${c.code}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-3xl bg-white border border-[#EFE3E9] overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#FAF3F6] text-[#5A0D3F]">
            <tr>
              <th className="px-4 py-3 font-semibold">Customer</th>
              <th className="px-4 py-3 font-semibold">Phone</th>
              <th className="px-4 py-3 font-semibold">City</th>
              <th className="px-4 py-3 font-semibold">Orders</th>
              <th className="px-4 py-3 font-semibold">Total Spent</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F4EAEF]">
            {customers.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3">
                  <p className="font-semibold text-[#2A1121]">{c.displayName || 'Customer'}</p>
                  <p className="text-[11px] text-[#7A5B6B]">{c.email}</p>
                </td>
                <td className="px-4 py-3 tabular-nums">{c.phone || '—'}</td>
                <td className="px-4 py-3">{c.defaultCity || '—'}</td>
                <td className="px-4 py-3 tabular-nums font-semibold">{c.orderCount}</td>
                <td className="px-4 py-3 tabular-nums font-bold text-[#5A0D3F]">
                  {formatINR(c.totalSpent)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
