'use client';

import { Suspense } from 'react';
import { format } from 'date-fns';
import {
  Combobox,
  CustomDatePickerField,
  Label,
  Selector
} from '@archmage/ui';
import { FilterWrapper } from '@/app/(dashboard)/filter-wrapper';
import type { RfidAttendanceDashboard } from '@/types/attendance';

type SectionFiltersProps = {
  dashboard: RfidAttendanceDashboard;
  initial: {
    department?: string;
    location?: string;
    date?: string;
    shiftTypeId?: string;
    staffId?: string;
  };
};

function parseLocalDate(iso?: string): Date | null {
  if (!iso?.trim()) return null;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function toLocalDateIso(value?: Date | null): string | undefined {
  if (!value) return undefined;
  return format(value, 'yyyy-MM-dd');
}

function SectionFiltersInner({ dashboard, initial }: SectionFiltersProps) {
  const initialValues = {
    department: initial.department ?? '',
    location: initial.location ?? '',
    date: initial.date ?? dashboard.date,
    shiftTypeId: initial.shiftTypeId ?? '__all__',
    staffId: initial.staffId ?? ''
  };

  return (
    <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        Filters
      </h2>
      <FilterWrapper
        key={[
          initialValues.department,
          initialValues.location,
          initialValues.date,
          initialValues.shiftTypeId,
          initialValues.staffId
        ].join('|')}
        initialValues={initialValues}
        buttonLabel="Apply Filters"
        showClearButton
        searchButton={{
          variant: 'default',
          className: 'h-10 w-full gap-2'
        }}
      >
        {({ values, setValue }) => (
          <div className="flex w-full flex-col gap-3">
            <div className="space-y-2">
              <Label className="text-xs uppercase text-muted-foreground">
                Select Department
              </Label>
              <Combobox
                label="Department"
                options={dashboard.filterOptions.departments}
                value={values.department ?? ''}
                defaultValue=""
                onChange={(v) => setValue('department', v)}
                clearable
                triggerClassName="w-full max-w-none"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs uppercase text-muted-foreground">
                Select Location
              </Label>
              <Combobox
                label="Location"
                options={dashboard.filterOptions.locations}
                value={values.location ?? ''}
                defaultValue=""
                onChange={(v) => setValue('location', v)}
                clearable
                triggerClassName="w-full max-w-none"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs uppercase text-muted-foreground">
                Date
              </Label>
              <CustomDatePickerField
                id="rfidFilterDate"
                placeholder="Date"
                value={parseLocalDate(values.date)}
                onChange={(value) => setValue('date', toLocalDateIso(value))}
                onBlur={() => undefined}
                required={false}
                useFormikError={false}
                styleClasses={{
                  parentDiv: 'grid grid-cols-1 gap-2 items-start',
                  labelClassName: 'sr-only',
                  inputClassName: 'w-full'
                }}
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs uppercase text-muted-foreground">
                Select Shift
              </Label>
              <Selector
                label="All shifts"
                options={dashboard.filterOptions.shifts}
                value={values.shiftTypeId}
                defaultValue="__all__"
                onChange={(v) => setValue('shiftTypeId', v)}
                className={{ trigger: 'w-full max-w-none' }}
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs uppercase text-muted-foreground">
                Select Staff
              </Label>
              <Combobox
                label="Staff"
                options={dashboard.filterOptions.staff}
                value={values.staffId ?? ''}
                defaultValue=""
                onChange={(v) => setValue('staffId', v)}
                clearable
                triggerClassName="w-full max-w-none"
              />
            </div>
          </div>
        )}
      </FilterWrapper>
    </div>
  );
}

export default function SectionFilters(props: SectionFiltersProps) {
  return (
    <Suspense
      fallback={
        <div className="rounded-lg border border-border bg-muted/20 px-4 py-6 text-sm text-muted-foreground">
          Loading filters...
        </div>
      }
    >
      <SectionFiltersInner {...props} />
    </Suspense>
  );
}
