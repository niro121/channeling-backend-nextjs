'use client';

import { Suspense } from 'react';
import { Search } from 'lucide-react';
import {
  Combobox,
  DateRangePicker,
  Input,
  Label
} from '@archmage/ui';
import { FilterWrapper } from '@/app/(dashboard)/filter-wrapper';
import type { RosterFilterOption } from '@/types/roster';

export type RosterFilterValues = {
  departmentId: string;
  unitId: string;
  rosterId: string;
  designationId: string;
  staffGradeId: string;
  fromDate: string;
  toDate: string;
  staffSearch: string;
};

type SectionRosterFiltersProps = {
  initial?: Partial<RosterFilterValues>;
  departmentOptions: RosterFilterOption[];
  unitOptions: RosterFilterOption[];
  rosterOptions: RosterFilterOption[];
  designationOptions: RosterFilterOption[];
  staffGradeOptions: RosterFilterOption[];
};

function SectionRosterFiltersInner({
  initial = {},
  departmentOptions,
  unitOptions,
  rosterOptions,
  designationOptions,
  staffGradeOptions
}: SectionRosterFiltersProps) {
  const initialValues = {
    department: initial.departmentId ?? '',
    unit: initial.unitId ?? '',
    roster: initial.rosterId ?? '',
    designation: initial.designationId ?? '',
    staffGrade: initial.staffGradeId ?? '',
    fromDate: initial.fromDate ?? '',
    toDate: initial.toDate ?? '',
    search: initial.staffSearch ?? ''
  };

  return (
    <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        Search & Filters
      </h2>
      <div className="space-y-3">
        <FilterWrapper
          key={Object.values(initialValues).join('|')}
          initialValues={initialValues}
          buttonLabel="Load Roster"
          showClearButton
          preserveQueryKeys={['limit']}
          searchButton={{
            variant: 'default',
            className: 'h-10 shrink-0 gap-2'
          }}
        >
          {({ values, setValue }) => (
            <div className="flex w-full flex-wrap items-end gap-3">
              <div className="space-y-2">
                <Label className="text-xs uppercase text-muted-foreground">
                  Select Department
                </Label>
                <Combobox
                  label="Department"
                  options={departmentOptions}
                  value={values.department ?? ''}
                  defaultValue=""
                  onChange={(value) => setValue('department', value)}
                  clearable
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs uppercase text-muted-foreground">
                  Select Unit / Room
                </Label>
                <Combobox
                  label="Unit / Room"
                  options={unitOptions}
                  value={values.unit ?? ''}
                  defaultValue=""
                  onChange={(value) => setValue('unit', value)}
                  clearable
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs uppercase text-muted-foreground">
                  Select Roster
                </Label>
                <Combobox
                  label="Roster"
                  options={rosterOptions}
                  value={values.roster ?? ''}
                  defaultValue=""
                  onChange={(value) => setValue('roster', value)}
                  clearable
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs uppercase text-muted-foreground">
                  Select Designation
                </Label>
                <Combobox
                  label="Designation"
                  options={designationOptions}
                  value={values.designation ?? ''}
                  defaultValue=""
                  onChange={(value) => setValue('designation', value)}
                  clearable
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs uppercase text-muted-foreground">
                  Select Staff Grade
                </Label>
                <Combobox
                  label="Staff Grade"
                  options={staffGradeOptions}
                  value={values.staffGrade ?? ''}
                  defaultValue=""
                  onChange={(value) => setValue('staffGrade', value)}
                  clearable
                />
              </div>
              <div className="flex flex-col">
                <Label className="text-xs uppercase text-muted-foreground">
                  Date Range
                </Label>
                <DateRangePicker
                  from={values.fromDate || undefined}
                  to={values.toDate || undefined}
                  onChange={({ from, to }) => {
                    setValue('fromDate', from ?? undefined);
                    setValue('toDate', to ?? undefined);
                  }}
                />
              </div>
              <div className="min-w-[16rem] flex-1 space-y-2">
                <Label
                  htmlFor="roster-staff-search"
                  className="text-xs uppercase text-muted-foreground"
                >
                  Staff Search
                </Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="roster-staff-search"
                    className="pl-8"
                    placeholder="Search staff ID or name"
                    value={values.search ?? ''}
                    onChange={(e) => setValue('search', e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}
        </FilterWrapper>
      </div>
    </div>
  );
}

export default function SectionRosterFilters(props: SectionRosterFiltersProps) {
  return (
    <Suspense
      fallback={
        <div className="rounded-lg border border-border bg-muted/20 px-4 py-6 text-sm text-muted-foreground">
          Loading filters...
        </div>
      }
    >
      <SectionRosterFiltersInner {...props} />
    </Suspense>
  );
}
