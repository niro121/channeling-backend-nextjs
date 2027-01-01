'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  addDays,
  endOfMonth,
  format,
  parseISO,
  startOfMonth,
  startOfWeek
} from 'date-fns';
import { useToast } from '@archmage/ui';
import { getShiftRosterExportAction } from '@/app/actions/roster-actions/shift-roster.actions';
import type {
  DutyRosterFormOptions,
  LoadRosterParams,
  LoadRosterResult,
  RosterStaffRow,
  ShiftRosterExportScope
} from '@/types/roster';
import DialogExportScope from './dialog-export-scope';
import SectionRosterFilters, {
  type RosterFilterValues
} from './section-roster-filters';
import SectionRosterGrid from './section-roster-grid';
import SectionRosterInstructions from './section-roster-instructions';
import SectionRosterSummary from './section-roster-summary';
import SheetAllocateShifts from './sheet-allocate-shifts';
import SheetDutyDetails from './sheet-duty-details';
import SheetExtraDutyForm from './sheet-extra-duty-form';
import SheetFillRow from './sheet-fill-row';
import SheetRosterAllocationForm from './sheet-roster-allocation-form';
import SheetRosterAllocationHistory from './sheet-roster-allocation-history';
import SheetRosterStaffView from './sheet-roster-staff-view';
import {
  ShiftRosterUiProvider,
  useShiftRosterUi
} from './shift-roster-ui-context';

const STAFF_META_STORAGE_KEY = 'shift-roster:staff-details';

type ShiftRosterWorkspaceProps = {
  data: LoadRosterResult;
  initialFilters: LoadRosterParams;
  formOptions: DutyRosterFormOptions;
};

type ExportBundleResult = {
  success: boolean;
  cancelled?: boolean;
  message?: string;
  rows: RosterStaffRow[];
  dayIsos: string[];
  weekLabel: string;
};

function emptyFilters(
  data: LoadRosterResult,
  initialFilters?: LoadRosterParams
): RosterFilterValues {
  return {
    departmentId: initialFilters?.department ?? '',
    unitId: initialFilters?.unit ?? '',
    rosterId: initialFilters?.roster ?? '',
    designationId: initialFilters?.designation ?? '',
    staffGradeId: initialFilters?.staffGrade ?? '',
    fromDate: initialFilters?.fromDate ?? data.dayIsos[0] ?? '',
    toDate:
      initialFilters?.toDate ??
      data.dayIsos[data.dayIsos.length - 1] ??
      '',
    staffSearch: initialFilters?.search ?? ''
  };
}

function toWeekRange(anchorIso: string): { fromDate: string; toDate: string } {
  const anchor = parseISO(anchorIso || format(new Date(), 'yyyy-MM-dd'));
  const weekStart = startOfWeek(anchor, { weekStartsOn: 0 });
  return {
    fromDate: format(weekStart, 'yyyy-MM-dd'),
    toDate: format(addDays(weekStart, 6), 'yyyy-MM-dd')
  };
}

function toMonthRange(anchorIso: string): { fromDate: string; toDate: string } {
  const anchor = parseISO(anchorIso || format(new Date(), 'yyyy-MM-dd'));
  return {
    fromDate: format(startOfMonth(anchor), 'yyyy-MM-dd'),
    toDate: format(endOfMonth(anchor), 'yyyy-MM-dd')
  };
}

