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
  DESIGNATION_CODE_PREFIX,
  DESIGNATION_CLINICAL_TYPES,
  type GetDesignationParams,
  type DesignationPayload,
  type DesignationServiceRecord
} from '@/types/designation';

const designationPayloadSchema = z.object({
  name: z
    .string()
    .min(1, 'Name is required')
    .max(150, 'Must be less than 150 characters')
    .transform((value) => value.trim()),
  clinicalType: z
    .string()
    .optional()
    .default('')
    .transform((value) => value.trim())
    .refine(
      (value) =>
        value === '' ||
        (DESIGNATION_CLINICAL_TYPES as readonly string[]).includes(value),
      'Invalid clinical type'
    ),
  description: z
    .string()
    .max(200, 'Must be less than 200 characters')
    .optional()
    .default('')
    .transform((value) => value.trim())
});

function toIsoString(value: Date | string | null | undefined): string {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

type DesignationUsageCounts = {
  staffCount: number;
  vacancyRequestCount: number;
  jobPostCount: number;
};

function emptyUsageCounts(): DesignationUsageCounts {
  return { staffCount: 0, vacancyRequestCount: 0, jobPostCount: 0 };
}

function isInUse(usage: DesignationUsageCounts): boolean {
  return (
    usage.staffCount > 0 ||
    usage.vacancyRequestCount > 0 ||
    usage.jobPostCount > 0
  );
}

function mapServiceRecord(
  record: {
    id: string;
    code: string;
    name: string;
    clinicalType: string;
    description: string;
    createdAt: Date;
    updatedAt: Date;
    createdBy: string | null;
    updatedBy: string | null;
  },
  users?: {
    createdUser: AuthUserSummary | null;
    updatedUser: AuthUserSummary | null;
  },
  usage: DesignationUsageCounts = emptyUsageCounts()
): DesignationServiceRecord {
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    clinicalType: record.clinicalType,
    description: record.description,
    inUse: isInUse(usage),
    staffCount: usage.staffCount,
    vacancyRequestCount: usage.vacancyRequestCount,
    jobPostCount: usage.jobPostCount,
    createdAt: toIsoString(record.createdAt),
    updatedAt: toIsoString(record.updatedAt),
    createdBy: record.createdBy,
    updatedBy: record.updatedBy,
    createdUser: users?.createdUser ?? null,
    updatedUser: users?.updatedUser ?? null
  };
}

function formatInUseMessage(
  name: string,
  usage: DesignationUsageCounts
): string {
  const parts: string[] = [];
  if (usage.staffCount > 0) {
    parts.push(`${usage.staffCount} staff member(s)`);
  }
  if (usage.vacancyRequestCount > 0) {
    parts.push(`${usage.vacancyRequestCount} vacancy request(s)`);
  }
  if (usage.jobPostCount > 0) {
    parts.push(`${usage.jobPostCount} job post(s)`);
  }
  const detail = parts.length ? parts.join(', ') : 'related records';
  return `"${name}" is in use (${detail}) and cannot be modified or deleted.`;
}

/** Soft ref: Staff.employmentDetails.employment.staffDesignation stores Designation.id. */
async function countStaffUsingDesignation(
  designationId: string
): Promise<number> {
  return prisma.staff.count({
    where: {
      employmentDetails: {
        is: {
          employment: {
            is: {
              staffDesignation: designationId
            }
          }
        }
      }
    }
  });
}

async function loadStaffCountByDesignationId(
  designationIds: string[]
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!designationIds.length) return counts;

  const staffRows = await prisma.staff.findMany({
    where: {
      employmentDetails: {
        is: {
          employment: {
            is: {
              staffDesignation: { in: designationIds }
            }
          }
        }
      }
    },
    select: {
      employmentDetails: {
        select: {
          employment: {
            select: { staffDesignation: true }
          }
        }
      }
    }
  });

  for (const row of staffRows) {
    const id = row.employmentDetails?.employment?.staffDesignation;
    if (!id) continue;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  return counts;
}

async function loadRecruitmentCountsByDesignationId(
  designationIds: string[]
): Promise<{
  vacancyCounts: Map<string, number>;
  jobPostCounts: Map<string, number>;
}> {
  const vacancyCounts = new Map<string, number>();
  const jobPostCounts = new Map<string, number>();
  if (!designationIds.length) {
    return { vacancyCounts, jobPostCounts };
  }

  const [vacancyGroups, jobPostGroups] = await Promise.all([
    prisma.vacancyRequest.groupBy({
      by: ['designationId'],
      where: { designationId: { in: designationIds } },
      _count: { _all: true }
    }),
    prisma.jobPost.groupBy({
      by: ['designationId'],
      where: { designationId: { in: designationIds } },
      _count: { _all: true }
    })
  ]);

  for (const group of vacancyGroups) {
    vacancyCounts.set(group.designationId, group._count._all);
  }
  for (const group of jobPostGroups) {
    jobPostCounts.set(group.designationId, group._count._all);
  }

  return { vacancyCounts, jobPostCounts };
}

