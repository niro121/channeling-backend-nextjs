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
  LEGACY_STAFF_SPECIALITY_CATEGORY_SEED,
  STAFF_SPECIALITY_CATEGORY_CODE_PREFIX,
  type GetStaffSpecialityCategoryParams,
  type StaffSpecialityCategoryOption,
  type StaffSpecialityCategoryPayload,
  type StaffSpecialityCategoryServiceRecord
} from '@/types/staff-speciality-category';

const categoryPayloadSchema = z.object({
  name: z
    .string()
    .min(1, 'Name is required')
    .max(150, 'Must be less than 150 characters')
    .transform((value) => value.trim()),
  description: z
    .string()
    .max(200, 'Must be less than 200 characters')
    .optional()
    .default('')
    .transform((value) => value.trim()),
  status: z.coerce.number().int().refine((value) => value === 0 || value === 1, {
    message: 'Status must be Active or Inactive'
  })
});

function toIsoString(value: Date | string | null | undefined): string {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function mapServiceRecord(
  record: {
    id: string;
    code: string;
    name: string;
    description: string;
    status: number;
    createdAt: Date;
    updatedAt: Date;
    createdBy: string | null;
    updatedBy: string | null;
  },
  users?: {
    createdUser: AuthUserSummary | null;
    updatedUser: AuthUserSummary | null;
  },
  specialityCount = 0
): StaffSpecialityCategoryServiceRecord {
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    description: record.description,
    status: record.status,
    inUse: specialityCount > 0,
    specialityCount,
    createdAt: toIsoString(record.createdAt),
    updatedAt: toIsoString(record.updatedAt),
    createdBy: record.createdBy,
    updatedBy: record.updatedBy,
    createdUser: users?.createdUser ?? null,
    updatedUser: users?.updatedUser ?? null
  };
}

function formatInUseMessage(name: string, specialityCount: number): string {
  return `"${name}" is used by ${specialityCount} specialities and cannot be modified or deleted.`;
}

function buildWhere(
  params: GetStaffSpecialityCategoryParams
): Prisma.StaffSpecialityCategoryWhereInput {
  const where: Prisma.StaffSpecialityCategoryWhereInput = {};
  const and: Prisma.StaffSpecialityCategoryWhereInput[] = [];

  const search = params.search?.trim();
  if (search) {
    and.push({
      OR: [
        { name: { contains: search, mode: Prisma.QueryMode.insensitive } },
        { code: { contains: search, mode: Prisma.QueryMode.insensitive } }
      ]
    });
  }

  if (params.activeOnly) {
    and.push({ status: 1 });
  }

  if (and.length) where.AND = and;
  return where;
}

const categorySelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  createdBy: true,
  updatedBy: true
} as const;

async function countSpecialitiesUsingCategory(
  categoryId: string
): Promise<number> {
  return prisma.staffSpeciality.count({
    where: { categoryId }
  });
}

async function loadSpecialityCountByCategoryId(
  categoryIds: string[]
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!categoryIds.length) return counts;

  const groups = await prisma.staffSpeciality.groupBy({
    by: ['categoryId'],
    where: { categoryId: { in: categoryIds } },
    _count: { _all: true }
  });

  for (const group of groups) {
    counts.set(group.categoryId, group._count._all);
  }

  return counts;
}

async function findDuplicateName(
  name: string,
  excludeId?: string
): Promise<{ id: string; name: string } | null> {
  const existing = await prisma.staffSpecialityCategory.findFirst({
    where: {
      name: { equals: name, mode: Prisma.QueryMode.insensitive },
      ...(excludeId ? { id: { not: excludeId } } : {})
    },
    select: { id: true, name: true }
  });
  return existing;
}

/**
 * Seed Clinical / Nursing / Admin categories and remap legacy string keys
 * on StaffSpeciality.categoryId to ObjectIds (one-time bootstrap).
 */
