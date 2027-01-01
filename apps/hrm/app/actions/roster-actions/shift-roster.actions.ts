'use server';

import { revalidatePath } from 'next/cache';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { getAuditUser } from '@/lib/audit-user';
import { requirePermission } from '@/lib/server-permissions';
import { getRosterLeavePreview } from '@/lib/helpers/roster/leave-roster-soft-warn.helper';
import {
  allocateRange,
  listAllocatableAssignments,
  previewAllocateRange
} from '@/services/roster-services/allocate-range.service';
import { generateAutoAssignDraftCells } from '@/services/roster-services/auto-assign-roster.service';
import {
  clearShiftRosterDrafts,
  copyFromPreviousPeriod,
  deleteShiftRosterStaffAllocations,
  countPendingHolidayDutiesForPublish,
  fillNewRosterDraft,
  getShiftRosterStaffHistory,
  loadRoster,
  previewClearShiftRosterDrafts,
  previewCopyFromPreviousPeriod,
  publishRoster,
  removeRosterAllocationDraft,
  saveRosterAllocationDraft,
  unfillRosterRowAssignment
} from '@/services/roster-services/shift-roster.service';
import type {
  AllocatableAssignment,
  AllocateRangePreview,
  AllocateRangeRequest,
  AllocateRangeResult,
  ClearShiftRosterDraftsData,
  ClearShiftRosterDraftsRequest,
  CopyFromPreviousPeriodData,
  CopyFromPreviousPeriodRequest,
  DeleteShiftRosterStaffAllocationsPayload,
  GetRosterLeavePreviewInput,
  LoadRosterParams,
  LoadRosterResult,
  RosterLeavePreview,
  SaveRosterAllocationDraftPayload,
  ShiftRosterExportScope,
  ShiftRosterHistoryEntry
} from '@/types/roster';

type RosterWorkflowPayload = {
  department?: string;
  unit?: string;
  roster?: string;
  fromDate: string;
  toDate: string;
  acknowledgedWarnings?: boolean;
  /** Fill from Assignments: also use active Fixed assignments with Auto Assign off. */
  includeManual?: boolean;
};

function softAckErrors(error?: {
  message?: string;
  issues?: Record<string, string[]>;
  softWarnings?: string[];
  requiresAck?: boolean;
}) {
  return {
    ...(error?.issues ?? {}),
    message:
      error?.message ?? 'Something went wrong. Please try again later',
    ...(error?.softWarnings ? { softWarnings: error.softWarnings } : {}),
    ...(error?.requiresAck ? { requiresAck: true } : {})
  };
}

export async function loadRosterAction(params: LoadRosterParams): Promise<{
  isError: boolean;
  data: LoadRosterResult | null;
  errors: Record<string, string | undefined>;
}> {
  try {
    await requirePermission('shift-roster', 'view');
    const result = await loadRoster(params);

    if (!result.success || !result.data) {
      return {
        isError: true,
        data: null,
        errors: {
          message:
            result.error?.message ?? 'Failed to load roster. Please try again.'
        }
      };
    }

    return {
      isError: false,
      data: result.data,
      errors: {}
    };
  } catch (error: any) {
    console.error('loadRosterAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Failed to load roster. Please try again.'
      }
    };
  }
}

/** Full (or capped) roster load for Print / Excel / PDF — not paged like the grid. */
export async function getShiftRosterExportAction(
  params: LoadRosterParams & { exportScope?: ShiftRosterExportScope }
): Promise<{
  success: boolean;
  message?: string;
  data: LoadRosterResult | null;
  totalRecords?: number;
  exportScope?: ShiftRosterExportScope;
  limited?: boolean;
}> {
  try {
    await requirePermission('shift-roster', 'view');
    const exportScope = params.exportScope ?? '500';
    const result = await loadRoster({
      ...params,
      page: '1',
      exportScope
    });

    if (!result.success || !result.data) {
      return {
        success: false,
        message: result.error?.message ?? 'Failed to load roster for export',
        data: null
      };
    }

    const totalRecords = result.data.totalRecords;
    const limited = totalRecords > result.data.rows.length;

    return {
      success: true,
      data: result.data,
      totalRecords,
      exportScope,
      limited,
      message: limited
        ? `Export includes the first ${result.data.rows.length} of ${totalRecords} staff.`
        : undefined
    };
  } catch (error: any) {
    console.error('getShiftRosterExportAction error:', error);
    return {
      success: false,
      message: error.message ?? 'Failed to load roster for export',
      data: null
    };
  }
}

