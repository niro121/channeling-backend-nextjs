import type { ManagementFeatures } from '@/lib/management-access';

export type ReportPrivilege = {
  id: string;
  rank: number;
  name: string;
  description: string;
  route: string;
  /** Switched on per report in the channeling user group, under "Management Reports" */
  allowed: (f: ManagementFeatures) => boolean;
};

export const REPORT_PRIVILEGES: ReportPrivilege[] = [
  {
    id: 'package-sales',
    rank: 1,
    name: 'Package Day Sales Report',
    description: 'Packages sold each day, as read from Altrumo, by day, package or service',
    route: '/reports/package-sales',
    allowed: (f) => f.reports.packageSales
  }
];

export const reportsFor = (features: ManagementFeatures) => REPORT_PRIVILEGES.filter((r) => r.allowed(features));
