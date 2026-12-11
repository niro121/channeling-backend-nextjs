'use client';

import { Combobox, DateRangePicker, Label, Selector } from '@archmage/ui';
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

const fieldLabelClassName = 'text-xs uppercase text-muted-foreground';

export default function OvertimeHubFilterSection({
  staffOptions,
  status,
  kind,
  staffId,
  fromDate,
  toDate
}: OvertimeHubFilterSectionProps) {
  const initialValues = {
    status: status ?? 'all',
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
      searchButton={{
        variant: 'default',
        className: 'h-10 shrink-0 gap-2'
      }}
    >
      {({ values, setValue }) => (
        <>
          <div className="flex flex-col gap-1">
            <Label className={fieldLabelClassName}>Date range</Label>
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
            <Label className={fieldLabelClassName}>Staff</Label>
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
            <Label className={fieldLabelClassName}>Status</Label>
            <Selector
              label="All statuses"
              options={STATUS_OPTIONS}
              value={values.status}
              defaultValue="all"
              showDefaultOption={false}
              onChange={(value) => setValue('status', value)}
            />
          </div>
          <div className="space-y-2">
            <Label className={fieldLabelClassName}>Form type</Label>
            <Selector
              label="All form types"
              options={KIND_OPTIONS}
              value={values.kind}
              defaultValue="all"
              showDefaultOption={false}
              onChange={(value) => setValue('kind', value)}
            />
          </div>
        </>
      )}
    </FilterWrapper>
  );
}
