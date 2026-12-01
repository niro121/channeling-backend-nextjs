'use server';

import { revalidatePath } from 'next/cache';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { getAuditUser } from '@/lib/audit-user';
import prisma from '@/lib/prisma';
import { requirePermission } from '@/lib/server-permissions';
import {
  createStaff,
  deleteStaff,
  deleteStaffs,
  getStaff,
  getStaffForExport,
  getStaffById,
  getStaffOptions,
  updateStaff,
  updateStaffEmployment,
  updateStaffPersonnel
} from '@/services/staff-services/staff.service';
import {
  syncAllStaffFromChanneling,
  // syncStaffByIdFromChanneling
} from '@/services/staff-services/staff-sync.service';
import type {
  GetStaffParams,
  StaffCrudOptions,
  StaffEmploymentFormOptions,
  StaffEmploymentPayload,
  StaffGeneralPayload,
  StaffPersonnelPayload
} from '@/types/staff';
import { getDepartmentOptions } from '@/services/organization-services/department.service';
import { getDesignationOptions } from '@/services/hr-admin-services/designation.service';
import { getStaffGradeOptions } from '@/services/hr-admin-services/staff-grade.service';
import { getStaffCategoryOptions } from '@/services/hr-admin-services/staff-category.service';
import { getManageRosterOptions } from '@/services/hr-admin-services/manage-roster.service';
import { staffRecordToChannelingPayload } from '@/lib/helpers/staff-channeling-fields.helper';
import {
  pushStaffBulkDeleteToChanneling,
  pushStaffCreateToChanneling,
  pushStaffDeleteToChanneling,
  pushStaffUpdateToChanneling,
  countLinkedChannelingStaff,
  getChannelingStaffIdsByHrmIds
} from '@/services/staff-services/staff-channeling-push.service';
import { personnelPayloadToStaffRecordSlice } from '@/lib/mappers/staff-personnel-details.mapper';

// ** Get Staff List Action * //
export async function getStaffAction(params: GetStaffParams) {
  const newParams: GetStaffParams = {
    page: params.page ?? process.env.DEFAULT_PAGE ?? '0',
    limit: params.limit ?? process.env.DEFAULT_PER_PAGE ?? '10',
    keyword: params.keyword ?? '',
    status: params.status
  };
  try {
    await requirePermission('staff', 'view');
    const result = await getStaff(newParams);
    if (!result.success) {
      throw new Error(result.error?.message ?? 'Error getting data. Please try again later');
    }
    return {
      isError: false,
      data: {
        data: result.data?.records ?? [],
        totalRecords: result.data?.totalRecords ?? 0
      },
      errors: {}
    };
  } catch (error: any) {
    console.error('getStaffAction error', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Error getting data. Please try again later' }
    };
  }
}

// ** Get Staff By ID Action * //
export async function getStaffByIdAction(id: string) {
  try {
    await requirePermission('staff', 'view');
    const result = await getStaffById(id);
    if (!result.success || !result.data) {
      throw new Error(result.error?.message ?? 'Staff not found');
    }
    return {
      isError: false,
      data: result.data,
      errors: {}
    };
  } catch (error: any) {
    console.error('getStaffByIdAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Unable to fetch staff.' }
    };
  }
}

