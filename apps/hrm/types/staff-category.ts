import type { AuthUserSummary } from '@/lib/helpers/resolve-auth-users.helper';

export const STAFF_CATEGORY_CODE_PREFIX = 'SC';

/** Legacy enum keys previously stored on employment.staffCategory / payroll filters. */
export const LEGACY_STAFF_CATEGORY_KEYS = [
  'medical',
  'nursing',
  'administrative',
  'technical',
  'support'
] as const;

export type LegacyStaffCategoryKey = (typeof LEGACY_STAFF_CATEGORY_KEYS)[number];

export const LEGACY_STAFF_CATEGORY_SEED: Array<{
  legacyKey: LegacyStaffCategoryKey;
  name: string;
  description: string;
}> = [
  { legacyKey: 'medical', name: 'Medical', description: 'Medical staff' },
  { legacyKey: 'nursing', name: 'Nursing', description: 'Nursing staff' },
  {
    legacyKey: 'administrative',
    name: 'Administrative',
    description: 'Administrative staff'
  },
  { legacyKey: 'technical', name: 'Technical', description: 'Technical staff' },
  { legacyKey: 'support', name: 'Support', description: 'Support staff' }
];

/**
 * @deprecated Prefer Staff Category master via `getStaffCategoryOptions`.
 * Kept for payroll / filter label fallback until those services resolve masters.
 */
export const STAFF_CATEGORIES = LEGACY_STAFF_CATEGORY_KEYS;

/** @deprecated Use StaffCategoryId from master ObjectIds. */
export type StaffCategoryId = LegacyStaffCategoryKey;

/** @deprecated Prefer master labels. */
export const STAFF_CATEGORY_LABELS: Record<LegacyStaffCategoryKey, string> = {
  medical: 'Medical',
  nursing: 'Nursing',
  administrative: 'Administrative',
  technical: 'Technical',
  support: 'Support'
};

/** @deprecated Prefer `getStaffCategoryOptions`. */
export const STAFF_CATEGORY_OPTIONS = LEGACY_STAFF_CATEGORY_KEYS.map((id) => ({
  id,
  name: STAFF_CATEGORY_LABELS[id]
})) as ReadonlyArray<{ id: LegacyStaffCategoryKey; name: string }>;

export const STAFF_CATEGORY_STATUS_OPTIONS = [
  { id: '0', name: 'Inactive' },
  { id: '1', name: 'Active' }
] as const;

export function staffCategoryLabel(id: string | null | undefined): string {
  if (!id) return '';
  if (id in STAFF_CATEGORY_LABELS) {
    return STAFF_CATEGORY_LABELS[id as LegacyStaffCategoryKey];
  }
  return id;
}

export type StaffCategoryAuditUser = {
  name: string;
  role?: string;
};

export type StaffCategoryUiRecord = {
  id: string;
  code: string;
  name: string;
  description: string;
  status: number;
  /**
   * Derived: Staff.employmentDetails.employment.staffCategory === this id.
   * When true, update/delete are blocked.
   */
  inUse: boolean;
  staffCount: number;
  createdAt: string;
  updatedAt: string;
  createdByUser: StaffCategoryAuditUser;
  updatedByUser: StaffCategoryAuditUser;
};

export type StaffCategoryFormValues = {
  name: string;
  code: string;
  description: string;
  status: string;
};

export type StaffCategoryPayload = {
  name: string;
  description?: string;
  status: number;
};

export type GetStaffCategoryParams = {
  search?: string;
  activeOnly?: boolean;
};

export type StaffCategoryOption = {
  id: string;
  name: string;
};

export type StaffCategoryServiceRecord = {
  id: string;
  code: string;
  name: string;
  description: string;
  status: number;
  inUse: boolean;
  staffCount: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
  createdUser: AuthUserSummary | null;
  updatedUser: AuthUserSummary | null;
};
