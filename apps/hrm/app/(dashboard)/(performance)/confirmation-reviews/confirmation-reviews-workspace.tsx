'use client';

import { ShieldCheck } from 'lucide-react';
import { CommonManagerHeader } from '@/components/common/common-manager-header';
import type {
  ConfirmationReviewFilters,
  ConfirmationReviewRecord,
  ConfirmationReviewSummary
} from '@/types/performance';
import { ConfirmationReviewsHeaderActions } from './header-actions';
import {
  ConfirmationReviewsUiProvider,
  useConfirmationReviewsUi
} from './confirmation-reviews-ui-context';
import SectionRegister from './section-register';
import SectionSummary from './section-summary';
import type { FilterOption } from './section-filters';
import SheetConfirmationReviewForm from './sheet-confirmation-review-form';

type ConfirmationReviewsWorkspaceProps = {
  summary: ConfirmationReviewSummary;
  records: ConfirmationReviewRecord[];
  totalRecords: number;
  page?: string;
  initialFilters?: ConfirmationReviewFilters;
  institutionOptions: FilterOption[];
  departmentOptions: FilterOption[];
  designationOptions: FilterOption[];
  staffOptions: FilterOption[];
};

function ConfirmationReviewsWorkspaceInner({
  summary,
  records,
  totalRecords,
  page,
  initialFilters,
  institutionOptions,
  departmentOptions,
  designationOptions,
  staffOptions
}: ConfirmationReviewsWorkspaceProps) {
  const { formSheet, closeForm } = useConfirmationReviewsUi();

  return (
    <div className="space-y-6">
      <CommonManagerHeader
        title="Confirmation Reviews"
        description="Employment confirmation assessments and approval records."
        actions={<ConfirmationReviewsHeaderActions />}
      />

      <div
        role="status"
        className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs text-muted-foreground"
      >
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <p>
          Sample HR records - approval access is not connected. Changes apply to
          this preview session only; staff, payroll and email delivery are
          unchanged.
        </p>
      </div>

      <SectionSummary summary={summary} />

      <SectionRegister
        records={records}
        totalRecords={totalRecords}
        page={page}
        initialFilters={initialFilters}
        institutionOptions={institutionOptions}
        departmentOptions={departmentOptions}
        designationOptions={designationOptions}
      />

      <SheetConfirmationReviewForm
        open={formSheet != null}
        mode={formSheet?.mode ?? 'create'}
        record={formSheet?.record ?? null}
        staffOptions={staffOptions}
        onOpenChange={(open) => {
          if (!open) closeForm();
        }}
      />
    </div>
  );
}

export default function ConfirmationReviewsWorkspace(
  props: ConfirmationReviewsWorkspaceProps
) {
  return (
    <ConfirmationReviewsUiProvider>
      <ConfirmationReviewsWorkspaceInner {...props} />
    </ConfirmationReviewsUiProvider>
  );
}
