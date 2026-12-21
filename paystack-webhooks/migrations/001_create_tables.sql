CREATE TABLE payments (
    reference  text PRIMARY KEY,
    email      text NOT NULL,
    amount     bigint NOT NULL CHECK (amount > 0),  -- kobo (1 NGN = 100 kobo)
    currency   text NOT NULL DEFAULT 'NGN',
    status     text NOT NULL DEFAULT 'pending',     -- pending | success | failed
    paid_at    timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- One row per webhook event we have processed. The primary key is the
-- idempotency key: Paystack retries deliveries, and a retry must do nothing.
CREATE TABLE webhook_events (
    event_key   text PRIMARY KEY,                   -- "<event>:<data.id>"
    event_type  text NOT NULL,
    payload     jsonb NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now()
);
