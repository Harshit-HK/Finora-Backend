import crypto from 'node:crypto';
import mysql from 'mysql2/promise';
import { env } from '../config/env.js';

function toMySqlDateTime(iso) {
  return new Date(iso).toISOString().slice(0, 23).replace('T', ' ');
}

function fromMySqlDateTime(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  return new Date(`${String(val).replace(' ', 'T')}Z`).toISOString();
}

function toIsoDateOnly(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
}

function parseJsonSafe(raw, fallback) {
  if (raw == null) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function createMysqlRepository() {
  const pool = mysql.createPool({
    host: env.mysql.host,
    port: env.mysql.port,
    user: env.mysql.user,
    password: env.mysql.password,
    database: env.mysql.database,
    waitForConnections: true,
    connectionLimit: 10,
    timezone: 'Z',
    decimalNumbers: false, // Exact DECIMAL(18,4) strings — NEVER JS floats!
    // Required by MySQL 8.0 caching_sha2_password on fresh localhost restarts
    allowPublicKeyRetrieval:
      process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true' || !env.isProd,
  });

  const mapUser = (r) =>
    r
      ? {
          id: r.id,
          name: r.name,
          email: r.email,
          profileImage: r.profile_image || null,
          passwordHash: r.password_hash,
          accountStatus: r.account_status,
          createdAt: fromMySqlDateTime(r.created_at),
          updatedAt: fromMySqlDateTime(r.updated_at),
        }
      : null;

  const mapCategory = (r) => ({
    id: r.id,
    userId: r.user_id,
    parentId: r.parent_id,
    name: r.name,
    type: r.type,
    icon: r.icon,
    color: r.color,
    isDefault: Boolean(r.is_default),
    version: r.version,
    createdAt: fromMySqlDateTime(r.created_at),
    updatedAt: fromMySqlDateTime(r.updated_at),
  });

  const mapIncome = (r) => ({
    id: r.id,
    userId: r.user_id,
    categoryId: r.category_id,
    incomeTitle: r.income_title,
    incomeType: r.income_type,
    amount: String(r.amount),
    currency: r.currency,
    incomeDate: toIsoDateOnly(r.income_date),
    description: r.description,
    version: r.version,
    createdAt: fromMySqlDateTime(r.created_at),
    updatedAt: fromMySqlDateTime(r.updated_at),
  });

  const mapTxn = (r) => ({
    id: r.id,
    userId: r.user_id,
    categoryId: r.category_id,
    title: r.title,
    amount: String(r.amount),
    currency: r.currency,
    transactionDate: toIsoDateOnly(r.transaction_date),
    paymentMethod: r.payment_method,
    tags: parseJsonSafe(r.tags_json, []),
    description: r.description,
    version: r.version,
    createdAt: fromMySqlDateTime(r.created_at),
    updatedAt: fromMySqlDateTime(r.updated_at),
  });

  const mapBudget = (r) => ({
    id: r.id,
    userId: r.user_id,
    title: r.title,
    budgetMonth: r.budget_month,
    budgetYear: r.budget_year,
    totalBudget: String(r.total_budget),
    currency: r.currency,
    version: r.version,
    createdAt: fromMySqlDateTime(r.created_at),
    updatedAt: fromMySqlDateTime(r.updated_at),
  });

  const mapAllocation = (r) => ({
    id: r.id,
    userId: r.user_id,
    budgetId: r.budget_id,
    allocationType: r.allocation_type,
    amount: String(r.amount),
    currency: r.currency,
    allocationDate: toIsoDateOnly(r.allocation_date),
    description: r.description,
    version: r.version,
    createdAt: fromMySqlDateTime(r.created_at),
    updatedAt: fromMySqlDateTime(r.updated_at),
  });

  return {
    clientType: 'mysql',
    pool,

    async ping() {
      const [rows] = await pool.query('SELECT 1 AS ok');
      return Boolean(rows?.[0]?.ok);
    },

    // ---------- Auth & Users ----------
    async findUserByEmail(email) {
      const [rows] = await pool.execute(
        'SELECT id, name, email, profile_image, password_hash, account_status, created_at, updated_at FROM users WHERE email = ? LIMIT 1',
        [email.trim().toLowerCase()]
      );
      return mapUser(rows[0]);
    },

    async findUserById(id) {
      const [rows] = await pool.execute(
        'SELECT id, name, email, profile_image, password_hash, account_status, created_at, updated_at FROM users WHERE id = ? LIMIT 1',
        [id]
      );
      return mapUser(rows[0]);
    },

    async createUser({ name, email, passwordHash }) {
      const id = crypto.randomUUID();
      try {
        await pool.execute(
          'INSERT INTO users (id, name, email, password_hash, account_status) VALUES (?, ?, ?, ?, ?)',
          [id, name.trim(), email.trim().toLowerCase(), passwordHash, 'active']
        );
      } catch (err) {
        if (err?.code === 'ER_DUP_ENTRY') return null;
        throw err;
      }
      return this.findUserById(id);
    },

    async updateUserProfile({ id, name, email, profileImage }) {
      try {
        await pool.execute(
          'UPDATE users SET name = ?, email = ?, profile_image = ? WHERE id = ?',
          [name.trim(), email.trim().toLowerCase(), profileImage ?? null, id]
        );
      } catch (err) {
        if (err?.code === 'ER_DUP_ENTRY') return null;
        throw err;
      }
      return this.findUserById(id);
    },

    async updateUserPassword({ id, passwordHash }) {
      await pool.execute('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, id]);
    },

    async saveRefreshToken({ tokenHash, userId, expiresAt }) {
      const id = crypto.randomUUID();
      await pool.execute(
        'INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
        [id, userId, tokenHash, toMySqlDateTime(expiresAt)]
      );
      return { id, tokenHash, userId, expiresAt, revokedAt: null, replacedById: null };
    },

    async findRefreshTokenByHash(tokenHash) {
      const [rows] = await pool.execute(
        'SELECT id, user_id, token_hash, expires_at, revoked_at, replaced_by_id, created_at FROM refresh_tokens WHERE token_hash = ? LIMIT 1',
        [tokenHash]
      );
      const r = rows[0];
      return r
        ? {
            id: r.id,
            userId: r.user_id,
            tokenHash: r.token_hash,
            expiresAt: fromMySqlDateTime(r.expires_at),
            revokedAt: fromMySqlDateTime(r.revoked_at),
            replacedById: r.replaced_by_id,
            createdAt: fromMySqlDateTime(r.created_at),
          }
        : null;
    },

    async revokeRefreshToken(tokenHash, replacedById = null) {
      await pool.execute(
        'UPDATE refresh_tokens SET revoked_at = CURRENT_TIMESTAMP(3), replaced_by_id = COALESCE(?, replaced_by_id) WHERE token_hash = ?',
        [replacedById, tokenHash]
      );
    },

    // ---------- Sync / Idempotency ----------
    async findSyncOperation(userId, idempotencyKey) {
      const [rows] = await pool.execute(
        'SELECT id, status, result_json FROM sync_operations WHERE user_id = ? AND idempotency_key = ? LIMIT 1',
        [userId, idempotencyKey]
      );
      if (!rows[0]) return null;
      return {
        id: rows[0].id,
        status: rows[0].status,
        resultJson: parseJsonSafe(rows[0].result_json, null),
      };
    },

    async saveSyncOperation({ userId, idempotencyKey, entityType, entityId, operationType, resultJson }) {
      const id = crypto.randomUUID();
      await pool.execute(
        `INSERT IGNORE INTO sync_operations
         (id, user_id, idempotency_key, entity_type, entity_id, operation_type, status, result_json, processed_at)
         VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, CURRENT_TIMESTAMP(3))`,
        [id, userId, idempotencyKey, entityType, entityId, operationType, JSON.stringify(resultJson)]
      );
    },

    // ---------- Categories (Global Defaults + Own User) ----------
    async listCategories({ userId, type }) {
      const params = [userId];
      let sql = `SELECT * FROM categories WHERE deleted_at IS NULL AND (user_id IS NULL OR user_id = ?)`;
      if (type) {
        sql += ' AND type = ?';
        params.push(type);
      }
      sql += ' ORDER BY is_default DESC, name ASC';
      const [rows] = await pool.execute(sql, params);
      return rows.map(mapCategory);
    },

    async createCategory({ id, userId, parentId, name, type, icon, color }) {
      await pool.execute(
        `INSERT INTO categories (id, user_id, parent_id, name, type, icon, color, is_default)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
        [id, userId, parentId, name, type, icon, color]
      );
      const [rows] = await pool.execute('SELECT * FROM categories WHERE id = ? AND user_id = ? LIMIT 1', [id, userId]);
      return mapCategory(rows[0]);
    },

    async updateCategory({ id, userId, name, icon, color, parentId }) {
      const [existing] = await pool.execute(
        'SELECT * FROM categories WHERE id = ? AND user_id = ? AND is_default = 0 AND deleted_at IS NULL LIMIT 1',
        [id, userId]
      );
      if (!existing[0]) return null;
      const cur = existing[0];
      await pool.execute(
        `UPDATE categories SET name = ?, icon = ?, color = ?, parent_id = ?, version = version + 1
         WHERE id = ? AND user_id = ?`,
        [
          name ?? cur.name,
          icon ?? cur.icon,
          color ?? cur.color,
          parentId === undefined ? cur.parent_id : parentId,
          id,
          userId,
        ]
      );
      const [rows] = await pool.execute('SELECT * FROM categories WHERE id = ? AND user_id = ? LIMIT 1', [id, userId]);
      return mapCategory(rows[0]);
    },

    async softDeleteCategory({ id, userId }) {
      const [res] = await pool.execute(
        'UPDATE categories SET deleted_at = CURRENT_TIMESTAMP(3), version = version + 1 WHERE id = ? AND user_id = ? AND is_default = 0 AND deleted_at IS NULL',
        [id, userId]
      );
      return res.affectedRows > 0;
    },

    // ---------- Incomes (Salary & ALL Income Exclusively) ----------
    async listIncomes({ userId, from, to, limit = 50 }) {
      const params = [userId];
      let sql = 'SELECT * FROM incomes WHERE user_id = ? AND deleted_at IS NULL';
      if (from) {
        sql += ' AND income_date >= ?';
        params.push(from);
      }
      if (to) {
        sql += ' AND income_date <= ?';
        params.push(to);
      }
      sql += ` ORDER BY income_date DESC, created_at DESC LIMIT ${Math.min(1000, Math.max(1, Number(limit)))}`;
      const [rows] = await pool.execute(sql, params);
      return rows.map(mapIncome);
    },

    async createIncome({ id, userId, categoryId, incomeTitle, incomeType, amount, currency, incomeDate, description }) {
      await pool.execute(
        `INSERT INTO incomes (id, user_id, category_id, income_title, income_type, amount, currency, income_date, description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, userId, categoryId, incomeTitle, incomeType, amount, currency, incomeDate, description]
      );
      const [rows] = await pool.execute('SELECT * FROM incomes WHERE id = ? AND user_id = ? LIMIT 1', [id, userId]);
      return mapIncome(rows[0]);
    },

    async updateIncome({ id, userId, version, patch }) {
      const [existing] = await pool.execute(
        'SELECT * FROM incomes WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1',
        [id, userId]
      );
      if (!existing[0]) return { status: 'not_found' };
      if (existing[0].version !== version) return { status: 'conflict' };
      const c = existing[0];
      const [res] = await pool.execute(
        `UPDATE incomes
         SET income_title = ?, income_type = ?, amount = ?, currency = ?, income_date = ?, category_id = ?, description = ?, version = version + 1
         WHERE id = ? AND user_id = ? AND version = ?`,
        [
          patch.incomeTitle ?? c.income_title,
          patch.incomeType ?? c.income_type,
          patch.amount ?? c.amount,
          patch.currency ?? c.currency,
          patch.incomeDate ?? toIsoDateOnly(c.income_date),
          patch.categoryId === undefined ? c.category_id : patch.categoryId,
          patch.description === undefined ? c.description : patch.description,
          id,
          userId,
          version,
        ]
      );
      if (res.affectedRows === 0) return { status: 'conflict' };
      const [rows] = await pool.execute('SELECT * FROM incomes WHERE id = ? AND user_id = ? LIMIT 1', [id, userId]);
      return { status: 'ok', record: mapIncome(rows[0]) };
    },

    async softDeleteIncome({ id, userId }) {
      const [res] = await pool.execute(
        'UPDATE incomes SET deleted_at = CURRENT_TIMESTAMP(3), version = version + 1 WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
        [id, userId]
      );
      return res.affectedRows > 0;
    },

    // ---------- Transactions (Expenses ONLY) ----------
    async listTransactions({ userId, from, to, categoryId, search, limit = 50 }) {
      const params = [userId];
      let sql = 'SELECT * FROM transactions WHERE user_id = ? AND deleted_at IS NULL';
      if (from) {
        sql += ' AND transaction_date >= ?';
        params.push(from);
      }
      if (to) {
        sql += ' AND transaction_date <= ?';
        params.push(to);
      }
      if (categoryId) {
        sql += ' AND category_id = ?';
        params.push(categoryId);
      }
      if (search) {
        sql += ' AND title LIKE ?';
        params.push(`%${search}%`);
      }
      sql += ` ORDER BY transaction_date DESC, created_at DESC LIMIT ${Math.min(1000, Math.max(1, Number(limit)))}`;
      const [rows] = await pool.execute(sql, params);
      return rows.map(mapTxn);
    },

    async createTransaction({ id, userId, categoryId, title, amount, currency, transactionDate, paymentMethod, tags, description }) {
      await pool.execute(
        `INSERT INTO transactions (id, user_id, category_id, title, amount, currency, transaction_date, payment_method, tags_json, description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, userId, categoryId, title, amount, currency, transactionDate, paymentMethod, JSON.stringify(tags || []), description]
      );
      const [rows] = await pool.execute('SELECT * FROM transactions WHERE id = ? AND user_id = ? LIMIT 1', [id, userId]);
      return mapTxn(rows[0]);
    },

    async updateTransaction({ id, userId, version, patch }) {
      const [existing] = await pool.execute(
        'SELECT * FROM transactions WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1',
        [id, userId]
      );
      if (!existing[0]) return { status: 'not_found' };
      if (existing[0].version !== version) return { status: 'conflict' };
      const c = existing[0];
      const [res] = await pool.execute(
        `UPDATE transactions
         SET title = ?, amount = ?, currency = ?, transaction_date = ?, category_id = ?, payment_method = ?, tags_json = ?, description = ?, version = version + 1
         WHERE id = ? AND user_id = ? AND version = ?`,
        [
          patch.title ?? c.title,
          patch.amount ?? c.amount,
          patch.currency ?? c.currency,
          patch.transactionDate ?? toIsoDateOnly(c.transaction_date),
          patch.categoryId === undefined ? c.category_id : patch.categoryId,
          patch.paymentMethod === undefined ? c.payment_method : patch.paymentMethod,
          patch.tags === undefined ? JSON.stringify(parseJsonSafe(c.tags_json, [])) : JSON.stringify(patch.tags),
          patch.description === undefined ? c.description : patch.description,
          id,
          userId,
          version,
        ]
      );
      if (res.affectedRows === 0) return { status: 'conflict' };
      const [rows] = await pool.execute('SELECT * FROM transactions WHERE id = ? AND user_id = ? LIMIT 1', [id, userId]);
      return { status: 'ok', record: mapTxn(rows[0]) };
    },

    async softDeleteTransaction({ id, userId }) {
      const [res] = await pool.execute(
        'UPDATE transactions SET deleted_at = CURRENT_TIMESTAMP(3), version = version + 1 WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
        [id, userId]
      );
      return res.affectedRows > 0;
    },

    // ---------- Budgets & Planned Allocations ----------
    async listBudgetsWithAllocations({ userId, month, year }) {
      const [bRows] = await pool.execute(
        'SELECT * FROM budgets WHERE user_id = ? AND budget_month = ? AND budget_year = ? AND deleted_at IS NULL ORDER BY created_at DESC',
        [userId, month, year]
      );
      if (bRows.length === 0) return [];
      const [aRows] = await pool.execute(
        'SELECT * FROM budget_allocations WHERE user_id = ? AND deleted_at IS NULL ORDER BY allocation_date DESC',
        [userId]
      );
      const allocByBudget = new Map();
      for (const a of aRows.map(mapAllocation)) {
        const list = allocByBudget.get(a.budgetId) || [];
        list.push(a);
        allocByBudget.set(a.budgetId, list);
      }
      return bRows.map((b) => {
        const mapped = mapBudget(b);
        return { ...mapped, allocations: allocByBudget.get(mapped.id) || [] };
      });
    },

    async createBudget({ id, userId, title, budgetMonth, budgetYear, totalBudget, currency }) {
      await pool.execute(
        `INSERT INTO budgets (id, user_id, title, budget_month, budget_year, total_budget, currency)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, userId, title, budgetMonth, budgetYear, totalBudget, currency]
      );
      const [rows] = await pool.execute('SELECT * FROM budgets WHERE id = ? AND user_id = ? LIMIT 1', [id, userId]);
      return { ...mapBudget(rows[0]), allocations: [] };
    },

    async createAllocation({ id, userId, budgetId, allocationType, amount, currency, allocationDate, description }) {
      const [b] = await pool.execute(
        'SELECT id FROM budgets WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1',
        [budgetId, userId]
      );
      if (!b[0]) return null;
      await pool.execute(
        `INSERT INTO budget_allocations (id, user_id, budget_id, allocation_type, amount, currency, allocation_date, description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, userId, budgetId, allocationType, amount, currency, allocationDate, description]
      );
      const [rows] = await pool.execute('SELECT * FROM budget_allocations WHERE id = ? AND user_id = ? LIMIT 1', [id, userId]);
      return mapAllocation(rows[0]);
    },

    async softDeleteAllocation({ id, userId }) {
      const [res] = await pool.execute(
        'UPDATE budget_allocations SET deleted_at = CURRENT_TIMESTAMP(3), version = version + 1 WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
        [id, userId]
      );
      return res.affectedRows > 0;
    },

    // ---------- Stocks, ETFs, Dynamic Charges & Specific Lot Matches ----------
    async listStockHoldings({ userId, assetClass = null }) {
      const params = [userId];
      let sql = 'SELECT * FROM stock_holdings WHERE user_id = ? AND deleted_at IS NULL';
      if (assetClass) {
        sql += ' AND asset_class = ?';
        params.push(assetClass);
      }
      sql += ' ORDER BY symbol ASC';
      const [rows] = await pool.execute(sql, params);
      return rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        categoryId: r.category_id,
        subCategoryId: r.sub_category_id,
        symbol: r.symbol,
        companyName: r.company_name,
        exchange: r.exchange,
        assetClass: r.asset_class,
        quantity: String(r.quantity),
        averageBuyPrice: String(r.average_buy_price),
        totalInvestment: String(r.total_investment),
        currency: r.currency,
        version: r.version,
      }));
    },

    async findOrCreateStockHolding({ userId, symbol, companyName, exchange, assetClass, categoryId, subCategoryId, currency }) {
      const [rows] = await pool.execute(
        `SELECT * FROM stock_holdings
         WHERE user_id = ? AND symbol = ? AND asset_class = ? AND currency = ? AND deleted_at IS NULL LIMIT 1`,
        [userId, symbol, assetClass, currency]
      );
      if (rows[0]) {
        const r = rows[0];
        if (categoryId && !r.category_id) {
          await pool.execute('UPDATE stock_holdings SET category_id = ?, sub_category_id = ? WHERE id = ? AND user_id = ?', [categoryId, subCategoryId, r.id, userId]);
        }
        return {
          id: r.id, userId: r.user_id, categoryId: categoryId || r.category_id, subCategoryId: subCategoryId || r.sub_category_id,
          symbol: r.symbol, companyName: r.company_name, exchange: r.exchange, assetClass: r.asset_class,
          quantity: String(r.quantity), averageBuyPrice: String(r.average_buy_price), totalInvestment: String(r.total_investment), currency: r.currency,
        };
      }
      const id = crypto.randomUUID();
      await pool.execute(
        `INSERT INTO stock_holdings (id, user_id, category_id, sub_category_id, symbol, company_name, exchange, asset_class, currency)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, userId, categoryId, subCategoryId, symbol, companyName, exchange, assetClass, currency]
      );
      return { id, userId, categoryId, subCategoryId, symbol, companyName, exchange, assetClass, quantity: '0.000000', averageBuyPrice: '0.0000', totalInvestment: '0.0000', currency };
    },

    async updateStockHoldingSummary({ id, userId, quantity, averageBuyPrice, totalInvestment }) {
      await pool.execute(
        'UPDATE stock_holdings SET quantity = ?, average_buy_price = ?, total_investment = ?, version = version + 1 WHERE id = ? AND user_id = ?',
        [quantity, averageBuyPrice, totalInvestment, id, userId]
      );
    },

    async listStockTransactions({ userId, holdingId = null }) {
      const params = [userId];
      let sql = 'SELECT * FROM stock_transactions WHERE user_id = ? AND deleted_at IS NULL';
      if (holdingId) {
        sql += ' AND holding_id = ?';
        params.push(holdingId);
      }
      sql += ' ORDER BY transaction_date DESC, created_at DESC';
      const [rows] = await pool.execute(sql, params);
      const [chargeRows] = await pool.execute('SELECT * FROM stock_transaction_charges WHERE user_id = ?', [userId]);
      const chargesByTxn = new Map();
      for (const c of chargeRows) {
        const arr = chargesByTxn.get(c.stock_transaction_id) || [];
        arr.push({
          id: c.id, label: c.label, calcMode: c.calc_mode,
          inputValue: String(c.input_value), computedAmount: String(c.computed_amount), currency: c.currency,
        });
        chargesByTxn.set(c.stock_transaction_id, arr);
      }
      return rows.map((r) => ({
        id: r.id, userId: r.user_id, holdingId: r.holding_id, symbol: r.symbol, exchange: r.exchange,
        transactionType: r.transaction_type, quantity: String(r.quantity), price: String(r.price),
        grossAmount: String(r.gross_amount), brokerage: String(r.brokerage), otherCharges: String(r.other_charges),
        taxes: String(r.taxes), totalCharges: String(r.total_charges), currency: r.currency,
        transactionDate: toIsoDateOnly(r.transaction_date), notes: r.notes, version: r.version,
        createdAt: fromMySqlDateTime(r.created_at), charges: chargesByTxn.get(r.id) || [],
      }));
    },

    async findStockTransactionById({ id, userId }) {
      const [rows] = await pool.execute(
        'SELECT * FROM stock_transactions WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1',
        [id, userId]
      );
      const r = rows[0];
      return r
        ? {
            id: r.id,
            holdingId: r.holding_id,
            symbol: r.symbol,
            transactionType: r.transaction_type,
            quantity: String(r.quantity),
            price: String(r.price),
            grossAmount: String(r.gross_amount),
            currency: r.currency,
            transactionDate: toIsoDateOnly(r.transaction_date),
            notes: r.notes,
            version: r.version,
          }
        : null;
    },

    async updateStockTransaction({ id, userId, version, patch }) {
      const cur = await this.findStockTransactionById({ id, userId });
      if (!cur) return { status: 'not_found' };
      if (cur.version !== version) return { status: 'conflict' };
      const [res] = await pool.execute(
        `UPDATE stock_transactions
         SET quantity = ?, price = ?, gross_amount = ?, currency = ?, transaction_date = ?, notes = ?, version = version + 1
         WHERE id = ? AND user_id = ? AND version = ?`,
        [
          patch.quantity ?? cur.quantity,
          patch.price ?? cur.price,
          patch.grossAmount ?? cur.grossAmount,
          patch.currency ?? cur.currency,
          patch.transactionDate ?? cur.transactionDate,
          patch.notes === undefined ? cur.notes : patch.notes,
          id,
          userId,
          version,
        ]
      );
      if (res.affectedRows === 0) return { status: 'conflict' };
      return { status: 'ok', record: await this.findStockTransactionById({ id, userId }) };
    },

    async createStockTradeWithChargesAndLots({ txn, charges, lotMatches }) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        await conn.execute(
          `INSERT INTO stock_transactions
           (id, user_id, holding_id, symbol, exchange, transaction_type, quantity, price, gross_amount, brokerage, other_charges, taxes, total_charges, currency, transaction_date, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [txn.id, txn.userId, txn.holdingId, txn.symbol, txn.exchange, txn.transactionType, txn.quantity, txn.price, txn.grossAmount, txn.brokerage, txn.otherCharges, txn.taxes, txn.totalCharges, txn.currency, txn.transactionDate, txn.notes]
        );
        for (const c of charges) {
          await conn.execute(
            `INSERT INTO stock_transaction_charges (id, user_id, stock_transaction_id, label, calc_mode, input_value, computed_amount, currency)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [c.id, c.userId, c.stockTransactionId, c.label, c.calcMode, c.inputValue, c.computedAmount, c.currency]
          );
        }
        for (const m of lotMatches) {
          await conn.execute(
            `INSERT INTO stock_lot_matches (id, user_id, sell_transaction_id, buy_transaction_id, matched_quantity, realized_pnl, currency)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [m.id, m.userId, m.sellTransactionId, m.buyTransactionId, m.matchedQuantity, m.realizedPnl, m.currency]
          );
        }
        await conn.commit();
        return { ...txn, charges, lotMatches };
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    },

    async softDeleteStockTransaction({ id, userId }) {
      const [res] = await pool.execute(
        'UPDATE stock_transactions SET deleted_at = CURRENT_TIMESTAMP(3), version = version + 1 WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
        [id, userId]
      );
      return res.affectedRows > 0;
    },

    async listLotMatches({ userId }) {
      const [rows] = await pool.execute('SELECT * FROM stock_lot_matches WHERE user_id = ?', [userId]);
      return rows.map((r) => ({
        id: r.id, sellTransactionId: r.sell_transaction_id, buyTransactionId: r.buy_transaction_id,
        matchedQuantity: String(r.matched_quantity), realizedPnl: String(r.realized_pnl), currency: r.currency,
      }));
    },

    // ---------- Investments & SIPs ----------
    async listInvestments({ userId }) {
      const [rows] = await pool.execute(
        'SELECT * FROM investments WHERE user_id = ? AND deleted_at IS NULL ORDER BY start_date DESC',
        [userId]
      );
      return rows.map((r) => ({
        id: r.id, userId: r.user_id, categoryId: r.category_id, subCategoryId: r.sub_category_id,
        investmentName: r.investment_name, investmentType: r.investment_type, platform: r.platform,
        currency: r.currency, startDate: toIsoDateOnly(r.start_date), status: r.status,
      }));
    },

    async createInvestment(d) {
      await pool.execute(
        `INSERT INTO investments (id, user_id, category_id, sub_category_id, investment_name, investment_type, platform, currency, start_date, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [d.id, d.userId, d.categoryId, d.subCategoryId, d.investmentName, d.investmentType, d.platform, d.currency, d.startDate, d.status]
      );
      return d;
    },

    async updateInvestment({ id, userId, patch }) {
      const [rows] = await pool.execute(
        'SELECT * FROM investments WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1',
        [id, userId]
      );
      const cur = rows[0];
      if (!cur) return null;
      await pool.execute(
        `UPDATE investments SET investment_name = ?, investment_type = ?, platform = ?, currency = ?, version = version + 1
         WHERE id = ? AND user_id = ?`,
        [
          patch.investmentName ?? cur.investment_name,
          patch.investmentType ?? cur.investment_type,
          patch.platform === undefined ? cur.platform : patch.platform,
          patch.currency ?? cur.currency,
          id,
          userId,
        ]
      );
      return {
        id,
        userId,
        investmentName: patch.investmentName ?? cur.investment_name,
        investmentType: patch.investmentType ?? cur.investment_type,
        platform: patch.platform === undefined ? cur.platform : patch.platform,
        currency: patch.currency ?? cur.currency,
        startDate: toIsoDateOnly(cur.start_date),
        status: cur.status,
      };
    },

    async softDeleteInvestment({ id, userId }) {
      const [res] = await pool.execute(
        'UPDATE investments SET deleted_at = CURRENT_TIMESTAMP(3), version = version + 1 WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
        [id, userId]
      );
      return res.affectedRows > 0;
    },

    async updateInvestmentTransaction({ id, userId, patch }) {
      const [rows] = await pool.execute(
        'SELECT * FROM investment_transactions WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1',
        [id, userId]
      );
      const cur = rows[0];
      if (!cur) return null;
      await pool.execute(
        `UPDATE investment_transactions SET transaction_type = ?, amount = ?, currency = ?, transaction_date = ?, description = ?, version = version + 1
         WHERE id = ? AND user_id = ?`,
        [
          patch.transactionType ?? cur.transaction_type,
          patch.amount ?? cur.amount,
          patch.currency ?? cur.currency,
          patch.transactionDate ?? toIsoDateOnly(cur.transaction_date),
          patch.description === undefined ? cur.description : patch.description,
          id,
          userId,
        ]
      );
      return {
        id,
        investmentId: cur.investment_id,
        transactionType: patch.transactionType ?? cur.transaction_type,
        amount: String(patch.amount ?? cur.amount),
        currency: patch.currency ?? cur.currency,
        transactionDate: patch.transactionDate ?? toIsoDateOnly(cur.transaction_date),
        description: patch.description === undefined ? cur.description : patch.description,
      };
    },

    async softDeleteInvestmentTransaction({ id, userId }) {
      const [res] = await pool.execute(
        'UPDATE investment_transactions SET deleted_at = CURRENT_TIMESTAMP(3), version = version + 1 WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
        [id, userId]
      );
      return res.affectedRows > 0;
    },

    async listInvestmentTransactions({ userId }) {
      const [rows] = await pool.execute(
        'SELECT * FROM investment_transactions WHERE user_id = ? AND deleted_at IS NULL ORDER BY transaction_date DESC',
        [userId]
      );
      return rows.map((r) => ({
        id: r.id, userId: r.user_id, investmentId: r.investment_id, transactionType: r.transaction_type,
        amount: String(r.amount), currency: r.currency, units: r.units != null ? String(r.units) : null,
        charges: String(r.charges), transactionDate: toIsoDateOnly(r.transaction_date), description: r.description,
      }));
    },

    async createInvestmentTransaction(d) {
      const [p] = await pool.execute(
        'SELECT id FROM investments WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1',
        [d.investmentId, d.userId]
      );
      if (!p[0]) return null;
      await pool.execute(
        `INSERT INTO investment_transactions (id, user_id, investment_id, transaction_type, amount, currency, units, charges, transaction_date, description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [d.id, d.userId, d.investmentId, d.transactionType, d.amount, d.currency, d.units, d.charges, d.transactionDate, d.description]
      );
      return d;
    },

    // ---------- Developer-Only Anonymous Feature Analytics ----------
    async recordFeatureEvent({ featureKey, surface, mode, day }) {
      await pool.execute(
        'INSERT INTO feature_analytics_events (id, feature_key, surface, ui_mode, event_day) VALUES (?, ?, ?, ?, ?)',
        [crypto.randomUUID(), featureKey, surface || null, mode || null, day]
      );
    },

    async getFeatureAnalyticsSummary() {
      const [[totalRow]] = await pool.query('SELECT COUNT(*) AS totalEvents FROM feature_analytics_events');
      const [[usersRow]] = await pool.query('SELECT COUNT(*) AS uniqueUsersRegistered FROM users');
      const [featureRows] = await pool.query(
        `SELECT feature_key AS featureKey, COUNT(*) AS count, MAX(created_at) AS lastUsedAt
         FROM feature_analytics_events GROUP BY feature_key ORDER BY count DESC`
      );
      const [dayRows] = await pool.query(
        `SELECT event_day AS day, COUNT(*) AS count
         FROM feature_analytics_events GROUP BY event_day ORDER BY event_day ASC`
      );
      return {
        totalEvents: Number(totalRow?.totalEvents || 0),
        uniqueUsersRegistered: Number(usersRow?.uniqueUsersRegistered || 0),
        features: featureRows.map((r) => ({
          featureKey: r.featureKey,
          count: Number(r.count),
          lastUsedAt: fromMySqlDateTime(r.lastUsedAt),
        })),
        byDay: dayRows.map((r) => ({ day: r.day, count: Number(r.count) })),
      };
    },
  };
}
