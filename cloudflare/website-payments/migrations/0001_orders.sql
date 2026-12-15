-- BESTEMD / Destination Known online checkout (D1).
-- STAGING ONLY: apply to an isolated D1 database first.
CREATE TABLE IF NOT EXISTS website_payment_orders (
  id TEXT PRIMARY KEY NOT NULL,
  request_key TEXT NOT NULL UNIQUE,
  sku TEXT NOT NULL CHECK(sku IN ('masterclass_2027_01_25','book_ebook','book_paperback','book_bundle')),
  quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 20),
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  stripe_session_id TEXT UNIQUE,
  stripe_session_url TEXT,
  currency TEXT NOT NULL DEFAULT 'eur' CHECK(currency = 'eur'),
  unit_amount_cents INTEGER NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'created'
    CHECK(payment_status IN ('created','checkout_open','pending','paid','failed','expired','refunded')),
  fulfillment_status TEXT NOT NULL DEFAULT 'not_started'
    CHECK(fulfillment_status IN ('not_started','pending','processing','completed','cancelled')),
  stripe_payment_intent_id TEXT,
  shipping_address_json TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  paid_at TEXT
);
CREATE INDEX IF NOT EXISTS website_payment_orders_email_idx ON website_payment_orders(customer_email,created_at);
CREATE INDEX IF NOT EXISTS website_payment_orders_status_idx ON website_payment_orders(payment_status,created_at);
CREATE TABLE IF NOT EXISTS website_payment_webhook_events (
  event_id TEXT PRIMARY KEY NOT NULL,
  event_type TEXT NOT NULL,
  stripe_session_id TEXT,
  received_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- No triggers send goods/emails. Fulfillment requires a separate authenticated process.
