CREATE TABLE payments (
    tx_ref     text PRIMARY KEY,                    -- our reference, sent to Flutterwave
    email      text NOT NULL,
    amount     bigint NOT NULL CHECK (amount > 0),  -- minor units (kobo): NGN 100.00 = 10000
    currency   text NOT NULL DEFAULT 'NGN',
    status     text NOT NULL DEFAULT 'pending',     -- pending | success
    flw_id     bigint,                              -- Flutterwave's transaction id
    paid_at    timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- One row per webhook event processed. The primary key is the idempotency
-- key: Flutterwave retries deliveries, and a retry must do nothing.
CREATE TABLE webhook_events (
    event_key   text PRIMARY KEY,                   -- "<event>:<data.id>"
    event_type  text NOT NULL,
    payload     jsonb NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now()
);
