'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Formik, Form } from 'formik';
import * as Yup from 'yup';
import { CirclePlay, RotateCcw, SaveIcon, Trash2 } from 'lucide-react';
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
import HolidayAwareDatePickerField from '@/components/custom/holiday-aware-date-picker-field';
import { usePermissions } from '@/components/hooks/use-permissions';
import { buttonStyles } from '@/lib/utils/common-styles';
import { processStaffShiftAction } from '@/app/actions/overtime-actions/overtime-shift.actions';
import {
  createOvernightOtAction,
  deleteOvernightOtAction,
  updateOvernightOtAction
} from '@/app/actions/overtime-actions/overtime-overnight.actions';
import {
  dutiesForRosterOtReview,
  rosterOtReviewHours
} from '@/lib/helpers/overtime/roster-ot-review.helper';
import type {
  OvernightOtRecord,
  OvertimeFilterOption,
  OvertimeProcessShiftDuty
} from '@/types/overtime';

type OvernightOtFormValues = {
  staffId: string;
  shiftDate: Date | null;
  rosterAllocationId: string;
  hours: string;
  approverId: string;
  comment: string;
};

type FormOvernightOtProps = {
  staffOptions: OvertimeFilterOption[];
  approverOptions: OvertimeFilterOption[];
  selectedRecord?: OvernightOtRecord | null;
  onClearSelection?: () => void;
};

const emptyValues: OvernightOtFormValues = {
  staffId: '',
  shiftDate: null,
  rosterAllocationId: '',
  hours: '',
  approverId: '',
  comment: ''
};

const validationSchema = Yup.object({
  staffId: Yup.string().required('Staff is required'),
  shiftDate: Yup.date().nullable().required('Shift date is required'),
  rosterAllocationId: Yup.string().required('Overnight duty is required'),
  comment: Yup.string().max(500, 'Must be less than 500 characters')
});

function valuesFromRecord(record: OvernightOtRecord): OvernightOtFormValues {
  const shiftDate = record.shiftDate ? new Date(record.shiftDate) : null;
  return {
    staffId: record.staffId,
    shiftDate:
      shiftDate && !Number.isNaN(shiftDate.getTime()) ? shiftDate : null,
    rosterAllocationId: record.rosterAllocationId,
    hours: String(record.hours),
    approverId: record.approverId,
    comment: record.comment
  };
}

