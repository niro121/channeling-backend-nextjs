'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { format, parseISO } from 'date-fns';
import { CalendarMinus, CalendarPlus, ExternalLink, X } from 'lucide-react';
import {
  Badge,
  Button,
  Combobox,
  CustomAlertDialog,
  Label,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Switch,
  useToast
} from '@archmage/ui';
import { usePermissions } from '@/components/hooks/use-permissions';
import {
  fillRosterRowAction,
  unfillRosterRowAction
} from '@/app/actions/roster-actions/shift-roster.actions';
import { buttonStyles } from '@/lib/utils/common-styles';
import type {
  DutyRosterFormOptions,
  RosterRowAssignment,
  RosterStaffRow
} from '@/types/roster';
import { useShiftRosterUi } from './shift-roster-ui-context';

type SheetFillRowProps = {
  rows: RosterStaffRow[];
  dayIsos: string[];
  holidayByDay: Record<string, string>;
  formOptions: DutyRosterFormOptions;
};

const placeFieldClasses = {
  parentDiv: 'grid grid-cols-1 gap-1.5 items-start',
  labelClassName: 'text-sm text-foreground font-semibold',
  inputClassName: 'w-full'
};

/** One standing assignment's days in the loaded range. */
type AssignmentSection = {
  assignment: RosterRowAssignment;
  /** Planned days this assignment can still write (under the day limit). */
  fillDays: string[];
  /** Planned days skipped because the roster day limit is reached. */
  limitDays: string[];
  holidaySkipped: number;
  lockedSkipped: number;
  /** Days carrying a Shift Roster draft written from this assignment. */
  draftedDays: string[];
};

function MetaItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="text-sm text-foreground">{value || '—'}</p>
    </div>
  );
}

function shortDay(dateIso: string): string {
  return format(parseISO(dateIso), 'EEE dd MMM');
}

/**
 * "Allocate days for this row": who the row is stays read-only (change it in Shift
 * Assignment). One section per standing assignment: Fill writes that assignment's
 * planned days as drafts, Unfill removes the drafts it wrote. Same rules as Fill from
 * Assignments, scoped to one staff member and one assignment.
 */
