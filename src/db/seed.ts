import { count } from 'drizzle-orm';
import { db, withDbRetry } from './index.ts';
import {
  banners,
  categories,
  coupons,
  productImages,
  productVariants,
  products,
  storeSettings,
} from './schema.ts';
import { CATEGORIES } from '../services/catalogLogic.ts';
import { SEED_PRODUCTS } from '../data/seedProducts.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureStoreSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeedIfEmpty().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function runSeedIfEmpty(): Promise<void> {
  // Ensure default store settings row exists
  const [settingsRow] = await withDbRetry('seed_count_store_settings', () =>
    db.select({ total: count() }).from(storeSettings)
  );
  if (Number(settingsRow?.total ?? 0) === 0) {
    await db
      .insert(storeSettings)
      .values({
        id: 'default',
        storeName: 'STARLITES CLOTHING',
        tagline: 'TOGETHER WE SHINE',
        supportEmail: 'starlitesclothing@gmail.com',
        supportPhone: '8807732182',
        whatsappNumber: '918807732182',
        whatsappNotificationsEnabled: true,
        businessAddress: 'E-Pudur, Tiruchirappalli, Tamil Nadu, India',
        flatShippingFee: 79,
        freeShippingThreshold: 999,
        taxEnabled: false,
        taxRatePercent: 0,
        upiQrEnabled: true,
        upiQrImageUrl: '',
        upiIdEnabled: true,
        upiId: '',
        bankTransferEnabled: true,
        bankAccountName: 'STARLITES CLOTHING',
        bankName: '',
        bankAccountNumber: '',
        bankIfscCode: '',
        bankBranch: '',
        codEnabled: true,
        razorpayEnabled: true,
        announcementText:
          'New Arrivals Are Here | Flat 10% Off First Order: SHINE10 | Free Shipping Above ₹999',
      })
      .onConflictDoNothing();
  }

  // Ensure categories exist
  const [catCountRow] = await withDbRetry('seed_count_categories', () =>
    db.select({ total: count() }).from(categories)
  );
  if (Number(catCountRow?.total ?? 0) === 0) {
    await db
      .insert(categories)
      .values(
        CATEGORIES.map((cat, idx) => ({
          slug: cat.slug,
          name: cat.name,
          shortName: cat.shortName,
          subtitle: cat.subtitle ?? '',
          description: cat.description,
          assetKey: cat.assetKey,
          imageUrl: '',
          sortOrder: idx + 1,
          isActive: true,
        }))
      )
      .onConflictDoNothing();
  }

  // Ensure products + variants + images exist
  const [prodCountRow] = await withDbRetry('seed_count_products', () =>
    db.select({ total: count() }).from(products)
  );
  if (Number(prodCountRow?.total ?? 0) === 0) {
    for (const p of SEED_PRODUCTS) {
      await db
        .insert(products)
        .values({
          id: p.id,
          slug: p.slug,
          name: p.name,
          categorySlug: p.category,
          description: p.description,
          fabricCare: p.fabricCare,
          regularPrice: p.originalPrice,
          salePrice: p.sellingPrice,
          status: p.status,
          isFeatured: p.isBestSeller || p.isNewArrival,
          isNewArrival: p.isNewArrival,
          isBestSeller: p.isBestSeller,
          popularityScore: p.popularityScore,
          createdAt: new Date(p.createdAt),
        })
        .onConflictDoNothing();

      if (p.images.length > 0) {
        await db.insert(productImages).values(
          p.images.map((img, idx) => ({
            productId: p.id,
            source: img.source === 'asset' ? 'asset' : 'url',
            assetKey: img.assetKey ?? '',
            url: img.url ?? '',
            alt: img.alt ?? p.name,
            isPrimary: img.isPrimary || idx === 0,
            sortOrder: idx,
          }))
        );
      }

      const variantsToInsert: {
        productId: string;
        size: string;
        colorName: string;
        colorHex: string;
        sku: string;
        stockQuantity: number;
        isActive: boolean;
      }[] = [];

      for (const size of p.sizes) {
        for (const color of p.colors) {
          const cleanCode = color.name.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4);
          variantsToInsert.push({
            productId: p.id,
            size,
            colorName: color.name,
            colorHex: color.hex,
            sku: `${p.id.toUpperCase()}-${size.replace(/\s+/g, '')}-${cleanCode}`,
            stockQuantity: 12,
            isActive: true,
          });
        }
      }

      if (variantsToInsert.length > 0) {
        await db
          .insert(productVariants)
          .values(variantsToInsert)
          .onConflictDoNothing();
      }
    }
  }

  // Ensure banners exist
  const [bannerCountRow] = await withDbRetry('seed_count_banners', () =>
    db.select({ total: count() }).from(banners)
  );
  if (Number(bannerCountRow?.total ?? 0) === 0) {
    await db.insert(banners).values([
      {
        kicker: 'FASHION FOR EVERY VERSION OF YOU',
        title: 'Find Your Everyday Shine',
        subtitle:
          'Comfortable. Stylish. Versatile. Breathable cottons and signature silhouettes crafted for Indian women.',
        ctaLabel: 'Shop the Collection',
        ctaLink: '#/shop',
        placement: 'hero',
        imageSource: 'asset',
        assetKey: 'hero_starlites_editorial',
        imageUrl: '',
        sortOrder: 1,
        isActive: true,
      },
      {
        kicker: 'TOGETHER WE SHINE',
        title: 'Effortless Matching Sets',
        subtitle:
          'Co-ordinated two-piece & three-piece sets tailored for busy mornings, workdays, and warm celebrations.',
        ctaLabel: 'Explore Co-ord Sets',
        ctaLink: '#/category/two-piece-sets',
        placement: 'hero',
        imageSource: 'asset',
        assetKey: 'cat_two_piece_sets',
        imageUrl: '',
        sortOrder: 2,
        isActive: true,
      },
      {
        kicker: 'SOFTNESS THAT STAYS',
        title: 'Restful Nights, Graceful Days',
        subtitle:
          'Explore pure-cotton nightwear, botanical pajamas, and thoughtfully pleated maternity dresses.',
        ctaLabel: 'Shop Nightwear',
        ctaLink: '#/category/nightwear-nighties',
        placement: 'hero',
        imageSource: 'asset',
        assetKey: 'cat_nightwear_nighties',
        imageUrl: '',
        sortOrder: 3,
        isActive: true,
      },
    ]);
  }

  // Ensure starter coupons exist
  const [couponCountRow] = await withDbRetry('seed_count_coupons', () =>
    db.select({ total: count() }).from(coupons)
  );
  if (Number(couponCountRow?.total ?? 0) === 0) {
    await db
      .insert(coupons)
      .values([
        {
          code: 'SHINE10',
          description: '10% off orders above ₹499 (max ₹300 savings)',
          discountType: 'percent',
          discountValue: 10,
          minOrderAmount: 499,
          maxDiscountAmount: 300,
          usageLimit: 500,
          usedCount: 0,
          isActive: true,
        },
        {
          code: 'WELCOME150',
          description: 'Flat ₹150 off on orders ₹1,299 and above',
          discountType: 'flat',
          discountValue: 150,
          minOrderAmount: 1299,
          maxDiscountAmount: null,
          usageLimit: 300,
          usedCount: 0,
          isActive: true,
        },
      ])
      .onConflictDoNothing();
  }
}
