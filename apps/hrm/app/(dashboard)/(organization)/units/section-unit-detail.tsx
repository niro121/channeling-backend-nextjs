'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Form, Formik, type FormikHelpers } from 'formik';
import * as Yup from 'yup';
import { SaveIcon, Trash2, X } from 'lucide-react';
import {
  Button,
  Combobox,
  CustomAlertDialog,
  CustomFormField,
  CustomSelectField,
  useToast
} from '@archmage/ui';
import { cn } from '@/lib/utils';
import { formatAuditLine } from '@/lib/helpers/format-audit-line.helper';
import {
  UNIT_STATUS_OPTIONS,
  emptyUnitFormValues,
  type UnitFormValues
} from '@/types/unit';
import {
  createUnitAction,
  deleteUnitAction,
  updateUnitAction
} from '@/app/actions/organization-actions/unit.actions';
import { formValuesToUnitPayload } from '@/lib/mappers/unit-form.mapper';
import { useUnitUi } from './unit-ui-context';
import { buttonStyles } from '@/lib/utils/common-styles';

const fieldStyleClasses = {
  parentDiv: 'grid grid-cols-1 gap-1.5 items-start',
  labelClassName:
    'text-xs font-medium uppercase tracking-wide text-muted-foreground',
  inputClassName: 'w-full'
};

const validationSchema = Yup.object({
  name: Yup.string()
    .trim()
    .max(150, 'Must be less than 150 characters')
    .required('Unit name is required'),
  description: Yup.string().max(500, 'Must be less than 500 characters'),
  departmentId: Yup.string().required('Department is required'),
  status: Yup.string()
    .oneOf(['0', '1'], 'Status must be Unpublish or Publish')
    .required('Status is required')
});

const statusOptions = UNIT_STATUS_OPTIONS.map((opt) => ({
  id: opt.id,
  name: opt.name
}));

