/** Human-readable duration delta for shift end-date manual edit reports. */
export function formatDurationChangeLabel(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes)) return '—';
  if (minutes === 0) return '0m';
  const sign = minutes > 0 ? '+' : '-';
  const abs = Math.abs(Math.trunc(minutes));
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  if (hours > 0 && mins > 0) return `${sign}${hours}h ${mins}m`;
  if (hours > 0) return `${sign}${hours}h`;
  return `${sign}${mins}m`;
}

export function shiftEndChangeTypeLabel(
  changeType: 'extended' | 'shortened' | 'unchanged' | string
): string {
  if (changeType === 'extended') return 'Extended';
  if (changeType === 'shortened') return 'Shortened';
  if (changeType === 'unchanged') return 'Unchanged';
  return '—';
}
