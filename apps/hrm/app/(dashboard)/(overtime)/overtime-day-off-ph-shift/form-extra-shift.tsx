'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Formik, Form, type FormikHelpers } from 'formik';
import * as Yup from 'yup';
import {
  CirclePlay,
  Info,
  Loader2,
  RotateCcw,
  SaveIcon,
  Trash2
} from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Combobox,
  CustomAlertDialog,
  CustomFormField,
  CustomSelectField,
  Label,
  useToast
} from '@archmage/ui';
import { usePermissions } from '@/components/hooks/use-permissions';
import { formatAuditLine } from '@/lib/helpers/format-audit-line.helper';
import { buttonStyles } from '@/lib/utils/common-styles';
import HolidayAwareDatePickerField from '@/components/custom/holiday-aware-date-picker-field';
import {
  CustomDateTimePartsField,
  emptyDateTimeParts,
  parseDateTimeParts,
  type DateTimeParts
} from '@/components/custom/custom-datetime-parts';
import {
  createDayOffPhAction,
  deleteDayOffPhAction,
  updateDayOffPhAction
} from '@/app/actions/overtime-actions/overtime-day-off-ph.actions';
import { processStaffShiftAction } from '@/app/actions/overtime-actions/overtime-extra-time.actions';
import { dayOffPhFormValuesToPayload } from '@/lib/mappers/overtime-day-off-ph-form.mapper';
import {
  civilIsoPlusDays,
  isOvernightShiftTimes,
  partsFromCivilAndHhMm
} from '@/lib/helpers/overtime/process-staff-shift-form.helper';
import {
  DAY_OFF_PH_TYPE_LABELS,
  type DayOffPhRecord,
  type DayOffPhType,
  type OvertimeFilterOption
} from '@/types/overtime';

export type ExtraShiftFormValues = {
  formNumber: string;
  staffId: string;
  shiftDate: Date | null;
  shiftType: DayOffPhType | '';
  fromParts: DateTimeParts;
  toParts: DateTimeParts;
  approverId: string;
  approvedDate: Date | null;
  deleteComment: string;
  rosterAllocationId: string;
  holidayId: string;
  shiftStart: string;
  shiftEnd: string;
};

type FormExtraShiftProps = {
  staffOptions: OvertimeFilterOption[];
  approverOptions: OvertimeFilterOption[];
  selectedRecord?: DayOffPhRecord | null;
  onClearSelection?: () => void;
};

const fieldStyleClasses = {
  parentDiv: 'grid grid-cols-1 gap-2 items-start',
  labelClassName: 'text-sm text-black font-semibold capitalize',
  inputClassName: 'w-full'
};

const SHIFT_TYPE_OPTIONS = [
  { id: 'DO', name: DAY_OFF_PH_TYPE_LABELS.DO },
  { id: 'PH', name: DAY_OFF_PH_TYPE_LABELS.PH }
];

const emptyValues: ExtraShiftFormValues = {
  formNumber: '',
  staffId: '',
  shiftDate: null,
  shiftType: 'DO',
  fromParts: { ...emptyDateTimeParts },
  toParts: { ...emptyDateTimeParts },
  approverId: '',
  approvedDate: null,
  deleteComment: '',
  rosterAllocationId: '',
  holidayId: '',
  shiftStart: '',
  shiftEnd: ''
};

const validationSchema = Yup.object({
  staffId: Yup.string().required('Staff is required'),
  shiftDate: Yup.date().nullable().required('Shift date is required'),
  shiftType: Yup.string().required('Type is required'),
  deleteComment: Yup.string().optional()
});

function recordToFormValues(record: DayOffPhRecord): ExtraShiftFormValues {
  const shiftDate = record.fromAt
    ? new Date(record.fromAt.replace(' ', 'T'))
    : null;
  const approvedDate = record.approvedDate
    ? new Date(record.approvedDate.replace(' ', 'T'))
    : record.approvedAt
      ? new Date(record.approvedAt.replace(' ', 'T'))
      : null;
  return {
    formNumber: record.formNumber,
    staffId: record.staffId,
    shiftDate:
      shiftDate && !Number.isNaN(shiftDate.getTime()) ? shiftDate : null,
    shiftType: record.shiftType === 'PH' ? 'PH' : 'DO',
    fromParts: parseDateTimeParts(record.fromAt),
    toParts: parseDateTimeParts(record.toAt),
    approverId: record.approverId,
    approvedDate:
      approvedDate && !Number.isNaN(approvedDate.getTime())
        ? approvedDate
        : null,
    deleteComment: '',
    rosterAllocationId: record.rosterAllocationId ?? '',
    holidayId: record.holidayId ?? '',
    shiftStart: record.shiftStart ?? '',
    shiftEnd: record.shiftEnd ?? ''
  };
}

