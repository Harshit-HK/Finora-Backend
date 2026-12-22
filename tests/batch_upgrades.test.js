import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.DB_CLIENT = 'memory';
process.env.DEVELOPER_EMAILS = 'owner@finora.local';
process.env.JWT_ACCESS_SECRET = 'test-secret-minimum-32-characters-long-batch';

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

test('profileImage validation and persistence on PATCH /users/me', async () => {
  const u = await registerUser('Priya', 'priya-batch@finora.local');
  const h = { 'Content-Type': 'application/json', Authorization: `Bearer ${u.accessToken}` };

  // Valid small data URL accepted
  const validDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
  const okRes = await fetch(`${baseUrl}/api/v1/users/me`, {
    method: 'PATCH',
    headers: h,
    body: JSON.stringify({ profileImage: validDataUrl }),
  });
  assert.equal(okRes.status, 200);
  const okBody = await okRes.json();
  assert.equal(okBody.data.user.profileImage, validDataUrl);

  // Invalid scheme rejected
  const badRes = await fetch(`${baseUrl}/api/v1/users/me`, {
    method: 'PATCH',
    headers: h,
    body: JSON.stringify({ profileImage: 'javascript:alert(1)' }),
  });
  assert.equal(badRes.status, 400);

  // Oversized image rejected
  const bigRes = await fetch(`${baseUrl}/api/v1/users/me`, {
    method: 'PATCH',
    headers: h,
    body: JSON.stringify({ profileImage: `data:image/png;base64,${'A'.repeat(250_000)}` }),
  });
  assert.equal(bigRes.status, 400);
});

test('bulk-delete for incomes and expenses is strictly user-isolated', async () => {
  const alice = await registerUser('Alice', 'alice-batch@finora.local');
  const bob = await registerUser('Bob', 'bob-batch@finora.local');
  const aH = { 'Content-Type': 'application/json', Authorization: `Bearer ${alice.accessToken}` };
  const bH = { 'Content-Type': 'application/json', Authorization: `Bearer ${bob.accessToken}` };

  const i1 = (await (await fetch(`${baseUrl}/api/v1/incomes`, {
    method: 'POST', headers: aH,
    body: JSON.stringify({ incomeTitle: 'Salary 1', amount: '50000', currency: 'INR', incomeDate: '2026-12-01' }),
  })).json()).data;
  const i2 = (await (await fetch(`${baseUrl}/api/v1/incomes`, {
    method: 'POST', headers: aH,
    body: JSON.stringify({ incomeTitle: 'Bonus', amount: '10000', currency: 'INR', incomeDate: '2026-12-05' }),
  })).json()).data;

  // Bob cannot bulk-delete Alice's incomes
  const bobAttempt = await (await fetch(`${baseUrl}/api/v1/incomes/bulk-delete`, {
    method: 'POST', headers: bH, body: JSON.stringify({ ids: [i1.id, i2.id] }),
  })).json();
  assert.equal(bobAttempt.data.deletedCount, 0);

  // Alice bulk-deletes both
  const aliceDel = await (await fetch(`${baseUrl}/api/v1/incomes/bulk-delete`, {
    method: 'POST', headers: aH, body: JSON.stringify({ ids: [i1.id, i2.id] }),
  })).json();
  assert.equal(aliceDel.data.deletedCount, 2);

  // Expenses bulk-delete + isolation
  const e1 = (await (await fetch(`${baseUrl}/api/v1/transactions`, {
    method: 'POST', headers: aH,
    body: JSON.stringify({ title: 'Tea', amount: '20', currency: 'INR', transactionDate: '2026-12-02' }),
  })).json()).data;
  const bobExpAttempt = await (await fetch(`${baseUrl}/api/v1/transactions/bulk-delete`, {
    method: 'POST', headers: bH, body: JSON.stringify({ ids: [e1.id] }),
  })).json();
  assert.equal(bobExpAttempt.data.deletedCount, 0);

  const aliceExpDel = await (await fetch(`${baseUrl}/api/v1/transactions/bulk-delete`, {
    method: 'POST', headers: aH, body: JSON.stringify({ ids: [e1.id] }),
  })).json();
  assert.equal(aliceExpDel.data.deletedCount, 1);
});

