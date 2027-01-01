export const PACKAGE_SALES_FORMATS = ['package', 'day', 'service'] as const;
export type PackageSalesFormat = (typeof PACKAGE_SALES_FORMATS)[number];

export type PackageSalesReportQuery = {
  dateFrom: string;
  dateTo: string;
  /** Package name */
  packageName?: string;
  wellness?: string;
  buyer?: string;
  format: string;
};

/** One row per day, per package in a day, or per service in a package in a day. Counts and amounts only, nothing about patients. */
export type PackageSalesReportRow = {
  id: string;
  date: string;
  packageName: string;
  wellness: boolean;
  buyer: 'company' | 'public' | null;
  serviceCode: string;
  serviceName: string;
  lab: boolean;
  /** Different packages sold that day */
  packages: number;
  sold: number;
  credit: number;
  cancelled: number;
  income: number;
  /** The same services at their normal prices */
  normalPrice: number;
  /** When it was read from Altrumo */
  readAt: string;
};

export type PackageSalesReportResult = {
  success: boolean;
  data: PackageSalesReportRow[];
  totalRecords: number;
  message?: string;
  /** Why the figures may not be complete */
  notice?: string;
};
