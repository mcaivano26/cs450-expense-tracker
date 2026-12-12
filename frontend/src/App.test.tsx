import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import App from './App.tsx';
import { deleteTransaction, fetchCategories, fetchMonthlySummary, fetchSummary, fetchTransactions } from './api/client.ts';
import { currentMonth, shiftMonth } from './utils/month.ts';

vi.mock('./api/client.ts', () => ({
  createTransaction: vi.fn(),
  // F26B-43
  deleteTransaction: vi.fn(),
  // F26B-8: the budget panel. By default no budget is set for the month.
  fetchBudgetSummary: vi.fn(async (month: string) => ({ month, budgetSet: false, spent: 0, message: 'No budget set for this period' })),
  saveBudget: vi.fn(),
  fetchCategories: vi.fn(),
  fetchMonthlySummary: vi.fn(),
  fetchSummary: vi.fn(),
  fetchTransactions: vi.fn()
}));

const fetchSummaryMock = vi.mocked(fetchSummary);
const fetchTransactionsMock = vi.mocked(fetchTransactions);
const fetchCategoriesMock = vi.mocked(fetchCategories);
const fetchMonthlySummaryMock = vi.mocked(fetchMonthlySummary);

const emptyMonth = (month: string) => ({ month, totalIncome: 0, totalExpenses: 0, net: 0, transactionCount: 0 });

beforeEach(() => {
  // F26B-10: App also loads the category list; the existing tests don't need any categories.
  fetchCategoriesMock.mockResolvedValue([]);
  // F26B-7: App also loads the monthly cards; by default the month is empty.
  fetchMonthlySummaryMock.mockImplementation(async (month: string) => emptyMonth(month));
});

afterEach(() => {
  cleanup();
  fetchSummaryMock.mockReset();
  fetchTransactionsMock.mockReset();
  fetchCategoriesMock.mockReset();
  fetchMonthlySummaryMock.mockReset();
});

describe('App', () => {
  test('shows the fetched summary and transactions', async () => {
    fetchSummaryMock.mockResolvedValueOnce({ totalIncome: 1000, totalExpenses: 4.5, net: 995.5 });
    fetchTransactionsMock.mockResolvedValueOnce([
      { id: '1', title: 'Coffee', amount: 4.5, category: 'Food', type: 'expense', date: '2026-11-14T12:00:00Z' }
    ]);

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Expense Tracker' })).toBeTruthy();
    expect(screen.getByText('$1000.00')).toBeTruthy();
    expect(screen.getByText('$4.50')).toBeTruthy();
    expect(screen.getByText('$995.50')).toBeTruthy();
    expect(screen.getByText('Coffee')).toBeTruthy();
    expect(screen.getByText('-$4.50')).toBeTruthy();
  });

  test('shows an error and reloads data when Try again is clicked', async () => {
    fetchTransactionsMock
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValueOnce([]);
    fetchSummaryMock.mockResolvedValue({ totalIncome: 0, totalExpenses: 0, net: 0 });

    render(<App />);

    expect(await screen.findByText('Could not load data: Network unavailable')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Expense Tracker' })).toBeTruthy());
    expect(screen.getByText('No transactions yet.')).toBeTruthy();
  });
});

// F26B-10: filter transactions by category.
describe('App category filter', () => {
  const coffee = { id: '1', title: 'Coffee', amount: 4.5, category: 'Dining', type: 'expense' as const, date: '2026-11-14T12:00:00Z' };
  const rent = { id: '2', title: 'Monthly rent', amount: 1200, category: 'Rent', type: 'expense' as const, date: '2026-11-01T12:00:00Z' };
  const summary = { totalIncome: 0, totalExpenses: 1204.5, net: -1204.5 };

  async function renderWithData() {
    fetchSummaryMock.mockResolvedValue(summary);
    fetchCategoriesMock.mockResolvedValue(['Dining', 'Rent']);
    fetchTransactionsMock.mockResolvedValueOnce([coffee, rent]);
    render(<App />);
    await screen.findByText('Coffee');
  }

  test('lists "All categories" plus each category from the API', async () => {
    await renderWithData();

    const options = screen.getAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual(expect.arrayContaining(['All categories', 'Dining', 'Rent']));
  });

  test('selecting a category shows only matching transactions', async () => {
    await renderWithData();
    fetchTransactionsMock.mockResolvedValueOnce([rent]);

    fireEvent.change(screen.getByLabelText('Filter by category'), { target: { value: 'Rent' } });

    expect(await screen.findByText('Monthly rent')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Coffee')).toBeNull());
    expect(fetchTransactionsMock).toHaveBeenLastCalledWith('Rent');
    // The summary cards are not reloaded by the filter.
    expect(fetchSummaryMock).toHaveBeenCalledOnce();
  });

  test('selecting "All categories" shows every transaction again', async () => {
    await renderWithData();
    fetchTransactionsMock.mockResolvedValueOnce([rent]);
    fireEvent.change(screen.getByLabelText('Filter by category'), { target: { value: 'Rent' } });
    await waitFor(() => expect(screen.queryByText('Coffee')).toBeNull());

    fetchTransactionsMock.mockResolvedValueOnce([coffee, rent]);
    fireEvent.change(screen.getByLabelText('Filter by category'), { target: { value: '' } });

    expect(await screen.findByText('Coffee')).toBeTruthy();
    expect(fetchTransactionsMock).toHaveBeenLastCalledWith('');
  });

  test('shows a clear message when nothing matches, and "Show all" clears the filter', async () => {
    await renderWithData();
    fetchTransactionsMock.mockResolvedValueOnce([]);

    fireEvent.change(screen.getByLabelText('Filter by category'), { target: { value: 'Dining' } });

    expect(await screen.findByText(/No transactions in "Dining"\./)).toBeTruthy();
    expect(screen.queryByText('No transactions yet.')).toBeNull();

    fetchTransactionsMock.mockResolvedValueOnce([coffee, rent]);
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));

    expect(await screen.findByText('Coffee')).toBeTruthy();
    expect(screen.getByLabelText('Filter by category')).toHaveProperty('value', '');
  });
});

