'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Form, Formik } from 'formik';
import * as Yup from 'yup';
import { parseISO } from 'date-fns';
import {
  Button,
  CustomDatePickerField,
  CustomFormField,
  CustomSelectField,
  Input,
  Label,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  useToast
} from '@archmage/ui';
import { buttonStyles } from '@/lib/utils/common-styles';
import {
  CONFIRMATION_RECOMMENDATION_LABELS,
  CONFIRMATION_RECOMMENDATIONS,
  type ConfirmationReviewRecord
} from '@/types/performance';
import type { FilterOption } from './section-filters';
import type { ConfirmationReviewFormMode } from './confirmation-reviews-ui-context';

/* UI preview only: options are static and nothing is persisted yet. */

const fieldStyleClasses = {
  parentDiv: 'grid grid-cols-1 gap-1.5 items-start',
  labelClassName: 'text-sm font-semibold text-foreground',
  inputClassName: 'w-full'
};

const RATING_OPTIONS = [
  { id: '1', name: '1 — Needs Improvement' },
  { id: '2', name: '2 — Developing' },
  { id: '3', name: '3 — Meets Expectations' },
  { id: '4', name: '4 — Exceeds Expectations' },
  { id: '5', name: '5 — Outstanding' }
];

const RECOMMENDATION_OPTIONS = CONFIRMATION_RECOMMENDATIONS.map((id) => ({
  id,
  name: CONFIRMATION_RECOMMENDATION_LABELS[id]
}));

const ASSESSMENT_CRITERIA = [
  { key: 'attendance', label: 'Attendance and Punctuality' },
  { key: 'jobKnowledge', label: 'Job Knowledge' },
  { key: 'workQuality', label: 'Work Quality' },
  { key: 'discipline', label: 'Discipline and Conduct' },
  { key: 'communicationTeamwork', label: 'Communication and Teamwork' }
] as const;

type AssessmentKey = (typeof ASSESSMENT_CRITERIA)[number]['key'];

type ConfirmationReviewFormValues = {
  staffId: string;
  probationReviewReference: string;
  probationEndDate: Date | null;
  reviewDueDate: Date | null;
  reviewer: string;
  reviewDate: Date | null;
  performanceAssessment: string;
  reviewerComments: string;
  finalRecommendation: string;
  proposedConfirmationDate: Date | null;
  approvalComments: string;
} & Record<AssessmentKey, string>;

const requiredSelect = (label: string) =>
  Yup.string().required(`${label} is required`);
const requiredDate = (label: string) =>
  Yup.date().nullable().required(`${label} is required`);

const validationSchema = Yup.object({
  staffId: requiredSelect('Staff member'),
  probationReviewReference: Yup.string()
    .trim()
    .required('Probation review reference is required'),
  probationEndDate: requiredDate('Probation end date'),
  reviewDueDate: requiredDate('Review due date'),
  reviewer: Yup.string().trim().required('Reviewer is required'),
  reviewDate: requiredDate('Review date'),
  performanceAssessment: Yup.string()
    .trim()
    .required('Performance assessment is required'),
  attendance: requiredSelect('Attendance and punctuality'),
  jobKnowledge: requiredSelect('Job knowledge'),
  workQuality: requiredSelect('Work quality'),
  discipline: requiredSelect('Discipline and conduct'),
  communicationTeamwork: requiredSelect('Communication and teamwork'),
  reviewerComments: Yup.string()
    .trim()
    .required('Reviewer comments are required'),
  finalRecommendation: requiredSelect('Final recommendation'),
  proposedConfirmationDate: requiredDate('Proposed confirmation date'),
  approvalComments: Yup.string().trim()
});