export async function saveRosterAllocationDraftAction(
  data: SaveRosterAllocationDraftPayload
) {
  await requirePermission(
    'shift-roster',
    data.allocationId ? 'edit' : 'add'
  );
  try {
    const auditUser = await getAuditUser();
    const result = await saveRosterAllocationDraft(data, auditUser);

    if (!result.success) {
      return {
        isError: true,
        data: {},
        errors: softAckErrors(result.error)
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: data.allocationId
          ? 'shift.rosterAllocation.updated'
          : 'shift.rosterAllocation.created',
        entityType: 'RosterAllocation',
        entityId: result.data?.id,
        importance: 'high',
        metadata: {
          shiftRosterId: result.data?.shiftRosterId,
          rosterDate:
            typeof data.rosterDate === 'string'
              ? data.rosterDate
              : data.rosterDate.toISOString()
        }
      });
    }

    revalidatePath('/shift-roster');
    return {
      isError: false,
      data: { saved: true, id: result.data?.id, shiftRosterId: result.data?.shiftRosterId },
      errors: {}
    };
  } catch (error: any) {
    console.error('saveRosterAllocationDraftAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function fillNewRosterDraftAction(data: RosterWorkflowPayload) {
  await requirePermission('shift-roster', 'add');
  try {
    const auditUser = await getAuditUser();
    const result = await fillNewRosterDraft(data, auditUser);
    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: softAckErrors(result.error)
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'shift.rosterDraft.created',
        entityType: 'ShiftRoster',
        importance: 'medium',
        metadata: {
          draftCount: result.data?.draftCount ?? 0,
          created: result.data?.created ?? 0,
          ...data
        }
      });
    }

    revalidatePath('/shift-roster');
    revalidatePath('/duty-roster');
    return { isError: false, data: result.data ?? null, errors: {} };
  } catch (error: any) {
    console.error('fillNewRosterDraftAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Failed to prepare draft roster' }
    };
  }
}

/** Shift Assignment → Auto Assign All (same E1 generator as Fill from Assignments). */
export async function autoAssignRosterDraftAction(data: {
  fromDate: string;
  toDate: string;
  department?: string;
  unit?: string;
  roster?: string;
  assignmentIds?: string[];
  acknowledgedWarnings?: boolean;
}) {
  await requirePermission('shift-roster', 'add');
  try {
    const auditUser = await getAuditUser();
    const result = await generateAutoAssignDraftCells(
      {
        ...data,
        strategy: 'fixed'
      },
      auditUser
    );

    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: softAckErrors(result.error)
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'shift.rosterAutoAssign.generated',
        entityType: 'RosterAllocation',
        importance: 'medium',
        metadata: {
          created: result.data?.created ?? 0,
          fromDate: data.fromDate,
          toDate: data.toDate,
          assignmentCount: data.assignmentIds?.length ?? 0
        }
      });
    }

    revalidatePath('/shift-roster');
    revalidatePath('/duty-roster');
    revalidatePath('/shift-assignment');
    return { isError: false, data: result.data ?? null, errors: {} };
  } catch (error: any) {
    console.error('autoAssignRosterDraftAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Failed to auto-assign draft cells'
      }
    };
  }
}

/**
 * Grid "Fill this row": write draft duties for one staff member's empty days from
 * their standing assignments, regardless of the Auto Assign flag (the manager asked
 * for it explicitly). Same generator and rules as Fill from Assignments.
 */
