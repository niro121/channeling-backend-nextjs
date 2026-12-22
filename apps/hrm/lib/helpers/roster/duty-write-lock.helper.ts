import type { DutyRosterRow } from '@/types/roster';

/** True when Duty Roster must not mutate the cell (same family as the server lock). */
export function isDutyRowWriteLocked(
  row:
    | Pick<DutyRosterRow, 'status' | 'writeLocked'>
    | { status?: string; writeLocked?: boolean }
    | null
    | undefined
): boolean {
  if (!row) return false;
  if (typeof row.writeLocked === 'boolean') return row.writeLocked;
  const status = row.status ?? '';
  return status === 'published' || status === 'amended';
}
