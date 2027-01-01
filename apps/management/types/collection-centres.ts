/** Collection centre figures from Altrumo. Ayu Studio mirrors these shapes (studio/src/shared/collection-centres.ts). */
export type CentreTotals = { count: number; hospitalFee: number; centerFee: number; net: number; centres: number };

export type CenterRow = {
  code: string;
  name: string;
  /** Set up in the management app's own centre list */
  listed: boolean;
  /** Town, and where it is. `exact` when the management app has the centre's own coordinates. */
  place: { name: string; lat: number; lng: number; exact: boolean } | null;
  count: number;
  hospitalFee: number;
  centerFee: number;
  net: number;
  previousNet: number;
  change: number | null;
  /** Last day with figures, within this range and the one before */
  lastDay: string;
  /** Net per point of `series` */
  trend: number[];
};

/** A day (YYYY-MM-DD) or month (YYYY-MM). Amounts are null while any of its finished days are missing. */
export type TrendPoint = {
  bucket: string;
  net: number | null;
  /** Centres with figures, each counted once */
  centres: number | null;
  /** The matching day or month of the previous period */
  previousBucket: string;
  previous: number | null;
  previousCentres: number | null;
  /** Today or this month: not finished */
  soFar: boolean;
};

export type CollectionCentresData = {
  /** Compared with the days just before; when shown by month, with the same dates a year earlier. */
  range: { from: string; to: string; days: number; previousFrom: string; previousTo: string };
  /** False while days of the previous period are still missing: nothing is compared then. */
  comparable: boolean;
  totals: CentreTotals;
  previous: CentreTotals | null;
  /** Points are months (YYYY-MM) rather than days */
  monthly: boolean;
  series: TrendPoint[];
  centres: CenterRow[];
  centresListed: boolean;
  missingDays: number;
  /** Our days against Altrumo's full-month report */
  audits: { month: string; until: string; same: boolean; checkedAt: string | null; differences: string[] }[];
  lastReadAt: string | null;
  passwordDays: number | null;
};
