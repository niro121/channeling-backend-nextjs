'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  addDays,
  endOfMonth,
  format,
  parseISO,
  startOfMonth,
  startOfWeek
} from 'date-fns';
import { CalendarPlus, ExternalLink, Loader2, X } from 'lucide-react';
import {
  Badge,
  Button,
  Checkbox,
  Combobox,
  DateRangePicker,
  Label,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  useToast
} from '@archmage/ui';
import { usePermissions } from '@/components/hooks/use-permissions';
import {
  allocateRangeAction,
  listAllocatableAssignmentsAction,
  previewAllocateRangeAction
} from '@/app/actions/roster-actions/shift-roster.actions';
import { cn } from '@/lib/utils';
import { buttonStyles } from '@/lib/utils/common-styles';
import type {
  AllocatableAssignment,
  AllocateRangeDayPreview,
  AllocateRangeDayStatus,
  AllocateRangeMode,
  AllocateRangePreview,
  AllocateRangeRequest,
  DutyRosterFormOptions
} from '@/types/roster';
import { useShiftRosterUi } from './shift-roster-ui-context';

type RosterSpanMode = 'weekly' | 'monthly';

type SheetAllocateShiftsProps = {
  formOptions: DutyRosterFormOptions;
  /** The loaded roster period (yyyy-MM-dd). Duties are saved inside it. */
  periodFromDate: string;
  periodToDate: string;
  /** The grid's current Weekly / Monthly selection. The sheet starts on this. */
  viewMode: RosterSpanMode;
};

const fieldClasses = {
  parentDiv: 'grid grid-cols-1 gap-1.5 items-start',
  labelClassName: 'text-sm text-foreground font-semibold',
  inputClassName: 'w-full'
};

const STATUS_LABEL: Record<AllocateRangeDayStatus, string> = {
  create: 'Will create',
  create_on_leave: 'On leave',
  outside_window: 'Outside dates',
  published: 'Published',
  occupied: 'Has duty',
  holiday: 'Holiday',
  on_leave: 'On leave',
  weekly_off: 'Weekly off',
  covered_by_standing: 'Planned'
};

const STATUS_STYLE: Record<AllocateRangeDayStatus, string> = {
  create: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  create_on_leave: 'bg-amber-50 text-amber-900 border-amber-200',
  outside_window: 'bg-muted text-muted-foreground border-border',
  published: 'bg-muted text-muted-foreground border-border',
  occupied: 'bg-muted text-muted-foreground border-border',
  holiday: 'bg-rose-50 text-rose-800 border-rose-200',
  on_leave: 'bg-amber-50 text-amber-900 border-amber-200',
  weekly_off: 'bg-slate-100 text-slate-700 border-slate-200',
  covered_by_standing: 'bg-sky-50 text-sky-800 border-sky-200'
};

function dayLabel(dateIso: string): string {
  return format(parseISO(dateIso), 'EEE dd MMM');
}

function maxIso(a: string, b: string): string {
  return a >= b ? a : b;
}

function minIso(a: string, b: string): string {
  return a <= b ? a : b;
}

/** Sunday–Saturday, or the calendar month, of the loaded period's first day. */
function spanBounds(
  span: RosterSpanMode,
  anchorIso: string
): { from: string; to: string } {
  const anchor = parseISO(anchorIso);
  if (span === 'monthly') {
    return {
      from: format(startOfMonth(anchor), 'yyyy-MM-dd'),
      to: format(endOfMonth(anchor), 'yyyy-MM-dd')
    };
  }
  const weekStart = startOfWeek(anchor, { weekStartsOn: 0 });
  return {
    from: format(weekStart, 'yyyy-MM-dd'),
    to: format(addDays(weekStart, 6), 'yyyy-MM-dd')
  };
}

/**
 * The week or month, cut back to the loaded roster period and, for a standing
 * assignment, to that assignment's own dates. Falls back to the whole allowed
 * window when the span does not overlap it.
 */
