'use client';

import { Suspense } from 'react';
import {
  CommonDataTable,
  DataTableExportFeature
} from '@/components/common/common-data-table';
import {
  CONFIRMATION_RECOMMENDATION_LABELS,
  CONFIRMATION_REVIEW_STATUS_LABELS,
  type ConfirmationReviewFilters,
  type ConfirmationReviewRecord
} from '@/types/performance';
import {
  CONFIRMATION_REVIEW_EXPORT_COLUMNS,
  CONFIRMATION_REVIEW_EXPORT_KEYS,
  confirmationReviewColumns
} from './columns';
import SectionFilters, { type FilterOption } from './section-filters';

type ConfirmationReviewExportRow = Record<
  (typeof CONFIRMATION_REVIEW_EXPORT_KEYS)[number],
  string
>;

type SectionRegisterProps = {
  records?: ConfirmationReviewRecord[];
  totalRecords?: number;
  page?: string;
  initialFilters?: ConfirmationReviewFilters;
  institutionOptions?: FilterOption[];
  departmentOptions?: FilterOption[];
  designationOptions?: FilterOption[];
};

export default function SectionRegister({
  records = [],
  totalRecords = 0,
  page,
  initialFilters = {},
  institutionOptions = [],
  departmentOptions = [],
  designationOptions = []
}: SectionRegisterProps) {
  // UI preview: exports the rows currently held in memory. Replace with a
  // server export (re-query by filters) when the data is dynamic.
  const handleExport = async (): Promise<{
    success: boolean;
    data?: ConfirmationReviewExportRow[];
    message?: string;
  }> => {
    if (records.length === 0) {
      return { success: false, message: 'No confirmation reviews found' };
    }

    return {
      success: true,
      data: records.map((row) => ({
        staffCode: row.staffCode,
        staffName: row.staffName,
        department: row.department,
        designation: row.designation,
        joiningDate: row.joiningDate,
        probationEndDate: row.probationEndDate,
        reviewDueDate: row.reviewDueDate,
        reviewer: row.reviewer,
        reviewDate: row.reviewDate,
        recommendation: row.recommendation
          ? CONFIRMATION_RECOMMENDATION_LABELS[row.recommendation]
          : '',
        confirmationStatus:
          CONFIRMATION_REVIEW_STATUS_LABELS[row.confirmationStatus]
      }))
    };
  };

  return (
    <div className="space-y-4">
      <SectionFilters
        initial={initialFilters}
        institutionOptions={institutionOptions}
        departmentOptions={departmentOptions}
        designationOptions={designationOptions}
      />

      <Suspense
        fallback={
          <div className="rounded-lg border border-border bg-muted/20 px-4 py-10 text-center text-sm text-muted-foreground">
            Loading confirmation reviews...
          </div>
        }
      >
        <CommonDataTable
          heading="Confirmation Review Register"
          subHeading={`${totalRecords} ${totalRecords === 1 ? 'record' : 'records'}`}
          columns={confirmationReviewColumns}
          data={records}
          rowCount={totalRecords}
          page={page}
          showPagination
          toolbarRight={
            <DataTableExportFeature
              showColumnToggle
              showPrintButton
              serverData={handleExport}
              columns={[...CONFIRMATION_REVIEW_EXPORT_COLUMNS]}
              keys={[...CONFIRMATION_REVIEW_EXPORT_KEYS]}
              title="Confirmation Reviews"
              fileName="confirmation-reviews"
            />
          }
        />
      </Suspense>
    </div>
  );
}