function ShiftRosterWorkspaceInner({
  data,
  initialFilters,
  formOptions
}: ShiftRosterWorkspaceProps) {
  const { toast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    formTarget,
    historyRow,
    viewRow,
    closeFormSheet,
    closeHistorySheet,
    closeViewSheet
  } = useShiftRosterUi();
  // Staff details: the saved choice wins; otherwise on for a week and off for a month.
  // The saved value is read after mount so the first render matches the server.
  const [staffMetaStored, setStaffMetaStored] = useState<boolean | null>(null);
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STAFF_META_STORAGE_KEY);
      if (stored === 'on') setStaffMetaStored(true);
      else if (stored === 'off') setStaffMetaStored(false);
    } catch {
      // Storage can be unavailable (private mode); keep the default.
    }
  }, []);
  const [exportScopeOpen, setExportScopeOpen] = useState(false);
  const [exportScopeChoice, setExportScopeChoice] =
    useState<ShiftRosterExportScope>('500');
  const exportScopeResolverRef = useRef<
    ((value: ShiftRosterExportScope | null) => void) | null
  >(null);

  const filters = emptyFilters(data, initialFilters);
  const viewMode: 'weekly' | 'monthly' =
    data.dayIsos.length > 7 ? 'monthly' : 'weekly';
  const staffMetaVisible = staffMetaStored ?? viewMode === 'weekly';
  const changeStaffMeta = (visible: boolean) => {
    setStaffMetaStored(visible);
    try {
      window.localStorage.setItem(
        STAFF_META_STORAGE_KEY,
        visible ? 'on' : 'off'
      );
    } catch {
      // Not persisted; the choice still applies to this visit.
    }
  };

  const exportParams = useMemo<LoadRosterParams>(
    () => ({
      department: filters.departmentId || undefined,
      unit: filters.unitId || undefined,
      roster: filters.rosterId || undefined,
      designation: filters.designationId || undefined,
      staffGrade: filters.staffGradeId || undefined,
      fromDate: filters.fromDate,
      toDate: filters.toDate,
      search: filters.staffSearch || undefined
    }),
    [filters]
  );

  const pushDateRange = (fromDate: string, toDate: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('fromDate', fromDate);
    params.set('toDate', toDate);
    params.delete('page');
    router.push(`/shift-roster?${params.toString()}`);
  };

  const handleViewModeChange = (mode: 'weekly' | 'monthly') => {
    const anchor =
      filters.fromDate || data.dayIsos[0] || format(new Date(), 'yyyy-MM-dd');
    if (mode === 'monthly') {
      const range = toMonthRange(anchor);
      if (
        range.fromDate === filters.fromDate &&
        range.toDate === filters.toDate
      ) {
        return;
      }
      pushDateRange(range.fromDate, range.toDate);
      return;
    }
    const range = toWeekRange(anchor);
    if (
      range.fromDate === filters.fromDate &&
      range.toDate === filters.toDate
    ) {
      return;
    }
    pushDateRange(range.fromDate, range.toDate);
  };

  const resolveExportScope = (value: ShiftRosterExportScope | null) => {
    const resolve = exportScopeResolverRef.current;
    exportScopeResolverRef.current = null;
    setExportScopeOpen(false);
    resolve?.(value);
  };

  const askExportScope = () =>
    new Promise<ShiftRosterExportScope | null>((resolve) => {
      exportScopeResolverRef.current = resolve;
      setExportScopeChoice('500');
      setExportScopeOpen(true);
    });

  const loadExportBundle = async (): Promise<ExportBundleResult> => {
    const scope = await askExportScope();
    if (!scope) {
      return {
        success: false,
        cancelled: true,
        rows: [],
        dayIsos: [],
        weekLabel: ''
      };
    }

    const result = await getShiftRosterExportAction({
      ...exportParams,
      exportScope: scope
    });
    if (!result.success || !result.data) {
      return {
        success: false,
        message: result.message ?? 'Failed to load roster for export.',
        rows: [],
        dayIsos: [],
        weekLabel: ''
      };
    }
    if (result.limited) {
      toast({
        title: 'Export limited',
        description:
          result.message ??
          `Showing first ${result.data.rows.length} of ${result.totalRecords} staff.`
      });
    }
    return {
      success: true,
      rows: result.data.rows,
      dayIsos: result.data.dayIsos,
      weekLabel: result.data.weekLabel
    };
  };

  return (
    <div className="space-y-6">
      <SectionRosterSummary
        summary={data.summary}
        weekRangeShort={data.weekRangeShort}
      />

      <SectionRosterInstructions />

      <SectionRosterFilters
        initial={filters}
        departmentOptions={data.filterOptions.departments}
        unitOptions={data.filterOptions.units}
        rosterOptions={data.filterOptions.rosters}
        designationOptions={data.filterOptions.designations}
        staffGradeOptions={data.filterOptions.staffGrades}
      />

      <SectionRosterGrid
        weekLabel={data.weekLabel}
        dayIsos={data.dayIsos}
        rows={data.rows}
        totalRecords={data.totalRecords}
        staffMetaVisible={staffMetaVisible}
        onStaffMetaChange={changeStaffMeta}
        conflicts={data.summary.conflicts}
        shiftTypes={data.shiftTypes}
        periodAudit={data.periodAudit}
        holidayByDay={data.holidayByDay ?? {}}
        periodFromDate={filters.fromDate}
        periodToDate={filters.toDate}
        rosterValue={filters.rosterId}
        departmentValue={filters.departmentId}
        unitValue={filters.unitId}
        viewMode={viewMode}
        onViewModeChange={handleViewModeChange}
        onExportRoster={loadExportBundle}
      />

      {formTarget && formTarget.mode === 'extra' && formTarget.row && formTarget.dateIso ? (
        <SheetExtraDutyForm
          open
          row={formTarget.row}
          dateIso={formTarget.dateIso}
          shift={formTarget.shift}
          shiftTypes={data.shiftTypes}
          formOptions={formOptions}
          holidayName={
            formTarget.row.dayContext?.[formTarget.dateIso]?.holidayName ??
            data.holidayByDay?.[formTarget.dateIso] ??
            null
          }
          workingDepartmentId={(() => {
            const staff = formOptions.staff.find(
              (s) => s.id === formTarget.row?.staffId
            );
            return (
              staff?.rosterDepartmentId || staff?.workingDepartmentId || ''
            );
          })()}
          periodFromDate={filters.fromDate}
          periodToDate={filters.toDate}
          onOpenChange={(next) => {
            if (!next) closeFormSheet();
          }}
        />
      ) : null}

      {formTarget && formTarget.mode !== 'extra' ? (
        <SheetRosterAllocationForm
          open
          target={formTarget}
          formOptions={formOptions}
          periodFromDate={filters.fromDate}
          periodToDate={filters.toDate}
          rosterValue={filters.rosterId}
          onOpenChange={(next) => {
            if (!next) closeFormSheet();
          }}
        />
      ) : null}

      <SheetRosterAllocationHistory
        open={!!historyRow}
        record={historyRow}
        dayIsos={data.dayIsos}
        onOpenChange={(next) => {
          if (!next) closeHistorySheet();
        }}
      />

      <SheetDutyDetails />

      <SheetAllocateShifts
        formOptions={formOptions}
        periodFromDate={filters.fromDate}
        periodToDate={filters.toDate}
        viewMode={viewMode}
      />

      <SheetFillRow
        rows={data.rows}
        dayIsos={data.dayIsos}
        holidayByDay={data.holidayByDay ?? {}}
        formOptions={formOptions}
      />

      <SheetRosterStaffView
        open={!!viewRow}
        record={viewRow}
        dayIsos={data.dayIsos}
        onOpenChange={(next) => {
          if (!next) closeViewSheet();
        }}
      />

      <DialogExportScope
        open={exportScopeOpen}
        value={exportScopeChoice}
        totalMatching={data.totalRecords}
        onValueChange={setExportScopeChoice}
        onCancel={() => resolveExportScope(null)}
        onConfirm={() => resolveExportScope(exportScopeChoice)}
      />
    </div>
  );
}

export default function ShiftRosterWorkspace(props: ShiftRosterWorkspaceProps) {
  return (
    <ShiftRosterUiProvider>
      <ShiftRosterWorkspaceInner {...props} />
    </ShiftRosterUiProvider>
  );
}
