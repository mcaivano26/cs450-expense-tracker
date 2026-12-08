import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import AddTransactionForm from './AddTransactionForm.tsx';
import { createTransaction } from '../api/client.ts';

vi.mock('../api/client.ts', () => ({ createTransaction: vi.fn() }));

const createTransactionMock = vi.mocked(createTransaction);

afterEach(() => {
  cleanup();
  createTransactionMock.mockReset();
});

describe('AddTransactionForm', () => {
  test('switches to income choices', () => {
    render(<AddTransactionForm onSaved={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Income' }));

    expect(screen.getByRole('button', { name: 'Add income' })).toBeTruthy();
    expect(screen.getByLabelText('Title')).toHaveProperty('placeholder', 'Paycheck');
    expect(screen.getByRole('option', { name: 'Salary' })).toBeTruthy();
  });

  test('submits an expense, clears the form, and notifies its parent', async () => {
    const onSaved = vi.fn();
    createTransactionMock.mockResolvedValueOnce(null);
    render(<AddTransactionForm onSaved={onSaved} />);

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Coffee' } });
    fireEvent.change(screen.getByLabelText('Amount ($)'), { target: { value: '4.50' } });
    fireEvent.change(screen.getByLabelText('Note (optional)'), { target: { value: 'Morning coffee' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));

    await waitFor(() => expect(createTransactionMock).toHaveBeenCalledOnce());
    expect(createTransactionMock).toHaveBeenCalledWith(expect.objectContaining({
      type: 'expense', title: 'Coffee', amount: 4.5, category: 'Food', description: 'Morning coffee'
    }), { checkDuplicate: true });
    expect(onSaved).toHaveBeenCalledOnce();
    expect(screen.getByLabelText('Title')).toHaveProperty('value', '');
    expect(screen.getByText(/Expense saved/)).toBeTruthy();
  });

  test('shows API validation issues beside their fields', async () => {
    createTransactionMock.mockResolvedValueOnce([{ field: 'title', message: 'Title is required' }]);
    render(<AddTransactionForm onSaved={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));

    expect(await screen.findByText('Title is required')).toBeTruthy();
  });
});

// F26B-57: detect duplicate transactions.
describe('AddTransactionForm duplicate warning', () => {
  const warning = [{ field: 'duplicate', message: 'This looks like a duplicate of "Coffee" ($4.50) on 12/7/2026.' }];

  async function addCoffee(onSaved = vi.fn()) {
    render(<AddTransactionForm onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Coffee' } });
    fireEvent.change(screen.getByLabelText('Amount ($)'), { target: { value: '4.50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    return onSaved;
  }

  test('asks the user when the server finds a possible duplicate, and saves nothing yet', async () => {
    createTransactionMock.mockResolvedValueOnce(warning);
    const onSaved = await addCoffee();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Possible duplicate.');
    expect(alert.textContent).toContain('This looks like a duplicate of "Coffee" ($4.50) on 12/7/2026.');
    expect(screen.getByRole('button', { name: 'Keep it' })).toBeTruthy();
    expect(screen.getByRole('button', { name: "Don't add" })).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
  });

  test('"Keep it" saves it anyway (without the duplicate check) and clears the form', async () => {
    createTransactionMock.mockResolvedValueOnce(warning).mockResolvedValueOnce(null);
    const onSaved = await addCoffee();

    fireEvent.click(await screen.findByRole('button', { name: 'Keep it' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(createTransactionMock).toHaveBeenCalledTimes(2);
    expect(createTransactionMock.mock.calls[1]).toEqual([expect.objectContaining({ title: 'Coffee', amount: 4.5 })]);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('Title')).toHaveProperty('value', '');
    expect(screen.getByText(/Expense saved/)).toBeTruthy();
  });

  test('"Don\'t add" saves nothing and clears the form', async () => {
    createTransactionMock.mockResolvedValueOnce(warning);
    const onSaved = await addCoffee();

    fireEvent.click(await screen.findByRole('button', { name: "Don't add" }));

    expect(createTransactionMock).toHaveBeenCalledOnce();
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('Title')).toHaveProperty('value', '');
    expect(screen.getByText('Not added.')).toBeTruthy();
  });
});
