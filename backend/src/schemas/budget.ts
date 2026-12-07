import { z } from 'zod';

/**
 * F26B-24: rules for the JSON body of PUT /api/budget, e.g. { "amount": 500, "period": "2026-12" }
 * The owner is never sent: the budget always belongs to the logged-in user.
 */
export const setBudgetSchema = z.object({
  amount: z
    .number({ required_error: 'Amount is required', invalid_type_error: 'Amount must be a number' })
    .positive('Amount must be greater than 0')
    .max(1_000_000, 'Amount must be 1,000,000 or less'),
  period: z
    .string({ required_error: 'Period is required', invalid_type_error: 'Period must be text' })
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Period must look like 2026-11 (year-month)')
});

export type SetBudgetInput = z.infer<typeof setBudgetSchema>;