export async function fillRosterRowAction(data: {
  staffId: string;
  staffName: string;
  staffCode: string;
  fromDate: string;
  toDate: string;
  /** Optional: one duty place for every filled day. Omit to keep the staff member's own department. */
  dutyLocationDepartmentId?: string | null;
  dutyUnitId?: string | null;
  supervisorId?: string | null;
  /**
   * Fill from this one assignment only. Days that already carry other shift types
   * are filled too; the day limit and time overlap still block on save.
   */
  assignmentId?: string | null;
  /** With assignmentId: only these days (yyyy-MM-dd), e.g. the ones under the day limit. */
  dates?: string[];
}) {
  await requirePermission('shift-roster', 'add');
  try {
    if (!data.staffId?.trim()) {
      return {
        isError: true,
        data: null,
        errors: { message: 'Staff member is required' }
      };
    }
    const assignmentId = data.assignmentId?.trim() || null;
    if (assignmentId && data.dates && data.dates.length === 0) {
      return {
        isError: true,
        data: null,
        errors: { message: 'No days to fill from this assignment.' }
      };
    }
    const auditUser = await getAuditUser();
    const result = await generateAutoAssignDraftCells(
      {
        fromDate: data.fromDate,
        toDate: data.toDate,
        staffId: data.staffId,
        includeManual: true,
        ...(assignmentId
          ? {
              assignmentIds: [assignmentId],
              occupiedBy: 'same_shift_type' as const,
              ...(data.dates?.length ? { onlyDates: data.dates } : {})
            }
          : {}),
        dutyLocationDepartmentId: data.dutyLocationDepartmentId || null,
        dutyUnitId: data.dutyUnitId || null,
        supervisorId: data.supervisorId || null,
        acknowledgedWarnings: true,
        strategy: 'fixed'
      },
      auditUser
    );

    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: softAckErrors(result.error)
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'shift.rosterRow.filled',
        entityType: 'RosterAllocation',
        importance: 'medium',
        metadata: {
          staffId: data.staffId,
          staffCode: data.staffCode,
          staffName: data.staffName,
          fromDate: data.fromDate,
          toDate: data.toDate,
          assignmentId,
          dutyPlaceOverridden: Boolean(data.dutyLocationDepartmentId),
          dutyLocationDepartmentId: data.dutyLocationDepartmentId || null,
          dutyUnitId: data.dutyUnitId || null,
          supervisorId: data.supervisorId || null,
          created: result.data?.created ?? 0,
          skippedHardFail: result.data?.skippedHardFail ?? 0
        }
      });
    }

    revalidatePath('/shift-roster');
    revalidatePath('/duty-roster');
    return { isError: false, data: result.data ?? null, errors: {} };
  } catch (error: any) {
    console.error('fillRosterRowAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Failed to fill the roster row' }
    };
  }
}

/** "Allocate days for this row" → Unfill: remove the drafts one assignment wrote in the range. */
export async function unfillRosterRowAction(data: {
  staffId: string;
  staffName: string;
  staffCode: string;
  assignmentId: string;
  assignmentCode: string;
  fromDate: string;
  toDate: string;
}) {
  await requirePermission('shift-roster', 'delete');
  try {
    const auditUser = await getAuditUser();
    const result = await unfillRosterRowAssignment({
      staffId: data.staffId,
      assignmentId: data.assignmentId,
      fromDate: data.fromDate,
      toDate: data.toDate
    });

    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message: result.error?.message ?? 'The days could not be unfilled.'
        }
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'shift.rosterRow.unfilled',
        entityType: 'RosterAllocation',
        importance: 'high',
        metadata: {
          staffId: data.staffId,
          staffCode: data.staffCode,
          staffName: data.staffName,
          assignmentId: data.assignmentId,
          assignmentCode: data.assignmentCode,
          fromDate: data.fromDate,
          toDate: data.toDate,
          deleted: result.data?.deletedCount ?? 0,
          skippedLocked: result.data?.skippedLockedCount ?? 0
        }
      });
    }

    revalidatePath('/shift-roster');
    revalidatePath('/duty-roster');
    return { isError: false, data: result.data ?? null, errors: {} };
  } catch (error: any) {
    console.error('unfillRosterRowAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Failed to unfill the days' }
    };
  }
}

/** Header "Allocate Shift": the active Fixed assignments that touch the loaded period. */
export async function listAllocatableAssignmentsAction(data: {
  fromDate: string;
  toDate: string;
}): Promise<{
  isError: boolean;
  data: AllocatableAssignment[] | null;
  errors: Record<string, string | undefined>;
}> {
  try {
    await requirePermission('shift-roster', 'add');
    const result = await listAllocatableAssignments(data);
    if (!result.success || !result.data) {
      return {
        isError: true,
        data: null,
        errors: { message: result.error?.message ?? 'Failed to load assignments' }
      };
    }
    return { isError: false, data: result.data, errors: {} };
  } catch (error: any) {
    console.error('listAllocatableAssignmentsAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Failed to load assignments' }
    };
  }
}

