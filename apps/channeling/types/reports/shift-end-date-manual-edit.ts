export type ShiftEndDateManualEditChangeType = 'extended' | 'shortened' | 'unchanged';

export type ShiftEndDateManualEditReportQuery = {
  /** '__all__' or user id (manager who edited endsAt) */
  editedByUserId?: string;
  /** '__all__' or user id (cashier / shift owner) */
  cashierUserId?: string;
  /** '__all__' or location id */
  locationId?: string;
  /** '__all__' | 'extended' | 'shortened' */
  changeType?: string;
  /** Optional datetime-local start (`YYYY-MM-DDTHH:mm`). Empty means no start bound. */
  fromDateTime?: string;
  /** Optional datetime-local end (`YYYY-MM-DDTHH:mm`). Empty means no end bound. */
  toDateTime?: string;
};

export type ShiftEndDateManualEditReportRow = {
  id: string;
  createdAt: Date;
  shiftId: string | null;
  cashierUserId: string | null;
  cashierUserName: string | null;
  locationId: string | null;
  locationName: string | null;
  shiftStartedAt: Date | null;
  previousEndsAt: string | null;
  newEndsAt: string | null;
  durationDeltaMinutes: number | null;
  changeType: ShiftEndDateManualEditChangeType;
  shiftStatus: number | null;
  shiftStatusLabel: string;
  editedByUserId: string;
  editedByUserName: string | null;
  reason: string;
  ipAddress: string | null;
};

export type ShiftEndDateManualEditReportExportRow = {
  no: string;
  dateTime: string;
  shiftId: string;
  cashier: string;
  location: string;
  shiftStart: string;
  oldEnd: string;
  newEnd: string;
  durationChange: string;
  changeType: string;
  shiftStatus: string;
  editedBy: string;
  reason: string;
  ipAddress: string;
};
