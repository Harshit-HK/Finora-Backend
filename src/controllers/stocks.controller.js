import crypto from 'node:crypto';
import { repository } from '../db/repository.js';
import { sendError, sendOk } from '../utils/errors.js';
import { decimalToScaled, isValidIsoDate, normalizeCurrency, parseMoneyInput, scaledToDecimal } from '../utils/money.js';
import {
  computeGrossAmount,
  computeUnitPrice,
  parseQtyInput,
  qtyToScaled,
  reconcileTrades,
  resolveTradeCharges,
} from '../utils/portfolio.js';

const ALLOWED_ASSET_CLASSES = new Set(['equity_stock', 'etf', 'other']);

export async function listHoldings(req, res) {
  const assetClass =
    typeof req.query.assetClass === 'string' && ALLOWED_ASSET_CLASSES.has(req.query.assetClass)
      ? req.query.assetClass
      : null;
  const groupByCategory = req.query.groupBy === 'category';

  const [holdings, allTrades, allMatches, categories] = await Promise.all([
    repository.listStockHoldings({ userId: req.user.id, assetClass }),
    repository.listStockTransactions({ userId: req.user.id }),
    repository.listLotMatches({ userId: req.user.id }),
    repository.listCategories({ userId: req.user.id, type: 'asset' }),
  ]);

  const catMap = new Map(categories.map((c) => [c.id, c]));
  const tradesByHolding = new Map();
  for (const t of allTrades) {
    const arr = tradesByHolding.get(t.holdingId) || [];
    arr.push(t);
    tradesByHolding.set(t.holdingId, arr);
  }
  const matchesByHolding = new Map();
  const holdingByTxn = new Map(allTrades.map((t) => [t.id, t.holdingId]));
  for (const m of allMatches) {
    const hId = holdingByTxn.get(m.sellTransactionId);
    if (!hId) continue;
    const arr = matchesByHolding.get(hId) || [];
    arr.push(m);
    matchesByHolding.set(hId, arr);
  }

  const enriched = holdings.map((h) => {
    const rec = reconcileTrades(tradesByHolding.get(h.id) || [], matchesByHolding.get(h.id) || []);
    const cat = h.categoryId ? catMap.get(h.categoryId) : null;
    const subCat = h.subCategoryId ? catMap.get(h.subCategoryId) : null;
    return {
      ...h,
      categoryName: cat?.name || 'Uncategorized',
      categoryIcon: cat?.icon || 'trending-up',
      categoryColor: cat?.color || '#22D3EE',
      subCategoryName: subCat?.name || null,
      ...rec,
    };
  });

  if (!groupByCategory) {
    return sendOk(res, enriched);
  }

  // Group cleanly by Category -> Sub-Category -> Holdings (strictly per currency)
  const groupMap = new Map();
  for (const h of enriched) {
    const key = `${h.currency}:${h.categoryId || 'uncat'}`;
    const prev = groupMap.get(key) || {
      categoryId: h.categoryId || null,
      categoryName: h.categoryName,
      categoryIcon: h.categoryIcon,
      categoryColor: h.categoryColor,
      currency: h.currency,
      holdingCount: 0,
      totalInvestmentScaled: 0n,
      specificRealizedScaled: 0n,
      fifoRealizedScaled: 0n,
      holdings: [],
    };
    prev.holdingCount += 1;
    prev.totalInvestmentScaled += decimalToScaled(h.totalInvestment);
    prev.specificRealizedScaled += decimalToScaled(h.specificRealizedPnl);
    prev.fifoRealizedScaled += decimalToScaled(h.fifoRealizedPnl);
    prev.holdings.push(h);
    groupMap.set(key, prev);
  }

  const groups = Array.from(groupMap.values()).map((g) => ({
    categoryId: g.categoryId,
    categoryName: g.categoryName,
    categoryIcon: g.categoryIcon,
    categoryColor: g.categoryColor,
    currency: g.currency,
    holdingCount: g.holdingCount,
    totalInvestment: scaledToDecimal(g.totalInvestmentScaled),
    specificRealizedPnl: scaledToDecimal(g.specificRealizedScaled),
    fifoRealizedPnl: scaledToDecimal(g.fifoRealizedScaled),
    holdings: g.holdings,
  }));

  return sendOk(res, { groups, holdings: enriched });
}

