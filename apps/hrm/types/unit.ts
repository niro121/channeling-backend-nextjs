import type { AuthUserSummary } from '@/lib/helpers/resolve-auth-users.helper';

/** Prefix for `generateRecordCode` → e.g. `UN-1`, `UN-2`. */
export const UNIT_CODE_PREFIX = 'UN';

export const UNIT_STATUS = {
  UNPUBLISH: 0,
  PUBLISH: 1
} as const;

export type UnitStatus = (typeof UNIT_STATUS)[keyof typeof UNIT_STATUS];

export const UNIT_STATUS_OPTIONS = [
  { id: '0', name: 'Unpublish' },
  { id: '1', name: 'Publish' }
] as const;

export type UnitAuditUser = {
  name: string;
  role?: string;
};

export type UnitDepartmentSummary = {
  id: string;
  /** Display label (may include institution disambiguation). */
  name: string;
  /** Raw Department.name without institution suffix. */
  departmentName: string;
  institutionId: number;
  institutionName: string;
  institutionCode: string;
};

/** UI record for Designations-style master–detail. */
export type UnitUiRecord = {
  id: string;
  name: string;
  code: string;
  description: string;
  departmentId: string;
  departmentName: string;
  departmentLabel: string;
  institutionId: number;
  institutionName: string;
  institutionCode: string;
  /** 0 = unpublish, 1 = publish */
  status: UnitStatus;
  createdAt: string;
  updatedAt: string;
  createdByUser: UnitAuditUser;
  updatedByUser: UnitAuditUser;
};

export type UnitFormValues = {
  name: string;
  description: string;
  departmentId: string;
  status: string;
};

/** Create/update payload (code is auto-generated on create). */
export type UnitPayload = {
  name: string;
  description?: string;
  departmentId: string;
  status: number;
};

export type GetUnitParams = {
  search?: string;
  status?: string;
  departmentId?: string;
};

export type UnitServiceRecord = {
  id: string;
  name: string;
  code: string;
  description: string;
  departmentId: string;
  departmentName: string;
  departmentLabel: string;
  institutionId: number;
  institutionName: string;
  institutionCode: string;
  status: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
  createdUser: AuthUserSummary | null;
  updatedUser: AuthUserSummary | null;
};

export function emptyUnitFormValues(): UnitFormValues {
  return {
    name: '',
    description: '',
    departmentId: '',
    status: String(UNIT_STATUS.PUBLISH)
  };
}

export function unitStatusLabel(status: number): string {
  return status === UNIT_STATUS.PUBLISH ? 'Publish' : 'Unpublish';
}
