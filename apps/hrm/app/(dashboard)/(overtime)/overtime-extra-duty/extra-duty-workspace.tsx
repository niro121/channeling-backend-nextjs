'use client';

import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import FormExtraDuty from './form-extra-duty';
import SectionExtraDutyList from './section-extra-duty-list';
import { createExtraDutyColumns } from './columns';
import type {
  ExtraDutyRecord,
  OvertimeFilterOption,
  OvertimeListFilters
} from '@/types/overtime';

type ExtraDutyWorkspaceProps = {
  records: ExtraDutyRecord[];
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

export default function ExtraDutyWorkspace({
  records,
  totalRecords,
  page,
  staffOptions,
  approverOptions,
  filters,
  onExport
}: ExtraDutyWorkspaceProps) {
  const [selectedRecord, setSelectedRecord] = useState<ExtraDutyRecord | null>(
    null
  );
  const columns = useMemo(
    () =>
      createExtraDutyColumns({
        onEdit: (record) => setSelectedRecord(record)
      }),
    []
  ) as ColumnDef<ExtraDutyRecord>[];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="min-w-0 lg:col-span-4">
        <FormExtraDuty
          staffOptions={staffOptions}
          approverOptions={approverOptions}
          selectedRecord={selectedRecord}
          onClearSelection={() => setSelectedRecord(null)}
        />
      </div>
      <div className="min-w-0 lg:col-span-8">
        <SectionExtraDutyList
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
