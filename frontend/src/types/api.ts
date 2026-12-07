export type TransactionType = 'expense' | 'income';

export interface Transaction {
  id: string;
  title: string;
  amount: number;
  category: string;
  type: TransactionType;
  date: string;
  description?: string;
}

export interface Summary {
  totalIncome: number;
  totalExpenses: number;
  net: number;
}

/** F26B-7: totals for one month, from GET /api/summary/monthly?month=YYYY-MM */
export interface MonthlySummary extends Summary {
  month: string;
  transactionCount: number;
}

/** What the Add Transaction form sends. amount is undefined when the box is empty. */
export interface NewTransaction {
  type: TransactionType;
  title: string;
  amount: number | undefined;
  category: string;
  date: string; // YYYY-MM-DD from the date picker
  description?: string;
}

/** One problem from a 400 response, like { field: 'title', message: 'Title is required' }. */
export interface FieldIssue {
  field: string;
  message: string;
}

/**
 * F26B-8: GET /api/budget/summary?month=YYYY-MM.
 * With no budget for the month there is no remaining balance at all (AC 4), so nothing can show it as $0.
 */
export type BudgetSummary =
  | {
      month: string;
      budgetSet: true;
      budget: number;
      spent: number;
      /** budget minus spent; negative when over budget */
      remaining: number;
      percentUsed: number;
      overBudget: boolean;
    }
  | { month: string; budgetSet: false; spent: number; message: string };
