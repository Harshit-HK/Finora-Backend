-- ============================================================================
-- Finora — Optional Global Default Categories Seed (Safe / Idempotent)
-- ============================================================================
INSERT INTO categories (id, user_id, parent_id, name, type, icon, color, is_default)
VALUES ('cat-inc-salary', NULL, NULL, 'Salary', 'income', 'briefcase', '#2EC4A6', 1);

INSERT INTO categories (id, user_id, parent_id, name, type, icon, color, is_default)
VALUES ('cat-exp-grocery', NULL, NULL, 'Grocery', 'expense', 'shopping-cart', '#FF718E', 1);

INSERT INTO categories (id, user_id, parent_id, name, type, icon, color, is_default)
VALUES ('cat-exp-bills', NULL, NULL, 'Bills & Utilities', 'expense', 'zap', '#F59E0B', 1);

INSERT INTO categories (id, user_id, parent_id, name, type, icon, color, is_default)
VALUES ('cat-ast-gold', NULL, NULL, 'Gold', 'asset', 'coins', '#F59E0B', 1);

INSERT INTO categories (id, user_id, parent_id, name, type, icon, color, is_default)
VALUES ('cat-ast-silver', NULL, NULL, 'Silver', 'asset', 'gem', '#94A3B8', 1);

INSERT INTO categories (id, user_id, parent_id, name, type, icon, color, is_default)
VALUES ('cat-ast-equity', NULL, NULL, 'Equity Stocks', 'asset', 'trending-up', '#22D3EE', 1);
