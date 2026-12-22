import crypto from 'node:crypto';
import { repository } from '../db/repository.js';
import { sendError, sendOk } from '../utils/errors.js';
import { decimalToScaled, isValidIsoDate, normalizeCurrency, parseMoneyInput, scaledToDecimal } from '../utils/money.js';
import { parseQtyInput } from '../utils/portfolio.js';

export async function listInvestments(req, res) {
  const [plans, txns, categories] = await Promise.all([
    repository.listInvestments({ userId: req.user.id }),
    repository.listInvestmentTransactions({ userId: req.user.id }),
    repository.listCategories({ userId: req.user.id, type: 'asset' }),
  ]);

  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const txnByInv = new Map();
  for (const t of txns) {
    const arr = txnByInv.get(t.investmentId) || [];
    arr.push(t);
    txnByInv.set(t.investmentId, arr);
  }

  const enriched = plans.map((p) => {
    const history = txnByInv.get(p.id) || [];
    let investedScaled = 0n;
    for (const h of history) {
      if (h.transactionType === 'redemption' || h.transactionType === 'withdraw') {
        investedScaled -= decimalToScaled(h.amount);
      } else {
        investedScaled += decimalToScaled(h.amount);
      }
    }
    return {
      ...p,
      categoryName: p.categoryId ? catMap.get(p.categoryId) || null : null,
      totalInvested: scaledToDecimal(investedScaled),
      transactions: history,
    };
  });

  return sendOk(res, enriched);
}

export async function createInvestment(req, res) {
  const investmentName = typeof req.body?.investmentName === 'string' ? req.body.investmentName.trim() : '';
  const investmentType = typeof req.body?.investmentType === 'string' ? req.body.investmentType.trim().toLowerCase() : 'sip';
  const currency = normalizeCurrency(req.body?.currency);
  const startDate = typeof req.body?.startDate === 'string' ? req.body.startDate.trim() : new Date().toISOString().slice(0, 10);
  const platform = typeof req.body?.platform === 'string' ? req.body.platform.trim().slice(0, 80) : null;
  const categoryId = typeof req.body?.categoryId === 'string' && req.body.categoryId.trim() ? req.body.categoryId.trim() : null;

  if (!investmentName || investmentName.length > 160) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Investment name is required.');
  }
  if (!currency) return sendError(res, 400, 'VALIDATION_ERROR', 'Currency must be INR or USD.');
  if (!isValidIsoDate(startDate)) return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid start date.');

  const created = await repository.createInvestment({
    id: crypto.randomUUID(),
    userId: req.user.id,
    categoryId,
    subCategoryId: null,
    investmentName,
    investmentType,
    platform,
    currency,
    startDate,
    status: 'active',
  });
  return sendOk(res, { ...created, totalInvested: '0.0000', transactions: [] }, 201);
}

export async function createInvestmentTransaction(req, res) {
  const transactionType = typeof req.body?.transactionType === 'string' ? req.body.transactionType.trim().toLowerCase() : 'sip';
  const amount = parseMoneyInput(req.body?.amount);
  const currency = normalizeCurrency(req.body?.currency);
  const transactionDate = typeof req.body?.transactionDate === 'string' ? req.body.transactionDate.trim() : '';
  const units = req.body?.units ? parseQtyInput(req.body.units, { allowZero: true }) : null;
  const charges = parseMoneyInput(req.body?.charges || '0', { allowZero: true });
  const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 500) : null;

  if (!amount) return sendError(res, 400, 'VALIDATION_ERROR', 'Amount must be a positive decimal.');
  if (!currency) return sendError(res, 400, 'VALIDATION_ERROR', 'Currency must be INR or USD.');
  if (!isValidIsoDate(transactionDate)) return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid date.');
  if (!charges) return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid charges amount.');

  const created = await repository.createInvestmentTransaction({
    id: crypto.randomUUID(),
    userId: req.user.id,
    investmentId: req.params.id,
    transactionType,
    amount,
    currency,
    units,
    charges,
    transactionDate,
    description,
  });
  if (!created) return sendError(res, 404, 'NOT_FOUND', 'Investment plan not found.');
  return sendOk(res, created, 201);
}

export async function updateInvestment(req, res) {
  const patch = {};
  if (req.body?.investmentName !== undefined) {
    const n = String(req.body.investmentName).trim();
    if (!n || n.length > 160) return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid plan name.');
    patch.investmentName = n;
  }
  if (req.body?.investmentType !== undefined) patch.investmentType = String(req.body.investmentType).trim().toLowerCase();
  if (req.body?.platform !== undefined) patch.platform = req.body.platform ? String(req.body.platform).trim().slice(0, 80) : null;
  if (req.body?.currency !== undefined) {
    const c = normalizeCurrency(req.body.currency);
    if (!c) return sendError(res, 400, 'VALIDATION_ERROR', 'Currency must be INR or USD.');
    patch.currency = c;
  }
  const updated = await repository.updateInvestment({ id: req.params.id, userId: req.user.id, patch });
  if (!updated) return sendError(res, 404, 'NOT_FOUND', 'Investment plan not found.');
  return sendOk(res, updated);
}

export async function deleteInvestment(req, res) {
  const ok = await repository.softDeleteInvestment({ id: req.params.id, userId: req.user.id });
  if (!ok) return sendError(res, 404, 'NOT_FOUND', 'Investment plan not found.');
  return sendOk(res, { deleted: true });
}

export async function updateInvestmentTransaction(req, res) {
  const patch = {};
  if (req.body?.transactionType !== undefined) patch.transactionType = String(req.body.transactionType).trim().toLowerCase();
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
  if (req.body?.description !== undefined) patch.description = req.body.description ? String(req.body.description).trim().slice(0, 500) : null;
  const updated = await repository.updateInvestmentTransaction({ id: req.params.id, userId: req.user.id, patch });
  if (!updated) return sendError(res, 404, 'NOT_FOUND', 'Entry not found.');
  return sendOk(res, updated);
}

export async function deleteInvestmentTransaction(req, res) {
  const ok = await repository.softDeleteInvestmentTransaction({ id: req.params.id, userId: req.user.id });
  if (!ok) return sendError(res, 404, 'NOT_FOUND', 'Entry not found.');
  return sendOk(res, { deleted: true });
}

export async function bulkDeleteInvestmentTransactions(req, res) {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x) => typeof x === 'string' && x.trim()).slice(0, 100) : [];
  if (ids.length === 0) return sendError(res, 400, 'VALIDATION_ERROR', 'Provide at least one ID.');
  let deletedCount = 0;
  for (const id of ids) {
    if (await repository.softDeleteInvestmentTransaction({ id, userId: req.user.id })) deletedCount += 1;
  }
  return sendOk(res, { deletedCount });
}
