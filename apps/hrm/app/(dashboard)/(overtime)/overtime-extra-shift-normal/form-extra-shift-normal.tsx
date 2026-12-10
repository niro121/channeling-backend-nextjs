'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Formik, Form, type FormikHelpers } from 'formik';
import * as Yup from 'yup';
import { Info, Loader2, RotateCcw, SaveIcon, Trash2 } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Combobox,
  CustomAlertDialog,
  CustomFormField,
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
  createExtraShiftNormalAction,
  deleteExtraShiftNormalAction,
  updateExtraShiftNormalAction
} from '@/app/actions/overtime-actions/overtime-extra-shift-normal.actions';
import { extraShiftNormalFormValuesToPayload } from '@/lib/mappers/overtime-extra-shift-normal-form.mapper';
import type {
  ExtraShiftNormalRecord,
  OvertimeFilterOption
} from '@/types/overtime';

export type ExtraShiftNormalFormValues = {
  formNumber: string;
  staffId: string;
  shiftDate: Date | null;
  fromParts: DateTimeParts;
  toParts: DateTimeParts;
  approverId: string;
  approvedDate: Date | null;
  comment: string;
  deleteComment: string;
};

type FormExtraShiftNormalProps = {
  staffOptions: OvertimeFilterOption[];
  approverOptions: OvertimeFilterOption[];
  selectedRecord?: ExtraShiftNormalRecord | null;
  onClearSelection?: () => void;
};

const fieldStyleClasses = {
  parentDiv: 'grid grid-cols-1 gap-2 items-start',
  labelClassName: 'text-sm text-black font-semibold capitalize',
  inputClassName: 'w-full'
};

const emptyValues: ExtraShiftNormalFormValues = {
  formNumber: '',
  staffId: '',
  shiftDate: null,
  fromParts: { ...emptyDateTimeParts },
  toParts: { ...emptyDateTimeParts },
  approverId: '',
  approvedDate: null,
  comment: '',
  deleteComment: ''
};

const validationSchema = Yup.object({
  staffId: Yup.string().required('Staff is required'),
  shiftDate: Yup.date().nullable().required('Shift date is required'),
  comment: Yup.string().optional(),
  deleteComment: Yup.string().optional()
});

function recordToFormValues(
  record: ExtraShiftNormalRecord
): ExtraShiftNormalFormValues {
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
    fromParts: parseDateTimeParts(record.fromAt),
    toParts: parseDateTimeParts(record.toAt),
    approverId: record.approverId,
    approvedDate:
      approvedDate && !Number.isNaN(approvedDate.getTime())
        ? approvedDate
        : null,
    comment: record.comment,
    deleteComment: ''
  };
}

export default function FormExtraShiftNormal({
  staffOptions,
  approverOptions,
  selectedRecord = null,
  onClearSelection
}: FormExtraShiftNormalProps) {
  const { toast } = useToast();
  const router = useRouter();
  const { has } = usePermissions();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const canSave =
    has('overtime-requests', 'add') || has('overtime-requests', 'edit');
  const canDelete = has('overtime-requests', 'delete');
  const isEdit = Boolean(selectedRecord?.id);

  const initialValues = useMemo(
    () => (selectedRecord ? recordToFormValues(selectedRecord) : emptyValues),
    [selectedRecord]
  );

  const handleSubmit = async (
    values: ExtraShiftNormalFormValues,
    {
      resetForm,
      setErrors,
      setTouched
    }: FormikHelpers<ExtraShiftNormalFormValues>
  ) => {
    const mapped = extraShiftNormalFormValuesToPayload(values);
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
          ? await updateExtraShiftNormalAction(selectedRecord.id, mapped)
          : await createExtraShiftNormalAction(mapped);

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
            (errorMap?.message as string) ?? 'Extra shift save unsuccessful.'
        });
        return;
      }

      toast({
        variant: 'success',
        title: 'Success',
        description: isEdit
          ? 'Extra shift form updated.'
          : 'Extra shift form created.'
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
            : 'Extra shift save unsuccessful.'
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (deleteComment: string) => {
    if (!selectedRecord?.id) return;
    try {
      setLoading(true);
      const result = await deleteExtraShiftNormalAction(
        selectedRecord.id,
        deleteComment
      );
      if (result.isError) {
        toast({
          variant: 'destructive',
          title: 'Error',
          description:
            (result.errors as { message?: string })?.message ??
            'Extra shift delete unsuccessful.'
        });
        return;
      }
      toast({
        variant: 'success',
        title: 'Success',
        description: 'Extra shift form deleted.'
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
            : 'Extra shift delete unsuccessful.'
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Card className="rounded-lg border border-border shadow-sm">
        <CardHeader className="space-y-1.5">
          <CardTitle className="text-lg font-semibold">Extra Shift Form</CardTitle>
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
                      Auto-generated on save (e.g. ES-12). Shown here after the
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
                        onChange={(value) =>
                          formik.setFieldValue('staffId', value)
                        }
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
                    onChange={(date) =>
                      formik.setFieldValue('shiftDate', date ?? null)
                    }
                    onBlur={formik.handleBlur}
                    required
                    styleClasses={fieldStyleClasses}
                    error={formik.errors.shiftDate as string | undefined}
                    touched={formik.touched.shiftDate}
                    captionLayout="dropdown"
                    fromYear={2000}
                    toYear={new Date().getFullYear() + 5}
                  />

                  <div className="flex gap-2.5 rounded-lg border border-border bg-muted/40 px-3 py-3 text-xs text-muted-foreground">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
                    <div className="space-y-1.5">
                      <p className="font-semibold text-foreground">
                        Extra shift guide
                      </p>
                      <p>
                        Use this form for a full extra shift on a normal working
                        day (not day-off or public-holiday OT). Enter the claimed
                        From and To window below.
                      </p>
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
                </Form>

                <CustomAlertDialog
                  open={deleteOpen}
                  handleVisibilityChange={setDeleteOpen}
                  loading={loading}
                  title="Delete extra shift form?"
                  description={`This will delete ${selectedRecord?.formNumber ?? 'this form'}. This action cannot be undone.`}
                  handleContinue={() => {
                    void handleDelete(formik.values.deleteComment);
                  }}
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
