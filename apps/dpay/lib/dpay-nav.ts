import type { Permissions } from '@archmage/shared';
import { canOpenApprovals, hasPermission } from '@/lib/permissions';
import { canOpenReportsCatalog } from '@/lib/report-privileges';
import { userTypes } from '@/lib/roles';

export type DpayNavLink = {
  href: string;
  label: string;
  resource?: string;
};

export const FINANCE_LINKS: DpayNavLink[] = [
  { href: '/approvals', label: 'Approvals', resource: 'approvals' },
  { href: '/reports', label: 'Reports', resource: 'reports' },
];

export type DpayQuickAction = {
  href: string;
  label: string;
  resource: string;
  action: string;
};

/** Create buttons shown in the sidebar. */
export const QUICK_ACTIONS: DpayQuickAction[] = [
  { href: '/patient-bills/create', label: 'Create Bill', resource: 'patient-bills', action: 'add' },
  { href: '/doctor-payments/make', label: 'Create Doctor Payment', resource: 'doctor-payments', action: 'add' },
];

export function canSeeAction(
  action: DpayQuickAction,
  permissions: Permissions | null | undefined,
  userType?: number | null
): boolean {
  if (userType === userTypes.admin) return true;
  return hasPermission(permissions, action.resource, action.action);
}

export const ADMIN_LINKS: DpayNavLink[] = [
  { href: '/users', label: 'Users', resource: 'users' },
  { href: '/user-groups', label: 'User groups', resource: 'users' },
];

export function canSeeLink(
  link: DpayNavLink,
  permissions: Permissions | null | undefined,
  userType?: number | null
): boolean {
  if (!link.resource) return true;
  if (userType === userTypes.admin) return true;
  if (link.resource === 'reports') return canOpenReportsCatalog(permissions);
  if (link.resource === 'approvals') return canOpenApprovals(permissions);
  return hasPermission(permissions, link.resource, 'view');
}