// ** Create Staff Action * //
export async function createStaffAction(
  data: StaffGeneralPayload,
  options?: StaffCrudOptions
) {
  await requirePermission('staff', 'add');
  try {
    const payload = { ...data };
    delete (payload as any).id;
    delete (payload as any).createdAt;
    delete (payload as any).updatedAt;
    delete (payload as any).createdBy;
    delete (payload as any).updatedBy;
    delete (payload as any).createdUser;
    delete (payload as any).updatedUser;

    const auditUser = await getAuditUser();
    const appointmentLetterId = options?.appointmentLetterId?.trim();

    if (appointmentLetterId) {
      const { getAppointmentLetterOnboardContext } = await import(
        '@/services/recruitment-services/staff-onboard.service'
      );
      const onboardCtx = await getAppointmentLetterOnboardContext(
        appointmentLetterId
      );
      if (!onboardCtx.success || !onboardCtx.data) {
        return {
          isError: true,
          errors: {
            message:
              onboardCtx.error?.message ??
              'Unable to validate appointment letter for onboarding'
          },
          data: {}
        };
      }
      if (onboardCtx.data.letter.alreadyOnboarded) {
        return {
          isError: true,
          errors: {
            message:
              'This appointment letter is already linked to a staff member'
          },
          data: {}
        };
      }
    }

    const result = await createStaff(payload, auditUser);
    if (!result.success) {
      return {
        isError: true,
        errors: {
          message:
            result.error?.message ?? 'Something went wrong. Please try again later',
          ...(result.error?.issues ?? {})
        },
        data: {}
      };
    }

    const hrmStaffId = result.data?.id as string | undefined;
    let channelingWarning: string | undefined;
    const shouldSyncToChanneling = options?.syncToChanneling ?? true;

    if (shouldSyncToChanneling && hrmStaffId && result.data) {
      const channelingResult = await pushStaffCreateToChanneling(
        hrmStaffId,
        staffRecordToChannelingPayload(result.data)
      );

      if (!channelingResult.success) {
        await deleteStaff(hrmStaffId);
        return {
          isError: true,
          errors: {
            message:
              channelingResult.error?.message ??
              'Staff could not be created in Channeling. No record was saved in HRM.'
          },
          data: {}
        };
      }
    }

    if (hrmStaffId && appointmentLetterId) {
      const { linkStaffToAppointmentLetter } = await import(
        '@/services/recruitment-services/staff-onboard.service'
      );
      const linked = await linkStaffToAppointmentLetter(
        hrmStaffId,
        appointmentLetterId,
        auditUser
      );
      if (!linked.success) {
        channelingWarning =
          linked.error?.message ??
          'Staff was created but could not be linked to the appointment letter.';
      } else {
        revalidatePath('/appointment-letters');
      }
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'staff.staff.created',
        entityType: 'Staff',
        entityId: hrmStaffId,
        importance: 'high'
      });
    }

    revalidatePath('/staff');
    return {
      isError: false,
      data: {
        saved: true,
        id: hrmStaffId,
        channelingSynced: shouldSyncToChanneling && !channelingWarning,
        channelingWarning
      },
      errors: {}
    };
  } catch (error: any) {
    console.error('createStaffAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Something went wrong. Please try again later' }
    };
  }
}

// ** Update Staff Action * //
export async function updateStaffAction(
  id: string,
  data: Partial<StaffGeneralPayload>,
  options?: StaffCrudOptions
) {
  await requirePermission('staff', 'edit');
  try {
    const payload = { ...data };
    delete (payload as any).id;
    delete (payload as any).createdAt;
    delete (payload as any).updatedAt;
    delete (payload as any).createdBy;
    delete (payload as any).updatedBy;
    delete (payload as any).createdUser;
    delete (payload as any).updatedUser;

    const existingResult = await getStaffById(id);
    const existing = existingResult.data;
    const auditUser = await getAuditUser();
    const result = await updateStaff(id, payload, auditUser);
    if (!result.success) {
      return {
        isError: true,
        errors: {
          message:
            result.error?.message ?? 'Something went wrong. Please try again later',
          ...(result.error?.issues ?? {})
        },
        data: {}
      };
    }

    let channelingWarning: string | undefined;

    if (options?.syncToChanneling && result.data) {
      const channelingResult = await pushStaffUpdateToChanneling(
        id,
        existing?.migrateSourceId,
        staffRecordToChannelingPayload(result.data)
      );

      if (!channelingResult.success) {
        channelingWarning =
          channelingResult.error?.message ??
          'Staff was updated in HRM, but Channeling sync failed.';
      }
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'staff.staff.updated',
        entityType: 'Staff',
        entityId: id,
        importance: 'high'
      });
    }

    revalidatePath('/staff');
    return {
      isError: false,
      data: {
        saved: true,
        channelingSynced: options?.syncToChanneling && !channelingWarning,
        channelingWarning
      },
      errors: {}
    };
  } catch (error: any) {
    console.error('updateStaffAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Something went wrong. Please try again later' }
    };
  }
}

