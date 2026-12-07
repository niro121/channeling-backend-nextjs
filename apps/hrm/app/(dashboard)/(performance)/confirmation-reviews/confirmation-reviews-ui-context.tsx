'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode
} from 'react';
import type { ConfirmationReviewRecord } from '@/types/performance';

export type ConfirmationReviewFormMode = 'create' | 'edit';

type FormSheetState = {
  mode: ConfirmationReviewFormMode;
  record: ConfirmationReviewRecord | null;
} | null;

type ConfirmationReviewsUiContextValue = {
  formSheet: FormSheetState;
  openCreate: () => void;
  openEdit: (record: ConfirmationReviewRecord) => void;
  closeForm: () => void;
};

const ConfirmationReviewsUiContext =
  createContext<ConfirmationReviewsUiContextValue | null>(null);

export function ConfirmationReviewsUiProvider({
  children
}: {
  children: ReactNode;
}) {
  const [formSheet, setFormSheet] = useState<FormSheetState>(null);

  const openCreate = useCallback(
    () => setFormSheet({ mode: 'create', record: null }),
    []
  );
  const openEdit = useCallback(
    (record: ConfirmationReviewRecord) =>
      setFormSheet({ mode: 'edit', record }),
    []
  );
  const closeForm = useCallback(() => setFormSheet(null), []);

  const value = useMemo(
    () => ({ formSheet, openCreate, openEdit, closeForm }),
    [formSheet, openCreate, openEdit, closeForm]
  );

  return (
    <ConfirmationReviewsUiContext.Provider value={value}>
      {children}
    </ConfirmationReviewsUiContext.Provider>
  );
}

export function useConfirmationReviewsUi() {
  const ctx = useContext(ConfirmationReviewsUiContext);
  if (!ctx) {
    throw new Error(
      'useConfirmationReviewsUi must be used within ConfirmationReviewsUiProvider'
    );
  }
  return ctx;
}
