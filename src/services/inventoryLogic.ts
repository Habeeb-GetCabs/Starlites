import type {
  InventorySummary,
  Product,
  StockAdjustmentReason,
} from '../types/store';

export const LOW_STOCK_THRESHOLD = 5;

export const STOCK_ADJUSTMENT_REASONS: StockAdjustmentReason[] = [
  'Physical shop sale',
  'New stock received',
  'Damaged product',
  'Return',
  'Manual correction',
  'Other',
];

export type StockAdjustmentMode = 'set' | 'delta';

export interface StockAdjustmentComputation {
  valid: boolean;
  error?: string;
  nextStock: number;
  delta: number;
  requiresConfirmation: boolean;
  confirmationReason?: string;
}

export function classifyVariantStock(availableStock: number): 'out' | 'low' | 'in' {
  if (availableStock <= 0) return 'out';
  if (availableStock <= LOW_STOCK_THRESHOLD) return 'low';
  return 'in';
}

export function requiresStockReductionConfirmation(
  currentStock: number,
  nextStock: number
): { required: boolean; reason?: string } {
  const reduction = currentStock - nextStock;
  if (reduction <= 0) return { required: false };
  if (nextStock === 0 && currentStock > 0) {
    return {
      required: true,
      reason: `This will mark the variant OUT OF STOCK (reducing from ${currentStock} to 0).`,
    };
  }
  if (reduction >= 5) {
    return {
      required: true,
      reason: `Large reduction of ${reduction} units (${currentStock} → ${nextStock}).`,
    };
  }
  if (currentStock >= 4 && reduction / currentStock >= 0.5) {
    return {
      required: true,
      reason: `Reducing stock by ${Math.round((reduction / currentStock) * 100)}% (${currentStock} → ${nextStock}).`,
    };
  }
  return { required: false };
}

export function computeAdjustedStock(params: {
  currentStock: number;
  mode: StockAdjustmentMode;
  value: number;
}): StockAdjustmentComputation {
  const { currentStock, mode, value } = params;

  if (!Number.isInteger(currentStock) || currentStock < 0) {
    return {
      valid: false,
      error: 'Current stock value is invalid.',
      nextStock: 0,
      delta: 0,
      requiresConfirmation: false,
    };
  }

  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    return {
      valid: false,
      error: 'Please enter a valid whole number.',
      nextStock: currentStock,
      delta: 0,
      requiresConfirmation: false,
    };
  }

  const nextStock = mode === 'set' ? value : currentStock + value;
  if (nextStock < 0) {
    return {
      valid: false,
      error: `Stock cannot be negative. Current stock is ${currentStock}.`,
      nextStock: currentStock,
      delta: 0,
      requiresConfirmation: false,
    };
  }

  if (nextStock > 100000) {
    return {
      valid: false,
      error: 'Stock quantity cannot exceed 100,000 units.',
      nextStock: currentStock,
      delta: 0,
      requiresConfirmation: false,
    };
  }

  const delta = nextStock - currentStock;
  const confirm = requiresStockReductionConfirmation(currentStock, nextStock);

  return {
    valid: true,
    nextStock,
    delta,
    requiresConfirmation: confirm.required,
    confirmationReason: confirm.reason,
  };
}

export function summarizeInventory(products: Product[]): InventorySummary {
  let activeProducts = 0;
  let archivedProducts = 0;
  let totalVariants = 0;
  let totalStockUnits = 0;
  let lowStockVariants = 0;
  let outOfStockVariants = 0;

  for (const product of products) {
    if (product.status === 'draft') {
      archivedProducts += 1;
    } else {
      activeProducts += 1;
    }

    const variants = product.variants ?? [];
    for (const v of variants) {
      if (!v.isActive) continue;
      totalVariants += 1;
      const qty = Math.max(0, v.availableStock ?? v.stockQuantity);
      totalStockUnits += qty;
      if (qty === 0) {
        outOfStockVariants += 1;
      } else if (qty <= LOW_STOCK_THRESHOLD) {
        lowStockVariants += 1;
      }
    }
  }

  return {
    totalProducts: products.length,
    activeProducts,
    archivedProducts,
    totalVariants,
    totalStockUnits,
    lowStockVariants,
    outOfStockVariants,
  };
}
