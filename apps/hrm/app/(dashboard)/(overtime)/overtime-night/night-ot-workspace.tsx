'use client';

import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import FormNightOt from './form-night-ot';
import SectionNightOtList from './section-night-ot-list';
import { createNightOtColumns } from './columns';
import type {
  NightOtRecord,
  OvertimeFilterOption,
  OvertimeListFilters
} from '@/types/overtime';

type NightOtWorkspaceProps = {
  records: NightOtRecord[];
  totalRecords: number;
  page?: string;
  staffOptions: OvertimeFilterOption[];
  approverOptions: OvertimeFilterOption[];
  filters: OvertimeListFilters;
  onExport: () => Promise<{
    success: boolean;
    message?: string;
    data?: Record<string, unknown>[];
  }>;
};

export default function NightOtWorkspace({
  records,
  totalRecords,
  page,
  staffOptions,
  approverOptions,
  filters,
  onExport
}: NightOtWorkspaceProps) {
  const [selectedRecord, setSelectedRecord] = useState<NightOtRecord | null>(
    null
  );
  const columns = useMemo(
    () =>
      createNightOtColumns({
        onEdit: (record) => setSelectedRecord(record)
      }),
    []
  ) as ColumnDef<NightOtRecord>[];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="min-w-0 lg:col-span-4">
        <FormNightOt
          staffOptions={staffOptions}
          approverOptions={approverOptions}
          selectedRecord={selectedRecord}
          onClearSelection={() => setSelectedRecord(null)}
        />
      </div>
      <div className="min-w-0 lg:col-span-8">
        <SectionNightOtList
          records={records}
          totalRecords={totalRecords}
          page={page}
          columns={columns}
          staffOptions={staffOptions}
          approverOptions={approverOptions}
          filters={filters}
          onExport={onExport}
        />
      </div>
    </div>
  );
}
