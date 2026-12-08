import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import request from 'supertest';
import { app, prisma } from './app.js';
import { generateTransactions } from './data/generateTransactions.js';
import { MAX_IMPORT_ROWS } from './schemas/importTransactions.js';
import { bearerFor, createTestUser, deleteTestUsers, type TestUser } from './testUsers.js';

// F26B-49: POST /api/transactions/import loads a generated JSON file into the logged-in user's account.

const coffee = { title: 'Coffee', amount: 4.5, category: 'Dining', type: 'expense', date: '2026-03-14', description: null };

describe('POST /api/transactions/import checks the token and the file first', () => {
  // These are rejected before the database is used, so they run without PostgreSQL too.
  const authorization = bearerFor({ id: 'import-test-user', email: 'import-test@example.com' });
  const send = (body: unknown) =>
    request(app).post('/api/transactions/import').set('Authorization', authorization).send(body as object);

  test('needs a login like the other transaction routes (401)', async () => {
    const response = await request(app).post('/api/transactions/import').send([coffee]);
    expect(response.status).toBe(401);
  });

  test('rejects a body that is not a list (400)', async () => {
    const response = await send(coffee);
    expect(response.status).toBe(400);
    expect(response.body.issues[0].message).toBe('Body must be a list of transactions');
  });

  test('rejects an empty list (400)', async () => {
    const response = await send([]);
    expect(response.status).toBe(400);
    expect(response.body.issues[0].message).toBe('Add at least one transaction');
  });

  test('says which row is wrong: "1.amount" is the second row', async () => {
    const response = await send([coffee, { ...coffee, amount: -5 }]);
    expect(response.status).toBe(400);
    expect(response.body.issues[0]).toEqual({ field: '1.amount', message: 'Amount must be greater than 0' });
  });

  test('rejects a day that does not exist (2026-02-30)', async () => {
    const response = await send([{ ...coffee, date: '2026-02-30' }]);
    expect(response.status).toBe(400);
    expect(response.body.issues[0]).toEqual({ field: '0.date', message: 'Date must be a real day' });
  });

  test('rejects a row that tries to pick its owner with userId', async () => {
    const response = await send([{ ...coffee, userId: 'someone-else' }]);
    expect(response.status).toBe(400);
    expect(response.body.issues[0].message).toBe('Only title, amount, category, type, date and description are allowed');
  });

  test(`rejects more than ${MAX_IMPORT_ROWS} rows`, async () => {
    const response = await send(Array.from({ length: MAX_IMPORT_ROWS + 1 }, () => coffee));
    expect(response.status).toBe(400);
    expect(response.body.issues[0].message).toBe(`At most ${MAX_IMPORT_ROWS} transactions per import`);
  });
});

const dbAvailable = await prisma.$queryRaw`SELECT 1`.then(() => true, () => false);
const TEST_EMAIL_DOMAIN = 'import-test.example';

describe.runIf(dbAvailable)('Importing generated transactions (PostgreSQL)', () => {
  let owner: TestUser;
  let otherUser: TestUser;

  beforeAll(async () => {
    owner = await createTestUser(prisma, TEST_EMAIL_DOMAIN, 'owner');
    otherUser = await createTestUser(prisma, TEST_EMAIL_DOMAIN, 'other');
  });

  afterAll(async () => {
    await deleteTestUsers(prisma, TEST_EMAIL_DOMAIN);
  });

  test('the whole generated file (1,000 rows) imports into the logged-in user only', async () => {
    const file = generateTransactions(1000, 42);

    const response = await request(app).post('/api/transactions/import').set('Authorization', owner.authorization).send(file);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ imported: 1000 });
    expect(await prisma.transaction.count({ where: { userId: owner.id } })).toBe(1000);
    expect(await prisma.transaction.count({ where: { userId: otherUser.id } })).toBe(0);
  });

  test('saves each row at noon UTC on its day, and keeps its fields', async () => {
    const response = await request(app)
      .post('/api/transactions/import')
      .set('Authorization', otherUser.authorization)
      .send([{ ...coffee, title: 'Imported coffee', description: 'From the file' }]);
    expect(response.status).toBe(201);

    const saved = await prisma.transaction.findFirstOrThrow({ where: { userId: otherUser.id, title: 'Imported coffee' } });
    expect(saved).toMatchObject({ amount: 4.5, category: 'Dining', type: 'expense', description: 'From the file' });
    expect(saved.date.toISOString()).toBe('2026-03-14T12:00:00.000Z');
  });

  test('imported rows show up in the list and the monthly summary', async () => {
    const list = await request(app).get('/api/transactions').set('Authorization', otherUser.authorization);
    expect(list.body.map((t: { title: string }) => t.title)).toContain('Imported coffee');

    const march = await request(app).get('/api/summary/monthly?month=2026-03').set('Authorization', otherUser.authorization);
    expect(march.body).toMatchObject({ totalExpenses: 4.5, transactionCount: 1 });
  });

  test('one bad row means nothing is saved', async () => {
    const before = await prisma.transaction.count({ where: { userId: otherUser.id } });

    const response = await request(app)
      .post('/api/transactions/import')
      .set('Authorization', otherUser.authorization)
      .send([coffee, { ...coffee, title: '' }]);

    expect(response.status).toBe(400);
    expect(await prisma.transaction.count({ where: { userId: otherUser.id } })).toBe(before);
  });
});
