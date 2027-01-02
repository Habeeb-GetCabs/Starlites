import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  role: text('role').notNull().default('customer'), // 'customer' | 'admin'
  phone: text('phone').notNull().default(''),
  defaultAddress: text('default_address').notNull().default(''),
  defaultCity: text('default_city').notNull().default(''),
  defaultPincode: text('default_pincode').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  shortName: text('short_name').notNull(),
  subtitle: text('subtitle').notNull().default(''),
  description: text('description').notNull().default(''),
  assetKey: text('asset_key').notNull().default(''),
  imageUrl: text('image_url').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const products = pgTable('products', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  categorySlug: text('category_slug')
    .notNull()
    .references(() => categories.slug, { onDelete: 'restrict', onUpdate: 'cascade' }),
  description: text('description').notNull().default(''),
  fabricCare: text('fabric_care').notNull().default(''),
  regularPrice: integer('regular_price').notNull(),
  salePrice: integer('sale_price').notNull(),
  status: text('status').notNull().default('active'), // 'active' | 'draft' | 'out_of_stock'
  isFeatured: boolean('is_featured').notNull().default(false),
  isNewArrival: boolean('is_new_arrival').notNull().default(false),
  isBestSeller: boolean('is_best_seller').notNull().default(false),
  popularityScore: integer('popularity_score').notNull().default(50),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const productVariants = pgTable(
  'product_variants',
  {
    id: serial('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    size: text('size').notNull(),
    colorName: text('color_name').notNull(),
    colorHex: text('color_hex').notNull().default('#5A0D3F'),
    sku: text('sku').notNull().default(''),
    stockQuantity: integer('stock_quantity').notNull().default(0),
    priceOverride: integer('price_override'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('product_variants_unique_combo').on(
      table.productId,
      table.size,
      table.colorName
    ),
  ]
);

export const productImages = pgTable('product_images', {
  id: serial('id').primaryKey(),
  productId: text('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
  source: text('source').notNull().default('url'), // 'asset' | 'url'
  assetKey: text('asset_key').notNull().default(''),
  url: text('url').notNull().default(''),
  alt: text('alt').notNull().default(''),
  isPrimary: boolean('is_primary').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const mediaAssets = pgTable('media_assets', {
  id: text('id').primaryKey(),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  byteSize: integer('byte_size').notNull(),
  dataBase64: text('data_base64').notNull(),
  uploadedByUid: text('uploaded_by_uid').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const coupons = pgTable('coupons', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  description: text('description').notNull().default(''),
  discountType: text('discount_type').notNull().default('percent'), // 'percent' | 'flat'
  discountValue: integer('discount_value').notNull(),
  minOrderAmount: integer('min_order_amount').notNull().default(0),
  maxDiscountAmount: integer('max_discount_amount'),
  usageLimit: integer('usage_limit'),
  usedCount: integer('used_count').notNull().default(0),
  startsAt: timestamp('starts_at'),
  expiresAt: timestamp('expires_at'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const banners = pgTable('banners', {
  id: serial('id').primaryKey(),
  kicker: text('kicker').notNull().default(''),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull().default(''),
  ctaLabel: text('cta_label').notNull().default('Shop Collection'),
  ctaLink: text('cta_link').notNull().default('#/shop'),
  placement: text('placement').notNull().default('hero'), // 'hero' | 'promo'
  imageSource: text('image_source').notNull().default('asset'), // 'asset' | 'url'
  assetKey: text('asset_key').notNull().default(''),
  imageUrl: text('image_url').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const storeSettings = pgTable('store_settings', {
  id: text('id').primaryKey(),
  storeName: text('store_name').notNull().default('STARLITES CLOTHING'),
  tagline: text('tagline').notNull().default('TOGETHER WE SHINE'),
  supportEmail: text('support_email').notNull().default('starlitesclothing@gmail.com'),
  supportPhone: text('support_phone').notNull().default('8807732182'),
  whatsappNumber: text('whatsapp_number').notNull().default('918807732182'),
  whatsappNotificationsEnabled: boolean('whatsapp_notifications_enabled')
    .notNull()
    .default(true),
  businessAddress: text('business_address')
    .notNull()
    .default('E-Pudur, Tiruchirappalli, Tamil Nadu, India'),
  flatShippingFee: integer('flat_shipping_fee').notNull().default(79),
  freeShippingThreshold: integer('free_shipping_threshold').notNull().default(999),
  taxEnabled: boolean('tax_enabled').notNull().default(false),
  taxRatePercent: integer('tax_rate_percent').notNull().default(0),
  upiQrEnabled: boolean('upi_qr_enabled').notNull().default(true),
  upiQrImageUrl: text('upi_qr_image_url').notNull().default(''),
  upiIdEnabled: boolean('upi_id_enabled').notNull().default(true),
  upiId: text('upi_id').notNull().default(''),
  bankTransferEnabled: boolean('bank_transfer_enabled').notNull().default(true),
  bankAccountName: text('bank_account_name').notNull().default('STARLITES CLOTHING'),
  bankName: text('bank_name').notNull().default(''),
  bankAccountNumber: text('bank_account_number').notNull().default(''),
  bankIfscCode: text('bank_ifsc_code').notNull().default(''),
  bankBranch: text('bank_branch').notNull().default(''),
  codEnabled: boolean('cod_enabled').notNull().default(true),
  razorpayEnabled: boolean('razorpay_enabled').notNull().default(true),
  announcementText: text('announcement_text')
    .notNull()
    .default('New Arrivals Are Here | Flat 10% Off First Order: SHINE10 | Free Shipping Above ₹999'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const orders = pgTable('orders', {
  id: text('id').primaryKey(),
  orderCode: text('order_code').notNull().unique(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  customerUid: text('customer_uid'),
  isGuest: boolean('is_guest').notNull().default(true),
  customerEmail: text('customer_email'),
  customerName: text('customer_name').notNull(),
  phone: text('phone').notNull(),
  address: text('address').notNull(),
  city: text('city').notNull(),
  pincode: text('pincode').notNull(),
  notes: text('notes').notNull().default(''),
  paymentMethod: text('payment_method').notNull(), // 'upi_qr' | 'upi_id' | 'bank_transfer' | 'cod' | 'razorpay'
  paymentStatus: text('payment_status').notNull().default('pending'), // 'pending' | 'pending_verification' | 'paid' | 'failed' | 'refunded' | 'cancelled'
  paymentReference: text('payment_reference').notNull().default(''),
  status: text('status').notNull().default('pending'), // 'pending' | 'confirmed' | 'packed' | 'shipped' | 'delivered' | 'cancelled'
  razorpayOrderId: text('razorpay_order_id'),
  razorpayPaymentId: text('razorpay_payment_id'),
  razorpaySignature: text('razorpay_signature'),
  couponCode: text('coupon_code'),
  discountAmount: integer('discount_amount').notNull().default(0),
  itemCount: integer('item_count').notNull(),
  subtotal: integer('subtotal').notNull(),
  shippingFee: integer('shipping_fee').notNull(),
  taxAmount: integer('tax_amount').notNull().default(0),
  grandTotal: integer('grand_total').notNull(),
  courierName: text('courier_name').notNull().default(''),
  trackingNumber: text('tracking_number').notNull().default(''),
  trackingUrl: text('tracking_url').notNull().default(''),
  adminNote: text('admin_note').notNull().default(''),
  stockDeducted: boolean('stock_deducted').notNull().default(false),
  paidAt: timestamp('paid_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const orderItems = pgTable('order_items', {
  id: serial('id').primaryKey(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  productId: text('product_id').notNull(),
  variantId: integer('variant_id').references(() => productVariants.id, {
    onDelete: 'set null',
  }),
  productName: text('product_name').notNull(),
  size: text('size').notNull(),
  colorName: text('color_name').notNull(),
  colorHex: text('color_hex').notNull(),
  unitPrice: integer('unit_price').notNull(),
  quantity: integer('quantity').notNull(),
  lineTotal: integer('line_total').notNull(),
});

export const stockReservations = pgTable('stock_reservations', {
  id: serial('id').primaryKey(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  variantId: integer('variant_id')
    .notNull()
    .references(() => productVariants.id, { onDelete: 'cascade' }),
  quantity: integer('quantity').notNull(),
  status: text('status').notNull().default('active'), // 'active' | 'consumed' | 'released' | 'expired'
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const paymentWebhookEvents = pgTable('payment_webhook_events', {
  id: serial('id').primaryKey(),
  eventKey: text('event_key').notNull().unique(),
  eventType: text('event_type').notNull(),
  razorpayOrderId: text('razorpay_order_id'),
  razorpayPaymentId: text('razorpay_payment_id'),
  payloadJson: text('payload_json').notNull(),
  processedAt: timestamp('processed_at').defaultNow().notNull(),
});

export const stockAdjustments = pgTable('stock_adjustments', {
  id: serial('id').primaryKey(),
  productId: text('product_id').notNull(),
  variantId: integer('variant_id').references(() => productVariants.id, {
    onDelete: 'set null',
  }),
  size: text('size').notNull().default(''),
  colorName: text('color_name').notNull().default(''),
  previousQuantity: integer('previous_quantity').notNull(),
  newQuantity: integer('new_quantity').notNull(),
  quantityDelta: integer('quantity_delta').notNull(),
  reason: text('reason').notNull(),
  note: text('note').notNull().default(''),
  adminUid: text('admin_uid').notNull().default(''),
  adminEmail: text('admin_email').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Relations
export const categoriesRelations = relations(categories, ({ many }) => ({
  products: many(products),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  category: one(categories, {
    fields: [products.categorySlug],
    references: [categories.slug],
  }),
  variants: many(productVariants),
  images: many(productImages),
}));

export const productVariantsRelations = relations(productVariants, ({ one }) => ({
  product: one(products, {
    fields: [productVariants.productId],
    references: [products.id],
  }),
}));

export const productImagesRelations = relations(productImages, ({ one }) => ({
  product: one(products, {
    fields: [productImages.productId],
    references: [products.id],
  }),
}));

export const usersRelations = relations(users, ({ many }) => ({
  orders: many(orders),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, {
    fields: [orders.userId],
    references: [users.id],
  }),
  items: many(orderItems),
  reservations: many(stockReservations),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, {
    fields: [orderItems.orderId],
    references: [orders.id],
  }),
}));

export const stockReservationsRelations = relations(stockReservations, ({ one }) => ({
  order: one(orders, {
    fields: [stockReservations.orderId],
    references: [orders.id],
  }),
  variant: one(productVariants, {
    fields: [stockReservations.variantId],
    references: [productVariants.id],
  }),
}));
