'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Form, Formik, type FormikHelpers } from 'formik';
import * as Yup from 'yup';
import { SaveIcon, Trash2, X } from 'lucide-react';
import { formatAuditLine } from '@/lib/helpers/format-audit-line.helper';
import {
  Button,
  CustomAlertDialog,
  CustomFormField,
  CustomSelectField,
  useToast
} from '@archmage/ui';
import { cn } from '@/lib/utils';
import { buttonStyles } from '@/lib/utils/common-styles';
import {
  STAFF_SPECIALITY_STATUS_OPTIONS,
  type StaffSpecialityFormValues
} from '@/types/staff-speciality';
import {
  createStaffSpecialityAction,
  deleteStaffSpecialityAction,
  updateStaffSpecialityAction
} from '@/app/actions/hr-admin-actions/staff-speciality.actions';
import { emptyStaffSpecialityFormValues } from '@/lib/mappers/staff-speciality-form.mapper';
import { useStaffSpecialityUi } from './staff-speciality-ui-context';

const fieldStyleClasses = {
  parentDiv: 'grid grid-cols-1 gap-1.5 items-start',
  labelClassName:
    'text-xs font-medium uppercase tracking-wide text-muted-foreground',
  inputClassName: 'w-full'
};

const validationSchema = Yup.object({
  name: Yup.string().trim().required('Speciality name is required'),
  categoryId: Yup.string().required('Category is required'),
  description: Yup.string().max(200, 'Must be less than 200 characters'),
  status: Yup.string()
    .required('Status is required')
    .oneOf(
      STAFF_SPECIALITY_STATUS_OPTIONS.map((option) => option.id),
      'Select a valid status'
    ),
  sortOrder: Yup.string()
    .required('Sort order is required')
    .matches(/^\d+$/, 'Sort order must be a whole number')
    .test('max', 'Sort order must be less than 10000', (value) => {
      if (!value) return false;
      return Number.parseInt(value, 10) <= 9999;
    })
});

const statusOptions = STAFF_SPECIALITY_STATUS_OPTIONS.map((option) => ({
  id: option.id,
  name: option.name
}));

function withOrphanOption(
  options: Array<{ id: string; name: string }>,
  currentId: string,
  currentName?: string
) {
  if (!currentId) return options;
  if (options.some((option) => option.id === currentId)) return options;
  return [
    {
      id: currentId,
      name: currentName?.trim() ? `${currentName} (inactive/missing)` : currentId
    },
    ...options
  ];
}

