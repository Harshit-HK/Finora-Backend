import crypto from 'node:crypto';
import { repository } from '../db/repository.js';
import { sendError, sendOk } from '../utils/errors.js';
import { isValidIsoDate, normalizeCurrency, parseMoneyInput } from '../utils/money.js';

export async function listTransactions(req, res) {
  const from = typeof req.query.from === 'string' && isValidIsoDate(req.query.from) ? req.query.from : null;
  const to = typeof req.query.to === 'string' && isValidIsoDate(req.query.to) ? req.query.to : null;
  const categoryId = typeof req.query.categoryId === 'string' && req.query.categoryId.trim() ? req.query.categoryId.trim() : null;
  const search = typeof req.query.search === 'string' && req.query.search.trim() ? req.query.search.trim().slice(0, 80) : null;
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));

  const rows = await repository.listTransactions({
    userId: req.user.id,
    from,
    to,
    categoryId,
    search,
    limit,
  });
  return sendOk(res, rows, 200, { limit, count: rows.length });
}

export async function createTransaction(req, res) {
  // Strictly EXPENSES ONLY — salary/income must go to /incomes!
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const amount = parseMoneyInput(req.body?.amount);
  const currency = normalizeCurrency(req.body?.currency);
  const transactionDate = typeof req.body?.transactionDate === 'string' ? req.body.transactionDate.trim() : '';
  const categoryId = typeof req.body?.categoryId === 'string' && req.body.categoryId.trim()
    ? req.body.categoryId.trim()
    : null;
  const paymentMethod = typeof req.body?.paymentMethod === 'string' ? req.body.paymentMethod.trim().slice(0, 40) : null;
  const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 500) : null;
  const tags = Array.isArray(req.body?.tags)
    ? req.body.tags.map((t) => String(t).trim().slice(0, 30)).filter(Boolean).slice(0, 10)
    : [];

  if (!title || title.length > 160) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Expense title is required (1–160 characters).');
  }
  if (!amount) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Amount must be a positive decimal string (up to 4 decimals).');
  }
  if (!currency) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Currency must be INR or USD.');
  }
  if (!isValidIsoDate(transactionDate)) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Transaction date must use YYYY-MM-DD format.');
  }

  const idemKey = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'].trim() : '';
  if (idemKey) {
    const existing = await repository.findSyncOperation(req.user.id, idemKey);
    if (existing?.resultJson) {
      return sendOk(res, existing.resultJson, 200, { duplicate: true });
    }
  }

  const created = await repository.createTransaction({
    id: crypto.randomUUID(),
    userId: req.user.id,
    categoryId,
    title,
    amount,
    currency,
    transactionDate,
    paymentMethod,
    tags,
    description,
  });

  if (idemKey) {
    await repository.saveSyncOperation({
      userId: req.user.id,
      idempotencyKey: idemKey,
      entityType: 'transactions',
      entityId: created.id,
      operationType: 'create',
      resultJson: created,
    });
  }

  return sendOk(res, created, 201);
}

export async function updateTransaction(req, res) {
  const version = Number(req.body?.version);
  if (!Number.isInteger(version) || version < 1) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Valid integer version is required.');
  }

  const patch = {};
  if (req.body?.title !== undefined) {
    const t = String(req.body.title).trim();
    if (!t || t.length > 160) return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid expense title.');
    patch.title = t;
  }
  if (req.body?.amount !== undefined) {
    const a = parseMoneyInput(req.body.amount);
    if (!a) return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid amount.');
    patch.amount = a;
  }
  if (req.body?.currency !== undefined) {
    const c = normalizeCurrency(req.body.currency);
    if (!c) return sendError(res, 400, 'VALIDATION_ERROR', 'Currency must be INR or USD.');
    patch.currency = c;
  }
  if (req.body?.transactionDate !== undefined) {
    if (!isValidIsoDate(req.body.transactionDate)) return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid date.');
    patch.transactionDate = req.body.transactionDate;
  }
  if (req.body?.categoryId !== undefined) patch.categoryId = req.body.categoryId || null;
  if (req.body?.paymentMethod !== undefined) patch.paymentMethod = req.body.paymentMethod ? String(req.body.paymentMethod).trim().slice(0, 40) : null;
  if (req.body?.description !== undefined) patch.description = req.body.description ? String(req.body.description).trim().slice(0, 500) : null;
  if (Array.isArray(req.body?.tags)) {
    patch.tags = req.body.tags.map((t) => String(t).trim().slice(0, 30)).filter(Boolean).slice(0, 10);
  }

  const result = await repository.updateTransaction({ id: req.params.id, userId: req.user.id, version, patch });
  if (result.status === 'not_found') return sendError(res, 404, 'NOT_FOUND', 'Expense transaction not found.');
  if (result.status === 'conflict') return sendError(res, 409, 'CONFLICT', 'Record changed elsewhere. Reload and retry.');
  return sendOk(res, result.record);
}

export async function deleteTransaction(req, res) {
  const ok = await repository.softDeleteTransaction({ id: req.params.id, userId: req.user.id });
  if (!ok) return sendError(res, 404, 'NOT_FOUND', 'Expense transaction not found.');
  return sendOk(res, { deleted: true });
}

export async function bulkDeleteTransactions(req, res) {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x) => typeof x === 'string' && x.trim()).slice(0, 100) : [];
  if (ids.length === 0) return sendError(res, 400, 'VALIDATION_ERROR', 'Provide at least one ID to delete.');
  let deletedCount = 0;
  for (const id of ids) {
    if (await repository.softDeleteTransaction({ id, userId: req.user.id })) deletedCount += 1;
  }
  return sendOk(res, { deletedCount });
}