// ** Update Staff Personnel (HR Details tab) Action * //
export async function updateStaffPersonnelAction(
  id: string,
  data: StaffPersonnelPayload,
  options?: StaffCrudOptions
) {
  await requirePermission('staff', 'edit');
  try {
    const existingResult = await getStaffById(id);
    const existing = existingResult.data;
    const auditUser = await getAuditUser();
    const result = await updateStaffPersonnel(id, data, auditUser);

    if (!result.success) {
      return {
        isError: true,
        errors:
          result.error?.issues ??
          { message: result.error?.message ?? 'Something went wrong. Please try again later' },
        data: {}
      };
    }

    let channelingWarning: string | undefined;

    if (options?.syncToChanneling && existing) {
      const updatedSlice = personnelPayloadToStaffRecordSlice(data);
      const channelingResult = await pushStaffUpdateToChanneling(
        id,
        existing.migrateSourceId,
        {
          code: existing.code,
          title: updatedSlice.title ?? existing.title,
          name: updatedSlice.name ?? existing.name,
          nic: updatedSlice.nic ?? existing.nic,
          dateOfBirth: updatedSlice.dateOfBirth ?? existing.dateOfBirth,
          gender: existing.gender,
          contactMobile: updatedSlice.contactMobile ?? existing.contactMobile,
          address: existing.address,
          dateJoined: existing.dateJoined,
          status: existing.status
        }
      );

      if (!channelingResult.success) {
        channelingWarning =
          channelingResult.error?.message ??
          'Staff HR details were saved in HRM, but Channeling sync failed.';
      }
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'staff.staff.personnelUpdated',
        entityType: 'Staff',
        entityId: id,
        importance: 'high'
      });
    }

    revalidatePath('/staff');
    return {
      isError: false,
      data: {
        saved: true,
        channelingSynced: options?.syncToChanneling && !channelingWarning,
        channelingWarning
      },
      errors: {}
    };
  } catch (error: any) {
    console.error('updateStaffPersonnelAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Something went wrong. Please try again later' }
    };
  }
}

/** Live masters for Staff Employment tab (CS4 / INT-S3). */
export async function getStaffEmploymentFormOptionsAction(): Promise<{
  isError: boolean;
  data: StaffEmploymentFormOptions | null;
  errors: Record<string, unknown>;
}> {
  try {
    await requirePermission('staff', 'view');
    const [deptRes, desigRes, gradeRes, categoryRes, rosterRes] =
      await Promise.all([
        getDepartmentOptions(),
        getDesignationOptions(),
        getStaffGradeOptions(),
        getStaffCategoryOptions(),
        getManageRosterOptions()
      ]);

    return {
      isError: false,
      data: {
        departments: deptRes.success
          ? (deptRes.data ?? []).map((row) => ({
              id: row.id,
              name: row.departmentName || row.name,
              institutionId: row.institutionId
            }))
          : [],
        designations: desigRes.success ? (desigRes.data ?? []) : [],
        grades: gradeRes.success ? (gradeRes.data ?? []) : [],
        categories: categoryRes.success ? (categoryRes.data ?? []) : [],
        rosters: rosterRes.success
          ? (rosterRes.data ?? []).map((row) => ({
              id: row.id,
              name: row.name,
              departmentId: row.departmentId
            }))
          : []
      },
      errors: {}
    };
  } catch (error: any) {
    console.error('getStaffEmploymentFormOptionsAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Unable to load employment form options.'
      }
    };
  }
}

export type StaffEmploymentStandingAssignment = {
  id: string;
  code: string;
  shiftTypeCode: string;
  shiftTypeName: string;
  status: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  manageRosterCode: string;
  manageRosterName: string;
};

export type StaffEmploymentRosterShiftSummary = {
  count: number;
  activeCount: number;
  assignments: StaffEmploymentStandingAssignment[];
};

/** Standing shift assignments for Employment roster/shift read-only UI + org-change warnings. */
export async function getStaffEmploymentRosterShiftSummaryAction(
  staffId: string
): Promise<{
  isError: boolean;
  data: StaffEmploymentRosterShiftSummary | null;
  errors: Record<string, unknown>;
}> {
  try {
    await requirePermission('staff', 'view');
    if (!staffId) {
      throw new Error('Staff is required');
    }

    const rows = await prisma.staffShiftAssignment.findMany({
      where: { staffId },
      select: {
        id: true,
        code: true,
        status: true,
        effectiveFrom: true,
        effectiveTo: true,
        shiftType: { select: { code: true, name: true } },
        manageRoster: { select: { code: true, name: true } }
      },
      orderBy: [{ status: 'asc' }, { effectiveFrom: 'desc' }, { code: 'asc' }]
    });

    const assignments: StaffEmploymentStandingAssignment[] = rows.map((row) => ({
      id: row.id,
      code: row.code,
      shiftTypeCode: row.shiftType?.code ?? '',
      shiftTypeName: row.shiftType?.name ?? '',
      status: row.status,
      effectiveFrom: row.effectiveFrom.toISOString(),
      effectiveTo: row.effectiveTo ? row.effectiveTo.toISOString() : null,
      manageRosterCode: row.manageRoster?.code?.trim().toUpperCase() ?? '',
      manageRosterName: row.manageRoster?.name ?? ''
    }));

    return {
      isError: false,
      data: {
        count: assignments.length,
        activeCount: assignments.filter((row) => row.status === 'active').length,
        assignments
      },
      errors: {}
    };
  } catch (error: any) {
    console.error('getStaffEmploymentRosterShiftSummaryAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message:
          error.message ?? 'Unable to load shift assignment summary.'
      }
    };
  }
}

