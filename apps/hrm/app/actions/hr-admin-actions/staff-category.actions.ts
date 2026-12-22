'use server';

import { revalidatePath } from 'next/cache';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { getAuditUser } from '@/lib/audit-user';
import { requirePermission } from '@/lib/server-permissions';
import {
  createStaffCategory,
  deleteStaffCategory,
  ensureStaffCategoriesMigrated,
  getStaffCategoryById,
  getStaffCategoryList,
  getStaffCategoryOptions,
  updateStaffCategory
} from '@/services/hr-admin-services/staff-category.service';
import { mapStaffCategoryToUiRecord } from '@/lib/mappers/staff-category-form.mapper';
import type {
  GetStaffCategoryParams,
  StaffCategoryOption,
  StaffCategoryPayload,
  StaffCategoryUiRecord
} from '@/types/staff-category';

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
  delete (payload as any).staffCount;
  return payload;
}

export async function ensureStaffCategoriesMigratedAction(): Promise<{
  isError: boolean;
  errors: Record<string, unknown>;
}> {
  try {
    await requirePermission('staff-categories', 'view');
    const result = await ensureStaffCategoriesMigrated();
    if (!result.success) {
      throw new Error(result.error?.message ?? 'Category migration failed');
    }
    return { isError: false, errors: {} };
  } catch (error: any) {
    console.error('ensureStaffCategoriesMigratedAction error:', error);
    return {
      isError: true,
      errors: {
        message: error.message ?? 'Failed to prepare staff categories.'
      }
    };
  }
}

export async function getStaffCategoryListAction(
  params: GetStaffCategoryParams = {}
): Promise<{
  isError: boolean;
  data: StaffCategoryUiRecord[] | null;
  errors: Record<string, unknown>;
}> {
  try {
    await requirePermission('staff-categories', 'view');
    const result = await getStaffCategoryList(params);
    if (!result.success) {
      throw new Error(result.error?.message ?? 'Failed to load staff categories');
    }
    return {
      isError: false,
      data: (result.data ?? []).map(mapStaffCategoryToUiRecord),
      errors: {}
    };
  } catch (error: any) {
    console.error('getStaffCategoryListAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Error getting data. Please try again later'
      }
    };
  }
}

export async function getStaffCategoryOptionsAction(
  params: GetStaffCategoryParams = {}
): Promise<{
  isError: boolean;
  data: StaffCategoryOption[] | null;
  errors: Record<string, unknown>;
}> {
  try {
    // Shared by Employment / Change Staff / filters — staff view is enough.
    await requirePermission('staff', 'view');
    const result = await getStaffCategoryOptions(params);
    if (!result.success) {
      throw new Error(
        result.error?.message ?? 'Failed to load staff category options'
      );
    }
    return {
      isError: false,
      data: result.data ?? [],
      errors: {}
    };
  } catch (error: any) {
    console.error('getStaffCategoryOptionsAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Error getting staff category options.'
      }
    };
  }
}

export async function getStaffCategoryByIdAction(id: string) {
  try {
    await requirePermission('staff-categories', 'view');
    const result = await getStaffCategoryById(id);
    if (!result.success || !result.data) {
      throw new Error(result.error?.message ?? 'Staff category not found');
    }
    return {
      isError: false,
      data: mapStaffCategoryToUiRecord(result.data),
      errors: {}
    };
  } catch (error: any) {
    console.error('getStaffCategoryByIdAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Unable to fetch staff category.' }
    };
  }
}

export async function createStaffCategoryAction(data: StaffCategoryPayload) {
  await requirePermission('staff-categories', 'add');
  try {
    const payload = stripAuditFields({ ...data }) as StaffCategoryPayload;
    const auditUser = await getAuditUser();
    const result = await createStaffCategory(payload, auditUser);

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
        action: 'staff-categories.created',
        entityType: 'StaffCategory',
        entityId: result.data.id,
        importance: 'high'
      });
    }

    revalidatePath('/staff-categories');
    revalidatePath('/staff');
    revalidatePath('/change-staff');
    return {
      isError: false,
      data: mapStaffCategoryToUiRecord(result.data),
      errors: {}
    };
  } catch (error: any) {
    console.error('createStaffCategoryAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function updateStaffCategoryAction(
  id: string,
  data: StaffCategoryPayload
) {
  await requirePermission('staff-categories', 'edit');
  try {
    const payload = stripAuditFields({ ...data }) as StaffCategoryPayload;
    const auditUser = await getAuditUser();
    const result = await updateStaffCategory(id, payload, auditUser);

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
        action: 'staff-categories.updated',
        entityType: 'StaffCategory',
        entityId: id,
        importance: 'medium'
      });
    }

    revalidatePath('/staff-categories');
    revalidatePath('/staff');
    revalidatePath('/change-staff');
    return {
      isError: false,
      data: mapStaffCategoryToUiRecord(result.data),
      errors: {}
    };
  } catch (error: any) {
    console.error('updateStaffCategoryAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function deleteStaffCategoryAction(id: string) {
  await requirePermission('staff-categories', 'delete');
  try {
    const auditUser = await getAuditUser();
    const result = await deleteStaffCategory(id);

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
        action: 'staff-categories.deleted',
        entityType: 'StaffCategory',
        entityId: id,
        importance: 'high'
      });
    }

    revalidatePath('/staff-categories');
    revalidatePath('/staff');
    revalidatePath('/change-staff');
    return {
      isError: false,
      data: { deleted: true },
      errors: {}
    };
  } catch (error: any) {
    console.error('deleteStaffCategoryAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}
