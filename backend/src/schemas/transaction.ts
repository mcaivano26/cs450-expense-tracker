import { z } from 'zod';
import { typeMessages } from './messages.js';

/**
 * Rules for the JSON body of POST /api/transactions (creating an expense).
 * The server creates the id, so the client does not send one.
 */
export const createTransactionSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(100, 'Title must be 100 characters or fewer'),
  amount: z
    .number(typeMessages('Amount is required', 'Amount must be a number'))
    .positive('Amount must be greater than 0')
    .max(1_000_000, 'Amount must be 1,000,000 or less'),
  category: z.string().trim().min(1, 'Category is required').max(50, 'Category must be 50 characters or fewer'),
  type: z.enum(['expense', 'income']).default('expense'),
  date: z
    .string()
    .datetime({ message: 'Date must be a full date and time like 2026-10-06T12:00:00Z' })
    .optional(),
  description: z.string().trim().max(500, 'Description must be 500 characters or fewer').optional()
});

/** The TypeScript type Zod builds from the rules above. */
export type CreateTransactionInput = z.infer<typeof createTransactionSchema>;

// F26B-32: same rules as creating, but every field is optional for an edit.
// Zod 4 would fill in the `type` default ('expense') even when an edit leaves it out, which would turn an
// edited income into an expense. So the edit schema uses a `type` with no default.
export const updateTransactionSchema = createTransactionSchema
  .extend({ type: z.enum(['expense', 'income']) })
  .partial();
export type UpdateTransactionInput = z.infer<typeof updateTransactionSchema>;
