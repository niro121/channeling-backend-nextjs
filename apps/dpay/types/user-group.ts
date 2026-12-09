export type {
  PermissionAction,
  ResourcePermissions,
  Permissions,
  UserGroup,
  ResourceWithOptionalActions,
} from '@archmage/shared';

export { PERMISSION_ACTIONS } from '@archmage/shared';

import type { PermissionAction, ResourceWithOptionalActions } from '@archmage/shared';
import { APPROVE_PATIENT_BILL_EDIT } from '@/types/patient-bill-edit-request';
import {
  APPROVE_BILL_CANCEL,
  APPROVE_ORIGINAL_COPY,
  APPROVE_OVERPAYMENT_REFUND,
  APPROVE_RECEIPT_CANCEL
} from '@/types/patient-bill-approval-request';

export type DpayPermissionResource = ResourceWithOptionalActions & {
  group: string;
  actions: readonly PermissionAction[];
};

/** Every permission key stored for a resource: standard actions plus custom ones. */
export function resourceActionIds(resource: DpayPermissionResource): string[] {
  return [...resource.actions, ...(resource.customActions ?? []).map((action) => action.id)];
}

export type PermissionResourceGroup = {
  name: string;
  resources: DpayPermissionResource[];
};

/** Same order as the DPAY sidebar. */
export const RESOURCES: DpayPermissionResource[] = [
  { id: 'patient-bills', name: 'Patient Bills', group: 'Finance', actions: ['view', 'add', 'edit'] },
  { id: 'doctor-payments', name: 'Doctor Payments', group: 'Finance', actions: ['view', 'add'] },
  { id: 'receipts', name: 'Receipts', group: 'Finance', actions: ['view'] },
  { id: 'receipt-manager', name: 'Receipt Manager', group: 'Finance', actions: ['view'] },
  {
    id: 'approvals',
    name: 'Approval Center',
    group: 'Finance',
    actions: ['view'],
    customActions: [
      { id: APPROVE_PATIENT_BILL_EDIT, name: 'Approve Patient Bill Edits' },
      { id: APPROVE_BILL_CANCEL, name: 'Approve Bill Cancellations' },
      { id: APPROVE_RECEIPT_CANCEL, name: 'Approve Payment Cancellations' },
      { id: APPROVE_OVERPAYMENT_REFUND, name: 'Approve Excess Refunds' },
      { id: APPROVE_ORIGINAL_COPY, name: 'Approve Original Copies' }
    ],
  },
  { id: 'reports', name: 'Reports', group: 'Reports', actions: ['view'] },
  {
    id: 'users',
    name: 'Users & User Groups',
    group: 'Administration',
    actions: ['view', 'add', 'edit', 'delete'],
  },
];

export function groupPermissionResources(
  resources: DpayPermissionResource[] = RESOURCES
): PermissionResourceGroup[] {
  const groups: PermissionResourceGroup[] = [];
  for (const resource of resources) {
    const last = groups[groups.length - 1];
    if (last && last.name === resource.group) last.resources.push(resource);
    else groups.push({ name: resource.group, resources: [resource] });
  }
  return groups;
}