export async function listStockTrades(req, res) {
  const holdingId = typeof req.query.holdingId === 'string' && req.query.holdingId.trim()
    ? req.query.holdingId.trim()
    : null;
  const rows = await repository.listStockTransactions({ userId: req.user.id, holdingId });
  return sendOk(res, rows);
}

export async function createStockTrade(req, res) {
  // Minimal mandatory fields for frictionless entry!
  const symbol = typeof req.body?.symbol === 'string' ? req.body.symbol.trim().toUpperCase().slice(0, 30) : '';
  const transactionType = req.body?.transactionType === 'sell' ? 'sell' : req.body?.transactionType === 'buy' ? 'buy' : null;
  const rawQty = String(req.body?.quantity ?? '').trim();
  const quantity = rawQty === '' ? '1.000000' : parseQtyInput(rawQty);
  const hasTotalAmount = req.body?.totalAmount !== undefined && String(req.body.totalAmount).trim() !== '';
  const totalAmountInput = hasTotalAmount ? parseMoneyInput(req.body.totalAmount, { allowZero: true }) : null;
  const priceInput = !hasTotalAmount ? parseMoneyInput(req.body?.price, { allowZero: true }) : null;
  const currency = normalizeCurrency(req.body?.currency);
  const transactionDate = typeof req.body?.transactionDate === 'string' ? req.body.transactionDate.trim() : '';

  if (!symbol) return sendError(res, 400, 'VALIDATION_ERROR', 'Stock/ETF symbol is required.');
  if (!transactionType) return sendError(res, 400, 'VALIDATION_ERROR', 'Transaction type must be buy or sell.');
  if (!quantity) return sendError(res, 400, 'VALIDATION_ERROR', 'Quantity must be a positive number when provided.');
  if (hasTotalAmount && !totalAmountInput) return sendError(res, 400, 'VALIDATION_ERROR', 'Total amount must be a valid decimal amount.');
  if (!hasTotalAmount && !priceInput) return sendError(res, 400, 'VALIDATION_ERROR', 'Total amount or price must be a valid decimal amount.');
  if (!currency) return sendError(res, 400, 'VALIDATION_ERROR', 'Currency must be INR or USD.');
  if (!isValidIsoDate(transactionDate)) return sendError(res, 400, 'VALIDATION_ERROR', 'Transaction date must use YYYY-MM-DD format.');

  const price = hasTotalAmount ? computeUnitPrice(totalAmountInput, quantity) : priceInput;

  // Optional fields
  const companyName = typeof req.body?.companyName === 'string' && req.body.companyName.trim()
    ? req.body.companyName.trim().slice(0, 160)
    : symbol;
  const exchange = typeof req.body?.exchange === 'string' && req.body.exchange.trim()
    ? req.body.exchange.trim().toUpperCase().slice(0, 20)
    : null;
  const assetClass = ALLOWED_ASSET_CLASSES.has(req.body?.assetClass) ? req.body.assetClass : 'equity_stock';
  const categoryId = typeof req.body?.categoryId === 'string' && req.body.categoryId.trim() ? req.body.categoryId.trim() : null;
  const subCategoryId = typeof req.body?.subCategoryId === 'string' && req.body.subCategoryId.trim() ? req.body.subCategoryId.trim() : null;
  const notes = typeof req.body?.notes === 'string' && req.body.notes.trim() ? req.body.notes.trim().slice(0, 500) : null;

  const brokerage = parseMoneyInput(req.body?.brokerage || '0', { allowZero: true });
  const otherCharges = parseMoneyInput(req.body?.otherCharges || '0', { allowZero: true });
  const taxes = parseMoneyInput(req.body?.taxes || '0', { allowZero: true });
  if (!brokerage || !otherCharges || !taxes) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Charge/tax fields must be valid non-negative decimal strings.');
  }

  const grossAmount = hasTotalAmount ? totalAmountInput : computeGrossAmount(quantity, price);
  const customCharges = Array.isArray(req.body?.charges) ? req.body.charges.slice(0, 20) : [];
  const { totalCharges, resolvedCustom } = resolveTradeCharges(
    grossAmount,
    { brokerage, otherCharges, taxes },
    customCharges
  );

  // Upsert / locate holding
  const holding = await repository.findOrCreateStockHolding({
    userId: req.user.id,
    symbol,
    companyName,
    exchange,
    assetClass,
    categoryId,
    subCategoryId,
    currency,
  });

  // Check oversell protection & validate explicit lot matches on SELL
  const existingTrades = await repository.listStockTransactions({ userId: req.user.id, holdingId: holding.id });
  const existingMatches = await repository.listLotMatches({ userId: req.user.id });
  const currentState = reconcileTrades(existingTrades, existingMatches);

  const requestedLotMatches = Array.isArray(req.body?.lotMatches) ? req.body.lotMatches : [];
  const normalizedLotMatches = [];

  if (transactionType === 'sell') {
    const sellQty = qtyToScaled(quantity);
    const openQty = qtyToScaled(currentState.quantity);
    if (sellQty > openQty) {
      return sendError(
        res,
        422,
        'BUSINESS_RULE_VIOLATION',
        `Cannot sell ${quantity} units — only ${currentState.quantity} open units held.`
      );
    }

    const openLotMap = new Map(currentState.openLots.map((l) => [l.buyTransactionId, l]));
    for (const lm of requestedLotMatches) {
      const buyTxnId = typeof lm?.buyTransactionId === 'string' ? lm.buyTransactionId.trim() : '';
      const mQtyStr = parseQtyInput(lm?.quantity);
      const lot = openLotMap.get(buyTxnId);
      if (!lot || !mQtyStr) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid buy lot selected for matching.');
      }
      if (qtyToScaled(mQtyStr) > qtyToScaled(lot.remainingQuantity)) {
        return sendError(
          res,
          422,
          'BUSINESS_RULE_VIOLATION',
          `Selected lot only has ${lot.remainingQuantity} units remaining.`
        );
      }
      normalizedLotMatches.push({
        buyTransactionId: buyTxnId,
        matchedQuantity: mQtyStr,
      });
    }
  }

  const txnId = crypto.randomUUID();
  const created = await repository.createStockTradeWithChargesAndLots({
    txn: {
      id: txnId,
      userId: req.user.id,
      holdingId: holding.id,
      symbol,
      exchange,
      transactionType,
      quantity,
      price,
      grossAmount,
      brokerage,
      otherCharges,
      taxes,
      totalCharges,
      currency,
      transactionDate,
      notes,
    },
    charges: resolvedCustom.map((c) => ({
      id: crypto.randomUUID(),
      userId: req.user.id,
      stockTransactionId: txnId,
      currency,
      ...c,
    })),
    lotMatches: normalizedLotMatches.map((m) => ({
      id: crypto.randomUUID(),
      userId: req.user.id,
      sellTransactionId: txnId,
      buyTransactionId: m.buyTransactionId,
      matchedQuantity: m.matchedQuantity,
      realizedPnl: '0.0000',
      currency,
    })),
  });

  // Reconcile holding summary right after write
  const updatedTrades = await repository.listStockTransactions({ userId: req.user.id, holdingId: holding.id });
  const updatedMatches = await repository.listLotMatches({ userId: req.user.id });
  const reconciled = reconcileTrades(updatedTrades, updatedMatches);
  await repository.updateStockHoldingSummary({
    id: holding.id,
    userId: req.user.id,
    quantity: reconciled.quantity,
    averageBuyPrice: reconciled.averageBuyPrice,
    totalInvestment: reconciled.totalInvestment,
  });

  return sendOk(res, { transaction: created, holding: { ...holding, ...reconciled } }, 201);
}

