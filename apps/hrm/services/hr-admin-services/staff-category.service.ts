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
  LEGACY_STAFF_CATEGORY_SEED,
  STAFF_CATEGORY_CODE_PREFIX,
  type GetStaffCategoryParams,
  type StaffCategoryOption,
  type StaffCategoryPayload,
  type StaffCategoryServiceRecord
} from '@/types/staff-category';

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
  staffCount = 0
): StaffCategoryServiceRecord {
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    description: record.description,
    status: record.status,
    inUse: staffCount > 0,
    staffCount,
    createdAt: toIsoString(record.createdAt),
    updatedAt: toIsoString(record.updatedAt),
    createdBy: record.createdBy,
    updatedBy: record.updatedBy,
    createdUser: users?.createdUser ?? null,
    updatedUser: users?.updatedUser ?? null
  };
}

function formatInUseMessage(name: string, staffCount: number): string {
  return `"${name}" is assigned to ${staffCount} staff member(s) and cannot be modified or deleted.`;
}

function buildWhere(
  params: GetStaffCategoryParams
): Prisma.StaffCategoryWhereInput {
  const where: Prisma.StaffCategoryWhereInput = {};
  const and: Prisma.StaffCategoryWhereInput[] = [];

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

/** Soft ref: Staff.employmentDetails.employment.staffCategory stores StaffCategory.id. */
async function countStaffUsingCategory(categoryId: string): Promise<number> {
  return prisma.staff.count({
    where: {
      employmentDetails: {
        is: {
          employment: {
            is: {
              staffCategory: categoryId
            }
          }
        }
      }
    }
  });
}

async function loadStaffCountByCategoryId(
  categoryIds: string[]
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!categoryIds.length) return counts;

  const staffRows = await prisma.staff.findMany({
    where: {
      employmentDetails: {
        is: {
          employment: {
            is: {
              staffCategory: { in: categoryIds }
            }
          }
        }
      }
    },
    select: {
      employmentDetails: {
        select: {
          employment: {
            select: { staffCategory: true }
          }
        }
      }
    }
  });

  for (const row of staffRows) {
    const categoryId = row.employmentDetails?.employment?.staffCategory;
    if (!categoryId) continue;
    counts.set(categoryId, (counts.get(categoryId) ?? 0) + 1);
  }

  return counts;
}

async function findDuplicateName(
  name: string,
  excludeId?: string
): Promise<{ id: string; name: string } | null> {
  const existing = await prisma.staffCategory.findFirst({
    where: {
      name: { equals: name, mode: Prisma.QueryMode.insensitive },
      ...(excludeId ? { id: { not: excludeId } } : {})
    },
    select: { id: true, name: true }
  });
  return existing;
}

/**
 * Seed legacy Medical / Nursing / … categories and remap employment.staffCategory
 * (and Change Staff history field=category) from enum keys to ObjectIds.
 */
export async function ensureStaffCategoriesMigrated(): Promise<{
  success: boolean;
  error?: { message?: string };
}> {
  try {
    const existing = await prisma.staffCategory.findMany({
      select: { id: true, name: true }
    });
    const byName = new Map(
      existing.map((row) => [row.name.trim().toLowerCase(), row])
    );
    const idByLegacyKey = new Map<string, string>();

    for (const seed of LEGACY_STAFF_CATEGORY_SEED) {
      const key = seed.name.trim().toLowerCase();
      let row = byName.get(key);
      if (!row) {
        const generated = await generateRecordCode(STAFF_CATEGORY_CODE_PREFIX);
        if (!generated.success) {
          return {
            success: false,
            error: { message: 'Failed to generate category code during seed.' }
          };
        }
        row = await prisma.staffCategory.create({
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
      await prisma.$runCommandRaw({
        update: 'Staff',
        updates: [
          {
            q: { 'employmentDetails.employment.staffCategory': legacyKey },
            u: {
              $set: {
                'employmentDetails.employment.staffCategory': {
                  $oid: categoryId
                }
              }
            },
            multi: true
          }
        ]
      });

      await prisma.$runCommandRaw({
        update: 'StaffEmploymentChange',
        updates: [
          {
            q: { field: 'category', value: legacyKey },
            u: { $set: { value: categoryId } },
            multi: true
          }
        ]
      });
    }

    return { success: true };
  } catch (error: any) {
    console.error('ensureStaffCategoriesMigrated error:', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to migrate staff categories'
      }
    };
  }
}

export async function getStaffCategoryList(
  params: GetStaffCategoryParams = {}
): Promise<{
  success: boolean;
  data?: StaffCategoryServiceRecord[];
  error?: { message?: string };
}> {
  try {
    const records = await prisma.staffCategory.findMany({
      where: buildWhere(params),
      select: categorySelect,
      orderBy: { name: 'asc' }
    });

    const withUsers = await resolveAuthUsers(records);
    const staffCounts = await loadStaffCountByCategoryId(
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
          staffCounts.get(record.id) ?? 0
        )
      )
    };
  } catch (error: any) {
    console.error('getStaffCategoryList error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to fetch staff categories' }
    };
  }
}

