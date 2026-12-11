'use server';

import { z } from 'zod';
import prisma, { Prisma } from '@/lib/prisma';
import type { AuditUser } from '@/lib/audit-user';
import { toAuditUser } from '@/lib/audit-user';
import {
  resolveAuthUsers,
  type AuthUserSummary
} from '@/lib/helpers/resolve-auth-users.helper';
import { generateRecordCode } from '@/lib/conventions/record-code-generator';
import {
  getInstitutionName,
  getInstitutionShortCode
} from '@/types/institution';
import { DEPARTMENT_STATUS } from '@/types/department';
import {
  UNIT_CODE_PREFIX,
  UNIT_STATUS,
  type GetUnitParams,
  type UnitDepartmentSummary,
  type UnitPayload,
  type UnitServiceRecord
} from '@/types/unit';

const unitPayloadSchema = z.object({
  name: z
    .string()
    .min(1, 'Unit name is required')
    .max(150, 'Must be less than 150 characters')
    .transform((value) => value.trim()),
  description: z
    .string()
    .max(500, 'Must be less than 500 characters')
    .optional()
    .default('')
    .transform((value) => value.trim()),
  departmentId: z
    .string()
    .min(1, 'Department is required')
    .transform((value) => value.trim()),
  status: z
    .number()
    .int()
    .refine((val) => val === 0 || val === 1, {
      message: 'Status must be Unpublish (0) or Publish (1)'
    })
});

function toIsoString(value: Date | string | null | undefined): string {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

type DepartmentLookup = {
  id: string;
  name: string;
  institution: number;
};

function departmentDisplayLabel(
  department: DepartmentLookup,
  nameCounts?: Map<string, number>
): {
  departmentName: string;
  departmentLabel: string;
  institutionId: number;
  institutionName: string;
  institutionCode: string;
} {
  const institutionName = getInstitutionName(department.institution);
  const institutionCode = getInstitutionShortCode(department.institution);
  const needsInstitution =
    nameCounts != null && (nameCounts.get(department.name) ?? 0) > 1;

  return {
    departmentName: department.name,
    departmentLabel: needsInstitution
      ? `${department.name} (${institutionCode || institutionName})`
      : department.name,
    institutionId: department.institution,
    institutionName,
    institutionCode
  };
}

function mapServiceRecord(
  record: {
    id: string;
    name: string;
    code: string;
    description: string;
    departmentId: string;
    status: number;
    createdAt: Date;
    updatedAt: Date;
    createdBy: string | null;
    updatedBy: string | null;
  },
  department: DepartmentLookup | null | undefined,
  users?: {
    createdUser: AuthUserSummary | null;
    updatedUser: AuthUserSummary | null;
  },
  nameCounts?: Map<string, number>
): UnitServiceRecord {
  const deptMeta = department
    ? departmentDisplayLabel(department, nameCounts)
    : {
        departmentName: '—',
        departmentLabel: '—',
        institutionId: -1,
        institutionName: '—',
        institutionCode: ''
      };

  return {
    id: record.id,
    name: record.name,
    code: record.code,
    description: record.description,
    departmentId: record.departmentId,
    departmentName: deptMeta.departmentName,
    departmentLabel: deptMeta.departmentLabel,
    institutionId: deptMeta.institutionId,
    institutionName: deptMeta.institutionName,
    institutionCode: deptMeta.institutionCode,
    status: record.status,
    createdAt: toIsoString(record.createdAt),
    updatedAt: toIsoString(record.updatedAt),
    createdBy: record.createdBy,
    updatedBy: record.updatedBy,
    createdUser: users?.createdUser ?? null,
    updatedUser: users?.updatedUser ?? null
  };
}

async function loadDepartmentsByIds(
  ids: string[]
): Promise<{
  map: Map<string, DepartmentLookup>;
  nameCounts: Map<string, number>;
}> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (!unique.length) {
    return { map: new Map(), nameCounts: new Map() };
  }

  const departments = await prisma.department.findMany({
    where: { id: { in: unique } },
    select: {
      id: true,
      name: true,
      institution: true
    }
  });

  const nameCounts = new Map<string, number>();
  for (const row of departments) {
    nameCounts.set(row.name, (nameCounts.get(row.name) ?? 0) + 1);
  }

  return {
    map: new Map(departments.map((dept) => [dept.id, dept])),
    nameCounts
  };
}

function buildWhere(params: GetUnitParams): Prisma.UnitWhereInput {
  const where: Prisma.UnitWhereInput = {};
  const and: Prisma.UnitWhereInput[] = [];

  const search = params.search?.trim();
  if (search) {
    and.push({
      OR: [
        { name: { contains: search, mode: Prisma.QueryMode.insensitive } },
        { code: { contains: search, mode: Prisma.QueryMode.insensitive } },
        { description: { contains: search, mode: Prisma.QueryMode.insensitive } }
      ]
    });
  }

  if (params.status === '0' || params.status === '1') {
    and.push({ status: Number.parseInt(params.status, 10) });
  }

  if (params.departmentId?.trim()) {
    and.push({ departmentId: params.departmentId.trim() });
  }

  if (and.length) where.AND = and;
  return where;
}

