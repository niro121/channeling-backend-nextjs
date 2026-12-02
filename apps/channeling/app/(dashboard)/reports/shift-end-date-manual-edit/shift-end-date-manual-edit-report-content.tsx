'use client';

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { ReportTemplate } from '@/app/(dashboard)/report-template';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ReportUserSelect } from '@/components/common/user-select';
import { DateTimeRangePicker } from '@/components/common/date-time-range-picker';
import { Combobox } from '@/components/common/combobox';
import { withAllBranchesOptions } from '@/lib/report-branch-options';
import { formatReportRangeLabel } from '@/lib/format-report-range-label';
import Loading from '@/app/(dashboard)/loading';
import {
  exportShiftEndDateManualEditReportData,
  getShiftEndDateManualEditReportData,
} from '@/app/actions/reports/shift-end-date-manual-edit.report.action';
import type {
  ShiftEndDateManualEditReportExportRow,
  ShiftEndDateManualEditReportQuery,
  ShiftEndDateManualEditReportRow,
} from '@/types/reports/shift-end-date-manual-edit';
import { ShiftEndDateManualEditColumns } from './columns';

type Props = {
  userOptions: Array<{ id: string; name: string }>;
  locationOptions: Array<{ id: string; name: string }>;
  currentUserName: string;
};

/** Default from = today 00:00, to = today 23:59 in YYYY-MM-DDTHH:mm. */
function getDefaultDateTimeRange(): { fromDateTime: string; toDateTime: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return { fromDateTime: `${y}-${m}-${d}T00:00`, toDateTime: `${y}-${m}-${d}T23:59` };
}

function periodFilterLabel(fromDateTime?: string, toDateTime?: string): string {
  const from = (fromDateTime ?? '').trim();
  const to = (toDateTime ?? '').trim();
  if (from && to) return formatReportRangeLabel(from, to);
  if (!from && !to) return 'All dates';
  return `${from || '—'} to ${to || '—'}`;
}

function changeTypeFilterLabel(changeType: string): string {
  if (changeType === 'extended') return 'Extended';
  if (changeType === 'shortened') return 'Shortened';
  return 'All';
}

