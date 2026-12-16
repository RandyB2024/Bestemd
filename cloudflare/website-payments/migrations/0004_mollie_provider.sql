-- Additive migration: preserve all existing Stripe orders and fulfillment tasks.
ALTER TABLE website_payment_orders ADD COLUMN payment_provider TEXT NOT NULL DEFAULT 'stripe' CHECK(payment_provider IN ('stripe','mollie'));
ALTER TABLE website_payment_orders ADD COLUMN mollie_payment_id TEXT;
CREATE UNIQUE INDEX website_payment_orders_mollie_id ON website_payment_orders(mollie_payment_id);
ALTER TABLE website_payment_orders ADD COLUMN shipping_amount_cents INTEGER CHECK(shipping_amount_cents>=0);
ALTER TABLE website_payment_orders ADD COLUMN shipping_country TEXT CHECK(shipping_country IN ('NL','BE'));
ALTER TABLE website_payment_orders ADD COLUMN gross_amount_cents INTEGER CHECK(gross_amount_cents>=0);
ALTER TABLE website_payment_orders ADD COLUMN vat_amount_cents INTEGER CHECK(vat_amount_cents>=0);
ALTER TABLE website_payment_orders ADD COLUMN vat_rate INTEGER CHECK(vat_rate IN (9,21));
ALTER TABLE website_payment_orders ADD COLUMN payment_return_token TEXT;
CREATE UNIQUE INDEX website_payment_orders_return_token ON website_payment_orders(payment_return_token);
ALTER TABLE website_payment_orders ADD COLUMN mollie_webhook_verified_at TEXT;
