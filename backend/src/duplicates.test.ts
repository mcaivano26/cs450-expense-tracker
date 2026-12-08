import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import request from 'supertest';
import { app, prisma } from './app.js';
import { dayRange } from './duplicates.js';
import { createTestUser, deleteTestUsers, type TestUser } from './testUsers.js';

// F26B-57: detect duplicate transactions when adding one.

describe('dayRange', () => {
  test('gives the start of the UTC day and the start of the next day', () => {
    const { start, end } = dayRange(new Date('2026-12-07T18:30:00Z'));
    expect(start.toISOString()).toBe('2026-12-07T00:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-08T00:00:00.000Z');
  });
});

const dbAvailable = await prisma.$queryRaw`SELECT 1`.then(() => true, () => false);
const TEST_EMAIL_DOMAIN = 'duplicate-test.example';

describe.runIf(dbAvailable)('Adding a transaction that looks like a duplicate (PostgreSQL)', () => {
  let owner: TestUser;
  let otherUser: TestUser;
  const coffee = { title: 'Coffee', amount: 4.5, category: 'Food', type: 'expense', date: '2026-12-07T12:00:00Z' };

  beforeAll(async () => {
    owner = await createTestUser(prisma, TEST_EMAIL_DOMAIN, 'owner');
    otherUser = await createTestUser(prisma, TEST_EMAIL_DOMAIN, 'other');
  });

  afterAll(async () => {
    await deleteTestUsers(prisma, TEST_EMAIL_DOMAIN);
  });

  // The app asks for the check with ?checkDuplicate=true.
  const add = (user: TestUser, body: object, query = '?checkDuplicate=true') =>
    request(app).post(`/api/transactions${query}`).set('Authorization', user.authorization).send(body);
  const countFor = (user: TestUser) => prisma.transaction.count({ where: { userId: user.id } });

  test('the first one is saved normally (201)', async () => {
    expect((await add(owner, coffee)).status).toBe(201);
  });

  test('the same transaction on the same day gets 409 with the existing one, and nothing is saved', async () => {
    const before = await countFor(owner);

    const response = await add(owner, { ...coffee, date: '2026-12-07T20:00:00Z' });

    expect(response.status).toBe(409);
    expect(response.body.error).toBe('Possible duplicate transaction');
    expect(response.body.duplicate).toMatchObject({ title: 'Coffee', amount: 4.5, category: 'Food' });
    expect(await countFor(owner)).toBe(before);
  });

  test('capital letters in the title do not matter ("coffee" matches "Coffee")', async () => {
    expect((await add(owner, { ...coffee, title: 'coffee' })).status).toBe(409);
  });

  test('sending it again without the check keeps it: the user chose to add it anyway (201)', async () => {
    const before = await countFor(owner);

    const response = await add(owner, coffee, '');

    expect(response.status).toBe(201);
    expect(await countFor(owner)).toBe(before + 1);
  });

  test('a different day, amount, category or type is not a duplicate', async () => {
    expect((await add(owner, { ...coffee, date: '2026-12-08T12:00:00Z' })).status).toBe(201);
    expect((await add(owner, { ...coffee, amount: 5 })).status).toBe(201);
    expect((await add(owner, { ...coffee, category: 'Other' })).status).toBe(201);
    expect((await add(owner, { ...coffee, type: 'income' })).status).toBe(201);
  });

  test('without ?checkDuplicate the API saves as before (other clients and tests are unchanged)', async () => {
    expect((await add(owner, coffee, '')).status).toBe(201);
  });

  test("another user's identical transaction does not count", async () => {
    expect((await add(otherUser, coffee)).status).toBe(201);
  });
});