async function getDesignationUsage(
  designationId: string
): Promise<DesignationUsageCounts> {
  const [staffCount, vacancyRequestCount, jobPostCount] = await Promise.all([
    countStaffUsingDesignation(designationId),
    prisma.vacancyRequest.count({ where: { designationId } }),
    prisma.jobPost.count({ where: { designationId } })
  ]);

  return { staffCount, vacancyRequestCount, jobPostCount };
}

/** One-time: rename legacy BSON key categoryId → clinicalType on Designation docs. */
async function ensureClinicalTypeFieldMigrated(): Promise<void> {
  try {
    await prisma.$runCommandRaw({
      update: 'Designation',
      updates: [
        {
          q: { categoryId: { $exists: true } },
          u: { $rename: { categoryId: 'clinicalType' } },
          multi: true
        }
      ]
    });
  } catch (error) {
    console.error('ensureClinicalTypeFieldMigrated error:', error);
  }
}

function buildWhere(
  params: GetDesignationParams
): Prisma.DesignationWhereInput {
  const where: Prisma.DesignationWhereInput = {};
  const and: Prisma.DesignationWhereInput[] = [];

  const search = params.search?.trim();
  if (search) {
    and.push({
      OR: [
        { name: { contains: search, mode: Prisma.QueryMode.insensitive } },
        { code: { contains: search, mode: Prisma.QueryMode.insensitive } }
      ]
    });
  }

  if (and.length) where.AND = and;
  return where;
}

const designationSelect = {
  id: true,
  code: true,
  name: true,
  clinicalType: true,
  description: true,
  createdAt: true,
  updatedAt: true,
  createdBy: true,
  updatedBy: true
} as const;

export async function getDesignationList(
  params: GetDesignationParams = {}
): Promise<{
  success: boolean;
  data?: DesignationServiceRecord[];
  error?: { message?: string };
}> {
  try {
    await ensureClinicalTypeFieldMigrated();

    const records = await prisma.designation.findMany({
      where: buildWhere(params),
      select: designationSelect,
      orderBy: { name: 'asc' }
    });

    const ids = records.map((record) => record.id);
    const [withUsers, staffCounts, recruitmentCounts] = await Promise.all([
      resolveAuthUsers(records),
      loadStaffCountByDesignationId(ids),
      loadRecruitmentCountsByDesignationId(ids)
    ]);

    return {
      success: true,
      data: withUsers.map((record) =>
        mapServiceRecord(
          record,
          {
            createdUser: record.createdUser,
            updatedUser: record.updatedUser
          },
          {
            staffCount: staffCounts.get(record.id) ?? 0,
            vacancyRequestCount:
              recruitmentCounts.vacancyCounts.get(record.id) ?? 0,
            jobPostCount: recruitmentCounts.jobPostCounts.get(record.id) ?? 0
          }
        )
      )
    };
  } catch (error: any) {
    console.error('getDesignationList error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to fetch designations' }
    };
  }
}

export async function getDesignationById(id: string): Promise<{
  success: boolean;
  data?: DesignationServiceRecord;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid designation ID' } };
    }

    const record = await prisma.designation.findUnique({
      where: { id },
      select: designationSelect
    });
    if (!record) {
      return { success: false, error: { message: 'Designation not found' } };
    }

    const [withUsers, usage] = await Promise.all([
      resolveAuthUsers([record]),
      getDesignationUsage(id)
    ]);
    return {
      success: true,
      data: mapServiceRecord(
        withUsers[0],
        {
          createdUser: withUsers[0].createdUser,
          updatedUser: withUsers[0].updatedUser
        },
        usage
      )
    };
  } catch (error: any) {
    console.error('getDesignationById error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to get designation' }
    };
  }
}

async function findDuplicateName(
  name: string,
  excludeId?: string
): Promise<{ id: string; name: string } | null> {
  const existing = await prisma.designation.findFirst({
    where: {
      name: { equals: name, mode: Prisma.QueryMode.insensitive },
      ...(excludeId ? { id: { not: excludeId } } : {})
    },
    select: { id: true, name: true }
  });
  return existing;
}

