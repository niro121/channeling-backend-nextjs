'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react';
import type { UnitDepartmentSummary, UnitUiRecord } from '@/types/unit';
import type { UnitListFilters } from './section-unit-filters';

type UnitUiContextValue = {
  records: UnitUiRecord[];
  setRecords: React.Dispatch<React.SetStateAction<UnitUiRecord[]>>;
  departmentOptions: UnitDepartmentSummary[];
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  isNew: boolean;
  setIsNew: (value: boolean) => void;
  filters: UnitListFilters;
  detailFormHighlight: boolean;
  startNewUnit: () => void;
};

const UnitUiContext = createContext<UnitUiContextValue | null>(null);

type ProviderProps = {
  initialRecords: UnitUiRecord[];
  departmentOptions: UnitDepartmentSummary[];
  initialSelectedId?: string | null;
  initialFilters?: UnitListFilters;
  children: ReactNode;
};

export function UnitUiProvider({
  initialRecords,
  departmentOptions,
  initialSelectedId = null,
  initialFilters = {},
  children
}: ProviderProps) {
  const [records, setRecords] = useState(initialRecords);
  const [selectedId, setSelectedIdState] = useState<string | null>(
    initialSelectedId
  );
  const [isNew, setIsNew] = useState(false);
  const [detailFormHighlight, setDetailFormHighlight] = useState(false);
  const [filters, setFilters] = useState<UnitListFilters>(initialFilters);

  useEffect(() => {
    setRecords(initialRecords);
  }, [initialRecords]);

  useEffect(() => {
    setFilters(initialFilters);
  }, [initialFilters]);

  useEffect(() => {
    setSelectedIdState(initialSelectedId);
    setIsNew(false);
  }, [initialSelectedId]);

  const setSelectedId = useCallback((id: string | null) => {
    setSelectedIdState(id);
    setIsNew(false);
    setDetailFormHighlight(false);
  }, []);

  const startNewUnit = useCallback(() => {
    setSelectedIdState(null);
    setIsNew(true);
    setDetailFormHighlight(true);
  }, []);

  useEffect(() => {
    if (!detailFormHighlight) return;
    const timer = window.setTimeout(() => setDetailFormHighlight(false), 2800);
    return () => window.clearTimeout(timer);
  }, [detailFormHighlight]);

  const value = useMemo(
    () => ({
      records,
      setRecords,
      departmentOptions,
      selectedId,
      setSelectedId,
      isNew,
      setIsNew,
      filters,
      detailFormHighlight,
      startNewUnit
    }),
    [
      records,
      departmentOptions,
      selectedId,
      setSelectedId,
      isNew,
      filters,
      detailFormHighlight,
      startNewUnit
    ]
  );

  return (
    <UnitUiContext.Provider value={value}>{children}</UnitUiContext.Provider>
  );
}

export function useUnitUi() {
  const ctx = useContext(UnitUiContext);
  if (!ctx) {
    throw new Error('useUnitUi must be used within UnitUiProvider');
  }
  return ctx;
}