export async function ensureStaffSpecialityCategoriesMigrated(): Promise<{
  success: boolean;
  error?: { message?: string };
}> {
  try {
    const existing = await prisma.staffSpecialityCategory.findMany({
      select: { id: true, name: true }
    });
    const byName = new Map(
      existing.map((row) => [row.name.trim().toLowerCase(), row])
    );

    const idByLegacyKey = new Map<string, string>();

    for (const seed of LEGACY_STAFF_SPECIALITY_CATEGORY_SEED) {
      const key = seed.name.trim().toLowerCase();
      let row = byName.get(key);
      if (!row) {
        const generated = await generateRecordCode(
          STAFF_SPECIALITY_CATEGORY_CODE_PREFIX
        );
        if (!generated.success) {
          return {
            success: false,
            error: { message: 'Failed to generate category code during seed.' }
          };
        }
        row = await prisma.staffSpecialityCategory.create({
          data: {
            code: generated.code,
            name: seed.name,
            description: seed.description,
            status: 1
          },
          select: { id: true, name: true }
        });
        byName.set(key, row);
      }
      idByLegacyKey.set(seed.legacyKey, row.id);
    }

    for (const [legacyKey, categoryId] of idByLegacyKey) {
      // Remap legacy string keys (clinical|nursing|admin) to ObjectIds.
      // Raw command avoids Prisma ObjectId validation on the old string values.
      await prisma.$runCommandRaw({
        update: 'StaffSpeciality',
        updates: [
          {
            q: { categoryId: legacyKey },
            u: { $set: { categoryId: { $oid: categoryId } } },
            multi: true
          }
        ]
      });
    }

    return { success: true };
  } catch (error: any) {
    console.error('ensureStaffSpecialityCategoriesMigrated error:', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to migrate staff speciality categories'
      }
    };
  }
}

export async function getStaffSpecialityCategoryList(
  params: GetStaffSpecialityCategoryParams = {}
): Promise<{
  success: boolean;
  data?: StaffSpecialityCategoryServiceRecord[];
  error?: { message?: string };
}> {
  try {
    const records = await prisma.staffSpecialityCategory.findMany({
      where: buildWhere(params),
      select: categorySelect,
      orderBy: { name: 'asc' }
    });

    const withUsers = await resolveAuthUsers(records);
    const specialityCounts = await loadSpecialityCountByCategoryId(
      records.map((record) => record.id)
    );

    return {
      success: true,
      data: withUsers.map((record) =>
        mapServiceRecord(
          record,
          {
            createdUser: record.createdUser,
            updatedUser: record.updatedUser
          },
          specialityCounts.get(record.id) ?? 0
        )
      )
    };
  } catch (error: any) {
    console.error('getStaffSpecialityCategoryList error:', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to fetch speciality categories'
      }
    };
  }
}

export async function getStaffSpecialityCategoryOptions(
  params: GetStaffSpecialityCategoryParams = {}
): Promise<{
  success: boolean;
  data?: StaffSpecialityCategoryOption[];
  error?: { message?: string };
}> {
  try {
    const records = await prisma.staffSpecialityCategory.findMany({
      where: buildWhere({
        activeOnly: params.activeOnly ?? true,
        search: params.search
      }),
      select: { id: true, name: true },
      orderBy: { name: 'asc' }
    });

    return {
      success: true,
      data: records.map((record) => ({
        id: record.id,
        name: record.name
      }))
    };
  } catch (error: any) {
    console.error('getStaffSpecialityCategoryOptions error:', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to fetch category options'
      }
    };
  }
}

