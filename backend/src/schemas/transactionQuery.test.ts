import { describe, expect, test } from 'vitest';
import { isCalendarDate, transactionListQuerySchema, transactionListWhere } from './transactionQuery.js';

// F26B-42: filter the transaction list by date range and type. These run without PostgreSQL.

const parse = (query: Record<string, unknown>) => transactionListQuerySchema.safeParse(query);
const firstIssue = (query: Record<string, unknown>) => {
  const result = parse(query);
  if (result.success) throw new Error('expected a validation error');
  return { field: result.error.issues[0].path.join('.'), message: result.error.issues[0].message };
};

describe('isCalendarDate', () => {
  test('accepts real days', () => {
    expect(isCalendarDate('2026-11-30')).toBe(true);
    expect(isCalendarDate('2028-02-29')).toBe(true); // leap year
  });

  test('rejects impossible days and other formats', () => {
    expect(isCalendarDate('2026-02-30')).toBe(false);
    expect(isCalendarDate('2026-13-01')).toBe(false);
    expect(isCalendarDate('11/30/2026')).toBe(false);
    expect(isCalendarDate('2026-11-30T00:00:00Z')).toBe(false);
  });
});

describe('transactionListQuerySchema (date and type)', () => {
  test('no filters, and empty filters, mean "show everything"', () => {
    expect(parse({}).data).toEqual({});
    expect(parse({ type: '', from: '', to: '' }).data).toEqual({});
  });

  test('accepts a type and a date range', () => {
    expect(parse({ type: 'income', from: '2026-11-01', to: '2026-11-30' }).data).toEqual({
      type: 'income',
      from: '2026-11-01',
      to: '2026-11-30'
    });
  });

  test('from and to may be the same day', () => {
    expect(parse({ from: '2026-11-15', to: '2026-11-15' }).success).toBe(true);
  });

  test('rejects an unknown type', () => {
    expect(firstIssue({ type: 'refund' })).toEqual({ field: 'type', message: "Type must be 'expense' or 'income'" });
  });

  test('rejects a badly written or impossible date', () => {
    expect(firstIssue({ from: '11/01/2026' })).toEqual({ field: 'from', message: 'From must be a date like 2026-11-30' });
    expect(firstIssue({ to: '2026-02-30' })).toEqual({ field: 'to', message: 'To must be a date like 2026-11-30' });
  });

  test('rejects a range that ends before it starts', () => {
    expect(firstIssue({ from: '2026-11-30', to: '2026-11-01' })).toEqual({ field: 'to', message: 'From must be on or before To' });
  });

  test('rejects repeated values (?type=a&type=b)', () => {
    expect(firstIssue({ type: ['expense', 'income'] }).field).toBe('type');
    expect(firstIssue({ from: ['2026-11-01', '2026-11-02'] }).field).toBe('from');
  });
});

describe('transactionListWhere', () => {
  test('always filters by the signed-in user', () => {
    expect(transactionListWhere('user-1', {})).toEqual({ userId: 'user-1' });
  });

  test('"to" includes the whole day: everything before the start of the next day', () => {
    expect(transactionListWhere('user-1', { type: 'expense', from: '2026-11-01', to: '2026-11-30' })).toEqual({
      userId: 'user-1',
      type: 'expense',
      date: { gte: new Date('2026-11-01T00:00:00.000Z'), lt: new Date('2026-12-01T00:00:00.000Z') }
    });
  });

  test('only one end of the range', () => {
    expect(transactionListWhere('u', { from: '2026-11-01' }).date).toEqual({ gte: new Date('2026-11-01T00:00:00.000Z') });
    expect(transactionListWhere('u', { to: '2026-12-31' }).date).toEqual({ lt: new Date('2027-01-01T00:00:00.000Z') });
  });
});
