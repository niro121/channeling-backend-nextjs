import type { AuthUserSummary } from '@/lib/helpers/resolve-auth-users.helper';

export const DESIGNATION_CODE_PREFIX = 'DES';

/** Optional clinical / non-clinical flag on Designation (not StaffCategory). */
export const DESIGNATION_CLINICAL_TYPES = ['clinical', 'non-clinical'] as const;
export type DesignationClinicalType = (typeof DESIGNATION_CLINICAL_TYPES)[number];

export const DESIGNATION_CLINICAL_TYPE_OPTION_LABELS: Record<
  DesignationClinicalType,
  string
> = {
  clinical: 'Clinical',
  'non-clinical': 'Non-Clinical'
};

/** UI label for Designation.clinicalType. */
export const DESIGNATION_CLINICAL_TYPE_LABEL = 'Clinical Type';

/** Select sentinel for unset clinical type (Radix Select cannot use empty string). */
export const DESIGNATION_CLINICAL_TYPE_UNSET = '_none';

export type DesignationAuditUser = {
  name: string;
  role?: string;
};

export type DesignationTypeOption = {
  id: DesignationClinicalType | string;
  name: string;
};

export type DesignationUiRecord = {
  id: string;
  code: string;
  name: string;
  clinicalType: DesignationClinicalType | string;
  description: string;
  /**
   * Derived: staff soft-ref and/or VacancyRequest / JobPost relations.
   * When true, update/delete are blocked.
   */
  inUse: boolean;
  staffCount: number;
  vacancyRequestCount: number;
  jobPostCount: number;
  createdAt: string;
  updatedAt: string;
  createdByUser: DesignationAuditUser;
  updatedByUser: DesignationAuditUser;
};

export type DesignationFormValues = {
  name: string;
  code: string;
  clinicalType: string;
  description: string;
};

export type DesignationPayload = {
  name: string;
  /** Empty string when clinical type is not set. */
  clinicalType?: DesignationClinicalType | string;
  description?: string;
};

export type GetDesignationParams = {
  search?: string;
};

export type DesignationServiceRecord = {
  id: string;
  code: string;
  name: string;
  clinicalType: string;
  description: string;
  inUse: boolean;
  staffCount: number;
  vacancyRequestCount: number;
  jobPostCount: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
  createdUser: AuthUserSummary | null;
  updatedUser: AuthUserSummary | null;
};
