'use server';

import { getManagementMe } from '@/lib/management-access';
import { getPackageSalesReport } from '@/lib/reports/package-sales.report.service';
import type { PackageSalesReportQuery, PackageSalesReportResult } from '@/types/reports/package-sales';

export async function getPackageSalesReportData(query: PackageSalesReportQuery): Promise<PackageSalesReportResult> {
  const { access, features } = await getManagementMe();
  if (access !== 'allowed' || !features.reports.packageSales) {
    return { success: false, data: [], totalRecords: 0, message: "Access denied: You don't have permission to view this report." };
  }
  try {
    return await getPackageSalesReport(query);
  } catch (e) {
    console.error('[package sales report]', e);
    return { success: false, data: [], totalRecords: 0, message: 'Failed to fetch the package sales report.' };
  }
}
