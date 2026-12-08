import type { PrismaClient } from '@prisma/client';

/** F26B-57: what a new transaction is compared on. */
export interface DuplicateCheck {
  userId: string;
  title: string;
  amount: number;
  category: string;
  type: string;
  date: Date;
}

/** The start of the UTC day a date falls on, and the start of the next day. */
export function dayRange(date: Date): { start: Date; end: Date } {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}

/**
 * F26B-57: finds one of this user's transactions that looks like the same purchase:
 * same day, same amount, category and type, and the same title ignoring capital letters ("Coffee" = "coffee").
 * Returns null when there is none.
 */
export function findDuplicateTransaction(prisma: PrismaClient, check: DuplicateCheck) {
  const { start, end } = dayRange(check.date);
  return prisma.transaction.findFirst({
    where: {
      userId: check.userId,
      title: { equals: check.title, mode: 'insensitive' },
      amount: check.amount,
      category: check.category,
      type: check.type,
      date: { gte: start, lt: end }
    }
  });
}
