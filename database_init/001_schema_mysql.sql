-- ============================================================================
-- Finora — Complete Schema Bootstrap (MySQL 8.0+)
-- One-command setup: mysql -u root -p < 001_schema_mysql.sql
-- Version: 2.0 (Mirrors 001_schema_oracle.sql 1:1)
-- ============================================================================

CREATE DATABASE IF NOT EXISTS finora_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE finora_db;

CREATE TABLE IF NOT EXISTS users (
  id              VARCHAR(36) PRIMARY KEY,
  name            VARCHAR(120) NOT NULL,
  email           VARCHAR(254) NOT NULL UNIQUE,
  password_hash   VARCHAR(255) NOT NULL,
  profile_image   VARCHAR(500),
  account_status  ENUM('active', 'suspended', 'deleted') NOT NULL DEFAULT 'active',
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id              VARCHAR(36) PRIMARY KEY,
  user_id         VARCHAR(36) NOT NULL,
  token_hash      CHAR(64) NOT NULL UNIQUE,
  expires_at      DATETIME(3) NOT NULL,
  revoked_at      DATETIME(3) NULL,
  replaced_by_id  VARCHAR(36) NULL,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_refresh_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS categories (
  id              VARCHAR(36) PRIMARY KEY,
  user_id         VARCHAR(36) NULL,
  parent_id       VARCHAR(36) NULL,
  name            VARCHAR(80) NOT NULL,
  type            ENUM('income', 'expense', 'asset') NOT NULL,
  icon            VARCHAR(60) NULL,
  color           VARCHAR(30) NULL,
  is_default      TINYINT(1) NOT NULL DEFAULT 0,
  version         INT NOT NULL DEFAULT 1,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at      DATETIME(3) NULL,
  CONSTRAINT fk_cat_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_cat_parent FOREIGN KEY (parent_id) REFERENCES categories(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS incomes (
  id              VARCHAR(36) PRIMARY KEY,
  user_id         VARCHAR(36) NOT NULL,
  category_id     VARCHAR(36) NULL,
  income_title    VARCHAR(160) NOT NULL,
  income_type     VARCHAR(40) NOT NULL,
  amount          DECIMAL(18, 4) NOT NULL CHECK (amount >= 0),
  currency        CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD')),
  income_date     DATE NOT NULL,
  description     VARCHAR(500) NULL,
  version         INT NOT NULL DEFAULT 1,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at      DATETIME(3) NULL,
  CONSTRAINT fk_inc_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_inc_cat FOREIGN KEY (category_id) REFERENCES categories(id),
  INDEX idx_incomes_user_date (user_id, income_date DESC),
  INDEX idx_incomes_user_sync (user_id, updated_at, id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS transactions (
  id               VARCHAR(36) PRIMARY KEY,
  user_id          VARCHAR(36) NOT NULL,
  category_id      VARCHAR(36) NULL,
  title            VARCHAR(160) NOT NULL,
  amount           DECIMAL(18, 4) NOT NULL CHECK (amount >= 0),
  currency         CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD')),
  transaction_date DATE NOT NULL,
  payment_method   VARCHAR(40) NULL,
  tags_json        JSON NULL,
  description      VARCHAR(500) NULL,
  version          INT NOT NULL DEFAULT 1,
  created_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at       DATETIME(3) NULL,
  CONSTRAINT fk_txn_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_txn_cat FOREIGN KEY (category_id) REFERENCES categories(id),
  INDEX idx_txn_user_date (user_id, transaction_date DESC),
  INDEX idx_txn_user_cat (user_id, category_id),
  INDEX idx_txn_user_sync (user_id, updated_at, id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS budgets (
  id              VARCHAR(36) PRIMARY KEY,
  user_id         VARCHAR(36) NOT NULL,
  title           VARCHAR(120) NOT NULL,
  budget_month    TINYINT NOT NULL CHECK (budget_month BETWEEN 1 AND 12),
  budget_year     SMALLINT NOT NULL,
  total_budget    DECIMAL(18, 4) NOT NULL CHECK (total_budget >= 0),
  currency        CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD')),
  version         INT NOT NULL DEFAULT 1,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at      DATETIME(3) NULL,
  CONSTRAINT fk_bud_user FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX idx_budgets_user_period (user_id, budget_year, budget_month)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS budget_allocations (
  id              VARCHAR(36) PRIMARY KEY,
  user_id         VARCHAR(36) NOT NULL,
  budget_id       VARCHAR(36) NOT NULL,
  allocation_type VARCHAR(40) NOT NULL,
  amount          DECIMAL(18, 4) NOT NULL CHECK (amount >= 0),
  currency        CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD')),
  allocation_date DATE NOT NULL,
  description     VARCHAR(500) NULL,
  version         INT NOT NULL DEFAULT 1,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at      DATETIME(3) NULL,
  CONSTRAINT fk_alloc_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_alloc_budget FOREIGN KEY (budget_id) REFERENCES budgets(id),
  INDEX idx_alloc_user_budget (user_id, budget_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS investments (
  id              VARCHAR(36) PRIMARY KEY,
  user_id         VARCHAR(36) NOT NULL,
  category_id     VARCHAR(36) NULL,
  sub_category_id VARCHAR(36) NULL,
  investment_name VARCHAR(160) NOT NULL,
  investment_type VARCHAR(40) NOT NULL,
  platform        VARCHAR(80) NULL,
  currency        CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD')),
  start_date      DATE NOT NULL,
  status          VARCHAR(20) NOT NULL DEFAULT 'active',
  version         INT NOT NULL DEFAULT 1,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at      DATETIME(3) NULL,
  CONSTRAINT fk_inv_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_inv_cat FOREIGN KEY (category_id) REFERENCES categories(id),
  CONSTRAINT fk_inv_subcat FOREIGN KEY (sub_category_id) REFERENCES categories(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS investment_transactions (
  id               VARCHAR(36) PRIMARY KEY,
  user_id          VARCHAR(36) NOT NULL,
  investment_id    VARCHAR(36) NOT NULL,
  transaction_type VARCHAR(30) NOT NULL,
  amount           DECIMAL(18, 4) NOT NULL CHECK (amount >= 0),
  currency         CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD')),
  units            DECIMAL(18, 6) NULL,
  charges          DECIMAL(18, 4) NOT NULL DEFAULT 0,
  transaction_date DATE NOT NULL,
  description      VARCHAR(500) NULL,
  version          INT NOT NULL DEFAULT 1,
  created_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at       DATETIME(3) NULL,
  CONSTRAINT fk_invt_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_invt_inv FOREIGN KEY (investment_id) REFERENCES investments(id),
  INDEX idx_inv_txn_user (user_id, investment_id, transaction_date DESC)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stock_holdings (
  id                VARCHAR(36) PRIMARY KEY,
  user_id           VARCHAR(36) NOT NULL,
  category_id       VARCHAR(36) NULL,
  sub_category_id   VARCHAR(36) NULL,
  symbol            VARCHAR(30) NOT NULL,
  company_name      VARCHAR(160) NOT NULL,
  exchange          VARCHAR(20) NULL,
  asset_class       ENUM('equity_stock', 'etf', 'other') NOT NULL DEFAULT 'equity_stock',
  quantity          DECIMAL(18, 6) NOT NULL DEFAULT 0,
  average_buy_price DECIMAL(18, 4) NOT NULL DEFAULT 0,
  total_investment  DECIMAL(18, 4) NOT NULL DEFAULT 0,
  currency          CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD')),
  version           INT NOT NULL DEFAULT 1,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at        DATETIME(3) NULL,
  CONSTRAINT fk_hold_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_hold_cat FOREIGN KEY (category_id) REFERENCES categories(id),
  CONSTRAINT fk_hold_subcat FOREIGN KEY (sub_category_id) REFERENCES categories(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stock_transactions (
  id               VARCHAR(36) PRIMARY KEY,
  user_id          VARCHAR(36) NOT NULL,
  holding_id       VARCHAR(36) NOT NULL,
  symbol           VARCHAR(30) NOT NULL,
  exchange         VARCHAR(20) NULL,
  transaction_type ENUM('buy', 'sell') NOT NULL,
  quantity         DECIMAL(18, 6) NOT NULL CHECK (quantity > 0),
  price            DECIMAL(18, 4) NOT NULL CHECK (price >= 0),
  gross_amount     DECIMAL(18, 4) NOT NULL CHECK (gross_amount >= 0),
  brokerage        DECIMAL(18, 4) NOT NULL DEFAULT 0,
  other_charges    DECIMAL(18, 4) NOT NULL DEFAULT 0,
  taxes            DECIMAL(18, 4) NOT NULL DEFAULT 0,
  total_charges    DECIMAL(18, 4) NOT NULL DEFAULT 0,
  currency         CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD')),
  transaction_date DATE NOT NULL,
  notes            VARCHAR(500) NULL,
  version          INT NOT NULL DEFAULT 1,
  created_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at       DATETIME(3) NULL,
  CONSTRAINT fk_stkt_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_stkt_hold FOREIGN KEY (holding_id) REFERENCES stock_holdings(id),
  INDEX idx_stock_txn_user (user_id, holding_id, transaction_date DESC)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stock_transaction_charges (
  id                   VARCHAR(36) PRIMARY KEY,
  user_id              VARCHAR(36) NOT NULL,
  stock_transaction_id VARCHAR(36) NOT NULL,
  label                VARCHAR(80) NOT NULL,
  calc_mode            ENUM('flat', 'percent') NOT NULL,
  input_value          DECIMAL(18, 4) NOT NULL CHECK (input_value >= 0),
  computed_amount      DECIMAL(18, 4) NOT NULL CHECK (computed_amount >= 0),
  currency             CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD')),
  created_at           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_stkc_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_stkc_txn FOREIGN KEY (stock_transaction_id) REFERENCES stock_transactions(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stock_lot_matches (
  id                  VARCHAR(36) PRIMARY KEY,
  user_id             VARCHAR(36) NOT NULL,
  sell_transaction_id VARCHAR(36) NOT NULL,
  buy_transaction_id  VARCHAR(36) NOT NULL,
  matched_quantity    DECIMAL(18, 6) NOT NULL CHECK (matched_quantity > 0),
  realized_pnl        DECIMAL(18, 4) NOT NULL,
  currency            CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD')),
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_lot_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_lot_sell FOREIGN KEY (sell_transaction_id) REFERENCES stock_transactions(id),
  CONSTRAINT fk_lot_buy FOREIGN KEY (buy_transaction_id) REFERENCES stock_transactions(id),
  INDEX idx_lot_matches_sell (user_id, sell_transaction_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS friend_requests (
  id          VARCHAR(36) PRIMARY KEY,
  sender_id   VARCHAR(36) NOT NULL,
  receiver_id VARCHAR(36) NOT NULL,
  status      ENUM('pending', 'accepted', 'rejected', 'cancelled') NOT NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_fr_sender FOREIGN KEY (sender_id) REFERENCES users(id),
  CONSTRAINT fk_fr_receiver FOREIGN KEY (receiver_id) REFERENCES users(id),
  CONSTRAINT chk_fr_not_self CHECK (sender_id <> receiver_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sharing_permissions (
  id                     VARCHAR(36) PRIMARY KEY,
  owner_id               VARCHAR(36) NOT NULL,
  viewer_id              VARCHAR(36) NOT NULL,
  permission_scopes_json JSON NOT NULL,
  status                 ENUM('active', 'revoked', 'expired') NOT NULL,
  granted_at             DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at             DATETIME(3) NULL,
  revoked_at             DATETIME(3) NULL,
  created_at             DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at             DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_sh_owner FOREIGN KEY (owner_id) REFERENCES users(id),
  CONSTRAINT fk_sh_viewer FOREIGN KEY (viewer_id) REFERENCES users(id),
  CONSTRAINT chk_sh_not_self CHECK (owner_id <> viewer_id),
  INDEX idx_sharing_lookup (owner_id, viewer_id, status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sync_operations (
  id              VARCHAR(36) PRIMARY KEY,
  user_id         VARCHAR(36) NOT NULL,
  idempotency_key VARCHAR(64) NOT NULL,
  entity_type     VARCHAR(40) NOT NULL,
  entity_id       VARCHAR(36) NOT NULL,
  operation_type  ENUM('create', 'update', 'delete') NOT NULL,
  status          ENUM('processing', 'completed', 'failed', 'conflict') NOT NULL,
  result_json     JSON NULL,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  processed_at    DATETIME(3) NULL,
  CONSTRAINT fk_sync_user FOREIGN KEY (user_id) REFERENCES users(id),
  UNIQUE KEY uq_sync_user_idem (user_id, idempotency_key)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS ai_proposals (
  id           VARCHAR(36) PRIMARY KEY,
  user_id      VARCHAR(36) NOT NULL,
  entity_type  ENUM('incomes', 'transactions') NOT NULL,
  payload_json JSON NOT NULL,
  status       ENUM('pending', 'confirmed', 'rejected', 'expired') NOT NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  resolved_at  DATETIME(3) NULL,
  CONSTRAINT fk_aip_user FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX idx_ai_prop_user (user_id, status, created_at DESC)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS feature_analytics_events (
  id          VARCHAR(36) PRIMARY KEY,
  feature_key VARCHAR(60) NOT NULL,
  surface     VARCHAR(20) NULL,
  ui_mode     VARCHAR(10) NULL,
  event_day   CHAR(10) NOT NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_feat_analytics_day (event_day, feature_key)
) ENGINE=InnoDB;
