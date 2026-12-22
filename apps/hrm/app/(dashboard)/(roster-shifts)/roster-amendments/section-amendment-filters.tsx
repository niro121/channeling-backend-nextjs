'use client';

import { Suspense } from 'react';
import { format } from 'date-fns';
import { Search } from 'lucide-react';
import {
  Combobox,
  CustomDatePickerField,
  Input,
  Label,
  Selector
} from '@archmage/ui';
import { FilterWrapper } from '@/app/(dashboard)/filter-wrapper';
import type { RosterFilterOption } from '@/types/roster';

export type AmendmentFilterValues = {
  amendmentNo: string;
  staffSearch: string;
  departmentId: string;
  unitId: string;
  designationId: string;
  staffGradeId: string;
  amendmentTypeId: string;
  fromDate: Date | null;
  toDate: Date | null;
  statusId: string;
  requestedById: string;
};

type SectionAmendmentFiltersProps = {
  initial?: Partial<AmendmentFilterValues>;
  departmentOptions: RosterFilterOption[];
  unitOptions: RosterFilterOption[];
  designationOptions: RosterFilterOption[];
  staffGradeOptions: RosterFilterOption[];
  typeOptions: RosterFilterOption[];
  statusOptions: RosterFilterOption[];
  requesterOptions: RosterFilterOption[];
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

function SectionAmendmentFiltersInner({
  initial = {},
  departmentOptions,
  unitOptions,
  designationOptions,
  staffGradeOptions,
  typeOptions,
  statusOptions,
  requesterOptions
}: SectionAmendmentFiltersProps) {
  const initialValues = {
    amendmentNo: initial.amendmentNo ?? '',
    staffSearch: initial.staffSearch ?? '',
    department: initial.departmentId ?? '',
    unit: initial.unitId ?? '',
    designation: initial.designationId ?? '',
    staffGrade: initial.staffGradeId ?? '',
    amendmentType: initial.amendmentTypeId ?? '',
    fromDate: toIso(initial.fromDate ?? null),
    toDate: toIso(initial.toDate ?? null),
    status: initial.statusId ?? '',
    requestedById: initial.requestedById ?? ''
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
              <Label
                htmlFor="amendment-no-search"
                className="text-xs uppercase text-muted-foreground"
              >
                Amendment No
              </Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="amendment-no-search"
                  className="pl-8"
                  placeholder="AMD-2026-..."
                  value={values.amendmentNo ?? ''}
                  onChange={(e) => setValue('amendmentNo', e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label
                htmlFor="amendment-staff-search"
                className="text-xs uppercase text-muted-foreground"
              >
                Staff
              </Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="amendment-staff-search"
                  className="pl-8"
                  placeholder="Search staff ID or name"
                  value={values.staffSearch ?? ''}
                  onChange={(e) => setValue('staffSearch', e.target.value)}
                />
              </div>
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
                Select Amendment Type
              </Label>
              <Selector
                label="All Types"
                options={typeOptions}
                value={values.amendmentType || '__all__'}
                defaultValue="__all__"
                onChange={(value) => setValue('amendmentType', value)}
                className={{ trigger: 'w-full font-normal' }}
              />
            </div>
            <CustomDatePickerField
              fromYear={2000}
              toYear={new Date().getFullYear() + 5}
              id="fromDate"
              placeholder="From Date"
              value={parseLocalDate(values.fromDate)}
              onChange={(value) => setValue('fromDate', toLocalDateIso(value))}
              onBlur={() => undefined}
              required={false}
              useFormikError={false}
              styleClasses={{
                parentDiv: 'grid grid-cols-1 gap-2 items-start',
                labelClassName: 'text-xs uppercase text-muted-foreground',
                inputClassName: 'w-full'
              }}
            />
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
                labelClassName: 'text-xs uppercase text-muted-foreground',
                inputClassName: 'w-full'
              }}
            />
            <div className="space-y-2">
              <Label className="text-xs uppercase text-muted-foreground">
                Select Approval Status
              </Label>
              <Selector
                label="All Statuses"
                options={statusOptions}
                value={values.status || '__all__'}
                defaultValue="__all__"
                onChange={(value) => setValue('status', value)}
                className={{ trigger: 'w-full font-normal' }}
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs uppercase text-muted-foreground">
                Select Requested By
              </Label>
              <Combobox
                label="Requested By"
                options={requesterOptions}
                value={values.requestedById ?? ''}
                defaultValue=""
                onChange={(value) => setValue('requestedById', value)}
                clearable
              />
            </div>
          </div>
        )}
      </FilterWrapper>
    </div>
  );
}

export default function SectionAmendmentFilters(
  props: SectionAmendmentFiltersProps
) {
  return (
    <Suspense
      fallback={
        <div className="rounded-lg border border-border bg-muted/20 px-4 py-6 text-sm text-muted-foreground">
          Loading filters...
        </div>
      }
    >
      <SectionAmendmentFiltersInner {...props} />
    </Suspense>
  );
}
