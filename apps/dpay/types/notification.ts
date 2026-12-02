/**
 * In-app notification center types for DPAY approval workflows.
 */

export const NOTIFICATION_TYPES = {
  ApprovalRequested: 'approval_requested',
  ApprovalApproved: 'approval_approved',
  ApprovalRejected: 'approval_rejected',
  ApprovalWithdrawn: 'approval_withdrawn',
  ApprovalCompleted: 'approval_completed',
} as const;

export type NotificationType =
  (typeof NOTIFICATION_TYPES)[keyof typeof NOTIFICATION_TYPES];

export const REFERENCE_TYPES = {
  PatientBillApprovalRequest: 'PatientBillApprovalRequest',
  PatientBillEditRequest: 'PatientBillEditRequest',
} as const;

export type NotificationCreateInput = {
  userId: string;
  type: string;
  title: string;
  message?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
};
