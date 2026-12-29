export type PreviousDayWhtAmountQuery = {
  /** Single calendar day `YYYY-MM-DD`. Service expands to 00:00–23:59. */
  reportDate?: string;
  locationId?: string;
  feeMode?: 'all' | 'hospital_fee_only' | 'professional_fee_only';
};

export type PreviousDayWhtAmountRow = {
  key: string;
  bookingType: string;
  totalChannel: number;
  discount: number;
  cancel: number;
  refund: number;
  nettAmount: number;
};

export type PreviousDayWhtAmountResult = {
  success: boolean;
  data?: PreviousDayWhtAmountRow[];
  totals?: PreviousDayWhtAmountRow;
  /** Sum of active doctor-payment receipt `whd` values paid on the report day (unique receipts). */
  whtAmount?: number;
  /** totals.nettAmount + whtAmount */
  netTotal?: number;
  totalRecords?: number;
  message?: string;
};

export type PreviousDayWhtAmountContentProps = {
  locationOptions: Array<{ id: string; name: string }>;
  currentUserName: string;
};

export const PREVIOUS_DAY_WHT_DATE_TYPE_OPTIONS = [
  { id: 'session_date', name: 'Session Date' },
] as const;

export const PREVIOUS_DAY_WHT_FEE_MODE_OPTIONS = [
  { id: 'hospital_fee_only', name: 'Hospital Fee Only' },
  { id: 'professional_fee_only', name: 'Professional Fee Only' },
  { id: 'all', name: 'All' },
] as const;
