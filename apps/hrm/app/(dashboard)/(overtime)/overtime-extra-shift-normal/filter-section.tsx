'use client';

import { Combobox, DateRangePicker, Selector } from '@archmage/ui';
import { FilterWrapper } from '@/app/(dashboard)/filter-wrapper';
import {
  OVERTIME_STATUS_FILTER_OPTIONS,
  type OvertimeFilterOption,
  type OvertimeListFilters
} from '@/types/overtime';

type ExtraShiftNormalFilterSectionProps = OvertimeListFilters & {
  staffOptions: OvertimeFilterOption[];
  approverOptions: OvertimeFilterOption[];
};

const STATUS_OPTIONS = [
  { id: 'all', name: 'All statuses' },
  ...OVERTIME_STATUS_FILTER_OPTIONS
];

export default function ExtraShiftNormalFilterSection({
  staffOptions,
  approverOptions,
  staffId,
  approverId,
  fromDate,
  toDate,
  status
}: ExtraShiftNormalFilterSectionProps) {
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
      buttonLabel="Search Shift Date"
      showClearButton
    >
      {({ values, setValue }) => (
        <>
          <DateRangePicker
            from={values.fromDate}
            to={values.toDate}
            onChange={({ from, to }) => {
              setValue('fromDate', from);
              setValue('toDate', to);
            }}
          />
          <Combobox
            label="Staff"
            options={staffOptions}
            value={values.staffId ?? ''}
            defaultValue=""
            onChange={(value) => setValue('staffId', value)}
            clearable
          />
          <Combobox
            label="Approved Person"
            options={approverOptions}
            value={values.approverId ?? ''}
            defaultValue=""
            onChange={(value) => setValue('approverId', value)}
            clearable
          />
          <Selector
            label="Status"
            options={STATUS_OPTIONS}
            value={values.status}
            defaultValue="all"
            onChange={(value) => setValue('status', value)}
          />
        </>
      )}
    </FilterWrapper>
  );
}