test('stock trade edit (optimistic lock + recalculation) and bulk-delete', async () => {
  const harry = await registerUser('Harry', 'harry-batch@finora.local');
  const h = { 'Content-Type': 'application/json', Authorization: `Bearer ${harry.accessToken}` };

  const created = (await (await fetch(`${baseUrl}/api/v1/stocks/transactions`, {
    method: 'POST', headers: h,
    body: JSON.stringify({
      symbol: 'INFY',
      assetClass: 'equity_stock',
      transactionType: 'buy',
      totalAmount: '1000',
      quantity: '2',
      currency: 'INR',
      transactionDate: '2026-12-01',
    }),
  })).json()).data.transaction;

  // Edit with valid version 1 -> totalAmount 1500, quantity 3 => unit price 500
  const editRes = await fetch(`${baseUrl}/api/v1/stocks/transactions/${created.id}`, {
    method: 'PATCH', headers: h,
    body: JSON.stringify({ version: 1, totalAmount: '1500', quantity: '3', notes: 'Corrected lot' }),
  });
  assert.equal(editRes.status, 200);
  const edited = (await editRes.json()).data;
  assert.equal(edited.transaction.price, '500.0000');
  assert.equal(edited.transaction.version, 2);
  assert.equal(edited.reconciled.totalInvestment, '1500.0000');

  // Stale version returns 409 Conflict
  const conflictRes = await fetch(`${baseUrl}/api/v1/stocks/transactions/${created.id}`, {
    method: 'PATCH', headers: h,
    body: JSON.stringify({ version: 1, totalAmount: '999' }),
  });
  assert.equal(conflictRes.status, 409);

  // Bulk delete clears holding cleanly to 0
  const delRes = await (await fetch(`${baseUrl}/api/v1/stocks/transactions/bulk-delete`, {
    method: 'POST', headers: h, body: JSON.stringify({ ids: [created.id] }),
  })).json();
  assert.equal(delRes.data.deletedCount, 1);

  const holdingsRes = (await (await fetch(`${baseUrl}/api/v1/stocks/holdings`, { headers: h })).json()).data;
  assert.equal(holdingsRes[0].quantity, '0.000000');
});

test('investments plan edit + transaction edit/delete/bulk-delete', async () => {
  const me = await registerUser('Me', 'me-inv-batch@finora.local');
  const other = await registerUser('Other', 'other-inv-batch@finora.local');
  const h = { 'Content-Type': 'application/json', Authorization: `Bearer ${me.accessToken}` };
  const oH = { 'Content-Type': 'application/json', Authorization: `Bearer ${other.accessToken}` };

  const plan = (await (await fetch(`${baseUrl}/api/v1/investments`, {
    method: 'POST', headers: h,
    body: JSON.stringify({ investmentName: 'Nifty 50', investmentType: 'sip', currency: 'INR', platform: 'Groww' }),
  })).json()).data;

  // Edit plan
  const pEdit = await fetch(`${baseUrl}/api/v1/investments/${plan.id}`, {
    method: 'PATCH', headers: h,
    body: JSON.stringify({ investmentName: 'Nifty 50 Index', platform: 'Zerodha' }),
  });
  assert.equal(pEdit.status, 200);
  assert.equal((await pEdit.json()).data.platform, 'Zerodha');

  // Add 2 entries
  const tx1 = (await (await fetch(`${baseUrl}/api/v1/investments/${plan.id}/transactions`, {
    method: 'POST', headers: h,
    body: JSON.stringify({ transactionType: 'sip', amount: '5000', currency: 'INR', transactionDate: '2026-12-01' }),
  })).json()).data;
  const tx2 = (await (await fetch(`${baseUrl}/api/v1/investments/${plan.id}/transactions`, {
    method: 'POST', headers: h,
    body: JSON.stringify({ transactionType: 'sip', amount: '5000', currency: 'INR', transactionDate: '2026-12-10' }),
  })).json()).data;

  // Edit entry
  const txEdit = await fetch(`${baseUrl}/api/v1/investments/transactions/${tx1.id}`, {
    method: 'PATCH', headers: h,
    body: JSON.stringify({ amount: '7500', description: 'Top-up' }),
  });
  assert.equal(txEdit.status, 200);
  assert.equal((await txEdit.json()).data.amount, '7500.0000');

  // Other user cannot bulk-delete or edit
  const otherBulk = await (await fetch(`${baseUrl}/api/v1/investments/transactions/bulk-delete`, {
    method: 'POST', headers: oH, body: JSON.stringify({ ids: [tx1.id, tx2.id] }),
  })).json();
  assert.equal(otherBulk.data.deletedCount, 0);

  // Single delete + bulk delete remaining
  const d1 = await fetch(`${baseUrl}/api/v1/investments/transactions/${tx1.id}`, { method: 'DELETE', headers: h });
  assert.equal(d1.status, 200);
  const d2 = await (await fetch(`${baseUrl}/api/v1/investments/transactions/bulk-delete`, {
    method: 'POST', headers: h, body: JSON.stringify({ ids: [tx2.id] }),
  })).json();
  assert.equal(d2.data.deletedCount, 1);
});
