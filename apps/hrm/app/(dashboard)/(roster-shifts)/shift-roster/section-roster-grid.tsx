'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { format, parseISO } from 'date-fns';
import {
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Lock,
  Plus,
  Printer
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  useToast
} from '@archmage/ui';
import {
  extraDutyAvailability,
  type ExtraDutyAvailability
} from '@/lib/helpers/roster/roster-day-rules';
import { cn } from '@/lib/utils';
import { formatAuditDateTime } from '@/lib/utils/date';
import {
  downloadExcelUtil,
  downloadPdfUtil,
  formatExportFileName,
  printPdfUtil
} from '@/lib/utils/export-wrapper-utils';
import { buildShiftRosterExport } from '@/lib/utils/shift-roster-export';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { usePermissions } from '@/components/hooks/use-permissions';
import type {
  RosterStaffRow,
  ShiftRosterPeriodAudit,
  ShiftTypeChip
} from '@/types/roster';
import RosterRecordActions from './record-actions';
import {
  RosterColumnHeader,
  type SortDirection
} from './roster-column-header';
import { PlannedChip, ShiftChip } from './shift-chip';
import { ShiftLegend } from './shift-legend';
import ButtonCopyPeriod from './button-copy-period';
import ButtonFillNew from './button-fill-new';
import MenuRosterMore from './menu-roster-more';
import { useShiftRosterUi } from './shift-roster-ui-context';

type SectionRosterGridProps = {
  weekLabel: string;
  dayIsos: string[];
  rows: RosterStaffRow[];
  totalRecords: number;
  staffMetaVisible: boolean;
  onStaffMetaChange: (visible: boolean) => void;
  conflicts: number;
  shiftTypes: ShiftTypeChip[];
  periodAudit: ShiftRosterPeriodAudit | null;
  holidayByDay?: Record<string, string>;
  periodFromDate: string;
  periodToDate: string;
  rosterValue: string;
  departmentValue: string;
  unitValue: string;
  viewMode: 'weekly' | 'monthly';
  onViewModeChange: (mode: 'weekly' | 'monthly') => void;
  onExportRoster: () => Promise<{
    success: boolean;
    cancelled?: boolean;
    message?: string;
    rows: RosterStaffRow[];
    dayIsos: string[];
    weekLabel: string;
  }>;
};

type RowStatus = RosterStaffRow['status'];

type SortableKey =
  | 'staffCode'
  | 'staffName'
  | 'department'
  | 'designation'
  | 'totalHours'
  | 'otHours'
  | 'status'
  | `day:${string}`;

type ColumnFilters = {
  staffCode: string;
  staffName: string;
  department: string;
  designation: string;
  status: string;
  day: Record<string, string>;
};

const STATUS_STYLES: Record<RowStatus, string> = {
  published: 'bg-emerald-100 text-emerald-700 hover:bg-emerald-100',
  draft: 'bg-muted text-muted-foreground hover:bg-muted',
  amended: 'bg-sky-100 text-sky-700 hover:bg-sky-100',
  none: 'bg-muted/40 text-muted-foreground hover:bg-muted/40'
};

const STATUS_LABELS: Record<RowStatus, string> = {
  published: 'Published',
  draft: 'Draft',
  amended: 'Amended',
  none: '—'
};

const CELL_SEP = 'border-r border-border';
const EMPTY_CELL_NOTICE =
  'group flex min-h-14 w-full items-center justify-between rounded-md border border-dashed border-primary/20 bg-primary/5 px-2 py-2 text-left text-xs font-medium text-primary/80 transition-all hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40';
/** Row colour follows the staff member's roster status (draft / published / amended / none). */
const ROW_TINT: Record<RowStatus, string> = {
  published: 'bg-emerald-50 dark:bg-emerald-950/30',
  draft: 'bg-amber-50/70 dark:bg-amber-950/20',
  amended: 'bg-sky-50 dark:bg-sky-950/30',
  none: 'bg-background'
};
/**
 * Opaque row tint for pinned cells (staff ID, name, actions). Pinned cells must
 * hide day cells that scroll underneath them, so they cannot use the translucent ROW_TINT.
 */
const ROW_PINNED_BG: Record<RowStatus, string> = {
  published: 'bg-emerald-50 dark:bg-emerald-950',
  draft: 'bg-amber-50 dark:bg-amber-950',
  amended: 'bg-sky-50 dark:bg-sky-950',
  none: 'bg-background'
};
const PINNED_RIGHT_EDGE =
  'border-l border-border shadow-[-6px_0_8px_-6px_rgba(0,0,0,0.15)]';