export default function FormOvernightOt({
  staffOptions,
  approverOptions,
  selectedRecord,
  onClearSelection
}: FormOvernightOtProps) {
  const router = useRouter();
  const { toast } = useToast();
  const { has } = usePermissions();
  const canAdd = has('overtime-requests', 'add');
  const canEdit = has('overtime-requests', 'edit');
  const canDelete = has('overtime-requests', 'delete');
  const [duties, setDuties] = useState<OvertimeProcessShiftDuty[]>([]);
  const [loadingDuties, setLoadingDuties] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const pending = !selectedRecord || selectedRecord.status === 'pending';
  const canSave = selectedRecord ? canEdit && pending : canAdd;

  useEffect(() => {
    setDuties([]);
  }, [selectedRecord?.id]);

  return (
    <Card className="rounded-lg border border-border shadow-sm">
      <CardHeader>
        <CardTitle className="text-lg font-semibold">
          {selectedRecord ? selectedRecord.formNumber : 'New overnight OT'}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <Formik
          enableReinitialize
          initialValues={
            selectedRecord ? valuesFromRecord(selectedRecord) : emptyValues
          }
          validationSchema={validationSchema}
          onSubmit={async (values, helpers) => {
            if (!values.shiftDate) return;
            const payload = {
              staffId: values.staffId,
              shiftDate: values.shiftDate,
              rosterAllocationId: values.rosterAllocationId,
              approverId: values.approverId || null,
              comment: values.comment || null
            };
            const result = selectedRecord
              ? await updateOvernightOtAction(selectedRecord.id, payload)
              : await createOvernightOtAction(payload);
            if (result.isError) {
              toast({
                variant: 'destructive',
                title: 'Could not save',
                description:
                  (result.errors as { message?: string })?.message ??
                  'Overnight OT was not saved.'
              });
              helpers.setSubmitting(false);
              return;
            }
            toast({
              variant: 'success',
              title: 'Saved',
              description: 'Overnight OT hours were copied from the roster.'
            });
            onClearSelection?.();
            helpers.resetForm();
            setDuties([]);
            router.refresh();
          }}
        >
          {(formik) => {
            const dutyOptions = duties.map((duty) => ({
              id: duty.rosterAllocationId,
              name: `${duty.shiftLabel} · ${rosterOtReviewHours(duty)}h`
            }));
            if (
              selectedRecord &&
              !dutyOptions.some(
                (option) => option.id === formik.values.rosterAllocationId
              )
            ) {
              dutyOptions.unshift({
                id: selectedRecord.rosterAllocationId,
                name: `${selectedRecord.shiftLabel} · ${selectedRecord.hours}h`
              });
            }

            return (
              <Form className="space-y-4">
                <div className="space-y-2">
                  <Label>
                    Staff
                    <span className="text-red-600"> *</span>
                  </Label>
                  <div className="w-full">
                    <Combobox
                      label="Staff"
                      options={staffOptions}
                      value={formik.values.staffId}
                      defaultValue=""
                      clearable
                      triggerClassName="w-full max-w-none font-normal!"
                      popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                      onChange={(value) => {
                        formik.setFieldValue('staffId', value);
                        formik.setFieldValue('rosterAllocationId', '');
                        formik.setFieldValue('hours', '');
                        setDuties([]);
                      }}
                      disabled={!pending}
                    />
                  </div>
                </div>
                <HolidayAwareDatePickerField
                  id="shiftDate"
                  placeholder="Shift date"
                  value={formik.values.shiftDate}
                  onChange={(date) => {
                    formik.setFieldValue('shiftDate', date ?? null);
                    formik.setFieldValue('rosterAllocationId', '');
                    formik.setFieldValue('hours', '');
                    setDuties([]);
                  }}
                  onBlur={formik.handleBlur}
                  required
                  disabled={!pending}
                  captionLayout="dropdown"
                  fromYear={2000}
                  toYear={new Date().getFullYear() + 5}
                  error={formik.errors.shiftDate as string | undefined}
                  touched={formik.touched.shiftDate}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 gap-1.5"
                  disabled={!pending || loadingDuties}
                  onClick={async () => {
                    if (!formik.values.staffId || !formik.values.shiftDate) {
                      toast({
                        variant: 'destructive',
                        title: 'Missing details',
                        description: 'Select staff and a shift date first.'
                      });
                      return;
                    }
                    setLoadingDuties(true);
                    const result = await processStaffShiftAction({
                      staffId: formik.values.staffId,
                      shiftDate: formik.values.shiftDate
                    });
                    setLoadingDuties(false);
                    if (result.isError || !result.data) {
                      toast({
                        variant: 'destructive',
                        title: 'Roster not loaded',
                        description:
                          (result.errors as { message?: string })?.message ??
                          'Could not load roster duties.'
                      });
                      return;
                    }
                    const overnightDuties = dutiesForRosterOtReview(
                      result.data.duties,
                      'overnight_ot'
                    );
                    setDuties(overnightDuties);
                    if (overnightDuties.length === 0) {
                      toast({
                        title: 'No overnight OT',
                        description:
                          'This staff member has no overnight shift with OT hours on that date.'
                      });
                    }
                  }}
                >
                  <CirclePlay className="h-4 w-4" />
                  {loadingDuties ? 'Loading…' : 'Load overnight duties'}
                </Button>
                <div className="space-y-2">
                  <Label>
                    Overnight duty
                    <span className="text-red-600"> *</span>
                  </Label>
                  <div className="w-full">
                    <Combobox
                      label="Overnight duty"
                      options={dutyOptions}
                      value={formik.values.rosterAllocationId}
                      defaultValue=""
                      clearable
                      triggerClassName="w-full max-w-none font-normal!"
                      popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                      onChange={(value) => {
                        formik.setFieldValue('rosterAllocationId', value);
                        const duty = duties.find(
                          (row) => row.rosterAllocationId === value
                        );
                        formik.setFieldValue(
                          'hours',
                          duty ? String(rosterOtReviewHours(duty)) : ''
                        );
                      }}
                      disabled={!pending || dutyOptions.length === 0}
                    />
                  </div>
                  {formik.touched.rosterAllocationId &&
                  formik.errors.rosterAllocationId ? (
                    <p className="text-xs text-red-600">
                      {formik.errors.rosterAllocationId}
                    </p>
                  ) : null}
                </div>
                <CustomFormField
                  id="hours"
                  type="text"
                  placeholder="OT hours"
                  value={formik.values.hours}
                  onChange={() => undefined}
                  onBlur={formik.handleBlur}
                  required={false}
                  disabled
                />
                <p className="text-xs text-muted-foreground">
                  Hours are copied from the roster overnight OT hours when you
                  save.
                </p>
                <div className="space-y-2">
                  <Label>Approver</Label>
                  <div className="w-full">
                    <Combobox
                      label="Approver"
                      options={approverOptions}
                      value={formik.values.approverId}
                      defaultValue=""
                      onChange={(value) =>
                        formik.setFieldValue('approverId', value)
                      }
                      disabled={!pending}
                      clearable
                      triggerClassName="w-full max-w-none font-normal!"
                      popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                    />
                  </div>
                </div>
                <CustomFormField
                  id="comment"
                  type="textarea"
                  placeholder="Comment"
                  value={formik.values.comment}
                  onChange={formik.handleChange}
                  onBlur={formik.handleBlur}
                  required={false}
                  disabled={!pending}
                />
                <div className="flex flex-wrap gap-2">
                  {canSave ? (
                    <Button
                      type="submit"
                      className={buttonStyles.save}
                      disabled={formik.isSubmitting}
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
                      formik.resetForm();
                      setDuties([]);
                      onClearSelection?.();
                    }}
                  >
                    <RotateCcw className="h-4 w-4" />
                    Clear
                  </Button>
                  {selectedRecord && pending && canDelete ? (
                    <Button
                      type="button"
                      variant="outline"
                      className={buttonStyles.delete.warning}
                      onClick={() => setDeleteOpen(true)}
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete
                    </Button>
                  ) : null}
                </div>
                <CustomAlertDialog
                  open={deleteOpen}
                  handleVisibilityChange={setDeleteOpen}
                  title="Delete this overnight OT form?"
                  description="Only a pending form can be deleted."
                  loading
                  handleContinue={async () => {
                    if (!selectedRecord) return;
                    const result = await deleteOvernightOtAction(selectedRecord.id);
                    if (result.isError) {
                      toast({
                        variant: 'destructive',
                        title: 'Could not delete',
                        description:
                          (result.errors as { message?: string })?.message ??
                          'Delete failed.'
                      });
                      return;
                    }
                    setDeleteOpen(false);
                    onClearSelection?.();
                    router.refresh();
                  }}
                  className={{
                    actionButton: buttonStyles.delete.danger,
                    cancelButton: 'h-9'
                  }}
                />
              </Form>
            );
          }}
        </Formik>
      </CardContent>
    </Card>
  );
}
