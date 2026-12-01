/** Patient Medical Record Number. Free-form text; the only rule is that it is not empty. */

export const MRN_PLACEHOLDER = 'e.g. 0012345678';

export const MRN_REQUIRED_MESSAGE = 'MRN is required';

export function normalizeMrn(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase();
}

/**
 * Normalizes MRN while typing: uppercases and strips whitespace.
 */
export function formatMrnInput(raw: string): string {
  return raw.toUpperCase().replace(/\s+/g, '');
}

export function isValidMrn(value: string | null | undefined): boolean {
  return normalizeMrn(value) !== '';
}

/** Returns an error message, or undefined when valid. */
export function validateMrn(
  value: string | null | undefined,
  options: { required?: boolean } = { required: true }
): string | undefined {
  const mrn = normalizeMrn(value);
  if (!mrn) return options.required === false ? undefined : MRN_REQUIRED_MESSAGE;
  return undefined;
}