/** Header "Allocate Shift": day-by-day preview. Read-only, nothing is saved. */
export async function previewAllocateRangeAction(
  data: AllocateRangeRequest
): Promise<{
  isError: boolean;
  data: AllocateRangePreview | null;
  errors: Record<string, string | undefined>;
}> {
  try {
    await requirePermission('shift-roster', 'add');
    const result = await previewAllocateRange(data);
    if (!result.success || !result.data) {
      return {
        isError: true,
        data: null,
        errors: { message: result.error?.message ?? 'Failed to preview the days' }
      };
    }
    return { isError: false, data: result.data, errors: {} };
  } catch (error: any) {
    console.error('previewAllocateRangeAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Failed to preview the days' }
    };
  }
}

/** Header "Allocate Shift": write draft duties for the ticked days. */
export async function allocateRangeAction(data: AllocateRangeRequest): Promise<{
  isError: boolean;
  data: AllocateRangeResult | null;
  errors: Record<string, string | undefined>;
}> {
  await requirePermission('shift-roster', 'add');
  try {
    const auditUser = await getAuditUser();
    const result = await allocateRange(data, auditUser);
    if (!result.success || !result.data) {
      return {
        isError: true,
        data: null,
        errors: { message: result.error?.message ?? 'Failed to allocate the days' }
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'shift.rosterRange.allocated',
        entityType: 'RosterAllocation',
        importance: 'medium',
        metadata: {
          mode: data.mode,
          staffId: data.staffId,
          assignmentId: data.assignmentId ?? null,
          shiftTypeId: data.shiftTypeId ?? null,
          fromDate: data.fromDate,
          toDate: data.toDate,
          requestedDays: data.dates?.length ?? 0,
          created: result.data.created,
          failed: result.data.failed,
          dutyLocationDepartmentId: data.dutyLocationDepartmentId ?? null,
          dutyUnitId: data.dutyUnitId ?? null,
          supervisorId: data.supervisorId ?? null
        }
      });
    }

    revalidatePath('/shift-roster');
    revalidatePath('/duty-roster');
    return { isError: false, data: result.data, errors: {} };
  } catch (error: any) {
    console.error('allocateRangeAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Failed to allocate the days' }
    };
  }
}

export async function checkPublishRosterPendingHolidaysAction(
  data: RosterWorkflowPayload
) {
  await requirePermission('shift-roster', 'edit');
  try {
    const result = await countPendingHolidayDutiesForPublish(data);
    if (!result.success || !result.data) {
      return {
        isError: true,
        data: null as {
          pendingHolidayCount: number;
          hasDraftPeriod: boolean;
        } | null,
        errors: {
          message: result.error?.message ?? 'Failed to check pending holiday duties'
        }
      };
    }
    return { isError: false, data: result.data, errors: {} };
  } catch (error: any) {
    console.error('checkPublishRosterPendingHolidaysAction error:', error);
    return {
      isError: true,
      data: null as {
        pendingHolidayCount: number;
        hasDraftPeriod: boolean;
      } | null,
      errors: {
        message: error.message ?? 'Failed to check pending holiday duties'
      }
    };
  }
}

export async function publishRosterAction(data: RosterWorkflowPayload) {
  await requirePermission('shift-roster', 'edit');
  try {
    const auditUser = await getAuditUser();
    const result = await publishRoster(data, auditUser);
    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: softAckErrors(result.error)
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'shift.roster.published',
        entityType: 'ShiftRoster',
        importance: 'high',
        metadata: {
          rosterCount: result.data?.rosterCount ?? 0,
          allocationCount: result.data?.allocationCount ?? 0,
          ...data
        }
      });
    }

    revalidatePath('/shift-roster');
    return { isError: false, data: result.data ?? null, errors: {} };
  } catch (error: any) {
    console.error('publishRosterAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Failed to publish roster' }
    };
  }
}

type RosterActionError = Record<string, string | string[] | boolean | undefined>;

