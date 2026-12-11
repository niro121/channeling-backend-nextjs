'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode
} from 'react';
import type {
  PlannedDutyCell,
  RosterStaffRow,
  ShiftCell
} from '@/types/roster';

/**
 * add = Allocate (template / manual); replace = change a draft duty in place;
 * extra = one-off "+ Extra duty" (or edit of an extra duty when `shift` is set).
 */
export type RosterAllocationSheetMode = 'add' | 'replace' | 'extra';

/**
 * Fields the Allocate form must not let the manager change because the cell they
 * clicked already decides them. A form opened from the header button has no lock.
 * - staff / date: the cell's row and day.
 * - standing: 'adhoc' = no assignment covers the day (switch off and locked);
 *   'standing' = the planned assignment is preselected and locked.
 */
export type RosterAllocationFormLock = {
  staff: boolean;
  date: boolean;
  standing: 'adhoc' | 'standing' | null;
};

export type RosterAllocationFormTarget = {
  mode: RosterAllocationSheetMode;
  row: RosterStaffRow | null;
  dateIso: string | null;
  shift: ShiftCell | null;
  lock?: RosterAllocationFormLock | null;
  /** Planned duty being saved for this one day (planned chip click). */
  planned?: PlannedDutyCell | null;
};

/** Read-only duty details (chip click). */
export type DutyDetailsTarget = {
  row: RosterStaffRow;
  dateIso: string;
  shift: ShiftCell;
};

type ShiftRosterUiContextValue = {
  formTarget: RosterAllocationFormTarget | null;
  detailTarget: DutyDetailsTarget | null;
  historyRow: RosterStaffRow | null;
  viewRow: RosterStaffRow | null;
  /** Row whose empty days are about to be filled from its standing assignments. */
  fillRowTarget: RosterStaffRow | null;
  /** Header "Allocate Shift": staff / assignment, date range and a day-by-day preview. */
  allocateShiftsOpen: boolean;
  openAllocateShifts: () => void;
  closeAllocateShifts: () => void;
  openAdd: (prefill?: {
    row?: RosterStaffRow;
    dateIso?: string;
    lock?: RosterAllocationFormLock | null;
    planned?: PlannedDutyCell | null;
  }) => void;
  openReplace: (args: {
    row: RosterStaffRow;
    dateIso: string;
    shift: ShiftCell;
  }) => void;
  openExtra: (args: {
    row: RosterStaffRow;
    dateIso: string;
    shift?: ShiftCell | null;
  }) => void;
  openDetails: (args: DutyDetailsTarget) => void;
  closeDetails: () => void;
  openHistory: (row: RosterStaffRow) => void;
  openView: (row: RosterStaffRow) => void;
  openFillRow: (row: RosterStaffRow) => void;
  closeFillRow: () => void;
  closeFormSheet: () => void;
  closeHistorySheet: () => void;
  closeViewSheet: () => void;
};

const ShiftRosterUiContext = createContext<ShiftRosterUiContextValue | null>(
  null
);

export function ShiftRosterUiProvider({ children }: { children: ReactNode }) {
  const [formTarget, setFormTarget] =
    useState<RosterAllocationFormTarget | null>(null);
  const [detailTarget, setDetailTarget] = useState<DutyDetailsTarget | null>(
    null
  );
  const [historyRow, setHistoryRow] = useState<RosterStaffRow | null>(null);
  const [viewRow, setViewRow] = useState<RosterStaffRow | null>(null);
  const [fillRowTarget, setFillRowTarget] = useState<RosterStaffRow | null>(
    null
  );
  const [allocateShiftsOpen, setAllocateShiftsOpen] = useState(false);
  const openAllocateShifts = useCallback(() => setAllocateShiftsOpen(true), []);
  const closeAllocateShifts = useCallback(
    () => setAllocateShiftsOpen(false),
    []
  );

  const openAdd = useCallback(
    (prefill?: {
      row?: RosterStaffRow;
      dateIso?: string;
      lock?: RosterAllocationFormLock | null;
      planned?: PlannedDutyCell | null;
    }) => {
      setFormTarget({
        mode: 'add',
        row: prefill?.row ?? null,
        dateIso: prefill?.dateIso ?? null,
        shift: null,
        lock: prefill?.lock ?? null,
        planned: prefill?.planned ?? null
      });
    },
    []
  );

  const openReplace = useCallback(
    (args: { row: RosterStaffRow; dateIso: string; shift: ShiftCell }) => {
      setDetailTarget(null);
      setFormTarget({
        mode: 'replace',
        row: args.row,
        dateIso: args.dateIso,
        shift: args.shift
      });
    },
    []
  );

  const openExtra = useCallback(
    (args: { row: RosterStaffRow; dateIso: string; shift?: ShiftCell | null }) => {
      setDetailTarget(null);
      setFormTarget({
        mode: 'extra',
        row: args.row,
        dateIso: args.dateIso,
        shift: args.shift ?? null
      });
    },
    []
  );

  const openDetails = useCallback((args: DutyDetailsTarget) => {
    setDetailTarget(args);
  }, []);

  const closeDetails = useCallback(() => setDetailTarget(null), []);

  const openHistory = useCallback((row: RosterStaffRow) => {
    setHistoryRow(row);
  }, []);

  const openView = useCallback((row: RosterStaffRow) => {
    setViewRow(row);
  }, []);

  const openFillRow = useCallback((row: RosterStaffRow) => {
    setFillRowTarget(row);
  }, []);
  const closeFillRow = useCallback(() => setFillRowTarget(null), []);

  const closeFormSheet = useCallback(() => setFormTarget(null), []);
  const closeHistorySheet = useCallback(() => setHistoryRow(null), []);
  const closeViewSheet = useCallback(() => setViewRow(null), []);

  const value = useMemo(
    () => ({
      formTarget,
      detailTarget,
      historyRow,
      viewRow,
      fillRowTarget,
      allocateShiftsOpen,
      openAllocateShifts,
      closeAllocateShifts,
      openAdd,
      openReplace,
      openExtra,
      openDetails,
      closeDetails,
      openHistory,
      openView,
      openFillRow,
      closeFillRow,
      closeFormSheet,
      closeHistorySheet,
      closeViewSheet
    }),
    [
      formTarget,
      detailTarget,
      historyRow,
      viewRow,
      fillRowTarget,
      allocateShiftsOpen,
      openAllocateShifts,
      closeAllocateShifts,
      openAdd,
      openReplace,
      openExtra,
      openDetails,
      closeDetails,
      openHistory,
      openView,
      openFillRow,
      closeFillRow,
      closeFormSheet,
      closeHistorySheet,
      closeViewSheet
    ]
  );

  return (
    <ShiftRosterUiContext.Provider value={value}>
      {children}
    </ShiftRosterUiContext.Provider>
  );
}

export function useShiftRosterUi() {
  const ctx = useContext(ShiftRosterUiContext);
  if (!ctx) {
    throw new Error(
      'useShiftRosterUi must be used within ShiftRosterUiProvider'
    );
  }
  return ctx;
}
