-- ============================================================================
-- Finora — Complete Schema Bootstrap (Oracle Autonomous DB / Portable SQL)
-- Run once against an empty schema to create all Finora tables & indexes.
-- Version: 2.0 (Phase 1+ ready)
-- ============================================================================

CREATE TABLE users (
  id              VARCHAR2(36) PRIMARY KEY,
  name            VARCHAR2(120) NOT NULL,
  email           VARCHAR2(254) NOT NULL UNIQUE,
  password_hash   VARCHAR2(255) NOT NULL,
  profile_image   VARCHAR2(500),
  account_status  VARCHAR2(20) DEFAULT 'active' NOT NULL CHECK (account_status IN ('active', 'suspended', 'deleted')),
  created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  updated_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE refresh_tokens (
  id              VARCHAR2(36) PRIMARY KEY,
  user_id         VARCHAR2(36) NOT NULL REFERENCES users(id),
  token_hash      VARCHAR2(64) NOT NULL UNIQUE,
  expires_at      TIMESTAMP WITH TIME ZONE NOT NULL,
  revoked_at      TIMESTAMP WITH TIME ZONE,
  replaced_by_id  VARCHAR2(36),
  created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE categories (
  id              VARCHAR2(36) PRIMARY KEY,
  user_id         VARCHAR2(36) REFERENCES users(id),
  parent_id       VARCHAR2(36) REFERENCES categories(id),
  name            VARCHAR2(80) NOT NULL,
  type            VARCHAR2(10) NOT NULL CHECK (type IN ('income', 'expense', 'asset')),
  icon            VARCHAR2(60),
  color           VARCHAR2(30),
  is_default      NUMBER(1) DEFAULT 0 NOT NULL CHECK (is_default IN (0, 1)),
  version         INTEGER DEFAULT 1 NOT NULL,
  created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  updated_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  deleted_at      TIMESTAMP WITH TIME ZONE
);

CREATE TABLE incomes (
  id              VARCHAR2(36) PRIMARY KEY,
  user_id         VARCHAR2(36) NOT NULL REFERENCES users(id),
  category_id     VARCHAR2(36) REFERENCES categories(id),
  income_title    VARCHAR2(160) NOT NULL,
  income_type     VARCHAR2(40) NOT NULL,
  amount          NUMBER(18, 4) NOT NULL CHECK (amount >= 0),
  currency        CHAR(3) DEFAULT 'INR' NOT NULL CHECK (currency IN ('INR', 'USD')),
  income_date     DATE NOT NULL,
  description     VARCHAR2(500),
  version         INTEGER DEFAULT 1 NOT NULL,
  created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  updated_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  deleted_at      TIMESTAMP WITH TIME ZONE
);

CREATE TABLE transactions (
  id              VARCHAR2(36) PRIMARY KEY,
  user_id         VARCHAR2(36) NOT NULL REFERENCES users(id),
  category_id     VARCHAR2(36) REFERENCES categories(id),
  title           VARCHAR2(160) NOT NULL,
  amount          NUMBER(18, 4) NOT NULL CHECK (amount >= 0),
  currency        CHAR(3) DEFAULT 'INR' NOT NULL CHECK (currency IN ('INR', 'USD')),
  transaction_date DATE NOT NULL,
  payment_method  VARCHAR2(40),
  tags_json       CLOB CHECK (tags_json IS JSON),
  description     VARCHAR2(500),
  version         INTEGER DEFAULT 1 NOT NULL,
  created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  updated_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  deleted_at      TIMESTAMP WITH TIME ZONE
);

CREATE TABLE budgets (
  id              VARCHAR2(36) PRIMARY KEY,
  user_id         VARCHAR2(36) NOT NULL REFERENCES users(id),
  title           VARCHAR2(120) NOT NULL,
  budget_month    NUMBER(2) NOT NULL CHECK (budget_month BETWEEN 1 AND 12),
  budget_year     NUMBER(4) NOT NULL,
  total_budget    NUMBER(18, 4) NOT NULL CHECK (total_budget >= 0),
  currency        CHAR(3) DEFAULT 'INR' NOT NULL CHECK (currency IN ('INR', 'USD')),
  version         INTEGER DEFAULT 1 NOT NULL,
  created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  updated_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  deleted_at      TIMESTAMP WITH TIME ZONE
);

CREATE TABLE budget_allocations (
  id              VARCHAR2(36) PRIMARY KEY,
  user_id         VARCHAR2(36) NOT NULL REFERENCES users(id),
  budget_id       VARCHAR2(36) NOT NULL REFERENCES budgets(id),
  allocation_type VARCHAR2(40) NOT NULL,
  amount          NUMBER(18, 4) NOT NULL CHECK (amount >= 0),
  currency        CHAR(3) DEFAULT 'INR' NOT NULL CHECK (currency IN ('INR', 'USD')),
  allocation_date DATE NOT NULL,
  description     VARCHAR2(500),
  version         INTEGER DEFAULT 1 NOT NULL,
  created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  updated_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  deleted_at      TIMESTAMP WITH TIME ZONE
);

CREATE TABLE investments (
  id              VARCHAR2(36) PRIMARY KEY,
  user_id         VARCHAR2(36) NOT NULL REFERENCES users(id),
  category_id     VARCHAR2(36) REFERENCES categories(id),
  sub_category_id VARCHAR2(36) REFERENCES categories(id),
  investment_name VARCHAR2(160) NOT NULL,
  investment_type VARCHAR2(40) NOT NULL,
  platform        VARCHAR2(80),
  currency        CHAR(3) DEFAULT 'INR' NOT NULL CHECK (currency IN ('INR', 'USD')),
  start_date      DATE NOT NULL,
  status          VARCHAR2(20) DEFAULT 'active' NOT NULL,
  version         INTEGER DEFAULT 1 NOT NULL,
  created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  updated_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  deleted_at      TIMESTAMP WITH TIME ZONE
);

CREATE TABLE investment_transactions (
  id               VARCHAR2(36) PRIMARY KEY,
  user_id          VARCHAR2(36) NOT NULL REFERENCES users(id),
  investment_id    VARCHAR2(36) NOT NULL REFERENCES investments(id),
  transaction_type VARCHAR2(30) NOT NULL,
  amount           NUMBER(18, 4) NOT NULL CHECK (amount >= 0),
  currency         CHAR(3) DEFAULT 'INR' NOT NULL CHECK (currency IN ('INR', 'USD')),
  units            NUMBER(18, 6),
  charges          NUMBER(18, 4) DEFAULT 0 NOT NULL,
  transaction_date DATE NOT NULL,
  description      VARCHAR2(500),
  version          INTEGER DEFAULT 1 NOT NULL,
  created_at       TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  updated_at       TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  deleted_at       TIMESTAMP WITH TIME ZONE
);

CREATE TABLE stock_holdings (
  id                VARCHAR2(36) PRIMARY KEY,
  user_id           VARCHAR2(36) NOT NULL REFERENCES users(id),
  category_id       VARCHAR2(36) REFERENCES categories(id),
  sub_category_id   VARCHAR2(36) REFERENCES categories(id),
  symbol            VARCHAR2(30) NOT NULL,
  company_name      VARCHAR2(160) NOT NULL,
  exchange          VARCHAR2(20),
  asset_class       VARCHAR2(20) DEFAULT 'equity_stock' NOT NULL CHECK (asset_class IN ('equity_stock', 'etf', 'other')),
  quantity          NUMBER(18, 6) DEFAULT 0 NOT NULL,
  average_buy_price NUMBER(18, 4) DEFAULT 0 NOT NULL,
  total_investment  NUMBER(18, 4) DEFAULT 0 NOT NULL,
  currency          CHAR(3) DEFAULT 'INR' NOT NULL CHECK (currency IN ('INR', 'USD')),
  version           INTEGER DEFAULT 1 NOT NULL,
  created_at        TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  updated_at        TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  deleted_at        TIMESTAMP WITH TIME ZONE
);

CREATE TABLE stock_transactions (
  id               VARCHAR2(36) PRIMARY KEY,
  user_id          VARCHAR2(36) NOT NULL REFERENCES users(id),
  holding_id       VARCHAR2(36) NOT NULL REFERENCES stock_holdings(id),
  symbol           VARCHAR2(30) NOT NULL,
  exchange         VARCHAR2(20),
  transaction_type VARCHAR2(10) NOT NULL CHECK (transaction_type IN ('buy', 'sell')),
  quantity         NUMBER(18, 6) NOT NULL CHECK (quantity > 0),
  price            NUMBER(18, 4) NOT NULL CHECK (price >= 0),
  gross_amount     NUMBER(18, 4) NOT NULL CHECK (gross_amount >= 0),
  brokerage        NUMBER(18, 4) DEFAULT 0 NOT NULL,
  other_charges    NUMBER(18, 4) DEFAULT 0 NOT NULL,
  taxes            NUMBER(18, 4) DEFAULT 0 NOT NULL,
  total_charges    NUMBER(18, 4) DEFAULT 0 NOT NULL,
  currency         CHAR(3) DEFAULT 'INR' NOT NULL CHECK (currency IN ('INR', 'USD')),
  transaction_date DATE NOT NULL,
  notes            VARCHAR2(500),
  version          INTEGER DEFAULT 1 NOT NULL,
  created_at       TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  updated_at       TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  deleted_at       TIMESTAMP WITH TIME ZONE
);

CREATE TABLE stock_transaction_charges (
  id                   VARCHAR2(36) PRIMARY KEY,
  user_id              VARCHAR2(36) NOT NULL REFERENCES users(id),
  stock_transaction_id VARCHAR2(36) NOT NULL REFERENCES stock_transactions(id),
  label                VARCHAR2(80) NOT NULL,
  calc_mode            VARCHAR2(10) NOT NULL CHECK (calc_mode IN ('flat', 'percent')),
  input_value          NUMBER(18, 4) NOT NULL CHECK (input_value >= 0),
  computed_amount      NUMBER(18, 4) NOT NULL CHECK (computed_amount >= 0),
  currency             CHAR(3) DEFAULT 'INR' NOT NULL CHECK (currency IN ('INR', 'USD')),
  created_at           TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE stock_lot_matches (
  id                  VARCHAR2(36) PRIMARY KEY,
  user_id             VARCHAR2(36) NOT NULL REFERENCES users(id),
  sell_transaction_id VARCHAR2(36) NOT NULL REFERENCES stock_transactions(id),
  buy_transaction_id  VARCHAR2(36) NOT NULL REFERENCES stock_transactions(id),
  matched_quantity    NUMBER(18, 6) NOT NULL CHECK (matched_quantity > 0),
  realized_pnl        NUMBER(18, 4) NOT NULL,
  currency            CHAR(3) DEFAULT 'INR' NOT NULL CHECK (currency IN ('INR', 'USD')),
  created_at          TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE friend_requests (
  id          VARCHAR2(36) PRIMARY KEY,
  sender_id   VARCHAR2(36) NOT NULL REFERENCES users(id),
  receiver_id VARCHAR2(36) NOT NULL REFERENCES users(id),
  status      VARCHAR2(20) NOT NULL CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled')),
  created_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  updated_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  CHECK (sender_id <> receiver_id)
);

CREATE TABLE sharing_permissions (
  id                     VARCHAR2(36) PRIMARY KEY,
  owner_id               VARCHAR2(36) NOT NULL REFERENCES users(id),
  viewer_id              VARCHAR2(36) NOT NULL REFERENCES users(id),
  permission_scopes_json CLOB NOT NULL CHECK (permission_scopes_json IS JSON),
  status                 VARCHAR2(20) NOT NULL CHECK (status IN ('active', 'revoked', 'expired')),
  granted_at             TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  expires_at             TIMESTAMP WITH TIME ZONE,
  revoked_at             TIMESTAMP WITH TIME ZONE,
  created_at             TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  updated_at             TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  CHECK (owner_id <> viewer_id)
);

CREATE TABLE sync_operations (
  id              VARCHAR2(36) PRIMARY KEY,
  user_id         VARCHAR2(36) NOT NULL REFERENCES users(id),
  idempotency_key VARCHAR2(64) NOT NULL,
  entity_type     VARCHAR2(40) NOT NULL,
  entity_id       VARCHAR2(36) NOT NULL,
  operation_type  VARCHAR2(10) NOT NULL CHECK (operation_type IN ('create', 'update', 'delete')),
  status          VARCHAR2(20) NOT NULL CHECK (status IN ('processing', 'completed', 'failed', 'conflict')),
  result_json     CLOB CHECK (result_json IS JSON),
  created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  processed_at    TIMESTAMP WITH TIME ZONE,
  UNIQUE (user_id, idempotency_key)
);

CREATE TABLE ai_proposals (
  id           VARCHAR2(36) PRIMARY KEY,
  user_id      VARCHAR2(36) NOT NULL REFERENCES users(id),
  entity_type  VARCHAR2(20) NOT NULL CHECK (entity_type IN ('incomes', 'transactions')),
  payload_json CLOB NOT NULL CHECK (payload_json IS JSON),
  status       VARCHAR2(20) NOT NULL CHECK (status IN ('pending', 'confirmed', 'rejected', 'expired')),
  created_at   TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
  resolved_at  TIMESTAMP WITH TIME ZONE
);

CREATE TABLE feature_analytics_events (
  id          VARCHAR2(36) PRIMARY KEY,
  feature_key VARCHAR2(60) NOT NULL,
  surface     VARCHAR2(20),
  ui_mode     VARCHAR2(10),
  event_day   CHAR(10) NOT NULL,
  created_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- Indexes
CREATE INDEX idx_incomes_user_date ON incomes (user_id, income_date DESC);
CREATE INDEX idx_incomes_user_sync ON incomes (user_id, updated_at, id);
CREATE INDEX idx_txn_user_date ON transactions (user_id, transaction_date DESC);
CREATE INDEX idx_txn_user_cat ON transactions (user_id, category_id);
CREATE INDEX idx_txn_user_sync ON transactions (user_id, updated_at, id);
CREATE INDEX idx_budgets_user_period ON budgets (user_id, budget_year, budget_month);
CREATE INDEX idx_alloc_user_budget ON budget_allocations (user_id, budget_id);
CREATE INDEX idx_inv_txn_user ON investment_transactions (user_id, investment_id, transaction_date DESC);
CREATE INDEX idx_stock_txn_user ON stock_transactions (user_id, holding_id, transaction_date DESC);
CREATE INDEX idx_lot_matches_sell ON stock_lot_matches (user_id, sell_transaction_id);
CREATE INDEX idx_sharing_lookup ON sharing_permissions (owner_id, viewer_id, status);
CREATE INDEX idx_ai_prop_user ON ai_proposals (user_id, status, created_at DESC);
CREATE INDEX idx_feat_analytics_day ON feature_analytics_events (event_day, feature_key);
