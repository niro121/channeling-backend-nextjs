'use client';

import { Combobox, DateRangePicker, Selector } from '@archmage/ui';
import { FilterWrapper } from '@/app/(dashboard)/filter-wrapper';
import {
  OVERTIME_HUB_KIND_FILTER_OPTIONS,
  OVERTIME_STATUS_FILTER_OPTIONS,
  type OvertimeFilterOption
} from '@/types/overtime';

type OvertimeHubFilterSectionProps = {
  staffOptions: OvertimeFilterOption[];
  status?: string;
  kind?: string;
  staffId?: string;
  fromDate?: string;
  toDate?: string;
};

const STATUS_OPTIONS = [
  { id: 'all', name: 'All statuses' },
  ...OVERTIME_STATUS_FILTER_OPTIONS
];

const KIND_OPTIONS = [
  { id: 'all', name: 'All form types' },
  ...OVERTIME_HUB_KIND_FILTER_OPTIONS
];

export default function OvertimeHubFilterSection({
  staffOptions,
  status,
  kind,
  staffId,
  fromDate,
  toDate
}: OvertimeHubFilterSectionProps) {
  const initialValues = {
    status: status ?? 'pending',
    kind: kind ?? 'all',
    staffId: staffId ?? '',
    fromDate,
    toDate
  };

  return (
    <FilterWrapper
      key={[
        initialValues.status,
        initialValues.kind,
        initialValues.staffId,
        initialValues.fromDate,
        initialValues.toDate
      ].join('|')}
      initialValues={initialValues}
      buttonLabel="Search"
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
          <Selector
            label="Status"
            options={STATUS_OPTIONS}
            value={values.status}
            defaultValue="pending"
            onChange={(value) => setValue('status', value)}
          />
          <Selector
            label="Form type"
            options={KIND_OPTIONS}
            value={values.kind}
            defaultValue="all"
            onChange={(value) => setValue('kind', value)}
          />
        </>
      )}
    </FilterWrapper>
  );
}
