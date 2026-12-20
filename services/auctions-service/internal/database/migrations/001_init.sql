CREATE TABLE IF NOT EXISTS auctions (
  id                 BIGSERIAL PRIMARY KEY,
  item_id            VARCHAR(64)   NOT NULL,
  seller_id          BIGINT        NOT NULL,
  title              VARCHAR(140)  NOT NULL,
  starting_price     NUMERIC(12,2) NOT NULL CHECK (starting_price > 0),
  min_increment      NUMERIC(12,2) NOT NULL CHECK (min_increment > 0),
  current_price      NUMERIC(12,2) NOT NULL,
  highest_bidder_id  BIGINT,
  bid_count          INTEGER       NOT NULL DEFAULT 0,
  status             VARCHAR(20)   NOT NULL DEFAULT 'active'
                     CHECK (status IN ('active', 'closed', 'cancelled', 'settled', 'unpaid')),
  ends_at            TIMESTAMPTZ   NOT NULL,
  closed_at          TIMESTAMPTZ,
  created_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- Um artigo só pode estar num leilão ativo de cada vez.
CREATE UNIQUE INDEX IF NOT EXISTS auctions_active_item_idx ON auctions (item_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS auctions_status_ends_idx ON auctions (status, ends_at);

CREATE TABLE IF NOT EXISTS bids (
  id          BIGSERIAL PRIMARY KEY,
  auction_id  BIGINT        NOT NULL REFERENCES auctions (id) ON DELETE CASCADE,
  bidder_id   BIGINT        NOT NULL,
  amount      NUMERIC(12,2) NOT NULL,
  created_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  UNIQUE (auction_id, amount)
);

CREATE INDEX IF NOT EXISTS bids_auction_idx ON bids (auction_id, created_at DESC);

CREATE TABLE IF NOT EXISTS watchers (
  auction_id  BIGINT      NOT NULL REFERENCES auctions (id) ON DELETE CASCADE,
  user_id     BIGINT      NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (auction_id, user_id)
);

-- Outbox: eventos por enviar, gravados na mesma transação que os dados a que se referem.
CREATE TABLE IF NOT EXISTS outbox (
  id           BIGSERIAL PRIMARY KEY,
  routing_key  VARCHAR(64) NOT NULL,
  message      JSONB       NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