function rangeForSpan(input: {
  span: RosterSpanMode;
  periodFromDate: string;
  periodToDate: string;
  allocateMode: AllocateRangeMode;
  assignment?: { effectiveFrom: string; effectiveTo?: string | null } | null;
}): { from: string; to: string } {
  const raw = spanBounds(input.span, input.periodFromDate);
  let minDate = input.periodFromDate;
  let maxDate = input.periodToDate;
  if (input.allocateMode === 'standing' && input.assignment) {
    minDate = maxIso(minDate, input.assignment.effectiveFrom);
    if (input.assignment.effectiveTo) {
      maxDate = minIso(maxDate, input.assignment.effectiveTo);
    }
  }
  const from = maxIso(raw.from, minDate);
  const to = minIso(raw.to, maxDate);
  if (from > to) return { from: minDate, to: maxDate };
  return { from, to };
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="text-sm text-foreground">{value || '—'}</p>
    </div>
  );
}

/**
 * Header "Allocate Shift": one staff member, a date range, and a day-by-day preview
 * before anything is saved.
 * - From shift assignment: staff and assignment are linked both ways (an assignment has
 *   exactly one staff member). Shift and roster department come from the assignment.
 * - Ad-hoc: pick staff, shift type and duty place yourself.
 * Drafts only. The cell, planned chip and row action stay as quick shortcuts.
 */
