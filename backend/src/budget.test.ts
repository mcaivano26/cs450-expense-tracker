import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import request from 'supertest';
import { app, prisma } from './app.js';
import { compareBudget } from './budget.js';
import { bearerFor, createTestUser, deleteTestUsers, type TestUser } from './testUsers.js';

// F26B-24: save a budget (PUT /api/budget) and compare it to spending (GET /api/budget/summary).

describe('compareBudget', () => {
  test('AC 2: remaining is budget minus actual spending', () => {
    expect(compareBudget(500, 320.5)).toEqual({
      budget: 500,
      spent: 320.5,
      remaining: 179.5,
      percentUsed: 64.1,
      overBudget: false
    });
  });

  test('AC 3: spending over the budget gives a negative remaining and overBudget', () => {
    expect(compareBudget(100, 150)).toMatchObject({ remaining: -50, overBudget: true, percentUsed: 150 });
  });

  test('spending exactly the budget is not over budget', () => {
    expect(compareBudget(200, 200)).toMatchObject({ remaining: 0, overBudget: false });
  });

  test('rounds to cents', () => {
    expect(compareBudget(0.3, 0.1).remaining).toBe(0.2);
  });
});

describe('budget routes reject bad input without touching the database', () => {
  const authorization = bearerFor({ id: 'budget-test-user', email: 'budget-test@example.com' });

  test.each([
    [{ period: '2026-12' }, 'amount'],
    [{ amount: -5, period: '2026-12' }, 'amount'],
    [{ amount: 0, period: '2026-12' }, 'amount'],
    [{ amount: '500', period: '2026-12' }, 'amount'],
    [{ amount: 500 }, 'period'],
    [{ amount: 500, period: '2026-13' }, 'period'],
    [{ amount: 500, period: 'December' }, 'period']
  ])('PUT /api/budget %j is rejected (400 on %s)', async (body, field) => {
    const response = await request(app).put('/api/budget').set('Authorization', authorization).send(body);
    expect(response.status).toBe(400);
    expect(response.body.issues[0].field).toBe(field);
  });

  test('PUT /api/budget cannot set another owner (400)', async () => {
    const response = await request(app)
      .put('/api/budget')
      .set('Authorization', authorization)
      .send({ amount: 500, period: '2026-12', userId: 'someone-else' });
    expect(response.status).toBe(400);
  });

  test('GET /api/budget/summary rejects a bad month (400)', async () => {
    const response = await request(app).get('/api/budget/summary').set('Authorization', authorization).query({ month: '2026-13' });
    expect(response.status).toBe(400);
  });

  test('both routes need a login (401)', async () => {
    expect((await request(app).put('/api/budget').send({ amount: 500, period: '2026-12' })).status).toBe(401);
    expect((await request(app).get('/api/budget/summary')).status).toBe(401);
  });
});

const dbAvailable = await prisma.$queryRaw`SELECT 1`.then(() => true, () => false);
const TEST_EMAIL_DOMAIN = 'budget-test.example';

describe.runIf(dbAvailable)('Budget vs spending (PostgreSQL)', () => {
  let owner: TestUser;
  let otherUser: TestUser;

  beforeAll(async () => {
    owner = await createTestUser(prisma, TEST_EMAIL_DOMAIN, 'owner');
    otherUser = await createTestUser(prisma, TEST_EMAIL_DOMAIN, 'other');

    const row = (userId: string, title: string, amount: number, type: string, date: string) => ({
      userId, title, amount, type, category: 'Test', date: new Date(date)
    });
    await prisma.transaction.createMany({
      data: [
        // November 2026: 75.50 of expenses. Income does not count as spending.
        row(owner.id, 'Paycheck', 2000, 'income', '2026-11-01T00:00:00.000Z'),
        row(owner.id, 'Groceries', 50, 'expense', '2026-11-15T12:00:00.000Z'),
        row(owner.id, 'Late snack', 25.5, 'expense', '2026-11-30T23:59:59.999Z'),
        // October 2026: 300 of expenses
        row(owner.id, 'Rent', 300, 'expense', '2026-10-05T12:00:00.000Z'),
        // Another user's November spending: must never be counted
        row(otherUser.id, 'Other user TV', 9999, 'expense', '2026-11-10T12:00:00.000Z')
      ]
    });
  });

  afterAll(async () => {
    await deleteTestUsers(prisma, TEST_EMAIL_DOMAIN);
  });

  const setBudget = (user: TestUser, amount: number, period: string) =>
    request(app).put('/api/budget').set('Authorization', user.authorization).send({ amount, period });
  const summaryFor = (user: TestUser, month: string) =>
    request(app).get('/api/budget/summary').set('Authorization', user.authorization).query({ month });

  test('AC 1: a valid budget is stored for that period', async () => {
    const response = await setBudget(owner, 200, '2026-11');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ period: '2026-11', amount: 200 });

    const stored = await prisma.budget.findUnique({ where: { userId_period: { userId: owner.id, period: '2026-11' } } });
    expect(stored?.amount).toBe(200);
  });

  test('saving again for the same period replaces the amount instead of adding a second budget', async () => {
    await setBudget(owner, 250, '2026-11');
    const budgets = await prisma.budget.findMany({ where: { userId: owner.id, period: '2026-11' } });
    expect(budgets).toHaveLength(1);
    expect(budgets[0].amount).toBe(250);
  });

  test("AC 2: the overview shows the budget, actual spending and remaining (only this user's expenses)", async () => {
    const response = await summaryFor(owner, '2026-11');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      month: '2026-11',
      budgetSet: true,
      budget: 250,
      spent: 75.5,
      remaining: 174.5,
      percentUsed: 30.2,
      overBudget: false
    });
  });

  test('AC 3: spending over the budget shows a negative remaining and overBudget', async () => {
    await setBudget(owner, 100, '2026-10');
    const response = await summaryFor(owner, '2026-10');
    expect(response.body).toMatchObject({ budgetSet: true, budget: 100, spent: 300, remaining: -200, overBudget: true });
  });

  test('AC 4: no budget for the period means budgetSet false and no remaining balance', async () => {
    const response = await summaryFor(owner, '2026-09');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ month: '2026-09', budgetSet: false, spent: 0, message: 'No budget set for this period' });
    expect(response.body).not.toHaveProperty('remaining');
  });

  test("one user's budget is not visible to another user", async () => {
    const response = await summaryFor(otherUser, '2026-11');
    expect(response.body).toMatchObject({ budgetSet: false, spent: 9999 });
  });
});

if (dbAvailable === false) {
  describe('Budget vs spending (PostgreSQL)', () => {
    test.skip('skipped: PostgreSQL is not running (start it with docker compose up -d)', () => {});
  });
}
