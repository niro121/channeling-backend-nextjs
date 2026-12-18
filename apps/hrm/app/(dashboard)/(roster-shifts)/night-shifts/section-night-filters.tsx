'use client';

import { Suspense } from 'react';
import { format } from 'date-fns';
import { Search } from 'lucide-react';
import {
  Combobox,
  CustomDatePickerField,
  Input,
  Label
} from '@archmage/ui';
import { FilterWrapper } from '@/app/(dashboard)/filter-wrapper';
import type { RosterFilterOption } from '@/types/roster';

export type NightFilterValues = {
  fromDate: Date | null;
  toDate: Date | null;
  departmentId: string;
  unitId: string;
  designationId: string;
  staffGradeId: string;
  shiftTypeId: string;
  staffSearch: string;
  statusId: string;
};

type SectionNightFiltersProps = {
  initial?: Partial<NightFilterValues>;
  departmentOptions: RosterFilterOption[];
  unitOptions: RosterFilterOption[];
  designationOptions: RosterFilterOption[];
  staffGradeOptions: RosterFilterOption[];
  shiftTypeOptions: RosterFilterOption[];
  statusOptions: RosterFilterOption[];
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

function toIso(value?: Date | null): string {
  return value ? format(value, 'yyyy-MM-dd') : '';
}

function SectionNightFiltersInner({
  initial = {},
  departmentOptions,
  unitOptions,
  designationOptions,
  staffGradeOptions,
  shiftTypeOptions,
  statusOptions
}: SectionNightFiltersProps) {
  const initialValues = {
    fromDate: toIso(initial.fromDate ?? null),
    toDate: toIso(initial.toDate ?? null),
    department: initial.departmentId ?? '',
    unit: initial.unitId ?? '',
    designation: initial.designationId ?? '',
    staffGrade: initial.staffGradeId ?? '',
    shiftTypeId: initial.shiftTypeId ?? '',
    staffSearch: initial.staffSearch ?? '',
    status: initial.statusId ?? ''
  };

  return (
    <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        Search & Filters
      </h2>
      <FilterWrapper
        key={Object.values(initialValues).join('|')}
        initialValues={initialValues}
        buttonLabel="Search"
        showClearButton
        preserveQueryKeys={['limit']}
        searchButton={{
          variant: 'default',
          className: 'h-10 shrink-0 gap-2'
        }}
      >
        {({ values, setValue }) => (
          <div className="grid w-full gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            <div className="space-y-2">
              <Label className="text-xs uppercase text-muted-foreground">
                From Date
              </Label>
              <CustomDatePickerField
                fromYear={2000}
                toYear={new Date().getFullYear() + 5}
                id="fromDate"
                placeholder="From Date"
                value={parseLocalDate(values.fromDate)}
                onChange={(value) =>
                  setValue('fromDate', toLocalDateIso(value))
                }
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
                To Date
              </Label>
              <CustomDatePickerField
                fromYear={2000}
                toYear={new Date().getFullYear() + 5}
                id="toDate"
                placeholder="To Date"
                value={parseLocalDate(values.toDate)}
                onChange={(value) => setValue('toDate', toLocalDateIso(value))}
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
                Select Unit
              </Label>
              <Combobox
                label="Unit"
                options={unitOptions}
                value={values.unit ?? ''}
                defaultValue=""
                onChange={(value) => setValue('unit', value)}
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
            <div className="space-y-2">
              <Label className="text-xs uppercase text-muted-foreground">
                Select Shift Type
              </Label>
              <Combobox
                label="Shift Type"
                options={shiftTypeOptions}
                value={values.shiftTypeId ?? ''}
                defaultValue=""
                onChange={(value) => setValue('shiftTypeId', value)}
                clearable
              />
            </div>
            <div className="space-y-2">
              <Label
                htmlFor="night-staff-search"
                className="text-xs uppercase text-muted-foreground"
              >
                Staff Search
              </Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="night-staff-search"
                  className="pl-8"
                  placeholder="Search staff ID or name"
                  value={values.staffSearch ?? ''}
                  onChange={(e) => setValue('staffSearch', e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-xs uppercase text-muted-foreground">
                Select Approval Status
              </Label>
              <Combobox
                label="Approval Status"
                options={statusOptions}
                value={values.status ?? ''}
                defaultValue=""
                onChange={(value) => setValue('status', value)}
                clearable
              />
            </div>
          </div>
        )}
      </FilterWrapper>
    </div>
  );
}

export default function SectionNightFilters(props: SectionNightFiltersProps) {
  return (
    <Suspense
      fallback={
        <div className="rounded-lg border border-border bg-muted/20 px-4 py-6 text-sm text-muted-foreground">
          Loading filters...
        </div>
      }
    >
      <SectionNightFiltersInner {...props} />
    </Suspense>
  );
}
