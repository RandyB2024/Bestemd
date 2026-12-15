-- Isolated D1 only. No public endpoints or delivery side effects.
CREATE TABLE IF NOT EXISTS website_payment_fulfillment_tasks (
 order_id TEXT NOT NULL REFERENCES website_payment_orders(id),
 kind TEXT NOT NULL CHECK(kind IN ('paperback','ebook','masterclass')),
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 20),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','cancelled')),
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 completed_at TEXT,
 PRIMARY KEY(order_id,kind),
 CHECK(status <> 'completed' OR completed_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS website_payment_fulfillment_pending_idx ON website_payment_fulfillment_tasks(status,created_at);
CREATE TRIGGER IF NOT EXISTS website_payment_fulfillment_paid
AFTER UPDATE OF payment_status ON website_payment_orders
WHEN NEW.payment_status='paid' AND OLD.payment_status<>'paid'
BEGIN
 INSERT OR IGNORE INTO website_payment_fulfillment_tasks(order_id,kind,quantity)
 SELECT NEW.id,'paperback',NEW.quantity WHERE NEW.sku IN ('book_paperback','book_bundle');
 INSERT OR IGNORE INTO website_payment_fulfillment_tasks(order_id,kind,quantity)
 SELECT NEW.id,'ebook',NEW.quantity WHERE NEW.sku IN ('book_ebook','book_bundle');
 INSERT OR IGNORE INTO website_payment_fulfillment_tasks(order_id,kind,quantity)
 SELECT NEW.id,'masterclass',NEW.quantity WHERE NEW.sku='masterclass_2027_01_25';
END;
INSERT OR IGNORE INTO website_payment_fulfillment_tasks(order_id,kind,quantity)
 SELECT id,'paperback',quantity FROM website_payment_orders WHERE payment_status='paid' AND fulfillment_status IN ('not_started','pending','processing') AND sku IN ('book_paperback','book_bundle');
INSERT OR IGNORE INTO website_payment_fulfillment_tasks(order_id,kind,quantity)
 SELECT id,'ebook',quantity FROM website_payment_orders WHERE payment_status='paid' AND fulfillment_status IN ('not_started','pending','processing') AND sku IN ('book_ebook','book_bundle');
INSERT OR IGNORE INTO website_payment_fulfillment_tasks(order_id,kind,quantity)
 SELECT id,'masterclass',quantity FROM website_payment_orders WHERE payment_status='paid' AND fulfillment_status IN ('not_started','pending','processing') AND sku='masterclass_2027_01_25';
CREATE VIEW IF NOT EXISTS website_payment_pending_fulfillment AS
 SELECT t.order_id,t.kind,t.quantity,t.created_at,o.paid_at,
 CASE t.kind WHEN 'paperback' THEN 'Wacht op verzending' WHEN 'ebook' THEN 'Wacht op e-book' ELSE 'Wacht op deelnamelink' END AS delivery_status
 FROM website_payment_fulfillment_tasks t JOIN website_payment_orders o ON o.id=t.order_id
 WHERE t.status='pending' AND o.payment_status='paid' AND o.fulfillment_status NOT IN ('completed','cancelled');
CREATE VIEW IF NOT EXISTS website_payment_pending_mail_review AS
 SELECT m.order_id,m.created_at FROM website_payment_mail_outbox m JOIN website_payment_orders o ON o.id=m.order_id
 WHERE m.sent_at IS NULL AND o.payment_status='paid' AND m.created_at<=datetime('now','-23 hours');
