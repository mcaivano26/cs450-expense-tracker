import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { typeMessages } from './messages.js';

/** "" (from an empty form field or the "All" option) means "no filter". */
const emptyToUndefined = (value: string | undefined) => (value ? value : undefined);

/** True for a real calendar day written YYYY-MM-DD (2026-02-30 is rejected). */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** F26B-42: ?from= and ?to= are whole days, YYYY-MM-DD. */
const dayParam = (label: string) =>
  z
    .string(typeMessages(undefined, `${label} must be a single value`))
    .trim()
    .optional()
    .transform(emptyToUndefined)
    .refine((value) => value === undefined || isCalendarDate(value), `${label} must be a date like 2026-11-30`);

/**
 * Rules for the query string of GET /api/transactions.
 * F26B-10: ?category=Dining
 * F26B-42: ?type=expense|income, ?from=2026-11-01, ?to=2026-11-30 (both days included)
 * Every filter is optional; with none, every transaction of the signed-in user is returned.
 */
export const transactionListQuerySchema = z
  .object({
    category: z
      // A single text value. ?category=A&category=B arrives as an array and is rejected.
      .string(typeMessages(undefined, 'Category must be a single value'))
      .trim()
      .max(50, 'Category must be 50 characters or fewer')
      .optional()
      .transform(emptyToUndefined),
    type: z
      .string(typeMessages(undefined, 'Type must be a single value'))
      .trim()
      .optional()
      .transform(emptyToUndefined)
      .pipe(z.enum(['expense', 'income'], { error: "Type must be 'expense' or 'income'" }).optional()),
    from: dayParam('From'),
    to: dayParam('To')
  })
  // Both dates are YYYY-MM-DD, so comparing the text compares the days.
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: 'From must be on or before To',
    path: ['to']
  });

export type TransactionListQuery = z.infer<typeof transactionListQuerySchema>;

/**
 * Builds the Prisma filter for the list. The owner always comes from the login token, never the query.
 * Dates are stored in UTC, so "to" includes that whole day: date < the start of the next day.
 */
export function transactionListWhere(userId: string, query: Partial<TransactionListQuery>): Prisma.TransactionWhereInput {
  const where: Prisma.TransactionWhereInput = { userId };
  if (query.category) where.category = query.category;
  if (query.type) where.type = query.type;
  if (query.from || query.to) {
    const date: { gte?: Date; lt?: Date } = {};
    if (query.from) date.gte = new Date(`${query.from}T00:00:00.000Z`);
    if (query.to) {
      const nextDay = new Date(`${query.to}T00:00:00.000Z`);
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      date.lt = nextDay;
    }
    where.date = date;
  }
  return where;
}