const unitSelect = {
  id: true,
  name: true,
  code: true,
  description: true,
  departmentId: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  createdBy: true,
  updatedBy: true
} as const;

/** Published departments for unit form/filter options. */
export async function getLinkedDepartmentOptions(): Promise<{
  success: boolean;
  data?: UnitDepartmentSummary[];
  error?: { message?: string };
}> {
  try {
    const rows = await prisma.department.findMany({
      where: { status: DEPARTMENT_STATUS.PUBLISH },
      select: { id: true, name: true, institution: true },
      orderBy: { name: 'asc' }
    });

    const nameCounts = new Map<string, number>();
    for (const row of rows) {
      nameCounts.set(row.name, (nameCounts.get(row.name) ?? 0) + 1);
    }

    return {
      success: true,
      data: rows.map((row) => {
        const meta = departmentDisplayLabel(row, nameCounts);
        return {
          id: row.id,
          name: meta.departmentLabel,
          departmentName: meta.departmentName,
          institutionId: meta.institutionId,
          institutionName: meta.institutionName,
          institutionCode: meta.institutionCode
        };
      })
    };
  } catch (error: any) {
    console.error('getLinkedDepartmentOptions error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to fetch departments' }
    };
  }
}

export async function getUnitList(params: GetUnitParams = {}): Promise<{
  success: boolean;
  data?: UnitServiceRecord[];
  error?: { message?: string };
}> {
  try {
    const records = await prisma.unit.findMany({
      where: buildWhere(params),
      select: unitSelect,
      orderBy: [{ name: 'asc' }]
    });

    const { map: departmentMap, nameCounts } = await loadDepartmentsByIds(
      records.map((record) => record.departmentId)
    );
    const withUsers = await resolveAuthUsers(records);

    return {
      success: true,
      data: withUsers.map((record) =>
        mapServiceRecord(
          record,
          departmentMap.get(record.departmentId),
          {
            createdUser: record.createdUser,
            updatedUser: record.updatedUser
          },
          nameCounts
        )
      )
    };
  } catch (error: any) {
    console.error('getUnitList error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to fetch units' }
    };
  }
}

/** Published unit master rows for selectors in other modules. */
export async function getUnitOptions(): Promise<{
  success: boolean;
  data?: { id: string; name: string }[];
  error?: { message?: string };
}> {
  try {
    const units = await prisma.unit.findMany({
      where: { status: UNIT_STATUS.PUBLISH },
      select: { id: true, name: true, code: true },
      orderBy: [{ name: 'asc' }]
    });

    return {
      success: true,
      data: units.map((unit) => ({
        id: unit.id,
        name: `${unit.name} (${unit.code})`
      }))
    };
  } catch (error: any) {
    console.error('getUnitOptions error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to fetch units' }
    };
  }
}

export async function getUnitById(id: string): Promise<{
  success: boolean;
  data?: UnitServiceRecord;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid unit ID' } };
    }

    const record = await prisma.unit.findUnique({
      where: { id },
      select: unitSelect
    });
    if (!record) {
      return { success: false, error: { message: 'Unit not found' } };
    }

    const { map: departmentMap, nameCounts } = await loadDepartmentsByIds([
      record.departmentId
    ]);
    const [withUsers] = await resolveAuthUsers([record]);

    return {
      success: true,
      data: mapServiceRecord(
        withUsers,
        departmentMap.get(record.departmentId),
        {
          createdUser: withUsers.createdUser,
          updatedUser: withUsers.updatedUser
        },
        nameCounts
      )
    };
  } catch (error: any) {
    console.error('getUnitById error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to get unit' }
    };
  }
}

async function findDuplicateNamePerDepartment(
  name: string,
  departmentId: string,
  excludeId?: string
): Promise<{ id: string; name: string } | null> {
  const existing = await prisma.unit.findFirst({
    where: {
      name: { equals: name, mode: Prisma.QueryMode.insensitive },
      departmentId,
      ...(excludeId ? { id: { not: excludeId } } : {})
    },
    select: { id: true, name: true }
  });
  return existing;
}

async function resolveDepartmentForWrite(departmentId: string): Promise<
  | { success: true; department: DepartmentLookup }
  | {
      success: false;
      error: { message: string; issues?: Record<string, string[]> };
    }
> {
  const department = await prisma.department.findUnique({
    where: { id: departmentId },
    select: {
      id: true,
      name: true,
      institution: true
    }
  });

  if (!department) {
    return {
      success: false,
      error: {
        message: 'Department not found',
        issues: { departmentId: ['Department not found'] }
      }
    };
  }

  return { success: true, department };
}