// F26B-7: monthly summary cards.
describe('App monthly summary cards', () => {
  const thisMonth = currentMonth();

  function renderApp() {
    fetchSummaryMock.mockResolvedValue({ totalIncome: 0, totalExpenses: 0, net: 0 });
    fetchTransactionsMock.mockResolvedValue([]);
    render(<App />);
  }

  test("opens on the current month and shows that month's income, expenses and net", async () => {
    fetchMonthlySummaryMock.mockResolvedValueOnce({ month: thisMonth, totalIncome: 2000, totalExpenses: 75.5, net: 1924.5, transactionCount: 3 });
    renderApp();

    expect(await screen.findByText('$2000.00')).toBeTruthy();
    expect(screen.getByText('$75.50')).toBeTruthy();
    expect(screen.getByText('$1924.50')).toBeTruthy();
    expect(fetchMonthlySummaryMock).toHaveBeenCalledWith(thisMonth);
  });

  test('Previous month loads and shows the previous month', async () => {
    renderApp();
    await screen.findByRole('heading', { name: 'Expense Tracker' });
    const previous = shiftMonth(thisMonth, -1);
    fetchMonthlySummaryMock.mockResolvedValueOnce({ month: previous, totalIncome: 0, totalExpenses: 100, net: -100, transactionCount: 1 });

    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));

    expect(await screen.findByText('$-100.00')).toBeTruthy();
    expect(fetchMonthlySummaryMock).toHaveBeenLastCalledWith(previous);
  });

  test('Next month moves forward one month', async () => {
    renderApp();
    await screen.findByRole('heading', { name: 'Expense Tracker' });

    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));

    await waitFor(() => expect(fetchMonthlySummaryMock).toHaveBeenLastCalledWith(shiftMonth(thisMonth, 1)));
  });

  test('a month with no transactions shows zero totals and a clear message', async () => {
    fetchMonthlySummaryMock.mockResolvedValueOnce(emptyMonth('2025-01'));
    renderApp();

    expect(await screen.findByText('No transactions in January 2025.')).toBeTruthy();
    // All three monthly cards show $0.00 (the all-time cards are $0.00 too in this test).
    expect(screen.getAllByText('$0.00').length).toBeGreaterThanOrEqual(3);
  });
});

