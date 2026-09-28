-- Private application schema: do not expose it through Supabase's Data API.
CREATE SCHEMA IF NOT EXISTS cartbee;
REVOKE ALL ON SCHEMA cartbee FROM PUBLIC;

CREATE TABLE IF NOT EXISTS cartbee.stores (
  id text PRIMARY KEY,
  name text NOT NULL,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$')
);
CREATE TABLE IF NOT EXISTS cartbee.products (
  store_id text NOT NULL REFERENCES cartbee.stores(id),
  id text NOT NULL,
  slug text NOT NULL,
  title text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(metadata) = 'object'),
  PRIMARY KEY (store_id, id),
  UNIQUE (store_id, slug)
);
CREATE TABLE IF NOT EXISTS cartbee.variants (
  store_id text NOT NULL,
  id text NOT NULL,
  product_id text NOT NULL,
  title text NOT NULL,
  sku text NOT NULL,
  amount integer NOT NULL CHECK (amount >= 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  metadata jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(metadata) = 'object'),
  PRIMARY KEY (store_id, id),
  UNIQUE (store_id, sku),
  FOREIGN KEY (store_id, product_id) REFERENCES cartbee.products(store_id, id)
);
CREATE TABLE IF NOT EXISTS cartbee.inventory (
  store_id text NOT NULL,
  variant_id text NOT NULL,
  quantity integer NOT NULL CHECK (quantity >= 0),
  PRIMARY KEY (store_id, variant_id),
  FOREIGN KEY (store_id, variant_id) REFERENCES cartbee.variants(store_id, id)
);
CREATE TABLE IF NOT EXISTS cartbee.carts (
  store_id text NOT NULL REFERENCES cartbee.stores(id),
  id text NOT NULL,
  status text NOT NULL CHECK (status IN ('open','checkout','completed')),
  currency text NOT NULL,
  total bigint NOT NULL CHECK (total BETWEEN 0 AND 9007199254740991),
  token_hash text NOT NULL,
  PRIMARY KEY (store_id, id)
);
CREATE TABLE IF NOT EXISTS cartbee.cart_items (
  store_id text NOT NULL,
  cart_id text NOT NULL,
  variant_id text NOT NULL,
  product_title text NOT NULL,
  variant_title text NOT NULL,
  sku text NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 10000),
  amount integer NOT NULL CHECK (amount >= 0),
  currency text NOT NULL,
  PRIMARY KEY (store_id, cart_id, variant_id),
  FOREIGN KEY (store_id, cart_id) REFERENCES cartbee.carts(store_id, id),
  FOREIGN KEY (store_id, variant_id) REFERENCES cartbee.variants(store_id, id)
);
CREATE TABLE IF NOT EXISTS cartbee.checkouts (
  store_id text NOT NULL,
  id text NOT NULL,
  cart_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('started','completed')),
  currency text NOT NULL,
  total bigint NOT NULL CHECK (total BETWEEN 0 AND 9007199254740991),
  -- An immutable quote, not a duplicate mutable catalog.
  items jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array'),
  PRIMARY KEY (store_id, id),
  UNIQUE (store_id, cart_id),
  FOREIGN KEY (store_id, cart_id) REFERENCES cartbee.carts(store_id, id)
);
CREATE TABLE IF NOT EXISTS cartbee.orders (
  store_id text NOT NULL,
  id text NOT NULL,
  checkout_id text NOT NULL,
  cart_id text NOT NULL,
  status text NOT NULL CHECK (status = 'placed'),
  payment_status text NOT NULL CHECK (payment_status = 'pending'),
  currency text NOT NULL,
  total bigint NOT NULL CHECK (total BETWEEN 0 AND 9007199254740991),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (store_id, id),
  UNIQUE (store_id, checkout_id),
  FOREIGN KEY (store_id, checkout_id) REFERENCES cartbee.checkouts(store_id, id),
  FOREIGN KEY (store_id, cart_id) REFERENCES cartbee.carts(store_id, id)
);
CREATE TABLE IF NOT EXISTS cartbee.order_items (
  store_id text NOT NULL,
  order_id text NOT NULL,
  variant_id text NOT NULL,
  product_title text NOT NULL,
  variant_title text NOT NULL,
  sku text NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 10000),
  amount integer NOT NULL CHECK (amount >= 0),
  currency text NOT NULL,
  PRIMARY KEY (store_id, order_id, variant_id),
  FOREIGN KEY (store_id, order_id) REFERENCES cartbee.orders(store_id, id)
);
CREATE TABLE IF NOT EXISTS cartbee.events (
  sequence bigserial PRIMARY KEY,
  id text NOT NULL UNIQUE,
  store_id text NOT NULL REFERENCES cartbee.stores(id),
  envelope jsonb NOT NULL,
  dispatched boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS events_store_sequence ON cartbee.events(store_id, sequence);
CREATE INDEX IF NOT EXISTS events_pending ON cartbee.events(sequence) WHERE NOT dispatched;
CREATE TABLE IF NOT EXISTS cartbee.idempotency (
  store_id text NOT NULL REFERENCES cartbee.stores(id),
  key text NOT NULL,
  fingerprint text NOT NULL,
  result jsonb NOT NULL,
  PRIMARY KEY (store_id, key)
);
REVOKE ALL ON ALL TABLES IN SCHEMA cartbee FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA cartbee FROM PUBLIC;