-- BESTEMD only. Additive. Never run on production without separate approval.
CREATE TABLE website_withdrawal_declarations (
  id TEXT PRIMARY KEY NOT NULL,
  request_key TEXT NOT NULL UNIQUE,
  consumer_name TEXT NOT NULL,
  contract_ref TEXT NOT NULL,
  receipt_email TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','processed')),
  receipt_sent_at TEXT,
  receipt_provider_id TEXT,
  next_receipt_attempt_at TEXT NOT NULL,
  receipt_attempt_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX website_withdrawal_receipt_due ON website_withdrawal_declarations(receipt_sent_at,next_receipt_attempt_at);
CREATE INDEX website_withdrawal_review_due ON website_withdrawal_declarations(review_status,submitted_at);
