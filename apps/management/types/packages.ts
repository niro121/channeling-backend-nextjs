/** Package figures from Altrumo, without anything about patients. Ayu Studio mirrors these shapes (studio/src/shared/packages.ts). */
export type PackageService = { code: string; name: string; lab: boolean; count: number; amount: number };

export type PackageRow = {
  /** Null when only its sales are known */
  id: string | null;
  name: string;
  /** In Altrumo's package list now. False once it is renamed or removed there. */
  listed: boolean;
  /** Has at least one lab test */
  wellness: boolean;
  /** Starred: one the hospital is trying to sell more of */
  focus: boolean;
  /** Who buys it; null when its name doesn't say */
  buyer: 'company' | 'public' | null;
  sold: number;
  /** Sold on credit; the rest were paid in cash */
  credit: number;
  cancelled: number;
  income: number;
  /** The same services at their normal prices */
  listValue: number;
  previousSold: number;
  previousIncome: number;
  previousListValue: number;
  /** Per point of `series`, and of the previous period it stands against */
  trend: { sold: number[]; income: number[]; previousSold: number[]; previousIncome: number[] };
  /** What was sold in it; for a package that wasn't sold, what Altrumo lists in it */
  services: PackageService[];
};

/** A day (YYYY-MM-DD) or month (YYYY-MM). `read` is false while any of its finished days are missing. */
export type PackagePoint = { bucket: string; read: boolean; previousBucket: string; previousRead: boolean; soFar: boolean };

export type PackagesData = {
  /** May star packages */
  canEdit: boolean;
  /** Compared with the days just before; when shown by month, with the same dates a year earlier. */
  range: { from: string; to: string; days: number; previousFrom: string; previousTo: string };
  /** False while days of the previous period are still missing: nothing is compared then. */
  comparable: boolean;
  monthly: boolean;
  series: PackagePoint[];
  /** Every package in Altrumo's list, and any other that was sold; best income first */
  packages: PackageRow[];
  missingDays: number;
  /** Our days against Altrumo's full-month report */
  audits: { month: string; until: string; same: boolean; checkedAt: string | null; differences: string[] }[];
  lastReadAt: string | null;
  passwordDays: number | null;
};
