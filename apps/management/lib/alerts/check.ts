import type { AlertLevel } from '@/types/alerts';

/** Something a check found. `subject` and `since` together say whether it is the same thing as last night. */
export type Finding = {
  subject: string;
  name: string;
  since: string;
  level: AlertLevel;
  text: string;
  hint?: string;
  perWeek: number;
  /** The usual week it was measured against */
  normal: number;
  weeks: { from: string; net: number }[];
};

/** What a check already reported and is still open. */
export type Active = ReadonlyMap<string, { since: string; normal: number }>;

/**
 * One kind of alert. To add one: write a file in ./checks, add it to its section in ./sections.ts, and
 * test it in scripts/verify-alerts.ts. `run` only reads `data`; saving, closing and showing are shared.
 */
export type Check<Data> = {
  id: string;
  title: string;
  /** The rule in plain words, shown to the user */
  rule: string;
  /** What `perWeek` is, shown under it */
  amount: string;
  /** Choices for "Known reason" */
  reasons: string[];
  run(data: Data, active: Active): Finding[];
};