export async function updateStockTrade(req, res) {
  const version = Number(req.body?.version);
  if (!Number.isInteger(version) || version < 1) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Valid integer version is required.');
  }
  const existing = await repository.findStockTransactionById({ id: req.params.id, userId: req.user.id });
  if (!existing) return sendError(res, 404, 'NOT_FOUND', 'Trade not found.');

  const quantity =
    req.body?.quantity !== undefined && String(req.body.quantity).trim() !== ''
      ? parseQtyInput(req.body.quantity)
      : existing.quantity;
  if (!quantity) return sendError(res, 400, 'VALIDATION_ERROR', 'Quantity must be positive.');

  let grossAmount = existing.grossAmount;
  let price = existing.price;
  if (req.body?.totalAmount !== undefined && String(req.body.totalAmount).trim() !== '') {
    grossAmount = parseMoneyInput(req.body.totalAmount, { allowZero: true });
    if (!grossAmount) return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid total amount.');
    price = computeUnitPrice(grossAmount, quantity);
  } else if (req.body?.quantity !== undefined) {
    price = computeUnitPrice(grossAmount, quantity);
  }

  const currency = req.body?.currency !== undefined ? normalizeCurrency(req.body.currency) : existing.currency;
  if (!currency) return sendError(res, 400, 'VALIDATION_ERROR', 'Currency must be INR or USD.');

  const transactionDate =
    req.body?.transactionDate !== undefined ? String(req.body.transactionDate).trim() : existing.transactionDate;
  if (!isValidIsoDate(transactionDate)) return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid trade date.');

  const notes = req.body?.notes !== undefined
    ? (req.body.notes ? String(req.body.notes).trim().slice(0, 500) : null)
    : existing.notes;

  const result = await repository.updateStockTransaction({
    id: req.params.id,
    userId: req.user.id,
    version,
    patch: { quantity, price, grossAmount, currency, transactionDate, notes },
  });
  if (result.status === 'conflict') {
    return sendError(res, 409, 'CONFLICT', 'Trade changed elsewhere. Reload and retry.');
  }

  const updatedTrades = await repository.listStockTransactions({ userId: req.user.id, holdingId: existing.holdingId });
  const updatedMatches = await repository.listLotMatches({ userId: req.user.id });
  const reconciled = reconcileTrades(updatedTrades, updatedMatches);
  await repository.updateStockHoldingSummary({
    id: existing.holdingId,
    userId: req.user.id,
    quantity: reconciled.quantity,
    averageBuyPrice: reconciled.averageBuyPrice,
    totalInvestment: reconciled.totalInvestment,
  });

  return sendOk(res, { transaction: result.record, reconciled });
}

