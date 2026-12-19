CREATE TABLE IF NOT EXISTS orders (
  id           SERIAL PRIMARY KEY,
  auction_id   VARCHAR(64)   NOT NULL UNIQUE,
  item_id      VARCHAR(64)   NOT NULL,
  buyer_id     INTEGER       NOT NULL,
  seller_id    INTEGER       NOT NULL,
  amount       NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  status       VARCHAR(20)   NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'paid', 'shipped', 'expired', 'cancelled')),
  due_at       TIMESTAMPTZ   NOT NULL,
  paid_at      TIMESTAMPTZ,
  shipped_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS orders_buyer_idx ON orders (buyer_id);
CREATE INDEX IF NOT EXISTS orders_seller_idx ON orders (seller_id);
CREATE INDEX IF NOT EXISTS orders_pending_due_idx ON orders (due_at) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS payments (
  id           SERIAL PRIMARY KEY,
  order_id     INTEGER       NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  amount       NUMERIC(12,2) NOT NULL,
  method       VARCHAR(30)   NOT NULL,
  reference    VARCHAR(64)   NOT NULL UNIQUE,
  created_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- Outbox: eventos por enviar, gravados na mesma transação que os dados a que se referem.
CREATE TABLE IF NOT EXISTS outbox (
  id           BIGSERIAL PRIMARY KEY,
  routing_key  VARCHAR(64) NOT NULL,
  message      JSONB       NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
