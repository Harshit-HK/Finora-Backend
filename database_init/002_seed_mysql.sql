-- ============================================================================
-- Finora — Global Default Categories Seed (MySQL 8.0+, Safe / Idempotent)
-- ============================================================================
USE finora_db;

INSERT IGNORE INTO categories (id, user_id, parent_id, name, type, icon, color, is_default) VALUES
  ('cat-inc-salary', NULL, NULL, 'Salary', 'income', 'briefcase', '#2EC4A6', 1),
  ('cat-exp-grocery', NULL, NULL, 'Grocery', 'expense', 'shopping-cart', '#FF718E', 1),
  ('cat-exp-bills', NULL, NULL, 'Bills & Utilities', 'expense', 'zap', '#F59E0B', 1),
  ('cat-ast-gold', NULL, NULL, 'Gold', 'asset', 'coins', '#F59E0B', 1),
  ('cat-ast-silver', NULL, NULL, 'Silver', 'asset', 'gem', '#94A3B8', 1),
  ('cat-ast-equity', NULL, NULL, 'Equity Stocks', 'asset', 'trending-up', '#22D3EE', 1);