const ROW_STRIPE: Record<RowStatus, string> = {
  published: 'border-l-4 border-l-emerald-500',
  draft: 'border-l-4 border-l-amber-400',
  amended: 'border-l-4 border-l-sky-500',
  none: 'border-l-4 border-l-transparent'
};
const CELL_WEEKLY_OFF =
  'flex min-h-14 w-full items-center rounded-md border border-dashed border-border bg-muted/60 px-2 py-2 text-[10px] font-medium text-muted-foreground';
const CELL_HOLIDAY_BLOCKED =
  'flex min-h-14 w-full flex-col justify-center gap-0.5 rounded-md border border-dashed border-rose-300 bg-rose-50 px-2 py-2 text-[10px] font-medium text-rose-900';
const EXTRA_DUTY_BUTTON =
  'inline-flex items-center gap-1 rounded-md border border-sky-300 bg-sky-50 px-1.5 py-1 text-[11px] font-medium text-sky-900 hover:bg-sky-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/60';
const EXTRA_DUTY_DISABLED =
  'inline-flex items-center gap-1 rounded-md border border-dashed border-border px-1.5 py-1 text-[11px] font-medium text-muted-foreground';

function dayHeader(dayIso: string): string {
  return format(parseISO(dayIso), 'EEE dd MMM').toUpperCase();
}

function emptyFilters(dayIsos: string[]): ColumnFilters {
  return {
    staffCode: '',
    staffName: '',
    department: '',
    designation: '',
    status: '',
    day: Object.fromEntries(dayIsos.map((d) => [d, '']))
  };
}

function compareValues(a: string | number, b: string | number): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, {
    numeric: true,
    sensitivity: 'base'
  });
}

function getSortValue(row: RosterStaffRow, key: SortableKey): string | number {
  if (key.startsWith('day:')) {
    const dayIso = key.slice(4);
    const dayShifts = row.shifts[dayIso] ?? [];
    if (!dayShifts.length) return '';
    return dayShifts.map((s) => `${s.code} ${s.label}`).join(' ');
  }
  switch (key) {
    case 'staffCode':
      return row.staffCode;
    case 'staffName':
      return row.staffName;
    case 'department':
      return row.department;
    case 'designation':
      return row.designation;
    case 'totalHours':
      return row.totalHours;
    case 'otHours':
      return row.otHours;
    case 'status':
      return STATUS_LABELS[row.status];
    default:
      return '';
  }
}

function matchesFilter(value: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return value.toLowerCase().includes(q);
}

/** Legend for row colours (roster status) and typed cells (leave / weekly off / holiday / extra). */
function RosterGridStatusLegend() {
  const rowItems: Array<{ label: string; swatch: string }> = [
    { label: 'Draft row', swatch: 'bg-amber-200 border-amber-400' },
    { label: 'Published row', swatch: 'bg-emerald-200 border-emerald-500' },
    { label: 'Amended row', swatch: 'bg-sky-200 border-sky-500' },
    { label: 'Not rostered', swatch: 'bg-background border-border' }
  ];
  const cellItems: Array<{ label: string; swatch: string }> = [
    { label: 'Approved leave', swatch: 'bg-amber-50 border-amber-300 border-dashed' },
    { label: 'Weekly off', swatch: 'bg-muted border-border border-dashed' },
    { label: 'Holiday (observes, not eligible)', swatch: 'bg-rose-50 border-rose-300 border-dashed' },
    { label: 'Extra duty', swatch: 'bg-background border-sky-400 ring-1 ring-sky-400/60' }
  ];
  const renderItem = (item: { label: string; swatch: string }) => (
    <span key={item.label} className="inline-flex items-center gap-1.5">
      <span className={cn('h-3 w-3 rounded-sm border', item.swatch)} />
      {item.label}
    </span>
  );
  return (
    <div className="flex flex-col gap-1.5 text-xs text-muted-foreground">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-semibold text-foreground">Rows:</span>
        {rowItems.map(renderItem)}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-semibold text-foreground">Cells:</span>
        {cellItems.map(renderItem)}
      </div>
    </div>
  );
}

