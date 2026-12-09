import type { Permissions } from '@archmage/shared';
import { canAccessReportPath } from '@/lib/report-privileges';
import { APPROVE_PATIENT_BILL_EDIT } from '@/types/patient-bill-edit-request';
import {
  APPROVE_BILL_CANCEL,
  APPROVE_ORIGINAL_COPY,
  APPROVE_OVERPAYMENT_REFUND,
  APPROVE_RECEIPT_CANCEL,
  BILL_APPROVAL_TYPE,
  type BillApprovalAccess
} from '@/types/patient-bill-approval-request';

/**
 * Route → user-group resource. Unmapped routes (welcome, account) stay open
 * to anyone who signed in.
 */
export const ROUTE_TO_RESOURCE: Record<string, string> = {
  '/patient-bills': 'patient-bills',
  '/doctor-payments': 'doctor-payments',
  '/receipts': 'receipts',
  '/receipt-manager': 'receipt-manager',
  '/approvals': 'approvals',
  '/reports': 'reports',
  '/user-groups': 'users',
  '/users': 'users',
};

export function hasPermission(
  permissions: Permissions | null | undefined,
  resource: string,
  action: string
): boolean {
  if (!permissions) return false;
  return permissions[resource]?.[action] === true;
}

/**
 * Approval Center opens for anyone who can view it, approve something in it,
 * or edit bills (requesters follow and complete their own requests there).
 */
export function canOpenApprovals(permissions: Permissions | null | undefined): boolean {
  return (
    hasPermission(permissions, 'approvals', 'view') ||
    hasPermission(permissions, 'patient-bills', 'edit') ||
    hasPermission(permissions, 'approvals', APPROVE_PATIENT_BILL_EDIT) ||
    hasPermission(permissions, 'approvals', APPROVE_BILL_CANCEL) ||
    hasPermission(permissions, 'approvals', APPROVE_RECEIPT_CANCEL) ||
    hasPermission(permissions, 'approvals', APPROVE_OVERPAYMENT_REFUND) ||
    hasPermission(permissions, 'approvals', APPROVE_ORIGINAL_COPY)
  );
}

export function canApprovePatientBillEdit(permissions: Permissions | null | undefined): boolean {
  return hasPermission(permissions, 'approvals', APPROVE_PATIENT_BILL_EDIT);
}

/** What this user may see and decide for cancel / refund requests. Admins can do all of it. */
export function getBillApprovalAccess(
  permissions: Permissions | null | undefined,
  isAdmin: boolean
): BillApprovalAccess {
  const canApproveBillCancel =
    isAdmin || hasPermission(permissions, 'approvals', APPROVE_BILL_CANCEL);
  const canApproveReceiptCancel =
    isAdmin || hasPermission(permissions, 'approvals', APPROVE_RECEIPT_CANCEL);
  const canApproveOverpaymentRefund =
    isAdmin || hasPermission(permissions, 'approvals', APPROVE_OVERPAYMENT_REFUND);
  const canApproveOriginalCopy =
    isAdmin || hasPermission(permissions, 'approvals', APPROVE_ORIGINAL_COPY);
  const canView = isAdmin || hasPermission(permissions, 'approvals', 'view');
  const canEditBills = isAdmin || hasPermission(permissions, 'patient-bills', 'edit');
  const canAttend =
    canView ||
    canApproveBillCancel ||
    canApproveReceiptCancel ||
    canApproveOverpaymentRefund ||
    canApproveOriginalCopy;
  return {
    canOpen: canAttend || canEditBills,
    canAttend,
    canViewAll: canView,
    canApproveBillCancel,
    canApproveReceiptCancel,
    canApproveOverpaymentRefund,
    canApproveOriginalCopy
  };
}

export function canApproveBillApprovalType(
  access: BillApprovalAccess,
  type: string
): boolean {
  if (type === BILL_APPROVAL_TYPE.BILL_CANCEL) return access.canApproveBillCancel;
  if (type === BILL_APPROVAL_TYPE.RECEIPT_CANCEL) return access.canApproveReceiptCancel;
  if (type === BILL_APPROVAL_TYPE.OVERPAYMENT_REFUND) return access.canApproveOverpaymentRefund;
  if (type === BILL_APPROVAL_TYPE.ORIGINAL_COPY) return access.canApproveOriginalCopy;
  return false;
}

export function getResourceFromRoute(route: string): string | null {
  if (ROUTE_TO_RESOURCE[route]) return ROUTE_TO_RESOURCE[route];
  let match: string | null = null;
  let matchLength = -1;
  for (const [mappedRoute, resource] of Object.entries(ROUTE_TO_RESOURCE)) {
    if ((route === mappedRoute || route.startsWith(`${mappedRoute}/`)) && mappedRoute.length > matchLength) {
      match = resource;
      matchLength = mappedRoute.length;
    }
  }
  return match;
}

export function canAccessRoute(
  permissions: Permissions | null | undefined,
  route: string
): boolean {
  const path = route.split('?')[0].replace(/\/$/, '') || '/';
  if (path === '/reports' || path.startsWith('/reports/')) {
    return canAccessReportPath(permissions, path);
  }
  if (path === '/approvals' || path.startsWith('/approvals/')) {
    return canOpenApprovals(permissions);
  }
  const resource = getResourceFromRoute(route);
  if (!resource) return true;
  return hasPermission(permissions, resource, 'view');
}
