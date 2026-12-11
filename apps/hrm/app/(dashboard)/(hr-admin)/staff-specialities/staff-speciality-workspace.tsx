'use client';

import { Suspense } from 'react';
import { Tabs, TabsList, TabsTrigger } from '@archmage/ui';
import { CommonManagerHeader } from '@/components/common/common-manager-header';
import type { StaffSpecialityUiRecord } from '@/types/staff-speciality';
import type {
  StaffSpecialityCategoryOption,
  StaffSpecialityCategoryUiRecord,
  StaffSpecialityWorkspaceTab
} from '@/types/staff-speciality-category';
import { STAFF_SPECIALITY_WORKSPACE_TAB_LABELS } from '@/types/staff-speciality-category';
import {
  StaffSpecialityUiProvider,
  useStaffSpecialityUi
} from './staff-speciality-ui-context';
import SectionStaffSpecialityCategoryDetail from './section-staff-speciality-category-detail';
import SectionStaffSpecialityCategoryList from './section-staff-speciality-category-list';
import SectionStaffSpecialityDetail from './section-staff-speciality-detail';
import SectionStaffSpecialityList from './section-staff-speciality-list';

type Props = {
  initialTab?: StaffSpecialityWorkspaceTab;
  initialCategoryRecords: StaffSpecialityCategoryUiRecord[];
  initialSelectedCategoryId?: string | null;
  initialSpecialityRecords: StaffSpecialityUiRecord[];
  initialSelectedSpecialityId?: string | null;
  initialCategoryOptions?: StaffSpecialityCategoryOption[];
};

function StaffSpecialityTabs() {
  const { activeTab, setActiveTab } = useStaffSpecialityUi();

  return (
    <div className="space-y-4">
      <Tabs
        value={activeTab}
        onValueChange={(value) =>
          setActiveTab(value as StaffSpecialityWorkspaceTab)
        }
        className="space-y-4"
      >
        <TabsList className="w-full justify-start gap-5 bg-secondary">
          <TabsTrigger
            value="categories"
            className="data-[state=active]:text-primary text-base"
          >
            {STAFF_SPECIALITY_WORKSPACE_TAB_LABELS.categories}
          </TabsTrigger>
          <TabsTrigger
            value="specialities"
            className="data-[state=active]:text-primary text-base"
          >
            {STAFF_SPECIALITY_WORKSPACE_TAB_LABELS.specialities}
          </TabsTrigger>
        </TabsList>

        {activeTab === 'categories' ? (
          <div className="grid gap-4 lg:grid-cols-[minmax(16rem,32%)_minmax(0,1fr)]">
            <SectionStaffSpecialityCategoryList />
            <SectionStaffSpecialityCategoryDetail />
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(16rem,32%)_minmax(0,1fr)]">
            <SectionStaffSpecialityList />
            <SectionStaffSpecialityDetail />
          </div>
        )}
      </Tabs>
    </div>
  );
}

function StaffSpecialityWorkspaceInner({
  initialTab = 'specialities',
  initialCategoryRecords,
  initialSelectedCategoryId = null,
  initialSpecialityRecords,
  initialSelectedSpecialityId = null,
  initialCategoryOptions = []
}: Props) {
  return (
    <StaffSpecialityUiProvider
      initialTab={initialTab}
      initialCategoryRecords={initialCategoryRecords}
      initialSelectedCategoryId={initialSelectedCategoryId}
      initialSpecialityRecords={initialSpecialityRecords}
      initialSelectedSpecialityId={initialSelectedSpecialityId}
      initialCategoryOptions={initialCategoryOptions}
    >
      <div className="space-y-6">
        <CommonManagerHeader
          title="Staff Specialities"
          description="Maintain speciality categories and specialities used when assigning staff."
        />
        <StaffSpecialityTabs />
      </div>
    </StaffSpecialityUiProvider>
  );
}

export default function StaffSpecialityWorkspace(props: Props) {
  return (
    <Suspense fallback={null}>
      <StaffSpecialityWorkspaceInner {...props} />
    </Suspense>
  );
}
