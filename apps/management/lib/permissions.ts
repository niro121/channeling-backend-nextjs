import { Permissions } from '@archmage/shared';

import {
  COURIER_CENTERS_RESOURCE,
  COURIER_DRIVERS_RESOURCE,
  COURIER_RIDES_RESOURCE,
  COURIER_ROUTES_RESOURCE
} from '@/lib/courier/management-user-group-scope';

/**
 * Route → UserGroup.permissions resource. Unmapped routes are open to anyone who
 * passes the management app gate (admins, or staff with management-app.access).
 */
export const ROUTE_TO_RESOURCE: Record<string, string> = {
  '/courier/drivers': COURIER_DRIVERS_RESOURCE,
  '/courier/routes': COURIER_ROUTES_RESOURCE,
  '/courier/rides': COURIER_RIDES_RESOURCE,
  '/centers': COURIER_CENTERS_RESOURCE
};

export const ROUTE_REQUIRED_ACTION: Partial<Record<string, string>> = {
  '/courier/drivers': 'view',
  '/courier/routes': 'view',
  '/courier/rides': 'view',
  '/centers': 'view'
};

export const METHOD_TO_ACTION: Record<string, 'view' | 'add' | 'edit' | 'delete'> = {
  GET: 'view',
  POST: 'add',
  PUT: 'edit',
  PATCH: 'edit',
  DELETE: 'delete',
};

export function hasPermission(
  permissions: Permissions | null | undefined,
  resource: string,
  action: string
): boolean {
  if (!permissions) return false;
  const resourcePermissions = permissions[resource];
  if (!resourcePermissions) return false;
  return resourcePermissions[action] === true;
}

/** Longest mapped prefix for this path (so `/courier/drivers/add` uses `/courier/drivers`). */
function matchedRoutePrefix(route: string): string | null {
  const path = route.split('?')[0].replace(/\/$/, '') || '/';
  if (ROUTE_TO_RESOURCE[path]) return path;
  let best: string | null = null;
  for (const mappedRoute of Object.keys(ROUTE_TO_RESOURCE)) {
    if (path === mappedRoute || path.startsWith(`${mappedRoute}/`)) {
      if (!best || mappedRoute.length > best.length) best = mappedRoute;
    }
  }
  return best;
}

export function canAccessRoute(
  permissions: Permissions | null | undefined,
  route: string
): boolean {
  const prefix = matchedRoutePrefix(route);
  if (!prefix) return true;
  const resource = ROUTE_TO_RESOURCE[prefix];
  const action = ROUTE_REQUIRED_ACTION[prefix] ?? 'view';
  return hasPermission(permissions, resource, action);
}

export function getResourceFromRoute(route: string): string | null {
  const prefix = matchedRoutePrefix(route);
  return prefix ? ROUTE_TO_RESOURCE[prefix] : null;
}

export function canPerformAction(
  permissions: Permissions | null | undefined,
  resource: string,
  action: string
): boolean {
  return hasPermission(permissions, resource, action);
}
