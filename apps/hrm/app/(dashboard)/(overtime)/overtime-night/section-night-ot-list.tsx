import { Suspense } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@archmage/ui';
import {
  CommonDataTable,
  DataTableExportFeature
} from '@/components/common/common-data-table';
import NightOtFilterSection from './filter-section';
import type {
  NightOtRecord,
  OvertimeFilterOption,
  OvertimeListFilters
} from '@/types/overtime';

type SectionNightOtListProps = {
  records: NightOtRecord[];
  totalRecords: number;
  page?: string;
  columns: ColumnDef<NightOtRecord>[];
  staffOptions: OvertimeFilterOption[];
  approverOptions: OvertimeFilterOption[];
  filters: OvertimeListFilters;
  onExport: () => Promise<{
    success: boolean;
    message?: string;
    data?: Record<string, unknown>[];
  }>;
};

export default function SectionNightOtList({
  records,
  totalRecords,
  page,
  columns,
  staffOptions,
  approverOptions,
  filters,
  onExport
}: SectionNightOtListProps) {
  return (
    <div className="min-w-0 space-y-4">
      <Card className="rounded-lg border border-border shadow-sm">
        <CardHeader>
          <CardTitle className="text-lg font-semibold">Search forms</CardTitle>
          <CardDescription>
            Filter night OT by date, staff, approver, and status.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense
            fallback={
              <div className="h-10 text-sm text-muted-foreground">
                Loading filters...
              </div>
            }
          >
            <NightOtFilterSection
              staffOptions={staffOptions}
              approverOptions={approverOptions}
              staffId={filters.staffId}
              approverId={filters.approverId}
              fromDate={filters.fromDate}
              toDate={filters.toDate}
              status={filters.status}
            />
          </Suspense>
        </CardContent>
      </Card>
      <CommonDataTable
        heading="Night OT Register"
        subHeading="Hours shown here were copied from the roster night OT allocation."
        columns={columns}
        data={records}
        rowCount={totalRecords}
        page={page}
        showPagination={true}
        toolbarRight={
          <DataTableExportFeature
            showColumnToggle
            showPrintButton
            serverData={onExport}
            columns={[
              'ID',
              'Staff Code',
              'Staff',
              'Shift date',
              'Duty',
              'Hours',
              'Status',
              'Approver',
              'Comment'
            ]}
            keys={[
              'formNumber',
              'staffCode',
              'staffName',
              'shiftDate',
              'shiftLabel',
              'hours',
              'status',
              'approverName',
              'comment'
            ]}
            title="Night OT Register"
            fileName="night-ot"
          />
        }
      />
    </div>
  );
}
