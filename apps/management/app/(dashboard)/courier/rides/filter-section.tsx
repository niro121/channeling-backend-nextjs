'use client';

import { SelectorFilter } from '@archmage/ui';

const STATUS_OPTIONS = [
  { id: 'ASSIGNED', name: 'Assigned' },
  { id: 'IN_PROGRESS', name: 'In progress' },
  { id: 'COMPLETED', name: 'Completed' },
  { id: 'CANCELED', name: 'Canceled' }
];

export default function FilterSection({
  status,
  drivers,
  driverId
}: {
  status?: string;
  drivers: { id: string; name: string }[];
  driverId?: string;
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <SelectorFilter
        label="All statuses"
        options={STATUS_OPTIONS}
        keyword="status"
        initialId={status}
        defaultValue="__all__"
      />
      <SelectorFilter
        label="All drivers"
        options={drivers}
        keyword="driverId"
        initialId={driverId}
        defaultValue="__all__"
      />
    </div>
  );
}