export default function SheetAllocateShifts({
  formOptions,
  periodFromDate,
  periodToDate,
  viewMode
}: SheetAllocateShiftsProps) {
  const { toast } = useToast();
  const router = useRouter();
  const { has } = usePermissions();
  const { allocateShiftsOpen, closeAllocateShifts } = useShiftRosterUi();
  const open = allocateShiftsOpen;
  const canAdd = has('shift-roster', 'add');

  const [mode, setMode] = useState<AllocateRangeMode>('standing');
  const [spanMode, setSpanMode] = useState<RosterSpanMode>(viewMode);
  const [staffId, setStaffId] = useState('');
  const [assignmentId, setAssignmentId] = useState('');
  const [shiftTypeId, setShiftTypeId] = useState('');
  const [range, setRange] = useState<{ from?: string; to?: string }>(() =>
    rangeForSpan({
      span: viewMode,
      periodFromDate,
      periodToDate,
      allocateMode: 'standing'
    })
  );
  const [deptId, setDeptId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [supervisorId, setSupervisorId] = useState('');

  const [assignments, setAssignments] = useState<AllocatableAssignment[]>([]);
  const [loadingAssignments, setLoadingAssignments] = useState(false);
  const [assignmentsError, setAssignmentsError] = useState('');

  const [preview, setPreview] = useState<AllocateRangePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const previewRequestRef = useRef(0);

  const resetForm = useCallback(() => {
    setMode('standing');
    setSpanMode(viewMode);
    setStaffId('');
    setAssignmentId('');
    setShiftTypeId('');
    setRange(
      rangeForSpan({
        span: viewMode,
        periodFromDate,
        periodToDate,
        allocateMode: 'standing'
      })
    );
    setDeptId('');
    setUnitId('');
    setSupervisorId('');
    setPreview(null);
    setPreviewError('');
    setPicked(new Set());
  }, [periodFromDate, periodToDate, viewMode]);

  // Every time the sheet opens: start clean and load the assignments for this period.
  useEffect(() => {
    if (!open) return;
    resetForm();
    let cancelled = false;
    setLoadingAssignments(true);
    setAssignmentsError('');
    void listAllocatableAssignmentsAction({
      fromDate: periodFromDate,
      toDate: periodToDate
    }).then((result) => {
      if (cancelled) return;
      setLoadingAssignments(false);
      if (result.isError || !result.data) {
        setAssignments([]);
        setAssignmentsError(
          result.errors.message ?? 'Could not load shift assignments.'
        );
        return;
      }
      setAssignments(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [open, periodFromDate, periodToDate, resetForm]);

  const selectedAssignment = useMemo(
    () => assignments.find((a) => a.id === assignmentId) ?? null,
    [assignments, assignmentId]
  );
  const staffOption = useMemo(
    () => formOptions.staff.find((s) => s.id === staffId) ?? null,
    [formOptions.staff, staffId]
  );

  // Staff who have at least one assignment in the period (assignment-first / staff-first).
  const assignmentStaffOptions = useMemo(() => {
    const seen = new Map<string, { id: string; name: string }>();
    for (const row of assignments) {
      if (!seen.has(row.staffId)) {
        seen.set(row.staffId, {
          id: row.staffId,
          name: row.staffCode
            ? `${row.staffCode} — ${row.staffName}`
            : row.staffName
        });
      }
    }
    return [...seen.values()];
  }, [assignments]);

  const assignmentOptions = useMemo(
    () =>
      (staffId
        ? assignments.filter((a) => a.staffId === staffId)
        : assignments
      ).map((a) => ({
        id: a.id,
        name: `${a.code} · ${a.staffName} · ${a.shiftName} · ${a.effectiveFrom} → ${a.effectiveTo ?? 'open'}`
      })),
    [assignments, staffId]
  );

  const departmentOptions = useMemo(
    () =>
      staffOption?.institutionId
        ? formOptions.departments.filter(
            (d) => d.institutionId === staffOption.institutionId
          )
        : formOptions.departments,
    [formOptions.departments, staffOption]
  );

  // Standing mode: the picker can only pick days the assignment covers.
  const pickerMin =
    mode === 'standing' && selectedAssignment
      ? maxIso(periodFromDate, selectedAssignment.effectiveFrom)
      : periodFromDate;
  const pickerMax =
    mode === 'standing' && selectedAssignment?.effectiveTo
      ? minIso(periodToDate, selectedAssignment.effectiveTo)
      : periodToDate;

  // Standing: assignment roster dept; else home Manage Roster / employment.
  const standingDeptId =
    selectedAssignment?.rosterDepartmentId ||
    staffOption?.rosterDepartmentId ||
    staffOption?.workingDepartmentId ||
    '';
  const standingDeptName =
    selectedAssignment?.rosterDepartmentName ||
    staffOption?.rosterDepartmentName ||
    staffOption?.workingDepartmentName ||
    selectedAssignment?.department ||
    '';

  const effectiveDeptId = mode === 'standing' ? standingDeptId : deptId;

  const ready =
    Boolean(range.from && range.to) &&
    Boolean(staffId) &&
    (mode === 'standing'
      ? Boolean(assignmentId)
      : Boolean(shiftTypeId) && Boolean(deptId));

  const buildRequest = useCallback(
    (dates?: string[]): AllocateRangeRequest => ({
      mode,
      staffId,
      assignmentId: mode === 'standing' ? assignmentId : null,
      shiftTypeId: mode === 'adhoc' ? shiftTypeId : null,
      fromDate: range.from ?? '',
      toDate: range.to ?? '',
      periodFromDate,
      periodToDate,
      dutyLocationDepartmentId: effectiveDeptId || null,
      dutyUnitId: unitId || null,
      supervisorId: supervisorId || null,
      ...(dates ? { dates } : {})
    }),
    [
      mode,
      staffId,
      assignmentId,
      shiftTypeId,
      range.from,
      range.to,
      periodFromDate,
      periodToDate,
      effectiveDeptId,
      unitId,
      supervisorId
    ]
  );

  // Preview: re-run whenever who / what / when changes. Place fields do not affect it.
  const previewKey = ready
    ? [
        mode,
        staffId,
        assignmentId,
        shiftTypeId,
        mode === 'adhoc' ? deptId : '',
        range.from,
        range.to
      ].join('|')
    : '';

  useEffect(() => {
    if (!open) return;
    if (!previewKey) {
      setPreview(null);
      setPreviewError('');
      setPicked(new Set());
      return;
    }
    const requestId = ++previewRequestRef.current;
    setPreviewLoading(true);
    setPreviewError('');
    void previewAllocateRangeAction(buildRequest()).then((result) => {
      if (requestId !== previewRequestRef.current) return;
      setPreviewLoading(false);
      if (result.isError || !result.data) {
        setPreview(null);
        setPicked(new Set());
        setPreviewError(result.errors.message ?? 'Could not preview the days.');
        return;
      }
      setPreview(result.data);
      setPicked(
        new Set(
          result.data.days
            .filter((day) => day.defaultSelected)
            .map((day) => day.dateIso)
        )
      );
    });
    // buildRequest changes with place fields; the key above is what should retrigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, previewKey]);

  const changeMode = (next: AllocateRangeMode) => {
    if (next === mode || saving) return;
    setMode(next);
    setStaffId('');
    setAssignmentId('');
    setShiftTypeId('');
    setRange(
      rangeForSpan({
        span: spanMode,
        periodFromDate,
        periodToDate,
        allocateMode: next
      })
    );
    setDeptId('');
    setUnitId('');
    setSupervisorId('');
  };

  const pickAssignment = (row: AllocatableAssignment | null) => {
    setUnitId('');
    setSupervisorId('');
    if (!row) {
      setAssignmentId('');
      return;
    }
    setAssignmentId(row.id);
    setStaffId(row.staffId);
    setRange(
      rangeForSpan({
        span: spanMode,
        periodFromDate,
        periodToDate,
        allocateMode: 'standing',
        assignment: row
      })
    );
  };

  const applySpan = (next: RosterSpanMode) => {
    if (saving) return;
    setSpanMode(next);
    setRange(
      rangeForSpan({
        span: next,
        periodFromDate,
        periodToDate,
        allocateMode: mode,
        assignment: mode === 'standing' ? selectedAssignment : null
      })
    );
  };

  const handleStandingStaffChange = (nextStaffId: string) => {
    setStaffId(nextStaffId);
    setUnitId('');
    setSupervisorId('');
    if (!nextStaffId) {
      setAssignmentId('');
      return;
    }
    const mine = assignments.filter((a) => a.staffId === nextStaffId);
    if (mine.length === 1) {
      pickAssignment(mine[0]);
    } else {
      setAssignmentId('');
    }
  };

  const handleAdhocStaffChange = (nextStaffId: string) => {
    setStaffId(nextStaffId);
    setUnitId('');
    setSupervisorId('');
    const option = formOptions.staff.find((s) => s.id === nextStaffId);
    setDeptId(
      option?.rosterDepartmentId || option?.workingDepartmentId || ''
    );
  };

  const togglePicked = (day: AllocateRangeDayPreview, checked: boolean) => {
    setPicked((current) => {
      const next = new Set(current);
      if (checked) next.add(day.dateIso);
      else next.delete(day.dateIso);
      return next;
    });
  };

  const selectableDays = useMemo(
    () => preview?.days.filter((d) => d.selectable) ?? [],
    [preview]
  );
  const skippedCount = (preview?.days.length ?? 0) - selectableDays.length;

  const handleSave = async () => {
    if (!ready || picked.size === 0) return;
    setSaving(true);
    const result = await allocateRangeAction(buildRequest([...picked].sort()));
    setSaving(false);

    if (result.isError || !result.data) {
      toast({
        variant: 'destructive',
        title: 'Could not allocate the days',
        description:
          result.errors.message ?? 'The selected days could not be saved.'
      });
      return;
    }

    const data = result.data;
    const parts = [
      `Created ${data.created} draft duty(ies) for ${preview?.staffLabel ?? 'the staff member'}`,
      data.flaggedOnLeave ? `${data.flaggedOnLeave} flagged as leave` : '',
      data.failed
        ? `${data.failed} day(s) could not be saved${
            data.failures.length
              ? ` (${data.failures
                  .map((f) => `${dayLabel(f.dateIso)}: ${f.message}`)
                  .join('; ')})`
              : ''
          }`
        : ''
    ].filter(Boolean);
    toast({
      variant: data.created > 0 ? 'success' : 'destructive',
      title: data.created > 0 ? 'Duties allocated' : 'Nothing was allocated',
      description: `${parts.join('; ')}.`
    });
    closeAllocateShifts();
    router.refresh();
  };

  const showStandingEmpty =
    mode === 'standing' &&
    !loadingAssignments &&
    !assignmentsError &&
    assignments.length === 0;

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next && !saving) closeAllocateShifts();
      }}
    >
      <SheetContent
        side="right"
        className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
      >
        <SheetHeader className="shrink-0 space-y-1 border-b border-border bg-background px-6 py-4 pr-14 text-left">
          <SheetTitle className="flex items-center gap-2">
            <CalendarPlus className="h-4 w-4 text-muted-foreground" />
            Allocate Shift
          </SheetTitle>
          <SheetDescription>
            Allocate one staff member over a date range. Review the days below,
            then save. Drafts only; nothing is published.
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-4">
          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-foreground">Source</h3>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  {
                    id: 'standing',
                    title: 'From shift assignment',
                    hint: 'Shift and roster department come from the assignment.'
                  },
                  {
                    id: 'adhoc',
                    title: 'Ad-hoc',
                    hint: 'No assignment. Pick the shift type and duty place.'
                  }
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  disabled={saving}
                  onClick={() => changeMode(option.id)}
                  className={cn(
                    'rounded-lg border px-3 py-2.5 text-left transition-colors',
                    mode === option.id
                      ? 'border-primary bg-primary/5'
                      : 'border-border hover:bg-muted/40'
                  )}
                >
                  <p className="text-sm font-semibold text-foreground">
                    {option.title}
                  </p>
                  <p className="text-xs text-muted-foreground">{option.hint}</p>
                </button>
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">
              {mode === 'standing' ? 'Staff and assignment' : 'Staff and shift'}
            </h3>

            {showStandingEmpty ? (
              <p className="rounded-md border border-dashed border-border bg-muted/20 px-3 py-4 text-sm text-muted-foreground">
                No active Fixed shift assignment touches this roster period. Use
                Ad-hoc, or create one in{' '}
                <Link
                  href="/shift-assignment"
                  className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2"
                >
                  Shift Assignment
                  <ExternalLink className="h-3 w-3" />
                </Link>
                .
              </p>
            ) : null}
            {assignmentsError ? (
              <p className="text-sm text-destructive">{assignmentsError}</p>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className={fieldClasses.parentDiv}>
                <Label className={fieldClasses.labelClassName}>
                  Staff Member *
                </Label>
                <div className={fieldClasses.inputClassName}>
                  <Combobox
                    label={
                      mode === 'standing' && loadingAssignments
                        ? 'Loading…'
                        : 'Select staff member'
                    }
                    options={
                      mode === 'standing'
                        ? assignmentStaffOptions
                        : formOptions.staff
                    }
                    value={staffId}
                    defaultValue=""
                    clearable
                    disabled={saving}
                    triggerClassName="w-full max-w-none font-normal!"
                    popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                    onChange={(value) =>
                      mode === 'standing'
                        ? handleStandingStaffChange(value)
                        : handleAdhocStaffChange(value)
                    }
                  />
                </div>
              </div>

              {mode === 'standing' ? (
                <div className={fieldClasses.parentDiv}>
                  <Label className={fieldClasses.labelClassName}>
                    Shift Assignment *
                  </Label>
                  <div className={fieldClasses.inputClassName}>
                    <Combobox
                      label="Select shift assignment"
                      options={assignmentOptions}
                      value={assignmentId}
                      defaultValue=""
                      clearable
                      disabled={saving || loadingAssignments}
                      triggerClassName="w-full max-w-none font-normal!"
                      popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-72"
                      onChange={(value) =>
                        pickAssignment(
                          assignments.find((a) => a.id === value) ?? null
                        )
                      }
                    />
                  </div>
                </div>
              ) : (
                <div className={fieldClasses.parentDiv}>
                  <Label className={fieldClasses.labelClassName}>
                    Shift Type *
                  </Label>
                  <div className={fieldClasses.inputClassName}>
                    <Combobox
                      label="Select shift type"
                      options={formOptions.shiftTypes}
                      value={shiftTypeId}
                      defaultValue=""
                      clearable
                      disabled={saving || !staffId}
                      triggerClassName="w-full max-w-none font-normal!"
                      popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                      onChange={(value) => setShiftTypeId(value)}
                    />
                  </div>
                </div>
              )}
            </div>

            {mode === 'standing' && selectedAssignment ? (
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/20 p-3 sm:grid-cols-3">
                <InfoItem
                  label="Shift"
                  value={`${selectedAssignment.shiftName} · ${selectedAssignment.timeRange}`}
                />
                <InfoItem label="Roster" value={selectedAssignment.rosterCode} />
                <InfoItem
                  label="Weekly off"
                  value={selectedAssignment.weeklyOffDay || 'none'}
                />
                <InfoItem
                  label="Assignment dates"
                  value={`${selectedAssignment.effectiveFrom} → ${selectedAssignment.effectiveTo ?? 'open'}`}
                />
                <InfoItem label="Duty department" value={standingDeptName} />
                <InfoItem
                  label="Auto Assign"
                  value={selectedAssignment.autoAssign ? 'On' : 'Off'}
                />
              </div>
            ) : null}
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">Dates</h3>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'weekly', label: 'Weekly' },
                  { id: 'monthly', label: 'Monthly' }
                ] as const
              ).map((option) => (
                <Button
                  key={option.id}
                  type="button"
                  size="sm"
                  variant={spanMode === option.id ? 'default' : 'outline'}
                  className="h-9"
                  disabled={saving}
                  onClick={() => applySpan(option.id)}
                >
                  {option.label}
                </Button>
              ))}
            </div>
            <div className={fieldClasses.parentDiv}>
              <Label className={fieldClasses.labelClassName}>
                Date range *
              </Label>
              <DateRangePicker
                from={range.from}
                to={range.to}
                minDate={pickerMin}
                maxDate={pickerMax}
                onChange={({ from, to }) => setRange({ from, to })}
              />
              <p className="text-xs text-muted-foreground">
                {spanMode === 'weekly'
                  ? 'Weekly is Sunday–Saturday of the loaded period.'
                  : 'Monthly is the calendar month of the loaded period.'}{' '}
                Days outside the loaded roster ({periodFromDate} to{' '}
                {periodToDate})
                {mode === 'standing' && selectedAssignment
                  ? ' or the assignment dates'
                  : ''}{' '}
                are left out. You can still shorten the range.
              </p>
            </div>
          </section>

          {mode === 'adhoc' || selectedAssignment ? (
            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">
                Duty place{mode === 'standing' ? ' (optional)' : ''}
              </h3>
              {mode === 'standing' ? (
                <p className="text-xs text-muted-foreground">
                  The department is locked to the roster ({standingDeptName ||
                    'not set'}). Set a unit or supervisor to apply it to every day
                  written.
                </p>
              ) : null}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {mode === 'adhoc' ? (
                  <div className={fieldClasses.parentDiv}>
                    <Label className={fieldClasses.labelClassName}>
                      Duty Department *
                    </Label>
                    <div className={fieldClasses.inputClassName}>
                      <Combobox
                        label="Duty Department"
                        options={departmentOptions}
                        value={deptId}
                        defaultValue=""
                        disabled={saving || !staffId}
                        triggerClassName="w-full max-w-none font-normal!"
                        popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                        onChange={(value) => {
                          setDeptId(value);
                          setUnitId('');
                        }}
                      />
                    </div>
                  </div>
                ) : null}
                <div className={fieldClasses.parentDiv}>
                  <Label className={fieldClasses.labelClassName}>Unit</Label>
                  <div className={fieldClasses.inputClassName}>
                    <Combobox
                      label="Select unit"
                      options={(formOptions.units ?? []).filter(
                        (unit) =>
                          !effectiveDeptId ||
                          unit.departmentId === effectiveDeptId
                      )}
                      value={unitId}
                      defaultValue=""
                      clearable
                      disabled={saving || !effectiveDeptId}
                      triggerClassName="w-full max-w-none font-normal!"
                      popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                      onChange={(value) => setUnitId(value)}
                    />
                  </div>
                </div>
                <div className={fieldClasses.parentDiv}>
                  <Label className={fieldClasses.labelClassName}>
                    Supervisor
                  </Label>
                  <div className={fieldClasses.inputClassName}>
                    <Combobox
                      label="Select supervisor"
                      options={formOptions.supervisors.filter(
                        (s) => s.id !== staffId
                      )}
                      value={supervisorId}
                      defaultValue=""
                      clearable
                      disabled={saving}
                      triggerClassName="w-full max-w-none font-normal!"
                      popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                      onChange={(value) => setSupervisorId(value)}
                    />
                  </div>
                </div>
              </div>
            </section>
          ) : null}

          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">
                Days
                {preview ? (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    {preview.shiftLabel}
                  </span>
                ) : null}
              </h3>
              {preview ? (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs"
                    disabled={saving}
                    onClick={() =>
                      setPicked(new Set(selectableDays.map((d) => d.dateIso)))
                    }
                  >
                    Tick all available
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs"
                    disabled={saving}
                    onClick={() => setPicked(new Set())}
                  >
                    Clear
                  </Button>
                </div>
              ) : null}
            </div>

            {!ready ? (
              <p className="rounded-md border border-dashed border-border bg-muted/20 px-3 py-4 text-sm text-muted-foreground">
                {mode === 'standing'
                  ? 'Pick a staff member and shift assignment, then the dates, to see the days.'
                  : 'Pick a staff member, shift type, duty department and dates to see the days.'}
              </p>
            ) : previewLoading ? (
              <p className="flex items-center gap-2 rounded-md border border-dashed border-border bg-muted/20 px-3 py-4 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Checking each day…
              </p>
            ) : previewError ? (
              <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-3 text-sm text-destructive">
                {previewError}
              </p>
            ) : preview ? (
              <>
                <div className="max-h-80 overflow-y-auto rounded-lg border border-border">
                  <ul className="divide-y divide-border">
                    {preview.days.map((day) => (
                      <li key={day.dateIso}>
                        <label
                          className={cn(
                            'flex items-start gap-3 px-3 py-2',
                            day.selectable
                              ? 'cursor-pointer hover:bg-muted/40'
                              : 'cursor-not-allowed bg-muted/20'
                          )}
                        >
                          <Checkbox
                            checked={picked.has(day.dateIso)}
                            disabled={!day.selectable || saving}
                            onCheckedChange={(value) =>
                              togglePicked(day, value === true)
                            }
                            className="mt-0.5"
                            aria-label={`Allocate ${dayLabel(day.dateIso)}`}
                          />
                          <span className="w-24 shrink-0 text-sm font-medium text-foreground">
                            {dayLabel(day.dateIso)}
                          </span>
                          <Badge
                            variant="outline"
                            className={cn(
                              'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium',
                              STATUS_STYLE[day.status]
                            )}
                          >
                            {STATUS_LABEL[day.status]}
                          </Badge>
                          <span className="min-w-0 text-xs text-muted-foreground">
                            {day.reason}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
                <p className="text-xs text-muted-foreground">
                  {picked.size} selected
                  {skippedCount > 0
                    ? ` · ${skippedCount} day(s) cannot be allocated`
                    : ''}
                  . Fix single days afterwards with Replace duty.
                </p>
              </>
            ) : null}
          </section>
        </div>

        <SheetFooter className="shrink-0 flex-row flex-wrap justify-end gap-2 border-t border-border bg-background px-6 py-4 sm:space-x-0">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={buttonStyles.cancel.normal}
            disabled={saving}
            onClick={() => closeAllocateShifts()}
          >
            <X className="h-3.5 w-3.5" />
            Cancel
          </Button>
          {canAdd ? (
            <Button
              type="button"
              size="sm"
              className={buttonStyles.save}
              disabled={
                saving || previewLoading || !preview || picked.size === 0
              }
              onClick={() => void handleSave()}
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              {saving
                ? 'Saving…'
                : picked.size > 0
                  ? `Create ${picked.size} draft duty(ies)`
                  : 'Nothing selected'}
            </Button>
          ) : null}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