export async function createDesignation(
  payload: DesignationPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: DesignationServiceRecord;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    const parsed = designationPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors as Record<string, string[]>
        }
      };
    }

    const duplicate = await findDuplicateName(parsed.data.name);
    if (duplicate) {
      return {
        success: false,
        error: {
          message: `"${duplicate.name}" already exists.`,
          issues: { name: [`"${duplicate.name}" already exists.`] }
        }
      };
    }

    const generated = await generateRecordCode(DESIGNATION_CODE_PREFIX);
    if (!generated.success) {
      return {
        success: false,
        error: { message: 'Failed to generate designation code. Please try again.' }
      };
    }

    const auditUser = toAuditUser(user);
    const created = await prisma.designation.create({
      data: {
        code: generated.code,
        name: parsed.data.name,
        clinicalType: parsed.data.clinicalType,
        description: parsed.data.description,
        ...(auditUser?.id && {
          createdBy: auditUser.id,
          updatedBy: auditUser.id
        })
      },
      select: designationSelect
    });

    const [withUsers] = await resolveAuthUsers([created]);
    return {
      success: true,
      data: mapServiceRecord(
        withUsers,
        {
          createdUser: withUsers.createdUser,
          updatedUser: withUsers.updatedUser
        },
        emptyUsageCounts()
      )
    };
  } catch (error: any) {
    console.error('createDesignation error:', error);
    if (error.code === 'P2002') {
      return {
        success: false,
        error: {
          message: 'A designation with this name already exists.',
          issues: { name: ['A designation with this name already exists.'] }
        }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to create designation' }
    };
  }
}

export async function updateDesignation(
  id: string,
  payload: DesignationPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: DesignationServiceRecord;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid designation ID' } };
    }

    const existing = await prisma.designation.findUnique({
      where: { id },
      select: { id: true, name: true }
    });
    if (!existing) {
      return { success: false, error: { message: 'Designation not found' } };
    }

    const usage = await getDesignationUsage(id);
    if (isInUse(usage)) {
      return {
        success: false,
        error: { message: formatInUseMessage(existing.name, usage) }
      };
    }

    const parsed = designationPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors as Record<string, string[]>
        }
      };
    }

    const duplicate = await findDuplicateName(parsed.data.name, id);
    if (duplicate) {
      return {
        success: false,
        error: {
          message: `"${duplicate.name}" already exists.`,
          issues: { name: [`"${duplicate.name}" already exists.`] }
        }
      };
    }

    const auditUser = toAuditUser(user);
    const updated = await prisma.designation.update({
      where: { id },
      data: {
        name: parsed.data.name,
        clinicalType: parsed.data.clinicalType,
        description: parsed.data.description,
        ...(auditUser?.id && { updatedBy: auditUser.id })
      },
      select: designationSelect
    });

    const [withUsers] = await resolveAuthUsers([updated]);
    return {
      success: true,
      data: mapServiceRecord(
        withUsers,
        {
          createdUser: withUsers.createdUser,
          updatedUser: withUsers.updatedUser
        },
        emptyUsageCounts()
      )
    };
  } catch (error: any) {
    console.error('updateDesignation error:', error);
    if (error.code === 'P2002') {
      return {
        success: false,
        error: {
          message: 'A designation with this name already exists.',
          issues: { name: ['A designation with this name already exists.'] }
        }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to update designation' }
    };
  }
}

export async function deleteDesignation(id: string): Promise<{
  success: boolean;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid designation ID' } };
    }

    const existing = await prisma.designation.findUnique({
      where: { id },
      select: { id: true, name: true }
    });
    if (!existing) {
      return { success: false, error: { message: 'Designation not found' } };
    }

    const usage = await getDesignationUsage(id);
    if (isInUse(usage)) {
      return {
        success: false,
        error: { message: formatInUseMessage(existing.name, usage) }
      };
    }

    await prisma.designation.delete({ where: { id } });
    return { success: true };
  } catch (error: any) {
    console.error('deleteDesignation error:', error);
    if (error?.code === 'P2003') {
      return {
        success: false,
        error: {
          message:
            'This designation is linked to vacancy requests or job posts and cannot be deleted.'
        }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to delete designation' }
    };
  }
}

/** Lightweight designation options for cross-module filters. */
export async function getDesignationOptions(): Promise<{
  success: boolean;
  data?: Array<{ id: string; name: string }>;
  error?: { message?: string };
}> {
  try {
    const rows = await prisma.designation.findMany({
      select: { id: true, name: true },
      orderBy: { name: 'asc' }
    });
    return { success: true, data: rows };
  } catch (error: any) {
    console.error('getDesignationOptions error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to load designation options' }
    };
  }
}
