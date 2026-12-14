import type { AuthUserSummary } from '@/lib/helpers/resolve-auth-users.helper';

export const STAFF_SPECIALITY_CATEGORY_CODE_PREFIX = 'SSC';

/** Legacy enum keys previously stored on StaffSpeciality.categoryId. */
export const LEGACY_STAFF_SPECIALITY_CATEGORY_KEYS = [
  'clinical',
  'nursing',
  'admin'
] as const;

export type LegacyStaffSpecialityCategoryKey =
  (typeof LEGACY_STAFF_SPECIALITY_CATEGORY_KEYS)[number];

export const LEGACY_STAFF_SPECIALITY_CATEGORY_SEED: Array<{
  legacyKey: LegacyStaffSpecialityCategoryKey;
  name: string;
  description: string;
}> = [
  {
    legacyKey: 'clinical',
    name: 'Clinical',
    description: 'Clinical specialities'
  },
  {
    legacyKey: 'nursing',
    name: 'Nursing',
    description: 'Nursing specialities'
  },
  {
    legacyKey: 'admin',
    name: 'Admin',
    description: 'Administrative specialities'
  }
];

export const STAFF_SPECIALITY_CATEGORY_STATUS_OPTIONS = [
  { id: '0', name: 'Inactive' },
  { id: '1', name: 'Active' }
] as const;

export type StaffSpecialityCategoryAuditUser = {
  name: string;
  role?: string;
};

export type StaffSpecialityWorkspaceTab = 'categories' | 'specialities';

export const STAFF_SPECIALITY_WORKSPACE_TAB_LABELS: Record<
  StaffSpecialityWorkspaceTab,
  string
> = {
  categories: 'Categories',
  specialities: 'Specialities'
};

export type StaffSpecialityCategoryUiRecord = {
  id: string;
  code: string;
  name: string;
  description: string;
  status: number;
  /**
   * Derived: StaffSpeciality.categoryId === this id.
   * When true, update/delete are blocked.
   */
  inUse: boolean;
  specialityCount: number;
  createdAt: string;
  updatedAt: string;
  createdByUser: StaffSpecialityCategoryAuditUser;
  updatedByUser: StaffSpecialityCategoryAuditUser;
};

export type StaffSpecialityCategoryFormValues = {
  name: string;
  code: string;
  description: string;
  status: string;
};

export type StaffSpecialityCategoryPayload = {
  name: string;
  description?: string;
  status: number;
};

export type GetStaffSpecialityCategoryParams = {
  search?: string;
  activeOnly?: boolean;
};

export type StaffSpecialityCategoryOption = {
  id: string;
  name: string;
};

export type StaffSpecialityCategoryServiceRecord = {
  id: string;
  code: string;
  name: string;
  description: string;
  status: number;
  inUse: boolean;
  specialityCount: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
  createdUser: AuthUserSummary | null;
  updatedUser: AuthUserSummary | null;
};
