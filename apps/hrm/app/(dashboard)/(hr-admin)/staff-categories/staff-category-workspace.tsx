'use client';

import { CommonManagerHeader } from '@/components/common/common-manager-header';
import type { StaffCategoryUiRecord } from '@/types/staff-category';
import { StaffCategoryUiProvider } from './staff-category-ui-context';
import SectionStaffCategoryDetail from './section-staff-category-detail';
import SectionStaffCategoryList from './section-staff-category-list';

type Props = {
  initialRecords: StaffCategoryUiRecord[];
  initialSelectedId?: string | null;
};

export default function StaffCategoryWorkspace({
  initialRecords,
  initialSelectedId
}: Props) {
  return (
    <StaffCategoryUiProvider
      initialRecords={initialRecords}
      initialSelectedId={initialSelectedId}
    >
      <div className="space-y-6">
        <CommonManagerHeader
          title="Staff Categories"
          description="Maintain employment staff categories used across staff, roster, and payroll."
        />

        <div className="grid gap-4 lg:grid-cols-[minmax(16rem,32%)_minmax(0,1fr)]">
          <SectionStaffCategoryList />
          <SectionStaffCategoryDetail />
        </div>
      </div>
    </StaffCategoryUiProvider>
  );
}
