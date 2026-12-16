DROP TRIGGER mollie_test_paid;
CREATE TABLE mollie_test_tasks_v2(order_id TEXT NOT NULL REFERENCES mollie_test_orders(id),kind TEXT NOT NULL CHECK(kind IN ('paperback','ebook','masterclass')),status TEXT NOT NULL DEFAULT 'pending',PRIMARY KEY(order_id,kind));
INSERT INTO mollie_test_tasks_v2(order_id,kind,status) SELECT order_id,kind,status FROM mollie_test_tasks;
DROP TABLE mollie_test_tasks;
ALTER TABLE mollie_test_tasks_v2 RENAME TO mollie_test_tasks;
CREATE TRIGGER mollie_test_paid AFTER UPDATE OF status ON mollie_test_orders WHEN NEW.status='paid' AND OLD.status<>'paid' BEGIN
INSERT OR IGNORE INTO mollie_test_tasks(order_id,kind) SELECT NEW.id,'paperback' WHERE NEW.sku IN ('book_paperback','book_bundle');
INSERT OR IGNORE INTO mollie_test_tasks(order_id,kind) SELECT NEW.id,'ebook' WHERE NEW.sku IN ('book_ebook','book_bundle');
INSERT OR IGNORE INTO mollie_test_tasks(order_id,kind) SELECT NEW.id,'masterclass' WHERE NEW.sku='masterclass_2027_01_25';
END;
