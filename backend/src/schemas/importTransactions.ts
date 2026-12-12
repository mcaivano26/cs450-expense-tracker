import { z } from 'zod';
import { typeMessages } from './messages.js';
import { createTransactionSchema } from './transaction.js';

/**
 * F26B-49: rules for the JSON body of POST /api/transactions/import.
 * The body is the list written by `npm run generate:data` (backend/data/transactions.json):
 * [{ "title": "Coffee", "amount": 4.5, "category": "Dining", "type": "expense", "date": "2026-03-14", "description": null }, ...]
 */

/** Most rows one import may add, so one request can't fill the database. */
export const MAX_IMPORT_ROWS = 2000;

const importedTransactionShape = createTransactionSchema
  .extend({
    // The generated file has plain days ("2026-03-14"), not full date-times.
    date: z
      .string(typeMessages('Date is required', 'Date must be text'))
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must look like 2026-03-14')
      // Rejects days that don't exist, like 2026-02-30.
      .refine((day) => new Date(`${day}T12:00:00Z`).toISOString().startsWith(day), 'Date must be a real day'),
    // The generator writes null when there is no note.
    description: z.string().trim().max(500, 'Description must be 500 characters or fewer').nullable().optional()
  }).shape;

// Any other key (like "userId") is an error: imported rows always belong to the logged-in user.
const importedTransactionSchema = z.strictObject(importedTransactionShape, {
  error: (issue) =>
    issue.code === 'unrecognized_keys'
      ? 'Only title, amount, category, type, date and description are allowed'
      : undefined
});

export const importTransactionsSchema = z
  .array(importedTransactionSchema, typeMessages(undefined, 'Body must be a list of transactions'))
  .min(1, 'Add at least one transaction')
  .max(MAX_IMPORT_ROWS, `At most ${MAX_IMPORT_ROWS} transactions per import`);

export type ImportTransactionsInput = z.infer<typeof importTransactionsSchema>;