export default function SectionUnitDetail() {
  const { toast } = useToast();
  const router = useRouter();
  const {
    records,
    departmentOptions,
    selectedId,
    setSelectedId,
    setRecords,
    isNew,
    setIsNew,
    detailFormHighlight
  } = useUnitUi();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const selectedRecord = useMemo(
    () => records.find((record) => record.id === selectedId) ?? null,
    [records, selectedId]
  );

  const departmentComboboxOptions = useMemo(() => {
    const options = departmentOptions.map((dept) => ({
      id: dept.id,
      name: dept.name
    }));
    if (
      selectedRecord &&
      !options.some((opt) => opt.id === selectedRecord.departmentId)
    ) {
      options.unshift({
        id: selectedRecord.departmentId,
        name: selectedRecord.departmentLabel
      });
    }
    return options;
  }, [departmentOptions, selectedRecord]);

  const formKey = isNew ? 'new' : (selectedId ?? 'empty');
  const initialValues = useMemo<UnitFormValues>(() => {
    if (isNew || !selectedRecord) return emptyUnitFormValues();
    return {
      name: selectedRecord.name,
      description: selectedRecord.description,
      departmentId: selectedRecord.departmentId,
      status: String(selectedRecord.status)
    };
  }, [isNew, selectedRecord]);

  useEffect(() => {
    if (!detailFormHighlight) return;
    const timer = window.setTimeout(() => {
      document.getElementById('name')?.focus();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [detailFormHighlight, formKey]);

  const showEmptyState = !isNew && !selectedRecord;
  const isCreating = isNew || !selectedRecord;

  const handleSave = async (
    values: UnitFormValues,
    helpers: FormikHelpers<UnitFormValues>
  ) => {
    setSaving(true);
    try {
      const payload = formValuesToUnitPayload(values);
      const result = isCreating
        ? await createUnitAction(payload)
        : await updateUnitAction(selectedRecord!.id, payload);

      if (result.isError || !result.data) {
        const errors = result.errors as Record<string, unknown>;
        if (errors && typeof errors === 'object' && !('message' in errors)) {
          const fieldErrors: Record<string, string> = {};
          for (const [key, value] of Object.entries(errors)) {
            if (Array.isArray(value) && value[0]) {
              fieldErrors[key] = String(value[0]);
            }
          }
          if (Object.keys(fieldErrors).length) {
            helpers.setErrors(fieldErrors);
          }
        }
        toast({
          variant: 'destructive',
          title: 'Save failed',
          description:
            (typeof (errors as any)?.message === 'string' &&
              (errors as any).message) ||
            (typeof (errors as any)?.name?.[0] === 'string' &&
              (errors as any).name[0]) ||
            'Unable to save unit.'
        });
        return;
      }

      setRecords((prev) => {
        const nextRecord = result.data!;
        const index = prev.findIndex((record) => record.id === nextRecord.id);
        if (index >= 0) {
          const next = [...prev];
          next[index] = nextRecord;
          return next;
        }
        return [...prev, nextRecord].sort((a, b) =>
          a.name.localeCompare(b.name)
        );
      });
      setIsNew(false);
      setSelectedId(result.data.id);
      toast({
        variant: 'success',
        title: 'Saved',
        description: isCreating
          ? 'Unit was created successfully.'
          : 'Unit was updated successfully.'
      });
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedRecord) return;

    setSaving(true);
    try {
      const result = await deleteUnitAction(selectedRecord.id);
      if (result.isError) {
        toast({
          variant: 'destructive',
          title: 'Cannot delete',
          description:
            (result.errors as { message?: string })?.message ??
            'Unable to delete unit.'
        });
        setDeleteOpen(false);
        return;
      }

      setDeleteOpen(false);
      setSelectedId(null);
      setIsNew(false);
      toast({
        title: 'Deleted',
        description: 'Unit removed.'
      });
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      id="unit-detail-form"
      className={cn(
        'flex h-full min-h-[32rem] flex-col rounded-lg border border-primary/15 bg-card transition-all duration-300',
        detailFormHighlight && 'border-primary ring-2 ring-primary/40'
      )}
    >
      <div className="border-b border-primary/10 px-4 py-3">
        <h2 className="text-base font-semibold text-foreground">Unit Details</h2>
      </div>

      {showEmptyState ? (
        <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-muted-foreground">
          Select a unit from the list or click Add to create one.
        </div>
      ) : (
        <Formik
          key={formKey}
          initialValues={initialValues}
          validationSchema={validationSchema}
          enableReinitialize
          onSubmit={handleSave}
        >
          {(formik) => (
            <Form
              id="unit-form"
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <div className="flex flex-1 flex-col gap-6 overflow-y-auto p-4">
                {departmentOptions.length === 0 && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-3 text-sm text-amber-900 dark:text-amber-100">
                    No published departments found. Publish a department under
                    Organization first, then create units.
                  </div>
                )}

                <div className="grid gap-4 md:grid-cols-2">
                  <CustomFormField
                    id="name"
                    type="text"
                    placeholder="Unit Name"
                    value={formik.values.name}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required
                    styleClasses={fieldStyleClasses}
                  />

                  <div className="rounded-lg border border-primary/10 bg-muted/40 px-3 py-3">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Unit Code
                    </p>
                    <p className="mt-1 font-mono text-sm text-foreground">
                      {isNew || !selectedRecord
                        ? 'Auto-generated on save'
                        : selectedRecord.code}
                    </p>
                  </div>
                </div>

                <CustomFormField
                  id="description"
                  type="textarea"
                  placeholder="Description"
                  value={formik.values.description}
                  onChange={formik.handleChange}
                  onBlur={formik.handleBlur}
                  required={false}
                  styleClasses={fieldStyleClasses}
                />

                <div className="grid gap-4 md:grid-cols-2">
                  <div className={fieldStyleClasses.parentDiv}>
                    <label
                      htmlFor="departmentId"
                      className={fieldStyleClasses.labelClassName}
                    >
                      Select Department
                      <span className="text-red-600"> *</span>
                    </label>
                    <div className={fieldStyleClasses.inputClassName}>
                      <Combobox
                        label="Select Department"
                        options={departmentComboboxOptions}
                        value={formik.values.departmentId}
                        defaultValue=""
                        clearable
                        triggerClassName="w-full max-w-none font-normal!"
                        popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                        onChange={(value) => {
                          formik.setFieldValue('departmentId', value);
                          formik.setFieldTouched('departmentId', true, false);
                        }}
                      />
                    </div>
                    {formik.touched.departmentId && formik.errors.departmentId ? (
                      <p className="text-xs text-destructive">
                        {formik.errors.departmentId}
                      </p>
                    ) : null}
                  </div>

                  <CustomSelectField
                    id="status"
                    placeholder="Status"
                    value={formik.values.status}
                    onChange={(value) => formik.setFieldValue('status', value)}
                    required
                    options={statusOptions}
                    styleClasses={fieldStyleClasses}
                  />
                </div>

                <div className="grid gap-3 rounded-lg border border-border bg-muted/40 px-3 py-3 text-xs md:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <span className="font-semibold text-foreground">
                      Created by:
                    </span>
                    <span className="text-muted-foreground">
                      {selectedRecord && !isNew
                        ? formatAuditLine(
                            selectedRecord.createdByUser.name,
                            selectedRecord.createdByUser.role,
                            selectedRecord.createdAt
                          )
                        : '—'}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="font-semibold text-foreground">
                      Last updated:
                    </span>
                    <span className="text-muted-foreground">
                      {selectedRecord && !isNew
                        ? formatAuditLine(
                            selectedRecord.updatedByUser.name,
                            selectedRecord.updatedByUser.role,
                            selectedRecord.updatedAt
                          )
                        : '—'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-primary/10 px-4 py-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={cn(
                    'w-full sm:w-24 gap-1.5',
                    buttonStyles.cancel.normal
                  )}
                  disabled={saving}
                  onClick={() => {
                    if (isNew) {
                      setIsNew(false);
                      setSelectedId(records[0]?.id ?? null);
                      return;
                    }
                    formik.resetForm();
                  }}
                >
                  <X className="h-4 w-4" />
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDeleteOpen(true)}
                  disabled={!selectedRecord || isNew || saving}
                  className={cn('gap-1.5', buttonStyles.delete.warning)}
                >
                  <Trash2 className="h-4 w-4" />
                  Delete
                </Button>
                <Button
                  type="submit"
                  form="unit-form"
                  size="sm"
                  className={cn('gap-1.5', buttonStyles.save)}
                  disabled={
                    saving ||
                    (isCreating && departmentOptions.length === 0) ||
                    (!isCreating && !formik.dirty)
                  }
                >
                  <SaveIcon className="h-4 w-4" />
                  {isCreating ? 'Save' : 'Update'}
                </Button>
              </div>
            </Form>
          )}
        </Formik>
      )}

      <CustomAlertDialog
        open={deleteOpen}
        title="Delete unit?"
        description={
          selectedRecord
            ? `Remove "${selectedRecord.name}" (${selectedRecord.code})?`
            : 'Remove this unit?'
        }
        handleVisibilityChange={setDeleteOpen}
        handleContinue={handleDelete}
        loading={saving}
        className={{
          actionButton: buttonStyles.delete.danger
        }}
      />
    </div>
  );
}
