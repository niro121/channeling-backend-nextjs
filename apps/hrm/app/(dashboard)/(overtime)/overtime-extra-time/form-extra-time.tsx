'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Formik, Form, type FormikHelpers } from 'formik';
import * as Yup from 'yup';
import {
  CirclePlay,
  Info,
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
  createExtraTimeAction,
  deleteExtraTimeAction,
  processStaffShiftAction,
  updateExtraTimeAction
} from '@/app/actions/overtime-actions/overtime-extra-time.actions';
import {
  defaultExtraTimeWindowParts,
  dutyComboboxOptions
} from '@/lib/helpers/overtime/process-staff-shift-form.helper';
import { extraTimeFormValuesToPayload } from '@/lib/mappers/overtime-extra-time-form.mapper';
import {
  EXTRA_TIME_TIME_TYPE_LABELS,
  type ExtraTimeRecord,
  type ExtraTimeTimeType,
  type OvertimeFilterOption,
  type OvertimeProcessShiftDuty
} from '@/types/overtime';

export type ExtraTimeFormValues = {
  formNumber: string;
  staffId: string;
  shiftDate: Date | null;
  shiftId: string;
  rosterAllocationId: string;
  shiftTypeId: string;
  shiftLabel: string;
  timeType: ExtraTimeTimeType | '';
  fromParts: DateTimeParts;
  toParts: DateTimeParts;
  approverId: string;
  comment: string;
  deleteComment: string;
};

type FormExtraTimeProps = {
  staffOptions: OvertimeFilterOption[];
  approverOptions: OvertimeFilterOption[];
  selectedRecord?: ExtraTimeRecord | null;
  onClearSelection?: () => void;
};

const fieldStyleClasses = {
  parentDiv: 'grid grid-cols-1 gap-2 items-start',
  labelClassName: 'text-sm text-black font-semibold capitalize',
  inputClassName: 'w-full'
};

const TIME_TYPE_OPTIONS = [
  { id: 'outTime', name: EXTRA_TIME_TIME_TYPE_LABELS.outTime },
  { id: 'inTime', name: EXTRA_TIME_TIME_TYPE_LABELS.inTime }
];

const emptyValues: ExtraTimeFormValues = {
  formNumber: '',
  staffId: '',
  shiftDate: null,
  shiftId: '',
  rosterAllocationId: '',
  shiftTypeId: '',
  shiftLabel: '',
  timeType: 'outTime',
  fromParts: { ...emptyDateTimeParts },
  toParts: { ...emptyDateTimeParts },
  approverId: '',
  comment: '',
  deleteComment: ''
};

const validationSchema = Yup.object({
  staffId: Yup.string().required('Staff is required'),
  shiftDate: Yup.date().nullable().required('Shift date is required'),
  rosterAllocationId: Yup.string().required(
    'Process staff shift and select a rostered duty'
  ),
  comment: Yup.string().optional(),
  deleteComment: Yup.string().optional()
});

function recordToFormValues(record: ExtraTimeRecord): ExtraTimeFormValues {
  const shiftDate = record.fromAt
    ? new Date(record.fromAt.replace(' ', 'T'))
    : null;
  return {
    formNumber: record.formNumber,
    staffId: record.staffId,
    shiftDate:
      shiftDate && !Number.isNaN(shiftDate.getTime()) ? shiftDate : null,
    shiftId: record.shiftId,
    rosterAllocationId: record.rosterAllocationId ?? '',
    shiftTypeId: record.shiftTypeId ?? '',
    shiftLabel: record.shiftLabel ?? '',
    timeType: record.timeType,
    fromParts: parseDateTimeParts(record.fromAt),
    toParts: parseDateTimeParts(record.toAt),
    approverId: record.approverId,
    comment: record.comment,
    deleteComment: ''
  };
}

function applyDutyToValues(
  values: ExtraTimeFormValues,
  duty: OvertimeProcessShiftDuty,
  shiftDateIso: string
): Partial<ExtraTimeFormValues> {
  const timeType = values.timeType === 'inTime' ? 'inTime' : 'outTime';
  const window = defaultExtraTimeWindowParts({
    shiftDateIso,
    duty,
    timeType
  });
  return {
    rosterAllocationId: duty.rosterAllocationId,
    shiftTypeId: duty.shiftTypeId,
    shiftId: duty.shiftTypeId,
    shiftLabel: duty.shiftLabel,
    fromParts: window.fromParts,
    toParts: window.toParts
  };
}

