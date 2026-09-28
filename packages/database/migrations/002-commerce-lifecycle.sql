ALTER TABLE cartbee.orders DROP CONSTRAINT orders_status_check;
UPDATE cartbee.orders SET status='open' WHERE status='placed';
ALTER TABLE cartbee.orders ADD CHECK (status IN ('open','confirmed','cancelled','completed'));
ALTER TABLE cartbee.orders DROP COLUMN payment_status;

CREATE TABLE cartbee.payments (
  store_id text NOT NULL, id text NOT NULL, order_id text NOT NULL,
  provider text NOT NULL, provider_reference text,
  amount bigint NOT NULL CHECK (amount BETWEEN 0 AND 9007199254740991), currency text NOT NULL,
  state text NOT NULL CHECK (state IN ('pending','requires_action','authorized','captured','failed','cancelled','partially_refunded','refunded')),
  operation text NOT NULL CHECK (operation IN ('create','capture')), operation_key text NOT NULL,
  outcome text CHECK (outcome IN ('SUCCESS','KNOWN_FAILURE','UNKNOWN')),
  started_at timestamptz, reconcile_attempts integer NOT NULL CHECK (reconcile_attempts BETWEEN 0 AND 5),
  next_reconcile_at timestamptz, last_error text,
  input jsonb NOT NULL, metadata jsonb NOT NULL,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  PRIMARY KEY (store_id,id), UNIQUE (store_id,order_id), UNIQUE(store_id,id,order_id),
  UNIQUE (store_id,provider,provider_reference), UNIQUE (store_id,operation_key),
  FOREIGN KEY (store_id,order_id) REFERENCES cartbee.orders(store_id,id)
);
CREATE TABLE cartbee.refunds (
  store_id text NOT NULL, id text NOT NULL, payment_id text NOT NULL, order_id text NOT NULL,
  amount bigint NOT NULL CHECK (amount BETWEEN 1 AND 9007199254740991), currency text NOT NULL,
  reason text NOT NULL, metadata jsonb NOT NULL, provider_reference text,
  state text NOT NULL CHECK (state IN ('pending','completed','failed')),
  operation_key text NOT NULL, outcome text CHECK (outcome IN ('SUCCESS','KNOWN_FAILURE','UNKNOWN')),
  started_at timestamptz, reconcile_attempts integer NOT NULL CHECK (reconcile_attempts BETWEEN 0 AND 5),
  next_reconcile_at timestamptz, last_error text,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  PRIMARY KEY (store_id,id), UNIQUE(store_id,operation_key), UNIQUE(store_id,payment_id,provider_reference),
  FOREIGN KEY (store_id,payment_id,order_id) REFERENCES cartbee.payments(store_id,id,order_id)
);
CREATE TABLE cartbee.reservations (
  store_id text NOT NULL, id text NOT NULL, order_id text NOT NULL,
  state text NOT NULL CHECK (state IN ('reserved','committed','released')),
  expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  PRIMARY KEY(store_id,id), UNIQUE(store_id,order_id),
  FOREIGN KEY (store_id,order_id) REFERENCES cartbee.orders(store_id,id)
);
CREATE TABLE cartbee.fulfillments (
  store_id text NOT NULL, id text NOT NULL, order_id text NOT NULL,
  state text NOT NULL CHECK (state IN ('pending','processing','fulfilled','cancelled')),
  outcome text CHECK (outcome IN ('SUCCESS','KNOWN_FAILURE','UNKNOWN')),
  operation_key text NOT NULL, provider_reference text, metadata jsonb NOT NULL,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  PRIMARY KEY(store_id,id), UNIQUE(store_id,order_id),
  FOREIGN KEY (store_id,order_id) REFERENCES cartbee.orders(store_id,id)
);
CREATE TABLE cartbee.provider_callbacks (
  store_id text NOT NULL REFERENCES cartbee.stores(id), provider text NOT NULL,
  event_id text NOT NULL, fingerprint text NOT NULL, event jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(store_id,provider,event_id)
);
CREATE INDEX reservations_due ON cartbee.reservations(expires_at) WHERE state='reserved';
CREATE INDEX payments_due ON cartbee.payments(next_reconcile_at) WHERE next_reconcile_at IS NOT NULL;
CREATE INDEX refunds_due ON cartbee.refunds(next_reconcile_at) WHERE state='pending';
CREATE INDEX refunds_payment ON cartbee.refunds(store_id,payment_id);

-- The first milestone already deducted this stock. Adopt it as held, never deduct twice.
INSERT INTO cartbee.reservations(store_id,id,order_id,state,expires_at,created_at,updated_at)
SELECT store_id,'legacy:' || id,id,'reserved',created_at + interval '15 minutes',created_at,now()
FROM cartbee.orders;
UPDATE cartbee.idempotency SET result=result || '{"status":"open","paymentId":null,"fulfillmentId":null}'::jsonb
WHERE result->>'status'='placed' AND result ? 'checkoutId';
-- Available inventory can include releases following a stock adjustment.
ALTER TABLE cartbee.inventory ALTER COLUMN quantity TYPE bigint;
ALTER TABLE cartbee.inventory ADD CHECK (quantity <= 9007199254740991);
REVOKE ALL ON ALL TABLES IN SCHEMA cartbee FROM PUBLIC;
