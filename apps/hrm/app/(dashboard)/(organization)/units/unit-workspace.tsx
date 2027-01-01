'use client';

import { Suspense } from 'react';
import { CommonManagerHeader } from '@/components/common/common-manager-header';
import type { UnitDepartmentSummary, UnitUiRecord } from '@/types/unit';
import { UnitUiProvider, useUnitUi } from './unit-ui-context';
import SectionUnitDetail from './section-unit-detail';
import SectionUnitFilters, {
  type UnitListFilters
} from './section-unit-filters';
import SectionUnitList from './section-unit-list';

type Props = {
  initialRecords: UnitUiRecord[];
  departmentOptions: UnitDepartmentSummary[];
  initialSelectedId?: string | null;
  initialFilters?: UnitListFilters;
};

function UnitWorkspaceBody() {
  const { filters } = useUnitUi();

  return (
    <div className="space-y-6">
      <CommonManagerHeader
        title="Unit Management"
        description="Maintain units under departments. Unit codes are auto-generated on save."
      />

      <SectionUnitFilters initial={filters} />

      <div className="grid gap-4 lg:grid-cols-[minmax(16rem,32%)_minmax(0,1fr)]">
        <SectionUnitList />
        <SectionUnitDetail />
      </div>
    </div>
  );
}

function UnitWorkspaceInner({
  initialRecords,
  departmentOptions,
  initialSelectedId,
  initialFilters = {}
}: Props) {
  return (
    <UnitUiProvider
      initialRecords={initialRecords}
      departmentOptions={departmentOptions}
      initialSelectedId={initialSelectedId}
      initialFilters={initialFilters}
    >
      <UnitWorkspaceBody />
    </UnitUiProvider>
  );
}

export default function UnitWorkspace(props: Props) {
  return (
    <Suspense fallback={null}>
      <UnitWorkspaceInner {...props} />
    </Suspense>
  );
}