export async function deleteStockTrade(req, res) {
  const trade = await repository.findStockTransactionById({ id: req.params.id, userId: req.user.id });
  if (!trade) return sendError(res, 404, 'NOT_FOUND', 'Trade not found.');
  await repository.softDeleteStockTransaction({ id: req.params.id, userId: req.user.id });

  const updatedTrades = await repository.listStockTransactions({ userId: req.user.id, holdingId: trade.holdingId });
  const updatedMatches = await repository.listLotMatches({ userId: req.user.id });
  const reconciled = reconcileTrades(updatedTrades, updatedMatches);
  await repository.updateStockHoldingSummary({
    id: trade.holdingId,
    userId: req.user.id,
    quantity: reconciled.quantity,
    averageBuyPrice: reconciled.averageBuyPrice,
    totalInvestment: reconciled.totalInvestment,
  });

  return sendOk(res, { deleted: true });
}

export async function bulkDeleteStockTrades(req, res) {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x) => typeof x === 'string' && x.trim()).slice(0, 100) : [];
  if (ids.length === 0) return sendError(res, 400, 'VALIDATION_ERROR', 'Provide at least one ID.');
  const touchedHoldings = new Set();
  let deletedCount = 0;
  for (const id of ids) {
    const trade = await repository.findStockTransactionById({ id, userId: req.user.id });
    if (!trade) continue;
    if (await repository.softDeleteStockTransaction({ id, userId: req.user.id })) {
      touchedHoldings.add(trade.holdingId);
      deletedCount += 1;
    }
  }
  const updatedMatches = await repository.listLotMatches({ userId: req.user.id });
  for (const hId of touchedHoldings) {
    const updatedTrades = await repository.listStockTransactions({ userId: req.user.id, holdingId: hId });
    const reconciled = reconcileTrades(updatedTrades, updatedMatches);
    await repository.updateStockHoldingSummary({
      id: hId,
      userId: req.user.id,
      quantity: reconciled.quantity,
      averageBuyPrice: reconciled.averageBuyPrice,
      totalInvestment: reconciled.totalInvestment,
    });
  }
  return sendOk(res, { deletedCount });
}
