CREATE TABLE IF NOT EXISTS website_payment_mail_outbox (
 order_id TEXT PRIMARY KEY NOT NULL REFERENCES website_payment_orders(id),
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 sent_at TEXT,
 provider_id TEXT
);
CREATE INDEX IF NOT EXISTS website_payment_mail_pending_idx ON website_payment_mail_outbox(sent_at,created_at);
