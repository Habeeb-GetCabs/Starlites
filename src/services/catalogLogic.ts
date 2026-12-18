import type {
  CategoryInfo,
  CategorySlug,
  Product,
  ProductFilterState,
  ProductSize,
  ProductVariant,
  SortOption,
} from '../types/store';

export const CATEGORIES: CategoryInfo[] = [
  {
    slug: 'innerwear',
    name: "Women's Innerwear",
    shortName: 'Innerwear',
    description:
      'Breathable, soft-touch everyday cotton-modal essentials crafted for gentle all-day support.',
    assetKey: 'cat_innerwear',
    sortOrder: 1,
    isActive: true,
  },
  {
    slug: 'tops-14-plus',
    name: "Women's Tops – Age 14+",
    shortName: 'Tops',
    subtitle: '(14+ Years)',
    description:
      'Fresh printed cotton tunics, embroidered kurtis, and effortless everyday tops for teens and women.',
    assetKey: 'cat_tops_14plus',
    sortOrder: 2,
    isActive: true,
  },
  {
    slug: 'two-piece-sets',
    name: 'Two-Piece Sets',
    shortName: '2 Piece Sets',
    description:
      'Co-ordinated top and trouser sets designed for effortless workdays, travel, and relaxed mornings.',
    assetKey: 'cat_two_piece_sets',
    sortOrder: 3,
    isActive: true,
  },
  {
    slug: 'three-piece-sets',
    name: 'Three-Piece Sets',
    shortName: '3 Piece Sets',
    description:
      'Complete kurta, trouser, and flowing dupatta ensembles suited for family gatherings and celebrations.',
    assetKey: 'cat_three_piece_sets',
    sortOrder: 4,
    isActive: true,
  },
  {
    slug: 'nightwear-nighties',
    name: 'Nightwear and Nighties',
    shortName: 'Nightwear',
    description:
      'Airy pure-cotton nighties and relaxed sleep dresses tailored for restful Indian nights.',
    assetKey: 'cat_nightwear_nighties',
    sortOrder: 5,
    isActive: true,
  },
  {
    slug: 'pajamas',
    name: 'Pajamas',
    shortName: 'Pajamas',
    description:
      'Button-down sleep shirts and soft drawstring lounge trousers in calming botanical prints.',
    assetKey: 'cat_pajamas',
    sortOrder: 6,
    isActive: true,
  },
  {
    slug: 'maternity-wear',
    name: 'Maternity Wear',
    shortName: 'Maternity',
    description:
      'Thoughtfully pleated bump-friendly silhouettes with discreet nursing convenience.',
    assetKey: 'cat_maternity_wear',
    sortOrder: 7,
    isActive: true,
  },
  {
    slug: 'umbrella-long-tops',
    name: 'Umbrella-Style Long Tops',
    shortName: 'Long Tops',
    subtitle: '(Umbrella)',
    description:
      'Gracefully flared Anarkali and umbrella-cut long tops with artisan prints and flattering movement.',
    assetKey: 'cat_long_tops',
    sortOrder: 8,
    isActive: true,
  },
  {
    slug: 'maxi-dresses',
    name: 'Maxi Dresses',
    shortName: 'Maxi Dresses',
    description:
      'Breezy tiered and full-length cotton maxi dresses made for sunlit afternoons and special moments.',
    assetKey: 'cat_maxi_dresses',
    sortOrder: 9,
    isActive: true,
  },
];

export const CATEGORY_MAP: Record<CategorySlug, CategoryInfo> = CATEGORIES.reduce(
  (acc, cat) => {
    acc[cat.slug] = cat;
    return acc;
  },
  {} as Record<CategorySlug, CategoryInfo>
);

export function getCategoryLabel(
  slug: CategorySlug,
  categoriesList: CategoryInfo[] = CATEGORIES
): string {
  return categoriesList.find((c) => c.slug === slug)?.name ?? CATEGORY_MAP[slug]?.name ?? slug;
}

