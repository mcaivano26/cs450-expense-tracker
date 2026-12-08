import { afterEach, describe, expect, test, vi } from 'vitest';
import { createTransaction } from './api/client.ts';

// F26B-57: createTransaction can ask the server to check for a duplicate first.

const fetchMock = vi.fn();

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function mockFetch(response: Response) {
  fetchMock.mockResolvedValueOnce(response);
  vi.stubGlobal('fetch', fetchMock);
}

const coffee = { type: 'expense' as const, title: 'Coffee', amount: 4.5, category: 'Food', date: '2026-12-07', description: '' };

describe('createTransaction duplicate check', () => {
  test('{ checkDuplicate: true } asks the server to check first', async () => {
    mockFetch(new Response(null, { status: 201 }));

    await createTransaction(coffee, { checkDuplicate: true });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/transactions?checkDuplicate=true');
  });

  test('without it, the request is the same as before', async () => {
    mockFetch(new Response(null, { status: 201 }));

    await createTransaction(coffee);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/transactions');
  });

  test('a 409 becomes one "duplicate" issue that describes the existing transaction', async () => {
    const existing = { id: '9', title: 'Coffee', amount: 4.5, category: 'Food', type: 'expense', date: '2026-12-07T12:00:00Z' };
    mockFetch(new Response(JSON.stringify({ error: 'Possible duplicate transaction', duplicate: existing }), { status: 409 }));

    const issues = await createTransaction(coffee, { checkDuplicate: true });

    expect(issues).toHaveLength(1);
    expect(issues?.[0].field).toBe('duplicate');
    expect(issues?.[0].message).toContain('"Coffee" ($4.50)');
  });
});
