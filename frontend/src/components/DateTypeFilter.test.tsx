import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DateTypeFilter, { hasFilters, NO_FILTERS, rangeError } from './DateTypeFilter.tsx';

// F26B-42: the type and date range filter on its own.

afterEach(() => {
  cleanup();
});

describe('DateTypeFilter helpers', () => {
  test('hasFilters is false only when type and both dates are empty', () => {
    expect(hasFilters(NO_FILTERS)).toBe(false);
    expect(hasFilters({ ...NO_FILTERS, type: 'income' })).toBe(true);
    expect(hasFilters({ ...NO_FILTERS, to: '2026-11-30' })).toBe(true);
  });

  test('rangeError only complains when From is after To', () => {
    expect(rangeError({ from: '2026-11-01', to: '2026-11-30' })).toBeNull();
    expect(rangeError({ from: '2026-11-15', to: '2026-11-15' })).toBeNull();
    expect(rangeError({ from: '2026-11-30' })).toBeNull();
    expect(rangeError({ from: '2026-11-30', to: '2026-11-01' })).toBe('"From" must be on or before "To".');
  });
});

describe('DateTypeFilter', () => {
  test('offers all types, expenses and income', () => {
    render(<DateTypeFilter value={NO_FILTERS} onChange={vi.fn()} />);

    const options = screen.getAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual(['All types', 'Expenses', 'Income']);
  });

  test('reports each change with the other filters kept', () => {
    const onChange = vi.fn();
    render(<DateTypeFilter value={{ type: 'expense', from: '', to: '' }} onChange={onChange} />);

    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-11-01' } });
    expect(onChange).toHaveBeenLastCalledWith({ type: 'expense', from: '2026-11-01', to: '' });

    fireEvent.change(screen.getByLabelText('Filter by type'), { target: { value: 'income' } });
    expect(onChange).toHaveBeenLastCalledWith({ type: 'income', from: '', to: '' });
  });

  test('"Clear type and dates" appears only when something is set, and clears everything', () => {
    const onChange = vi.fn();
    const { rerender } = render(<DateTypeFilter value={NO_FILTERS} onChange={onChange} />);
    expect(screen.queryByRole('button', { name: 'Clear type and dates' })).toBeNull();

    rerender(<DateTypeFilter value={{ type: 'income', from: '2026-11-01', to: '' }} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear type and dates' }));
    expect(onChange).toHaveBeenLastCalledWith(NO_FILTERS);
  });

  test('shows a message when the range ends before it starts', () => {
    render(<DateTypeFilter value={{ type: '', from: '2026-11-30', to: '2026-11-01' }} onChange={vi.fn()} />);
    expect(screen.getByRole('alert').textContent).toBe('"From" must be on or before "To".');
  });
});
