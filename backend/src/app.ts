import { Prisma, PrismaClient } from '@prisma/client';
import express from 'express';
import cors from 'cors';
import {
  createTransactionSchema,
  updateTransactionSchema,
  type CreateTransactionInput,
  type UpdateTransactionInput
} from './schemas/transaction.js';
import { validateBody } from './middleware/validateBody.js';
import { AUTH_REQUIRED, getAuthUserId, rejectOwnerFields, requireAuth } from './middleware/requireAuth.js';
import { transactionListQuerySchema, transactionListWhere } from './schemas/transactionQuery.js';
import { findDuplicateTransaction } from './duplicates.js';
import { currentMonth, monthlySummaryQuerySchema, monthRange } from './schemas/monthQuery.js';
import { buildHealthResponse, type HealthResponse } from './types/health.js';
import { createAuthRouter } from './routes/auth.js';
import { setBudgetSchema, type SetBudgetInput } from './schemas/budget.js';
import { compareBudget } from './budget.js';
import { importTransactionsSchema, type ImportTransactionsInput } from './schemas/importTransactions.js';

export const prisma = new PrismaClient();

export const app = express();

app.use(cors());
// 1mb (the default is 100kb) so a 1,000-row generated file fits in one import (F26B-49).
app.use(express.json({ limit: '1mb' }));
app.use(createAuthRouter(prisma));

app.get('/api/health', (_req, res) => {
  const body: HealthResponse = buildHealthResponse();
  res.json(body);
});

// Every route below needs `Authorization: Bearer <token>` (from POST /api/auth/login).
// The owner is always the token's user: client-supplied owner ids are rejected, never used.

// F26B-10: optional ?category=Dining shows only that category's transactions.
// F26B-42: optional ?type=expense|income and ?from=YYYY-MM-DD / ?to=YYYY-MM-DD (both days included).
app.get('/api/transactions', requireAuth, async (req, res) => {
  const query = transactionListQuerySchema.safeParse(req.query);
  if (query.success === false) {
    res.status(400).json({
      error: 'Validation failed',
      issues: query.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message }))
    });
    return;
  }
  try {
    const userId = getAuthUserId(res);
    const transactions = await prisma.transaction.findMany({
      // With no filters this is the same query as before: all of the user's transactions.
      where: transactionListWhere(userId, query.data),
      orderBy: { date: 'desc' }
    });
    res.json(transactions);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not load transactions' });
  }
});

// F26B-10: the categories this user has used, for the filter dropdown (sorted, no duplicates).
app.get('/api/categories', requireAuth, async (_req, res) => {
  try {
    const userId = getAuthUserId(res);
    const rows = await prisma.transaction.findMany({
      where: { userId },
      distinct: ['category'],
      select: { category: true },
      orderBy: { category: 'asc' }
    });
    res.json(rows.map((row) => row.category));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not load categories' });
  }
});

app.get('/api/summary', requireAuth, async (_req, res) => {
  try {
    const userId = getAuthUserId(res);
    const [income, expenses] = await Promise.all([
      prisma.transaction.aggregate({ where: { userId, type: 'income' }, _sum: { amount: true } }),
      prisma.transaction.aggregate({ where: { userId, type: 'expense' }, _sum: { amount: true } })
    ]);
    const totalIncome = income._sum.amount ?? 0;
    const totalExpenses = expenses._sum.amount ?? 0;
    res.json({ totalIncome, totalExpenses, net: totalIncome - totalExpenses });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not load summary' });
  }
});

// F26B-7: income, expenses and net for one month, e.g. GET /api/summary/monthly?month=2026-11
app.get('/api/summary/monthly', requireAuth, async (req, res) => {
  const query = monthlySummaryQuerySchema.safeParse(req.query);
  if (query.success === false) {
    res.status(400).json({
      error: 'Validation failed',
      issues: query.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message }))
    });
    return;
  }
  const month = query.data.month ?? currentMonth();
  const { start, end } = monthRange(month);

  try {
    const userId = getAuthUserId(res);
    const inMonth = { userId, date: { gte: start, lt: end } };
    const [income, expenses] = await Promise.all([
      prisma.transaction.aggregate({ where: { ...inMonth, type: 'income' }, _sum: { amount: true }, _count: true }),
      prisma.transaction.aggregate({ where: { ...inMonth, type: 'expense' }, _sum: { amount: true }, _count: true })
    ]);
    // SUM is null when there are no rows, so ?? 0 turns an empty month into zero totals.
    const totalIncome = income._sum.amount ?? 0;
    const totalExpenses = expenses._sum.amount ?? 0;
    res.json({
      month,
      totalIncome,
      totalExpenses,
      net: totalIncome - totalExpenses,
      transactionCount: income._count + expenses._count
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not load monthly summary' });
  }
});

