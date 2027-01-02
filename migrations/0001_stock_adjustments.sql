-- STARLITES CLOTHING — Standalone Non-Destructive Migration
-- Adds stock_adjustments audit table for Quick Stock Adjustment and order stock tracking.
-- Safe to run multiple times (IF NOT EXISTS). Does NOT alter or drop any existing tables/data.

CREATE TABLE IF NOT EXISTS stock_adjustments (
  id SERIAL PRIMARY KEY,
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
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_adjustments_variant_created
  ON stock_adjustments (variant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stock_adjustments_product_created
  ON stock_adjustments (product_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stock_adjustments_created
  ON stock_adjustments (created_at DESC);
