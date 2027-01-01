export type CsvValue = string | number | null;

/** Text starting like a formula is quoted, or Excel would run it. The mark in front makes Excel read it as UTF-8. */
export function toCsv(rows: CsvValue[][]): string {
  const cell = (v: CsvValue) => {
    if (v === null) return '';
    if (typeof v === 'number') return String(v);
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return `\uFEFF${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
