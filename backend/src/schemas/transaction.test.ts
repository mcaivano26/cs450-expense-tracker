import { describe, expect, test } from 'vitest';
import { createTransactionSchema, updateTransactionSchema } from './transaction.js';
import { importTransactionsSchema } from './importTransactions.js';
import { setBudgetSchema } from './budget.js';

// Sprint 4: regression tests for the Zod 3 -> 4 upgrade (security fix for GHSA-mrhx-c7xc-m3w5).
// They pin the behavior and error messages the API and frontend already depend on.

describe('createTransactionSchema after the Zod 4 upgrade', () => {
  test('a missing field still says "Required" (or its own message)', () => {
    const issues = createTransactionSchema.safeParse({}).error?.issues ?? [];
    const byField = Object.fromEntries(issues.map((issue) => [issue.path.join('.'), issue.message]));
    expect(byField).toEqual({ title: 'Required', amount: 'Amount is required', category: 'Required' });
  });

  test('a wrong type keeps its custom message', () => {
    const result = createTransactionSchema.safeParse({ title: 'Coffee', amount: '4.50', category: 'Dining' });
    expect(result.error?.issues[0]).toMatchObject({ path: ['amount'], message: 'Amount must be a number' });
  });

  test('type still defaults to expense when creating', () => {
    expect(createTransactionSchema.parse({ title: 'Coffee', amount: 4.5, category: 'Dining' }).type).toBe('expense');
  });
});

describe('updateTransactionSchema after the Zod 4 upgrade', () => {
  test('an edit that leaves out type does not reset it to expense', () => {
    // Zod 4 applies defaults inside .partial(); without the fix this returned { title, type: 'expense' }.
    expect(updateTransactionSchema.parse({ title: 'Paycheck' })).toEqual({ title: 'Paycheck' });
  });

  test('an edit can still change the type', () => {
    expect(updateTransactionSchema.parse({ type: 'income' })).toEqual({ type: 'income' });
  });
});

describe('importTransactionsSchema after the Zod 4 upgrade', () => {
  const row = { title: 'Coffee', amount: 4.5, category: 'Dining', type: 'expense', date: '2026-03-14' };

  test('rejects an unknown key such as userId with the same message as before', () => {
    const result = importTransactionsSchema.safeParse([{ ...row, userId: 'someone-else' }]);
    expect(result.error?.issues[0].message).toBe('Only title, amount, category, type, date and description are allowed');
  });

  test('a body that is not a list keeps its message', () => {
    expect(importTransactionsSchema.safeParse({}).error?.issues[0].message).toBe('Body must be a list of transactions');
  });

  test('accepts a valid row', () => {
    expect(importTransactionsSchema.safeParse([row]).success).toBe(true);
  });
});

describe('setBudgetSchema after the Zod 4 upgrade', () => {
  test('keeps the required and wrong-type messages', () => {
    const missing = setBudgetSchema.safeParse({}).error?.issues.map((issue) => issue.message);
    expect(missing).toEqual(['Amount is required', 'Period is required']);
    const wrongType = setBudgetSchema.safeParse({ amount: 'lots', period: 202611 }).error?.issues.map((i) => i.message);
    expect(wrongType).toEqual(['Amount must be a number', 'Period must be text']);
  });
});
