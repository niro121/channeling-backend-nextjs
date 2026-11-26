'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { format, parseISO } from 'date-fns';
import {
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
  CustomAlertDialog,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useToast
} from '@archmage/ui';
import {
  saveRosterAllocationDraftAction,
  toggleRosterAllocationLeaveAction
} from '@/app/actions/roster-actions/shift-roster.actions';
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
  SaveRosterAllocationDraftPayload,
  ShiftCell,
  ShiftRosterPeriodAudit,
  ShiftTypeChip
} from '@/types/roster';
import RosterRecordActions from './record-actions';
import {
  RosterColumnHeader,
  type SortDirection
} from './roster-column-header';
import { ShiftChip } from './shift-chip';
import { ShiftLegend } from './shift-legend';
import { useShiftRosterUi } from './shift-roster-ui-context';

const DRAG_MIME = 'application/x-shift-roster-drag';

type DragPayload = {
  allocationId: string;
  sourceStaffId: string;
  sourceDateIso: string;
  shift: ShiftCell;
};

type SectionRosterGridProps = {
  weekLabel: string;
  dayIsos: string[];
  rows: RosterStaffRow[];
  totalRecords: number;
  staffMetaVisible: boolean;
  conflicts: number;
  shiftTypes: ShiftTypeChip[];
  periodAudit: ShiftRosterPeriodAudit | null;
  holidayByDay?: Record<string, string>;
  periodFromDate: string;
  periodToDate: string;
  rosterValue: string;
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
  | 'unit'
  | 'designation'
  | 'totalHours'
  | 'otHours'
  | 'status'
  | `day:${string}`;

type ColumnFilters = {
  staffCode: string;
  staffName: string;
  department: string;
  unit: string;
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
const EMPTY_CELL_APPROVED_LEAVE =
  'group flex min-h-14 w-full items-center justify-between rounded-md border border-dashed border-amber-300 bg-amber-50 px-2 py-2 text-left text-xs font-medium text-amber-950 transition-all hover:border-amber-400 hover:bg-amber-100/80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-400/50';

function dayHeader(dayIso: string): string {
  return format(parseISO(dayIso), 'EEE dd MMM').toUpperCase();
}

function emptyFilters(dayIsos: string[]): ColumnFilters {
  return {
    staffCode: '',
    staffName: '',
    department: '',
    unit: '',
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
    case 'unit':
      return row.unit;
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

export default function SectionRosterGrid({
  weekLabel,
  dayIsos,
  rows,
  totalRecords,
  staffMetaVisible,
  conflicts,
  shiftTypes,
  periodAudit,
  holidayByDay = {},
  periodFromDate,
  periodToDate,
  rosterValue,
  viewMode,
  onViewModeChange,
  onExportRoster
}: SectionRosterGridProps) {
  const { toast } = useToast();
  const router = useRouter();
  const { has } = usePermissions();
  const { openAdd, openEdit } = useShiftRosterUi();
  const canEdit = has('shift-roster', 'edit');
  const periodPublished = Boolean(periodAudit?.publishedLabel);
  const [pageSize, setPageSize] = useState(10);
  const [pageIndex, setPageIndex] = useState(0);
  const [exporting, setExporting] = useState<'print' | 'excel' | 'pdf' | null>(
    null
  );
  const [leaveOverrides, setLeaveOverrides] = useState<Record<string, boolean>>(
    {}
  );
  const [sortKey, setSortKey] = useState<SortableKey | null>('staffCode');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [columnFilters, setColumnFilters] = useState<ColumnFilters>(() =>
    emptyFilters(dayIsos)
  );
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [draggingAllocationId, setDraggingAllocationId] = useState<
    string | null
  >(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmDescription, setConfirmDescription] = useState('');
  const [confirmLoading, setConfirmLoading] = useState(false);
  const suppressClickRef = useRef(false);
  const pendingMoveRef = useRef<SaveRosterAllocationDraftPayload | null>(null);

  useEffect(() => {
    setColumnFilters((prev) => ({
      ...emptyFilters(dayIsos),
      staffCode: prev.staffCode,
      staffName: prev.staffName,
      department: prev.department,
      unit: prev.unit,
      designation: prev.designation,
      status: prev.status
    }));
  }, [dayIsos]);

  const processedRows = useMemo(() => {
    const filtered = rows.filter((row) => {
      if (!matchesFilter(row.staffCode, columnFilters.staffCode)) return false;
      if (!matchesFilter(row.staffName, columnFilters.staffName)) return false;
      if (!matchesFilter(row.department, columnFilters.department)) return false;
      if (!matchesFilter(row.unit, columnFilters.unit)) return false;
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

  const runGridExport = async (kind: 'print' | 'excel' | 'pdf') => {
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
        mode: 'filled',
        includeStaffMeta: staffMetaVisible
      });
      const title = result.weekLabel || weekLabel || 'Shift Roster';
      const fileBase = formatExportFileName('shift-roster');
      if (kind === 'print') {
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

  const toggleLeave = async (
    allocationId: string,
    current: boolean
  ) => {
    setLeaveOverrides((prev) => ({ ...prev, [allocationId]: !current }));
    const result = await toggleRosterAllocationLeaveAction({
      allocationId,
      isLeave: !current
    });
    if (result.isError) {
      setLeaveOverrides((prev) => ({ ...prev, [allocationId]: current }));
      toast({
        variant: 'destructive',
        title: 'Error',
        description:
          (result.errors.message as string) ?? 'Could not update leave flag.'
      });
      return;
    }
    toast({
      variant: 'success',
      title: 'Success',
      description: !current ? 'Leave enabled.' : 'Leave removed.'
    });
  };

  const buildMovePayload = (
    drag: DragPayload,
    target: RosterStaffRow,
    targetDateIso: string,
    acknowledgedWarnings = false
  ): SaveRosterAllocationDraftPayload => {
    const crossStaff = drag.sourceStaffId !== target.staffId;
    const source = drag.shift.allocationSource === 'standing' ? 'standing' : 'adhoc';
    // Standing assignment belongs to the source staff — switch to ad-hoc on cross-staff move.
    const allocationSource = crossStaff ? 'adhoc' : source;
    return {
      allocationId: drag.allocationId,
      staffId: target.staffId,
      shiftTypeId: drag.shift.shiftTypeId,
      rosterDate: targetDateIso,
      periodFromDate,
      periodToDate,
      department: target.department || null,
      unit: target.unit || null,
      designation: target.designation || null,
      roster: rosterValue || null,
      isLeave: drag.shift.isLeave,
      otHours: drag.shift.otHours,
      comments: drag.shift.comments ?? null,
      dutyLocationDepartmentId: drag.shift.dutyLocationDepartmentId ?? null,
      dutyZoneId: drag.shift.dutyZoneId ?? null,
      dutyRoomId: drag.shift.dutyRoomId ?? null,
      supervisorId: drag.shift.supervisorId ?? null,
      allocationSource,
      staffShiftAssignmentId: crossStaff
        ? null
        : (drag.shift.staffShiftAssignmentId ?? null),
      ...(acknowledgedWarnings ? { acknowledgedWarnings: true } : {})
    };
  };

  const runMove = async (
    payload: SaveRosterAllocationDraftPayload,
    acknowledgedWarnings = false
  ) => {
    const result = await saveRosterAllocationDraftAction({
      ...payload,
      ...(acknowledgedWarnings ? { acknowledgedWarnings: true } : {})
    });

    if (result.isError) {
      const errorMap = result.errors as Record<
        string,
        string | string[] | boolean | undefined
      >;

      if (errorMap.requiresAck) {
        const softWarnings = Array.isArray(errorMap.softWarnings)
          ? errorMap.softWarnings.filter(
              (item): item is string => typeof item === 'string'
            )
          : [];
        pendingMoveRef.current = payload;
        setConfirmDescription(
          softWarnings.join(' ') ||
            (typeof errorMap.message === 'string'
              ? errorMap.message
              : 'Staff leave or weekly off overlaps this cell. Continue anyway?')
        );
        setConfirmOpen(true);
        return;
      }

      toast({
        variant: 'destructive',
        title: 'Could not move shift',
        description:
          (typeof errorMap.message === 'string'
            ? errorMap.message
            : undefined) ?? 'Drag reassignment failed.'
      });
      return;
    }

    pendingMoveRef.current = null;
    toast({
      variant: 'success',
      title: 'Shift moved',
      description: 'Draft allocation updated.'
    });
    router.refresh();
  };

  const parseDragPayload = (event: React.DragEvent): DragPayload | null => {
    try {
      const raw =
        event.dataTransfer.getData(DRAG_MIME) ||
        event.dataTransfer.getData('text/plain');
      if (!raw) return null;
      return JSON.parse(raw) as DragPayload;
    } catch {
      return null;
    }
  };

  const handleChipDragStart = (
    event: React.DragEvent<HTMLDivElement>,
    payload: DragPayload
  ) => {
    if (!canEdit) {
      event.preventDefault();
      return;
    }
    if (
      payload.shift.status === 'published' ||
      payload.shift.status === 'amended'
    ) {
      event.preventDefault();
      toast({
        variant: 'destructive',
        title: 'Cannot move',
        description:
          'Published or amended cells cannot be dragged. Use Roster Amendments.'
      });
      return;
    }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
    event.dataTransfer.setData('text/plain', JSON.stringify(payload));
    setDraggingAllocationId(payload.allocationId);
    suppressClickRef.current = true;
  };

  const handleChipDragEnd = () => {
    setDraggingAllocationId(null);
    setDragOverKey(null);
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
  };

  const handleCellDragOver = (
    event: React.DragEvent,
    cellKey: string
  ) => {
    if (!canEdit) return;
    const types = Array.from(event.dataTransfer.types ?? []);
    if (
      !types.includes(DRAG_MIME) &&
      !types.includes('text/plain') &&
      !draggingAllocationId
    ) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOverKey !== cellKey) setDragOverKey(cellKey);
  };

  const handleCellDrop = async (
    event: React.DragEvent,
    target: RosterStaffRow,
    targetDateIso: string
  ) => {
    event.preventDefault();
    setDragOverKey(null);
    setDraggingAllocationId(null);

    if (!canEdit) return;

    const drag = parseDragPayload(event);
    if (!drag) return;

    if (periodPublished || target.publishedLockByDay?.[targetDateIso]) {
      toast({
        variant: 'destructive',
        title: 'Published period',
        description:
          'This day is published. Use Roster Amendments → Extra Duty to add a duty.'
      });
      return;
    }

    if (
      drag.sourceStaffId === target.staffId &&
      drag.sourceDateIso === targetDateIso
    ) {
      return;
    }

    if (
      drag.shift.status === 'published' ||
      drag.shift.status === 'amended'
    ) {
      toast({
        variant: 'destructive',
        title: 'Cannot move',
        description:
          'Published or amended cells cannot be dragged. Use Roster Amendments.'
      });
      return;
    }

    await runMove(buildMovePayload(drag, target, targetDateIso));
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
    Boolean(columnFilters.unit.trim()) ||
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
            Drag a draft shift chip to another cell to reassign. Published /
            amended cells stay locked. Tick &apos;Leave&apos; to mark leave-covered.
          </CardDescription>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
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
          {canEdit && !periodPublished ? (
            <Button
              type="button"
              size="sm"
              className="h-9 gap-1.5"
              onClick={() => openAdd()}
            >
              <Plus className="h-4 w-4" />
              Allocate Shift
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-9 gap-1.5"
            disabled={exporting !== null}
            onClick={() => void runGridExport('print')}
          >
            <Printer className="h-3.5 w-3.5" />
            {exporting === 'print' ? 'Printing…' : 'Print'}
          </Button>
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
      </CardHeader>

      <div className="px-6 pb-3">
        <ShiftLegend shiftTypes={shiftTypes} />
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
                        <TableHead className={cn('min-w-28', CELL_SEP)}>
                          <RosterColumnHeader
                            label="Unit"
                            sortKey="unit"
                            activeSortKey={sortKey}
                            sortDirection={sortDirection}
                            onSort={handleSort}
                            filterValue={columnFilters.unit}
                            onFilterChange={(v) => setTextFilter('unit', v)}
                            filterPlaceholder="Unit…"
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
                        className={cn('min-w-36', CELL_SEP)}
                      >
                        {holidayByDay[dayIso] ? (
                          <span
                            className="mb-0.5 block w-fit rounded px-1 text-[10px] font-medium text-rose-700 bg-rose-50"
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
                    <TableHead className="min-w-30 text-right">
                      <RosterColumnHeader label="Actions" align="right" />
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageRows.length ? (
                    pageRows.map((row) => (
                      <TableRow key={row.staffId}>
                        <TableCell
                          className={cn(
                            'sticky left-0 z-10 bg-background font-medium',
                            CELL_SEP
                          )}
                        >
                          {row.staffCode}
                        </TableCell>
                        <TableCell
                          className={cn(
                            'sticky left-32 z-10 bg-background',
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
                            <TableCell className={CELL_SEP}>{row.unit}</TableCell>
                            <TableCell className={CELL_SEP}>
                              {row.designation}
                            </TableCell>
                          </>
                        ) : null}
                        {dayIsos.map((dayIso) => {
                          const dayShifts = row.shifts[dayIso] ?? [];
                          const cellKey = `${row.staffId}:${dayIso}`;
                          const isDropTarget = dragOverKey === cellKey;
                          const dayHasApprovedLeave =
                            row.approvedLeaveByDay?.[dayIso] === true;
                          const dayPublishedLocked =
                            periodPublished ||
                            row.publishedLockByDay?.[dayIso] === true;
                          if (!dayShifts.length) {
                            return (
                              <TableCell
                                key={dayIso}
                                className={cn(
                                  'text-xs text-muted-foreground',
                                  CELL_SEP,
                                  isDropTarget &&
                                    'bg-primary/5 ring-1 ring-inset ring-primary/30'
                                )}
                                onDragOver={(e) =>
                                  handleCellDragOver(e, cellKey)
                                }
                                onDragLeave={() => {
                                  if (dragOverKey === cellKey) {
                                    setDragOverKey(null);
                                  }
                                }}
                                onDrop={(e) =>
                                  void handleCellDrop(e, row, dayIso)
                                }
                              >
                                {canEdit && !dayPublishedLocked ? (
                                  <button
                                    type="button"
                                    className={
                                      dayHasApprovedLeave
                                        ? EMPTY_CELL_APPROVED_LEAVE
                                        : EMPTY_CELL_NOTICE
                                    }
                                    onClick={() =>
                                      openAdd({ row, dateIso: dayIso })
                                    }
                                    aria-label={
                                      dayHasApprovedLeave
                                        ? `Allocate shift for ${row.staffName} on ${dayIso} (approved leave)`
                                        : `Allocate shift for ${row.staffName} on ${dayIso}`
                                    }
                                  >
                                    <span>
                                      {dayHasApprovedLeave
                                        ? 'Approved leave'
                                        : 'Allocate shift'}
                                    </span>
                                    <Plus className="h-3.5 w-3.5 opacity-70 transition-transform group-hover:translate-x-0.5" />
                                  </button>
                                ) : dayHasApprovedLeave ? (
                                  <span className="rounded-md border border-dashed border-amber-300 bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-950">
                                    Approved leave
                                  </span>
                                ) : dayPublishedLocked ? (
                                  <span
                                    className="inline-flex items-center gap-1 rounded-md border border-dashed border-muted-foreground/30 px-2 py-1 text-[10px] font-medium text-muted-foreground"
                                    title="Published period — use Roster Amendments → Extra Duty to add a duty."
                                  >
                                    <Lock className="h-3 w-3" />
                                    Published
                                  </span>
                                ) : (
                                  '—'
                                )}
                              </TableCell>
                            );
                          }
                          return (
                            <TableCell
                              key={dayIso}
                              className={cn(
                                'align-top',
                                CELL_SEP,
                                isDropTarget &&
                                  'bg-primary/5 ring-1 ring-inset ring-primary/30'
                              )}
                              onDragOver={(e) =>
                                handleCellDragOver(e, cellKey)
                              }
                              onDragLeave={() => {
                                if (dragOverKey === cellKey) {
                                  setDragOverKey(null);
                                }
                              }}
                              onDrop={(e) =>
                                void handleCellDrop(e, row, dayIso)
                              }
                            >
                              <div className="flex flex-col gap-1.5">
                                {dayShifts.map((shift) => {
                                  const isLeave =
                                    leaveOverrides[shift.allocationId] ??
                                    shift.isLeave;
                                  const cellLocked =
                                    shift.status === 'published' ||
                                    shift.status === 'amended';
                                  const canDrag = canEdit && !cellLocked;
                                  return (
                                    <ShiftChip
                                      key={shift.allocationId}
                                      shift={{ ...shift, isLeave }}
                                      draggable={canDrag}
                                      onDragStart={(e) =>
                                        handleChipDragStart(e, {
                                          allocationId: shift.allocationId,
                                          sourceStaffId: row.staffId,
                                          sourceDateIso: dayIso,
                                          shift: { ...shift, isLeave }
                                        })
                                      }
                                      onDragEnd={handleChipDragEnd}
                                      onLeaveToggle={() => {
                                        if (cellLocked) {
                                          toast({
                                            variant: 'destructive',
                                            title: 'Locked cell',
                                            description:
                                              'Published or amended duties cannot be changed here. Use Roster Amendments.'
                                          });
                                          return;
                                        }
                                        void toggleLeave(
                                          shift.allocationId,
                                          isLeave
                                        );
                                      }}
                                      onClick={
                                        canEdit
                                          ? () => {
                                              if (suppressClickRef.current) {
                                                return;
                                              }
                                              if (cellLocked) {
                                                toast({
                                                  variant: 'destructive',
                                                  title: 'Locked cell',
                                                  description:
                                                    'Published or amended duties cannot be edited here. Use Roster Amendments.'
                                                });
                                                return;
                                              }
                                              openEdit({
                                                row,
                                                dateIso: dayIso,
                                                shift
                                              });
                                            }
                                          : undefined
                                      }
                                    />
                                  );
                                })}
                                {canEdit && !dayPublishedLocked ? (
                                  <button
                                    type="button"
                                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-primary/80 hover:bg-primary/5 hover:text-primary"
                                    onClick={() =>
                                      openAdd({ row, dateIso: dayIso })
                                    }
                                    aria-label={`Add another shift for ${row.staffName} on ${dayIso}`}
                                  >
                                    <Plus className="h-3 w-3" />
                                    Add shift
                                  </button>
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
                        <TableCell className="text-right">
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
                          (staffMetaVisible ? 5 : 2) + dayIsos.length + 4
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
                Drag a <span className="font-medium text-foreground">draft</span>{' '}
                shift chip to another staff/day cell to reassign. Tick
                &apos;Leave&apos; to mark the cell as leave-covered.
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

    <CustomAlertDialog
      open={confirmOpen}
      title="Staff leave / weekly off overlaps"
      description={confirmDescription}
      loading={confirmLoading}
      handleVisibilityChange={(nextOpen) => {
        if (!nextOpen) {
          pendingMoveRef.current = null;
        }
        setConfirmOpen(nextOpen);
      }}
      handleContinue={async () => {
        const payload = pendingMoveRef.current;
        if (!payload) {
          setConfirmOpen(false);
          return;
        }
        setConfirmLoading(true);
        setConfirmOpen(false);
        try {
          await runMove(payload, true);
        } finally {
          setConfirmLoading(false);
        }
      }}
    />
    </>
  );
}
