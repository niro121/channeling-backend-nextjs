'use client';

import { useMemo } from 'react';
import { Plus, Search } from 'lucide-react';
import { Button, Input, useToast } from '@archmage/ui';
import { cn } from '@/lib/utils';
import { STAFF_SPECIALITY_CATEGORY_STATUS_OPTIONS } from '@/types/staff-speciality-category';
import { useStaffSpecialityUi } from './staff-speciality-ui-context';

export default function SectionStaffSpecialityCategoryList() {
  const { toast } = useToast();
  const {
    categoryRecords,
    selectedCategoryId,
    setSelectedCategoryId,
    startNewCategory,
    categorySearch,
    setCategorySearch
  } = useStaffSpecialityUi();

  const filteredRecords = useMemo(() => {
    const query = categorySearch.trim().toLowerCase();
    return categoryRecords.filter((record) => {
      if (!query) return true;
      const statusLabel =
        STAFF_SPECIALITY_CATEGORY_STATUS_OPTIONS.find(
          (option) => option.id === String(record.status)
        )?.name ?? '';
      return (
        record.name.toLowerCase().includes(query) ||
        record.code.toLowerCase().includes(query) ||
        statusLabel.toLowerCase().includes(query)
      );
    });
  }, [categoryRecords, categorySearch]);

  const handleAdd = () => {
    startNewCategory();
    toast({
      title: 'Add new category',
      description:
        'Enter the category details in the form on the right, then click Save.'
    });
    requestAnimationFrame(() => {
      document
        .getElementById('staff-speciality-category-detail-form')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  return (
    <div className="flex h-full min-h-[32rem] flex-col rounded-lg border border-primary/15 bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-primary/10 px-3 py-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">
          Category List
        </h2>
        <Button type="button" size="sm" className="h-8 gap-1.5 px-3" onClick={handleAdd}>
          <Plus className="h-4 w-4" />
          Add
        </Button>
      </div>

      <div className="border-b border-primary/10 px-3 py-3">
        <div className="relative w-full">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={categorySearch}
            onChange={(e) => setCategorySearch(e.target.value)}
            placeholder="Search category..."
            className="w-full rounded-md border-primary/15 pl-9"
            aria-label="Search speciality categories"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        {filteredRecords.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">
            No categories found.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {filteredRecords.map((record) => {
              const isSelected = selectedCategoryId === record.id;
              const statusLabel =
                STAFF_SPECIALITY_CATEGORY_STATUS_OPTIONS.find(
                  (option) => option.id === String(record.status)
                )?.name ?? 'Unknown';

              return (
                <li key={record.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryId(record.id)}
                    className={cn(
                      'w-full rounded-md border px-3 py-2.5 text-left transition-colors',
                      isSelected
                        ? 'border-primary/40 bg-primary/15 ring-1 ring-primary/30'
                        : 'border-primary/15 bg-background hover:border-primary/25 hover:bg-muted/40'
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium leading-snug text-foreground">
                          {record.name}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {statusLabel}
                          {record.inUse
                            ? ` · ${record.specialityCount} specialities`
                            : ''}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {record.code}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
