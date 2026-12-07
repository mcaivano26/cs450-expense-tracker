import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import BudgetPanel, { formatMoney } from './BudgetPanel.tsx';
import { fetchBudgetSummary, saveBudget } from '../api/client.ts';

// F26B-8: set a budget and compare it to spending.

vi.mock('../api/client.ts', () => ({
  fetchBudgetSummary: vi.fn(),
  saveBudget: vi.fn()
}));

const fetchBudgetSummaryMock = vi.mocked(fetchBudgetSummary);
const saveBudgetMock = vi.mocked(saveBudget);

afterEach(() => {
  cleanup();
  fetchBudgetSummaryMock.mockReset();
  saveBudgetMock.mockReset();
});

const noBudget = { month: '2026-11', budgetSet: false as const, spent: 75.5, message: 'No budget set for this period' };
const underBudget = {
  month: '2026-11', budgetSet: true as const, budget: 250, spent: 75.5, remaining: 174.5, percentUsed: 30.2, overBudget: false
};
const overBudget = {
  month: '2026-11', budgetSet: true as const, budget: 100, spent: 300, remaining: -200, percentUsed: 300, overBudget: true
};

describe('formatMoney', () => {
  test('puts the minus sign before the dollar sign', () => {
    expect(formatMoney(-200)).toBe('-$200.00');
    expect(formatMoney(174.5)).toBe('$174.50');
  });
});

describe('BudgetPanel', () => {
  test('AC 2: shows the budget, actual spending and remaining balance', async () => {
    fetchBudgetSummaryMock.mockResolvedValueOnce(underBudget);
    render(<BudgetPanel month="2026-11" />);

    expect(await screen.findByText('$250.00')).toBeTruthy();
    expect(screen.getByText('$75.50')).toBeTruthy();
    expect(screen.getByText('$174.50')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Budget for November 2026' })).toBeTruthy();
    expect(screen.queryByText(/Over budget/)).toBeNull();
    expect(fetchBudgetSummaryMock).toHaveBeenCalledWith('2026-11');
  });

  test('AC 3: spending over the budget shows a negative remaining and an Over budget warning', async () => {
    fetchBudgetSummaryMock.mockResolvedValueOnce(overBudget);
    render(<BudgetPanel month="2026-11" />);

    expect(await screen.findByText('-$200.00')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Over budget by $200.00');
  });

  test('AC 4: no budget prompts to set one and shows no remaining balance', async () => {
    fetchBudgetSummaryMock.mockResolvedValueOnce(noBudget);
    render(<BudgetPanel month="2026-11" />);

    expect(await screen.findByText(/No budget set for November 2026/)).toBeTruthy();
    expect(screen.queryByText('Remaining')).toBeNull();
    expect(screen.queryByText('$0.00')).toBeNull();
    expect(screen.getByRole('form', { name: 'Set budget' })).toBeTruthy();
  });

  test('AC 1: saving a valid amount and month stores the budget and shows the overview', async () => {
    fetchBudgetSummaryMock.mockResolvedValueOnce(noBudget).mockResolvedValueOnce(underBudget);
    saveBudgetMock.mockResolvedValueOnce(null);
    render(<BudgetPanel month="2026-11" />);

    fireEvent.change(await screen.findByLabelText('Budget amount ($)'), { target: { value: '250' } });
    expect(screen.getByLabelText('Month')).toHaveProperty('value', '2026-11');
    fireEvent.click(screen.getByRole('button', { name: 'Save budget' }));

    await waitFor(() => expect(saveBudgetMock).toHaveBeenCalledWith(250, '2026-11'));
    expect(await screen.findByText('Budget saved for November 2026.')).toBeTruthy();
    expect(screen.getByText('$174.50')).toBeTruthy();
  });

  test('an empty amount is caught before calling the API', async () => {
    fetchBudgetSummaryMock.mockResolvedValueOnce(noBudget);
    render(<BudgetPanel month="2026-11" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Save budget' }));

    expect(screen.getByText('Amount is required')).toBeTruthy();
    expect(saveBudgetMock).not.toHaveBeenCalled();
  });

  test("the server's validation messages are shown next to the fields", async () => {
    fetchBudgetSummaryMock.mockResolvedValueOnce(noBudget);
    saveBudgetMock.mockResolvedValueOnce([{ field: 'amount', message: 'Amount must be greater than 0' }]);
    render(<BudgetPanel month="2026-11" />);

    fireEvent.change(await screen.findByLabelText('Budget amount ($)'), { target: { value: '-5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save budget' }));

    expect(await screen.findByText('Amount must be greater than 0')).toBeTruthy();
  });

  test('Change budget opens the form with the current amount filled in', async () => {
    fetchBudgetSummaryMock.mockResolvedValueOnce(underBudget);
    render(<BudgetPanel month="2026-11" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Change budget' }));

    expect(screen.getByLabelText('Budget amount ($)')).toHaveProperty('value', '250');
  });

  test('a different month loads that month\'s budget', async () => {
    fetchBudgetSummaryMock.mockResolvedValueOnce(underBudget).mockResolvedValueOnce({ ...noBudget, month: '2026-12' });
    const { rerender } = render(<BudgetPanel month="2026-11" />);
    await screen.findByText('$250.00');

    rerender(<BudgetPanel month="2026-12" />);

    expect(await screen.findByText(/No budget set for December 2026/)).toBeTruthy();
    expect(fetchBudgetSummaryMock).toHaveBeenLastCalledWith('2026-12');
  });
});
