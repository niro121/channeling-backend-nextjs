import type { GetStaffParams, Staff } from '@archmage/shared';
import type { AuthUserSummary } from '@/lib/helpers/resolve-auth-users.helper';
import { TITLE_LIST, GENDER_OPTIONS, STAFF_STATUS_OPTIONS } from '@archmage/shared';

export type { GetStaffParams, Staff };

export { TITLE_LIST, GENDER_OPTIONS, STAFF_STATUS_OPTIONS };

/** Prefix for `generateRecordCode` → e.g. `ST-1`, `ST-2`. */
export const STAFF_CODE_PREFIX = 'ST';

/** Prefix for legacy staff codes → e.g. `ST-LG-1`, `ST-LG-2`. */
export const STAFF_LEGACY_CODE_PREFIX = 'ST-LG';

export type StaffHrDetails = {
  initials?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  homeTelephone?: string | null;
  email?: string | null;
  secondaryEmail?: string | null;
  zoneCode?: string | null;
  fingerPrintRfid?: string | null;
  staffCodeLegacy?: string | null;
  epfNumber?: string | null;
  etfNumber?: string | null;
  registrationNumber?: string | null;
  dateResigned?: Date | null;
  resignedWithoutNotice?: boolean;
  resignedWithNoticeDate?: Date | null;
  dateRetired?: Date | null;
  specialityIds?: string[];
};

export type StaffPersonalDetails = {
  nationality?: string | null;
  bloodGroup?: string | null;
  religion?: string | null;
  civilStatus?: string | null;
  gsDivision?: string | null;
  pollingDivision?: string | null;
  transportMode?: string | null;
};

export type StaffHrContactDetails = {
  permanentAddress?: string | null;
  postalAddress?: string | null;
  faxNumber?: string | null;
};

export type StaffDependentCounts = {
  maleAbove18?: number;
  femaleAbove18?: number;
  maleBelow18?: number;
  femaleBelow18?: number;
};

export type StaffFamilyInfo = {
  spouseName?: string | null;
  spouseOccupation?: string | null;
  fatherName?: string | null;
  fatherOccupation?: string | null;
  motherName?: string | null;
  motherOccupation?: string | null;
  guardianName?: string | null;
  guardianOccupation?: string | null;
  guardianRelationship?: string | null;
  guardianAddress?: string | null;
  guardianContactNumber?: string | null;
  fatherInLawName?: string | null;
  fatherInLawOccupation?: string | null;
  motherInLawName?: string | null;
  motherInLawOccupation?: string | null;
  inLawAddress?: string | null;
  inLawContactNumber?: string | null;
};

export type StaffEmergencyContact = {
  name?: string | null;
  relationship?: string | null;
  address?: string | null;
  contactNumber?: string | null;
};

export type StaffPersonnelDetails = {
  personal?: StaffPersonalDetails | null;
  contact?: StaffHrContactDetails | null;
  family?: StaffFamilyInfo | null;
  dependents?: StaffDependentCounts | null;
  emergency?: StaffEmergencyContact | null;
};

export type StaffWelfareDetails = {
  eligibleValue?: number | null;
  utilizedThisYear?: number | null;
};

export type StaffEmploymentInfo = {
  institution?: string | null;
  department?: string | null;
  employeeStatus?: string | null;
  staffCategory?: string | null;
  staffGrade?: string | null;
  staffDesignation?: string | null;
  /** Current basic salary snapshot (LKR). History: StaffEmploymentChange field=basic. */
  basic?: number | null;
  roster?: string | null;
  shift?: string | null;
};

export type StaffPayrollDetails = {
  payingMethod?: string | null;
  salaryPaymentMethod?: string | null;
  bank?: string | null;
  bankBranch?: string | null;
  accountNumber?: string | null;
};

export type StaffWorkingHours = {
  perWeekStandard?: number | null;
  perWeekOt?: number | null;
  perWeekNoPay?: number | null;
};

export type StaffEmploymentPermissions = {
  allowedLateInLeave?: boolean;
  allowedEarlyOutLeave?: boolean;
};

export type StaffEmploymentNotes = {
  memo?: string | null;
};

export type StaffEmploymentDetails = {
  welfare?: StaffWelfareDetails | null;
  employment?: StaffEmploymentInfo | null;
  payroll?: StaffPayrollDetails | null;
  workingHours?: StaffWorkingHours | null;
  permissions?: StaffEmploymentPermissions | null;
  notes?: StaffEmploymentNotes | null;
};

export type StaffEmploymentPayload = {
  employmentDetails?: StaffEmploymentDetails;
  /** Soft-warn ack for Institution / Working Department changes with standing assignments (INT-H4). */
  acknowledgedWarnings?: boolean;
};

