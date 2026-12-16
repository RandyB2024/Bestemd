ALTER TABLE website_payment_orders ADD COLUMN shipping_amount_cents INTEGER CHECK(shipping_amount_cents IS NULL OR shipping_amount_cents IN (0,440,495,695));
ALTER TABLE website_payment_orders ADD COLUMN shipping_country TEXT CHECK(shipping_country IS NULL OR shipping_country IN ('NL','BE'));
UPDATE website_payment_orders SET shipping_amount_cents=CASE WHEN sku='book_paperback' THEN 440 ELSE 0 END,shipping_country=CASE WHEN sku IN ('book_paperback','book_bundle') THEN 'NL' ELSE NULL END WHERE shipping_amount_cents IS NULL;
