'use client';

import { SelectorFilter } from '@archmage/ui';

const ACTIVE_OPTIONS = [
  { id: 'true', name: 'Active' },
  { id: 'false', name: 'Inactive' }
];

export default function FilterSection({ active }: { active?: string }) {
  return (
    <SelectorFilter
      label="All statuses"
      options={ACTIVE_OPTIONS}
      keyword="active"
      initialId={active}
      defaultValue="__all__"
    />
  );
}