/** @deprecated Prefer getStaffEmploymentRosterShiftSummaryAction */
export async function getStaffShiftAssignmentCountAction(staffId: string): Promise<{
  isError: boolean;
  data: { count: number } | null;
  errors: Record<string, unknown>;
}> {
  const result = await getStaffEmploymentRosterShiftSummaryAction(staffId);
  if (result.isError || !result.data) {
    return {
      isError: true,
      data: null,
      errors: result.errors
    };
  }
  return {
    isError: false,
    data: { count: result.data.count },
    errors: {}
  };
}

// ** Update Staff Employment Details Action * //
export async function updateStaffEmploymentAction(
  id: string,
  data: StaffEmploymentPayload
) {
  await requirePermission('staff', 'edit');
  try {
    const auditUser = await getAuditUser();
    const result = await updateStaffEmployment(id, data, auditUser);

    if (!result.success) {
      return {
        isError: true,
        errors: {
          message:
            result.error?.message ??
            'Something went wrong. Please try again later',
          ...(result.error?.issues ?? {}),
          ...(result.error?.softWarnings
            ? { softWarnings: result.error.softWarnings }
            : {}),
          ...(result.error?.requiresAck ? { requiresAck: true } : {})
        },
        data: {}
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'staff.staff.employmentUpdated',
        entityType: 'Staff',
        entityId: id,
        importance: 'high'
      });
    }

    revalidatePath('/staff');
    return {
      isError: false,
      data: { saved: true },
      errors: {}
    };
  } catch (error: any) {
    console.error('updateStaffEmploymentAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Something went wrong. Please try again later' }
    };
  }
}

// ** Delete Staff Action * //
export async function deleteStaffAction(id: string, options?: StaffCrudOptions) {
  await requirePermission('staff', 'delete');
  try {
    const existingResult = await getStaffById(id);
    const migrateSourceId = existingResult.data?.migrateSourceId;

    const auditUser = await getAuditUser();
    const result = await deleteStaff(id);
    if (!result.success) {
      throw new Error(result.error?.message ?? 'Error deleting data. Please try again later');
    }

    let channelingWarning: string | undefined;

    if (options?.syncToChanneling) {
      const channelingResult = await pushStaffDeleteToChanneling(migrateSourceId);
      if (!channelingResult.success) {
        channelingWarning =
          channelingResult.error?.message ??
          'Staff was deleted in HRM, but Channeling sync failed.';
      }
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'staff.staff.deleted',
        entityType: 'Staff',
        entityId: id,
        importance: 'high'
      });
    }

    revalidatePath('/staff');
    return {
      isError: false,
      data: { channelingWarning },
      errors: {}
    };
  } catch (error: any) {
    console.error('deleteStaffAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Error deleting data. Please try again later' }
    };
  }
}

// ** Bulk Delete Staff Action * //
export async function bulkDeleteStaffAction(
  ids: string[],
  options?: StaffCrudOptions
) {
  await requirePermission('staff', 'delete');
  try {
    const auditUser = await getAuditUser();
    const linkedRecords = options?.syncToChanneling
      ? await getChannelingStaffIdsByHrmIds(ids)
      : [];
    const migrateSourceIds = linkedRecords
      .map((record) => record.channelingId)
      .filter(Boolean);

    const result = await deleteStaffs(ids);
    if (!result.success) {
      throw new Error(result.error?.message ?? 'Error deleting records. Please try again later');
    }

    if (options?.syncToChanneling && migrateSourceIds.length > 0) {
      const channelingResult = await pushStaffBulkDeleteToChanneling(migrateSourceIds);
      if (!channelingResult.success) {
        throw new Error(
          channelingResult.error?.message ??
            'Records were deleted in HRM, but Channeling sync failed.'
        );
      }
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'staff.staff.bulkDeleted',
        entityType: 'Staff',
        importance: 'high',
        metadata: { count: ids.length }
      });
    }

    revalidatePath('/staff');
    return true;
  } catch (error: any) {
    console.error('bulkDeleteStaffAction error:', error);
    throw new Error(error.message ?? 'Error deleting records. Please try again later');
  }
}

