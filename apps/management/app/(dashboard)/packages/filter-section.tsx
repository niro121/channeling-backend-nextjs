'use client';

import { SelectorFilter } from '@archmage/ui';

const FILTERS = [
  { keyword: 'focus', label: 'Starred or not', options: [{ id: 'true', name: 'Starred' }, { id: 'false', name: 'Not starred' }] },
  { keyword: 'wellness', label: 'All kinds', options: [{ id: 'true', name: 'Wellness' }, { id: 'false', name: 'Not wellness' }] },
  { keyword: 'buyer', label: 'All buyers', options: [{ id: 'company', name: 'Company' }, { id: 'public', name: 'Public' }, { id: 'none', name: 'Not set' }] },
  { keyword: 'listed', label: 'In Altrumo or not', options: [{ id: 'true', name: 'In Altrumo’s list' }, { id: 'false', name: 'No longer in the list' }] }
] as const;

export default function FilterSection(values: Partial<Record<(typeof FILTERS)[number]['keyword'], string>>) {
  return (
    <div className="flex flex-wrap gap-3">
      {FILTERS.map((f) => (
        <SelectorFilter key={f.keyword} label={f.label} options={[...f.options]} keyword={f.keyword} initialId={values[f.keyword]} defaultValue="__all__" />
      ))}
    </div>
  );
}
