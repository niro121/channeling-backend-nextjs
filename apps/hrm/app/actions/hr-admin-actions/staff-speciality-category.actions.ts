'use server';

import { revalidatePath } from 'next/cache';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { getAuditUser } from '@/lib/audit-user';
import { requirePermission } from '@/lib/server-permissions';
import {
  createStaffSpecialityCategory,
  deleteStaffSpecialityCategory,
  ensureStaffSpecialityCategoriesMigrated,
  getStaffSpecialityCategoryById,
  getStaffSpecialityCategoryList,
  getStaffSpecialityCategoryOptions,
  updateStaffSpecialityCategory
} from '@/services/hr-admin-services/staff-speciality-category.service';
import { mapStaffSpecialityCategoryToUiRecord } from '@/lib/mappers/staff-speciality-category-form.mapper';
import type {
  GetStaffSpecialityCategoryParams,
  StaffSpecialityCategoryOption,
  StaffSpecialityCategoryPayload,
  StaffSpecialityCategoryUiRecord
} from '@/types/staff-speciality-category';

function stripAuditFields<T extends Record<string, unknown>>(data: T): T {
  const payload = { ...data };
  delete (payload as any).id;
  delete (payload as any).code;
  delete (payload as any).createdAt;
  delete (payload as any).updatedAt;
  delete (payload as any).createdBy;
  delete (payload as any).updatedBy;
  delete (payload as any).createdUser;
  delete (payload as any).updatedUser;
  delete (payload as any).createdByUser;
  delete (payload as any).updatedByUser;
  delete (payload as any).inUse;
  delete (payload as any).specialityCount;
  return payload;
}

export async function ensureStaffSpecialityCategoriesMigratedAction(): Promise<{
  isError: boolean;
  errors: Record<string, unknown>;
}> {
  try {
    await requirePermission('staff-specialities', 'view');
    const result = await ensureStaffSpecialityCategoriesMigrated();
    if (!result.success) {
      throw new Error(result.error?.message ?? 'Category migration failed');
    }
    return { isError: false, errors: {} };
  } catch (error: any) {
    console.error('ensureStaffSpecialityCategoriesMigratedAction error:', error);
    return {
      isError: true,
      errors: {
        message: error.message ?? 'Failed to prepare speciality categories.'
      }
    };
  }
}

export async function getStaffSpecialityCategoryListAction(
  params: GetStaffSpecialityCategoryParams = {}
): Promise<{
  isError: boolean;
  data: StaffSpecialityCategoryUiRecord[] | null;
  errors: Record<string, unknown>;
}> {
  try {
    await requirePermission('staff-specialities', 'view');
    const result = await getStaffSpecialityCategoryList(params);
    if (!result.success) {
      throw new Error(
        result.error?.message ?? 'Failed to load speciality categories'
      );
    }
    return {
      isError: false,
      data: (result.data ?? []).map(mapStaffSpecialityCategoryToUiRecord),
      errors: {}
    };
  } catch (error: any) {
    console.error('getStaffSpecialityCategoryListAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Error getting data. Please try again later'
      }
    };
  }
}

export async function getStaffSpecialityCategoryOptionsAction(
  params: GetStaffSpecialityCategoryParams = {}
): Promise<{
  isError: boolean;
  data: StaffSpecialityCategoryOption[] | null;
  errors: Record<string, unknown>;
}> {
  try {
    await requirePermission('staff-specialities', 'view');
    const result = await getStaffSpecialityCategoryOptions(params);
    if (!result.success) {
      throw new Error(
        result.error?.message ?? 'Failed to load category options'
      );
    }
    return {
      isError: false,
      data: result.data ?? [],
      errors: {}
    };
  } catch (error: any) {
    console.error('getStaffSpecialityCategoryOptionsAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Error getting category options.'
      }
    };
  }
}

export async function getStaffSpecialityCategoryByIdAction(id: string) {
  try {
    await requirePermission('staff-specialities', 'view');
    const result = await getStaffSpecialityCategoryById(id);
    if (!result.success || !result.data) {
      throw new Error(result.error?.message ?? 'Category not found');
    }
    return {
      isError: false,
      data: mapStaffSpecialityCategoryToUiRecord(result.data),
      errors: {}
    };
  } catch (error: any) {
    console.error('getStaffSpecialityCategoryByIdAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Unable to fetch category.' }
    };
  }
}

export async function createStaffSpecialityCategoryAction(
  data: StaffSpecialityCategoryPayload
) {
  await requirePermission('staff-specialities', 'add');
  try {
    const payload = stripAuditFields({
      ...data
    }) as StaffSpecialityCategoryPayload;
    const auditUser = await getAuditUser();
    const result = await createStaffSpecialityCategory(payload, auditUser);

    if (!result.success || !result.data) {
      return {
        isError: true,
        errors:
          result.error?.issues ?? {
            message:
              result.error?.message ??
              'Something went wrong. Please try again later'
          },
        data: null
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'staff-speciality-categories.created',
        entityType: 'StaffSpecialityCategory',
        entityId: result.data.id,
        importance: 'high'
      });
    }

    revalidatePath('/staff-specialities');
    return {
      isError: false,
      data: mapStaffSpecialityCategoryToUiRecord(result.data),
      errors: {}
    };
  } catch (error: any) {
    console.error('createStaffSpecialityCategoryAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function updateStaffSpecialityCategoryAction(
  id: string,
  data: StaffSpecialityCategoryPayload
) {
  await requirePermission('staff-specialities', 'edit');
  try {
    const payload = stripAuditFields({
      ...data
    }) as StaffSpecialityCategoryPayload;
    const auditUser = await getAuditUser();
    const result = await updateStaffSpecialityCategory(id, payload, auditUser);

    if (!result.success || !result.data) {
      return {
        isError: true,
        errors:
          result.error?.issues ?? {
            message:
              result.error?.message ??
              'Something went wrong. Please try again later'
          },
        data: null
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'staff-speciality-categories.updated',
        entityType: 'StaffSpecialityCategory',
        entityId: id,
        importance: 'medium'
      });
    }

    revalidatePath('/staff-specialities');
    return {
      isError: false,
      data: mapStaffSpecialityCategoryToUiRecord(result.data),
      errors: {}
    };
  } catch (error: any) {
    console.error('updateStaffSpecialityCategoryAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function deleteStaffSpecialityCategoryAction(id: string) {
  await requirePermission('staff-specialities', 'delete');
  try {
    const auditUser = await getAuditUser();
    const result = await deleteStaffSpecialityCategory(id);

    if (!result.success) {
      return {
        isError: true,
        errors: {
          message:
            result.error?.message ??
            'Something went wrong. Please try again later'
        },
        data: null
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'staff-speciality-categories.deleted',
        entityType: 'StaffSpecialityCategory',
        entityId: id,
        importance: 'high'
      });
    }

    revalidatePath('/staff-specialities');
    return {
      isError: false,
      data: { deleted: true },
      errors: {}
    };
  } catch (error: any) {
    console.error('deleteStaffSpecialityCategoryAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}
