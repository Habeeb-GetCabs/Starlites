import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  Clock,
  History,
  Minus,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import {
  adjustAdminVariantStock,
  fetchAdminInventoryHistory,
} from '../../services/apiClient';
import { getCategoryLabel, getPrimaryImage } from '../../services/catalogLogic';
import {
  LOW_STOCK_THRESHOLD,
  STOCK_ADJUSTMENT_REASONS,
  classifyVariantStock,
  computeAdjustedStock,
  summarizeInventory,
  type StockAdjustmentMode,
} from '../../services/inventoryLogic';
import type {
  CategoryInfo,
  Product,
  ProductVariant,
  StockAdjustmentReason,
  StockAdjustmentRecord,
} from '../../types/store';
import { ResolvedImage } from '../ResolvedImage';

interface AdminInventoryTabProps {
  products: Product[];
  categories: CategoryInfo[];
  onReload: () => Promise<void>;
}

type StockFilter = 'all' | 'low' | 'out' | 'in';

interface FlattenedVariantRow {
  product: Product;
  variant: ProductVariant;
  stockState: 'out' | 'low' | 'in';
}

export const AdminInventoryTab: React.FC<AdminInventoryTabProps> = ({
  products,
  categories,
  onReload,
}) => {
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState<string>(products[0]?.id ?? '');
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(null);
  const [mode, setMode] = useState<StockAdjustmentMode>('delta');
  const [exactInput, setExactInput] = useState('0');
  const [deltaInput, setDeltaInput] = useState('-1');
  const [reason, setReason] = useState<StockAdjustmentReason>('Physical shop sale');
  const [note, setNote] = useState('');
  const [confirmPending, setConfirmPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err' | 'warn'; text: string } | null>(
    null
  );

  const [tableSearch, setTableSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const [history, setHistory] = useState<StockAdjustmentRecord[]>([]);
  const [historyTableReady, setHistoryTableReady] = useState<boolean>(true);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);

  const summary = useMemo(() => summarizeInventory(products), [products]);

  const matchingProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) =>
      `${p.name} ${p.slug} ${p.category} ${(p.variants ?? []).map((v) => v.sku).join(' ')}`
        .toLowerCase()
        .includes(q)
    );
  }, [products, productSearch]);

  const selectedProduct = useMemo(() => {
    return (
      products.find((p) => p.id === selectedProductId) ??
      matchingProducts[0] ??
      products[0] ??
      null
    );
  }, [products, selectedProductId, matchingProducts]);

  const selectedProductVariants = useMemo(
    () => (selectedProduct?.variants ?? []).filter((v) => v.isActive),
    [selectedProduct]
  );

  const selectedVariant = useMemo(() => {
    if (!selectedProductVariants.length) return null;
    return (
      selectedProductVariants.find((v) => v.id === selectedVariantId) ??
      selectedProductVariants[0] ??
      null
    );
  }, [selectedProductVariants, selectedVariantId]);

  useEffect(() => {
    if (selectedProduct && selectedProduct.id !== selectedProductId) {
      setSelectedProductId(selectedProduct.id);
    }
  }, [selectedProduct, selectedProductId]);

  useEffect(() => {
    if (selectedVariant) {
      setExactInput(String(selectedVariant.stockQuantity));
      setConfirmPending(false);
    }
  }, [selectedVariant?.id, selectedVariant?.stockQuantity]);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await fetchAdminInventoryHistory({ limit: 40 });
      setHistory(res.history);
      setHistoryTableReady(res.tableReady);
    } catch {
      // Non-blocking: quick stock adjustment still works even if history request fails
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const adjustmentPreview = useMemo(() => {
    if (!selectedVariant) return null;
    const rawValue = mode === 'set' ? Number(exactInput) : Number(deltaInput);
    return computeAdjustedStock({
      currentStock: selectedVariant.stockQuantity,
      mode,
      value: rawValue,
    });
  }, [selectedVariant, mode, exactInput, deltaInput]);

  const applyQuickDelta = (delta: number) => {
    setMode('delta');
    setDeltaInput(String(delta));
    setConfirmPending(false);
    setFeedback(null);
  };

  const handleSaveAdjustment = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedVariant || !adjustmentPreview) return;

    if (!adjustmentPreview.valid) {
      setFeedback({ type: 'err', text: adjustmentPreview.error ?? 'Invalid stock quantity.' });
      return;
    }

    if (adjustmentPreview.delta === 0) {
      setFeedback({ type: 'warn', text: 'Stock quantity is unchanged.' });
      return;
    }

    if (adjustmentPreview.requiresConfirmation && !confirmPending) {
      setConfirmPending(true);
      setFeedback(null);
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const payload =
        mode === 'set'
          ? {
              stockQuantity: adjustmentPreview.nextStock,
              expectedStock: selectedVariant.stockQuantity,
              reason,
              note: note.trim(),
            }
          : {
              delta: adjustmentPreview.delta,
              expectedStock: selectedVariant.stockQuantity,
              reason,
              note: note.trim(),
            };

      const res = await adjustAdminVariantStock(selectedVariant.id, payload);
      setConfirmPending(false);
      setNote('');
      setDeltaInput('-1');

      if (res.auditRecorded) {
        setFeedback({
          type: 'ok',
          text: `Updated ${res.variant.productName} (${res.variant.size}, ${res.variant.colorName}): ${res.variant.previousStock} → ${res.variant.stockQuantity}.`,
        });
      } else {
        setFeedback({
          type: 'warn',
          text: `Stock updated (${res.variant.previousStock} → ${res.variant.stockQuantity}). Audit log table is not yet created — run migrations/0001_stock_adjustments.sql to record history.`,
        });
      }

      await Promise.all([onReload(), loadHistory()]);
    } catch (err) {
      setConfirmPending(false);
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update stock.',
      });
    } finally {
      setSaving(false);
    }
  };

  const flattenedRows = useMemo<FlattenedVariantRow[]>(() => {
    const q = tableSearch.trim().toLowerCase();
    const rows: FlattenedVariantRow[] = [];
    for (const product of products) {
      if (categoryFilter !== 'all' && product.category !== categoryFilter) continue;
      for (const variant of product.variants ?? []) {
        if (!variant.isActive) continue;
        const stockState = classifyVariantStock(variant.availableStock ?? variant.stockQuantity);
        if (stockFilter !== 'all' && stockState !== stockFilter) continue;
        if (
          q &&
          !`${product.name} ${variant.sku} ${variant.size} ${variant.colorName} ${product.category}`
            .toLowerCase()
            .includes(q)
        ) {
          continue;
        }
        rows.push({ product, variant, stockState });
      }
    }
    return rows.sort((a, b) => a.variant.stockQuantity - b.variant.stockQuantity);
  }, [products, tableSearch, stockFilter, categoryFilter]);

  const handleLoadIntoEditor = (productId: string, variantId: number) => {
    setSelectedProductId(productId);
    setSelectedVariantId(variantId);
    setMode('delta');
    setDeltaInput('-1');
    setConfirmPending(false);
    setFeedback(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl bg-white p-4 border border-[#EFE3E9]">
          <div className="flex items-center justify-between text-[#7A5B6B]">
            <span className="text-[11px] font-semibold uppercase tracking-wider">
              Total Stock Units
            </span>
            <PackageCheck className="h-4 w-4 text-[#21593A]" />
          </div>
          <p className="mt-1 font-serif text-2xl font-bold text-[#5A0D3F] tabular-nums">
            {summary.totalStockUnits}
          </p>
          <p className="text-[11px] text-[#7A5B6B]">{summary.totalVariants} active variants</p>
        </div>

        <div className="rounded-2xl bg-white p-4 border border-[#EFE3E9]">
          <div className="flex items-center justify-between text-[#7A5B6B]">
            <span className="text-[11px] font-semibold uppercase tracking-wider">
              Low Stock (≤{LOW_STOCK_THRESHOLD})
            </span>
            <AlertTriangle className="h-4 w-4 text-[#9B6B16]" />
          </div>
          <p className="mt-1 font-serif text-2xl font-bold text-[#9B6B16] tabular-nums">
            {summary.lowStockVariants}
          </p>
          <p className="text-[11px] text-[#7A5B6B]">variants running low</p>
        </div>

        <div className="rounded-2xl bg-white p-4 border border-[#EFE3E9]">
          <div className="flex items-center justify-between text-[#7A5B6B]">
            <span className="text-[11px] font-semibold uppercase tracking-wider">Out of Stock</span>
            <AlertTriangle className="h-4 w-4 text-[#A81D63]" />
          </div>
          <p className="mt-1 font-serif text-2xl font-bold text-[#A81D63] tabular-nums">
            {summary.outOfStockVariants}
          </p>
          <p className="text-[11px] text-[#7A5B6B]">variants at 0 units</p>
        </div>

        <div className="rounded-2xl bg-white p-4 border border-[#EFE3E9]">
          <div className="flex items-center justify-between text-[#7A5B6B]">
            <span className="text-[11px] font-semibold uppercase tracking-wider">
              Archived Products
            </span>
            <Archive className="h-4 w-4 text-[#5A0D3F]" />
          </div>
          <p className="mt-1 font-serif text-2xl font-bold text-[#5A0D3F] tabular-nums">
            {summary.archivedProducts}
          </p>
          <p className="text-[11px] text-[#7A5B6B]">{summary.activeProducts} live on storefront</p>
        </div>
      </div>

      {/* QUICK STOCK ADJUSTMENT (Mobile-First Card) */}
      <form
        onSubmit={handleSaveAdjustment}
        className="rounded-3xl bg-white border border-[#E7D3DC] p-5 sm:p-7 space-y-5 shadow-xs"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#EFE3E9] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F8EEF2] text-[#5A0D3F]">
              <SlidersHorizontal className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-serif text-xl sm:text-2xl font-semibold text-[#5A0D3F]">
                Quick Stock Adjustment
              </h2>
              <p className="text-xs text-[#7A5B6B]">
                Update physical shop sales &amp; restocks safely from your phone. Negative stock is
                blocked.
              </p>
            </div>
          </div>
        </div>

        {feedback && (
          <div
            className={`rounded-2xl border px-4 py-3 text-xs font-medium ${
              feedback.type === 'ok'
                ? 'border-[#B5DAC3] bg-[#EEF7F1] text-[#21593A]'
                : feedback.type === 'warn'
                ? 'border-[#DFB968] bg-[#FDF4E6] text-[#8C5B12]'
                : 'border-[#E7B5C6] bg-[#FDF0F3] text-[#8C1D5E]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Product Search & Selector */}
          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-[#2A1121]">
              1. Find &amp; Select Product
            </label>
            <div className="relative">
              <Search className="h-4 w-4 text-[#8E6F80] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Search product name or SKU..."
                className="w-full rounded-xl border border-[#DFC9D4] bg-[#FDFBF9] pl-9 pr-3.5 py-2.5 text-sm focus:border-[#5A0D3F] focus:outline-none"
              />
            </div>
            <select
              value={selectedProduct?.id ?? ''}
              onChange={(e) => {
                setSelectedProductId(e.target.value);
                setSelectedVariantId(null);
                setConfirmPending(false);
              }}
              className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3.5 py-2.5 text-sm focus:border-[#5A0D3F] focus:outline-none"
            >
              {matchingProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.status === 'draft' ? 'Archived' : `${p.totalStock ?? 0} units`})
                </option>
              ))}
            </select>

            {selectedProduct && (
              <div className="flex items-center gap-3 rounded-2xl bg-[#FDFBF9] border border-[#EFE3E9] p-2.5">
                <div className="h-14 w-11 shrink-0 overflow-hidden rounded-lg bg-[#F4ECE7]">
                  <ResolvedImage image={getPrimaryImage(selectedProduct)} alt={selectedProduct.name} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#2A1121] truncate">
                    {selectedProduct.name}
                  </p>
                  <p className="text-[11px] text-[#7A5B6B]">
                    {getCategoryLabel(selectedProduct.category, categories)} ·{' '}
                    {selectedProductVariants.length} active variants
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Variant Selector */}
          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-[#2A1121]">
              2. Choose Size / Colour Variant
            </label>
            <select
              value={selectedVariant?.id ?? ''}
              onChange={(e) => {
                setSelectedVariantId(Number(e.target.value));
                setConfirmPending(false);
              }}
              disabled={!selectedProductVariants.length}
              className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3.5 py-2.5 text-sm focus:border-[#5A0D3F] focus:outline-none disabled:opacity-60"
            >
              {selectedProductVariants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.size} · {v.colorName} — {v.stockQuantity} in stock ({v.sku})
                </option>
              ))}
            </select>

            {selectedVariant && (
              <div className="rounded-2xl bg-[#FAF3F6] border border-[#E7D3DC] px-4 py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7A5B6B]">
                    Current Stock
                  </p>
                  <p className="text-sm font-semibold text-[#2A1121]">
                    {selectedVariant.size} · {selectedVariant.colorName}
                  </p>
                  <p className="font-mono text-[11px] text-[#7A5B6B]">{selectedVariant.sku}</p>
                </div>
                <div className="text-right">
                  <span className="font-serif text-3xl font-bold text-[#5A0D3F] tabular-nums">
                    {selectedVariant.stockQuantity}
                  </span>
                  <p className="text-[10px] font-semibold uppercase text-[#7A5B6B]">units</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Mode Toggle & Quick Buttons */}
        {selectedVariant && (
          <div className="space-y-4 pt-2 border-t border-[#EFE3E9]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-full border border-[#DFC9D4] bg-[#FDFBF9] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('delta');
                    setConfirmPending(false);
                  }}
                  className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'delta'
                      ? 'bg-[#5A0D3F] text-white'
                      : 'text-[#4E2A3E] hover:bg-[#F8EEF2]'
                  }`}
                >
                  Increase / Decrease
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('set');
                    setExactInput(String(selectedVariant.stockQuantity));
                    setConfirmPending(false);
                  }}
                  className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'set'
                      ? 'bg-[#5A0D3F] text-white'
                      : 'text-[#4E2A3E] hover:bg-[#F8EEF2]'
                  }`}
                >
                  Set Exact Quantity
                </button>
              </div>

              {adjustmentPreview && (
                <div className="rounded-xl bg-[#FDFBF9] border border-[#E7D3DC] px-3.5 py-2 text-xs font-semibold tabular-nums">
                  <span className="text-[#7A5B6B]">Preview: </span>
                  <span className="text-[#2A1121]">{selectedVariant.stockQuantity}</span>
                  <span className="mx-1.5 text-[#7A5B6B]">→</span>
                  <span
                    className={
                      !adjustmentPreview.valid
                        ? 'text-[#A81D63]'
                        : adjustmentPreview.nextStock === 0
                        ? 'text-[#A81D63]'
                        : 'text-[#21593A]'
                    }
                  >
                    {adjustmentPreview.valid ? adjustmentPreview.nextStock : 'Invalid'}
                  </span>
                  {adjustmentPreview.valid && adjustmentPreview.delta !== 0 && (
                    <span className="ml-1.5 text-[#5A0D3F]">
                      ({adjustmentPreview.delta > 0 ? `+${adjustmentPreview.delta}` : adjustmentPreview.delta})
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div>
                <label className="block text-xs font-semibold text-[#2A1121] mb-1.5">
                  {mode === 'set' ? 'New Exact Stock Quantity' : 'Change By (+/- Units)'}
                </label>
                {mode === 'set' ? (
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    step={1}
                    value={exactInput}
                    onChange={(e) => {
                      setExactInput(e.target.value);
                      setConfirmPending(false);
                    }}
                    className="w-full rounded-xl border border-[#DFC9D4] bg-white px-4 py-2.5 text-base font-semibold tabular-nums focus:border-[#5A0D3F] focus:outline-none"
                  />
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => applyQuickDelta((Number(deltaInput) || 0) - 1)}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DFC9D4] bg-white text-[#5A0D3F] hover:bg-[#F8EEF2]"
                        aria-label="Decrease delta by 1"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <input
                        type="number"
                        step={1}
                        value={deltaInput}
                        onChange={(e) => {
                          setDeltaInput(e.target.value);
                          setConfirmPending(false);
                        }}
                        className="w-full text-center rounded-xl border border-[#DFC9D4] bg-white px-3 py-2.5 text-base font-semibold tabular-nums focus:border-[#5A0D3F] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => applyQuickDelta((Number(deltaInput) || 0) + 1)}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DFC9D4] bg-white text-[#5A0D3F] hover:bg-[#F8EEF2]"
                        aria-label="Increase delta by 1"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[-5, -2, -1, 1, 5, 10].map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => applyQuickDelta(val)}
                          className={`rounded-full px-3 py-1 text-xs font-semibold border transition-colors ${
                            Number(deltaInput) === val
                              ? 'border-[#5A0D3F] bg-[#5A0D3F] text-white'
                              : val < 0
                              ? 'border-[#E7B5C6] bg-[#FDF0F3] text-[#8C1D5E] hover:bg-[#FAE1E8]'
                              : 'border-[#B5DAC3] bg-[#EEF7F1] text-[#21593A] hover:bg-[#DCF0E4]'
                          }`}
                        >
                          {val > 0 ? `+${val}` : val}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#2A1121] mb-1.5">Reason</label>
                <select
                  value={reason}
                  onChange={(e) => setReason(e.target.value as StockAdjustmentReason)}
                  className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3.5 py-2.5 text-sm focus:border-[#5A0D3F] focus:outline-none"
                >
                  {STOCK_ADJUSTMENT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#2A1121] mb-1.5">
                  Optional Note
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={400}
                  placeholder="e.g., Walk-in bill #142"
                  className="w-full rounded-xl border border-[#DFC9D4] bg-white px-3.5 py-2.5 text-sm focus:border-[#5A0D3F] focus:outline-none"
                />
              </div>
            </div>

            {adjustmentPreview && !adjustmentPreview.valid && (
              <p className="rounded-xl border border-[#E7B5C6] bg-[#FDF0F3] px-3.5 py-2 text-xs font-medium text-[#8C1D5E]">
                {adjustmentPreview.error}
              </p>
            )}

            {confirmPending && adjustmentPreview?.confirmationReason && (
              <div className="rounded-2xl border border-[#DFB968] bg-[#FDF4E6] px-4 py-3 text-xs text-[#734A0E] space-y-2">
                <p className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>Confirm Large Stock Reduction</span>
                </p>
                <p>{adjustmentPreview.confirmationReason}</p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveAdjustment()}
                    className="rounded-full bg-[#8C1D5E] px-5 py-2 text-xs font-semibold text-white hover:bg-[#6E1549] disabled:opacity-60"
                  >
                    {saving ? 'Updating...' : 'Yes, Confirm Stock Update'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmPending(false)}
                    className="rounded-full border border-[#DFB968] bg-white px-4 py-2 text-xs font-semibold text-[#734A0E]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {!confirmPending && (
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving || !adjustmentPreview?.valid || adjustmentPreview.delta === 0}
                  className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-full bg-[#5A0D3F] px-7 py-3 text-sm font-semibold text-white hover:bg-[#7A1554] disabled:opacity-50"
                >
                  <Check className="h-4 w-4" />
                  <span>{saving ? 'Saving Stock...' : 'Save Stock Adjustment'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </form>

      {/* Variant Stock Table */}
      <div className="rounded-3xl bg-white border border-[#EFE3E9] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="font-serif text-xl font-semibold text-[#5A0D3F]">
            All Variant Stock ({flattenedRows.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-56">
              <Search className="h-3.5 w-3.5 text-[#8E6F80] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Filter SKU, size, colour..."
                className="w-full rounded-full border border-[#DFC9D4] bg-[#FDFBF9] pl-8 pr-3 py-1.5 text-xs focus:border-[#5A0D3F] focus:outline-none"
              />
            </div>
            <select
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as StockFilter)}
              className="rounded-full border border-[#DFC9D4] bg-white px-3 py-1.5 text-xs focus:border-[#5A0D3F] focus:outline-none"
            >
              <option value="all">All Stock Levels</option>
              <option value="low">Low Stock (≤{LOW_STOCK_THRESHOLD})</option>
              <option value="out">Out of Stock (0)</option>
              <option value="in">In Stock (&gt;{LOW_STOCK_THRESHOLD})</option>
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-full border border-[#DFC9D4] bg-white px-3 py-1.5 text-xs focus:border-[#5A0D3F] focus:outline-none"
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.shortName}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto max-h-96 rounded-2xl border border-[#EFE3E9]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#FAF3F6] text-[#5A0D3F] sticky top-0">
              <tr>
                <th className="px-3.5 py-2.5">Product</th>
                <th className="px-3.5 py-2.5">Variant</th>
                <th className="px-3.5 py-2.5">SKU</th>
                <th className="px-3.5 py-2.5 text-right">Stock</th>
                <th className="px-3.5 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F4EAEF] bg-white">
              {flattenedRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[#7A5B6B]">
                    No variants match the selected filters.
                  </td>
                </tr>
              ) : (
                flattenedRows.map(({ product, variant, stockState }) => (
                  <tr key={variant.id} className="hover:bg-[#FDFBF9]">
                    <td className="px-3.5 py-2.5">
                      <p className="font-semibold text-[#2A1121]">{product.name}</p>
                      <p className="text-[11px] text-[#7A5B6B]">
                        {getCategoryLabel(product.category, categories)}
                        {product.status === 'draft' && ' · Archived'}
                      </p>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-full border border-black/15"
                          style={{ backgroundColor: variant.colorHex }}
                        />
                        <span>
                          {variant.size} · {variant.colorName}
                        </span>
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[11px] text-[#7A5B6B]">
                      {variant.sku}
                    </td>
                    <td className="px-3.5 py-2.5 text-right tabular-nums">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          stockState === 'out'
                            ? 'bg-[#FDF0F3] text-[#A81D63]'
                            : stockState === 'low'
                            ? 'bg-[#FDF4E6] text-[#8C5B12]'
                            : 'bg-[#EEF7F1] text-[#21593A]'
                        }`}
                      >
                        {variant.stockQuantity}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleLoadIntoEditor(product.id, variant.id)}
                        className="rounded-full border border-[#D4B4C4] px-3 py-1 text-[11px] font-semibold text-[#5A0D3F] hover:bg-[#F8EEF2]"
                      >
                        Adjust
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit History */}
      <div className="rounded-3xl bg-white border border-[#EFE3E9] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[#5A0D3F]" />
            <h3 className="font-serif text-xl font-semibold text-[#5A0D3F]">
              Stock Adjustment History
            </h3>
          </div>
          <button
            type="button"
            onClick={loadHistory}
            disabled={loadingHistory}
            className="inline-flex items-center gap-1 rounded-full border border-[#DFC9D4] px-3 py-1 text-xs font-semibold text-[#5A0D3F] hover:bg-[#F8EEF2]"
          >
            <RefreshCw className={`h-3 w-3 ${loadingHistory ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {!historyTableReady ? (
          <div className="rounded-2xl border border-[#DFB968] bg-[#FDF4E6] px-4 py-3 text-xs text-[#734A0E] space-y-1">
            <p className="font-semibold">Audit history table is pending migration</p>
            <p>
              Quick stock updates already save safely to your existing database. To keep a full
              audit log of every adjustment, run{' '}
              <code className="font-mono font-semibold">migrations/0001_stock_adjustments.sql</code>{' '}
              against your Cloud SQL database.
            </p>
          </div>
        ) : history.length === 0 ? (
          <p className="rounded-2xl bg-[#FDFBF9] border border-[#EFE3E9] px-4 py-6 text-center text-xs text-[#7A5B6B]">
            No stock adjustments recorded yet.
          </p>
        ) : (
          <div className="space-y-2">
            {history.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-2xl bg-[#FDFBF9] border border-[#EFE3E9] px-4 py-3 text-xs"
              >
                <div className="space-y-0.5">
                  <p className="font-semibold text-[#2A1121]">
                    {entry.productName}{' '}
                    <span className="font-normal text-[#7A5B6B]">
                      ({entry.size}, {entry.colorName})
                    </span>
                  </p>
                  <p className="text-[11px] text-[#7A5B6B]">
                    <span className="font-semibold text-[#5A0D3F]">{entry.reason}</span>
                    {entry.note && <> · {entry.note}</>}
                  </p>
                </div>
                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0 tabular-nums">
                  <span className="font-semibold">
                    {entry.previousQuantity} → {entry.newQuantity}{' '}
                    <span
                      className={
                        entry.quantityDelta >= 0 ? 'text-[#21593A]' : 'text-[#A81D63]'
                      }
                    >
                      ({entry.quantityDelta >= 0 ? `+${entry.quantityDelta}` : entry.quantityDelta})
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] text-[#7A5B6B]">
                    <Clock className="h-3 w-3" />
                    {new Date(entry.createdAt).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
