import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { fetchBudgetSummary, saveBudget } from '../api/client.ts';
import type { BudgetSummary, FieldIssue } from '../types/api.ts';
import { formatMonth } from '../utils/month.ts';

interface BudgetPanelProps {
  /** The month shown, as "YYYY-MM" (the same month as the monthly cards). */
  month: string;
  /** Change this number to reload the overview, e.g. after a transaction is saved. */
  refreshKey?: number;
}

/** -200 as "-$200.00", 174.5 as "$174.50". */
export function formatMoney(value: number): string {
  return `${value < 0 ? '-' : ''}$${Math.abs(value).toFixed(2)}`;
}

const card: CSSProperties = { padding: '1rem', borderRadius: '12px' };
const label: CSSProperties = { display: 'block', fontSize: '0.85rem', color: '#334155', marginBottom: 4 };
const input: CSSProperties = { padding: '0.5rem', borderRadius: 6, border: '1px solid #cbd5e1', width: '100%' };
const errorText: CSSProperties = { color: '#b91c1c', fontSize: '0.85rem', marginTop: 4 };

/**
 * F26B-8: set a budget for a month (AC 1) and compare it to that month's spending (AC 2-4).
 */
export default function BudgetPanel({ month, refreshKey = 0 }: BudgetPanelProps) {
  const [summary, setSummary] = useState<BudgetSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState('');
  const [period, setPeriod] = useState(month);
  const [issues, setIssues] = useState<FieldIssue[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  async function load() {
    setLoadError(null);
    try {
      setSummary(await fetchBudgetSummary(month));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Something went wrong');
    }
  }

  useEffect(() => {
    // A new month starts with the form closed and pointing at that month.
    setPeriod(month);
    setEditing(false);
    setIssues([]);
    setSavedMessage(null);
    load();
  }, [month, refreshKey]);

  function openForm() {
    setPeriod(month);
    setAmount(summary?.budgetSet ? String(summary.budget) : '');
    setIssues([]);
    setSavedMessage(null);
    setEditing(true);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (amount.trim() === '') {
      setIssues([{ field: 'amount', message: 'Amount is required' }]);
      return;
    }
    setSaving(true);
    const problems = await saveBudget(Number(amount), period);
    setSaving(false);
    if (problems) {
      setIssues(problems);
      return;
    }
    setIssues([]);
    setEditing(false);
    setSavedMessage(`Budget saved for ${formatMonth(period)}.`);
    await load();
  }

  const errorFor = (field: string) => issues.find((issue) => issue.field === field)?.message;
  const generalError = issues.find((issue) => issue.field === '')?.message;
  const monthLabel = formatMonth(month);

  const form = (
    <form onSubmit={handleSubmit} aria-label="Set budget" style={{ marginTop: '1rem' }} noValidate>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(160px, 1fr))', gap: '1rem' }}>
        <div>
          <label style={label} htmlFor="budget-amount">Budget amount ($)</label>
          <input id="budget-amount" style={input} type="number" step="0.01" min="0" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="500.00" />
          {errorFor('amount') && <div style={errorText}>{errorFor('amount')}</div>}
        </div>
        <div>
          <label style={label} htmlFor="budget-period">Month</label>
          <input id="budget-period" style={input} type="month" value={period} onChange={(event) => setPeriod(event.target.value)} />
          {errorFor('period') && <div style={errorText}>{errorFor('period')}</div>}
        </div>
      </div>
      {generalError && <div style={errorText}>{generalError}</div>}
      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save budget'}</button>
        {summary?.budgetSet && (
          <button type="button" onClick={() => setEditing(false)}>Cancel</button>
        )}
      </div>
    </form>
  );

  return (
    <section aria-label="Budget" style={{ background: '#fff', borderRadius: '12px', padding: '1rem', marginBottom: '2rem', boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
      <h2 style={{ margin: 0, fontSize: '1.25rem' }}>Budget for {monthLabel}</h2>

      {loadError && (
        <p style={{ color: '#991b1b' }}>
          Could not load the budget: {loadError}{' '}
          <button type="button" onClick={load}>Try again</button>
        </p>
      )}

      {!loadError && summary === null && <p style={{ color: '#6b7280' }}>Loading budget…</p>}

      {savedMessage && <p role="status" style={{ color: '#065f46' }}>{savedMessage}</p>}

      {/* AC 4: no budget yet. Prompt to set one and show no remaining balance. */}
      {summary && !summary.budgetSet && (
        <>
          <p style={{ color: '#6b7280' }}>No budget set for {monthLabel}. Set one to see how much you have left to spend.</p>
          {form}
        </>
      )}

      {/* AC 2 and 3: budget, actual spending and remaining. */}
      {summary && summary.budgetSet && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(160px, 1fr))', gap: '1rem', marginTop: '0.75rem' }}>
            <div style={{ ...card, background: '#dbeafe' }}>
              <div style={{ color: '#1d4ed8' }}>Budget</div>
              <h3 style={{ margin: '0.5rem 0 0' }}>{formatMoney(summary.budget)}</h3>
            </div>
            <div style={{ ...card, background: '#fee2e2' }}>
              <div style={{ color: '#991b1b' }}>Spent</div>
              <h3 style={{ margin: '0.5rem 0 0' }}>{formatMoney(summary.spent)}</h3>
            </div>
            <div style={{ ...card, background: summary.overBudget ? '#fecaca' : '#d1fae5' }}>
              <div style={{ color: summary.overBudget ? '#991b1b' : '#065f46' }}>Remaining</div>
              <h3 style={{ margin: '0.5rem 0 0', color: summary.overBudget ? '#b91c1c' : undefined }}>{formatMoney(summary.remaining)}</h3>
            </div>
          </div>
          {summary.overBudget && (
            <p role="alert" style={{ color: '#b91c1c', fontWeight: 700 }}>
              Over budget by {formatMoney(Math.abs(summary.remaining))}
            </p>
          )}
          {editing ? form : (
            <button type="button" onClick={openForm} style={{ marginTop: '1rem' }}>Change budget</button>
          )}
        </>
      )}
    </section>
  );
}
