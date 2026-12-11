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
import type { StaffSpecialityUiRecord } from '@/types/staff-speciality';
import type {
  StaffSpecialityCategoryOption,
  StaffSpecialityCategoryUiRecord,
  StaffSpecialityWorkspaceTab
} from '@/types/staff-speciality-category';

type StaffSpecialityUiContextValue = {
  activeTab: StaffSpecialityWorkspaceTab;
  setActiveTab: (tab: StaffSpecialityWorkspaceTab) => void;

  categoryRecords: StaffSpecialityCategoryUiRecord[];
  setCategoryRecords: React.Dispatch<
    React.SetStateAction<StaffSpecialityCategoryUiRecord[]>
  >;
  selectedCategoryId: string | null;
  setSelectedCategoryId: (id: string | null) => void;
  isNewCategory: boolean;
  setIsNewCategory: (value: boolean) => void;
  categorySearch: string;
  setCategorySearch: (value: string) => void;
  categoryDetailHighlight: boolean;
  startNewCategory: () => void;

  specialityRecords: StaffSpecialityUiRecord[];
  setSpecialityRecords: React.Dispatch<
    React.SetStateAction<StaffSpecialityUiRecord[]>
  >;
  selectedSpecialityId: string | null;
  setSelectedSpecialityId: (id: string | null) => void;
  isNewSpeciality: boolean;
  setIsNewSpeciality: (value: boolean) => void;
  specialitySearch: string;
  setSpecialitySearch: (value: string) => void;
  specialityDetailHighlight: boolean;
  startNewSpeciality: () => void;

  categoryOptions: StaffSpecialityCategoryOption[];
};

const StaffSpecialityUiContext =
  createContext<StaffSpecialityUiContextValue | null>(null);

type ProviderProps = {
  initialTab?: StaffSpecialityWorkspaceTab;
  initialCategoryRecords: StaffSpecialityCategoryUiRecord[];
  initialSelectedCategoryId?: string | null;
  initialSpecialityRecords: StaffSpecialityUiRecord[];
  initialSelectedSpecialityId?: string | null;
  initialCategoryOptions?: StaffSpecialityCategoryOption[];
  children: ReactNode;
};

export function StaffSpecialityUiProvider({
  initialTab = 'specialities',
  initialCategoryRecords,
  initialSelectedCategoryId = null,
  initialSpecialityRecords,
  initialSelectedSpecialityId = null,
  initialCategoryOptions = [],
  children
}: ProviderProps) {
  const [activeTab, setActiveTabState] =
    useState<StaffSpecialityWorkspaceTab>(initialTab);

  const [categoryRecords, setCategoryRecords] = useState(
    initialCategoryRecords
  );
  const [selectedCategoryId, setSelectedCategoryIdState] = useState<
    string | null
  >(initialSelectedCategoryId);
  const [isNewCategory, setIsNewCategory] = useState(false);
  const [categoryDetailHighlight, setCategoryDetailHighlight] = useState(false);
  const [categorySearch, setCategorySearch] = useState('');

  const [specialityRecords, setSpecialityRecords] = useState(
    initialSpecialityRecords
  );
  const [selectedSpecialityId, setSelectedSpecialityIdState] = useState<
    string | null
  >(initialSelectedSpecialityId);
  const [isNewSpeciality, setIsNewSpeciality] = useState(false);
  const [specialityDetailHighlight, setSpecialityDetailHighlight] =
    useState(false);
  const [specialitySearch, setSpecialitySearch] = useState('');

  const [categoryOptions, setCategoryOptions] = useState(
    initialCategoryOptions
  );

  useEffect(() => {
    setCategoryRecords(initialCategoryRecords);
  }, [initialCategoryRecords]);

  useEffect(() => {
    setSpecialityRecords(initialSpecialityRecords);
  }, [initialSpecialityRecords]);

  useEffect(() => {
    setCategoryOptions(initialCategoryOptions);
  }, [initialCategoryOptions]);

  useEffect(() => {
    setSelectedCategoryIdState(initialSelectedCategoryId);
    setIsNewCategory(false);
  }, [initialSelectedCategoryId]);

  useEffect(() => {
    setSelectedSpecialityIdState(initialSelectedSpecialityId);
    setIsNewSpeciality(false);
  }, [initialSelectedSpecialityId]);

  useEffect(() => {
    setActiveTabState(initialTab);
  }, [initialTab]);

  const setActiveTab = useCallback((tab: StaffSpecialityWorkspaceTab) => {
    setActiveTabState(tab);
    setIsNewCategory(false);
    setIsNewSpeciality(false);
    setCategoryDetailHighlight(false);
    setSpecialityDetailHighlight(false);
  }, []);

  const setSelectedCategoryId = useCallback((id: string | null) => {
    setSelectedCategoryIdState(id);
    setIsNewCategory(false);
    setCategoryDetailHighlight(false);
  }, []);

  const setSelectedSpecialityId = useCallback((id: string | null) => {
    setSelectedSpecialityIdState(id);
    setIsNewSpeciality(false);
    setSpecialityDetailHighlight(false);
  }, []);

  const startNewCategory = useCallback(() => {
    setSelectedCategoryIdState(null);
    setIsNewCategory(true);
    setCategoryDetailHighlight(true);
  }, []);

  const startNewSpeciality = useCallback(() => {
    setSelectedSpecialityIdState(null);
    setIsNewSpeciality(true);
    setSpecialityDetailHighlight(true);
  }, []);

  useEffect(() => {
    if (!categoryDetailHighlight) return;
    const timer = window.setTimeout(
      () => setCategoryDetailHighlight(false),
      2800
    );
    return () => window.clearTimeout(timer);
  }, [categoryDetailHighlight]);

  useEffect(() => {
    if (!specialityDetailHighlight) return;
    const timer = window.setTimeout(
      () => setSpecialityDetailHighlight(false),
      2800
    );
    return () => window.clearTimeout(timer);
  }, [specialityDetailHighlight]);

  const value = useMemo(
    () => ({
      activeTab,
      setActiveTab,
      categoryRecords,
      setCategoryRecords,
      selectedCategoryId,
      setSelectedCategoryId,
      isNewCategory,
      setIsNewCategory,
      categorySearch,
      setCategorySearch,
      categoryDetailHighlight,
      startNewCategory,
      specialityRecords,
      setSpecialityRecords,
      selectedSpecialityId,
      setSelectedSpecialityId,
      isNewSpeciality,
      setIsNewSpeciality,
      specialitySearch,
      setSpecialitySearch,
      specialityDetailHighlight,
      startNewSpeciality,
      categoryOptions
    }),
    [
      activeTab,
      setActiveTab,
      categoryRecords,
      selectedCategoryId,
      setSelectedCategoryId,
      isNewCategory,
      categorySearch,
      categoryDetailHighlight,
      startNewCategory,
      specialityRecords,
      selectedSpecialityId,
      setSelectedSpecialityId,
      isNewSpeciality,
      specialitySearch,
      specialityDetailHighlight,
      startNewSpeciality,
      categoryOptions
    ]
  );

  return (
    <StaffSpecialityUiContext.Provider value={value}>
      {children}
    </StaffSpecialityUiContext.Provider>
  );
}

export function useStaffSpecialityUi() {
  const ctx = useContext(StaffSpecialityUiContext);
  if (!ctx) {
    throw new Error(
      'useStaffSpecialityUi must be used within StaffSpecialityUiProvider'
    );
  }
  return ctx;
}
