import { decimalToScaled, scaledToDecimal } from './money.js';

const QTY_SCALE = 1_000_000n; // DECIMAL(18, 6)
const MONEY_SCALE = 10_000n; // DECIMAL(18, 4)
const QTY_RE = /^\d{1,12}(\.\d{1,6})?$/;

export function parseQtyInput(raw, { allowZero = false } = {}) {
  const str = String(raw ?? '').trim();
  if (!QTY_RE.test(str)) return null;
  const scaled = qtyToScaled(str);
  if (!allowZero && scaled <= 0n) return null;
  if (allowZero && scaled < 0n) return null;
  return scaledToQty(scaled);
}

export function qtyToScaled(str) {
  const s = String(str ?? '0').trim();
  const neg = s.startsWith('-');
  const clean = neg ? s.slice(1) : s;
  const [intPart = '0', fracPart = ''] = clean.split('.');
  const fracPadded = (fracPart + '000000').slice(0, 6);
  const val = BigInt(intPart || '0') * QTY_SCALE + BigInt(fracPadded);
  return neg ? -val : val;
}

export function scaledToQty(scaled) {
  const neg = scaled < 0n;
  const abs = neg ? -scaled : scaled;
  const intPart = abs / QTY_SCALE;
  const fracPart = String(abs % QTY_SCALE).padStart(6, '0');
  return `${neg ? '-' : ''}${intPart}.${fracPart}`;
}

/** Exact gross = quantity (scale 1e6) * price (scale 1e4) -> money (scale 1e4) */
export function computeGrossAmount(qtyStr, priceStr) {
  const q = qtyToScaled(qtyStr);
  const p = decimalToScaled(priceStr);
  const gross = (q * p + QTY_SCALE / 2n) / QTY_SCALE;
  return scaledToDecimal(gross);
}

/** Exact unit price = totalAmount (scale 1e4) / quantity (scale 1e6) -> money (scale 1e4) */
export function computeUnitPrice(totalAmountStr, qtyStr) {
  const amt = decimalToScaled(totalAmountStr);
  const q = qtyToScaled(qtyStr);
  if (q <= 0n) return '0.0000';
  const price = (amt * QTY_SCALE + q / 2n) / q;
  return scaledToDecimal(price);
}

/** Exact percentage fee: gross * pct / 100 */
export function computePercentCharge(grossStr, pctStr) {
  const g = decimalToScaled(grossStr);
  const pct = decimalToScaled(pctStr); // scaled by 1e4
  // g * pct / (100 * 1e4)
  const denom = 100n * MONEY_SCALE;
  const amt = (g * pct + denom / 2n) / denom;
  return scaledToDecimal(amt);
}

export function resolveTradeCharges(grossAmount, builtIn, customCharges = []) {
  const brokerage = decimalToScaled(builtIn.brokerage || '0');
  const otherCharges = decimalToScaled(builtIn.otherCharges || '0');
  const taxes = decimalToScaled(builtIn.taxes || '0');
  let customSum = 0n;

  const resolvedCustom = [];
  for (const ch of customCharges) {
    const label = String(ch?.label || '').trim().slice(0, 80);
    const calcMode = ch?.calcMode === 'percent' ? 'percent' : 'flat';
    const rawVal = String(ch?.value ?? '').trim();
    if (!label) continue;
    const valScaled = decimalToScaled(rawVal);
    if (valScaled < 0n) continue;
    const inputValue = scaledToDecimal(valScaled);
    const computedAmount =
      calcMode === 'percent'
        ? computePercentCharge(grossAmount, inputValue)
        : inputValue;
    customSum += decimalToScaled(computedAmount);
    resolvedCustom.push({
      label,
      calcMode,
      inputValue,
      computedAmount,
    });
  }

  return {
    totalCharges: scaledToDecimal(brokerage + otherCharges + taxes + customSum),
    resolvedCustom,
  };
}

/**
 * Computes exact per-holding open lots, Avg Cost, Specific-Lot Realized P&L,
 * and chronological FIFO Tax View from raw trade history + optional lot matches.
 */
