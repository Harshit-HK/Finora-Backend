import { repository } from '../db/repository.js';
import { sendError, sendOk } from '../utils/errors.js';
import { calcPercentage, decimalToScaled, scaledToDecimal, subtractDecimals, sumDecimals } from '../utils/money.js';
import { reconcileTrades } from '../utils/portfolio.js';

export async function getOverviewReport(req, res) {
  const now = new Date();
  const month = Number(req.query.month) || now.getUTCMonth() + 1;
  const year = Number(req.query.year) || now.getUTCFullYear();
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Month must be 1–12.');
  }

  const mm = String(month).padStart(2, '0');
  const from = `${year}-${mm}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const to = `${year}-${mm}-${String(lastDay).padStart(2, '0')}`;

  const [incomes, expenses, budgets, categories] = await Promise.all([
    repository.listIncomes({ userId: req.user.id, from, to, limit: 1000 }),
    repository.listTransactions({ userId: req.user.id, from, to, limit: 1000 }),
    repository.listBudgetsWithAllocations({ userId: req.user.id, month, year }),
    repository.listCategories({ userId: req.user.id, type: 'expense' }),
  ]);

  // STRICT CURRENCY SEPARATION — NEVER mix INR and USD directly!
  const byCurrency = {};
  for (const cur of ['INR', 'USD']) {
    const incList = incomes.filter((r) => r.currency === cur);
    const expList = expenses.filter((r) => r.currency === cur);
    const budList = budgets.filter((b) => b.currency === cur);
    const allocAmounts = budList.flatMap((b) =>
      (b.allocations || []).filter((a) => a.currency === cur).map((a) => a.amount)
    );

    const incomeTotal = sumDecimals(incList.map((r) => r.amount));
    const expenseTotal = sumDecimals(expList.map((r) => r.amount));
    const netSavings = subtractDecimals(incomeTotal, expenseTotal);
    const savingsRatePct = calcPercentage(netSavings, incomeTotal);
    const budgetTotal = sumDecimals(budList.map((b) => b.totalBudget));
    const allocationsTotal = sumDecimals(allocAmounts);

    const catLookup = new Map(categories.map((c) => [c.id, c]));
    const catTotals = new Map();
    for (const tx of expList) {
      const cat = tx.categoryId ? catLookup.get(tx.categoryId) : null;
      const key = cat ? cat.name : 'Uncategorized';
      const prev = catTotals.get(key) || { name: key, color: cat?.color || '#94A3B8', amounts: [] };
      prev.amounts.push(tx.amount);
      catTotals.set(key, prev);
    }

    const expenseByCategory = Array.from(catTotals.values()).map((entry) => {
      const total = sumDecimals(entry.amounts);
      return {
        name: entry.name,
        color: entry.color,
        amount: total,
        pct: calcPercentage(total, expenseTotal),
      };
    });

    byCurrency[cur] = {
      incomeTotal,
      expenseTotal,
      netSavings,
      savingsRatePct,
      budgetTotal,
      allocationsTotal,
      incomeCount: incList.length,
      expenseCount: expList.length,
      expenseByCategory,
    };
  }

  return sendOk(res, {
    month,
    year,
    from,
    to,
    byCurrency,
    recentExpenses: expenses.slice(0, 5),
    recentIncomes: incomes.slice(0, 5),
  });
}

export async function getPortfolioReport(req, res) {
  const [holdings, allTrades, allMatches, investments, invTxns] = await Promise.all([
    repository.listStockHoldings({ userId: req.user.id }),
    repository.listStockTransactions({ userId: req.user.id }),
    repository.listLotMatches({ userId: req.user.id }),
    repository.listInvestments({ userId: req.user.id }),
    repository.listInvestmentTransactions({ userId: req.user.id }),
  ]);

  const tradesByHolding = new Map();
  for (const t of allTrades) {
    const arr = tradesByHolding.get(t.holdingId) || [];
    arr.push(t);
    tradesByHolding.set(t.holdingId, arr);
  }
  const holdingByTxn = new Map(allTrades.map((t) => [t.id, t.holdingId]));
  const matchesByHolding = new Map();
  for (const m of allMatches) {
    const hId = holdingByTxn.get(m.sellTransactionId);
    if (!hId) continue;
    const arr = matchesByHolding.get(hId) || [];
    arr.push(m);
    matchesByHolding.set(hId, arr);
  }

  const byCurrency = {};
  for (const cur of ['INR', 'USD']) {
    let stocks = 0n;
    let etfs = 0n;
    let otherAssets = 0n;
    let specificPnl = 0n;
    let fifoPnl = 0n;

    for (const h of holdings.filter((x) => x.currency === cur)) {
      const rec = reconcileTrades(tradesByHolding.get(h.id) || [], matchesByHolding.get(h.id) || []);
      const inv = decimalToScaled(rec.totalInvestment);
      if (h.assetClass === 'etf') etfs += inv;
      else if (h.assetClass === 'other') otherAssets += inv;
      else stocks += inv;
      specificPnl += decimalToScaled(rec.specificRealizedPnl);
      fifoPnl += decimalToScaled(rec.fifoRealizedPnl);
    }

    let sips = 0n;
    let mutualFunds = 0n;
    const planTypeById = new Map(investments.map((p) => [p.id, p.investmentType]));
    for (const it of invTxns.filter((x) => x.currency === cur)) {
      const sign = it.transactionType === 'redemption' || it.transactionType === 'withdraw' ? -1n : 1n;
      const amt = decimalToScaled(it.amount) * sign;
      const type = planTypeById.get(it.investmentId) || 'sip';
      if (type === 'mutual_fund') mutualFunds += amt;
      else if (type === 'sip') sips += amt;
      else otherAssets += amt;
    }

    const totalInvested = stocks + etfs + sips + mutualFunds + otherAssets;
    const breakdown = [
      { key: 'stocks', label: 'Stocks', amount: scaledToDecimal(stocks), pct: calcPercentage(scaledToDecimal(stocks), scaledToDecimal(totalInvested)), color: '#22D3EE' },
      { key: 'etfs', label: 'ETFs', amount: scaledToDecimal(etfs), pct: calcPercentage(scaledToDecimal(etfs), scaledToDecimal(totalInvested)), color: '#10B981' },
      { key: 'sips', label: 'SIPs', amount: scaledToDecimal(sips), pct: calcPercentage(scaledToDecimal(sips), scaledToDecimal(totalInvested)), color: '#7C5CFF' },
      { key: 'mutual_funds', label: 'Mutual Funds', amount: scaledToDecimal(mutualFunds), pct: calcPercentage(scaledToDecimal(mutualFunds), scaledToDecimal(totalInvested)), color: '#F59E0B' },
      { key: 'other_assets', label: 'Other Assets', amount: scaledToDecimal(otherAssets), pct: calcPercentage(scaledToDecimal(otherAssets), scaledToDecimal(totalInvested)), color: '#94A3B8' },
    ];

    byCurrency[cur] = {
      stocksTotal: scaledToDecimal(stocks),
      etfsTotal: scaledToDecimal(etfs),
      sipsTotal: scaledToDecimal(sips),
      mutualFundsTotal: scaledToDecimal(mutualFunds),
      otherAssetsTotal: scaledToDecimal(otherAssets),
      netInvestment: scaledToDecimal(totalInvested),
      // Open holdings only — realized P/L on closed trades is reported separately below!
      totalAssets: scaledToDecimal(totalInvested),
      specificRealizedPnl: scaledToDecimal(specificPnl),
      fifoRealizedPnl: scaledToDecimal(fifoPnl),
      breakdown,
    };
  }

  return sendOk(res, { byCurrency, tradeCount: allTrades.length });
}
