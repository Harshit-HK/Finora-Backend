import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.DB_CLIENT = 'memory';
process.env.DEVELOPER_EMAILS = 'owner@finora.local';
process.env.JWT_ACCESS_SECRET = 'test-secret-minimum-32-characters-long-phase2';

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

test('exact decimal math, incomes/transactions separation, idempotency, conflict 409, and user isolation', async () => {
  const alice = await registerUser('Alice', 'alice-p2@finora.local');
  const bob = await registerUser('Bob', 'bob-p2@finora.local');
  const aliceHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${alice.accessToken}` };
  const bobHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${bob.accessToken}` };

  // Create custom category with icon key
  const catRes = await fetch(`${baseUrl}/api/v1/categories`, {
    method: 'POST',
    headers: aliceHeaders,
    body: JSON.stringify({ name: 'Coffee Shops', type: 'expense', icon: 'coffee', color: '#F59E0B' }),
  });
  assert.equal(catRes.status, 201);
  const coffeeCat = (await catRes.json()).data;
  assert.equal(coffeeCat.icon, 'coffee');

  // Create two decimal expenses: 0.10 + 0.20 MUST equal exactly 0.3000 (no JS float drift!)
  const e1 = await fetch(`${baseUrl}/api/v1/transactions`, {
    method: 'POST',
    headers: { ...aliceHeaders, 'Idempotency-Key': 'idem-exp-1' },
    body: JSON.stringify({ title: 'Tea', amount: '0.10', currency: 'INR', transactionDate: '2026-12-10', categoryId: coffeeCat.id }),
  });
  assert.equal(e1.status, 201);
  const e1Body = (await e1.json()).data;

  // Duplicate idempotency retry returns same record, NOT duplicate row!
  const e1Dup = await fetch(`${baseUrl}/api/v1/transactions`, {
    method: 'POST',
    headers: { ...aliceHeaders, 'Idempotency-Key': 'idem-exp-1' },
    body: JSON.stringify({ title: 'Tea', amount: '0.10', currency: 'INR', transactionDate: '2026-12-10' }),
  });
  assert.equal(e1Dup.status, 200);
  assert.equal((await e1Dup.json()).data.id, e1Body.id);

  await fetch(`${baseUrl}/api/v1/transactions`, {
    method: 'POST',
    headers: aliceHeaders,
    body: JSON.stringify({ title: 'Snack', amount: '0.20', currency: 'INR', transactionDate: '2026-12-11', categoryId: coffeeCat.id }),
  });

  // Income in separate collection + forged userId ignored
  const incRes = await fetch(`${baseUrl}/api/v1/incomes`, {
    method: 'POST',
    headers: aliceHeaders,
    body: JSON.stringify({
      userId: bob.user.id, // MUST be ignored!
      incomeTitle: 'December Salary',
      incomeType: 'salary',
      amount: '100.00',
      currency: 'INR',
      incomeDate: '2026-12-01',
    }),
  });
  assert.equal(incRes.status, 201);
  assert.equal((await incRes.json()).data.userId, alice.user.id);

  // USD expense must stay strictly separated from INR totals
  await fetch(`${baseUrl}/api/v1/transactions`, {
    method: 'POST',
    headers: aliceHeaders,
    body: JSON.stringify({ title: 'Cloud Hosting', amount: '5.00', currency: 'USD', transactionDate: '2026-12-12' }),
  });

  // Budget + planned allocation MUST NOT count as spent expense!
  const bRes = await fetch(`${baseUrl}/api/v1/budgets`, {
    method: 'POST',
    headers: aliceHeaders,
    body: JSON.stringify({ title: 'Dec Budget', budgetMonth: 12, budgetYear: 2026, totalBudget: '50.00', currency: 'INR' }),
  });
  const budget = (await bRes.json()).data;

  const allocRes = await fetch(`${baseUrl}/api/v1/budgets/${budget.id}/allocations`, {
    method: 'POST',
    headers: aliceHeaders,
    body: JSON.stringify({ allocationType: 'savings', amount: '25.00', currency: 'INR', allocationDate: '2026-12-05' }),
  });
  assert.equal(allocRes.status, 201);

  // Verify exact overview report math & currency isolation
  const repRes = await fetch(`${baseUrl}/api/v1/reports/overview?month=12&year=2026`, { headers: aliceHeaders });
  const rep = (await repRes.json()).data;
  assert.equal(rep.byCurrency.INR.incomeTotal, '100.0000');
  assert.equal(rep.byCurrency.INR.expenseTotal, '0.3000');
  assert.equal(rep.byCurrency.INR.netSavings, '99.7000');
  assert.equal(rep.byCurrency.INR.allocationsTotal, '25.0000');
  assert.equal(rep.byCurrency.USD.expenseTotal, '5.0000');

  // Optimistic version conflict returns 409
  const badPatch = await fetch(`${baseUrl}/api/v1/transactions/${e1Body.id}`, {
    method: 'PATCH',
    headers: aliceHeaders,
    body: JSON.stringify({ version: 99, title: 'Stale edit' }),
  });
  assert.equal(badPatch.status, 409);

  // Cross-user isolation: Bob CANNOT see or delete Alice's expense!
  const bobList = await fetch(`${baseUrl}/api/v1/transactions`, { headers: bobHeaders });
  assert.equal((await bobList.json()).data.length, 0);

  const bobDel = await fetch(`${baseUrl}/api/v1/transactions/${e1Body.id}`, {
    method: 'DELETE',
    headers: bobHeaders,
  });
  assert.equal(bobDel.status, 404);
});