export default function FormExtraShift({
  staffOptions,
  approverOptions,
  selectedRecord = null,
  onClearSelection
}: FormExtraShiftProps) {
  const { toast } = useToast();
  const router = useRouter();
  const { has } = usePermissions();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [processingShift, setProcessingShift] = useState(false);
  const canSave =
    has('overtime-requests', 'add') || has('overtime-requests', 'edit');
  const canDelete = has('overtime-requests', 'delete');
  const isEdit = Boolean(selectedRecord?.id);

  const initialValues = useMemo(
    () => (selectedRecord ? recordToFormValues(selectedRecord) : emptyValues),
    [selectedRecord]
  );

  const handleSubmit = async (
    values: ExtraShiftFormValues,
    { resetForm, setErrors, setTouched }: FormikHelpers<ExtraShiftFormValues>
  ) => {
    const mapped = dayOffPhFormValuesToPayload(values, {
      rosterAllocationId: values.rosterAllocationId || null,
      holidayId: values.holidayId || null,
      shiftStart: values.shiftStart || null,
      shiftEnd: values.shiftEnd || null
    });
    if ('error' in mapped) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: mapped.error
      });
      return;
    }

    try {
      setLoading(true);
      const respond =
        isEdit && selectedRecord?.id
          ? await updateDayOffPhAction(selectedRecord.id, mapped)
          : await createDayOffPhAction(mapped);

      if (respond?.isError) {
        const errorMap = respond.errors as Record<
          string,
          string | string[] | undefined
        >;
        const fieldErrors: Record<string, string> = {};
        Object.keys(errorMap ?? {}).forEach((key) => {
          if (key === 'message') return;
          const err = errorMap[key];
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
        toast({
          variant: 'destructive',
          title: 'Error',
          description:
            (errorMap?.message as string) ??
            'Day Off / PH shift save unsuccessful.'
        });
        return;
      }

      toast({
        variant: 'success',
        title: 'Success',
        description: isEdit
          ? 'Day Off / PH shift form updated.'
          : 'Day Off / PH shift form created.'
      });
      resetForm({ values: emptyValues });
      onClearSelection?.();
      router.refresh();
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'Day Off / PH shift save unsuccessful.'
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (deleteComment: string) => {
    if (!selectedRecord?.id) return;
    try {
      setLoading(true);
      const result = await deleteDayOffPhAction(
        selectedRecord.id,
        deleteComment
      );
      if (result.isError) {
        toast({
          variant: 'destructive',
          title: 'Error',
          description:
            (result.errors as { message?: string })?.message ??
            'Day Off / PH shift delete unsuccessful.'
        });
        return;
      }
      toast({
        variant: 'success',
        title: 'Success',
        description: 'Day Off / PH shift form deleted.'
      });
      setDeleteOpen(false);
      onClearSelection?.();
      router.refresh();
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'Day Off / PH shift delete unsuccessful.'
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Card className="rounded-lg border border-border shadow-sm">
        <CardHeader className="space-y-1.5">
          <CardTitle className="text-lg font-semibold">
            Day Off / PH Shift Form
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Formik
            enableReinitialize
            initialValues={initialValues}
            validationSchema={validationSchema}
            onSubmit={handleSubmit}
          >
            {(formik) => (
              <Form className="space-y-4">
                <div className="space-y-1.5">
                  <CustomFormField
                    type="text"
                    id="formNumber"
                    placeholder="Form Number"
                    value={formik.values.formNumber}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required={false}
                    disabled
                    styleClasses={fieldStyleClasses}
                  />
                  <p className="text-xs text-muted-foreground">
                    Auto-generated on save from type (e.g. DO-12 or PH-12). Shown
                    here after the form is created.
                  </p>
                </div>

                <div className={fieldStyleClasses.parentDiv}>
                  <Label className={fieldStyleClasses.labelClassName}>
                    Staff
                    <span className="text-red-600"> *</span>
                  </Label>
                  <div className={fieldStyleClasses.inputClassName}>
                    <Combobox
                      label="Select Staff"
                      options={staffOptions}
                      value={formik.values.staffId}
                      defaultValue=""
                      clearable
                      triggerClassName="w-full max-w-none font-normal!"
                      popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                      onChange={(value) => {
                        formik.setFieldValue('staffId', value);
                        formik.setFieldValue('rosterAllocationId', '');
                        formik.setFieldValue('holidayId', '');
                        formik.setFieldValue('shiftStart', '');
                        formik.setFieldValue('shiftEnd', '');
                      }}
                    />
                  </div>
                  {formik.touched.staffId && formik.errors.staffId ? (
                    <p className="text-xs text-destructive">
                      {formik.errors.staffId}
                    </p>
                  ) : null}
                </div>

                <HolidayAwareDatePickerField
                  id="shiftDate"
                  placeholder="Shift Date"
                  value={formik.values.shiftDate}
                  onChange={(date) => {
                    formik.setFieldValue('shiftDate', date ?? null);
                    formik.setFieldValue('rosterAllocationId', '');
                    formik.setFieldValue('holidayId', '');
                    formik.setFieldValue('shiftStart', '');
                    formik.setFieldValue('shiftEnd', '');
                  }}
                  onBlur={formik.handleBlur}
                  required
                  styleClasses={fieldStyleClasses}
                  error={formik.errors.shiftDate as string | undefined}
                  touched={formik.touched.shiftDate}
                  captionLayout="dropdown"
                  fromYear={2000}
                  toYear={new Date().getFullYear() + 5}
                />

                <div className="space-y-2">
                  <Label className={fieldStyleClasses.labelClassName}>
                    Type
                    <span className="text-red-600"> *</span>
                  </Label>
                  <div className="flex flex-col gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9 w-full gap-1.5 sm:w-auto"
                      disabled={processingShift || loading}
                      onClick={async () => {
                        if (
                          !formik.values.staffId ||
                          !formik.values.shiftDate
                        ) {
                          toast({
                            variant: 'destructive',
                            title: 'Missing details',
                            description:
                              'Select staff and shift date before processing the staff shift.'
                          });
                          return;
                        }

                        try {
                          setProcessingShift(true);
                          const result = await processStaffShiftAction({
                            staffId: formik.values.staffId,
                            shiftDate: formik.values.shiftDate
                          });

                          if (result.isError || !result.data) {
                            toast({
                              variant: 'destructive',
                              title: 'Error',
                              description:
                                (result.errors as { message?: string })
                                  ?.message ??
                                'Failed to process staff shift.'
                            });
                            return;
                          }

                          const payload = result.data;
                          const duty = payload.duties[0];
                          if (!duty) {
                            formik.setFieldValue('rosterAllocationId', '');
                            formik.setFieldValue('shiftStart', '');
                            formik.setFieldValue('shiftEnd', '');
                            formik.setFieldValue(
                              'holidayId',
                              payload.holidayId ?? ''
                            );
                            if (payload.holidayName) {
                              formik.setFieldValue('shiftType', 'PH');
                            }
                            toast({
                              title: 'No roster duty',
                              description: payload.holidayName
                                ? `Public holiday: ${payload.holidayName}. Enter From/To manually.`
                                : 'No published roster duty for this date. Enter From/To manually.'
                            });
                            return;
                          }

                          const overnight = isOvernightShiftTimes(
                            duty.shiftStart,
                            duty.shiftEnd
                          );
                          formik.setFieldValue(
                            'rosterAllocationId',
                            duty.rosterAllocationId
                          );
                          formik.setFieldValue('shiftStart', duty.shiftStart);
                          formik.setFieldValue('shiftEnd', duty.shiftEnd);
                          formik.setFieldValue(
                            'holidayId',
                            payload.holidayId ?? duty.holidayId ?? ''
                          );
                          if (payload.holidayName || duty.holidayName) {
                            formik.setFieldValue('shiftType', 'PH');
                          }
                          formik.setFieldValue(
                            'fromParts',
                            partsFromCivilAndHhMm(
                              payload.shiftDate,
                              duty.shiftStart
                            )
                          );
                          formik.setFieldValue(
                            'toParts',
                            partsFromCivilAndHhMm(
                              overnight
                                ? civilIsoPlusDays(payload.shiftDate, 1)
                                : payload.shiftDate,
                              duty.shiftEnd
                            )
                          );
                          toast({
                            title: 'Staff shift processed',
                            description: duty.shiftLabel
                          });
                        } catch (error: unknown) {
                          toast({
                            variant: 'destructive',
                            title: 'Error',
                            description:
                              error instanceof Error
                                ? error.message
                                : 'Failed to process staff shift.'
                          });
                        } finally {
                          setProcessingShift(false);
                        }
                      }}
                    >
                      {processingShift ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CirclePlay className="h-4 w-4" />
                      )}
                      Process Staff Shift
                    </Button>
                    <CustomSelectField
                      id="shiftType"
                      placeholder="Type"
                      options={SHIFT_TYPE_OPTIONS}
                      value={formik.values.shiftType}
                      onChange={(value) =>
                        formik.setFieldValue('shiftType', value)
                      }
                      required
                      styleClasses={{
                        ...fieldStyleClasses,
                        labelClassName: 'sr-only'
                      }}
                    />
                  </div>
                  <div className="flex gap-2.5 rounded-lg border border-border bg-muted/40 px-3 py-3 text-xs text-muted-foreground">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
                    <div className="space-y-1.5">
                      <p className="font-semibold text-foreground">
                        Type guide
                      </p>
                      <ul className="list-disc space-y-1 pl-4">
                        <li>
                          <span className="font-medium text-foreground">DO</span>{' '}
                          — worked on a rostered day off.
                        </li>
                        <li>
                          <span className="font-medium text-foreground">PH</span>{' '}
                          — worked on a gazetted public holiday.
                        </li>
                      </ul>
                      <p>
                        Process Staff Shift fills From/To from a published roster
                        duty when available. Edit From and To if the claim
                        differs.
                      </p>
                    </div>
                  </div>
                </div>

                <CustomDateTimePartsField
                  id="fromParts"
                  label="From Time"
                  value={formik.values.fromParts}
                  onChange={(next) => formik.setFieldValue('fromParts', next)}
                  showCombined
                />

                <CustomDateTimePartsField
                  id="toParts"
                  label="To Time"
                  value={formik.values.toParts}
                  onChange={(next) => formik.setFieldValue('toParts', next)}
                  showCombined
                />

                <div className={fieldStyleClasses.parentDiv}>
                  <Label className={fieldStyleClasses.labelClassName}>
                    Approved Staff
                  </Label>
                  <div className={fieldStyleClasses.inputClassName}>
                    <Combobox
                      label="Search approver"
                      options={approverOptions}
                      value={formik.values.approverId}
                      defaultValue=""
                      clearable
                      triggerClassName="w-full max-w-none font-normal!"
                      popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                      onChange={(value) =>
                        formik.setFieldValue('approverId', value)
                      }
                    />
                  </div>
                </div>

                <HolidayAwareDatePickerField
                  id="approvedDate"
                  placeholder="Approved Date"
                  value={formik.values.approvedDate}
                  onChange={(date) =>
                    formik.setFieldValue('approvedDate', date ?? null)
                  }
                  onBlur={formik.handleBlur}
                  required={false}
                  styleClasses={fieldStyleClasses}
                  captionLayout="dropdown"
                  fromYear={2000}
                  toYear={new Date().getFullYear() + 5}
                />

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  {canSave ? (
                    <Button
                      type="submit"
                      className="h-9 gap-1.5"
                      disabled={loading || processingShift}
                    >
                      {loading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <SaveIcon className="h-4 w-4" />
                      )}
                      Save
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    className="h-9 gap-1.5"
                    disabled={loading}
                    onClick={() => {
                      formik.resetForm({ values: emptyValues });
                      onClearSelection?.();
                    }}
                  >
                    <RotateCcw className="h-4 w-4" />
                    Clear
                  </Button>
                </div>

                {canDelete && isEdit ? (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <Button
                      type="button"
                      variant="outline"
                      className="h-9 gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={loading}
                      onClick={() => setDeleteOpen(true)}
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete
                    </Button>
                    <div className="min-w-0 flex-1">
                      <CustomFormField
                        type="text"
                        id="deleteComment"
                        placeholder="Delete Comment"
                        value={formik.values.deleteComment}
                        onChange={formik.handleChange}
                        onBlur={formik.handleBlur}
                        required={false}
                        styleClasses={fieldStyleClasses}
                      />
                    </div>
                  </div>
                ) : null}

                <div className="flex gap-2 rounded-lg border border-border bg-muted/40 px-3 py-3 text-xs">
                  <div className="flex flex-1 flex-col gap-1">
                    <span className="shrink-0 font-semibold text-foreground">
                      Created by:
                    </span>
                    <span className="text-muted-foreground">
                      {formatAuditLine(
                        selectedRecord?.createdByName,
                        selectedRecord?.createdByPosition,
                        selectedRecord?.createdAt
                      )}
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col gap-1">
                    <span className="shrink-0 font-semibold text-foreground">
                      Last updated:
                    </span>
                    <span className="text-muted-foreground">
                      {formatAuditLine(
                        selectedRecord?.updatedByName,
                        selectedRecord?.updatedByPosition,
                        selectedRecord?.updatedAt
                      )}
                    </span>
                  </div>
                </div>

                <CustomAlertDialog
                  open={deleteOpen}
                  handleVisibilityChange={setDeleteOpen}
                  loading={loading}
                  title="Delete Day Off / PH shift form?"
                  description={`This will delete ${selectedRecord?.formNumber ?? 'this form'}. This action cannot be undone.`}
                  handleContinue={() => {
                    void handleDelete(formik.values.deleteComment);
                  }}
                  className={{
                    actionButton: buttonStyles.delete.danger,
                    cancelButton: 'h-9!'
                  }}
                />
              </Form>
            )}
          </Formik>
        </CardContent>
      </Card>
    </>
  );
}