function parseYmd(value?: string): Date | null {
  if (!value) return null;
  const parsed = parseISO(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function buildInitialValues(
  record: ConfirmationReviewRecord | null
): ConfirmationReviewFormValues {
  return {
    staffId: record?.staffCode ?? '',
    probationReviewReference: '',
    probationEndDate: parseYmd(record?.probationEndDate),
    reviewDueDate: parseYmd(record?.reviewDueDate),
    reviewer: record?.reviewer ?? '',
    reviewDate: parseYmd(record?.reviewDate) ?? new Date(),
    performanceAssessment: '',
    attendance: '',
    jobKnowledge: '',
    workQuality: '',
    discipline: '',
    communicationTeamwork: '',
    reviewerComments: '',
    finalRecommendation: record?.recommendation ?? '',
    proposedConfirmationDate: null,
    approvalComments: ''
  };
}

function FormSection({
  title,
  bordered = true,
  children
}: {
  title: string;
  bordered?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className={bordered ? 'space-y-3 border-t border-border pt-4' : 'space-y-3'}
    >
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

/** File picker preview: files are listed by count only and never uploaded. */
function SupportingDocumentsField() {
  const [count, setCount] = useState(0);

  return (
    <div className={fieldStyleClasses.parentDiv}>
      <Label
        htmlFor="supportingDocuments"
        className={fieldStyleClasses.labelClassName}
      >
        Supporting Documents
      </Label>
      <Input
        id="supportingDocuments"
        type="file"
        multiple
        onChange={(e) => setCount(e.target.files?.length ?? 0)}
      />
      <p className="text-xs text-muted-foreground">
        {count === 0
          ? 'No documents selected'
          : `${count} ${count === 1 ? 'document' : 'documents'} selected`}{' '}
        · Sample references only; files are not uploaded.
      </p>
    </div>
  );
}

type SheetConfirmationReviewFormProps = {
  open: boolean;
  mode: ConfirmationReviewFormMode;
  record: ConfirmationReviewRecord | null;
  staffOptions: FilterOption[];
  onOpenChange: (open: boolean) => void;
};

export default function SheetConfirmationReviewForm({
  open,
  mode,
  record,
  staffOptions,
  onOpenChange
}: SheetConfirmationReviewFormProps) {
  const { toast } = useToast();

  const initialValues = useMemo(
    () => buildInitialValues(mode === 'edit' ? record : null),
    // Rebuild each time the sheet opens so "Review Date" defaults to today.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, record, open]
  );

  const title =
    mode === 'edit' ? 'Edit Confirmation Review' : 'Create Confirmation Review';
  const description =
    mode === 'edit' && record
      ? `${record.staffName} · ${record.staffCode}`
      : 'New draft · Sample Performance record';

  const handleClose = () => onOpenChange(false);

  const handleSubmit = () => {
    toast({
      title: 'Preview only',
      description: 'Saving confirmation reviews is not connected yet.'
    });
    handleClose();
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) handleClose();
        else onOpenChange(next);
      }}
    >
      <SheetContent
        side="right"
        className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
      >
        <SheetHeader className="shrink-0 space-y-1 border-b border-border bg-background px-6 py-4 pr-14 text-left">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>

        <Formik
          key={`${mode}-${record?.id ?? 'new'}`}
          initialValues={initialValues}
          validationSchema={validationSchema}
          onSubmit={handleSubmit}
        >
          {(formik) => (
            <Form className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-4">
                <FormSection title="Staff Information" bordered={false}>
                  <CustomSelectField
                    id="staffId"
                    label="Staff Member"
                    placeholder="Select Staff Member"
                    value={formik.values.staffId || undefined}
                    onChange={(value) =>
                      void formik.setFieldValue('staffId', value)
                    }
                    required
                    options={staffOptions}
                    styleClasses={fieldStyleClasses}
                  />
                </FormSection>

                <FormSection title="Employment Details">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <CustomFormField
                      id="probationReviewReference"
                      type="text"
                      placeholder="Probation Review Reference"
                      value={formik.values.probationReviewReference}
                      onChange={formik.handleChange}
                      onBlur={formik.handleBlur}
                      required
                      styleClasses={fieldStyleClasses}
                    />
                    <CustomDatePickerField
                      id="probationEndDate"
                      placeholder="Probation End Date"
                      value={formik.values.probationEndDate}
                      onChange={(date) =>
                        void formik.setFieldValue(
                          'probationEndDate',
                          date ?? null
                        )
                      }
                      onBlur={formik.handleBlur}
                      required
                      styleClasses={fieldStyleClasses}
                    />
                    <CustomDatePickerField
                      id="reviewDueDate"
                      placeholder="Review Due Date"
                      value={formik.values.reviewDueDate}
                      onChange={(date) =>
                        void formik.setFieldValue('reviewDueDate', date ?? null)
                      }
                      onBlur={formik.handleBlur}
                      required
                      styleClasses={fieldStyleClasses}
                    />
                    <CustomFormField
                      id="reviewer"
                      type="text"
                      placeholder="Reviewer"
                      value={formik.values.reviewer}
                      onChange={formik.handleChange}
                      onBlur={formik.handleBlur}
                      required
                      styleClasses={fieldStyleClasses}
                    />
                    <CustomDatePickerField
                      id="reviewDate"
                      placeholder="Review Date"
                      value={formik.values.reviewDate}
                      onChange={(date) =>
                        void formik.setFieldValue('reviewDate', date ?? null)
                      }
                      onBlur={formik.handleBlur}
                      required
                      styleClasses={fieldStyleClasses}
                    />
                  </div>
                </FormSection>

                <FormSection title="Performance Assessment">
                  <CustomFormField
                    id="performanceAssessment"
                    type="textarea"
                    placeholder="Performance Assessment"
                    value={formik.values.performanceAssessment}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required
                    styleClasses={fieldStyleClasses}
                  />

                  <div className="grid gap-3 sm:grid-cols-2">
                    {ASSESSMENT_CRITERIA.map((criterion) => (
                      <CustomSelectField
                        key={criterion.key}
                        id={criterion.key}
                        label={criterion.label}
                        placeholder={`Select ${criterion.label}`}
                        value={formik.values[criterion.key] || undefined}
                        onChange={(value) =>
                          void formik.setFieldValue(criterion.key, value)
                        }
                        required
                        options={RATING_OPTIONS}
                        styleClasses={fieldStyleClasses}
                      />
                    ))}
                  </div>

                  <CustomFormField
                    id="reviewerComments"
                    type="textarea"
                    placeholder="Reviewer Comments"
                    value={formik.values.reviewerComments}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required
                    styleClasses={fieldStyleClasses}
                  />

                  <div className="grid gap-3 sm:grid-cols-2">
                    <CustomSelectField
                      id="finalRecommendation"
                      label="Final Recommendation"
                      placeholder="Select Final Recommendation"
                      value={formik.values.finalRecommendation || undefined}
                      onChange={(value) =>
                        void formik.setFieldValue('finalRecommendation', value)
                      }
                      required
                      options={RECOMMENDATION_OPTIONS}
                      styleClasses={fieldStyleClasses}
                    />
                    <CustomDatePickerField
                      id="proposedConfirmationDate"
                      placeholder="Proposed Confirmation Date"
                      value={formik.values.proposedConfirmationDate}
                      onChange={(date) =>
                        void formik.setFieldValue(
                          'proposedConfirmationDate',
                          date ?? null
                        )
                      }
                      onBlur={formik.handleBlur}
                      required
                      styleClasses={fieldStyleClasses}
                    />
                  </div>
                </FormSection>

                <FormSection title="Attachments & Additional Comments">
                  <SupportingDocumentsField />
                  <CustomFormField
                    id="approvalComments"
                    type="textarea"
                    placeholder="Approval Comments"
                    value={formik.values.approvalComments}
                    onChange={formik.handleChange}
                    onBlur={formik.handleBlur}
                    required={false}
                    styleClasses={fieldStyleClasses}
                  />
                </FormSection>
              </div>

              <SheetFooter className="shrink-0 flex-row justify-end gap-2 border-t border-border bg-background px-6 py-4 sm:space-x-0">
                <Button
                  type="button"
                  variant="outline"
                  className="h-9"
                  onClick={handleClose}
                >
                  Cancel
                </Button>
                <Button type="submit" className={buttonStyles.save}>
                  Save Draft
                </Button>
              </SheetFooter>
            </Form>
          )}
        </Formik>
      </SheetContent>
    </Sheet>
  );
}
