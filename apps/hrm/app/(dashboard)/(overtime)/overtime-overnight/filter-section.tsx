'use client';

import { Combobox, DateRangePicker, Label, Selector } from '@archmage/ui';
import { FilterWrapper } from '@/app/(dashboard)/filter-wrapper';
import {
  OVERTIME_STATUS_FILTER_OPTIONS,
  type OvertimeFilterOption,
  type OvertimeListFilters
} from '@/types/overtime';

type OvernightOtFilterSectionProps = OvertimeListFilters & {
  staffOptions: OvertimeFilterOption[];
  approverOptions: OvertimeFilterOption[];
};

const STATUS_OPTIONS = [
  { id: 'all', name: 'All statuses' },
  ...OVERTIME_STATUS_FILTER_OPTIONS
];

export default function OvernightOtFilterSection({
  staffOptions,
  approverOptions,
  staffId,
  approverId,
  fromDate,
  toDate,
  status
}: OvernightOtFilterSectionProps) {
  const initialValues = {
    staffId: staffId ?? '',
    approverId: approverId ?? '',
    fromDate,
    toDate,
    status: status ?? 'all'
  };

  return (
    <FilterWrapper
      key={[
        initialValues.staffId,
        initialValues.approverId,
        initialValues.fromDate,
        initialValues.toDate,
        initialValues.status
      ].join('|')}
      initialValues={initialValues}
      buttonLabel="Search"
      showClearButton
    >
      {({ values, setValue }) => (
        <>
          <div className="flex flex-col gap-1">
            <Label className="text-xs uppercase text-muted-foreground">
              Shift date range
            </Label>
            <DateRangePicker
              from={values.fromDate}
              to={values.toDate}
              onChange={({ from, to }) => {
                setValue('fromDate', from);
                setValue('toDate', to);
              }}
            />
          </div>
          <div className="space-y-2">
            <Label className="text-xs uppercase text-muted-foreground">
              Staff
            </Label>
            <Combobox
              label="Staff"
              options={staffOptions}
              value={values.staffId ?? ''}
              defaultValue=""
              onChange={(value) => setValue('staffId', value)}
              clearable
            />
          </div>
          <div className="space-y-2">
            <Label className="text-xs uppercase text-muted-foreground">
              Approver
            </Label>
            <Combobox
              label="Approver"
              options={approverOptions}
              value={values.approverId ?? ''}
              defaultValue=""
              onChange={(value) => setValue('approverId', value)}
              clearable
            />
          </div>
          <div className="space-y-2">
            <Label className="text-xs uppercase text-muted-foreground">
              Status
            </Label>
            <Selector
              label="All statuses"
              options={STATUS_OPTIONS}
              value={values.status}
              defaultValue="all"
              showDefaultOption={false}
              onChange={(value) => setValue('status', value)}
            />
          </div>
        </>
      )}
    </FilterWrapper>
  );
}
