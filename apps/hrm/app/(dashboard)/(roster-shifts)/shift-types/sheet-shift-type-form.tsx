'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Form, Formik, type FormikHelpers, type FormikProps } from 'formik';
import * as Yup from 'yup';
import {
  Button,
  CustomFormField,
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
import { formatAuditDateTime } from '@/lib/utils/date';
import { calcTotalWorkingHours } from '@/lib/helpers/roster/shift-duration.helper';
import {
  explainShiftTypeWindow,
  rosterWindowErrorMessage,
  type TimeframeSettings
} from '@/lib/helpers/timeframe-policy/timeframe-policy.helper';
import {
  shiftTypeFormValuesToPayload,
  shiftTypeRecordToFormValues
} from '@/lib/mappers/shift-type-form.mapper';
import {
  createShiftTypeAction,
  updateShiftTypeAction
} from '@/app/actions/roster-actions/shift-type.actions';
import type {
  HolidayMode,
  ShiftTypeFormValues,
  ShiftTypeRecord
} from '@/types/roster';
import type { ShiftTypeFormSheetMode } from './shift-types-ui-context';
import { buttonStyles } from '@/lib/utils/common-styles';
import { TIMEFRAME_POLICY_DEFAULTS } from '@/types/timeframe-policy';

type SheetShiftTypeFormProps = {
  open: boolean;
  mode: ShiftTypeFormSheetMode;
  record: ShiftTypeRecord | null;
  onOpenChange: (open: boolean) => void;
  /** Active roster-day start from Settings → Timeframe Policy. */
  timeframeSettings?: TimeframeSettings;
};

const fieldStyleClasses = {
  parentDiv: 'grid grid-cols-1 gap-1.5 items-start',
  labelClassName: 'text-sm text-foreground font-semibold',
  inputClassName: 'w-full'
};

const SHIFT_RULES: {
  id: keyof Pick<
    ShiftTypeFormValues,
    'isOvernight' | 'isNightShift' | 'isActive'
  >;
  title: string;
  description: string;
}[] = [
  {
    id: 'isOvernight',
    title: 'Overnight Shift',
    description: 'Shift crosses midnight into the next calendar day'
  },
  {
    id: 'isNightShift',
    title: 'Night Shift',
    description: 'Eligible for night shift allowance'
  },
  {
    id: 'isActive',
    title: 'Active Status',
    description: 'Available for new shift assignments'
  }
];

const HOLIDAY_HANDLING_OPTIONS: {
  value: HolidayMode;
  title: string;
  description: string;
}[] = [
  {
    value: 'observes',
    title: 'Observes holidays',
    description:
      'Off on gazetted holidays. Auto Assign skips them; holiday duties go through Public Holiday Shifts.'
  },
  {
    value: 'works_through',
    title: 'Works through holidays',
    description:
      'Treated as a normal day, including holidays (e.g. nursing). No Public Holiday Shifts.'
  }
];

const emptyValues: ShiftTypeFormValues = {
  code: '',
  name: '',
  startTime: '07:00',
  endTime: '15:00',
  breakMinutes: '60',
  durationHours: '7',
  graceMinutes: '10',
  lateThresholdMinutes: '15',
  earlyExitThresholdMinutes: '10',
  isOvernight: false,
  isNightShift: false,
  holidayEligible: true,
  holidayMode: 'observes',
  isActive: true
};

function buildValidationSchema(settings: TimeframeSettings) {
  return Yup.object({
  name: Yup.string()
    .required('Name is required')
    .max(150, 'Must be less than 150 characters'),
  startTime: Yup.string().required('Start time is required'),
  endTime: Yup.string()
    .required('End time is required')
    .test('roster-window', rosterWindowErrorMessage(settings), function (endTime) {
        const startTime = this.parent.startTime as string | undefined;
        if (!startTime || !endTime) return true;
        return explainShiftTypeWindow(startTime, endTime, settings).ok;
      }
    ),
  breakMinutes: Yup.number()
    .transform((value, original) => (original === '' ? undefined : value))
    .min(0, 'Must be 0 or greater')
    .required('Break duration is required'),
  graceMinutes: Yup.number()
    .transform((value, original) => (original === '' ? undefined : value))
    .min(0, 'Must be 0 or greater')
    .required('Grace period is required'),
  lateThresholdMinutes: Yup.number()
    .transform((value, original) => (original === '' ? undefined : value))
    .min(0, 'Must be 0 or greater')
    .required('Late threshold is required')
    .test(
      'late-after-grace',
      'Late threshold must be 0 or at least the grace period',
      function (value) {
        const grace = Number(this.parent.graceMinutes);
        if (typeof value !== 'number' || !(value > 0)) return true;
        if (Number.isNaN(grace)) return true;
        return value >= grace;
      }
    ),
  earlyExitThresholdMinutes: Yup.number()
    .transform((value, original) => (original === '' ? undefined : value))
    .min(0, 'Must be 0 or greater')
    .required('Early exit threshold is required')
  });
}

function minutesToClock(total: number): string {
  const day = 24 * 60;
  const m = ((total % day) + day) % day;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/**
 * Plain-language cut-offs for the three timing fields, based on the start time.
 * Mirrors lateLevelFromMinutes: arrival up to start + grace is on time; later arrivals
 * are Late until the late threshold, then Late (Major). Threshold 0 = no major tier.
 */
function describeLatenessWindows(
  startTime: string,
  endTime: string,
  grace: string,
  late: string,
  earlyExit: string
): string[] {
  const [h, m] = (startTime || '').split(':').map(Number);
  const g = Number(grace);
  const l = Number(late);
  const e = Number(earlyExit);
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(g) || g < 0) {
    return [];
  }

  const start = h * 60 + m;
  const onTimeUntil = start + g;
  const lines = [`On time: arrive by ${minutesToClock(onTimeUntil)}.`];

  if (Number.isFinite(l) && l > 0) {
    const majorFrom = start + Math.max(l, g) + 1;
    lines.push(
      `Late: ${minutesToClock(onTimeUntil + 1)} to ${minutesToClock(majorFrom - 1)}.`,
      `Late (Major): from ${minutesToClock(majorFrom)}.`
    );
  } else {
    lines.push(
      `Late: from ${minutesToClock(onTimeUntil + 1)} (Late Threshold is 0, so there is no Major tier).`
    );
  }

  const [eh, em] = (endTime || '').split(':').map(Number);
  if (Number.isFinite(eh) && Number.isFinite(em) && Number.isFinite(e) && e >= 0) {
    const earlyBefore = eh * 60 + em - e;
    lines.push(
      e > 0
        ? `Early exit: leaving before ${minutesToClock(earlyBefore)} (${e} min before the end).`
        : `Early exit: leaving before ${minutesToClock(eh * 60 + em)} (any departure before the end).`
    );
  }
  return lines;
}

function sheetCopy(mode: ShiftTypeFormSheetMode) {
  if (mode === 'edit') {
    return {
      title: 'Edit Shift Type',
      description: 'Update shift timings, thresholds and allowance rules.',
      saveLabel: 'Update'
    };
  }
  if (mode === 'duplicate') {
    return {
      title: 'Duplicate Shift Type',
      description: 'Create a new shift type from an existing definition.',
      saveLabel: 'Duplicate Shift Type'
    };
  }
  return {
    title: 'Add Shift Type',
    description: 'Create a new shift template for hospital rosters.',
    saveLabel: 'Save Shift Type'
  };
}

function AutoDurationSync({
  startTime,
  endTime,
  breakMinutes,
  isOvernight,
  durationHours,
  setFieldValue
}: {
  startTime: string;
  endTime: string;
  breakMinutes: string;
  isOvernight: boolean;
  durationHours: string;
  setFieldValue: FormikProps<ShiftTypeFormValues>['setFieldValue'];
}) {
  const autoHours = calcTotalWorkingHours(
    startTime,
    endTime,
    Number(breakMinutes) || 0,
    isOvernight
  );
  const label = Number.isFinite(autoHours) ? String(autoHours) : '0';

  useEffect(() => {
    if (durationHours !== label) {
      void setFieldValue('durationHours', label);
    }
  }, [
    breakMinutes,
    durationHours,
    endTime,
    isOvernight,
    label,
    setFieldValue,
    startTime
  ]);

  return null;
}

function applyFieldErrors(
  errorMap: Record<string, string | string[] | undefined> | undefined,
  setErrors: FormikHelpers<ShiftTypeFormValues>['setErrors'],
  setTouched: FormikHelpers<ShiftTypeFormValues>['setTouched']
) {
  const fieldErrors: Record<string, string> = {};
  Object.keys(errorMap ?? {}).forEach((key) => {
    if (key === 'message') return;
    const err = errorMap?.[key];
    const msg = Array.isArray(err) ? err[0] : err;
    if (msg) fieldErrors[key] = msg;
  });
  if (Object.keys(fieldErrors).length > 0) {
    setErrors(fieldErrors);
    setTouched(
      Object.keys(fieldErrors).reduce(
        (acc, key) => ({ ...acc, [key]: true }),
        {} as Record<string, boolean>
      )
    );
  }
  return (errorMap?.message as string) ?? undefined;
}

export default function SheetShiftTypeForm({
  open,
  mode,
  record,
  onOpenChange,
  timeframeSettings
}: SheetShiftTypeFormProps) {
  const { toast } = useToast();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const copy = sheetCopy(mode);
  // Duplicate creates a new type, so only an edit of a type in use is locked.
  // Locked: start/end time, break, overnight, night shift and holiday handling
  // (saved duties hold values calculated under them). The server enforces the same list.
  const locked = mode === 'edit' && Boolean(record?.inUse);

  const activeTimeframe: TimeframeSettings = timeframeSettings ?? {
    rosterDayStartMinutes: TIMEFRAME_POLICY_DEFAULTS.rosterDayStartMinutes,
    minRestMinutes: TIMEFRAME_POLICY_DEFAULTS.minRestMinutes
  };
  const validationSchema = useMemo(
    () => buildValidationSchema(activeTimeframe),
    [activeTimeframe.rosterDayStartMinutes, activeTimeframe.minRestMinutes]
  );

  const initialValues = useMemo(() => {
    if (record && (mode === 'edit' || mode === 'duplicate')) {
      return shiftTypeRecordToFormValues(record, {
        duplicate: mode === 'duplicate'
      });
    }
    return {
      ...emptyValues,
      durationHours: String(
        calcTotalWorkingHours(
          emptyValues.startTime,
          emptyValues.endTime,
          Number(emptyValues.breakMinutes),
          emptyValues.isOvernight
        )
      )
    };
  }, [mode, record]);

  const auditCreatedBy =
    mode === 'add' ? '—' : (record?.createdUser?.name ?? '—');
  const auditCreatedAt =
    mode === 'add' ? '—' : formatAuditDateTime(record?.createdAt);
  const auditUpdatedBy =
    mode === 'add' ? '—' : (record?.updatedUser?.name ?? '—');
  const auditUpdatedAt =
    mode === 'add' ? '—' : formatAuditDateTime(record?.updatedAt);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
      >
        <SheetHeader className="shrink-0 space-y-1 border-b border-border bg-background px-6 py-4 pr-14 text-left">
          <SheetTitle>{copy.title}</SheetTitle>
          <SheetDescription>{copy.description}</SheetDescription>
        </SheetHeader>

        <Formik
          initialValues={initialValues}
          enableReinitialize
          validationSchema={validationSchema}
          onSubmit={async (values, helpers) => {
            const mapped = shiftTypeFormValuesToPayload(values);
            try {
              setLoading(true);
              const respond =
                mode === 'edit' && record?.id
                  ? await updateShiftTypeAction(record.id, mapped)
                  : await createShiftTypeAction(mapped);

              if (respond?.isError) {
                const errorMap = respond.errors as Record<
                  string,
                  string | string[] | undefined
                >;
                const message = applyFieldErrors(
                  errorMap,
                  helpers.setErrors,
                  helpers.setTouched
                );
                toast({
                  variant: 'destructive',
                  title: 'Error',
                  description: message ?? 'Shift type could not be saved.'
                });
                return;
              }

              toast({
                variant: 'success',
                title: 'Success',
                description:
                  mode === 'edit'
                    ? 'Shift type updated.'
                    : mode === 'duplicate'
                      ? 'Shift type duplicated.'
                      : 'Shift type created.'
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
                    : 'Shift type could not be saved.'
              });
            } finally {
              setLoading(false);
            }
          }}
        >
          {(formik) => (
            <Form className="flex min-h-0 flex-1 flex-col">
              <AutoDurationSync
                startTime={formik.values.startTime}
                endTime={formik.values.endTime}
                breakMinutes={formik.values.breakMinutes}
                isOvernight={formik.values.isOvernight}
                durationHours={formik.values.durationHours}
                setFieldValue={formik.setFieldValue}
              />
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <CustomFormField
                    id="code"
                    type="text"
                    placeholder="Shift Code (Auto Generated)"
                    value={
                      mode === 'edit'
                        ? formik.values.code
                        : formik.values.code || 'Auto (SHF-n)'
                    }
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required={false}
                    disabled
                    styleClasses={fieldStyleClasses}
                  />
                  <CustomFormField
                    id="name"
                    type="text"
                    placeholder="Shift Name"
                    value={formik.values.name}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required
                    styleClasses={fieldStyleClasses}
                  />
                  <CustomFormField
                    id="startTime"
                    type="time"
                    placeholder="Start Time"
                    value={formik.values.startTime}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required
                    disabled={locked}
                    styleClasses={fieldStyleClasses}
                  />
                  <CustomFormField
                    id="endTime"
                    type="time"
                    placeholder="End Time"
                    value={formik.values.endTime}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required
                    disabled={locked}
                    styleClasses={fieldStyleClasses}
                  />
                  {locked ? (
                    <p className="text-xs text-muted-foreground sm:col-span-2">
                      Start and end times, break duration, overnight, night
                      shift and holiday handling are locked because this shift
                      type is used by assignments, allocations, or amendments.
                      Create a new shift type and deactivate this one to change
                      them.
                    </p>
                  ) : null}
                  <CustomFormField
                    id="breakMinutes"
                    type="number"
                    placeholder="Break Duration (minutes)"
                    value={formik.values.breakMinutes}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required
                    disabled={locked}
                    min={0}
                    styleClasses={fieldStyleClasses}
                  />
                  <CustomFormField
                    id="durationHours"
                    type="text"
                    placeholder="Total Working Hours"
                    value={formik.values.durationHours}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required={false}
                    disabled
                    styleClasses={fieldStyleClasses}
                  />
                  <CustomFormField
                    id="graceMinutes"
                    type="number"
                    placeholder="Grace Period (minutes)"
                    value={formik.values.graceMinutes}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required
                    min={0}
                    styleClasses={fieldStyleClasses}
                  />
                  <CustomFormField
                    id="lateThresholdMinutes"
                    type="number"
                    placeholder="Late Threshold (minutes)"
                    value={formik.values.lateThresholdMinutes}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required
                    min={0}
                    styleClasses={fieldStyleClasses}
                  />
                  <CustomFormField
                    id="earlyExitThresholdMinutes"
                    type="number"
                    placeholder="Early Exit Threshold (minutes)"
                    value={formik.values.earlyExitThresholdMinutes}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required
                    min={0}
                    styleClasses={fieldStyleClasses}
                  />
                  {locked ? (
                    <p className="text-xs text-muted-foreground sm:col-span-2">
                      Grace period and the two thresholds stay editable. A change
                      applies to attendance recomputed from now on, so existing
                      days may be re-classified.
                    </p>
                  ) : null}
                </div>

                {describeLatenessWindows(
                  formik.values.startTime,
                  formik.values.endTime,
                  formik.values.graceMinutes,
                  formik.values.lateThresholdMinutes,
                  formik.values.earlyExitThresholdMinutes
                ).length > 0 ? (
                  <div className="rounded-md border border-dashed border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                    <p className="mb-1 font-medium text-foreground">
                      Attendance cut-offs (from the start time {formik.values.startTime})
                    </p>
                    <ul className="list-disc space-y-0.5 pl-4">
                      {describeLatenessWindows(
                        formik.values.startTime,
                        formik.values.endTime,
                        formik.values.graceMinutes,
                        formik.values.lateThresholdMinutes,
                        formik.values.earlyExitThresholdMinutes
                      ).map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="space-y-2 pt-1">
                  <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Shift Rules
                  </Label>
                  <div className="overflow-hidden rounded-lg border border-border bg-muted/30">
                    {SHIFT_RULES.map((rule, index) => (
                      <div
                        key={rule.id}
                        className={
                          index > 0 ? 'border-t border-border' : undefined
                        }
                      >
                        <div className="flex items-center justify-between gap-4 px-4 py-3">
                          <div className="min-w-0 space-y-0.5">
                            <Label
                              htmlFor={rule.id}
                              className="cursor-pointer text-sm font-semibold text-foreground"
                            >
                              {rule.title}
                            </Label>
                            <p className="text-xs text-muted-foreground">
                              {rule.description}
                            </p>
                          </div>
                          <Switch
                            id={rule.id}
                            checked={formik.values[rule.id]}
                            disabled={
                              locked &&
                              (rule.id === 'isOvernight' ||
                                rule.id === 'isNightShift')
                            }
                            onCheckedChange={(checked) =>
                              formik.setFieldValue(rule.id, checked)
                            }
                            className="shrink-0"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Holiday Handling <span className="text-destructive">*</span>
                  </Label>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {HOLIDAY_HANDLING_OPTIONS.map((option) => {
                      const selected =
                        formik.values.holidayMode === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={selected}
                          disabled={locked}
                          onClick={() => {
                            void formik.setFieldValue('holidayMode', option.value);
                            if (option.value === 'works_through') {
                              void formik.setFieldValue('holidayEligible', false);
                            }
                          }}
                          className={
                            selected
                              ? 'rounded-lg border border-primary bg-primary/5 px-3 py-2.5 text-left ring-1 ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60'
                              : 'rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-left hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-muted/30'
                          }
                        >
                          <p className="text-sm font-semibold text-foreground">
                            {option.title}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {option.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {formik.values.holidayMode === 'observes' ? (
                    <div className="flex items-center justify-between gap-4 overflow-hidden rounded-lg border border-border bg-muted/30 px-4 py-3">
                      <div className="min-w-0 space-y-0.5">
                        <Label
                          htmlFor="holidayEligible"
                          className="cursor-pointer text-sm font-semibold text-foreground"
                        >
                          Public Holiday Eligible
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          Can be picked in Public Holiday Shifts for gazetted holidays
                        </p>
                      </div>
                      <Switch
                        id="holidayEligible"
                        checked={formik.values.holidayEligible}
                        disabled={locked}
                        onCheckedChange={(checked) =>
                          formik.setFieldValue('holidayEligible', checked)
                        }
                        className="shrink-0"
                      />
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Works through holidays: not used in Public Holiday Shifts.
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground sm:grid-cols-2">
                  <p>
                    Created by: {auditCreatedBy}
                    {mode !== 'add' ? ` · ${auditCreatedAt}` : null}
                  </p>
                  <p>
                    Last updated: {auditUpdatedBy}
                    {mode !== 'add' ? ` · ${auditUpdatedAt}` : null}
                  </p>
                </div>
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
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={loading}
                  variant="outline"
                  className={buttonStyles.save}
                >
                  {loading
                    ? mode === 'edit'
                      ? 'Updating...'
                      : 'Saving...'
                    : copy.saveLabel}
                </Button>
              </SheetFooter>
            </Form>
          )}
        </Formik>
      </SheetContent>
    </Sheet>
  );
}