export default function SectionRosterGrid({
  weekLabel,
  dayIsos,
  rows,
  totalRecords,
  staffMetaVisible,
  onStaffMetaChange,
  conflicts,
  shiftTypes,
  periodAudit,
  holidayByDay = {},
  periodFromDate,
  periodToDate,
  rosterValue,
  departmentValue,
  unitValue,
  viewMode,
  onViewModeChange,
  onExportRoster
}: SectionRosterGridProps) {
  const { toast } = useToast();
  const { has } = usePermissions();
  const { openAdd, openAllocateShifts, openDetails, openExtra } =
    useShiftRosterUi();
  const canEdit = has('shift-roster', 'edit');
  const canAdd = has('shift-roster', 'add');
  const periodPublished = Boolean(periodAudit?.publishedLabel);
  const worksThroughShiftCount = useMemo(
    () => shiftTypes.filter((s) => s.holidayMode === 'works_through').length,
    [shiftTypes]
  );
  const [pageSize, setPageSize] = useState(10);
  const [pageIndex, setPageIndex] = useState(0);
  const [exporting, setExporting] = useState<
    'print' | 'print-blank' | 'excel' | 'pdf' | null
  >(null);
  const [sortKey, setSortKey] = useState<SortableKey | null>('staffCode');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [columnFilters, setColumnFilters] = useState<ColumnFilters>(() =>
    emptyFilters(dayIsos)
  );
  useEffect(() => {
    setColumnFilters((prev) => ({
      ...emptyFilters(dayIsos),
      staffCode: prev.staffCode,
      staffName: prev.staffName,
      department: prev.department,
      designation: prev.designation,
      status: prev.status
    }));
  }, [dayIsos]);

  const processedRows = useMemo(() => {
    const filtered = rows.filter((row) => {
      if (!matchesFilter(row.staffCode, columnFilters.staffCode)) return false;
      if (!matchesFilter(row.staffName, columnFilters.staffName)) return false;
      if (!matchesFilter(row.department, columnFilters.department)) return false;
      if (!matchesFilter(row.designation, columnFilters.designation))
        return false;
      if (!matchesFilter(STATUS_LABELS[row.status], columnFilters.status))
        return false;

      for (const dayIso of dayIsos) {
        const dayQuery = columnFilters.day[dayIso] ?? '';
        if (!dayQuery.trim()) continue;
        const dayShifts = row.shifts[dayIso] ?? [];
        const hay = dayShifts
          .map((s) => `${s.code} ${s.label} ${s.timeRange}`)
          .join(' ');
        if (!matchesFilter(hay, dayQuery)) return false;
      }

      return true;
    });

    if (!sortKey) return filtered;

    const sorted = [...filtered].sort((a, b) => {
      const cmp = compareValues(
        getSortValue(a, sortKey),
        getSortValue(b, sortKey)
      );
      return sortDirection === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [rows, columnFilters, sortKey, sortDirection, dayIsos]);

  const pageCount = Math.max(1, Math.ceil(processedRows.length / pageSize));
  const safePageIndex = Math.min(pageIndex, pageCount - 1);

  useEffect(() => {
    setPageIndex(0);
  }, [columnFilters, sortKey, sortDirection, pageSize, rows]);

  const pageRows = useMemo(() => {
    const start = safePageIndex * pageSize;
    return processedRows.slice(start, start + pageSize);
  }, [processedRows, safePageIndex, pageSize]);

  const showingFrom =
    processedRows.length === 0 ? 0 : safePageIndex * pageSize + 1;
  const showingTo = Math.min(
    (safePageIndex + 1) * pageSize,
    processedRows.length
  );

  const runGridExport = async (
    kind: 'print' | 'print-blank' | 'excel' | 'pdf'
  ) => {
    setExporting(kind);
    try {
      const result = await onExportRoster();
      if (result.cancelled) return;
      if (!result.success || !result.rows.length) {
        toast({
          variant: 'destructive',
          title: 'No data',
          description: result.message ?? 'Load a roster before exporting.'
        });
        return;
      }
      const built = buildShiftRosterExport({
        rows: result.rows,
        dayIsos: result.dayIsos,
        mode: kind === 'print-blank' ? 'blank' : 'filled',
        includeStaffMeta: staffMetaVisible
      });
      const baseTitle = result.weekLabel || weekLabel || 'Shift Roster';
      const title =
        kind === 'print-blank' ? `Blank Shift Roster — ${baseTitle}` : baseTitle;
      const fileBase = formatExportFileName('shift-roster');
      if (kind === 'print' || kind === 'print-blank') {
        printPdfUtil({
          title,
          data: built.data,
          columns: built.columns,
          keys: built.keys
        });
        return;
      }
      if (kind === 'excel') {
        await downloadExcelUtil({
          title,
          data: built.data,
          columns: built.columns,
          keys: built.keys,
          fileName: `${fileBase}.xlsx`
        });
        toast({
          variant: 'success',
          title: 'Exported',
          description: 'Excel file downloaded.'
        });
        return;
      }
      downloadPdfUtil({
        title,
        data: built.data,
        columns: built.columns,
        keys: built.keys,
        fileName: `${fileBase}.pdf`
      });
      toast({
        variant: 'success',
        title: 'Exported',
        description: 'PDF file downloaded.'
      });
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description:
          error instanceof Error ? error.message : 'Export failed.'
      });
    } finally {
      setExporting(null);
    }
  };

  /**
   * Whether "+ Extra duty" is available on this cell. Mirrors the server rules
   * (published, approved leave, home roster, holiday, roster-day limit).
   */
  const extraStateFor = (
    row: RosterStaffRow,
    dayIso: string
  ): ExtraDutyAvailability => {
    const ctx = row.dayContext?.[dayIso];
    return extraDutyAvailability({
      published: periodPublished || row.publishedLockByDay?.[dayIso] === true,
      onApprovedLeave: row.approvedLeaveByDay?.[dayIso] === true,
      hasHomeRoster: row.hasHomeRoster === true,
      holidayName: ctx?.holidayName ?? holidayByDay[dayIso] ?? null,
      worksThroughShiftCount,
      rosterUsed: ctx?.rosterUsed ?? 0,
      rosterLimit: ctx?.rosterLimit ?? 1,
      rosterCode: row.rosterCode ?? ''
    });
  };

  /**
   * Planned chips for the assignments not on the day yet. Over the roster day limit
   * they stay visible but cannot be allocated; time overlap is still checked on save.
   * On a gazetted holiday only `works_through` plans are shown (observes → PH module).
   */
  const renderPlannedChips = (
    row: RosterStaffRow,
    dayIso: string,
    options?: { holidayDay?: boolean }
  ) => {
    const ctx = row.dayContext?.[dayIso];
    if (!ctx?.planned.length) return null;
    const plans = options?.holidayDay
      ? ctx.planned.filter((p) => p.holidayMode === 'works_through')
      : ctx.planned;
    if (!plans.length) return null;
    const limitReached = ctx.rosterUsed >= ctx.rosterLimit;
    return plans.map((planned) => (
      <PlannedChip
        key={planned.assignmentId}
        planned={planned}
        disabled={limitReached}
        disabledTitle={`Day limit reached (${ctx.rosterUsed}/${ctx.rosterLimit}). Remove a draft to free a slot.`}
        onClick={
          canAdd && !limitReached
            ? () =>
                openAdd({
                  row,
                  dateIso: dayIso,
                  planned,
                  lock: { staff: true, date: true, standing: 'standing' }
                })
            : undefined
        }
      />
    ));
  };

  const handleSort = (key: string) => {
    const nextKey = key as SortableKey;
    if (sortKey === nextKey) {
      setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortKey(nextKey);
    setSortDirection('asc');
  };

  const setTextFilter = (
    field: keyof Omit<ColumnFilters, 'day'>,
    value: string
  ) => {
    setColumnFilters((prev) => ({ ...prev, [field]: value }));
  };

  const setDayFilter = (dayIso: string, value: string) => {
    setColumnFilters((prev) => ({
      ...prev,
      day: { ...prev.day, [dayIso]: value }
    }));
  };

  const hasActiveColumnFilters =
    Boolean(columnFilters.staffCode.trim()) ||
    Boolean(columnFilters.staffName.trim()) ||
    Boolean(columnFilters.department.trim()) ||
    Boolean(columnFilters.designation.trim()) ||
    Boolean(columnFilters.status.trim()) ||
    Object.values(columnFilters.day).some((v) => v.trim());

  return (
    <>
    <Card className="overflow-hidden rounded-lg border border-border shadow-sm">
      <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0 space-y-1.5">
          <CardTitle className="text-lg font-semibold">
            {weekLabel || 'Shift Roster'}
          </CardTitle>
          <CardDescription>
            Click a duty to see its details. Draft duties can be replaced or
            removed there. Published and amended duties are read-only; change
            them in Roster Amendments. Leave comes from approved leave
            applications.
          </CardDescription>
        </div>
        <div className='flex flex-col items-end justify-start gap-4'>
          <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant={viewMode === 'weekly' ? 'default' : 'outline'}
            className="h-9"
            onClick={() => onViewModeChange('weekly')}
          >
            Weekly View
          </Button>
          <Button
            type="button"
            size="sm"
            variant={viewMode === 'monthly' ? 'default' : 'outline'}
            className="h-9"
            onClick={() => onViewModeChange('monthly')}
          >
            Monthly View
          </Button>
          </div>
          <div className="flex gap-2">
          {canEdit && !periodPublished ? (
            <Button
              type="button"
              size="sm"
              className="h-9 gap-1.5"
              onClick={() => openAllocateShifts()}
            >
              <Plus className="h-4 w-4" />
              Allocate Shift
            </Button>
          ) : null}
          <ButtonFillNew
            fromDate={periodFromDate}
            toDate={periodToDate}
            roster={rosterValue}
            department={departmentValue}
            unit={unitValue}
          />
          <ButtonCopyPeriod
            fromDate={periodFromDate}
            toDate={periodToDate}
            roster={rosterValue}
            department={departmentValue}
            unit={unitValue}
          />
          <MenuRosterMore
            fromDate={periodFromDate}
            toDate={periodToDate}
            roster={rosterValue}
            department={departmentValue}
            unit={unitValue}
            periodPublished={periodPublished}
          />
          </div>
          <div className="flex items-center gap-2">
          <div className="flex h-9 items-center gap-2 rounded-md border border-border px-3">
            <Switch
              id="roster-staff-details"
              checked={staffMetaVisible}
              onCheckedChange={onStaffMetaChange}
            />
            <Label
              htmlFor="roster-staff-details"
              className="cursor-pointer text-sm"
            >
              Staff details
            </Label>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9 gap-1.5"
                disabled={exporting !== null}
              >
                <Printer className="h-3.5 w-3.5" />
                {exporting === 'print' || exporting === 'print-blank'
                  ? 'Printing…'
                  : 'Print'}
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void runGridExport('print')}>
                Print filled roster
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => void runGridExport('print-blank')}
              >
                Print blank roster
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-9 gap-1.5"
            disabled={exporting !== null}
            onClick={() => void runGridExport('excel')}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {exporting === 'excel' ? 'Exporting…' : 'Export Excel'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-9 gap-1.5"
            disabled={exporting !== null}
            onClick={() => void runGridExport('pdf')}
          >
            <FileText className="h-3.5 w-3.5" />
            {exporting === 'pdf' ? 'Exporting…' : 'Export PDF'}
          </Button>
          </div>
    
        </div>
      </CardHeader>

      <div className="space-y-2 px-6 pb-3">
        <ShiftLegend shiftTypes={shiftTypes} />
        <RosterGridStatusLegend />
      </div>

      <CardContent className="px-0 pb-0">
        <div className="px-4 pb-4">
          <div className="overflow-hidden rounded-lg border border-border">
            <div className="overflow-x-auto">
              <Table className="[&_th]:align-top [&_td]:align-middle">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead
                      className={cn(
                        'sticky left-0 z-20 min-w-32 bg-background',
                        CELL_SEP
                      )}
                    >
                      <RosterColumnHeader
                        label="Staff ID"
                        sortKey="staffCode"
                        activeSortKey={sortKey}
                        sortDirection={sortDirection}
                        onSort={handleSort}
                        filterValue={columnFilters.staffCode}
                        onFilterChange={(v) => setTextFilter('staffCode', v)}
                        filterPlaceholder="ID…"
                      />
                    </TableHead>
                    <TableHead
                      className={cn(
                        'sticky left-32 z-20 min-w-40 bg-background',
                        CELL_SEP
                      )}
                    >
                      <RosterColumnHeader
                        label="Staff Name"
                        sortKey="staffName"
                        activeSortKey={sortKey}
                        sortDirection={sortDirection}
                        onSort={handleSort}
                        filterValue={columnFilters.staffName}
                        onFilterChange={(v) => setTextFilter('staffName', v)}
                        filterPlaceholder="Name…"
                      />
                    </TableHead>
                    {staffMetaVisible ? (
                      <>
                        <TableHead className={cn('min-w-32', CELL_SEP)}>
                          <RosterColumnHeader
                            label="Department"
                            sortKey="department"
                            activeSortKey={sortKey}
                            sortDirection={sortDirection}
                            onSort={handleSort}
                            filterValue={columnFilters.department}
                            onFilterChange={(v) =>
                              setTextFilter('department', v)
                            }
                            filterPlaceholder="Dept…"
                          />
                        </TableHead>
                        <TableHead className={cn('min-w-36', CELL_SEP)}>
                          <RosterColumnHeader
                            label="Designation"
                            sortKey="designation"
                            activeSortKey={sortKey}
                            sortDirection={sortDirection}
                            onSort={handleSort}
                            filterValue={columnFilters.designation}
                            onFilterChange={(v) =>
                              setTextFilter('designation', v)
                            }
                            filterPlaceholder="Role…"
                          />
                        </TableHead>
                      </>
                    ) : null}
                    {dayIsos.map((dayIso) => (
                      <TableHead
                        key={dayIso}
                        className={cn(
                          'min-w-36',
                          CELL_SEP,
                          holidayByDay[dayIso] &&
                            'border-b-2 border-b-rose-400 bg-rose-50 text-rose-900'
                        )}
                      >
                        {holidayByDay[dayIso] ? (
                          <span
                            className="mb-0.5 block w-fit rounded bg-rose-100 px-1 text-[10px] font-medium text-rose-700"
                            title={`Gazetted holiday: ${holidayByDay[dayIso]}. Normal duties follow each shift's Holiday Handling.`}
                          >
                            Holiday · {holidayByDay[dayIso]}
                          </span>
                        ) : null}
                        <RosterColumnHeader
                          label={dayHeader(dayIso)}
                          sortKey={`day:${dayIso}`}
                          activeSortKey={sortKey}
                          sortDirection={sortDirection}
                          onSort={handleSort}
                          filterValue={columnFilters.day[dayIso] ?? ''}
                          onFilterChange={(v) => setDayFilter(dayIso, v)}
                          filterPlaceholder="D / E / N…"
                        />
                      </TableHead>
                    ))}
                    <TableHead className={cn('min-w-28', CELL_SEP)}>
                      <RosterColumnHeader
                        label="Total Hours"
                        sortKey="totalHours"
                        activeSortKey={sortKey}
                        sortDirection={sortDirection}
                        onSort={handleSort}
                      />
                    </TableHead>
                    <TableHead className={cn('min-w-24', CELL_SEP)}>
                      <RosterColumnHeader
                        label="OT Hours"
                        sortKey="otHours"
                        activeSortKey={sortKey}
                        sortDirection={sortDirection}
                        onSort={handleSort}
                      />
                    </TableHead>
                    <TableHead className={cn('min-w-36', CELL_SEP)}>
                      <RosterColumnHeader
                        label="Status"
                        sortKey="status"
                        activeSortKey={sortKey}
                        sortDirection={sortDirection}
                        onSort={handleSort}
                        filterValue={columnFilters.status}
                        onFilterChange={(v) => setTextFilter('status', v)}
                        filterPlaceholder="Status…"
                      />
                    </TableHead>
                    <TableHead
                      className={cn(
                        'sticky right-0 z-20 w-44 min-w-44 bg-background text-right',
                        PINNED_RIGHT_EDGE
                      )}
                    >
                      <RosterColumnHeader label="Actions" align="right" />
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageRows.length ? (
                    pageRows.map((row) => (
                      <TableRow key={row.staffId} className={ROW_TINT[row.status]}>
                        <TableCell
                          className={cn(
                            'sticky left-0 z-10 font-medium',
                            ROW_PINNED_BG[row.status],
                            ROW_STRIPE[row.status],
                            CELL_SEP
                          )}
                        >
                          {row.staffCode}
                        </TableCell>
                        <TableCell
                          className={cn(
                            'sticky left-32 z-10',
                            ROW_PINNED_BG[row.status],
                            CELL_SEP
                          )}
                        >
                          {row.staffName}
                        </TableCell>
                        {staffMetaVisible ? (
                          <>
                            <TableCell className={CELL_SEP}>
                              {row.department}
                            </TableCell>
                            <TableCell className={CELL_SEP}>
                              {row.designation}
                            </TableCell>
                          </>
                        ) : null}
                        {dayIsos.map((dayIso) => {
                          const dayShifts = row.shifts[dayIso] ?? [];
                          const dayHasApprovedLeave =
                            row.approvedLeaveByDay?.[dayIso] === true;
                          const dayPublishedLocked =
                            periodPublished ||
                            row.publishedLockByDay?.[dayIso] === true;
                          if (!dayShifts.length) {
                            const ctx = row.dayContext?.[dayIso];
                            const holidayName =
                              ctx?.holidayName ?? holidayByDay[dayIso] ?? null;
                            const isHoliday = Boolean(holidayName);
                            const isWeeklyOff = ctx?.weeklyOff === true;
                            // Per-row / per-chip: works_through plans stay on holidays;
                            // observes-only (or no plan) → Public Holiday Shifts.
                            const worksThroughPlanned = (ctx?.planned ?? []).filter(
                              (p) => p.holidayMode === 'works_through'
                            );
                            const holidayBlocked =
                              isHoliday && worksThroughPlanned.length === 0;
                            const extra = extraStateFor(row, dayIso);
                            // On an empty day "Allocate shift" / the planned chip is the
                            // right action. Extra duty is offered here only on a weekly
                            // off day, where no regular allocation is available.
                            const showExtra =
                              canEdit &&
                              !dayPublishedLocked &&
                              isWeeklyOff &&
                              extra.ok;

                            let body: React.ReactNode;
                            if (dayPublishedLocked) {
                              body = (
                                <span
                                  className="inline-flex items-center gap-1 rounded-md border border-dashed border-muted-foreground/30 px-2 py-1 text-[10px] font-medium text-muted-foreground"
                                  title="Published period — use Roster Amendments → Extra Duty to add a duty."
                                >
                                  <Lock className="h-3 w-3" />
                                  Published
                                </span>
                              );
                            } else if (dayHasApprovedLeave) {
                              body = (
                                <span
                                  className="rounded-md border border-dashed border-amber-300 bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-950"
                                  title="Approved leave covers this day. Cancel it in Leave Applications to roster a duty."
                                >
                                  Approved leave
                                </span>
                              );
                            } else if (holidayBlocked) {
                              body = (
                                <div className={CELL_HOLIDAY_BLOCKED}>
                                  <span>Holiday · {holidayName}</span>
                                  <span className="font-normal">
                                    Duties here only via{' '}
                                    <Link
                                      href="/public-holiday-shifts"
                                      className="underline underline-offset-2"
                                    >
                                      Public Holiday Shifts
                                    </Link>
                                  </span>
                                </div>
                              );
                            } else if (isWeeklyOff) {
                              body = (
                                <span className={CELL_WEEKLY_OFF}>
                                  Weekly off
                                </span>
                              );
                            } else if (
                              isHoliday
                                ? worksThroughPlanned.length > 0
                                : Boolean(ctx?.planned.length)
                            ) {
                              body = renderPlannedChips(row, dayIso, {
                                holidayDay: isHoliday
                              });
                            } else if (canEdit && !isHoliday) {
                              body = (
                                <button
                                  type="button"
                                  className={EMPTY_CELL_NOTICE}
                                  onClick={() =>
                                    openAdd({
                                      row,
                                      dateIso: dayIso,
                                      lock: {
                                        staff: true,
                                        date: true,
                                        standing: 'adhoc'
                                      }
                                    })
                                  }
                                  aria-label={`Allocate shift for ${row.staffName} on ${dayIso}`}
                                >
                                  <span>Allocate shift</span>
                                  <Plus className="h-3.5 w-3.5 opacity-70 transition-transform group-hover:translate-x-0.5" />
                                </button>
                              );
                            } else {
                              body = '—';
                            }

                            return (
                              <TableCell
                                key={dayIso}
                                className={cn(
                                  'align-top text-xs text-muted-foreground',
                                  CELL_SEP
                                )}
                              >
                                <div className="flex flex-col gap-1.5">
                                  {body}
                                  {showExtra ? (
                                    <button
                                      type="button"
                                      className={EXTRA_DUTY_BUTTON}
                                      onClick={() =>
                                        openExtra({ row, dateIso: dayIso })
                                      }
                                      aria-label={`Add extra duty for ${row.staffName} on ${dayIso}`}
                                    >
                                      <Plus className="h-3 w-3" />
                                      Extra duty
                                    </button>
                                  ) : null}
                                </div>
                              </TableCell>
                            );
                          }
                          const dutyDayCtx = row.dayContext?.[dayIso];
                          const dutyDayHoliday =
                            dutyDayCtx?.holidayName ?? holidayByDay[dayIso] ?? null;
                          const dutyDayIsHoliday = Boolean(dutyDayHoliday);
                          // Same blocked states that hide the planned chip on an empty day.
                          // On holidays, remaining Planned chips are works_through only.
                          const showRemainingPlanned =
                            !dayPublishedLocked &&
                            !dayHasApprovedLeave &&
                            dutyDayCtx?.weeklyOff !== true &&
                            (!dutyDayIsHoliday ||
                              (dutyDayCtx?.planned ?? []).some(
                                (p) => p.holidayMode === 'works_through'
                              ));
                          return (
                            <TableCell
                              key={dayIso}
                              className={cn('align-top', CELL_SEP)}
                            >
                              <div className="flex flex-col gap-1.5">
                                {dayShifts.map((shift) => (
                                  <ShiftChip
                                    key={shift.allocationId}
                                    shift={shift}
                                    onClick={() =>
                                      openDetails({
                                        row,
                                        dateIso: dayIso,
                                        shift
                                      })
                                    }
                                  />
                                ))}
                                {showRemainingPlanned
                                  ? renderPlannedChips(row, dayIso, {
                                      holidayDay: dutyDayIsHoliday
                                    })
                                  : null}
                                {canEdit && !dayPublishedLocked ? (
                                  (() => {
                                    const extra = extraStateFor(row, dayIso);
                                    return extra.ok ? (
                                      <button
                                        type="button"
                                        className={EXTRA_DUTY_BUTTON}
                                        onClick={() =>
                                          openExtra({ row, dateIso: dayIso })
                                        }
                                        aria-label={`Add extra duty for ${row.staffName} on ${dayIso}`}
                                      >
                                        <Plus className="h-3 w-3" />
                                        Extra duty
                                      </button>
                                    ) : (
                                      <span
                                        className={EXTRA_DUTY_DISABLED}
                                        title={extra.reason}
                                      >
                                        <Plus className="h-3 w-3" />
                                        Extra duty unavailable
                                      </span>
                                    );
                                  })()
                                ) : null}
                              </div>
                            </TableCell>
                          );
                        })}
                        <TableCell className={cn('tabular-nums', CELL_SEP)}>
                          {row.totalHours.toFixed(1)}
                        </TableCell>
                        <TableCell className={cn('tabular-nums', CELL_SEP)}>
                          {row.otHours.toFixed(1)}
                        </TableCell>
                        <TableCell className={CELL_SEP}>
                          <Badge
                            className={cn(
                              'rounded-full border-0 font-medium',
                              STATUS_STYLES[row.status]
                            )}
                          >
                            {STATUS_LABELS[row.status]}
                          </Badge>
                        </TableCell>
                        <TableCell
                          className={cn(
                            'sticky right-0 z-10 text-right',
                            ROW_PINNED_BG[row.status],
                            PINNED_RIGHT_EDGE
                          )}
                        >
                          <RosterRecordActions
                            record={row}
                            dayIsos={dayIsos}
                          />
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell
                        colSpan={
                          (staffMetaVisible ? 4 : 2) + dayIsos.length + 4
                        }
                        className="h-24 text-center text-muted-foreground"
                      >
                        {hasActiveColumnFilters
                          ? 'No rows match the column filters.'
                          : 'No results found. Adjust filters and Load Roster.'}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2 text-xs text-muted-foreground">
              <p>
                Click a duty chip for its details. A dashed{' '}
                <span className="font-medium text-foreground">Planned</span> chip
                comes from a Shift Assignment and is not saved yet; click it to
                allocate that day only (use the row action to fill every day). A
                greyed Planned chip means the day limit is reached; remove a
                draft to free a slot. Use{' '}
                <span className="font-medium text-foreground">+ Extra duty</span>{' '}
                for a one-off duty on a day that already has a duty, or on a
                weekly off day.
              </p>
              {hasActiveColumnFilters ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => setColumnFilters(emptyFilters(dayIsos))}
                >
                  Clear column filters
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </CardContent>

      <CardFooter className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>
            Showing {showingFrom}-{showingTo} of {processedRows.length} filtered
            ({totalRecords} total)
          </span>
          <Badge
            variant="outline"
            className={cn(
              'rounded-full',
              conflicts === 0
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-orange-200 bg-orange-50 text-orange-700'
            )}
          >
            {conflicts} conflicts
          </Badge>
          {periodAudit?.publishedLabel ? (
            <Badge variant="outline" className="rounded-full">
              {periodAudit.publishedLabel}
            </Badge>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium whitespace-nowrap">
              Rows per page
            </span>
            <Select
              value={String(pageSize)}
              onValueChange={(value) => {
                setPageSize(Number(value));
                setPageIndex(0);
              }}
            >
              <SelectTrigger className="h-8 w-16 focus-visible:outline-0!">
                <SelectValue />
              </SelectTrigger>
              <SelectContent side="top">
                {[5, 10, 20, 30].map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              disabled={safePageIndex <= 0}
              onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
            >
              Prev
            </Button>
            {Array.from({ length: Math.min(pageCount, 3) }, (_, i) => (
              <Button
                key={i}
                type="button"
                size="sm"
                variant={safePageIndex === i ? 'default' : 'outline'}
                className="h-8 w-8 p-0"
                onClick={() => setPageIndex(i)}
              >
                {i + 1}
              </Button>
            ))}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              disabled={safePageIndex >= pageCount - 1}
              onClick={() =>
                setPageIndex((p) => Math.min(pageCount - 1, p + 1))
              }
            >
              Next
            </Button>
          </div>
        </div>
      </CardFooter>

      <div className="border-t border-border px-4 py-3 sm:px-6">
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>
            <span className="font-semibold text-foreground">Created by:</span>{' '}
            {periodAudit?.createdByLabel ?? '—'}
            {periodAudit?.createdAt
              ? ` · ${formatAuditDateTime(periodAudit.createdAt)}`
              : null}
          </p>
          <p className="sm:text-right">
            <span className="font-semibold text-foreground">Last updated:</span>{' '}
            {periodAudit?.updatedByLabel ?? '—'}
            {periodAudit?.updatedAt
              ? ` · ${formatAuditDateTime(periodAudit.updatedAt)}`
              : null}
          </p>
        </div>
      </div>
    </Card>
    </>
  );
}
