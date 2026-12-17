import { Suspense } from 'react';
import { CommonDataTable } from '@/components/common/common-data-table';
import type { OvertimeHubItem } from '@/types/overtime';
import { overtimeRequestColumns } from './columns';

type SectionOtRequestsProps = {
  items: OvertimeHubItem[];
  totalRecords?: number;
  page?: string;
};

export default function SectionOtRequests({
  items,
  totalRecords,
  page
}: SectionOtRequestsProps) {
  return (
    <Suspense
      fallback={
        <div className="rounded-lg border border-border bg-muted/20 px-4 py-10 text-center text-sm text-muted-foreground">
          Loading OT requests...
        </div>
      }
    >
      <CommonDataTable
        heading="OT Requests"
        subHeading="Approved and pending hours from Extra Duty OT, Night OT, and Overnight OT."
        columns={overtimeRequestColumns}
        data={items}
        rowCount={totalRecords ?? items.length}
        page={page}
        showPagination
      />
    </Suspense>
  );
}
