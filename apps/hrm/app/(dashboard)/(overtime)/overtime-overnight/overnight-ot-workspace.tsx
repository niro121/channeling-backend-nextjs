'use client';

import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import FormOvernightOt from './form-overnight-ot';
import SectionOvernightOtList from './section-overnight-ot-list';
import { createOvernightOtColumns } from './columns';
import type {
  OvernightOtRecord,
  OvertimeFilterOption,
  OvertimeListFilters
} from '@/types/overtime';

type OvernightOtWorkspaceProps = {
  records: OvernightOtRecord[];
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

export default function OvernightOtWorkspace({
  records,
  totalRecords,
  page,
  staffOptions,
  approverOptions,
  filters,
  onExport
}: OvernightOtWorkspaceProps) {
  const [selectedRecord, setSelectedRecord] = useState<OvernightOtRecord | null>(
    null
  );
  const columns = useMemo(
    () =>
      createOvernightOtColumns({
        onEdit: (record) => setSelectedRecord(record)
      }),
    []
  ) as ColumnDef<OvernightOtRecord>[];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="min-w-0 lg:col-span-4">
        <FormOvernightOt
          staffOptions={staffOptions}
          approverOptions={approverOptions}
          selectedRecord={selectedRecord}
          onClearSelection={() => setSelectedRecord(null)}
        />
      </div>
      <div className="min-w-0 lg:col-span-8">
        <SectionOvernightOtList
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
