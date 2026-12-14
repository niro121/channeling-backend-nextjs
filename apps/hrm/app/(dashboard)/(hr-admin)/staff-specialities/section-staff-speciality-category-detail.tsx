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
  STAFF_SPECIALITY_CATEGORY_STATUS_OPTIONS,
  type StaffSpecialityCategoryFormValues
} from '@/types/staff-speciality-category';
import {
  createStaffSpecialityCategoryAction,
  deleteStaffSpecialityCategoryAction,
  updateStaffSpecialityCategoryAction
} from '@/app/actions/hr-admin-actions/staff-speciality-category.actions';
import { emptyStaffSpecialityCategoryFormValues } from '@/lib/mappers/staff-speciality-category-form.mapper';
import { useStaffSpecialityUi } from './staff-speciality-ui-context';

const fieldStyleClasses = {
  parentDiv: 'grid grid-cols-1 gap-1.5 items-start',
  labelClassName:
    'text-xs font-medium uppercase tracking-wide text-muted-foreground',
  inputClassName: 'w-full'
};

const validationSchema = Yup.object({
  name: Yup.string().trim().required('Category name is required'),
  description: Yup.string().max(200, 'Must be less than 200 characters'),
  status: Yup.string()
    .required('Status is required')
    .oneOf(
      STAFF_SPECIALITY_CATEGORY_STATUS_OPTIONS.map((option) => option.id),
      'Select a valid status'
    )
});

const statusOptions = STAFF_SPECIALITY_CATEGORY_STATUS_OPTIONS.map((option) => ({
  id: option.id,
  name: option.name
}));

