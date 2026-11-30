/** Patient Medical Record Number, e.g. MRN-0012345678 (prefix + 10 digits). */
export const MRN_REGEX = /^MRN-\d{10}$/;

export const MRN_DIGIT_COUNT = 10;

export const MRN_PLACEHOLDER = 'MRN-0012345678';

export const MRN_REQUIRED_MESSAGE = 'MRN is required';
export const MRN_FORMAT_MESSAGE = `Use format ${MRN_PLACEHOLDER} (MRN- followed by 10 digits)`;

export function normalizeMrn(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase();
}

/**
 * Normalizes MRN while typing: uppercases, and turns bare digits into MRN-##########.
 */
export function formatMrnInput(raw: string): string {
  const upper = raw.toUpperCase().replace(/\s+/g, '');
  if (upper === '') return '';
  if (/^\d+$/.test(upper)) return `MRN-${upper.slice(0, MRN_DIGIT_COUNT)}`;
  return upper;
}

export function isValidMrn(value: string | null | undefined): boolean {
  return MRN_REGEX.test(normalizeMrn(value));
}

/** Returns an error message, or undefined when valid. */
export function validateMrn(
  value: string | null | undefined,
  options: { required?: boolean } = { required: true }
): string | undefined {
  const mrn = normalizeMrn(value);
  if (!mrn) return options.required === false ? undefined : MRN_REQUIRED_MESSAGE;
  if (!MRN_REGEX.test(mrn)) return MRN_FORMAT_MESSAGE;
  return undefined;
}
