'use client';

import { useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Form, Formik, type FormikHelpers } from 'formik';
import * as Yup from 'yup';
import { format, parseISO } from 'date-fns';
import { X } from 'lucide-react';
import {
  Badge,
  Button,
  Combobox,
  CustomAlertDialog,
  CustomFormField,
  Label,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  useToast
} from '@archmage/ui';
import { saveRosterAllocationDraftAction } from '@/app/actions/roster-actions/shift-roster.actions';
import {
  LeaveApplicationHint,
  useRosterLeavePreview
} from '@/components/roster/leave-application-hint';
import { shiftTypesAllowedForExtra } from '@/lib/helpers/roster/roster-day-rules';
import { buttonStyles } from '@/lib/utils/common-styles';
import type {
  DutyRosterFormOptions,
  RosterStaffRow,
  ShiftCell,
  ShiftTypeChip
} from '@/types/roster';

type SheetExtraDutyFormProps = {
  open: boolean;
  row: RosterStaffRow;
  dateIso: string;
  /** Set when editing an existing draft extra duty; omitted for a new one. */
  shift?: ShiftCell | null;
  shiftTypes: ShiftTypeChip[];
  formOptions: DutyRosterFormOptions;
  /** Gazetted holiday name on this day (null when not a holiday). */
  holidayName: string | null;
  /**
   * Preferred duty department (Manage Roster dept, else employment).
   * May be empty when neither is set.
   */
  workingDepartmentId: string;
  periodFromDate: string;
  periodToDate: string;
  onOpenChange: (open: boolean) => void;
};

type ExtraDutyValues = {
  shiftTypeId: string;
  dutyUnitId: string;
  reason: string;
};

type PendingSubmit = {
  values: ExtraDutyValues;
  helpers: FormikHelpers<ExtraDutyValues>;
};

const fieldStyleClasses = {
  parentDiv: 'grid grid-cols-1 gap-1.5 items-start',
  labelClassName: 'text-sm text-foreground font-semibold',
  inputClassName: 'w-full'
};

const validationSchema = Yup.object({
  shiftTypeId: Yup.string().required('Shift type is required'),
  reason: Yup.string()
    .trim()
    .required('Reason is required')
    .max(500, 'Must be less than 500 characters')
});

/** Read-only facts for the staff member and day, so the user does not re-enter them. */
function ExtraDutyContext({
  row,
  dateIso,
  holidayName,
  weeklyOff,
  rosterUsed,
  rosterLimit,
  editingAllocationId
}: {
  row: RosterStaffRow;
  dateIso: string;
  holidayName: string | null;
  weeklyOff: boolean;
  rosterUsed: number;
  rosterLimit: number;
  editingAllocationId?: string;
}) {
  const dayLabel = format(parseISO(dateIso), 'EEEE, dd MMM yyyy');
  // When editing, the duty being edited is not "another duty already on this day".
  const existingCount = (row.shifts[dateIso] ?? []).filter(
    (duty) => duty.allocationId !== editingAllocationId
  ).length;

  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/40 px-3 py-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold text-foreground">{row.staffName}</p>
          <p className="text-xs text-muted-foreground">{row.staffCode}</p>
        </div>
        <p className="text-xs font-medium text-foreground">{dayLabel}</p>
      </div>

      <div className="grid grid-cols-1 gap-1.5 text-xs text-muted-foreground sm:grid-cols-2">
        <p>
          Designation:{' '}
          <span className="text-foreground">{row.designation || '—'}</span>
        </p>
        <p>
          Department:{' '}
          <span className="text-foreground">{row.department || '—'}</span>
        </p>
        <p>
          Home roster:{' '}
          <span className="text-foreground">{row.rosterCode || 'None'}</span>
        </p>
        <p className="sm:col-span-2">
          Roster day limit:{' '}
          <span className="text-foreground">
            {rosterUsed} of {rosterLimit} used
          </span>
          {row.rosterCode ? ` under “${row.rosterCode}”` : ''}
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {weeklyOff ? <Badge variant="outline">Weekly off</Badge> : null}
        {holidayName ? (
          <Badge variant="outline">Holiday · {holidayName}</Badge>
        ) : null}
        <Badge variant="outline">
          {existingCount > 0
            ? `${existingCount} other ${existingCount === 1 ? 'duty' : 'duties'} on this day`
            : 'No other duty on this day'}
        </Badge>
      </div>
    </div>
  );
}