export type StaffPersonnelPayload = {
  title?: string;
  name?: string;
  initials?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  nic?: string;
  dateOfBirth?: Date | null;
  contactMobile?: string;
  homeTelephone?: string | null;
  email?: string | null;
  personnelDetails?: StaffPersonnelDetails;
};

export type StaffGeneralPayload = Staff & {
  hrDetails?: StaffHrDetails;
};

export type StaffRecord = Staff & {
  id: string;
  migrateSourceId?: string | null;
  hrDetails?: StaffHrDetails | null;
  personnelDetails?: StaffPersonnelDetails | null;
  employmentDetails?: StaffEmploymentDetails | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy?: string | null;
  updatedBy?: string | null;
};

export type StaffWithAuthUsers = StaffRecord & {
  createdUser: AuthUserSummary | null;
  updatedUser: AuthUserSummary | null;
};

export type StaffCrudOptions = {
  syncToChanneling?: boolean;
  /** Wave 9 — link new staff to an accepted appointment letter. */
  appointmentLetterId?: string;
};

export type StaffActionResult = {
  saved: boolean;
  id?: string;
  channelingSynced?: boolean;
  channelingWarning?: string;
};

export type GeneralFormValues = {
  staffCode: string;
  title: string;
  initials: string;
  name: string;
  firstName: string;
  lastName: string;
  fullName: string;
  nameWithInitials: string;
  nic: string;
  dateOfBirth: Date | undefined;
  gender: string;
  mobileNumber: string;
  homeTelephone: string;
  email: string;
  secondaryEmail: string;
  address: string;
  zoneCode: string;
  fingerPrintRfid: string;
  staffCodeLegacy: string;
  epfNumber: string;
  etfNumber: string;
  registrationNumber: string;
  dateJoined: Date | undefined;
  dateResigned: Date | undefined;
  resignedWithoutNotice: boolean;
  resignedWithNoticeDate: Date | undefined;
  dateRetired: Date | undefined;
  status: string;
  specialityIds: string[];
};

export type HrDetailFormValues = {
  title: string;
  initials: string;
  firstName: string;
  lastName: string;
  fullName: string;
  nameWithInitials: string;
  nic: string;
  dateOfBirth: Date | undefined;
  mobileNumber: string;
  homeTelephone: string;
  email: string;
  nationality: string;
  bloodGroup: string;
  religion: string;
  civilStatus: string;
  gsDivision: string;
  pollingDivision: string;
  transportMode: string;
  permanentAddress: string;
  postalAddress: string;
  faxNumber: string;
  spouseName: string;
  spouseOccupation: string;
  maleAbove18: string;
  femaleAbove18: string;
  maleBelow18: string;
  femaleBelow18: string;
  fatherName: string;
  fatherOccupation: string;
  motherName: string;
  motherOccupation: string;
  guardianName: string;
  guardianOccupation: string;
  guardianRelationship: string;
  guardianAddress: string;
  guardianContactNumber: string;
  fatherInLawName: string;
  fatherInLawOccupation: string;
  motherInLawName: string;
  motherInLawOccupation: string;
  inLawAddress: string;
  inLawContactNumber: string;
  emergencyContactName: string;
  emergencyRelationship: string;
  emergencyAddress: string;
  emergencyContactNumber: string;
};

export type EmploymentFormValues = {
  eligibleWelfareValue: string;
  utilizedThisYear: string;
  institution: string;
  department: string;
  employeeStatus: string;
  staffCategory: string;
  staffGrade: string;
  staffDesignation: string;
  /** Current basic salary snapshot (string for form input). */
  basic: string;
  /** Manage Roster business code (e.g. CHN). */
  roster: string;
  shift: string;
  payingMethod: string;
  salaryPaymentMethod: string;
  bank: string;
  bankBranch: string;
  accountNumber: string;
  perWeekStandard: string;
  perWeekOt: string;
  perWeekNoPay: string;
  allowedLateInLeave: boolean;
  allowedEarlyOutLeave: boolean;
  memo: string;
};

/** Live masters for Staff Employment tab (CS4 / INT-S3). */
export type StaffEmploymentSelectOption = {
  id: string;
  name: string;
};

/** Department option scoped by institution (0–3). */
export type StaffEmploymentDepartmentOption = StaffEmploymentSelectOption & {
  institutionId: number;
};

/** Roster option includes Manage Roster department for Employment filtering. */
export type StaffEmploymentRosterOption = StaffEmploymentSelectOption & {
  departmentId: string;
};

export type StaffEmploymentFormOptions = {
  departments: StaffEmploymentDepartmentOption[];
  designations: StaffEmploymentSelectOption[];
  grades: StaffEmploymentSelectOption[];
  categories: StaffEmploymentSelectOption[];
  /** id = ManageRoster.code */
  rosters: StaffEmploymentRosterOption[];
};
