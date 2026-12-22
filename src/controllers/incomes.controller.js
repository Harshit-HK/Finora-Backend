import crypto from 'node:crypto';
import { repository } from '../db/repository.js';
import { sendError, sendOk } from '../utils/errors.js';
import { isValidIsoDate, normalizeCurrency, parseMoneyInput } from '../utils/money.js';

export async function listIncomes(req, res) {
  const from = typeof req.query.from === 'string' && isValidIsoDate(req.query.from) ? req.query.from : null;
  const to = typeof req.query.to === 'string' && isValidIsoDate(req.query.to) ? req.query.to : null;
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const rows = await repository.listIncomes({ userId: req.user.id, from, to, limit });
  return sendOk(res, rows, 200, { limit, count: rows.length });
}

export async function createIncome(req, res) {
  const incomeTitle = typeof req.body?.incomeTitle === 'string' ? req.body.incomeTitle.trim() : '';
  const incomeType = typeof req.body?.incomeType === 'string' ? req.body.incomeType.trim().slice(0, 40) : 'salary';
  const amount = parseMoneyInput(req.body?.amount);
  const currency = normalizeCurrency(req.body?.currency);
  const incomeDate = typeof req.body?.incomeDate === 'string' ? req.body.incomeDate.trim() : '';
  const categoryId = typeof req.body?.categoryId === 'string' && req.body.categoryId.trim()
    ? req.body.categoryId.trim()
    : null;
  const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 500) : null;

  if (!incomeTitle || incomeTitle.length > 160) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Income title is required (1–160 characters).');
  }
  if (!amount) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Amount must be a positive decimal string (up to 4 decimals).');
  }
  if (!currency) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Currency must be INR or USD.');
  }
  if (!isValidIsoDate(incomeDate)) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Income date must use YYYY-MM-DD format.');
  }

  const idemKey = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'].trim() : '';
  if (idemKey) {
    const existing = await repository.findSyncOperation(req.user.id, idemKey);
    if (existing?.resultJson) {
      return sendOk(res, existing.resultJson, 200, { duplicate: true });
    }
  }

  const created = await repository.createIncome({
    id: crypto.randomUUID(),
    userId: req.user.id,
    categoryId,
    incomeTitle,
    incomeType,
    amount,
    currency,
    incomeDate,
    description,
  });

  if (idemKey) {
    await repository.saveSyncOperation({
      userId: req.user.id,
      idempotencyKey: idemKey,
      entityType: 'incomes',
      entityId: created.id,
      operationType: 'create',
      resultJson: created,
    });
  }

  return sendOk(res, created, 201);
}

export async function updateIncome(req, res) {
  const version = Number(req.body?.version);
  if (!Number.isInteger(version) || version < 1) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Valid integer version is required.');
  }

  const patch = {};
  if (req.body?.incomeTitle !== undefined) {
    const t = String(req.body.incomeTitle).trim();
    if (!t || t.length > 160) return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid income title.');
    patch.incomeTitle = t;
  }
  if (req.body?.incomeType !== undefined) patch.incomeType = String(req.body.incomeType).trim().slice(0, 40);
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
  if (req.body?.incomeDate !== undefined) {
    if (!isValidIsoDate(req.body.incomeDate)) return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid date.');
    patch.incomeDate = req.body.incomeDate;
  }
  if (req.body?.categoryId !== undefined) patch.categoryId = req.body.categoryId || null;
  if (req.body?.description !== undefined) patch.description = req.body.description ? String(req.body.description).trim().slice(0, 500) : null;

  const result = await repository.updateIncome({ id: req.params.id, userId: req.user.id, version, patch });
  if (result.status === 'not_found') return sendError(res, 404, 'NOT_FOUND', 'Income record not found.');
  if (result.status === 'conflict') return sendError(res, 409, 'CONFLICT', 'Record changed elsewhere. Reload and retry.');
  return sendOk(res, result.record);
}

export async function deleteIncome(req, res) {
  const ok = await repository.softDeleteIncome({ id: req.params.id, userId: req.user.id });
  if (!ok) return sendError(res, 404, 'NOT_FOUND', 'Income record not found.');
  return sendOk(res, { deleted: true });
}

export async function bulkDeleteIncomes(req, res) {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x) => typeof x === 'string' && x.trim()).slice(0, 100) : [];
  if (ids.length === 0) return sendError(res, 400, 'VALIDATION_ERROR', 'Provide at least one ID to delete.');
  let deletedCount = 0;
  for (const id of ids) {
    if (await repository.softDeleteIncome({ id, userId: req.user.id })) deletedCount += 1;
  }
  return sendOk(res, { deletedCount });
}
