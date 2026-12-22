import crypto from 'node:crypto';
import { repository } from '../db/repository.js';
import { sendError, sendOk } from '../utils/errors.js';
import { isValidIsoDate, normalizeCurrency, parseMoneyInput } from '../utils/money.js';

export async function listBudgets(req, res) {
  const now = new Date();
  const month = Number(req.query.month) || now.getUTCMonth() + 1;
  const year = Number(req.query.year) || now.getUTCFullYear();
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Month must be 1–12.');
  }
  const rows = await repository.listBudgetsWithAllocations({
    userId: req.user.id,
    month,
    year,
  });
  return sendOk(res, rows, 200, { month, year });
}

export async function createBudget(req, res) {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const month = Number(req.body?.budgetMonth);
  const year = Number(req.body?.budgetYear);
  const totalBudget = parseMoneyInput(req.body?.totalBudget, { allowZero: true });
  const currency = normalizeCurrency(req.body?.currency);

  if (!title || title.length > 120) return sendError(res, 400, 'VALIDATION_ERROR', 'Budget title is required.');
  if (!Number.isInteger(month) || month < 1 || month > 12) return sendError(res, 400, 'VALIDATION_ERROR', 'Month must be 1–12.');
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid year.');
  if (!totalBudget) return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid budget amount.');
  if (!currency) return sendError(res, 400, 'VALIDATION_ERROR', 'Currency must be INR or USD.');

  const created = await repository.createBudget({
    id: crypto.randomUUID(),
    userId: req.user.id,
    title,
    budgetMonth: month,
    budgetYear: year,
    totalBudget,
    currency,
  });
  return sendOk(res, created, 201);
}

export async function createAllocation(req, res) {
  // Planned allocations ONLY — never creates an expense or investment row!
  const allocationType = typeof req.body?.allocationType === 'string' ? req.body.allocationType.trim().slice(0, 40) : 'savings';
  const amount = parseMoneyInput(req.body?.amount);
  const currency = normalizeCurrency(req.body?.currency);
  const allocationDate = typeof req.body?.allocationDate === 'string' ? req.body.allocationDate.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 500) : null;

  if (!amount) return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid allocation amount.');
  if (!currency) return sendError(res, 400, 'VALIDATION_ERROR', 'Currency must be INR or USD.');
  if (!isValidIsoDate(allocationDate)) return sendError(res, 400, 'VALIDATION_ERROR', 'Date must use YYYY-MM-DD format.');

  const created = await repository.createAllocation({
    id: crypto.randomUUID(),
    userId: req.user.id,
    budgetId: req.params.id,
    allocationType,
    amount,
    currency,
    allocationDate,
    description,
  });
  if (!created) return sendError(res, 404, 'NOT_FOUND', 'Budget not found.');
  return sendOk(res, created, 201);
}

export async function deleteAllocation(req, res) {
  const ok = await repository.softDeleteAllocation({ id: req.params.id, userId: req.user.id });
  if (!ok) return sendError(res, 404, 'NOT_FOUND', 'Allocation not found.');
  return sendOk(res, { deleted: true });
}