export async function createUnit(
  payload: UnitPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: UnitServiceRecord;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    const parsed = unitPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors as Record<string, string[]>
        }
      };
    }

    const departmentResult = await resolveDepartmentForWrite(
      parsed.data.departmentId
    );
    if (!departmentResult.success) {
      return { success: false, error: departmentResult.error };
    }

    const duplicate = await findDuplicateNamePerDepartment(
      parsed.data.name,
      parsed.data.departmentId
    );
    if (duplicate) {
      return {
        success: false,
        error: {
          message: 'Unit name already exists for this department',
          issues: {
            name: ['Unit name already exists for this department']
          }
        }
      };
    }

    const generated = await generateRecordCode(UNIT_CODE_PREFIX);
    if (!generated.success) {
      return {
        success: false,
        error: { message: 'Failed to generate unit code. Please try again.' }
      };
    }

    const auditUser = toAuditUser(user);
    const created = await prisma.unit.create({
      data: {
        code: generated.code,
        name: parsed.data.name,
        description: parsed.data.description,
        departmentId: parsed.data.departmentId,
        status: parsed.data.status,
        ...(auditUser?.id && {
          createdBy: auditUser.id,
          updatedBy: auditUser.id
        })
      },
      select: unitSelect
    });

    const [withUsers] = await resolveAuthUsers([created]);
    return {
      success: true,
      data: mapServiceRecord(withUsers, departmentResult.department, {
        createdUser: withUsers.createdUser,
        updatedUser: withUsers.updatedUser
      })
    };
  } catch (error: any) {
    console.error('createUnit error:', error);
    if (error.code === 'P2002') {
      return {
        success: false,
        error: {
          message: 'Unit name already exists for this department',
          issues: {
            name: ['Unit name already exists for this department']
          }
        }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to create unit' }
    };
  }
}

/**
 * Product-facing delete / unpublish guard. Paired with schema `onDelete: Restrict`
 * on RosterAllocation / RosterAmendment → Unit.
 */
async function assertUnitDeletable(id: string): Promise<string | null> {
  const [allocationCount, amendmentCount] = await Promise.all([
    prisma.rosterAllocation.count({ where: { dutyUnitId: id } }),
    prisma.rosterAmendment.count({ where: { dutyUnitId: id } })
  ]);
  if (allocationCount > 0) {
    return 'Cannot delete or unpublish a unit that is used by roster duties.';
  }
  if (amendmentCount > 0) {
    return 'Cannot delete or unpublish a unit that is used by roster amendments.';
  }
  return null;
}

export async function updateUnit(
  id: string,
  payload: UnitPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: UnitServiceRecord;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid unit ID' } };
    }

    const existing = await prisma.unit.findUnique({
      where: { id },
      select: { id: true, status: true }
    });
    if (!existing) {
      return { success: false, error: { message: 'Unit not found' } };
    }

    const parsed = unitPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors as Record<string, string[]>
        }
      };
    }

    if (
      existing.status === UNIT_STATUS.PUBLISH &&
      parsed.data.status === UNIT_STATUS.UNPUBLISH
    ) {
      const blocked = await assertUnitDeletable(id);
      if (blocked) {
        return { success: false, error: { message: blocked } };
      }
    }

    const departmentResult = await resolveDepartmentForWrite(
      parsed.data.departmentId
    );
    if (!departmentResult.success) {
      return { success: false, error: departmentResult.error };
    }

    const duplicate = await findDuplicateNamePerDepartment(
      parsed.data.name,
      parsed.data.departmentId,
      id
    );
    if (duplicate) {
      return {
        success: false,
        error: {
          message: 'Unit name already exists for this department',
          issues: {
            name: ['Unit name already exists for this department']
          }
        }
      };
    }

    const auditUser = toAuditUser(user);
    const updated = await prisma.unit.update({
      where: { id },
      data: {
        name: parsed.data.name,
        description: parsed.data.description,
        departmentId: parsed.data.departmentId,
        status: parsed.data.status,
        ...(auditUser?.id && { updatedBy: auditUser.id })
      },
      select: unitSelect
    });

    const [withUsers] = await resolveAuthUsers([updated]);
    return {
      success: true,
      data: mapServiceRecord(withUsers, departmentResult.department, {
        createdUser: withUsers.createdUser,
        updatedUser: withUsers.updatedUser
      })
    };
  } catch (error: any) {
    console.error('updateUnit error:', error);
    if (error.code === 'P2002') {
      return {
        success: false,
        error: {
          message: 'Unit name already exists for this department',
          issues: {
            name: ['Unit name already exists for this department']
          }
        }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to update unit' }
    };
  }
}

export async function deleteUnit(id: string): Promise<{
  success: boolean;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid unit ID' } };
    }

    const existing = await prisma.unit.findUnique({
      where: { id },
      select: { id: true }
    });
    if (!existing) {
      return { success: false, error: { message: 'Unit not found' } };
    }

    const blocked = await assertUnitDeletable(id);
    if (blocked) {
      return { success: false, error: { message: blocked } };
    }

    await prisma.unit.delete({ where: { id } });
    return { success: true };
  } catch (error: any) {
    console.error('deleteUnit error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to delete unit' }
    };
  }
}
