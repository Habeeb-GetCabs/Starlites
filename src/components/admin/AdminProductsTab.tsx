import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Check,
  Edit3,
  ImagePlus,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteAdminProduct,
  saveAdminProduct,
  updateAdminProductStatus,
  uploadAdminMedia,
} from '../../services/apiClient';
import { getCategoryLabel, getPrimaryImage } from '../../services/catalogLogic';
import { formatINR } from '../../services/pricingLogic';
import type {
  CategoryInfo,
  Product,
  ProductColor,
  ProductImageRef,
  ProductSize,
  ProductStatus,
} from '../../types/store';
import { ResolvedImage } from '../ResolvedImage';

const ALL_SIZES: ProductSize[] = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', 'Free Size'];

interface VariantDraft {
  size: ProductSize;
  colorName: string;
  colorHex: string;
  sku: string;
  stockQuantity: number;
  priceOverride: string;
  isActive: boolean;
}

interface ProductEditorState {
  id?: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  fabricCare: string;
  sellingPrice: string;
  originalPrice: string;
  status: ProductStatus;
  isFeatured: boolean;
  isNewArrival: boolean;
  isBestSeller: boolean;
  popularityScore: string;
  sizes: ProductSize[];
  colors: ProductColor[];
  variants: VariantDraft[];
  images: ProductImageRef[];
}

function buildSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