export default function SheetFillRow({
  rows,
  dayIsos,
  holidayByDay,
  formOptions
}: SheetFillRowProps) {
  const { toast } = useToast();
  const router = useRouter();
  const { has } = usePermissions();
  const { fillRowTarget, closeFillRow } = useShiftRosterUi();
  // Assignment id being filled or unfilled.
  const [busyId, setBusyId] = useState<string | null>(null);
  const [unfillTarget, setUnfillTarget] = useState<AssignmentSection | null>(
    null
  );
  // Optional single duty place for every filled day. Off = the staff member's own department.
  const [useOtherPlace, setUseOtherPlace] = useState(false);
  const [deptId, setDeptId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [supervisorId, setSupervisorId] = useState('');

  // The loaded row, so counts follow each Fill / Unfill once the grid refreshes.
  const row = fillRowTarget
    ? (rows.find((r) => r.staffId === fillRowTarget.staffId) ?? fillRowTarget)
    : null;
  const saving = busyId !== null;
  const canAdd = has('shift-roster', 'add');
  const canDelete = has('shift-roster', 'delete');
  const rowStaffId = row?.staffId ?? '';

  const staffOption = useMemo(
    () => formOptions.staff.find((s) => s.id === rowStaffId) ?? null,
    [formOptions.staff, rowStaffId]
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

  // Every time the sheet opens for a row, start from the default place.
  useEffect(() => {
    setUseOtherPlace(false);
    setDeptId('');
    setUnitId('');
    setSupervisorId('');
  }, [rowStaffId]);

  const sections = useMemo<AssignmentSection[]>(() => {
    if (!row) return [];
    return (row.assignments ?? []).map((assignment) => {
      const section: AssignmentSection = {
        assignment,
        fillDays: [],
        limitDays: [],
        holidaySkipped: 0,
        lockedSkipped: 0,
        draftedDays: []
      };
      for (const dateIso of dayIsos) {
        const locked = row.publishedLockByDay?.[dateIso] === true;
        const drafted = (row.shifts[dateIso] ?? []).some(
          (shift) =>
            shift.staffShiftAssignmentId === assignment.id &&
            shift.editableHere === true
        );
        if (drafted && !locked) section.draftedDays.push(dateIso);

        const ctx = row.dayContext?.[dateIso];
        const planned = ctx?.planned.find(
          (p) => p.assignmentId === assignment.id
        );
        if (!ctx || !planned) continue;
        if (locked) {
          section.lockedSkipped++;
        } else if (
          // Observes-only shifts do not run on a gazetted holiday.
          holidayByDay[dateIso] &&
          planned.holidayMode !== 'works_through'
        ) {
          section.holidaySkipped++;
        } else if (ctx.rosterUsed >= ctx.rosterLimit) {
          section.limitDays.push(dateIso);
        } else {
          section.fillDays.push(dateIso);
        }
      }
      return section;
    });
  }, [row, dayIsos, holidayByDay]);

  const fromDate = dayIsos[0] ?? '';
  const toDate = dayIsos[dayIsos.length - 1] ?? '';

  const handleFill = async (section: AssignmentSection) => {
    if (!row || !fromDate || !toDate || !section.fillDays.length) return;
    if (useOtherPlace && !deptId) {
      toast({
        variant: 'destructive',
        title: 'Select a department',
        description:
          'Pick the duty department, or turn off "Use a different duty place".'
      });
      return;
    }
    const { assignment } = section;
    setBusyId(assignment.id);
    const result = await fillRosterRowAction({
      staffId: row.staffId,
      staffName: row.staffName,
      staffCode: row.staffCode,
      fromDate,
      toDate,
      assignmentId: assignment.id,
      dates: section.fillDays,
      ...(useOtherPlace
        ? {
            dutyLocationDepartmentId: deptId,
            dutyUnitId: unitId || null,
            supervisorId: supervisorId || null
          }
        : {})
    });
    setBusyId(null);

    if (result.isError) {
      toast({
        variant: 'destructive',
        title: `Could not fill ${assignment.code}`,
        description:
          (result.errors as { message?: string })?.message ??
          'The days could not be filled.'
      });
      return;
    }

    const data = result.data;
    const created = data?.created ?? 0;
    const failed = data?.skippedHardFail ?? 0;
    const onLeave = data?.flaggedOnLeave ?? 0;
    const parts = [
      `Filled ${created} day(s) from ${assignment.code} for ${row.staffName}`,
      onLeave ? `${onLeave} flagged as leave` : '',
      failed
        ? `${failed} day(s) could not be written (for example a time overlap, the day limit or a locked day)`
        : '',
      section.limitDays.length
        ? `${section.limitDays.length} day(s) left out because the day limit is reached`
        : ''
    ].filter(Boolean);
    toast({
      variant: created > 0 ? 'success' : 'destructive',
      title: created > 0 ? 'Days filled' : 'Nothing was filled',
      description: `${parts.join('; ')}.`
    });
    router.refresh();
  };

  const handleUnfill = async () => {
    const section = unfillTarget;
    if (!row || !section || !fromDate || !toDate) return;
    const { assignment } = section;
    setBusyId(assignment.id);
    const result = await unfillRosterRowAction({
      staffId: row.staffId,
      staffName: row.staffName,
      staffCode: row.staffCode,
      assignmentId: assignment.id,
      assignmentCode: assignment.code,
      fromDate,
      toDate
    });
    setBusyId(null);
    setUnfillTarget(null);

    if (result.isError) {
      toast({
        variant: 'destructive',
        title: `Could not unfill ${assignment.code}`,
        description:
          (result.errors as { message?: string })?.message ??
          'The days could not be unfilled.'
      });
      return;
    }
    const deleted = result.data?.deletedCount ?? 0;
    const skipped = result.data?.skippedLockedCount ?? 0;
    toast({
      variant: 'success',
      title: 'Days unfilled',
      description: `Removed ${deleted} draft duty(ies) from ${assignment.code}${skipped ? `; ${skipped} published or other-module duty(ies) left unchanged` : ''}.`
    });
    router.refresh();
  };

  return (
    <>
    <Sheet
      open={Boolean(row)}
      onOpenChange={(next) => {
        if (!next) closeFillRow();
      }}
    >
      <SheetContent
        side="right"
        className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
      >
        <SheetHeader className="shrink-0 space-y-1 border-b border-border bg-background px-6 py-4 pr-14 text-left">
          <SheetTitle className="flex items-center gap-2">
            <CalendarPlus className="h-4 w-4 text-muted-foreground" />
            Allocate days for this row
          </SheetTitle>
          <SheetDescription>
            Fill or unfill the loaded range one standing assignment at a time.
            Drafts only; nothing is published.
          </SheetDescription>
        </SheetHeader>

        {row ? (
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-4">
            <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
              <div>
                <p className="text-base font-semibold text-foreground">
                  {row.staffName}
                </p>
                <p className="text-sm text-muted-foreground">{row.staffCode}</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <MetaItem label="Department" value={row.department} />
                <MetaItem label="Unit" value={row.unit} />
                <MetaItem label="Designation" value={row.designation} />
                <MetaItem label="Roster" value={row.rosterCode ?? ''} />
              </div>
              <p className="text-xs text-muted-foreground">
                These details come from the staff record and the Shift
                Assignment. To change them, edit the assignment.{' '}
                <Link
                  href="/shift-assignment"
                  className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2"
                >
                  Open Shift Assignment
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </p>
            </section>

            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">
                Dates and duty place
              </h3>
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/20 p-3">
                <MetaItem
                  label="Date range"
                  value={
                    fromDate && toDate
                      ? `${shortDay(fromDate)} – ${shortDay(toDate)}`
                      : ''
                  }
                />
                <MetaItem
                  label="Duty place"
                  value={
                    useOtherPlace
                      ? (departmentOptions.find((d) => d.id === deptId)?.name ??
                        'Choose below')
                      : [row.department, row.unit].filter(Boolean).join(' · ')
                  }
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {useOtherPlace
                  ? 'This place applies to every day you fill below. Fix single days afterwards with Replace duty.'
                  : "The staff member's own department applies to every day you fill below. Fix single days afterwards with Replace duty."}
              </p>

              <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Use a different duty place for these days
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Off keeps the staff member&apos;s own department.
                  </p>
                </div>
                <Switch
                  checked={useOtherPlace}
                  disabled={saving}
                  onCheckedChange={(checked) => {
                    setUseOtherPlace(checked);
                    if (checked && !deptId) {
                      setDeptId(
                        staffOption?.rosterDepartmentId ||
                          staffOption?.workingDepartmentId ||
                          ''
                      );
                    }
                  }}
                />
              </div>

              {useOtherPlace ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className={placeFieldClasses.parentDiv}>
                    <Label className={placeFieldClasses.labelClassName}>
                      Duty Department *
                    </Label>
                    <div className={placeFieldClasses.inputClassName}>
                      <Combobox
                        label="Duty Department"
                        options={departmentOptions}
                        value={deptId}
                        defaultValue=""
                        clearable
                        disabled={saving}
                        triggerClassName="w-full max-w-none font-normal!"
                        popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                        onChange={(value) => {
                          setDeptId(value);
                          setUnitId('');
                        }}
                      />
                    </div>
                  </div>
                  <div className={placeFieldClasses.parentDiv}>
                    <Label className={placeFieldClasses.labelClassName}>
                      Unit
                    </Label>
                    <div className={placeFieldClasses.inputClassName}>
                      <Combobox
                        label="Select unit"
                        options={(formOptions.units ?? []).filter(
                          (unit) => !deptId || unit.departmentId === deptId
                        )}
                        value={unitId}
                        defaultValue=""
                        clearable
                        disabled={saving || !deptId}
                        triggerClassName="w-full max-w-none font-normal!"
                        popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                        onChange={(value) => setUnitId(value)}
                      />
                    </div>
                  </div>
                  <div className={placeFieldClasses.parentDiv}>
                    <Label className={placeFieldClasses.labelClassName}>
                      Supervisor
                    </Label>
                    <div className={placeFieldClasses.inputClassName}>
                      <Combobox
                        label="Select supervisor"
                        options={formOptions.supervisors.filter(
                          (s) => s.id !== row.staffId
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
              ) : null}
            </section>

            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">
                Standing assignments
              </h3>
              {sections.length ? (
                sections.map((section) => {
                  const { assignment } = section;
                  const busy = busyId === assignment.id;
                  return (
                    <div
                      key={assignment.id}
                      className="space-y-3 rounded-lg border border-border bg-background p-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium text-foreground">
                            {assignment.code} · {assignment.shiftName}
                            <span className="text-muted-foreground">
                              {' '}
                              · {assignment.timeRange}
                            </span>
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {assignment.effectiveFrom} –{' '}
                            {assignment.effectiveTo ?? 'open'} · weekly off{' '}
                            {assignment.weeklyOffDay || 'none'}
                          </p>
                        </div>
                        <Badge
                          variant="secondary"
                          className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                        >
                          {assignment.autoAssign
                            ? 'Auto Assign on'
                            : 'Auto Assign off'}
                        </Badge>
                      </div>

                      <div className="space-y-1.5">
                        <p className="text-xs font-medium text-foreground">
                          Days to fill ({section.fillDays.length})
                        </p>
                        {section.fillDays.length || section.limitDays.length ? (
                          <div className="flex flex-wrap gap-1.5">
                            {section.fillDays.map((dateIso) => (
                              <span
                                key={dateIso}
                                className="rounded-md border border-dashed border-primary/40 bg-primary/5 px-2 py-1 text-[11px] text-primary"
                              >
                                {shortDay(dateIso)}
                              </span>
                            ))}
                            {section.limitDays.map((dateIso) => (
                              <span
                                key={dateIso}
                                className="cursor-not-allowed rounded-md border border-dashed border-border bg-muted/40 px-2 py-1 text-[11px] text-muted-foreground line-through"
                                title="Day limit reached. Remove a draft to free a slot."
                              >
                                {shortDay(dateIso)}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            Nothing left to fill from this assignment in the
                            loaded range.
                          </p>
                        )}
                        <ul className="space-y-0.5 text-[11px] text-muted-foreground">
                          {section.limitDays.length > 0 ? (
                            <li>
                              {section.limitDays.length} day(s) struck through:
                              day limit reached. Remove a draft to free a slot.
                            </li>
                          ) : null}
                          {section.holidaySkipped > 0 ? (
                            <li>
                              {section.holidaySkipped} gazetted holiday(s)
                              skipped. Public Holiday Shifts owns those days.
                            </li>
                          ) : null}
                          {section.lockedSkipped > 0 ? (
                            <li>
                              {section.lockedSkipped} day(s) skipped because the
                              period is published. Use Roster Amendments.
                            </li>
                          ) : null}
                          {section.draftedDays.length > 0 ? (
                            <li>
                              Drafted from this assignment:{' '}
                              {section.draftedDays.map(shortDay).join(', ')}.
                            </li>
                          ) : null}
                        </ul>
                      </div>

                      <div className="flex flex-wrap justify-end gap-2">
                        {canDelete ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className={buttonStyles.delete.warning}
                            disabled={
                              saving || section.draftedDays.length === 0
                            }
                            onClick={() => setUnfillTarget(section)}
                          >
                            <CalendarMinus className="h-3.5 w-3.5" />
                            {section.draftedDays.length
                              ? `Unfill ${section.draftedDays.length} day(s)`
                              : 'Unfill'}
                          </Button>
                        ) : null}
                        {canAdd ? (
                          <Button
                            type="button"
                            size="sm"
                            className={buttonStyles.save}
                            disabled={saving || section.fillDays.length === 0}
                            onClick={() => void handleFill(section)}
                          >
                            <CalendarPlus className="h-3.5 w-3.5" />
                            {busy && !unfillTarget
                              ? 'Filling…'
                              : section.fillDays.length
                                ? `Fill ${section.fillDays.length} day(s)`
                                : 'Nothing to fill'}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              ) : (
                <p className="rounded-md border border-dashed border-border bg-muted/20 px-3 py-4 text-sm text-muted-foreground">
                  No active standing assignment covers this range. Click a day
                  to allocate a one-off shift.
                </p>
              )}
              <ul className="space-y-1 text-xs text-muted-foreground">
                <li>
                  A day that already has the assignment&apos;s shift is left
                  unchanged. Weekly off days are skipped.
                </li>
                <li>
                  A day with another shift is filled while it is under the day
                  limit; overlapping shift times are still refused on save.
                </li>
                <li>
                  Approved leave: the duty is still written and flagged as leave.
                </li>
                <li>
                  Unfill removes only Shift Roster drafts written from that
                  assignment. Published and other-module duties stay.
                </li>
              </ul>
            </section>
          </div>
        ) : null}

        <SheetFooter className="shrink-0 flex-row flex-wrap justify-end gap-2 border-t border-border bg-background px-6 py-4 sm:space-x-0">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={buttonStyles.cancel.normal}
            disabled={saving}
            onClick={() => closeFillRow()}
          >
            <X className="h-3.5 w-3.5" />
            Close
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>

    <CustomAlertDialog
      open={Boolean(unfillTarget)}
      handleVisibilityChange={(next: boolean) => {
        if (!next && !saving) setUnfillTarget(null);
      }}
      loading={saving}
      title="Unfill these days?"
      description={
        row && unfillTarget
          ? `This removes ${unfillTarget.draftedDays.length} draft day(s) written from ${unfillTarget.assignment.code} (${unfillTarget.assignment.shiftName}) for ${row.staffName} in the loaded range. Published, amended and other-module duties are not affected.`
          : ''
      }
      handleContinue={handleUnfill}
      className={{
        actionButton: buttonStyles.delete.danger,
        cancelButton: 'h-9'
      }}
    />
    </>
  );
}
