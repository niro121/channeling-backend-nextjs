/** The KPI list for Ayu Studio, which mirrors these shapes (studio/src/shared/kpis.ts). */
export type KpiWeekTotals = {
  from: string;
  to: string;
  /** Null when it was not filled in */
  revenue: number | null;
  count: number | null;
};

export type KpiSheet = {
  id: string;
  name: string;
  /** What is entered each week */
  enter: string;
  /** What `count` counts, such as "bookings". Null when the sheet has no count. */
  unit: string | null;
  hasRevenue: boolean;
  /** Oldest first, up to 13. Weeks that were never filled in are there with nulls. */
  weeks: KpiWeekTotals[];
  latest: KpiWeekTotals | null;
  /** The newest week's month so far, against the same weeks of the month before. A change is null when either side is missing. */
  month: { month: string; revenue: number | null; count: number | null; revenueChange: number | null; countChange: number | null } | null;
  /** Finished weeks after `latest` */
  weeksBehind: number;
  /** Weeks of the last twelve months that were filled in without their revenue */
  revenueMissing: string[];
};

export type KpiData = {
  /** The workbook the figures came from; null before the first import */
  file: string | null;
  readAt: string | null;
  /** The week that is not finished yet: the next one to fill in */
  nextWeek: { from: string; to: string };
  sheets: KpiSheet[];
};
