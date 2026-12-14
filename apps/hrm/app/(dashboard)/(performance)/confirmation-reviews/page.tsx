import { redirect } from 'next/navigation';
import { checkRouteAccess } from '@/lib/server-permissions';
import {
  MOCK_CONFIRMATION_REVIEWS,
  MOCK_CONFIRMATION_SUMMARY,
  type ConfirmationReviewFilters
} from '@/types/performance';
import ConfirmationReviewsWorkspace from './confirmation-reviews-workspace';

type SearchParams = {
  searchParams?: Promise<{
    page?: string;
    staffName?: string;
    staffCode?: string;
    institution?: string;
    department?: string;
    designation?: string;
    joiningDate?: string;
    probationEndDate?: string;
    confirmationDueDate?: string;
    reviewStatus?: string;
  }>;
};

function normalizeFilter(value?: string): string | undefined {
  if (!value || value === '__all__') return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function uniqueOptions(values: string[]) {
  return Array.from(new Set(values))
    .sort((a, b) => a.localeCompare(b))
    .map((value) => ({ id: value, name: value }));
}

export default async function ConfirmationReviewsPage({
  searchParams
}: SearchParams) {
  const canView = await checkRouteAccess('/confirmation-reviews');
  if (!canView) {
    redirect('/unauthorized-access');
  }

  const params = await searchParams;
  const initialFilters: ConfirmationReviewFilters = {
    staffName: normalizeFilter(params?.staffName),
    staffCode: normalizeFilter(params?.staffCode),
    institution: normalizeFilter(params?.institution),
    department: normalizeFilter(params?.department),
    designation: normalizeFilter(params?.designation),
    joiningDate: normalizeFilter(params?.joiningDate),
    probationEndDate: normalizeFilter(params?.probationEndDate),
    confirmationDueDate: normalizeFilter(params?.confirmationDueDate),
    reviewStatus: normalizeFilter(params?.reviewStatus)
  };

  // Mock data for the UI preview. Replace with action/service calls (and apply
  // `initialFilters`) when the Confirmation Reviews behaviour is implemented.
  const records = MOCK_CONFIRMATION_REVIEWS;

  return (
    <ConfirmationReviewsWorkspace
      summary={MOCK_CONFIRMATION_SUMMARY}
      records={records}
      totalRecords={records.length}
      page={params?.page}
      initialFilters={initialFilters}
      institutionOptions={uniqueOptions(records.map((r) => r.institution))}
      departmentOptions={uniqueOptions(records.map((r) => r.department))}
      designationOptions={uniqueOptions(records.map((r) => r.designation))}
      staffOptions={records.map((r) => ({
        id: r.staffCode,
        name: `${r.staffName} (${r.staffCode})`
      }))}
    />
  );
}