export function reconcileTrades(trades, lotMatches = []) {
  const sorted = [...trades].sort(
    (a, b) =>
      a.transactionDate.localeCompare(b.transactionDate) ||
      String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
      a.id.localeCompare(b.id)
  );

  // Track buy lots for Specific Identification (and default FIFO if unmatched)
  const specLots = new Map();
  const fifoQueue = [];
  const matchesBySell = new Map();
  for (const m of lotMatches) {
    const arr = matchesBySell.get(m.sellTransactionId) || [];
    arr.push(m);
    matchesBySell.set(m.sellTransactionId, arr);
  }

  let specificRealizedScaled = 0n;
  let fifoRealizedScaled = 0n;

  for (const t of sorted) {
    const qty = qtyToScaled(t.quantity);
    const gross = decimalToScaled(t.grossAmount);
    const charges = decimalToScaled(t.totalCharges || '0');

    if (t.transactionType === 'buy') {
      const totalCost = gross + charges;
      const lot = {
        buyTransactionId: t.id,
        transactionDate: t.transactionDate,
        originalQty: qty,
        remainingQty: qty,
        price: t.price,
        totalCost,
        currency: t.currency,
      };
      specLots.set(t.id, lot);
      fifoQueue.push({ ...lot });
    } else {
      const netProceeds = gross - charges;

      // 1) Specific Identification (uses explicit lotMatches if present, else FIFO fallback)
      const explicit = matchesBySell.get(t.id) || [];
      if (explicit.length > 0) {
        let matchedTotal = 0n;
        for (const m of explicit) {
          const lot = specLots.get(m.buyTransactionId);
          const mQty = qtyToScaled(m.matchedQuantity);
          if (!lot || mQty <= 0n) continue;
          const useQty = mQty <= lot.remainingQty ? mQty : lot.remainingQty;
          const buyPortion = (lot.totalCost * useQty) / lot.originalQty;
          const sellPortion = (netProceeds * useQty) / qty;
          specificRealizedScaled += sellPortion - buyPortion;
          lot.remainingQty -= useQty;
          matchedTotal += useQty;
        }
        // Any unmatched remainder falls back to FIFO
        let rem = qty - matchedTotal;
        for (const lot of specLots.values()) {
          if (rem <= 0n) break;
          if (lot.remainingQty <= 0n) continue;
          const useQty = rem <= lot.remainingQty ? rem : lot.remainingQty;
          const buyPortion = (lot.totalCost * useQty) / lot.originalQty;
          const sellPortion = (netProceeds * useQty) / qty;
          specificRealizedScaled += sellPortion - buyPortion;
          lot.remainingQty -= useQty;
          rem -= useQty;
        }
      } else {
        let rem = qty;
        for (const lot of specLots.values()) {
          if (rem <= 0n) break;
          if (lot.remainingQty <= 0n) continue;
          const useQty = rem <= lot.remainingQty ? rem : lot.remainingQty;
          const buyPortion = (lot.totalCost * useQty) / lot.originalQty;
          const sellPortion = (netProceeds * useQty) / qty;
          specificRealizedScaled += sellPortion - buyPortion;
          lot.remainingQty -= useQty;
          rem -= useQty;
        }
      }

      // 2) Pure chronological FIFO Tax View
      let fifoRem = qty;
      for (const lot of fifoQueue) {
        if (fifoRem <= 0n) break;
        if (lot.remainingQty <= 0n) continue;
        const useQty = fifoRem <= lot.remainingQty ? fifoRem : lot.remainingQty;
        const buyPortion = (lot.totalCost * useQty) / lot.originalQty;
        const sellPortion = (netProceeds * useQty) / qty;
        fifoRealizedScaled += sellPortion - buyPortion;
        lot.remainingQty -= useQty;
        fifoRem -= useQty;
      }
    }
  }

  let openQtyScaled = 0n;
  let openCostScaled = 0n;
  const openLots = [];
  for (const lot of specLots.values()) {
    if (lot.remainingQty <= 0n) continue;
    const remCost = (lot.totalCost * lot.remainingQty) / lot.originalQty;
    openQtyScaled += lot.remainingQty;
    openCostScaled += remCost;
    openLots.push({
      buyTransactionId: lot.buyTransactionId,
      transactionDate: lot.transactionDate,
      originalQuantity: scaledToQty(lot.originalQty),
      remainingQuantity: scaledToQty(lot.remainingQty),
      buyPrice: lot.price,
      costBasis: scaledToDecimal(remCost),
      currency: lot.currency,
    });
  }

  const avgBuyPriceScaled =
    openQtyScaled > 0n ? (openCostScaled * QTY_SCALE) / openQtyScaled : 0n;

  return {
    quantity: scaledToQty(openQtyScaled),
    totalInvestment: scaledToDecimal(openCostScaled),
    averageBuyPrice: scaledToDecimal(avgBuyPriceScaled),
    specificRealizedPnl: scaledToDecimal(specificRealizedScaled),
    fifoRealizedPnl: scaledToDecimal(fifoRealizedScaled),
    openLots,
  };
}
