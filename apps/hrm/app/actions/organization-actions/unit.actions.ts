'use server';

import { revalidatePath } from 'next/cache';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { getAuditUser } from '@/lib/audit-user';
import { requirePermission } from '@/lib/server-permissions';
import { mapUnitToUiRecord } from '@/lib/mappers/unit-form.mapper';
import {
  createUnit,
  deleteUnit,
  getLinkedDepartmentOptions,
  getUnitById,
  getUnitList,
  getUnitOptions,
  updateUnit
} from '@/services/organization-services/unit.service';
import type {
  GetUnitParams,
  UnitDepartmentSummary,
  UnitPayload,
  UnitUiRecord
} from '@/types/unit';

function stripAuditFields<T extends Record<string, unknown>>(data: T): T {
  const payload = { ...data };
  delete (payload as any).id;
  delete (payload as any).code;
  delete (payload as any).departmentName;
  delete (payload as any).departmentLabel;
  delete (payload as any).institutionId;
  delete (payload as any).institutionName;
  delete (payload as any).institutionCode;
  delete (payload as any).createdAt;
  delete (payload as any).updatedAt;
  delete (payload as any).createdBy;
  delete (payload as any).updatedBy;
  delete (payload as any).createdUser;
  delete (payload as any).updatedUser;
  delete (payload as any).createdByUser;
  delete (payload as any).updatedByUser;
  return payload;
}

export async function getUnitListAction(params: GetUnitParams = {}): Promise<{
  isError: boolean;
  data: UnitUiRecord[] | null;
  errors: Record<string, unknown>;
}> {
  try {
    await requirePermission('organizations', 'view');
    const result = await getUnitList(params);
    if (!result.success) {
      throw new Error(result.error?.message ?? 'Failed to load units');
    }
    return {
      isError: false,
      data: (result.data ?? []).map(mapUnitToUiRecord),
      errors: {}
    };
  } catch (error: any) {
    console.error('getUnitListAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Error getting data. Please try again later'
      }
    };
  }
}

export async function getUnitOptionsAction(): Promise<{
  isError: boolean;
  data: { id: string; name: string }[] | null;
  errors: Record<string, unknown>;
}> {
  try {
    const auditUser = await getAuditUser();
    if (!auditUser?.id) {
      throw new Error('Unauthorized');
    }
    const result = await getUnitOptions();
    if (!result.success) {
      throw new Error(result.error?.message ?? 'Failed to load units');
    }
    return {
      isError: false,
      data: result.data ?? [],
      errors: {}
    };
  } catch (error: any) {
    console.error('getUnitOptionsAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Error getting unit options.'
      }
    };
  }
}

export async function getLinkedDepartmentOptionsAction(): Promise<{
  isError: boolean;
  data: UnitDepartmentSummary[] | null;
  errors: Record<string, unknown>;
}> {
  try {
    await requirePermission('organizations', 'view');
    const result = await getLinkedDepartmentOptions();
    if (!result.success) {
      throw new Error(result.error?.message ?? 'Failed to load departments');
    }
    return {
      isError: false,
      data: result.data ?? [],
      errors: {}
    };
  } catch (error: any) {
    console.error('getLinkedDepartmentOptionsAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Failed to load departments'
      }
    };
  }
}

export async function getUnitByIdAction(id: string) {
  try {
    await requirePermission('organizations', 'view');
    const result = await getUnitById(id);
    if (!result.success || !result.data) {
      throw new Error(result.error?.message ?? 'Unit not found');
    }
    return {
      isError: false,
      data: mapUnitToUiRecord(result.data),
      errors: {}
    };
  } catch (error: any) {
    console.error('getUnitByIdAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Unable to fetch unit.' }
    };
  }
}

export async function createUnitAction(data: UnitPayload) {
  await requirePermission('organizations', 'add');
  try {
    const payload = stripAuditFields({ ...data }) as UnitPayload;
    const auditUser = await getAuditUser();
    const result = await createUnit(payload, auditUser);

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

    const hrmId = result.data.id;

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'organizations.units.created',
        entityType: 'Unit',
        entityId: hrmId,
        importance: 'high'
      });
    }

    revalidatePath('/units');
    return {
      isError: false,
      data: mapUnitToUiRecord(result.data),
      errors: {}
    };
  } catch (error: any) {
    console.error('createUnitAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function updateUnitAction(id: string, data: UnitPayload) {
  await requirePermission('organizations', 'edit');
  try {
    const payload = stripAuditFields({ ...data }) as UnitPayload;
    const auditUser = await getAuditUser();
    const result = await updateUnit(id, payload, auditUser);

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
        action: 'organizations.units.updated',
        entityType: 'Unit',
        entityId: id,
        importance: 'medium'
      });
    }

    revalidatePath('/units');
    return {
      isError: false,
      data: mapUnitToUiRecord(result.data),
      errors: {},
    };
  } catch (error: any) {
    console.error('updateUnitAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function deleteUnitAction(id: string) {
  await requirePermission('organizations', 'delete');
  try {
    const auditUser = await getAuditUser();
    const result = await deleteUnit(id);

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
        action: 'organizations.units.deleted',
        entityType: 'Unit',
        entityId: id,
        importance: 'high'
      });
    }

    revalidatePath('/units');
    return {
      isError: false,
      data: { deleted: true },
      errors: {}
    };
  } catch (error: any) {
    console.error('deleteUnitAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}