/** Toolbar "Copy from previous period" preview. Same rules as the save; nothing is written. */
export async function previewCopyFromPreviousPeriodAction(
  data: CopyFromPreviousPeriodRequest
): Promise<{
  isError: boolean;
  data: CopyFromPreviousPeriodData | null;
  errors: RosterActionError;
}> {
  try {
    await requirePermission('shift-roster', 'add');
    const auditUser = await getAuditUser();
    const result = await previewCopyFromPreviousPeriod(data, auditUser);
    if (!result.success || !result.data) {
      return {
        isError: true,
        data: null,
        errors: softAckErrors(result.error)
      };
    }
    return { isError: false, data: result.data, errors: {} };
  } catch (error: any) {
    console.error('previewCopyFromPreviousPeriodAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Failed to preview the copy' }
    };
  }
}

/** Toolbar "Copy from previous period": copies duties onto the loaded range as drafts. */
export async function copyFromPreviousPeriodAction(
  data: CopyFromPreviousPeriodRequest
): Promise<{
  isError: boolean;
  data: CopyFromPreviousPeriodData | null;
  errors: RosterActionError;
}> {
  try {
    await requirePermission('shift-roster', 'add');
    const auditUser = await getAuditUser();
    const result = await copyFromPreviousPeriod(data, auditUser);
    if (!result.success || !result.data) {
      return {
        isError: true,
        data: null,
        errors: softAckErrors(result.error)
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'shift.roster.copiedFromPeriod',
        entityType: 'ShiftRoster',
        importance: 'high',
        metadata: {
          ...data,
          sourceFrom: result.data.sourceFrom,
          sourceTo: result.data.sourceTo,
          copied: result.data.copied,
          skipped: result.data.skipped
        }
      });
    }

    revalidatePath('/shift-roster');
    revalidatePath('/duty-roster');
    return { isError: false, data: result.data, errors: {} };
  } catch (error: any) {
    console.error('copyFromPreviousPeriodAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Failed to copy from the previous period'
      }
    };
  }
}

/** Counts the draft duties "Clear drafts for this range" would remove. Nothing is deleted. */
export async function previewClearShiftRosterDraftsAction(
  data: ClearShiftRosterDraftsRequest
): Promise<{
  isError: boolean;
  data: ClearShiftRosterDraftsData | null;
  errors: RosterActionError;
}> {
  try {
    await requirePermission('shift-roster', 'delete');
    const result = await previewClearShiftRosterDrafts(data);
    if (!result.success || !result.data) {
      return {
        isError: true,
        data: null,
        errors: softAckErrors(result.error)
      };
    }
    return { isError: false, data: result.data, errors: {} };
  } catch (error: any) {
    console.error('previewClearShiftRosterDraftsAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Failed to count the draft duties' }
    };
  }
}

/**
 * Toolbar "Clear drafts for this range". Removes Shift Roster draft duties only;
 * published, amended and other-module duties are never touched (enforced in the service).
 */
export async function clearShiftRosterDraftsAction(
  data: ClearShiftRosterDraftsRequest
): Promise<{
  isError: boolean;
  data: ClearShiftRosterDraftsData | null;
  errors: RosterActionError;
}> {
  try {
    await requirePermission('shift-roster', 'delete');
    const auditUser = await getAuditUser();
    const result = await clearShiftRosterDrafts(data);
    if (!result.success || !result.data) {
      return {
        isError: true,
        data: null,
        errors: softAckErrors(result.error)
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'shift.roster.draftsCleared',
        entityType: 'ShiftRoster',
        importance: 'high',
        metadata: {
          ...data,
          deletedCount: result.data.deletedCount,
          staffCount: result.data.staffCount,
          skippedLockedCount: result.data.skippedLockedCount
        }
      });
    }

    revalidatePath('/shift-roster');
    revalidatePath('/duty-roster');
    return { isError: false, data: result.data, errors: {} };
  } catch (error: any) {
    console.error('clearShiftRosterDraftsAction error:', error);
    return {
      isError: true,
      data: null,
      errors: { message: error.message ?? 'Failed to clear the draft duties' }
    };
  }
}