function ContentInner({ userOptions, locationOptions, currentUserName }: Props) {
  const searchParams = useSearchParams();
  const defaultRange = getDefaultDateTimeRange();
  const branchOptions = React.useMemo(
    () => withAllBranchesOptions(locationOptions),
    [locationOptions]
  );

  const buildQuery = (): ShiftEndDateManualEditReportQuery => ({
    editedByUserId: searchParams.get('editedByUserId') ?? '__all__',
    cashierUserId: searchParams.get('cashierUserId') ?? '__all__',
    locationId: searchParams.get('locationId') ?? '__all__',
    changeType: searchParams.get('changeType') ?? '__all__',
    fromDateTime: searchParams.get('fromDateTime') ?? defaultRange.fromDateTime,
    toDateTime: searchParams.get('toDateTime') ?? defaultRange.toDateTime,
  });

  return (
    <>
      <style>{`
        @media print {
          .shift-end-date-manual-edit-report-root,
          .shift-end-date-manual-edit-report-root.rpt-template-root {
            width: 100% !important;
            max-width: none !important;
            margin: 0 !important;
            padding: 0 !important;
            color: #000 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .shift-end-date-manual-edit-report-root .rpt-template-card,
          .shift-end-date-manual-edit-report-root .rpt-template-card > div,
          .shift-end-date-manual-edit-report-root .rpt-print-root,
          .shift-end-date-manual-edit-report-root .rpt-print-header,
          .shift-end-date-manual-edit-report-root .rpt-print-summary,
          .shift-end-date-manual-edit-report-root .rpt-print-body {
            width: 100% !important;
            max-width: none !important;
            margin-left: 0 !important;
            margin-right: 0 !important;
            padding-left: 0 !important;
            padding-right: 0 !important;
            box-sizing: border-box !important;
          }
          .shift-end-date-manual-edit-report-root .rpt-print-root table {
            width: 100% !important;
            max-width: none !important;
            table-layout: fixed !important;
            border-collapse: collapse !important;
          }
        }
      `}</style>
      <ReportTemplate<ShiftEndDateManualEditReportRow, ShiftEndDateManualEditReportExportRow>
        title="Shift End Date Manual Edit"
        description="Audit trail of manual shift end date/time changes (old → new, reason, editor, cashier)."
        filterButtonLabel="Search"
        showBackButton={false}
        printPageSize="A4 portrait"
        exportOrientation="portrait"
        printPageMargins="7mm 5mm 18mm"
        pdfPageMarginMm={5}
        containerClassName="w-full py-2 space-y-3 shift-end-date-manual-edit-report-root"
        generationDetails={{
          generatedBy: currentUserName,
          formatFilters: (values) => {
            const editedByUserId = values.editedByUserId ?? '__all__';
            const cashierUserId = values.cashierUserId ?? '__all__';
            const locationId = values.locationId ?? '__all__';
            const changeType = values.changeType ?? '__all__';

            const editedByLabel =
              editedByUserId === '__all__'
                ? 'All Users'
                : userOptions.find((u) => u.id === editedByUserId)?.name ?? editedByUserId;
            const cashierLabel =
              cashierUserId === '__all__'
                ? 'All Cashiers'
                : userOptions.find((u) => u.id === cashierUserId)?.name ?? cashierUserId;
            const locationLabel =
              locationId === '__all__'
                ? 'All Branches'
                : locationOptions.find((l) => l.id === locationId)?.name ?? locationId;

            return (
              <>
                <div>Range: {periodFilterLabel(values.fromDateTime, values.toDateTime)}</div>
                <div>
                  Edited by: {editedByLabel} | Cashier: {cashierLabel}
                </div>
                <div>
                  Branch: {locationLabel} | Change: {changeTypeFilterLabel(changeType)}
                </div>
              </>
            );
          },
        }}
        initialFilterValues={{
          ...getDefaultDateTimeRange(),
          editedByUserId: '__all__',
          cashierUserId: '__all__',
          locationId: '__all__',
          changeType: '__all__',
        }}
        filterContent={({ values, setValue }) => (
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex-shrink-0">
              <DateTimeRangePicker
                label="Date & time range"
                from={values.fromDateTime}
                to={values.toDateTime}
                onChange={({ from, to }) => {
                  setValue('fromDateTime', from ?? '');
                  setValue('toDateTime', to ?? '');
                }}
              />
            </div>

            <ReportUserSelect
              userOptions={userOptions}
              value={values.editedByUserId ?? '__all__'}
              onChange={(v) => setValue('editedByUserId', v)}
              label="Edited by"
              widthClassName="w-[240px]"
            />

            <ReportUserSelect
              userOptions={userOptions}
              value={values.cashierUserId ?? '__all__'}
              onChange={(v) => setValue('cashierUserId', v)}
              label="Cashier"
              widthClassName="w-[240px]"
            />

            <div className="flex-shrink-0">
              <Combobox
                label="Branch"
                options={branchOptions}
                value={values.locationId ?? '__all__'}
                defaultValue="__all__"
                clearable
                onChange={(v) => setValue('locationId', v)}
              />
            </div>

            <div className="flex-shrink-0">
              <label className="mb-2 block text-sm font-semibold">Change type</label>
              <Select
                value={values.changeType ?? '__all__'}
                onValueChange={(v) => setValue('changeType', v)}
              >
                <SelectTrigger className="w-[180px]">
                  <SelectValue placeholder="All" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">All</SelectItem>
                  <SelectItem value="extended">Extended</SelectItem>
                  <SelectItem value="shortened">Shortened</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
        fetchData={async (params) => {
          const query: ShiftEndDateManualEditReportQuery = {
            editedByUserId: params.get('editedByUserId') ?? '__all__',
            cashierUserId: params.get('cashierUserId') ?? '__all__',
            locationId: params.get('locationId') ?? '__all__',
            changeType: params.get('changeType') ?? '__all__',
            fromDateTime: params.get('fromDateTime') ?? defaultRange.fromDateTime,
            toDateTime: params.get('toDateTime') ?? defaultRange.toDateTime,
          };
          return getShiftEndDateManualEditReportData(query);
        }}
        exportData={async () => exportShiftEndDateManualEditReportData(buildQuery())}
        columns={ShiftEndDateManualEditColumns}
        exportColumns={[
          'No.',
          'Date & Time',
          'Shift ID',
          'Cashier',
          'Location',
          'Shift Start',
          'Old End',
          'New End',
          'Duration Change',
          'Change',
          'Status at Edit',
          'Edited by',
          'Reason',
          'IP Address',
        ]}
        exportKeys={
          [
            'no',
            'dateTime',
            'shiftId',
            'cashier',
            'location',
            'shiftStart',
            'oldEnd',
            'newEnd',
            'durationChange',
            'changeType',
            'shiftStatus',
            'editedBy',
            'reason',
            'ipAddress',
          ] as (keyof ShiftEndDateManualEditReportExportRow)[]
        }
        exportTitle="Shift End Date Manual Edit"
        exportFileName="shift-end-date-manual-edit"
        getRowId={(row) => row.id}
        skipFetchWhenNoParams={true}
        initialEmptyMessage="No shift end date edits found. Select filters and click Search."
        emptyMessage="No shift end date edits found for the selected filters."
      />
    </>
  );
}

export default function ShiftEndDateManualEditReportContent(props: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <ContentInner {...props} />
    </Suspense>
  );
}
