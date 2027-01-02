-- STARLITES CLOTHING — Cloudflare D1 (SQLite) Reference Schema Blueprint
-- For future low-cost migration from Cloud SQL PostgreSQL to Cloudflare Pages + Workers + D1 + R2.
-- DO NOT apply against production PostgreSQL. Use with `wrangler d1 migrations apply`.

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  asset_key TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category_slug TEXT NOT NULL REFERENCES categories(slug) ON DELETE RESTRICT ON UPDATE CASCADE,
  description TEXT NOT NULL DEFAULT '',
  fabric_care TEXT NOT NULL DEFAULT '',
  regular_price INTEGER NOT NULL,
  sale_price INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'draft' (archived) | 'out_of_stock'
  is_featured INTEGER NOT NULL DEFAULT 0,
  is_new_arrival INTEGER NOT NULL DEFAULT 0,
  is_best_seller INTEGER NOT NULL DEFAULT 0,
  popularity_score INTEGER NOT NULL DEFAULT 50,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS product_variants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE ON UPDATE CASCADE,
  size TEXT NOT NULL,
  color_name TEXT NOT NULL,
  color_hex TEXT NOT NULL DEFAULT '#5A0D3F',
  sku TEXT NOT NULL DEFAULT '',
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  price_override INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(product_id, size, color_name)
);

CREATE TABLE IF NOT EXISTS product_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE ON UPDATE CASCADE,
  source TEXT NOT NULL DEFAULT 'url', -- 'asset' | 'url' (Cloudflare R2 public URL)
  asset_key TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  alt TEXT NOT NULL DEFAULT '',
  is_primary INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS stock_adjustments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL,
  variant_id INTEGER REFERENCES product_variants(id) ON DELETE SET NULL,
  size TEXT NOT NULL DEFAULT '',
  color_name TEXT NOT NULL DEFAULT '',
  previous_quantity INTEGER NOT NULL,
  new_quantity INTEGER NOT NULL,
  quantity_delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  admin_uid TEXT NOT NULL DEFAULT '',
  admin_email TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS store_settings (
  id TEXT PRIMARY KEY,
  store_name TEXT NOT NULL DEFAULT 'STARLITES CLOTHING',
  tagline TEXT NOT NULL DEFAULT 'TOGETHER WE SHINE',
  support_email TEXT NOT NULL DEFAULT 'starlitesclothing@gmail.com',
  support_phone TEXT NOT NULL DEFAULT '8807732182',
  whatsapp_number TEXT NOT NULL DEFAULT '918807732182',
  business_address TEXT NOT NULL DEFAULT 'E-Pudur, Tiruchirappalli, Tamil Nadu, India',
  flat_shipping_fee INTEGER NOT NULL DEFAULT 79,
  free_shipping_threshold INTEGER NOT NULL DEFAULT 999,
  tax_enabled INTEGER NOT NULL DEFAULT 0,
  tax_rate_percent INTEGER NOT NULL DEFAULT 0,
  upi_id TEXT NOT NULL DEFAULT '',
  upi_qr_image_url TEXT NOT NULL DEFAULT '',
  cod_enabled INTEGER NOT NULL DEFAULT 1,
  upi_qr_enabled INTEGER NOT NULL DEFAULT 1,
  upi_id_enabled INTEGER NOT NULL DEFAULT 1,
  bank_transfer_enabled INTEGER NOT NULL DEFAULT 1,
  announcement_text TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_code TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  pincode TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL DEFAULT 'cod',
  payment_status TEXT NOT NULL DEFAULT 'pending',
  status TEXT NOT NULL DEFAULT 'enquiry', -- 'enquiry'|'pending'|'confirmed'|'processing'|'packed'|'shipped'|'delivered'|'cancelled'
  coupon_code TEXT,
  discount_amount INTEGER NOT NULL DEFAULT 0,
  item_count INTEGER NOT NULL,
  subtotal INTEGER NOT NULL,
  shipping_fee INTEGER NOT NULL,
  tax_amount INTEGER NOT NULL DEFAULT 0,
  grand_total INTEGER NOT NULL,
  courier_name TEXT NOT NULL DEFAULT '',
  tracking_number TEXT NOT NULL DEFAULT '',
  tracking_url TEXT NOT NULL DEFAULT '',
  admin_note TEXT NOT NULL DEFAULT '',
  stock_deducted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  variant_id INTEGER REFERENCES product_variants(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  size TEXT NOT NULL,
  color_name TEXT NOT NULL,
  color_hex TEXT NOT NULL,
  unit_price INTEGER NOT NULL,
  quantity INTEGER NOT NULL,
  line_total INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_variants_product ON product_variants(product_id);
CREATE INDEX IF NOT EXISTS idx_adjustments_variant ON stock_adjustments(variant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_code ON orders(order_code);