/** Live INT-L2 leave hint for duty-writing sheets (Allocate / Duty / Night / …). */
export async function getRosterLeavePreviewAction(
  input: GetRosterLeavePreviewInput
): Promise<{
  isError: boolean;
  data: RosterLeavePreview | null;
  errors: Record<string, string | undefined>;
}> {
  try {
    await requirePermission('shift-roster', 'view');
    if (!input.staffId?.trim() || !input.date) {
      return {
        isError: false,
        data: { hasLeave: false, message: '', details: [] },
        errors: {}
      };
    }
    const date =
      typeof input.date === 'string' ? new Date(input.date) : input.date;
    if (Number.isNaN(date.getTime())) {
      return {
        isError: false,
        data: { hasLeave: false, message: '', details: [] },
        errors: {}
      };
    }
    const data = await getRosterLeavePreview({
      staffId: input.staffId,
      date,
      startTime: input.startTime,
      staffLabel: input.staffLabel
    });
    return { isError: false, data, errors: {} };
  } catch (error: any) {
    console.error('getRosterLeavePreviewAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Failed to preview leave overlap'
      }
    };
  }
}

export async function deleteShiftRosterStaffAllocationsAction(
  data: DeleteShiftRosterStaffAllocationsPayload & {
    staffName?: string;
    staffCode?: string;
  }
) {
  await requirePermission('shift-roster', 'delete');
  try {
    const auditUser = await getAuditUser();
    const result = await deleteShiftRosterStaffAllocations(data, auditUser);

    if (!result.success) {
      return {
        isError: true,
        data: {},
        errors: {
          message:
            result.error?.message ??
            'Something went wrong. Please try again later'
        }
      };
    }

    if (auditUser?.id) {
      for (const entityId of result.data?.deletedIds ?? []) {
        logActivityNonBlocking({
          userId: auditUser.id,
          action: 'shift.rosterAllocation.deleted',
          entityType: 'RosterAllocation',
          entityId,
          importance: 'high',
          metadata: {
            staffId: data.staffId,
            staffName: data.staffName,
            staffCode: data.staffCode,
            fromDate: data.fromDate,
            toDate: data.toDate
          }
        });
      }
    }

    revalidatePath('/shift-roster');
    revalidatePath('/duty-roster');
    return {
      isError: false,
      data: {
        deleted: true,
        deletedCount: result.data?.deletedCount ?? 0,
        skippedLockedCount: result.data?.skippedLockedCount ?? 0,
        message: result.message
      },
      errors: {}
    };
  } catch (error: any) {
    console.error('deleteShiftRosterStaffAllocationsAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

/** Details sheet → Remove duty. Draft Shift Roster duties only (enforced in the service). */
export async function removeRosterAllocationDraftAction(input: {
  allocationId: string;
  staffName?: string;
  staffCode?: string;
  rosterDate?: string;
}) {
  await requirePermission('shift-roster', 'delete');
  try {
    const auditUser = await getAuditUser();
    const result = await removeRosterAllocationDraft(input.allocationId);

    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message:
            result.error?.message ?? 'Roster allocation could not be removed.'
        }
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'shift.rosterAllocation.deleted',
        entityType: 'RosterAllocation',
        entityId: input.allocationId,
        importance: 'high',
        metadata: {
          staffName: input.staffName,
          staffCode: input.staffCode,
          rosterDate: input.rosterDate
        }
      });
    }

    revalidatePath('/shift-roster');
    revalidatePath('/duty-roster');
    return { isError: false, data: { removed: true }, errors: {} };
  } catch (error: any) {
    console.error('removeRosterAllocationDraftAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Roster allocation could not be removed.'
      }
    };
  }
}

export async function getShiftRosterStaffHistoryAction(
  allocationIds: string[]
): Promise<{
  isError: boolean;
  data: ShiftRosterHistoryEntry[] | null;
  errors: Record<string, string | undefined>;
}> {
  try {
    await requirePermission('shift-roster', 'view');
    const result = await getShiftRosterStaffHistory(allocationIds);
    if (!result.success) {
      throw new Error(
        result.error?.message ?? 'Unable to fetch shift roster history.'
      );
    }
    return {
      isError: false,
      data: result.data ?? [],
      errors: {}
    };
  } catch (error: any) {
    console.error('getShiftRosterStaffHistoryAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Unable to fetch shift roster history.'
      }
    };
  }
}
