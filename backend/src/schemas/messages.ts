import { z } from 'zod';

/**
 * Shared error-message helpers for the Zod schemas (Zod 4).
 *
 * Zod 4 replaced the `required_error` / `invalid_type_error` options with a single `error` option.
 * `typeMessages()` keeps the old behavior: one message when the field is missing, another when it
 * has the wrong type. Every other check (min, max, regex, ...) keeps its own message.
 */
export function typeMessages(required: string | undefined, invalidType: string) {
  return {
    error: (issue: { code?: string; input?: unknown }) => {
      if (issue.code !== 'invalid_type') return undefined;
      return issue.input === undefined ? (required ?? 'Required') : invalidType;
    }
  };
}

// Zod 3 answered a missing field with "Required". The API's 400 responses (and the tests and the
// frontend that read them) use that wording, so keep it for every schema that has no custom message.
z.config({
  customError: (issue) => {
    if (issue.code === 'invalid_type' && issue.input === undefined) return 'Required';
    return undefined;
  }
});
