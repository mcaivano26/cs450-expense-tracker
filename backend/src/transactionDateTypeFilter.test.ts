import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import request from 'supertest';
import { app, prisma } from './app.js';
import { bearerFor, createTestUser, deleteTestUsers, type TestUser } from './testUsers.js';

// F26B-42: filter the transaction list by date range and type.

describe('GET /api/transactions rejects bad date or type filters with 400', () => {
  // The query is checked before the database is used, so these run without PostgreSQL too.
  const authorization = bearerFor({ id: 'date-filter-test-user', email: 'date-filter-test@example.com' });
  const get = (query: Record<string, string>) =>
    request(app).get('/api/transactions').set('Authorization', authorization).query(query);

  test('an unknown type', async () => {
    const response = await get({ type: 'refund' });
    expect(response.status).toBe(400);
    expect(response.body.issues[0]).toEqual({ field: 'type', message: "Type must be 'expense' or 'income'" });
  });

  test('a date that is not YYYY-MM-DD', async () => {
    const response = await get({ from: 'yesterday' });
    expect(response.status).toBe(400);
    expect(response.body.issues[0].field).toBe('from');
  });

  test('a range that ends before it starts', async () => {
    const response = await get({ from: '2026-11-30', to: '2026-11-01' });
    expect(response.status).toBe(400);
    expect(response.body.issues[0]).toEqual({ field: 'to', message: 'From must be on or before To' });
  });

  test('filters still need a login (401)', async () => {
    const response = await request(app).get('/api/transactions').query({ type: 'income' });
    expect(response.status).toBe(401);
  });
});

const dbAvailable = await prisma.$queryRaw`SELECT 1`.then(() => true, () => false);
const TEST_EMAIL_DOMAIN = 'date-filter-test.example';

describe.runIf(dbAvailable)('Filtering transactions by date and type (PostgreSQL)', () => {
  let owner: TestUser;
  let otherUser: TestUser;

  beforeAll(async () => {
    owner = await createTestUser(prisma, TEST_EMAIL_DOMAIN, 'owner');
    otherUser = await createTestUser(prisma, TEST_EMAIL_DOMAIN, 'other');

    const row = (title: string, type: string, date: string, userId = owner.id) => ({
      userId,
      title,
      type,
      amount: 10,
      category: 'General',
      date: new Date(date)
    });
    await prisma.transaction.createMany({
      data: [
        row('October rent', 'expense', '2026-10-31T23:59:59Z'),
        row('November 1 paycheck', 'income', '2026-11-01T00:00:00Z'),
        row('Mid-November groceries', 'expense', '2026-11-15T12:00:00Z'),
        row('Late on November 30', 'expense', '2026-11-30T23:30:00Z'),
        row('December 1 paycheck', 'income', '2026-12-01T00:00:00Z'),
        // Another user's November income must never show up in the owner's list.
        row('Other user November income', 'income', '2026-11-10T12:00:00Z', otherUser.id)
      ]
    });
  });

  afterAll(async () => {
    await deleteTestUsers(prisma, TEST_EMAIL_DOMAIN);
  });

  const list = (query: Record<string, string>) =>
    request(app).get('/api/transactions').set('Authorization', owner.authorization).query(query);
  const titles = (body: { title: string }[]) => body.map((t) => t.title).sort();

  test('a date range includes both the first and the last day, and nothing outside it', async () => {
    const response = await list({ from: '2026-11-01', to: '2026-11-30' });

    expect(response.status).toBe(200);
    expect(titles(response.body)).toEqual(['Late on November 30', 'Mid-November groceries', 'November 1 paycheck']);
  });

  test('type=income returns only income', async () => {
    const response = await list({ type: 'income' });
    expect(titles(response.body)).toEqual(['December 1 paycheck', 'November 1 paycheck']);
  });

  test('type and dates combine', async () => {
    const response = await list({ type: 'expense', from: '2026-11-01', to: '2026-11-30' });
    expect(titles(response.body)).toEqual(['Late on November 30', 'Mid-November groceries']);
  });

  test('only "from" returns that day and later; only "to" returns that day and earlier', async () => {
    expect(titles((await list({ from: '2026-11-30' })).body)).toEqual(['December 1 paycheck', 'Late on November 30']);
    expect(titles((await list({ to: '2026-10-31' })).body)).toEqual(['October rent']);
  });

  test("never includes another user's transactions", async () => {
    const response = await list({ type: 'income', from: '2026-11-01', to: '2026-11-30' });
    expect(titles(response.body)).toEqual(['November 1 paycheck']);
  });

  test('a range with no transactions returns 200 and an empty list', async () => {
    const response = await list({ from: '2025-01-01', to: '2025-01-31' });
    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });
});

if (dbAvailable === false) {
  describe('Filtering transactions by date and type (PostgreSQL)', () => {
    test.skip('skipped: PostgreSQL is not running (start it with docker compose up -d)', () => {});
  });
}
