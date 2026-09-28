-- Operator Surface & CMS Primitives Migration
ALTER TABLE cartbee.products ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived'));
ALTER TABLE cartbee.products ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE cartbee.products ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE cartbee.products ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE cartbee.variants ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE cartbee.variants ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE cartbee.stores ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(metadata) = 'object');
ALTER TABLE cartbee.stores ADD COLUMN IF NOT EXISTS reservation_ms integer NOT NULL DEFAULT 900000 CHECK (reservation_ms BETWEEN 1000 AND 86400000);
ALTER TABLE cartbee.stores ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS cartbee.content_entries (
  store_id text NOT NULL REFERENCES cartbee.stores(id),
  id text NOT NULL,
  type text NOT NULL,
  slug text NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','published','archived')),
  data jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(data) = 'object'),
  metadata jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (store_id, id),
  UNIQUE (store_id, type, slug)
);

CREATE INDEX IF NOT EXISTS content_entries_lookup ON cartbee.content_entries(store_id, type, status);

REVOKE ALL ON ALL TABLES IN SCHEMA cartbee FROM PUBLIC;
