import crypto from 'node:crypto';
import { env } from '../config/env.js';

/**
 * Clean repository abstraction matching our portable SQL schema
 * (MySQL 8.0 locally, Oracle Autonomous DB when OCI wallet is ready, memory for unit tests).
 */
function createMemoryRepository() {
  const usersById = new Map();
  const userIdByEmail = new Map();
  const refreshTokensByHash = new Map();
  const syncOps = new Map();
  const featureEvents = [];
  const MAX_EVENTS = 5000;

  const categories = new Map([
    ['cat-inc-salary', { id: 'cat-inc-salary', userId: null, parentId: null, name: 'Salary', type: 'income', icon: 'briefcase', color: '#2EC4A6', isDefault: true, version: 1, deletedAt: null }],
    ['cat-exp-grocery', { id: 'cat-exp-grocery', userId: null, parentId: null, name: 'Grocery', type: 'expense', icon: 'shopping-cart', color: '#FF718E', isDefault: true, version: 1, deletedAt: null }],
    ['cat-exp-bills', { id: 'cat-exp-bills', userId: null, parentId: null, name: 'Bills & Utilities', type: 'expense', icon: 'zap', color: '#F59E0B', isDefault: true, version: 1, deletedAt: null }],
    ['cat-ast-gold', { id: 'cat-ast-gold', userId: null, parentId: null, name: 'Gold', type: 'asset', icon: 'coins', color: '#F59E0B', isDefault: true, version: 1, deletedAt: null }],
  ]);
  const incomes = new Map();
  const transactions = new Map();
  const budgets = new Map();
  const allocations = new Map();
  const stockHoldings = new Map();
  const stockTrades = new Map();
  const stockCharges = [];
  const lotMatches = [];
  const investments = new Map();
  const invTxns = new Map();

  return {
    clientType: 'memory',

    async findUserByEmail(email) {
      const id = userIdByEmail.get(email.trim().toLowerCase());
      return id ? usersById.get(id) || null : null;
    },

    async findUserById(id) {
      return usersById.get(id) || null;
    },

    async createUser({ name, email, passwordHash }) {
      const normalized = email.trim().toLowerCase();
      if (userIdByEmail.has(normalized)) return null;
      const now = new Date().toISOString();
      const user = { id: crypto.randomUUID(), name: name.trim(), email: normalized, passwordHash, accountStatus: 'active', createdAt: now, updatedAt: now };
      usersById.set(user.id, user);
      userIdByEmail.set(normalized, user.id);
      return user;
    },

    async updateUserProfile({ id, name, email, profileImage }) {
      const user = usersById.get(id);
      if (!user) return null;
      const normalized = email.trim().toLowerCase();
      const ownerOfEmail = userIdByEmail.get(normalized);
      if (ownerOfEmail && ownerOfEmail !== id) return null;
      userIdByEmail.delete(user.email);
      user.name = name.trim();
      user.email = normalized;
      user.profileImage = profileImage ?? null;
      user.updatedAt = new Date().toISOString();
      userIdByEmail.set(normalized, id);
      return user;
    },

    async updateUserPassword({ id, passwordHash }) {
      const user = usersById.get(id);
      if (!user) return;
      user.passwordHash = passwordHash;
      user.updatedAt = new Date().toISOString();
    },

    async saveRefreshToken({ tokenHash, userId, expiresAt }) {
      const row = { id: crypto.randomUUID(), tokenHash, userId, expiresAt, revokedAt: null, replacedById: null, createdAt: new Date().toISOString() };
      refreshTokensByHash.set(tokenHash, row);
      return row;
    },

    async findRefreshTokenByHash(tokenHash) {
      return refreshTokensByHash.get(tokenHash) || null;
    },

    async revokeRefreshToken(tokenHash, replacedById = null) {
      const existing = refreshTokensByHash.get(tokenHash);
      if (!existing) return;
      existing.revokedAt = new Date().toISOString();
      if (replacedById) existing.replacedById = replacedById;
    },

    async findSyncOperation(userId, idempotencyKey) {
      return syncOps.get(`${userId}:${idempotencyKey}`) || null;
    },

    async saveSyncOperation({ userId, idempotencyKey, entityType, entityId, operationType, resultJson }) {
      const key = `${userId}:${idempotencyKey}`;
      if (!syncOps.has(key)) {
        syncOps.set(key, { id: crypto.randomUUID(), userId, idempotencyKey, entityType, entityId, operationType, status: 'completed', resultJson });
      }
    },

    async listCategories({ userId, type }) {
      return Array.from(categories.values())
        .filter((c) => !c.deletedAt && (c.userId === null || c.userId === userId) && (!type || c.type === type))
        .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
    },

    async createCategory({ id, userId, parentId, name, type, icon, color }) {
      const now = new Date().toISOString();
      const row = { id, userId, parentId, name, type, icon, color, isDefault: false, version: 1, createdAt: now, updatedAt: now, deletedAt: null };
      categories.set(id, row);
      return row;
    },

    async updateCategory({ id, userId, name, icon, color, parentId }) {
      const c = categories.get(id);
      if (!c || c.deletedAt || c.isDefault || c.userId !== userId) return null;
      const updated = { ...c, name: name ?? c.name, icon: icon ?? c.icon, color: color ?? c.color, parentId: parentId === undefined ? c.parentId : parentId, version: c.version + 1, updatedAt: new Date().toISOString() };
      categories.set(id, updated);
      return updated;
    },

    async softDeleteCategory({ id, userId }) {
      const c = categories.get(id);
      if (!c || c.deletedAt || c.isDefault || c.userId !== userId) return false;
      c.deletedAt = new Date().toISOString();
      return true;
    },

    async listIncomes({ userId, from, to, limit = 50 }) {
      return Array.from(incomes.values())
        .filter((r) => !r.deletedAt && r.userId === userId && (!from || r.incomeDate >= from) && (!to || r.incomeDate <= to))
        .sort((a, b) => b.incomeDate.localeCompare(a.incomeDate))
        .slice(0, limit);
    },

    async createIncome(data) {
      const now = new Date().toISOString();
      const row = { ...data, version: 1, createdAt: now, updatedAt: now, deletedAt: null };
      incomes.set(row.id, row);
      return row;
    },

    async updateIncome({ id, userId, version, patch }) {
      const c = incomes.get(id);
      if (!c || c.deletedAt || c.userId !== userId) return { status: 'not_found' };
      if (c.version !== version) return { status: 'conflict' };
      const updated = { ...c, ...patch, version: c.version + 1, updatedAt: new Date().toISOString() };
      incomes.set(id, updated);
      return { status: 'ok', record: updated };
    },

    async softDeleteIncome({ id, userId }) {
      const c = incomes.get(id);
      if (!c || c.deletedAt || c.userId !== userId) return false;
      c.deletedAt = new Date().toISOString();
      return true;
    },

    async listTransactions({ userId, from, to, categoryId, search, limit = 50 }) {
      const q = search ? search.toLowerCase() : null;
      return Array.from(transactions.values())
        .filter(
          (r) =>
            !r.deletedAt &&
            r.userId === userId &&
            (!from || r.transactionDate >= from) &&
            (!to || r.transactionDate <= to) &&
            (!categoryId || r.categoryId === categoryId) &&
            (!q || r.title.toLowerCase().includes(q))
        )
        .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate))
        .slice(0, limit);
    },

    async createTransaction(data) {
      const now = new Date().toISOString();
      const row = { ...data, version: 1, createdAt: now, updatedAt: now, deletedAt: null };
      transactions.set(row.id, row);
      return row;
    },

    async updateTransaction({ id, userId, version, patch }) {
      const c = transactions.get(id);
      if (!c || c.deletedAt || c.userId !== userId) return { status: 'not_found' };
      if (c.version !== version) return { status: 'conflict' };
      const updated = { ...c, ...patch, version: c.version + 1, updatedAt: new Date().toISOString() };
      transactions.set(id, updated);
      return { status: 'ok', record: updated };
    },

    async softDeleteTransaction({ id, userId }) {
      const c = transactions.get(id);
      if (!c || c.deletedAt || c.userId !== userId) return false;
      c.deletedAt = new Date().toISOString();
      return true;
    },

    async listBudgetsWithAllocations({ userId, month, year }) {
      return Array.from(budgets.values())
        .filter((b) => !b.deletedAt && b.userId === userId && b.budgetMonth === month && b.budgetYear === year)
        .map((b) => ({
          ...b,
          allocations: Array.from(allocations.values()).filter((a) => !a.deletedAt && a.userId === userId && a.budgetId === b.id),
        }));
    },

    async createBudget(data) {
      const now = new Date().toISOString();
      const row = { ...data, version: 1, createdAt: now, updatedAt: now, deletedAt: null };
      budgets.set(row.id, row);
      return { ...row, allocations: [] };
    },

    async createAllocation(data) {
      const b = budgets.get(data.budgetId);
      if (!b || b.deletedAt || b.userId !== data.userId) return null;
      const now = new Date().toISOString();
      const row = { ...data, version: 1, createdAt: now, updatedAt: now, deletedAt: null };
      allocations.set(row.id, row);
      return row;
    },

    async softDeleteAllocation({ id, userId }) {
      const a = allocations.get(id);
      if (!a || a.deletedAt || a.userId !== userId) return false;
      a.deletedAt = new Date().toISOString();
      return true;
    },

    async listStockHoldings({ userId, assetClass = null }) {
      return Array.from(stockHoldings.values())
        .filter((h) => !h.deletedAt && h.userId === userId && (!assetClass || h.assetClass === assetClass));
    },

    async findOrCreateStockHolding({ userId, symbol, companyName, exchange, assetClass, categoryId, subCategoryId, currency }) {
      const existing = Array.from(stockHoldings.values()).find(
        (h) => !h.deletedAt && h.userId === userId && h.symbol === symbol && h.assetClass === assetClass && h.currency === currency
      );
      if (existing) return existing;
      const row = { id: crypto.randomUUID(), userId, symbol, companyName, exchange, assetClass, categoryId, subCategoryId, currency, quantity: '0.000000', averageBuyPrice: '0.0000', totalInvestment: '0.0000', deletedAt: null };
      stockHoldings.set(row.id, row);
      return row;
    },

    async updateStockHoldingSummary({ id, userId, quantity, averageBuyPrice, totalInvestment }) {
      const h = stockHoldings.get(id);
      if (!h || h.userId !== userId) return;
      Object.assign(h, { quantity, averageBuyPrice, totalInvestment });
    },

    async listStockTransactions({ userId, holdingId = null }) {
      return Array.from(stockTrades.values())
        .filter((t) => !t.deletedAt && t.userId === userId && (!holdingId || t.holdingId === holdingId))
        .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate))
        .map((t) => ({ ...t, charges: stockCharges.filter((c) => c.stockTransactionId === t.id) }));
    },

    async findStockTransactionById({ id, userId }) {
      const t = stockTrades.get(id);
      return t && !t.deletedAt && t.userId === userId ? t : null;
    },

    async updateStockTransaction({ id, userId, version, patch }) {
      const cur = stockTrades.get(id);
      if (!cur || cur.deletedAt || cur.userId !== userId) return { status: 'not_found' };
      if ((cur.version || 1) !== version) return { status: 'conflict' };
      const updated = { ...cur, ...patch, version: (cur.version || 1) + 1, updatedAt: new Date().toISOString() };
      stockTrades.set(id, updated);
      return { status: 'ok', record: updated };
    },

    async createStockTradeWithChargesAndLots({ txn, charges, lotMatches: matches }) {
      const row = { ...txn, version: 1, createdAt: new Date().toISOString(), deletedAt: null };
      stockTrades.set(row.id, row);
      stockCharges.push(...charges);
      lotMatches.push(...matches);
      return { ...row, charges, lotMatches: matches };
    },

    async softDeleteStockTransaction({ id, userId }) {
      const t = stockTrades.get(id);
      if (!t || t.deletedAt || t.userId !== userId) return false;
      t.deletedAt = new Date().toISOString();
      return true;
    },

    async listLotMatches({ userId }) {
      return lotMatches.filter((m) => m.userId === userId);
    },

    async listInvestments({ userId }) {
      return Array.from(investments.values()).filter((p) => !p.deletedAt && p.userId === userId);
    },

    async createInvestment(d) {
      const row = { ...d, deletedAt: null };
      investments.set(row.id, row);
      return row;
    },

    async updateInvestment({ id, userId, patch }) {
      const p = investments.get(id);
      if (!p || p.deletedAt || p.userId !== userId) return null;
      const updated = { ...p, ...patch };
      investments.set(id, updated);
      return updated;
    },

    async softDeleteInvestment({ id, userId }) {
      const p = investments.get(id);
      if (!p || p.deletedAt || p.userId !== userId) return false;
      p.deletedAt = new Date().toISOString();
      return true;
    },

    async updateInvestmentTransaction({ id, userId, patch }) {
      const t = invTxns.get(id);
      if (!t || t.deletedAt || t.userId !== userId) return null;
      const updated = { ...t, ...patch };
      invTxns.set(id, updated);
      return updated;
    },

    async softDeleteInvestmentTransaction({ id, userId }) {
      const t = invTxns.get(id);
      if (!t || t.deletedAt || t.userId !== userId) return false;
      t.deletedAt = new Date().toISOString();
      return true;
    },

    async listInvestmentTransactions({ userId }) {
      return Array.from(invTxns.values()).filter((t) => !t.deletedAt && t.userId === userId);
    },

    async createInvestmentTransaction(d) {
      const p = investments.get(d.investmentId);
      if (!p || p.deletedAt || p.userId !== d.userId) return null;
      const row = { ...d, deletedAt: null };
      invTxns.set(row.id, row);
      return row;
    },

    async recordFeatureEvent({ featureKey, surface, mode, day }) {
      featureEvents.push({ featureKey, surface: surface || null, mode: mode || null, day, at: new Date().toISOString() });
      if (featureEvents.length > MAX_EVENTS) featureEvents.splice(0, featureEvents.length - MAX_EVENTS);
    },

    async getFeatureAnalyticsSummary() {
      const counts = new Map();
      const lastUsed = new Map();
      const daily = new Map();
      for (const ev of featureEvents) {
        counts.set(ev.featureKey, (counts.get(ev.featureKey) || 0) + 1);
        lastUsed.set(ev.featureKey, ev.at);
        daily.set(ev.day, (daily.get(ev.day) || 0) + 1);
      }
      return {
        totalEvents: featureEvents.length,
        uniqueUsersRegistered: usersById.size,
        features: Array.from(counts.entries()).map(([featureKey, count]) => ({ featureKey, count, lastUsedAt: lastUsed.get(featureKey) })).sort((a, b) => b.count - a.count),
        byDay: Array.from(daily.entries()).map(([day, count]) => ({ day, count })).sort((a, b) => a.day.localeCompare(b.day)),
      };
    },
  };
}

async function initRepository() {
  if (env.dbClient === 'mysql') {
    const { createMysqlRepository } = await import('./mysqlRepository.js');
    return createMysqlRepository();
  }
  if (env.dbClient === 'oracle') {
    throw new Error('Oracle Autonomous DB adapter pending OCI wallet config. Use DB_CLIENT=mysql or memory.');
  }
  return createMemoryRepository();
}

export const repository = await initRepository();
