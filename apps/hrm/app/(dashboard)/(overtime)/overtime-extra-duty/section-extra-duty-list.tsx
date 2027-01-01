import { Suspense } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@archmage/ui';
import {
  CommonDataTable,
  DataTableExportFeature
} from '@/components/common/common-data-table';
import ExtraDutyFilterSection from './filter-section';
import type {
  ExtraDutyRecord,
  OvertimeFilterOption,
  OvertimeListFilters
} from '@/types/overtime';

type SectionExtraDutyListProps = {
  records: ExtraDutyRecord[];
  totalRecords: number;
  page?: string;
  columns: ColumnDef<ExtraDutyRecord>[];
  staffOptions: OvertimeFilterOption[];
  approverOptions: OvertimeFilterOption[];
  filters: OvertimeListFilters;
  onExport: () => Promise<{
    success: boolean;
    message?: string;
    data?: Record<string, unknown>[];
  }>;
};

export default function SectionExtraDutyList({
  records,
  totalRecords,
  page,
  columns,
  staffOptions,
  approverOptions,
  filters,
  onExport
}: SectionExtraDutyListProps) {
  return (
    <div className="min-w-0 space-y-4">
      <Card className="rounded-lg border border-border shadow-sm">
        <CardHeader>
          <CardTitle className="text-lg font-semibold">Search forms</CardTitle>
          <CardDescription>
            Filter extra duty OT by date, staff, approver, and status.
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
            <ExtraDutyFilterSection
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
        heading="Extra Duty OT Register"
        subHeading="Hours shown here were copied from the roster extra duty."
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
            title="Extra Duty OT Register"
            fileName="extra-duty-ot"
          />
        }
      />
    </div>
  );
}