export default function SheetExtraDutyForm({
  open,
  row,
  dateIso,
  shift = null,
  shiftTypes,
  formOptions,
  holidayName,
  workingDepartmentId,
  periodFromDate,
  periodToDate,
  onOpenChange
}: SheetExtraDutyFormProps) {
  const { toast } = useToast();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmMessage, setConfirmMessage] = useState('');
  const pendingRef = useRef<PendingSubmit | null>(null);

  // Memoised so the leave preview does not refetch on every render.
  const leaveDate = useMemo(() => parseISO(dateIso), [dateIso]);
  const leavePreview = useRosterLeavePreview({
    open,
    staffId: row.staffId,
    date: leaveDate,
    staffLabel: row.staffName
  });

  const isEdit = Boolean(shift);
  const dayContext = row.dayContext?.[dateIso];
  const weeklyOff = dayContext?.weeklyOff === true;
  // The duty being edited already counts toward the day's usage; do not count it twice.
  const rosterUsed = Math.max(
    0,
    (dayContext?.rosterUsed ?? 0) - (isEdit ? 1 : 0)
  );
  const rosterLimit = dayContext?.rosterLimit ?? 1;
  const isHoliday = Boolean(holidayName);
  const dutyDepartmentId =
    shift?.dutyLocationDepartmentId ?? workingDepartmentId;

  const shiftOptions = useMemo(
    () =>
      shiftTypesAllowedForExtra(shiftTypes, isHoliday).map((shift) => ({
        id: shift.id,
        name: `${shift.name} (${shift.timeRange})`
      })),
    [isHoliday, shiftTypes]
  );

  const unitOptions = useMemo(
    () =>
      (formOptions.units ?? []).filter(
        (unit) => !dutyDepartmentId || unit.departmentId === dutyDepartmentId
      ),
    [dutyDepartmentId, formOptions.units]
  );

  const submit = async (
    values: ExtraDutyValues,
    helpers: FormikHelpers<ExtraDutyValues>,
    acknowledgedWarnings: boolean
  ) => {
    try {
      setLoading(true);
      const response = await saveRosterAllocationDraftAction({
        ...(shift ? { allocationId: shift.allocationId } : {}),
        staffId: row.staffId,
        shiftTypeId: values.shiftTypeId,
        rosterDate: dateIso,
        periodFromDate,
        periodToDate,
        comments: values.reason.trim(),
        allocationSource: 'extra',
        staffShiftAssignmentId: null,
        dutyLocationDepartmentId: dutyDepartmentId || null,
        dutyUnitId: values.dutyUnitId || null,
        acknowledgedWarnings
      });

      if (response.isError) {
        const errorMap = response.errors as Record<
          string,
          string | string[] | boolean | undefined
        >;

        if (errorMap.requiresAck) {
          const softWarnings = Array.isArray(errorMap.softWarnings)
            ? errorMap.softWarnings.filter(
                (item): item is string => typeof item === 'string'
              )
            : [];
          pendingRef.current = { values, helpers };
          setConfirmMessage(
            softWarnings.join(' ') ||
              (typeof errorMap.message === 'string'
                ? errorMap.message
                : 'This day is a weekly off. Continue anyway?')
          );
          setConfirmOpen(true);
          return;
        }

        const shiftError = errorMap.shiftTypeId;
        if (typeof shiftError === 'string' || Array.isArray(shiftError)) {
          helpers.setFieldError(
            'shiftTypeId',
            Array.isArray(shiftError) ? shiftError[0] : shiftError
          );
        }
        toast({
          variant: 'destructive',
          title: 'Could not add extra duty',
          description:
            (typeof errorMap.message === 'string'
              ? errorMap.message
              : undefined) ?? 'Extra duty could not be saved.'
        });
        return;
      }

      toast({
        variant: 'success',
        title: 'Success',
        description: isEdit
          ? 'Extra duty updated.'
          : 'Extra duty added as a draft.'
      });
      onOpenChange(false);
      router.refresh();
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'Extra duty could not be saved.'
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
        >
          <SheetHeader className="shrink-0 space-y-1 border-b border-border bg-background px-6 py-4 pr-14 text-left">
            <SheetTitle>{isEdit ? 'Edit Extra Duty' : 'Add Extra Duty'}</SheetTitle>
            <SheetDescription>
              A one-off duty on top of the day&apos;s regular duty, or on a
              weekly off day. Hours count as OT automatically.
            </SheetDescription>
          </SheetHeader>

          <Formik<ExtraDutyValues>
            initialValues={{
              shiftTypeId: shift?.shiftTypeId ?? '',
              dutyUnitId: shift?.dutyUnitId ?? '',
              reason: shift?.comments ?? ''
            }}
            enableReinitialize
            validationSchema={validationSchema}
            onSubmit={async (values, helpers) => {
              await submit(values, helpers, false);
            }}
          >
            {(formik) => (
              <Form className="flex min-h-0 flex-1 flex-col">
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
                  <ExtraDutyContext
                    row={row}
                    dateIso={dateIso}
                    holidayName={holidayName}
                    weeklyOff={weeklyOff}
                    rosterUsed={rosterUsed}
                    rosterLimit={rosterLimit}
                    editingAllocationId={shift?.allocationId}
                  />

                  <LeaveApplicationHint
                    preview={leavePreview}
                    note="Approved leave blocks extra duties; cancel it in Leave Applications first. Pending leave is for information only."
                  />

                  <div className={fieldStyleClasses.parentDiv}>
                    <Label className={fieldStyleClasses.labelClassName}>
                      Shift Type *
                    </Label>
                    <div className={fieldStyleClasses.inputClassName}>
                      <Combobox
                        label="Shift Type"
                        options={shiftOptions}
                        value={formik.values.shiftTypeId}
                        defaultValue=""
                        clearable
                        triggerClassName="w-full max-w-none font-normal!"
                        popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                        onChange={(value) => {
                          void formik.setFieldValue('shiftTypeId', value);
                        }}
                      />
                    </div>
                    {isHoliday ? (
                      <p className="text-xs text-muted-foreground">
                        Holiday: only shift types that run on holidays are
                        listed.
                      </p>
                    ) : null}
                    {formik.touched.shiftTypeId && formik.errors.shiftTypeId ? (
                      <p className="text-xs text-destructive">
                        {formik.errors.shiftTypeId}
                      </p>
                    ) : null}
                  </div>

                  <div className={fieldStyleClasses.parentDiv}>
                    <Label className={fieldStyleClasses.labelClassName}>
                      Unit
                    </Label>
                    <div className={fieldStyleClasses.inputClassName}>
                      <Combobox
                        label="Select unit"
                        options={unitOptions}
                        value={formik.values.dutyUnitId}
                        defaultValue=""
                        clearable
                        disabled={loading || !dutyDepartmentId}
                        triggerClassName="w-full max-w-none font-normal!"
                        popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                        onChange={(value) => {
                          void formik.setFieldValue('dutyUnitId', value);
                        }}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {dutyDepartmentId
                        ? 'Published units for the duty department (optional).'
                        : 'No duty department available for this staff member.'}
                    </p>
                  </div>

                  <CustomFormField
                    id="reason"
                    type="textarea"
                    placeholder="Reason for extra duty"
                    value={formik.values.reason}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required
                    disabled={loading}
                    styleClasses={fieldStyleClasses}
                  />
                </div>

                <SheetFooter className="shrink-0 flex-row justify-end gap-2 border-t border-border bg-background px-6 py-4 sm:space-x-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={loading}
                    className={buttonStyles.cancel.normal}
                    onClick={() => onOpenChange(false)}
                  >
                    <X className="h-3.5 w-3.5" />
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={loading}
                    className={buttonStyles.save}
                  >
                    {loading
                      ? 'Saving...'
                      : isEdit
                        ? 'Save Changes'
                        : 'Save Extra Duty'}
                  </Button>
                </SheetFooter>
              </Form>
            )}
          </Formik>
        </SheetContent>
      </Sheet>

      <CustomAlertDialog
        open={confirmOpen}
        title="Confirm weekly off"
        description={confirmMessage}
        loading={loading}
        handleVisibilityChange={(nextOpen) => {
          if (!nextOpen) {
            pendingRef.current = null;
          }
          setConfirmOpen(nextOpen);
        }}
        handleContinue={async () => {
          const pending = pendingRef.current;
          setConfirmOpen(false);
          if (!pending) return;
          pendingRef.current = null;
          await submit(pending.values, pending.helpers, true);
        }}
        className={{ actionButton: buttonStyles.save, cancelButton: "h-9" }}
      />
    </>
  );
}