async function compressImageForMobileUpload(file: File, maxDim = 1000): Promise<File> {
  if (file.type === 'image/gif') return file;
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const { naturalWidth: w, naturalHeight: h } = img;
      if (!w || !h) {
        resolve(file);
        return;
      }
      const scale = Math.min(1, maxDim / Math.max(w, h));
      const targetW = Math.max(1, Math.round(w * scale));
      const targetH = Math.max(1, Math.round(h * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) {
            resolve(file);
            return;
          }
          const baseName = file.name.replace(/\.[^.]+$/, '') || 'product';
          resolve(new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' }));
        },
        'image/jpeg',
        0.82
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

function buildVariantsMatrix(
  sizes: ProductSize[],
  colors: ProductColor[],
  existing: VariantDraft[],
  slugPrefix: string
): VariantDraft[] {
  const existingMap = new Map(
    existing.map((v) => [`${v.size}__${v.colorName.toLowerCase()}`, v])
  );
  const next: VariantDraft[] = [];
  for (const size of sizes) {
    for (const color of colors) {
      const key = `${size}__${color.name.toLowerCase()}`;
      const prev = existingMap.get(key);
      if (prev) {
        next.push({ ...prev, colorHex: color.hex });
      } else {
        const cleanSlug = (slugPrefix || 'SL').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase();
        const cleanColor = color.name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase();
        next.push({
          size,
          colorName: color.name,
          colorHex: color.hex,
          sku: `${cleanSlug}-${size.replace(/\s+/g, '')}-${cleanColor}`,
          stockQuantity: 0,
          priceOverride: '',
          isActive: true,
        });
      }
    }
  }
  return next;
}

function createEmptyEditor(categories: CategoryInfo[]): ProductEditorState {
  const defaultSizes: ProductSize[] = ['S', 'M', 'L', 'XL'];
  const defaultColors: ProductColor[] = [{ name: 'Deep Plum', hex: '#5A0D3F' }];
  return {
    name: '',
    slug: '',
    category: categories[0]?.slug || 'tops-14-plus',
    description: '',
    fabricCare: '100% Breathable Cotton · Gentle cold wash',
    sellingPrice: '799',
    originalPrice: '999',
    status: 'active',
    isFeatured: false,
    isNewArrival: true,
    isBestSeller: false,
    popularityScore: '75',
    sizes: defaultSizes,
    colors: defaultColors,
    variants: buildVariantsMatrix(defaultSizes, defaultColors, [], 'NEW'),
    images: [],
  };
}

function editorFromProduct(product: Product): ProductEditorState {
  const sizes = product.sizes.length > 0 ? product.sizes : (['M'] as ProductSize[]);
  const colors =
    product.colors.length > 0
      ? product.colors
      : [{ name: 'Deep Plum', hex: '#5A0D3F' }];

  const existingVariants: VariantDraft[] = (product.variants ?? []).map((v) => ({
    size: v.size,
    colorName: v.colorName,
    colorHex: v.colorHex,
    sku: v.sku,
    stockQuantity: v.stockQuantity,
    priceOverride: v.priceOverride !== null ? String(v.priceOverride) : '',
    isActive: v.isActive,
  }));

  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    category: product.category,
    description: product.description,
    fabricCare: product.fabricCare,
    sellingPrice: String(product.sellingPrice),
    originalPrice: String(product.originalPrice),
    status: product.status,
    isFeatured: Boolean(product.isFeatured),
    isNewArrival: product.isNewArrival,
    isBestSeller: product.isBestSeller,
    popularityScore: String(product.popularityScore),
    sizes,
    colors,
    variants:
      existingVariants.length > 0
        ? buildVariantsMatrix(sizes, colors, existingVariants, product.slug)
        : buildVariantsMatrix(sizes, colors, [], product.slug),
    images: product.images.map((img) => ({ ...img })),
  };
}

interface AdminProductsTabProps {
  products: Product[];
  categories: CategoryInfo[];
  onReload: () => Promise<void>;
}

export const AdminProductsTab: React.FC<AdminProductsTabProps> = ({
  products,
  categories,
  onReload,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [editor, setEditor] = useState<ProductEditorState | null>(null);
  const [newColorName, setNewColorName] = useState('');
  const [newColorHex, setNewColorHex] = useState('#8C1D5E');
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [bulkStockInput, setBulkStockInput] = useState('12');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyDeleteId, setBusyDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (q && !`${p.name} ${p.slug} ${p.description}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [products, search, categoryFilter]);

  const handleToggleSize = (size: ProductSize) => {
    if (!editor) return;
    const exists = editor.sizes.includes(size);
    const nextSizes = exists
      ? editor.sizes.filter((s) => s !== size)
      : [...editor.sizes, size];
    if (nextSizes.length === 0) return;
    setEditor({
      ...editor,
      sizes: nextSizes,
      variants: buildVariantsMatrix(nextSizes, editor.colors, editor.variants, editor.slug),
    });
  };

  const handleAddColor = () => {
    if (!editor) return;
    const name = newColorName.trim();
    if (!name) return;
    if (editor.colors.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      setNewColorName('');
      return;
    }
    const nextColors = [...editor.colors, { name, hex: newColorHex }];
    setEditor({
      ...editor,
      colors: nextColors,
      variants: buildVariantsMatrix(editor.sizes, nextColors, editor.variants, editor.slug),
    });
    setNewColorName('');
  };

  const handleRemoveColor = (name: string) => {
    if (!editor || editor.colors.length <= 1) return;
    const nextColors = editor.colors.filter((c) => c.name !== name);
    setEditor({
      ...editor,
      colors: nextColors,
      variants: buildVariantsMatrix(editor.sizes, nextColors, editor.variants, editor.slug),
    });
  };

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!editor || !e.target.files || e.target.files.length === 0) return;
    setUploadingImage(true);
    setFeedback(null);
    try {
      const files = Array.from(e.target.files);
      const uploaded: ProductImageRef[] = [];
      for (const file of files) {
        const compressed = await compressImageForMobileUpload(file, 1000);
        const saved = await uploadAdminMedia(compressed);
        uploaded.push({
          id: saved.id,
          source: 'url',
          url: saved.url,
          isPrimary: editor.images.length === 0 && uploaded.length === 0,
        });
      }
      setEditor((prev) => (prev ? { ...prev, images: [...prev.images, ...uploaded] } : prev));
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to upload image.',
      });
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleAddImageUrl = () => {
    if (!editor || !imageUrlInput.trim()) return;
    const nextImg: ProductImageRef = {
      id: `url-${Date.now()}`,
      source: 'url',
      url: imageUrlInput.trim(),
      isPrimary: editor.images.length === 0,
    };
    setEditor({ ...editor, images: [...editor.images, nextImg] });
    setImageUrlInput('');
  };

  const handleSetPrimaryImage = (idx: number) => {
    if (!editor) return;
    setEditor({
      ...editor,
      images: editor.images.map((img, i) => ({ ...img, isPrimary: i === idx })),
    });
  };

  const handleRemoveImage = (idx: number) => {
    if (!editor) return;
    const next = editor.images.filter((_, i) => i !== idx);
    if (next.length > 0 && !next.some((i) => i.isPrimary)) {
      next[0] = { ...next[0], isPrimary: true };
    }
    setEditor({ ...editor, images: next });
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor) return;
    if (!editor.name.trim()) {
      setFeedback({ type: 'err', text: 'Product name is required.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      await saveAdminProduct({
        id: editor.id,
        slug: editor.slug.trim() || buildSlug(editor.name),
        name: editor.name.trim(),
        category: editor.category,
        description: editor.description.trim() || editor.name.trim(),
        fabricCare: editor.fabricCare.trim() || '100% Cotton',
        sellingPrice: Math.max(1, Math.round(Number(editor.sellingPrice) || 0)),
        originalPrice: Math.max(1, Math.round(Number(editor.originalPrice) || Number(editor.sellingPrice) || 0)),
        status: editor.status,
        isFeatured: editor.isFeatured,
        isNewArrival: editor.isNewArrival,
        isBestSeller: editor.isBestSeller,
        popularityScore: Math.max(0, Math.round(Number(editor.popularityScore) || 50)),
        variants: editor.variants.map((v) => ({
          size: v.size,
          colorName: v.colorName,
          colorHex: v.colorHex,
          sku: v.sku.trim(),
          stockQuantity: Math.max(0, Math.round(Number(v.stockQuantity) || 0)),
          priceOverride:
            v.priceOverride.trim() && Number(v.priceOverride) > 0
              ? Math.round(Number(v.priceOverride))
              : null,
          isActive: v.isActive,
        })),
        images: editor.images.map((img) => ({
          source: img.source === 'asset' ? 'asset' : 'url',
          assetKey: img.assetKey,
          url: img.url,
          isPrimary: img.isPrimary,
          alt: img.alt || editor.name.trim(),
        })),
      });

      await onReload();
      setEditor(null);
      setFeedback({ type: 'ok', text: 'Product and variant inventory saved.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save product.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProduct = async (product: Product) => {
    setBusyDeleteId(product.id);
    setFeedback(null);
    try {
      await deleteAdminProduct(product.id);
      await onReload();
      setFeedback({ type: 'ok', text: `Archived "${product.name}". Edit the draft and set it to Active to restore the same product after restocking.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete product.',
      });
    } finally {
      setBusyDeleteId(null);
    }
  };

  const handleToggleArchive = async (product: Product) => {
    const nextStatus: ProductStatus = product.status === 'draft' ? 'active' : 'draft';
    setBusyDeleteId(product.id);
    setFeedback(null);
    try {
      await updateAdminProductStatus(product.id, nextStatus);
      await onReload();
      setFeedback({
        type: 'ok',
        text:
          nextStatus === 'draft'
            ? `Archived "${product.name}" (hidden from storefront).`
            : `Restored "${product.name}" back to storefront.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update product status.',
      });
    } finally {
      setBusyDeleteId(null);
    }
  };

  return (
    <div className="space-y-6">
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

      {editor ? (
        <form
          onSubmit={handleSaveProduct}
          className="rounded-3xl bg-white border border-[#EFE3E9] p-6 sm:p-8 space-y-6"
        >
          <div className="flex items-center justify-between border-b border-[#EFE3E9] pb-4">
            <h2 className="font-serif text-2xl font-semibold text-[#5A0D3F]">
              {editor.id ? `Edit Product: ${editor.name}` : 'Add New Dress / Garment'}
            </h2>
            <button
              type="button"
              onClick={() => setEditor(null)}
              className="inline-flex items-center gap-1 rounded-full border border-[#DFC9D4] px-4 py-1.5 text-xs font-semibold text-[#5A0D3F] hover:bg-[#F8EEF2]"
            >
              <X className="h-3.5 w-3.5" />
              <span>Cancel</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#2A1121] mb-1">Product Name *</label>
              <input
                type="text"
                value={editor.name}
                onChange={(e) => {
                  const name = e.target.value;
                  setEditor({
                    ...editor,
                    name,
                    slug: editor.id ? editor.slug : buildSlug(name),
                  });
                }}
                placeholder="e.g., Rose Cotton Tiered Maxi Dress"
                className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-sm focus:border-[#5A0D3F] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#2A1121] mb-1">Slug</label>
              <input
                type="text"
                value={editor.slug}
                onChange={(e) => setEditor({ ...editor, slug: e.target.value })}
                className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-sm font-mono focus:border-[#5A0D3F] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#2A1121] mb-1">Category</label>
              <select
                value={editor.category}
                onChange={(e) => setEditor({ ...editor, category: e.target.value })}
                className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-sm focus:border-[#5A0D3F] focus:outline-none"
              >
                {categories.map((cat) => (
                  <option key={cat.slug} value={cat.slug}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#2A1121] mb-1">Status</label>
              <select
                value={editor.status}
                onChange={(e) => setEditor({ ...editor, status: e.target.value as ProductStatus })}
                className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-sm focus:border-[#5A0D3F] focus:outline-none"
              >
                <option value="active">Active (Live on Storefront)</option>
                <option value="draft">Draft (Hidden from Customers)</option>
                <option value="out_of_stock">Out of Stock</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#2A1121] mb-1">
                Sale / Selling Price (₹) *
              </label>
              <input
                type="number"
                value={editor.sellingPrice}
                onChange={(e) => setEditor({ ...editor, sellingPrice: e.target.value })}
                className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-sm tabular-nums focus:border-[#5A0D3F] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#2A1121] mb-1">
                Regular / MRP Price (₹)
              </label>
              <input
                type="number"
                value={editor.originalPrice}
                onChange={(e) => setEditor({ ...editor, originalPrice: e.target.value })}
                className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-sm tabular-nums focus:border-[#5A0D3F] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#2A1121] mb-1">Description</label>
              <textarea
                rows={3}
                value={editor.description}
                onChange={(e) => setEditor({ ...editor, description: e.target.value })}
                className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-sm focus:border-[#5A0D3F] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#2A1121] mb-1">
                Fabric &amp; Care Instructions
              </label>
              <textarea
                rows={3}
                value={editor.fabricCare}
                onChange={(e) => setEditor({ ...editor, fabricCare: e.target.value })}
                className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] px-3.5 py-2 text-sm focus:border-[#5A0D3F] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#2A1121]">
              <input
                type="checkbox"
                checked={editor.isNewArrival}
                onChange={(e) => setEditor({ ...editor, isNewArrival: e.target.checked })}
                className="accent-[#5A0D3F]"
              />
              <span>New Arrival</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#2A1121]">
              <input
                type="checkbox"
                checked={editor.isBestSeller}
                onChange={(e) => setEditor({ ...editor, isBestSeller: e.target.checked })}
                className="accent-[#5A0D3F]"
              />
              <span>Best Seller</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#2A1121]">
              <input
                type="checkbox"
                checked={editor.isFeatured}
                onChange={(e) => setEditor({ ...editor, isFeatured: e.target.checked })}
                className="accent-[#5A0D3F]"
              />
              <span>Featured</span>
            </label>
          </div>

          {/* Multi-Image Uploader */}
          <div className="rounded-2xl border border-[#EFE3E9] bg-[#FDFBF9] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#5A0D3F]">Product Photos</p>
                <p className="text-[11px] text-[#7A5B6B]">
                  Upload JPG/PNG/WebP images directly or paste an image URL.
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#5A0D3F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7A1554]">
                <ImagePlus className="h-3.5 w-3.5" />
                <span>{uploadingImage ? 'Uploading...' : 'Upload Photos'}</span>
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={handleUploadFiles}
                  className="hidden"
                />
              </label>
            </div>

            <div className="flex gap-2">
              <input
                type="url"
                value={imageUrlInput}
                onChange={(e) => setImageUrlInput(e.target.value)}
                placeholder="Or paste external image URL..."
                className="flex-1 rounded-full border border-[#DFC9D4] bg-white px-4 py-1.5 text-xs focus:border-[#5A0D3F] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddImageUrl}
                className="rounded-full border border-[#5A0D3F] px-4 py-1.5 text-xs font-semibold text-[#5A0D3F] hover:bg-[#F8EEF2]"
              >
                Add URL
              </button>
            </div>

            {editor.images.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 pt-2">
                {editor.images.map((img, idx) => (
                  <div
                    key={`${img.id}-${idx}`}
                    className={`relative rounded-xl overflow-hidden border-2 bg-white ${
                      img.isPrimary ? 'border-[#5A0D3F]' : 'border-[#EFE3E9]'
                    }`}
                  >
                    <div className="aspect-[3/4]">
                      <ResolvedImage image={img} alt="Product preview" />
                    </div>
                    <div className="flex items-center justify-between px-1.5 py-1 bg-white text-[10px]">
                      <button
                        type="button"
                        onClick={() => handleSetPrimaryImage(idx)}
                        className="font-semibold text-[#5A0D3F]"
                      >
                        {img.isPrimary ? 'Primary' : 'Set Main'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveImage(idx)}
                        className="text-[#A81D63]"
                        aria-label="Remove image"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Sizes & Colours + Variant Inventory Matrix */}
          <div className="rounded-2xl border border-[#EFE3E9] bg-[#FDFBF9] p-4 space-y-4">
            <div>
              <p className="text-xs font-semibold text-[#5A0D3F] mb-2">Available Sizes</p>
              <div className="flex flex-wrap gap-2">
                {ALL_SIZES.map((sz) => {
                  const active = editor.sizes.includes(sz);
                  return (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => handleToggleSize(sz)}
                      className={`rounded-full px-3.5 py-1 text-xs font-semibold border transition-colors ${
                        active
                          ? 'bg-[#5A0D3F] text-white border-[#5A0D3F]'
                          : 'bg-white text-[#4E2A3E] border-[#DFC9D4]'
                      }`}
                    >
                      {sz}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-[#5A0D3F] mb-2">Available Colours</p>
              <div className="flex flex-wrap gap-2 mb-2.5">
                {editor.colors.map((c) => (
                  <span
                    key={c.name}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#DFC9D4] px-3 py-1 text-xs"
                  >
                    <span
                      className="h-3 w-3 rounded-full border border-black/15"
                      style={{ backgroundColor: c.hex }}
                    />
                    <span>{c.name}</span>
                    {editor.colors.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveColor(c.name)}
                        aria-label={`Remove ${c.name}`}
                        className="text-[#A81D63]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={newColorName}
                  onChange={(e) => setNewColorName(e.target.value)}
                  placeholder="New colour (e.g., Ivory)"
                  className="rounded-full border border-[#DFC9D4] bg-white px-3.5 py-1.5 text-xs focus:border-[#5A0D3F] focus:outline-none"
                />
                <input
                  type="color"
                  value={newColorHex}
                  onChange={(e) => setNewColorHex(e.target.value)}
                  aria-label="Colour Hex"
                  className="h-8 w-10 cursor-pointer rounded border border-[#DFC9D4] bg-white"
                />
                <button
                  type="button"
                  onClick={handleAddColor}
                  className="rounded-full border border-[#5A0D3F] px-3.5 py-1.5 text-xs font-semibold text-[#5A0D3F] hover:bg-[#F8EEF2]"
                >
                  + Add Colour
                </button>
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <p className="text-xs font-semibold text-[#5A0D3F]">
                  Size × Colour Variant Inventory ({editor.variants.length} combinations)
                </p>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    value={bulkStockInput}
                    onChange={(e) => setBulkStockInput(e.target.value)}
                    className="w-16 rounded-lg border border-[#DFC9D4] bg-white px-2 py-1 text-xs tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = Math.max(0, Math.round(Number(bulkStockInput) || 0));
                      setEditor({
                        ...editor,
                        variants: editor.variants.map((v) => ({ ...v, stockQuantity: val })),
                      });
                    }}
                    className="rounded-lg border border-[#DFC9D4] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#5A0D3F] hover:bg-[#F8EEF2]"
                  >
                    Set All Stock
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto max-h-72 border border-[#EFE3E9] rounded-xl bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAF3F6] text-[#5A0D3F]">
                    <tr>
                      <th className="px-3 py-2">Size</th>
                      <th className="px-3 py-2">Colour</th>
                      <th className="px-3 py-2">SKU</th>
                      <th className="px-3 py-2">Stock Qty</th>
                      <th className="px-3 py-2">Price Override (₹)</th>
                      <th className="px-3 py-2">Active</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F4EAEF]">
                    {editor.variants.map((variant, idx) => (
                      <tr key={`${variant.size}-${variant.colorName}`}>
                        <td className="px-3 py-2 font-semibold">{variant.size}</td>
                        <td className="px-3 py-2">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="h-2.5 w-2.5 rounded-full border border-black/15"
                              style={{ backgroundColor: variant.colorHex }}
                            />
                            <span>{variant.colorName}</span>
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            value={variant.sku}
                            onChange={(e) => {
                              const next = [...editor.variants];
                              next[idx] = { ...variant, sku: e.target.value };
                              setEditor({ ...editor, variants: next });
                            }}
                            className="w-32 rounded border border-[#DFC9D4] px-2 py-1 text-[11px] font-mono"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min={0}
                            value={variant.stockQuantity}
                            onChange={(e) => {
                              const next = [...editor.variants];
                              next[idx] = {
                                ...variant,
                                stockQuantity: Math.max(0, Number(e.target.value) || 0),
                              };
                              setEditor({ ...editor, variants: next });
                            }}
                            className="w-20 rounded border border-[#DFC9D4] px-2 py-1 text-xs tabular-nums"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min={0}
                            placeholder="Base price"
                            value={variant.priceOverride}
                            onChange={(e) => {
                              const next = [...editor.variants];
                              next[idx] = { ...variant, priceOverride: e.target.value };
                              setEditor({ ...editor, variants: next });
                            }}
                            className="w-24 rounded border border-[#DFC9D4] px-2 py-1 text-xs tabular-nums"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={variant.isActive}
                            onChange={(e) => {
                              const next = [...editor.variants];
                              next[idx] = { ...variant, isActive: e.target.checked };
                              setEditor({ ...editor, variants: next });
                            }}
                            className="accent-[#5A0D3F]"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setEditor(null)}
              className="rounded-full border border-[#DFC9D4] px-6 py-2.5 text-xs font-semibold text-[#4E2A3E]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#5A0D3F] px-7 py-2.5 text-xs font-semibold text-white hover:bg-[#7A1554] disabled:opacity-60"
            >
              <Check className="h-4 w-4" />
              <span>{saving ? 'Saving Product...' : 'Save Product & Inventory'}</span>
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 flex-1">
              <div className="relative flex-1 min-w-[220px] max-w-sm">
                <Search className="h-4 w-4 text-[#8E6F80] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search products by name..."
                  className="w-full rounded-full border border-[#DFC9D4] bg-white pl-9 pr-4 py-2 text-xs focus:border-[#5A0D3F] focus:outline-none"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-full border border-[#DFC9D4] bg-white px-4 py-2 text-xs focus:border-[#5A0D3F] focus:outline-none"
              >
                <option value="all">All Categories ({products.length})</option>
                {categories.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.shortName}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => setEditor(createEmptyEditor(categories))}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#5A0D3F] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#7A1554]"
            >
              <Plus className="h-4 w-4" />
              <span>Add New Product</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3">
            {filteredProducts.map((product) => {
              const primary = getPrimaryImage(product);
              const totalStock =
                product.totalStock ??
                (product.variants ?? []).reduce((s, v) => s + v.availableStock, 0);

              return (
                <div
                  key={product.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl bg-white p-4 border border-[#EFE3E9]"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="h-16 w-12 shrink-0 overflow-hidden rounded-xl bg-[#F8F3EF]">
                      <ResolvedImage image={primary} alt={product.name} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-[#2A1121] truncate">
                          {product.name}
                        </h3>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                            product.status === 'active'
                              ? 'bg-[#EEF7F1] text-[#21593A]'
                              : product.status === 'draft'
                              ? 'bg-[#FDF4E6] text-[#8C5B12]'
                              : 'bg-[#FDF0F3] text-[#A81D63]'
                          }`}
                        >
                          {product.status}
                        </span>
                        {product.isNewArrival && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-[#F8EEF2] px-2 py-0.5 text-[10px] text-[#5A0D3F]">
                            <Sparkles className="h-2.5 w-2.5" /> New
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#7A5B6B] mt-0.5">
                        {getCategoryLabel(product.category, categories)} ·{' '}
                        <strong className="text-[#5A0D3F] tabular-nums">
                          {formatINR(product.sellingPrice)}
                        </strong>{' '}
                        <span className="line-through opacity-75">
                          {formatINR(product.originalPrice)}
                        </span>{' '}
                        · Stock: <strong className="tabular-nums">{totalStock}</strong> units (
                        {product.variants?.length ?? 0} variants)
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditor(editorFromProduct(product))}
                      className="inline-flex items-center gap-1 rounded-full border border-[#D4B4C4] px-3.5 py-1.5 text-xs font-semibold text-[#5A0D3F] hover:bg-[#F8EEF2]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Edit &amp; Stock</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyDeleteId === product.id}
                      onClick={() => handleToggleArchive(product)}
                      className="inline-flex items-center gap-1 rounded-full border border-[#DFB968] px-3 py-1.5 text-xs font-medium text-[#734A0E] hover:bg-[#FDF4E6] disabled:opacity-60"
                    >
                      {product.status === 'draft' ? (
                        <>
                          <ArchiveRestore className="h-3.5 w-3.5" />
                          <span>Restore</span>
                        </>
                      ) : (
                        <>
                          <Archive className="h-3.5 w-3.5" />
                          <span>Archive</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={busyDeleteId === product.id}
                      onClick={() => handleDeleteProduct(product)}
                      className="inline-flex items-center gap-1 rounded-full border border-[#E7B5C6] px-3 py-1.5 text-xs font-medium text-[#A81D63] hover:bg-[#FDF0F3]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Archive</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
