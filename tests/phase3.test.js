import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.DB_CLIENT = 'memory';
process.env.DEVELOPER_EMAILS = 'owner@finora.local';
process.env.JWT_ACCESS_SECRET = 'test-secret-minimum-32-characters-long-phase3';

const { default: app } = await import('../src/app.js');

let server;
let baseUrl;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function registerUser(name, email) {
  const res = await fetch(`${baseUrl}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password: 'Password123!' }),
  });
  return (await res.json()).data;
}

test('specific lot matching vs FIFO tax view, dynamic GST/percent charges, oversell guard, and user isolation', async () => {
  const harry = await registerUser('Harry', 'harry-p3@finora.local');
  const ashish = await registerUser('Ashish', 'ashish-p3@finora.local');
  const h = { 'Content-Type': 'application/json', Authorization: `Bearer ${harry.accessToken}` };
  const a = { 'Content-Type': 'application/json', Authorization: `Bearer ${ashish.accessToken}` };

  // Lot #1 (older): Buy 10 GOLD @ 120 + flat GST ₹10 = 1210 cost
  const b1Res = await fetch(`${baseUrl}/api/v1/stocks/transactions`, {
    method: 'POST',
    headers: h,
    body: JSON.stringify({
      symbol: 'GOLDBEES',
      assetClass: 'etf',
      categoryId: 'cat-ast-gold',
      transactionType: 'buy',
      quantity: '10',
      price: '120',
      currency: 'INR',
      transactionDate: '2026-10-01',
      charges: [{ label: 'GST Charges', calcMode: 'flat', value: '10' }],
    }),
  });
  assert.equal(b1Res.status, 201);
  const b1 = (await b1Res.json()).data.transaction;
  assert.equal(b1.totalCharges, '10.0000');

  // Lot #2 (newer dip buy): Buy 10 GOLD @ 80 + 1% Platform Fee (₹8) = 808 cost
  const b2Res = await fetch(`${baseUrl}/api/v1/stocks/transactions`, {
    method: 'POST',
    headers: h,
    body: JSON.stringify({
      symbol: 'GOLDBEES',
      assetClass: 'etf',
      categoryId: 'cat-ast-gold',
      transactionType: 'buy',
      quantity: '10',
      price: '80',
      currency: 'INR',
      transactionDate: '2026-11-01',
      charges: [{ label: 'Platform Fee', calcMode: 'percent', value: '1' }],
    }),
  });
  assert.equal(b2Res.status, 201);
  const b2 = (await b2Res.json()).data.transaction;
  assert.equal(b2.totalCharges, '8.0000');

  // Oversell blocked with 422
  const overRes = await fetch(`${baseUrl}/api/v1/stocks/transactions`, {
    method: 'POST',
    headers: h,
    body: JSON.stringify({
      symbol: 'GOLDBEES',
      assetClass: 'etf',
      transactionType: 'sell',
      quantity: '25',
      price: '100',
      currency: 'INR',
      transactionDate: '2026-12-01',
    }),
  });
  assert.equal(overRes.status, 422);

  // Sell 10 @ 100 explicitly matching Lot #2 (dip buy @ 808) -> Specific P/L = +192, FIFO Tax View = -210!
  const sRes = await fetch(`${baseUrl}/api/v1/stocks/transactions`, {
    method: 'POST',
    headers: h,
    body: JSON.stringify({
      symbol: 'GOLDBEES',
      assetClass: 'etf',
      transactionType: 'sell',
      quantity: '10',
      price: '100',
      currency: 'INR',
      transactionDate: '2026-12-01',
      lotMatches: [{ buyTransactionId: b2.id, quantity: '10' }],
    }),
  });
  assert.equal(sRes.status, 201);

  const repRes = await fetch(`${baseUrl}/api/v1/reports/portfolio`, { headers: h });
  const rep = (await repRes.json()).data.byCurrency.INR;
  assert.equal(rep.etfsTotal, '1210.0000'); // Lot #1 remains open!
  assert.equal(rep.totalAssets, '1210.0000'); // Open holdings only (no realized P/L mixed in!)
  assert.equal(rep.netInvestment, '1210.0000');
  assert.equal(rep.specificRealizedPnl, '192.0000'); // Profit selling dip lot!
  assert.equal(rep.fifoRealizedPnl, '-210.0000'); // FIFO tax view sells oldest first!

  // Ashish sees ZERO of Harry's data!
  const ashHoldings = await fetch(`${baseUrl}/api/v1/stocks/holdings`, { headers: a });
  assert.equal((await ashHoldings.json()).data.length, 0);

  // Total Amount mode + optional quantity (auto-calculates unit price = 500/4 = 125.0000)
  const taRes = await fetch(`${baseUrl}/api/v1/stocks/transactions`, {
    method: 'POST',
    headers: a,
    body: JSON.stringify({
      symbol: 'TCS',
      assetClass: 'equity_stock',
      transactionType: 'buy',
      totalAmount: '500',
      quantity: '4',
      currency: 'INR',
      transactionDate: '2026-12-10',
    }),
  });
  assert.equal(taRes.status, 201);
  const taTxn = (await taRes.json()).data.transaction;
  assert.equal(taTxn.price, '125.0000');
  assert.equal(taTxn.grossAmount, '500.0000');
});