export default function SectionStaffSpecialityCategoryDetail() {
  const { toast } = useToast();
  const router = useRouter();
  const {
    categoryRecords,
    selectedCategoryId,
    setSelectedCategoryId,
    isNewCategory,
    setIsNewCategory,
    categoryDetailHighlight
  } = useStaffSpecialityUi();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const selectedRecord = useMemo(
    () =>
      categoryRecords.find((record) => record.id === selectedCategoryId) ??
      null,
    [categoryRecords, selectedCategoryId]
  );

  const formKey = isNewCategory ? 'new' : (selectedCategoryId ?? 'empty');
  const initialValues = useMemo<StaffSpecialityCategoryFormValues>(() => {
    if (isNewCategory || !selectedRecord) {
      return emptyStaffSpecialityCategoryFormValues();
    }
    return {
      name: selectedRecord.name,
      code: selectedRecord.code,
      description: selectedRecord.description,
      status: String(selectedRecord.status)
    };
  }, [isNewCategory, selectedRecord]);

  useEffect(() => {
    if (!categoryDetailHighlight) return;
    const timer = window.setTimeout(() => {
      document.getElementById('name')?.focus();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [categoryDetailHighlight, formKey]);

  const showEmptyState = !isNewCategory && !selectedRecord;

  const handleSave = async (
    values: StaffSpecialityCategoryFormValues,
    helpers: FormikHelpers<StaffSpecialityCategoryFormValues>
  ) => {
    if (!isNewCategory && selectedRecord?.inUse) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'This category is in use and cannot be modified.'
      });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: values.name.trim(),
        description: values.description.trim(),
        status: Number.parseInt(values.status, 10)
      };

      const result =
        isNewCategory || !selectedRecord
          ? await createStaffSpecialityCategoryAction(payload)
          : await updateStaffSpecialityCategoryAction(
              selectedRecord.id,
              payload
            );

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
            'Category save unsuccessful.'
        });
        return;
      }

      setIsNewCategory(false);
      setSelectedCategoryId(result.data.id);
      toast({
        variant: 'success',
        title: 'Success',
        description:
          isNewCategory || !selectedRecord
            ? 'Category was created successfully.'
            : 'Category was updated successfully.'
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
        description: 'This category is in use and cannot be deleted.'
      });
      setDeleteOpen(false);
      return;
    }

    setSaving(true);
    try {
      const result = await deleteStaffSpecialityCategoryAction(
        selectedRecord.id
      );
      if (result.isError) {
        toast({
          variant: 'destructive',
          title: 'Error',
          description:
            (result.errors as { message?: string })?.message ??
            'Category deletion unsuccessful.'
        });
        setDeleteOpen(false);
        return;
      }

      setDeleteOpen(false);
      setSelectedCategoryId(null);
      setIsNewCategory(false);
      toast({
        variant: 'success',
        title: 'Success',
        description: 'Category was deleted successfully.'
      });
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      id="staff-speciality-category-detail-form"
      className={cn(
        'flex h-full min-h-[32rem] flex-col rounded-lg border border-primary/15 bg-card transition-all duration-300',
        categoryDetailHighlight && 'border-primary ring-2 ring-primary/40'
      )}
    >
      <div className="border-b border-primary/10 px-4 py-3">
        <h2 className="text-base font-semibold text-foreground">
          Category Details
        </h2>
      </div>

      {showEmptyState ? (
        <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-muted-foreground">
          Select a category from the list or click Add to create one.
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
            const categoryInUse =
              !isNewCategory && Boolean(selectedRecord?.inUse);
            const fieldsLocked = categoryInUse;
            const inUseBanner =
              categoryInUse && selectedRecord
                ? `${selectedRecord.specialityCount} specialities`
                : '';

            return (
              <Form
                id="staff-speciality-category-form"
                className="flex min-h-0 flex-1 flex-col overflow-hidden"
              >
                <div className="flex flex-1 flex-col gap-6 overflow-y-auto p-4">
                  {categoryInUse ? (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-950 dark:text-amber-100">
                      This category is in use ({inUseBanner}) and cannot be
                      modified or deleted. Reassign specialities first.
                    </div>
                  ) : null}

                  <CustomFormField
                    id="name"
                    type="text"
                    placeholder="Category Name"
                    value={formik.values.name}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required
                    disabled={fieldsLocked}
                    styleClasses={fieldStyleClasses}
                  />

                  <div className="grid gap-4 md:grid-cols-2">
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

                    <CustomSelectField
                      id="status"
                      placeholder="Status"
                      value={formik.values.status}
                      onChange={(value) =>
                        formik.setFieldValue('status', value)
                      }
                      required
                      disabled={fieldsLocked}
                      options={statusOptions}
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
                    disabled={fieldsLocked}
                    styleClasses={fieldStyleClasses}
                  />

                  <div className="grid gap-3 rounded-lg border border-border bg-muted/40 px-3 py-3 text-xs md:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <span className="font-semibold text-foreground">
                        Created by:
                      </span>
                      <span className="text-muted-foreground">
                        {selectedRecord && !isNewCategory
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
                        {selectedRecord && !isNewCategory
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
                      if (isNewCategory) {
                        setIsNewCategory(false);
                        setSelectedCategoryId(categoryRecords[0]?.id ?? null);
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
                      isNewCategory ||
                      saving ||
                      categoryInUse
                    }
                    className={cn('gap-1.5', buttonStyles.delete.warning)}
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete
                  </Button>
                  <Button
                    type="submit"
                    form="staff-speciality-category-form"
                    size="sm"
                    className={cn('gap-1.5', buttonStyles.save)}
                    disabled={
                      saving ||
                      categoryInUse ||
                      (!isNewCategory && !formik.dirty)
                    }
                  >
                    <SaveIcon className="h-4 w-4" />
                    {isNewCategory ? 'Save' : 'Update'}
                  </Button>
                </div>
              </Form>
            );
          }}
        </Formik>
      )}

      <CustomAlertDialog
        open={deleteOpen}
        title="Delete category?"
        description={
          selectedRecord
            ? `Remove "${selectedRecord.name}" from speciality categories? This cannot be undone.`
            : 'Remove this category?'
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