export async function getStaffCategoryOptions(
  params: GetStaffCategoryParams = {}
): Promise<{
  success: boolean;
  data?: StaffCategoryOption[];
  error?: { message?: string };
}> {
  try {
    // Ensure seed categories exist for Employment / Change Staff consumers.
    await ensureStaffCategoriesMigrated();

    const records = await prisma.staffCategory.findMany({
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
    console.error('getStaffCategoryOptions error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to load staff category options' }
    };
  }
}

export async function getStaffCategoryById(id: string): Promise<{
  success: boolean;
  data?: StaffCategoryServiceRecord;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid staff category ID' } };
    }

    const record = await prisma.staffCategory.findUnique({
      where: { id },
      select: categorySelect
    });
    if (!record) {
      return { success: false, error: { message: 'Staff category not found' } };
    }

    const [withUsers] = await resolveAuthUsers([record]);
    const staffCount = await countStaffUsingCategory(id);
    return {
      success: true,
      data: mapServiceRecord(
        withUsers,
        {
          createdUser: withUsers.createdUser,
          updatedUser: withUsers.updatedUser
        },
        staffCount
      )
    };
  } catch (error: any) {
    console.error('getStaffCategoryById error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to get staff category' }
    };
  }
}

export async function createStaffCategory(
  payload: StaffCategoryPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: StaffCategoryServiceRecord;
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

    const generated = await generateRecordCode(STAFF_CATEGORY_CODE_PREFIX);
    if (!generated.success) {
      return {
        success: false,
        error: {
          message: 'Failed to generate staff category code. Please try again.'
        }
      };
    }

    const auditUser = toAuditUser(user);
    const created = await prisma.staffCategory.create({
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
    console.error('createStaffCategory error:', error);
    if (error.code === 'P2002') {
      return {
        success: false,
        error: {
          message: 'A staff category with this name already exists.',
          issues: { name: ['A staff category with this name already exists.'] }
        }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to create staff category' }
    };
  }
}

export async function updateStaffCategory(
  id: string,
  payload: StaffCategoryPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: StaffCategoryServiceRecord;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid staff category ID' } };
    }

    const existing = await prisma.staffCategory.findUnique({
      where: { id },
      select: { id: true, name: true }
    });
    if (!existing) {
      return { success: false, error: { message: 'Staff category not found' } };
    }

    const staffCount = await countStaffUsingCategory(id);
    if (staffCount > 0) {
      return {
        success: false,
        error: { message: formatInUseMessage(existing.name, staffCount) }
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
    const updated = await prisma.staffCategory.update({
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
    console.error('updateStaffCategory error:', error);
    if (error.code === 'P2002') {
      return {
        success: false,
        error: {
          message: 'A staff category with this name already exists.',
          issues: { name: ['A staff category with this name already exists.'] }
        }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to update staff category' }
    };
  }
}

export async function deleteStaffCategory(id: string): Promise<{
  success: boolean;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid staff category ID' } };
    }

    const existing = await prisma.staffCategory.findUnique({
      where: { id },
      select: { id: true, name: true }
    });
    if (!existing) {
      return { success: false, error: { message: 'Staff category not found' } };
    }

    const staffCount = await countStaffUsingCategory(id);
    if (staffCount > 0) {
      return {
        success: false,
        error: { message: formatInUseMessage(existing.name, staffCount) }
      };
    }

    await prisma.staffCategory.delete({ where: { id } });
    return { success: true };
  } catch (error: any) {
    console.error('deleteStaffCategory error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to delete staff category' }
    };
  }
}