app.post('/api/transactions', requireAuth, rejectOwnerFields, validateBody(createTransactionSchema), async (req, res) => {
  const { title, amount, category, type, date, description } = req.body as CreateTransactionInput;
  try {
    const userId = getAuthUserId(res);
    const when = date ? new Date(date) : new Date();

    // F26B-57: with ?checkDuplicate=true, look for the same transaction on the same day first (title ignoring
    // capitals, amount, category and type). If there is one, answer 409 with it so the app can ask the user
    // whether to keep it. The app sends the request again without the flag when the user chooses to keep it.
    if (req.query.checkDuplicate === 'true') {
      const duplicate = await findDuplicateTransaction(prisma, { userId, title, amount, category, type, date: when });
      if (duplicate) {
        res.status(409).json({ error: 'Possible duplicate transaction', duplicate });
        return;
      }
    }

    const created = await prisma.transaction.create({
      data: {
        userId,
        title,
        amount,
        category,
        type,
        date: when,
        description: description || null
      }
    });
    res.status(201).json(created);
  } catch (error) {
    // A valid token for an account that has since been deleted: there is no user to own the row.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      res.status(401).json({ error: AUTH_REQUIRED });
      return;
    }
    console.error(error);
    res.status(500).json({ error: 'Could not save transaction' });
  }
});

// F26B-32: edit an existing transaction.
app.put('/api/transactions/:id', requireAuth, rejectOwnerFields, validateBody(updateTransactionSchema), async (req, res) => {
  const changes = req.body as UpdateTransactionInput;

  if (Object.keys(changes).length === 0) {
    res.status(400).json({ error: 'Provide at least one field to update' });
    return;
  }

  try {
    const userId = getAuthUserId(res);
    // Another user's transaction gets the same 404 as one that does not exist, so ids can't be probed.
    const existing = await prisma.transaction.findFirst({
      where: { id: String(req.params.id), userId }
    });

    if (!existing) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }

    const { date, description, ...rest } = changes;
    const updated = await prisma.transaction.update({
      // userId in the filter too, so the update can only ever touch this user's row.
      where: { id: existing.id, userId },
      data: {
        ...rest,
        ...(date !== undefined && { date: new Date(date) }),
        ...(description !== undefined && { description: description || null })
      }
    });

    res.json(updated);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not update transaction' });
  }
});

// F26B-49: load a generated JSON file (npm run generate:data) into the logged-in user's account.
app.post('/api/transactions/import', requireAuth, validateBody(importTransactionsSchema), async (req, res) => {
  const rows = req.body as ImportTransactionsInput;
  try {
    const userId = getAuthUserId(res);
    const result = await prisma.transaction.createMany({
      data: rows.map((row) => ({
        userId,
        title: row.title,
        amount: row.amount,
        category: row.category,
        type: row.type,
        // Noon UTC keeps the same day in every time zone, like transactions added in the app.
        date: new Date(`${row.date}T12:00:00Z`),
        description: row.description ?? null
      }))
    });
    res.status(201).json({ imported: result.count });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not import transactions' });
  }
});

// F26B-43: delete a transaction. Only the logged-in user's own transaction can be deleted.
app.delete('/api/transactions/:id', requireAuth, async (req, res) => {
  try {
    const userId = getAuthUserId(res);
    // userId is in the filter, so another user's transaction deletes nothing and gets the same 404
    // as an id that does not exist (ids can't be probed).
    const result = await prisma.transaction.deleteMany({
      where: { id: String(req.params.id), userId }
    });

    if (result.count === 0) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }

    res.status(204).end();
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not delete transaction' });
  }
});

// F26B-24 (AC 1): save the budget for a period. Saving again for the same period replaces the amount.
// PUT /api/budget  body: { "amount": 500, "period": "2026-12" }
app.put('/api/budget', requireAuth, rejectOwnerFields, validateBody(setBudgetSchema), async (req, res) => {
  const { amount, period } = req.body as SetBudgetInput;
  try {
    const userId = getAuthUserId(res);
    const budget = await prisma.budget.upsert({
      where: { userId_period: { userId, period } },
      update: { amount },
      create: { userId, amount, period }
    });
    res.json({ period: budget.period, amount: budget.amount });
  } catch (error) {
    // A valid token for an account that has since been deleted: there is no user to own the row.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      res.status(401).json({ error: AUTH_REQUIRED });
      return;
    }
    console.error(error);
    res.status(500).json({ error: 'Could not save budget' });
  }
});

// F26B-24 (AC 2-4): compare the period's budget to actual spending.
// GET /api/budget/summary?month=2026-12 (no month means the current month)
app.get('/api/budget/summary', requireAuth, async (req, res) => {
  const query = monthlySummaryQuerySchema.safeParse(req.query);
  if (query.success === false) {
    res.status(400).json({
      error: 'Validation failed',
      issues: query.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message }))
    });
    return;
  }
  const month = query.data.month ?? currentMonth();
  const { start, end } = monthRange(month);

  try {
    const userId = getAuthUserId(res);
    const [budget, expenses] = await Promise.all([
      prisma.budget.findUnique({ where: { userId_period: { userId, period: month } } }),
      prisma.transaction.aggregate({
        where: { userId, type: 'expense', date: { gte: start, lt: end } },
        _sum: { amount: true }
      })
    ]);
    const spent = expenses._sum.amount ?? 0;

    // AC 4: no budget for this period. Send no remaining balance at all, so nothing can show it as 0.
    if (!budget) {
      res.json({ month, budgetSet: false, spent, message: 'No budget set for this period' });
      return;
    }

    // AC 2 and 3: budget, actual spending and remaining (negative and overBudget: true when over).
    res.json({ month, budgetSet: true, ...compareBudget(budget.amount, spent) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not load budget summary' });
  }
});
