const CODE_SEPARATOR = ' — ';

/**
 * Splits a saved duty label such as `SHF-5 — General Shift (08:00–17:00)`
 * into the shift code and the rest of the label. Labels without a code
 * come back as `detail` only.
 */
export function splitShiftLabel(label: string | null | undefined): {
  code: string;
  detail: string;
} {
  const text = label?.trim() ?? '';
  const index = text.indexOf(CODE_SEPARATOR);
  if (index <= 0) return { code: '', detail: text };
  return {
    code: text.slice(0, index).trim(),
    detail: text.slice(index + CODE_SEPARATOR.length).trim()
  };
}
