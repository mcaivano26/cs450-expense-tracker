import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import request from 'supertest';
import { app, prisma } from './app.js';
import { createTestUser, deleteTestUsers, type TestUser } from './testUsers.js';

// F26B-43: DELETE /api/transactions/:id

describe('DELETE /api/transactions/:id needs a login', () => {
  test('without a token it is rejected (401)', async () => {
    const response = await request(app).delete('/api/transactions/some-id');
    expect(response.status).toBe(401);
  });
});

const dbAvailable = await prisma.$queryRaw`SELECT 1`.then(() => true, () => false);
const TEST_EMAIL_DOMAIN = 'delete-test.example';

describe.runIf(dbAvailable)('Deleting a transaction (PostgreSQL)', () => {
  let owner: TestUser;
  let otherUser: TestUser;

  beforeAll(async () => {
    owner = await createTestUser(prisma, TEST_EMAIL_DOMAIN, 'owner');
    otherUser = await createTestUser(prisma, TEST_EMAIL_DOMAIN, 'other');
  });

  afterAll(async () => {
    await deleteTestUsers(prisma, TEST_EMAIL_DOMAIN);
  });

  const createFor = (user: TestUser, title: string, amount: number, type = 'expense') =>
    prisma.transaction.create({
      data: { userId: user.id, title, amount, type, category: 'Test', date: new Date('2026-11-15T12:00:00Z') }
    });
  const deleteAs = (user: TestUser, id: string) =>
    request(app).delete(`/api/transactions/${id}`).set('Authorization', user.authorization);

  test('AC 1: the owner deletes a transaction (204) and it no longer appears in the list', async () => {
    const coffee = await createFor(owner, 'Coffee to delete', 4.5);

    const response = await deleteAs(owner, coffee.id);

    expect(response.status).toBe(204);
    expect(await prisma.transaction.findUnique({ where: { id: coffee.id } })).toBeNull();
    const list = await request(app).get('/api/transactions').set('Authorization', owner.authorization);
    expect(list.body.map((t: { id: string }) => t.id)).not.toContain(coffee.id);
  });

  test('AC 2: totals are recalculated without the deleted transaction', async () => {
    await createFor(owner, 'Paycheck', 1000, 'income');
    const rent = await createFor(owner, 'Rent', 300);
    const lunch = await createFor(owner, 'Lunch', 20);

    await deleteAs(owner, rent.id);

    const summary = await request(app).get('/api/summary').set('Authorization', owner.authorization);
    expect(summary.body).toEqual({ totalIncome: 1000, totalExpenses: 20, net: 980 });
    const november = await request(app).get('/api/summary/monthly?month=2026-11').set('Authorization', owner.authorization);
    expect(november.body).toMatchObject({ totalExpenses: 20, transactionCount: 2 });
    expect(await prisma.transaction.findUnique({ where: { id: lunch.id } })).not.toBeNull();
  });

  test('AC 3: an id that does not exist gets 404 and nothing else changes', async () => {
    const before = await prisma.transaction.count({ where: { user: { email: { endsWith: `@${TEST_EMAIL_DOMAIN}` } } } });

    const response = await deleteAs(owner, 'does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'Transaction not found' });
    expect(await prisma.transaction.count({ where: { user: { email: { endsWith: `@${TEST_EMAIL_DOMAIN}` } } } })).toBe(before);
  });

  test("another user's transaction gets the same 404 and is not deleted", async () => {
    const theirs = await createFor(otherUser, 'Not yours', 50);

    const response = await deleteAs(owner, theirs.id);

    expect(response.status).toBe(404);
    expect(await prisma.transaction.findUnique({ where: { id: theirs.id } })).not.toBeNull();
  });

  test('deleting the same transaction twice: the second time is a 404', async () => {
    const once = await createFor(owner, 'Delete twice', 9);

    expect((await deleteAs(owner, once.id)).status).toBe(204);
    expect((await deleteAs(owner, once.id)).status).toBe(404);
  });
});