/** Build bulk delete dialog copy and whether any selected staff are linked to Channeling. */
export async function getStaffBulkDeleteDescriptionAction(ids: string[]): Promise<{
  title: string;
  description: string;
  hasChannelingLink: boolean;
}> {
  'use server';

  const linkedCount = await countLinkedChannelingStaff(ids);
  const hasChannelingLink = linkedCount > 0;
  const { buildChannelingSyncDialogDescription } = await import(
    '@/lib/helpers/staff-channeling-dialog.helper'
  );

  return {
    title: hasChannelingLink
      ? 'Delete linked staff from Channeling too?'
      : 'Delete staff from HRM?',
    description: buildChannelingSyncDialogDescription({
      mode: 'bulkDelete',
      linkedCount,
      totalCount: ids.length
    }),
    hasChannelingLink
  };
}

//** Get Staff Options Action * //
export async function getStaffOptionsAction(): Promise<{
  isError: boolean;
  data: { id: string; name: string; code: string }[] | null;
  errors: { message?: string };
}> {
  try {
    await requirePermission('staff', 'view');
    const result = await getStaffOptions();
    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: { message: result.error?.message ?? 'Failed to load staff options' }
      };
    }
    return {
      isError: false,
      data: result.data ?? [],
      errors: {}
    };
  } catch (error: any) {
    console.error('getStaffOptionsAction error', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Failed to load staff options' }
    };
  }
}

//** Staff Exports */
export const getStaffExport = async (params: {
  keyword?: string;
  status?: string;
}) => {
  try {
    await requirePermission('staff', 'view');
    const result = await getStaffForExport({
      keyword: params.keyword ?? '',
      status: params.status
    });

    if (!result.success) {
      return {
        success: false,
        message:
          result.error?.message ??
          'Error getting data. Please try again later',
        data: [],
        totalRecords: 0
      };
    }

    if (!result.data?.length) {
      return {
        success: false,
        message: 'No staff found',
        data: [],
        totalRecords: 0
      };
    }

    const auditUser = await getAuditUser();
    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'staff.exported',
        entityType: 'Staff',
        importance: 'medium',
        metadata: { count: result.data.length }
      });
    }

    return {
      success: true,
      data: result.data,
      totalRecords: result.totalRecords ?? result.data.length
    };
  } catch (error: any) {
    console.error('getStaffExport error', error);
    return {
      success: false,
      message:
        error.message || 'Error getting data. Please try again later',
      data: [],
      totalRecords: 0
    };
  }
};

/** Sync all staff from the Channeling public API. */
export async function syncStaffFromChannelingAction(keyword = '') {
  await requirePermission('staff', 'add');
  try {
    const auditUser = await getAuditUser();
    const result = await syncAllStaffFromChanneling(auditUser, keyword);

    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: { message: result.error?.message ?? 'Failed to sync staff from Channeling' }
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'staff.staff.syncedFromChanneling',
        entityType: 'Staff',
        importance: 'high',
        metadata: result.data
      });
    }

    revalidatePath('/staff');
    return {
      isError: false,
      data: result.data,
      errors: {}
    };
  } catch (error: any) {
    console.error('syncStaffFromChannelingAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Failed to sync staff from Channeling' }
    };
  }
}

// NO NEED
/** Sync a staff record by ID from the Channeling public API. */
/* export async function syncStaffByIdFromChannelingAction(channelingStaffId: string) {
  await requirePermission('staff', 'add');
  try {
    const auditUser = await getAuditUser();
    const result = await syncStaffByIdFromChanneling(channelingStaffId, auditUser);

    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: { message: result.error?.message ?? 'Failed to sync staff from Channeling' }
      };
    }

    if (auditUser?.id && result.data?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'staff.staff.syncedFromChanneling',
        entityType: 'Staff',
        entityId: result.data.id,
        importance: 'high',
        metadata: { channelingStaffId, action: result.action }
      });
    }

    revalidatePath('/staff');
    return {
      isError: false,
      data: {
        id: result.data?.id,
        action: result.action,
        message: result.message
      },
      errors: {}
    };
  } catch (error: any) {
    console.error('syncStaffByIdFromChannelingAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Failed to sync staff from Channeling' }
    };
  }
} */
