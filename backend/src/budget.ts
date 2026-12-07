/**
 * F26B-24: compare a budget to actual spending.
 * remaining = budget - spent, and it is allowed to go negative so going over budget is visible.
 */
export interface BudgetComparison {
  budget: number;
  spent: number;
  remaining: number;
  percentUsed: number;
  overBudget: boolean;
}

/** Rounds to cents so floating point sums like 0.1 + 0.2 don't show up as 0.30000000000000004. */
const toCents = (value: number): number => Math.round(value * 100) / 100;

export function compareBudget(budget: number, spent: number): BudgetComparison {
  const remaining = toCents(budget - spent);
  return {
    budget: toCents(budget),
    spent: toCents(spent),
    remaining,
    // Budgets are always greater than 0 (see schemas/budget.ts), so this never divides by zero.
    percentUsed: Math.round((spent / budget) * 1000) / 10,
    overBudget: remaining < 0
  };
}