export function getVariantForSelection(
  product: Product,
  size: ProductSize,
  colorName: string
): ProductVariant | null {
  if (!product.variants || product.variants.length === 0) return null;
  return (
    product.variants.find(
      (v) =>
        v.isActive &&
        v.size === size &&
        v.colorName.toLowerCase() === colorName.toLowerCase()
    ) ?? null
  );
}

export function getAvailableStockForSelection(
  product: Product,
  size: ProductSize,
  colorName: string
): number {
  if (product.status === 'out_of_stock' || product.status === 'draft') return 0;
  if (!product.variants || product.variants.length === 0) {
    return 12;
  }
  const variant = getVariantForSelection(product, size, colorName);
  return variant ? Math.max(0, variant.availableStock) : 0;
}

export function isProductPurchasable(product: Product): boolean {
  if (product.status !== 'active') return false;
  if (!product.variants || product.variants.length === 0) return true;
  return product.variants.some((v) => v.isActive && v.availableStock > 0);
}

export function filterProducts(
  products: Product[],
  filters: ProductFilterState,
  categoriesList: CategoryInfo[] = CATEGORIES
): Product[] {
  const normalizedQuery = filters.query.trim().toLowerCase();
  const catMap = new Map(categoriesList.map((c) => [c.slug, c]));

  return products.filter((product) => {
    if (!filters.includeNonActive && product.status === 'draft') {
      return false;
    }

    if (filters.category !== 'all' && product.category !== filters.category) {
      return false;
    }

    if (filters.onlyNewArrivals && !product.isNewArrival) {
      return false;
    }

    if (filters.onlyBestSellers && !product.isBestSeller) {
      return false;
    }

    if (filters.sizes.length > 0) {
      const hasMatchingSize = filters.sizes.some((size) => product.sizes.includes(size));
      if (!hasMatchingSize) return false;
    }

    if (filters.colors.length > 0) {
      const lowerWantedColors = filters.colors.map((c) => c.toLowerCase());
      const hasMatchingColor = product.colors.some((c) =>
        lowerWantedColors.includes(c.name.toLowerCase())
      );
      if (!hasMatchingColor) return false;
    }

    if (filters.minPrice !== null && product.sellingPrice < filters.minPrice) {
      return false;
    }

    if (filters.maxPrice !== null && product.sellingPrice > filters.maxPrice) {
      return false;
    }

    if (normalizedQuery.length > 0) {
      const catInfo = catMap.get(product.category) ?? CATEGORY_MAP[product.category];
      const searchableText = [
        product.name,
        product.description,
        catInfo?.name ?? '',
        catInfo?.shortName ?? '',
        ...product.colors.map((c) => c.name),
      ]
        .join(' ')
        .toLowerCase();

      if (!searchableText.includes(normalizedQuery)) {
        return false;
      }
    }

    return true;
  });
}

export function sortProducts(products: Product[], sortBy: SortOption): Product[] {
  const copy = [...products];
  switch (sortBy) {
    case 'price-asc':
      return copy.sort((a, b) => a.sellingPrice - b.sellingPrice);
    case 'price-desc':
      return copy.sort((a, b) => b.sellingPrice - a.sellingPrice);
    case 'popularity':
      return copy.sort((a, b) => b.popularityScore - a.popularityScore);
    case 'newest':
    default:
      return copy.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
  }
}

export function getRelatedProducts(
  products: Product[],
  currentProduct: Product,
  limit = 4
): Product[] {
  const active = products.filter(
    (p) => p.id !== currentProduct.id && p.status !== 'draft'
  );
  const sameCategory = active.filter((p) => p.category === currentProduct.category);
  const others = active.filter((p) => p.category !== currentProduct.category);
  return [...sameCategory, ...others].slice(0, limit);
}

export function getPrimaryImage(product: Product) {
  return product.images.find((img) => img.isPrimary) ?? product.images[0] ?? null;
}
