import type { TransactionFilters } from '../api/client.ts';

/** F26B-42: no type and no dates, i.e. show everything. */
export const NO_FILTERS: Required<TransactionFilters> = { type: '', from: '', to: '' };

/** True when a type or either date is set. */
export function hasFilters(filters: TransactionFilters): boolean {
  return Boolean(filters.type || filters.from || filters.to);
}

/** The message to show when the range ends before it starts, otherwise null. Dates are YYYY-MM-DD. */
export function rangeError(filters: TransactionFilters): string | null {
  return filters.from && filters.to && filters.from > filters.to ? '"From" must be on or before "To".' : null;
}

interface DateTypeFilterProps {
  value: Required<TransactionFilters>;
  onChange: (filters: Required<TransactionFilters>) => void;
}

/** F26B-42: filter the transaction list by type (expense or income) and by a date range. */
export default function DateTypeFilter({ value, onChange }: DateTypeFilterProps) {
  const error = rangeError(value);
  const set = (change: Partial<TransactionFilters>) => onChange({ ...value, ...change });

  return (
    <div style={{ marginBottom: '0.75rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ fontWeight: 600 }}>Filter by type</span>
          <select value={value.type} onChange={(event) => set({ type: event.target.value as TransactionFilters['type'] })}>
            <option value="">All types</option>
            <option value="expense">Expenses</option>
            <option value="income">Income</option>
          </select>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ fontWeight: 600 }}>From</span>
          <input type="date" aria-label="From date" value={value.from} max={value.to || undefined} onChange={(event) => set({ from: event.target.value })} />
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ fontWeight: 600 }}>To</span>
          <input type="date" aria-label="To date" value={value.to} min={value.from || undefined} onChange={(event) => set({ to: event.target.value })} />
        </label>
        {hasFilters(value) && (
          <button type="button" onClick={() => onChange(NO_FILTERS)}>
            Clear type and dates
          </button>
        )}
      </div>
      {error && (
        <p role="alert" style={{ color: '#991b1b', margin: '0.5rem 0 0' }}>
          {error}
        </p>
      )}
    </div>
  );
}