export default function SectionStaffSpecialityDetail() {
  const { toast } = useToast();
  const router = useRouter();
  const {
    specialityRecords,
    selectedSpecialityId,
    setSelectedSpecialityId,
    isNewSpeciality,
    setIsNewSpeciality,
    specialityDetailHighlight,
    categoryOptions
  } = useStaffSpecialityUi();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const selectedRecord = useMemo(
    () =>
      specialityRecords.find((record) => record.id === selectedSpecialityId) ??
      null,
    [specialityRecords, selectedSpecialityId]
  );

  const formKey = isNewSpeciality
    ? 'new'
    : (selectedSpecialityId ?? 'empty');
  const initialValues = useMemo<StaffSpecialityFormValues>(() => {
    if (isNewSpeciality || !selectedRecord) {
      return emptyStaffSpecialityFormValues();
    }
    return {
      name: selectedRecord.name,
      code: selectedRecord.code,
      categoryId: selectedRecord.categoryId,
      description: selectedRecord.description,
      status: String(selectedRecord.status),
      sortOrder: String(selectedRecord.sortOrder)
    };
  }, [isNewSpeciality, selectedRecord]);

  const selectCategoryOptions = useMemo(
    () =>
      withOrphanOption(
        categoryOptions,
        selectedRecord?.categoryId ?? '',
        selectedRecord?.categoryName
      ),
    [categoryOptions, selectedRecord]
  );

  useEffect(() => {
    if (!specialityDetailHighlight) return;
    const timer = window.setTimeout(() => {
      document.getElementById('name')?.focus();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [specialityDetailHighlight, formKey]);

  const showEmptyState = !isNewSpeciality && !selectedRecord;

  const handleSave = async (
    values: StaffSpecialityFormValues,
    helpers: FormikHelpers<StaffSpecialityFormValues>
  ) => {
    setSaving(true);
    try {
      const payload = {
        name: values.name.trim(),
        categoryId: values.categoryId,
        description: values.description.trim(),
        status: Number.parseInt(values.status, 10),
        sortOrder: Number.parseInt(values.sortOrder, 10) || 0
      };

      const result =
        isNewSpeciality || !selectedRecord
          ? await createStaffSpecialityAction(payload)
          : await updateStaffSpecialityAction(selectedRecord.id, payload);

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
          title: 'Error',
          description:
            (typeof (errors as any)?.message === 'string' &&
              (errors as any).message) ||
            (typeof (errors as any)?.name?.[0] === 'string' &&
              (errors as any).name[0]) ||
            (typeof (errors as any)?.categoryId?.[0] === 'string' &&
              (errors as any).categoryId[0]) ||
            'Staff speciality save unsuccessful.'
        });
        return;
      }

      setIsNewSpeciality(false);
      setSelectedSpecialityId(result.data.id);
      toast({
        variant: 'success',
        title: 'Success',
        description:
          isNewSpeciality || !selectedRecord
            ? 'Staff speciality was created successfully.'
            : 'Staff speciality was updated successfully.'
      });
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedRecord) return;
    if (selectedRecord.inUse) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description:
          'This speciality is assigned to staff and cannot be deleted.'
      });
      setDeleteOpen(false);
      return;
    }

    setSaving(true);
    try {
      const result = await deleteStaffSpecialityAction(selectedRecord.id);
      if (result.isError) {
        toast({
          variant: 'destructive',
          title: 'Error',
          description:
            (result.errors as { message?: string })?.message ??
            'Staff speciality deletion unsuccessful.'
        });
        setDeleteOpen(false);
        return;
      }

      setDeleteOpen(false);
      setSelectedSpecialityId(null);
      setIsNewSpeciality(false);
      toast({
        variant: 'success',
        title: 'Success',
        description: 'Staff speciality was deleted successfully.'
      });
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      id="staff-speciality-detail-form"
      className={cn(
        'flex h-full min-h-[32rem] flex-col rounded-lg border border-primary/15 bg-card transition-all duration-300',
        specialityDetailHighlight && 'border-primary ring-2 ring-primary/40'
      )}
    >
      <div className="border-b border-primary/10 px-4 py-3">
        <h2 className="text-base font-semibold text-foreground">
          Speciality Details
        </h2>
      </div>

      {showEmptyState ? (
        <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-muted-foreground">
          Select a speciality from the list or click Add to create one.
        </div>
      ) : (
        <Formik
          key={formKey}
          initialValues={initialValues}
          validationSchema={validationSchema}
          enableReinitialize
          onSubmit={handleSave}
        >
          {(formik) => {
            const categoryLabel =
              selectCategoryOptions.find(
                (option) => option.id === formik.values.categoryId
              )?.name ?? '';
            const specialityInUse =
              !isNewSpeciality && Boolean(selectedRecord?.inUse);
            const inUseBanner =
              specialityInUse && selectedRecord
                ? `${selectedRecord.staffCount} staff member(s)`
                : '';

            return (
              <Form
                id="staff-speciality-form"
                className="flex min-h-0 flex-1 flex-col overflow-hidden"
              >
                <div className="flex flex-1 flex-col gap-6 overflow-y-auto p-4">
                  {specialityInUse ? (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-950 dark:text-amber-100">
                      This speciality is in use ({inUseBanner}) and cannot be
                      deleted. Remove it from staff records first. You can still
                      update its details.
                    </div>
                  ) : null}

                  <div className="grid gap-4 md:grid-cols-2">
                    <CustomFormField
                      id="name"
                      type="text"
                      placeholder="Speciality Name"
                      value={formik.values.name}
                      onChange={formik.handleChange}
                      onBlur={formik.handleBlur}
                      required
                      styleClasses={fieldStyleClasses}
                    />

                    <CustomFormField
                      id="code"
                      type="text"
                      placeholder="Auto-generated"
                      value={formik.values.code}
                      onChange={() => undefined}
                      onBlur={() => undefined}
                      disabled
                      required={false}
                      styleClasses={fieldStyleClasses}
                    />
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <CustomSelectField
                      id="categoryId"
                      placeholder="Select Category"
                      value={formik.values.categoryId}
                      onChange={(value) =>
                        formik.setFieldValue('categoryId', value)
                      }
                      required
                      options={selectCategoryOptions}
                      styleClasses={fieldStyleClasses}
                    />

                    <div className="rounded-lg border border-primary/10 bg-muted/40 px-3 py-3">
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Selected Category
                      </p>
                      <p className="mt-1 text-sm text-foreground">
                        {categoryLabel || 'Select a category'}
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <CustomSelectField
                      id="status"
                      placeholder="Status"
                      value={formik.values.status}
                      onChange={(value) =>
                        formik.setFieldValue('status', value)
                      }
                      required
                      options={statusOptions}
                      styleClasses={fieldStyleClasses}
                    />

                    <CustomFormField
                      id="sortOrder"
                      type="number"
                      placeholder="Sort Order"
                      value={formik.values.sortOrder}
                      onChange={formik.handleChange}
                      onBlur={formik.handleBlur}
                      required
                      styleClasses={fieldStyleClasses}
                    />
                  </div>

                  <CustomFormField
                    id="description"
                    type="text"
                    placeholder="Short description..."
                    value={formik.values.description}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required={false}
                    styleClasses={fieldStyleClasses}
                  />

                  <div className="grid gap-3 rounded-lg border border-border bg-muted/40 px-3 py-3 text-xs md:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <span className="font-semibold text-foreground">
                        Created by:
                      </span>
                      <span className="text-muted-foreground">
                        {selectedRecord && !isNewSpeciality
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
                        {selectedRecord && !isNewSpeciality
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
                      if (isNewSpeciality) {
                        setIsNewSpeciality(false);
                        setSelectedSpecialityId(
                          specialityRecords[0]?.id ?? null
                        );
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
                    disabled={
                      !selectedRecord ||
                      isNewSpeciality ||
                      saving ||
                      specialityInUse
                    }
                    className={cn('gap-1.5', buttonStyles.delete.warning)}
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete
                  </Button>
                  <Button
                    type="submit"
                    form="staff-speciality-form"
                    size="sm"
                    className={cn('gap-1.5', buttonStyles.save)}
                    disabled={saving || (!isNewSpeciality && !formik.dirty)}
                  >
                    <SaveIcon className="h-4 w-4" />
                    {isNewSpeciality ? 'Save' : 'Update'}
                  </Button>
                </div>
              </Form>
            );
          }}
        </Formik>
      )}

      <CustomAlertDialog
        open={deleteOpen}
        title="Delete staff speciality?"
        description={
          selectedRecord
            ? `Remove "${selectedRecord.name}" from the staff speciality master? This cannot be undone.`
            : 'Remove this staff speciality?'
        }
        handleVisibilityChange={setDeleteOpen}
        handleContinue={handleDelete}
        loading={saving}
        className={{
          cancelButton: 'h-9',
          actionButton: buttonStyles.delete.danger
        }}
      />
    </div>
  );
}