export async function getStaffSpecialityCategoryById(id: string): Promise<{
  success: boolean;
  data?: StaffSpecialityCategoryServiceRecord;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid category ID' } };
    }

    const record = await prisma.staffSpecialityCategory.findUnique({
      where: { id },
      select: categorySelect
    });
    if (!record) {
      return { success: false, error: { message: 'Category not found' } };
    }

    const [withUsers] = await resolveAuthUsers([record]);
    const specialityCount = await countSpecialitiesUsingCategory(id);
    return {
      success: true,
      data: mapServiceRecord(
        withUsers,
        {
          createdUser: withUsers.createdUser,
          updatedUser: withUsers.updatedUser
        },
        specialityCount
      )
    };
  } catch (error: any) {
    console.error('getStaffSpecialityCategoryById error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to get category' }
    };
  }
}

export async function createStaffSpecialityCategory(
  payload: StaffSpecialityCategoryPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: StaffSpecialityCategoryServiceRecord;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    const parsed = categoryPayloadSchema.safeParse(payload);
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

    const generated = await generateRecordCode(
      STAFF_SPECIALITY_CATEGORY_CODE_PREFIX
    );
    if (!generated.success) {
      return {
        success: false,
        error: {
          message: 'Failed to generate category code. Please try again.'
        }
      };
    }

    const auditUser = toAuditUser(user);
    const created = await prisma.staffSpecialityCategory.create({
      data: {
        code: generated.code,
        name: parsed.data.name,
        description: parsed.data.description,
        status: parsed.data.status,
        ...(auditUser?.id && {
          createdBy: auditUser.id,
          updatedBy: auditUser.id
        })
      },
      select: categorySelect
    });

    const [withUsers] = await resolveAuthUsers([created]);
    return {
      success: true,
      data: mapServiceRecord(withUsers, {
        createdUser: withUsers.createdUser,
        updatedUser: withUsers.updatedUser
      })
    };
  } catch (error: any) {
    console.error('createStaffSpecialityCategory error:', error);
    if (error.code === 'P2002') {
      return {
        success: false,
        error: {
          message: 'A category with this name already exists.',
          issues: { name: ['A category with this name already exists.'] }
        }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to create category' }
    };
  }
}

export async function updateStaffSpecialityCategory(
  id: string,
  payload: StaffSpecialityCategoryPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: StaffSpecialityCategoryServiceRecord;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid category ID' } };
    }

    const existing = await prisma.staffSpecialityCategory.findUnique({
      where: { id },
      select: { id: true, name: true }
    });
    if (!existing) {
      return { success: false, error: { message: 'Category not found' } };
    }

    const specialityCount = await countSpecialitiesUsingCategory(id);
    if (specialityCount > 0) {
      return {
        success: false,
        error: { message: formatInUseMessage(existing.name, specialityCount) }
      };
    }

    const parsed = categoryPayloadSchema.safeParse(payload);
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
    const updated = await prisma.staffSpecialityCategory.update({
      where: { id },
      data: {
        name: parsed.data.name,
        description: parsed.data.description,
        status: parsed.data.status,
        ...(auditUser?.id && { updatedBy: auditUser.id })
      },
      select: categorySelect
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
        0
      )
    };
  } catch (error: any) {
    console.error('updateStaffSpecialityCategory error:', error);
    if (error.code === 'P2002') {
      return {
        success: false,
        error: {
          message: 'A category with this name already exists.',
          issues: { name: ['A category with this name already exists.'] }
        }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to update category' }
    };
  }
}

export async function deleteStaffSpecialityCategory(id: string): Promise<{
  success: boolean;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid category ID' } };
    }

    const existing = await prisma.staffSpecialityCategory.findUnique({
      where: { id },
      select: { id: true, name: true }
    });
    if (!existing) {
      return { success: false, error: { message: 'Category not found' } };
    }

    const specialityCount = await countSpecialitiesUsingCategory(id);
    if (specialityCount > 0) {
      return {
        success: false,
        error: { message: formatInUseMessage(existing.name, specialityCount) }
      };
    }

    await prisma.staffSpecialityCategory.delete({ where: { id } });
    return { success: true };
  } catch (error: any) {
    console.error('deleteStaffSpecialityCategory error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to delete category' }
    };
  }
}