export default function FormExtraTime({
  staffOptions,
  approverOptions,
  selectedRecord = null,
  onClearSelection
}: FormExtraTimeProps) {
  const { toast } = useToast();
  const router = useRouter();
  const { has } = usePermissions();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [processingShift, setProcessingShift] = useState(false);
  const [dutyOptions, setDutyOptions] = useState<OvertimeProcessShiftDuty[]>(
    []
  );
  const [processedDateIso, setProcessedDateIso] = useState('');
  const canSave =
    has('overtime-requests', 'add') || has('overtime-requests', 'edit');
  const canDelete = has('overtime-requests', 'delete');
  const isEdit = Boolean(selectedRecord?.id);

  const initialValues = useMemo(
    () => (selectedRecord ? recordToFormValues(selectedRecord) : emptyValues),
    [selectedRecord]
  );

  const shiftOptions = useMemo(() => {
    const fromDuties = dutyComboboxOptions(dutyOptions);
    if (
      selectedRecord?.rosterAllocationId &&
      !fromDuties.some((opt) => opt.id === selectedRecord.rosterAllocationId)
    ) {
      return [
        {
          id: selectedRecord.rosterAllocationId,
          name: selectedRecord.shiftLabel || selectedRecord.shiftId || 'Saved shift'
        },
        ...fromDuties
      ];
    }
    return fromDuties;
  }, [dutyOptions, selectedRecord]);

  const handleSubmit = async (
    values: ExtraTimeFormValues,
    { resetForm, setErrors, setTouched }: FormikHelpers<ExtraTimeFormValues>
  ) => {
    const selectedDuty = dutyOptions.find(
      (duty) => duty.rosterAllocationId === values.rosterAllocationId
    );
    const mapped = extraTimeFormValuesToPayload(values, {
      shiftLabel: values.shiftLabel || selectedDuty?.shiftLabel || null,
      rosterAllocationId: values.rosterAllocationId || null,
      shiftTypeId: values.shiftTypeId || selectedDuty?.shiftTypeId || null,
      shiftStart: selectedDuty?.shiftStart || null,
      shiftEnd: selectedDuty?.shiftEnd || null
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
          ? await updateExtraTimeAction(selectedRecord.id, mapped)
          : await createExtraTimeAction(mapped);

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
            (errorMap?.message as string) ?? 'Extra time save unsuccessful.'
        });
        return;
      }

      toast({
        variant: 'success',
        title: 'Success',
        description: isEdit
          ? 'Extra time form updated successfully.'
          : 'Extra time form created successfully.'
      });
      resetForm({ values: emptyValues });
      setDutyOptions([]);
      setProcessedDateIso('');
      onClearSelection?.();
      router.refresh();
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'Extra time save unsuccessful.'
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (deleteComment: string) => {
    if (!selectedRecord?.id) return;
    try {
      setLoading(true);
      const result = await deleteExtraTimeAction(
        selectedRecord.id,
        deleteComment
      );
      if (result.isError) {
        toast({
          variant: 'destructive',
          title: 'Error',
          description:
            (result.errors as { message?: string })?.message ??
            'Extra time delete unsuccessful.'
        });
        return;
      }
      toast({
        variant: 'success',
        title: 'Success',
        description: 'Extra time form deleted successfully.'
      });
      setDeleteOpen(false);
      setDutyOptions([]);
      setProcessedDateIso('');
      onClearSelection?.();
      router.refresh();
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'Extra time delete unsuccessful.'
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Card className="rounded-lg border border-border shadow-sm">
        <CardHeader className="space-y-1.5">
          <CardTitle className="text-lg font-semibold">Extra Time Form</CardTitle>
        </CardHeader>
        <CardContent>
          <Formik
            enableReinitialize
            initialValues={initialValues}
            validationSchema={validationSchema}
            onSubmit={handleSubmit}
          >
            {(formik) => (
              <>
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
                      Auto-generated on save (e.g. AET-12). Shown here after the
                      form is created.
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
                          formik.setFieldValue('shiftTypeId', '');
                          formik.setFieldValue('shiftId', '');
                          formik.setFieldValue('shiftLabel', '');
                          setDutyOptions([]);
                          setProcessedDateIso('');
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
                      formik.setFieldValue('shiftTypeId', '');
                      formik.setFieldValue('shiftId', '');
                      formik.setFieldValue('shiftLabel', '');
                      setDutyOptions([]);
                      setProcessedDateIso('');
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
                      Shift
                      <span className="text-red-600"> *</span>
                    </Label>
                    <div className="flex flex-col gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9 w-full gap-1.5 sm:w-auto"
                        disabled={processingShift}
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
                                title: 'Process staff shift failed',
                                description:
                                  (result.errors as { message?: string })
                                    ?.message ??
                                  'Could not load roster duties.'
                              });
                              return;
                            }

                            const payload = result.data;
                            setDutyOptions(payload.duties);
                            setProcessedDateIso(payload.shiftDate);

                            if (!payload.duties.length) {
                              formik.setFieldValue('rosterAllocationId', '');
                              formik.setFieldValue('shiftTypeId', '');
                              formik.setFieldValue('shiftId', '');
                              formik.setFieldValue('shiftLabel', '');
                              toast({
                                variant: 'destructive',
                                title: 'No rostered duty',
                                description:
                                  'No published or amended roster duty found for this staff and date.'
                              });
                              return;
                            }

                            const warnings: string[] = [];
                            if (payload.onApprovedLeave) {
                              warnings.push('Staff is on approved leave.');
                            }
                            if (payload.weeklyOff) {
                              warnings.push('Date is a weekly off day.');
                            }
                            if (payload.holidayName) {
                              warnings.push(
                                `Gazetted holiday: ${payload.holidayName}.`
                              );
                            }

                            const preferred =
                              payload.duties.find((duty) => !duty.isLeave) ??
                              payload.duties[0];
                            const applied = applyDutyToValues(
                              formik.values,
                              preferred,
                              payload.shiftDate
                            );
                            Object.entries(applied).forEach(([key, value]) => {
                              formik.setFieldValue(key, value);
                            });

                            toast({
                              title:
                                payload.duties.length > 1
                                  ? 'Duties loaded — select a shift'
                                  : 'Staff shift applied',
                              description:
                                warnings.length > 0
                                  ? warnings.join(' ')
                                  : preferred.shiftLabel
                            });
                          } catch (error: unknown) {
                            toast({
                              variant: 'destructive',
                              title: 'Process staff shift failed',
                              description:
                                error instanceof Error
                                  ? error.message
                                  : 'Could not load roster duties.'
                            });
                          } finally {
                            setProcessingShift(false);
                          }
                        }}
                      >
                        <CirclePlay className="h-4 w-4" />
                        Process Staff Shift
                      </Button>
                      <div className="min-w-0 flex-1">
                        <Combobox
                          label="Select shift"
                          options={shiftOptions}
                          value={formik.values.rosterAllocationId}
                          defaultValue=""
                          clearable
                          triggerClassName="w-full max-w-none font-normal!"
                          popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                          onChange={(value) => {
                            const duty = dutyOptions.find(
                              (row) => row.rosterAllocationId === value
                            );
                            if (!duty) {
                              formik.setFieldValue('rosterAllocationId', value);
                              return;
                            }
                            const applied = applyDutyToValues(
                              formik.values,
                              duty,
                              processedDateIso ||
                                (formik.values.shiftDate
                                  ? formik.values.shiftDate
                                      .toISOString()
                                      .slice(0, 10)
                                  : '')
                            );
                            Object.entries(applied).forEach(([key, next]) => {
                              formik.setFieldValue(key, next);
                            });
                          }}
                        />
                      </div>
                    </div>
                    {formik.touched.rosterAllocationId &&
                    formik.errors.rosterAllocationId ? (
                      <p className="text-xs text-destructive">
                        {formik.errors.rosterAllocationId}
                      </p>
                    ) : null}
                  </div>

                  <CustomSelectField
                    id="timeType"
                    placeholder="Time Type"
                    options={TIME_TYPE_OPTIONS}
                    value={formik.values.timeType}
                    onChange={(value) => {
                      formik.setFieldValue('timeType', value);
                      const duty = dutyOptions.find(
                        (row) =>
                          row.rosterAllocationId ===
                          formik.values.rosterAllocationId
                      );
                      if (duty && processedDateIso) {
                        const window = defaultExtraTimeWindowParts({
                          shiftDateIso: processedDateIso,
                          duty,
                          timeType: value as ExtraTimeTimeType
                        });
                        formik.setFieldValue('fromParts', window.fromParts);
                        formik.setFieldValue('toParts', window.toParts);
                      }
                    }}
                    required={false}
                    styleClasses={fieldStyleClasses}
                  />

                  <div className="flex gap-2.5 rounded-lg border border-border bg-muted/40 px-3 py-3 text-xs text-muted-foreground">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
                    <div className="space-y-1.5">
                      <p className="font-semibold text-foreground">
                        Time type guide
                      </p>
                      <ul className="list-disc space-y-1 pl-4">
                        <li>
                          <span className="font-medium text-foreground">
                            outTime
                          </span>{' '}
                          — extra time after the rostered shift ends.
                        </li>
                        <li>
                          <span className="font-medium text-foreground">
                            inTime
                          </span>{' '}
                          — extra time before the rostered shift starts.
                        </li>
                      </ul>
                      <p>
                        Process Staff Shift suggests a 1-hour From/To window.
                        Edit From and To if the claim is longer or shorter.
                      </p>
                    </div>
                  </div>

                  <CustomDateTimePartsField
                    id="fromParts"
                    label="From Time"
                    value={formik.values.fromParts}
                    onChange={(next) => formik.setFieldValue('fromParts', next)}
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

                  <CustomFormField
                    type="textarea"
                    id="comment"
                    placeholder="Comment"
                    value={formik.values.comment}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required={false}
                    styleClasses={fieldStyleClasses}
                  />

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {canSave ? (
                      <Button
                        type="submit"
                        className="h-9 gap-1.5"
                        disabled={loading}
                      >
                        <SaveIcon className="h-4 w-4" />
                        Save
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      className="h-9 gap-1.5"
                      onClick={() => {
                        formik.resetForm({ values: emptyValues });
                        setDutyOptions([]);
                        setProcessedDateIso('');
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
                </Form>
                <CustomAlertDialog
                  open={deleteOpen}
                  handleVisibilityChange={setDeleteOpen}
                  loading={loading}
                  title="Delete extra time form?"
                  description="This action cannot be undone."
                  handleContinue={() =>
                    handleDelete(formik.values.deleteComment)
                  }
                  className={{
                    actionButton: buttonStyles.delete.danger,
                    cancelButton: 'h-9!'
                  }}
                />
              </>
            )}
          </Formik>
        </CardContent>
      </Card>
    </>
  );
}