// F26B-43: delete a transaction.
describe('App delete transaction', () => {
  const deleteTransactionMock = vi.mocked(deleteTransaction);
  const coffee = { id: '1', title: 'Coffee', amount: 4.5, category: 'Food', type: 'expense' as const, date: '2026-11-14T12:00:00Z' };
  const rent = { id: '2', title: 'Rent', amount: 300, category: 'Housing', type: 'expense' as const, date: '2026-11-01T12:00:00Z' };

  afterEach(() => {
    deleteTransactionMock.mockReset();
  });

  async function renderWithTwo() {
    fetchSummaryMock.mockResolvedValueOnce({ totalIncome: 0, totalExpenses: 304.5, net: -304.5 });
    fetchTransactionsMock.mockResolvedValueOnce([coffee, rent]);
    render(<App />);
    await screen.findByText('Coffee');
  }

  test('Delete asks for confirmation first, and Cancel deletes nothing', async () => {
    await renderWithTwo();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Coffee' }));
    expect(screen.getByText('Delete this transaction?')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Delete this transaction?')).toBeNull();
    expect(deleteTransactionMock).not.toHaveBeenCalled();
  });

  test('confirming deletes it and reloads the list and totals without it', async () => {
    await renderWithTwo();
    deleteTransactionMock.mockResolvedValueOnce(null);
    // After the delete, the API returns the list and totals without Coffee.
    fetchSummaryMock.mockResolvedValueOnce({ totalIncome: 0, totalExpenses: 300, net: -300 });
    fetchTransactionsMock.mockResolvedValueOnce([rent]);

    fireEvent.click(screen.getByRole('button', { name: 'Delete Coffee' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }));

    await waitFor(() => expect(screen.queryByText('Coffee')).toBeNull());
    expect(deleteTransactionMock).toHaveBeenCalledWith('1');
    expect(screen.getByText('Rent')).toBeTruthy();
    expect(screen.getByText('$300.00')).toBeTruthy();
  });

  test('a transaction that no longer exists shows a message and the list is reloaded', async () => {
    await renderWithTwo();
    deleteTransactionMock.mockResolvedValueOnce('This transaction no longer exists.');
    fetchSummaryMock.mockResolvedValueOnce({ totalIncome: 0, totalExpenses: 300, net: -300 });
    fetchTransactionsMock.mockResolvedValueOnce([rent]);

    fireEvent.click(screen.getByRole('button', { name: 'Delete Coffee' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }));

    expect((await screen.findByRole('alert')).textContent).toBe('This transaction no longer exists.');
    await waitFor(() => expect(screen.queryByText('Coffee')).toBeNull());
  });
});

// F26B-42: filter the list by type and date range.
describe('App type and date filters', () => {
  const paycheck = { id: '1', title: 'Paycheck', amount: 2000, category: 'Salary', type: 'income' as const, date: '2026-11-01T12:00:00Z' };
  const groceries = { id: '2', title: 'Groceries', amount: 80, category: 'Food', type: 'expense' as const, date: '2026-11-15T12:00:00Z' };

  async function renderWithData() {
    fetchSummaryMock.mockResolvedValue({ totalIncome: 2000, totalExpenses: 80, net: 1920 });
    fetchTransactionsMock.mockResolvedValueOnce([paycheck, groceries]);
    render(<App />);
    await screen.findByText('Paycheck');
  }

  test('picking a type reloads the list with that type', async () => {
    await renderWithData();
    fetchTransactionsMock.mockResolvedValueOnce([paycheck]);

    fireEvent.change(screen.getByLabelText('Filter by type'), { target: { value: 'income' } });

    await waitFor(() => expect(screen.queryByText('Groceries')).toBeNull());
    expect(screen.getByText('Paycheck')).toBeTruthy();
    expect(fetchTransactionsMock).toHaveBeenLastCalledWith('', { type: 'income', from: '', to: '' });
  });

  test('dates combine with the type and the category', async () => {
    await renderWithData();
    fetchTransactionsMock.mockResolvedValue([groceries]);

    fireEvent.change(screen.getByLabelText('Filter by type'), { target: { value: 'expense' } });
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-11-10' } });
    fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2026-11-30' } });

    await waitFor(() =>
      expect(fetchTransactionsMock).toHaveBeenLastCalledWith('', { type: 'expense', from: '2026-11-10', to: '2026-11-30' })
    );
  });

  test('a range that ends before it starts shows a message and does not call the API', async () => {
    await renderWithData();
    fetchTransactionsMock.mockResolvedValue([]);
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-11-30' } });
    const callsBefore = fetchTransactionsMock.mock.calls.length;

    fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2026-11-01' } });

    expect(await screen.findByText('"From" must be on or before "To".')).toBeTruthy();
    expect(fetchTransactionsMock.mock.calls.length).toBe(callsBefore);
  });

  test('when nothing matches, "Show all" clears the type and the dates', async () => {
    await renderWithData();
    fetchTransactionsMock.mockResolvedValueOnce([]);

    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2025-01-01' } });
    expect(await screen.findByText(/No transactions match these filters\./)).toBeTruthy();
    expect(screen.queryByText('No transactions yet.')).toBeNull();

    fetchTransactionsMock.mockResolvedValueOnce([paycheck, groceries]);
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));

    expect(await screen.findByText('Groceries')).toBeTruthy();
    expect(screen.getByLabelText('From date')).toHaveProperty('value', '');
    expect(fetchTransactionsMock).toHaveBeenLastCalledWith('');
  });
});
