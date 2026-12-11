'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { format, parseISO } from 'date-fns';
import { CalendarPlus, ExternalLink, X } from 'lucide-react';
import {
  Badge,
  Button,
  Combobox,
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
import { fillRosterRowAction } from '@/app/actions/roster-actions/shift-roster.actions';
import { buttonStyles } from '@/lib/utils/common-styles';
import type { DutyRosterFormOptions, PlannedDutyCell } from '@/types/roster';
import { useShiftRosterUi } from './shift-roster-ui-context';

type SheetFillRowProps = {
  dayIsos: string[];
  holidayByDay: Record<string, string>;
  formOptions: DutyRosterFormOptions;
};

const placeFieldClasses = {
  parentDiv: 'grid grid-cols-1 gap-1.5 items-start',
  labelClassName: 'text-sm text-foreground font-semibold',
  inputClassName: 'w-full'
};

type PlannedDay = { dateIso: string; planned: PlannedDutyCell };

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
 * Assignment); this sheet only writes draft duties on the row's empty days, from the
 * row's own standing assignments. Same rules as Fill from Assignments, scoped to one staff member.
 */
export default function SheetFillRow({
  dayIsos,
  holidayByDay,
  formOptions
}: SheetFillRowProps) {
  const { toast } = useToast();
  const router = useRouter();
  const { has } = usePermissions();
  const { fillRowTarget, closeFillRow } = useShiftRosterUi();
  const [saving, setSaving] = useState(false);
  // Optional single duty place for every filled day. Off = the staff member's own department.
  const [useOtherPlace, setUseOtherPlace] = useState(false);
  const [deptId, setDeptId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [supervisorId, setSupervisorId] = useState('');

  const row = fillRowTarget;
  const canAdd = has('shift-roster', 'add');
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

  const { fillable, holidaySkipped, lockedSkipped } = useMemo(() => {
    const fillableDays: PlannedDay[] = [];
    let holiday = 0;
    let locked = 0;
    if (!row) {
      return { fillable: fillableDays, holidaySkipped: 0, lockedSkipped: 0 };
    }
    for (const dateIso of dayIsos) {
      const planned = row.dayContext?.[dateIso]?.planned;
      if (!planned) continue;
      if (row.publishedLockByDay?.[dateIso] === true) {
        locked++;
        continue;
      }
      // Observes-only shifts do not run on a gazetted holiday.
      if (holidayByDay[dateIso] && planned.holidayMode !== 'works_through') {
        holiday++;
        continue;
      }
      fillableDays.push({ dateIso, planned });
    }
    return {
      fillable: fillableDays,
      holidaySkipped: holiday,
      lockedSkipped: locked
    };
  }, [row, dayIsos, holidayByDay]);

  const fromDate = dayIsos[0] ?? '';
  const toDate = dayIsos[dayIsos.length - 1] ?? '';

  const handleFill = async () => {
    if (!row || !fromDate || !toDate) return;
    if (useOtherPlace && !deptId) {
      toast({
        variant: 'destructive',
        title: 'Select a department',
        description:
          'Pick the duty department, or turn off "Use a different duty place".'
      });
      return;
    }
    setSaving(true);
    const result = await fillRosterRowAction({
      staffId: row.staffId,
      staffName: row.staffName,
      staffCode: row.staffCode,
      fromDate,
      toDate,
      ...(useOtherPlace
        ? {
            dutyLocationDepartmentId: deptId,
            dutyUnitId: unitId || null,
            supervisorId: supervisorId || null
          }
        : {})
    });
    setSaving(false);

    if (result.isError) {
      toast({
        variant: 'destructive',
        title: 'Could not fill the row',
        description:
          (result.errors as { message?: string })?.message ??
          'The row could not be filled.'
      });
      return;
    }

    const data = result.data;
    const created = data?.created ?? 0;
    const failed = data?.skippedHardFail ?? 0;
    const onLeave = data?.flaggedOnLeave ?? 0;
    const parts = [
      `Filled ${created} day(s) for ${row.staffName}`,
      onLeave ? `${onLeave} flagged as leave` : '',
      failed
        ? `${failed} day(s) could not be written (for example a locked or conflicting day)`
        : ''
    ].filter(Boolean);
    toast({
      variant: created > 0 ? 'success' : 'destructive',
      title: created > 0 ? 'Row filled' : 'Nothing was filled',
      description: `${parts.join('; ')}.`
    });
    closeFillRow();
    router.refresh();
  };

  return (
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
            Fill the empty days in the loaded range from this staff member&apos;s
            standing assignment. Drafts only; nothing is published.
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

            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-foreground">
                Standing assignments
              </h3>
              {row.assignments?.length ? (
                <ul className="space-y-2">
                  {row.assignments.map((assignment) => (
                    <li
                      key={assignment.id}
                      className="rounded-md border border-border bg-background px-3 py-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="text-sm font-medium text-foreground">
                          {assignment.code} · {assignment.shiftName}
                          <span className="text-muted-foreground">
                            {' '}
                            · {assignment.timeRange}
                          </span>
                        </p>
                        <Badge
                          variant="secondary"
                          className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                        >
                          {assignment.autoAssign
                            ? 'Auto Assign on'
                            : 'Auto Assign off'}
                        </Badge>
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {assignment.effectiveFrom} –{' '}
                        {assignment.effectiveTo ?? 'open'} · weekly off{' '}
                        {assignment.weeklyOffDay || 'none'}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-md border border-dashed border-border bg-muted/20 px-3 py-4 text-sm text-muted-foreground">
                  No active standing assignment covers this range.
                </p>
              )}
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
                  ? `This place applies to all ${fillable.length} day(s) filled. Fix single days afterwards with Replace duty.`
                  : `The staff member's own department applies to all ${fillable.length} day(s) filled. Fix single days afterwards with Replace duty.`}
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

            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  Days to fill
                </h3>
                <span className="text-xs text-muted-foreground">
                  {fillable.length} day(s)
                </span>
              </div>
              {fillable.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {fillable.map(({ dateIso, planned }) => (
                    <span
                      key={dateIso}
                      className="rounded-md border border-dashed border-primary/40 bg-primary/5 px-2 py-1 text-[11px] text-primary"
                      title={`${planned.shiftName} ${planned.timeRange}`}
                    >
                      {shortDay(dateIso)}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="rounded-md border border-dashed border-border bg-muted/20 px-3 py-4 text-sm text-muted-foreground">
                  No empty days are planned in this range. Click a day to
                  allocate a one-off shift.
                </p>
              )}
              <ul className="space-y-1 text-xs text-muted-foreground">
                <li>
                  Days that already have a duty are left unchanged. Weekly off
                  days are skipped.
                </li>
                <li>
                  Approved leave: the duty is still written and flagged as leave.
                </li>
                {holidaySkipped > 0 ? (
                  <li>
                    {holidaySkipped} gazetted holiday(s) skipped. Public Holiday
                    Shifts owns those days.
                  </li>
                ) : null}
                {lockedSkipped > 0 ? (
                  <li>
                    {lockedSkipped} day(s) skipped because the period is
                    published. Use Roster Amendments.
                  </li>
                ) : null}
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
            Cancel
          </Button>
          {canAdd ? (
            <Button
              type="button"
              size="sm"
              className={buttonStyles.save}
              disabled={saving || fillable.length === 0}
              onClick={() => void handleFill()}
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              {saving
                ? 'Filling…'
                : fillable.length
                  ? `Fill ${fillable.length} day(s)`
                  : 'Nothing to fill'}
            </Button>
          ) : null}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
