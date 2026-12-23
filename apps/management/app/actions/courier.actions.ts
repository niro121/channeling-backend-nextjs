'use server';

import { revalidatePath } from 'next/cache';
import { getManagementAccess } from '@/lib/management-access';
import { requirePermission } from '@/lib/server-permissions';
import { isCourierConfigured } from '@/lib/courier/config';
import {
  COURIER_CENTERS_RESOURCE,
  COURIER_DRIVERS_RESOURCE,
  COURIER_RIDES_RESOURCE,
  COURIER_ROUTES_RESOURCE
} from '@/lib/courier/management-user-group-scope';
import { geocodeAddress } from '@/lib/courier/geocode.service';
import * as centers from '@/lib/courier/centers.service';
import * as routes from '@/lib/courier/routes.service';
import * as drivers from '@/lib/courier/drivers.service';
import * as rides from '@/lib/courier/rides.service';
import type { RideStatus } from '@/lib/courier-prisma';

type Ok<T> = { success: true; data: T };
type Fail = { success: false; message: string };
type Result<T> = Ok<T> | Fail;
type IssuesFail = {
  success: false;
  message?: string;
  error?: { message: string; issues?: Record<string, string[] | undefined> };
};

async function gate(): Promise<Fail | null> {
  if ((await getManagementAccess()) !== 'allowed') {
    return { success: false, message: 'Not allowed.' };
  }
  if (!isCourierConfigured()) {
    return {
      success: false,
      message: 'Courier is not configured. Set MANAGEMENT_DATABASE_URL in the management app env.'
    };
  }
  return null;
}

/** Management app access + courier configured + Channeling resource action. */
async function gateDrivers(action: 'view' | 'add' | 'edit' | 'delete'): Promise<Fail | null> {
  const blocked = await gate();
  if (blocked) return blocked;
  try {
    await requirePermission(COURIER_DRIVERS_RESOURCE, action);
    return null;
  } catch {
    return { success: false, message: `Access denied: You don't have permission to ${action} drivers.` };
  }
}

async function gateCenters(action: 'view' | 'add' | 'edit' | 'delete'): Promise<Fail | null> {
  const blocked = await gate();
  if (blocked) return blocked;
  try {
    await requirePermission(COURIER_CENTERS_RESOURCE, action);
    return null;
  } catch {
    return { success: false, message: `Access denied: You don't have permission to ${action} centers.` };
  }
}

async function gateRoutes(action: 'view' | 'add' | 'edit' | 'delete'): Promise<Fail | null> {
  const blocked = await gate();
  if (blocked) return blocked;
  try {
    await requirePermission(COURIER_ROUTES_RESOURCE, action);
    return null;
  } catch {
    return { success: false, message: `Access denied: You don't have permission to ${action} routes.` };
  }
}

async function gateRides(action: 'view' | 'add' | 'edit' | 'delete'): Promise<Fail | null> {
  const blocked = await gate();
  if (blocked) return blocked;
  try {
    await requirePermission(COURIER_RIDES_RESOURCE, action);
    return null;
  } catch {
    return { success: false, message: `Access denied: You don't have permission to ${action} rides.` };
  }
}

function fail(error: unknown): Fail {
  const message = error instanceof Error && error.message.trim() ? error.message : 'Something went wrong.';
  return { success: false, message };
}

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/** Active/all centers for route builder (unpaginated). */
export async function listCentersAction(activeOnly = false): Promise<Result<Awaited<ReturnType<typeof centers.listCenters>>>> {
  const base = await gate();
  if (base) return base;
  try {
    await requirePermission(COURIER_CENTERS_RESOURCE, 'view');
  } catch {
    try {
      await requirePermission(COURIER_ROUTES_RESOURCE, 'view');
    } catch {
      return {
        success: false,
        message: "Access denied: You don't have permission to view centers."
      };
    }
  }
  try {
    return { success: true, data: await centers.listCenters({ activeOnly }) };
  } catch (e) {
    console.error('[courier listCenters]', e);
    return fail(e);
  }
}

export async function getAllCenters(params: {
  page?: string;
  limit?: string;
  keyword?: string;
  active?: string;
}): Promise<{
  success: boolean;
  message?: string;
  data: Awaited<ReturnType<typeof centers.listCentersPaginated>>['data'];
  totalRecords: number;
}> {
  const blocked = await gateCenters('view');
  if (blocked) {
    return { success: false, message: blocked.message, data: [], totalRecords: 0 };
  }
  try {
    const active =
      params.active === 'true' || params.active === 'false' || params.active === 'all'
        ? params.active
        : 'all';
    const response = await centers.listCentersPaginated({
      page: params.page ? parseInt(params.page, 10) : 0,
      limit: params.limit ? parseInt(params.limit, 10) : 10,
      keyword: params.keyword ?? '',
      active
    });
    return {
      success: true,
      data: response.data,
      totalRecords: response.totalRecords
    };
  } catch (e) {
    console.error('[courier getAllCenters]', e);
    return {
      success: false,
      message: e instanceof Error ? e.message : 'Error getting centers',
      data: [],
      totalRecords: 0
    };
  }
}

export async function getCenterAction(id: string): Promise<Result<NonNullable<Awaited<ReturnType<typeof centers.getCenter>>>>> {
  const blocked = await gateCenters('view');
  if (blocked) return blocked;
  if (!OBJECT_ID.test(id)) return { success: false, message: 'Invalid center.' };
  try {
    const row = await centers.getCenter(id);
    if (!row) return { success: false, message: 'Center not found.' };
    return { success: true, data: row };
  } catch (e) {
    return fail(e);
  }
}

export async function createCenterAction(
  input: centers.CenterFormValues
): Promise<Ok<{ id: string }> | IssuesFail> {
  const blocked = await gateCenters('add');
  if (blocked) return { success: false, message: blocked.message, error: { message: blocked.message } };
  try {
    const result = await centers.createCenter(input);
    if (!result.success) {
      return {
        success: false,
        message: result.error.message,
        error: result.error
      };
    }
    revalidatePath('/centers');
    revalidatePath('/courier/routes');
    return { success: true, data: { id: result.data.id } };
  } catch (e) {
    console.error('[courier createCenter]', e);
    const message = e instanceof Error ? e.message : 'Something went wrong.';
    return { success: false, message, error: { message } };
  }
}

export async function updateCenterAction(
  id: string,
  input: centers.CenterFormValues
): Promise<Ok<{ id: string }> | IssuesFail> {
  const blocked = await gateCenters('edit');
  if (blocked) return { success: false, message: blocked.message, error: { message: blocked.message } };
  if (!OBJECT_ID.test(id)) {
    return { success: false, message: 'Invalid center.', error: { message: 'Invalid center.' } };
  }
  try {
    const result = await centers.updateCenter(id, input);
    if (!result.success) {
      return {
        success: false,
        message: result.error.message,
        error: result.error
      };
    }
    revalidatePath('/centers');
    revalidatePath('/courier/routes');
    revalidatePath(`/centers/${id}/edit`);
    return { success: true, data: { id: result.data.id } };
  } catch (e) {
    console.error('[courier updateCenter]', e);
    const message = e instanceof Error ? e.message : 'Something went wrong.';
    return { success: false, message, error: { message } };
  }
}

export async function checkCenterHasLinkedRecords(
  id: string
): Promise<Result<{ hasLinkedRecords: boolean; routeStops: number; rideStops: number }>> {
  const blocked = await gateCenters('delete');
  if (blocked) return blocked;
  if (!OBJECT_ID.test(id)) return { success: false, message: 'Invalid center.' };
  try {
    const counts = await centers.getCenterLinkCounts(id);
    if (!counts) return { success: false, message: 'Center not found.' };
    return {
      success: true,
      data: {
        hasLinkedRecords: counts.routeStops > 0 || counts.rideStops > 0,
        routeStops: counts.routeStops,
        rideStops: counts.rideStops
      }
    };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteCenterAction(id: string): Promise<Result<{ id: string }>> {
  const blocked = await gateCenters('delete');
  if (blocked) return blocked;
  if (!OBJECT_ID.test(id)) return { success: false, message: 'Invalid center.' };
  try {
    const row = await centers.deleteCenter(id);
    revalidatePath('/centers');
    revalidatePath('/courier/routes');
    return { success: true, data: { id: row.id } };
  } catch (e) {
    return fail(e);
  }
}

/** Bulk hard-delete (used as CustomDataTable deleteServerAction). */
export async function bulkDeleteCentersAction(ids: string[]): Promise<boolean> {
  const blocked = await gateCenters('delete');
  if (blocked) throw new Error(blocked.message);
  try {
    await centers.bulkDeleteCenters(ids);
    revalidatePath('/centers');
    revalidatePath('/courier/routes');
    return true;
  } catch (e) {
    console.error('[courier bulkDeleteCenters]', e);
    throw e;
  }
}

/** Geocode an address for the center map pin (Google Geocoding API). */
export async function geocodeAddressAction(
  address: string
): Promise<Result<{ lat: number; lng: number; displayName: string }>> {
  const base = await gate();
  if (base) return base;
  try {
    await requirePermission(COURIER_CENTERS_RESOURCE, 'add');
  } catch {
    try {
      await requirePermission(COURIER_CENTERS_RESOURCE, 'edit');
    } catch {
      return {
        success: false,
        message: "Access denied: You don't have permission to geocode for centers."
      };
    }
  }
  try {
    const hit = await geocodeAddress(address);
    if (!hit) {
      return { success: false, message: 'No location found for that address. Try a fuller address.' };
    }
    return { success: true, data: hit };
  } catch (e) {
    console.error('[courier geocodeAddress]', e);
    return fail(e);
  }
}

/** Routes for ride assignment / pickers (unpaginated). */
export async function listRoutesAction(activeOnly = false): Promise<Result<Awaited<ReturnType<typeof routes.listRoutes>>>> {
  const base = await gate();
  if (base) return base;
  try {
    await requirePermission(COURIER_ROUTES_RESOURCE, 'view');
  } catch {
    try {
      await requirePermission(COURIER_RIDES_RESOURCE, 'view');
    } catch {
      return {
        success: false,
        message: "Access denied: You don't have permission to view routes."
      };
    }
  }
  try {
    return { success: true, data: await routes.listRoutes({ activeOnly }) };
  } catch (e) {
    console.error('[courier listRoutes]', e);
    return fail(e);
  }
}

export async function getAllRoutes(params: {
  page?: string;
  limit?: string;
  keyword?: string;
  active?: string;
}): Promise<{
  success: boolean;
  message?: string;
  data: Awaited<ReturnType<typeof routes.listRoutesPaginated>>['data'];
  totalRecords: number;
}> {
  const blocked = await gateRoutes('view');
  if (blocked) {
    return { success: false, message: blocked.message, data: [], totalRecords: 0 };
  }
  try {
    const active =
      params.active === 'true' || params.active === 'false' || params.active === 'all'
        ? params.active
        : 'all';
    const response = await routes.listRoutesPaginated({
      page: params.page ? parseInt(params.page, 10) : 0,
      limit: params.limit ? parseInt(params.limit, 10) : 10,
      keyword: params.keyword ?? '',
      active
    });
    return {
      success: true,
      data: response.data,
      totalRecords: response.totalRecords
    };
  } catch (e) {
    console.error('[courier getAllRoutes]', e);
    return {
      success: false,
      message: e instanceof Error ? e.message : 'Error getting routes',
      data: [],
      totalRecords: 0
    };
  }
}

export async function getRouteAction(id: string): Promise<Result<NonNullable<Awaited<ReturnType<typeof routes.getRoute>>>>> {
  const blocked = await gateRoutes('view');
  if (blocked) return blocked;
  if (!OBJECT_ID.test(id)) return { success: false, message: 'Invalid route.' };
  try {
    const row = await routes.getRoute(id);
    if (!row) return { success: false, message: 'Route not found.' };
    return { success: true, data: row };
  } catch (e) {
    return fail(e);
  }
}

export async function createRouteAction(
  input: routes.RouteFormValues
): Promise<Ok<{ id: string }> | IssuesFail> {
  const blocked = await gateRoutes('add');
  if (blocked) return { success: false, message: blocked.message, error: { message: blocked.message } };
  try {
    const result = await routes.createRoute(input);
    if (!result.success) {
      return {
        success: false,
        message: result.error.message,
        error: result.error
      };
    }
    revalidatePath('/courier/routes');
    revalidatePath('/courier/rides');
    return { success: true, data: { id: result.data.id } };
  } catch (e) {
    console.error('[courier createRoute]', e);
    const message = e instanceof Error ? e.message : 'Something went wrong.';
    return { success: false, message, error: { message } };
  }
}

export async function updateRouteAction(
  id: string,
  input: routes.RouteFormValues
): Promise<Ok<{ id: string }> | IssuesFail> {
  const blocked = await gateRoutes('edit');
  if (blocked) return { success: false, message: blocked.message, error: { message: blocked.message } };
  if (!OBJECT_ID.test(id)) {
    return { success: false, message: 'Invalid route.', error: { message: 'Invalid route.' } };
  }
  try {
    const result = await routes.updateRoute(id, input);
    if (!result.success) {
      return {
        success: false,
        message: result.error.message,
        error: result.error
      };
    }
    revalidatePath('/courier/routes');
    revalidatePath('/courier/rides');
    revalidatePath(`/courier/routes/${id}/edit`);
    return { success: true, data: { id: result.data.id } };
  } catch (e) {
    console.error('[courier updateRoute]', e);
    const message = e instanceof Error ? e.message : 'Something went wrong.';
    return { success: false, message, error: { message } };
  }
}

export async function checkRouteHasLinkedRecords(
  id: string
): Promise<Result<{ hasLinkedRecords: boolean; rides: number; stops: number }>> {
  const blocked = await gateRoutes('delete');
  if (blocked) return blocked;
  if (!OBJECT_ID.test(id)) return { success: false, message: 'Invalid route.' };
  try {
    const counts = await routes.getRouteLinkCounts(id);
    if (!counts) return { success: false, message: 'Route not found.' };
    return {
      success: true,
      data: {
        hasLinkedRecords: counts.rides > 0,
        rides: counts.rides,
        stops: counts.stops
      }
    };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteRouteAction(id: string): Promise<Result<{ id: string }>> {
  const blocked = await gateRoutes('delete');
  if (blocked) return blocked;
  if (!OBJECT_ID.test(id)) return { success: false, message: 'Invalid route.' };
  try {
    const row = await routes.deleteRoute(id);
    revalidatePath('/courier/routes');
    revalidatePath('/courier/rides');
    return { success: true, data: { id: row.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function bulkDeleteRoutesAction(ids: string[]): Promise<boolean> {
  const blocked = await gateRoutes('delete');
  if (blocked) throw new Error(blocked.message);
  try {
    await routes.bulkDeleteRoutes(ids);
    revalidatePath('/courier/routes');
    revalidatePath('/courier/rides');
    return true;
  } catch (e) {
    console.error('[courier bulkDeleteRoutes]', e);
    throw e;
  }
}

/** Unpaginated list for ride assignment / filters. */
export async function listDriversAction(activeOnly = false): Promise<Result<Awaited<ReturnType<typeof drivers.listDrivers>>>> {
  const base = await gate();
  if (base) return base;
  try {
    await requirePermission(COURIER_DRIVERS_RESOURCE, 'view');
  } catch {
    try {
      await requirePermission(COURIER_RIDES_RESOURCE, 'view');
    } catch {
      return {
        success: false,
        message: "Access denied: You don't have permission to view drivers."
      };
    }
  }
  try {
    return { success: true, data: await drivers.listDrivers({ activeOnly }) };
  } catch (e) {
    console.error('[courier listDrivers]', e);
    return fail(e);
  }
}

export async function getAllDrivers(params: {
  page?: string;
  limit?: string;
  keyword?: string;
  active?: string;
}): Promise<{
  success: boolean;
  message?: string;
  data: Awaited<ReturnType<typeof drivers.listDriversPaginated>>['data'];
  totalRecords: number;
}> {
  const blocked = await gateDrivers('view');
  if (blocked) {
    return { success: false, message: blocked.message, data: [], totalRecords: 0 };
  }
  try {
    const active =
      params.active === 'true' || params.active === 'false' || params.active === 'all'
        ? params.active
        : 'all';
    const response = await drivers.listDriversPaginated({
      page: params.page ? parseInt(params.page, 10) : 0,
      limit: params.limit ? parseInt(params.limit, 10) : 10,
      keyword: params.keyword ?? '',
      active
    });
    return {
      success: true,
      data: response.data,
      totalRecords: response.totalRecords
    };
  } catch (e) {
    console.error('[courier getAllDrivers]', e);
    return {
      success: false,
      message: e instanceof Error ? e.message : 'Error getting drivers',
      data: [],
      totalRecords: 0
    };
  }
}

export async function getDriverAction(id: string): Promise<Result<NonNullable<Awaited<ReturnType<typeof drivers.getDriver>>>>> {
  const blocked = await gateDrivers('view');
  if (blocked) return blocked;
  if (!OBJECT_ID.test(id)) return { success: false, message: 'Invalid driver.' };
  try {
    const row = await drivers.getDriver(id);
    if (!row) return { success: false, message: 'Driver not found.' };
    return { success: true, data: row };
  } catch (e) {
    return fail(e);
  }
}

export async function listDriverEligibleAuthUsersAction(
  includeAuthUserId?: string | null
): Promise<Result<Awaited<ReturnType<typeof drivers.listDriverEligibleAuthUsers>>>> {
  const blocked = await gateDrivers('view');
  if (blocked) return blocked;
  try {
    const data = await drivers.listDriverEligibleAuthUsers({
      includeAuthUserId: includeAuthUserId ?? null,
      excludeLinked: true
    });
    return { success: true, data };
  } catch (e) {
    console.error('[courier listDriverEligibleAuthUsers]', e);
    return fail(e);
  }
}

export async function createDriverAction(
  input: drivers.DriverFormValues
): Promise<Ok<{ id: string }> | IssuesFail> {
  const blocked = await gateDrivers('add');
  if (blocked) return { success: false, message: blocked.message, error: { message: blocked.message } };
  try {
    const result = await drivers.createDriver(input);
    if (!result.success) {
      return {
        success: false,
        message: result.error.message,
        error: result.error
      };
    }
    revalidatePath('/courier/drivers');
    revalidatePath('/courier/rides');
    return { success: true, data: { id: result.data.id } };
  } catch (e) {
    console.error('[courier createDriver]', e);
    const message = e instanceof Error ? e.message : 'Something went wrong.';
    return { success: false, message, error: { message } };
  }
}

export async function updateDriverAction(
  id: string,
  input: drivers.DriverFormValues
): Promise<Ok<{ id: string }> | IssuesFail> {
  const blocked = await gateDrivers('edit');
  if (blocked) return { success: false, message: blocked.message, error: { message: blocked.message } };
  if (!OBJECT_ID.test(id)) {
    return { success: false, message: 'Invalid driver.', error: { message: 'Invalid driver.' } };
  }
  try {
    const result = await drivers.updateDriver(id, input);
    if (!result.success) {
      return {
        success: false,
        message: result.error.message,
        error: result.error
      };
    }
    revalidatePath('/courier/drivers');
    revalidatePath('/courier/rides');
    revalidatePath(`/courier/drivers/${id}/edit`);
    return { success: true, data: { id: result.data.id } };
  } catch (e) {
    console.error('[courier updateDriver]', e);
    const message = e instanceof Error ? e.message : 'Something went wrong.';
    return { success: false, message, error: { message } };
  }
}

export async function checkDriverHasLinkedRecords(
  id: string
): Promise<Result<{ hasLinkedRecords: boolean; rides: number; shifts: number }>> {
  const blocked = await gateDrivers('delete');
  if (blocked) return blocked;
  if (!OBJECT_ID.test(id)) return { success: false, message: 'Invalid driver.' };
  try {
    const counts = await drivers.getDriverLinkCounts(id);
    if (!counts) return { success: false, message: 'Driver not found.' };
    return {
      success: true,
      data: {
        hasLinkedRecords: counts.rides > 0,
        rides: counts.rides,
        shifts: counts.shifts
      }
    };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteDriverAction(id: string): Promise<Result<{ id: string }>> {
  const blocked = await gateDrivers('delete');
  if (blocked) return blocked;
  if (!OBJECT_ID.test(id)) return { success: false, message: 'Invalid driver.' };
  try {
    const row = await drivers.deleteDriver(id);
    revalidatePath('/courier/drivers');
    revalidatePath('/courier/rides');
    return { success: true, data: { id: row.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function bulkDeleteDriversAction(ids: string[]): Promise<boolean> {
  const blocked = await gateDrivers('delete');
  if (blocked) throw new Error(blocked.message);
  try {
    await drivers.bulkDeleteDrivers(ids);
    revalidatePath('/courier/drivers');
    revalidatePath('/courier/rides');
    return true;
  } catch (e) {
    console.error('[courier bulkDeleteDrivers]', e);
    throw e;
  }
}

export async function listRidesAction(opts?: {
  status?: RideStatus;
  driverId?: string;
}): Promise<Result<Awaited<ReturnType<typeof rides.listRides>>>> {
  const blocked = await gateRides('view');
  if (blocked) return blocked;
  try {
    return { success: true, data: await rides.listRides(opts) };
  } catch (e) {
    console.error('[courier listRides]', e);
    return fail(e);
  }
}

export async function getAllRides(params: {
  page?: string;
  limit?: string;
  keyword?: string;
  status?: string;
  driverId?: string;
}): Promise<{
  success: boolean;
  message?: string;
  data: Awaited<ReturnType<typeof rides.listRidesPaginated>>['data'];
  totalRecords: number;
}> {
  const blocked = await gateRides('view');
  if (blocked) {
    return { success: false, message: blocked.message, data: [], totalRecords: 0 };
  }
  try {
    const status =
      params.status === 'ASSIGNED' ||
      params.status === 'IN_PROGRESS' ||
      params.status === 'COMPLETED' ||
      params.status === 'CANCELED'
        ? params.status
        : 'all';
    const driverId =
      params.driverId && OBJECT_ID.test(params.driverId) ? params.driverId : undefined;
    const response = await rides.listRidesPaginated({
      page: params.page ? parseInt(params.page, 10) : 0,
      limit: params.limit ? parseInt(params.limit, 10) : 10,
      keyword: params.keyword ?? '',
      status,
      driverId
    });
    return {
      success: true,
      data: response.data,
      totalRecords: response.totalRecords
    };
  } catch (e) {
    console.error('[courier getAllRides]', e);
    return {
      success: false,
      message: e instanceof Error ? e.message : 'Error getting rides',
      data: [],
      totalRecords: 0
    };
  }
}

export async function getRideAction(id: string): Promise<Result<NonNullable<Awaited<ReturnType<typeof rides.getRide>>>>> {
  const blocked = await gateRides('view');
  if (blocked) return blocked;
  if (!OBJECT_ID.test(id)) return { success: false, message: 'Invalid ride.' };
  try {
    const row = await rides.getRide(id);
    if (!row) return { success: false, message: 'Ride not found.' };
    return { success: true, data: row };
  } catch (e) {
    return fail(e);
  }
}

export async function createRideAction(
  input: rides.RideAssignFormValues
): Promise<Ok<{ id: string }> | IssuesFail> {
  const blocked = await gateRides('add');
  if (blocked) return { success: false, message: blocked.message, error: { message: blocked.message } };
  try {
    const result = await rides.createRide(input);
    if (!result.success) {
      return {
        success: false,
        message: result.error.message,
        error: result.error
      };
    }
    revalidatePath('/courier/rides');
    return { success: true, data: { id: result.data.id } };
  } catch (e) {
    console.error('[courier createRide]', e);
    const message = e instanceof Error ? e.message : 'Something went wrong.';
    return { success: false, message, error: { message } };
  }
}

export async function cancelRideAction(id: string): Promise<Result<{ id: string }>> {
  const blocked = await gateRides('delete');
  if (blocked) return blocked;
  if (!OBJECT_ID.test(id)) return { success: false, message: 'Invalid ride.' };
  try {
    const row = await rides.cancelRide(id);
    revalidatePath('/courier/rides');
    revalidatePath(`/courier/rides/${id}`);
    return { success: true, data: { id: row.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function reassignRideAction(id: string, driverId: string): Promise<Result<{ id: string }>> {
  const blocked = await gateRides('edit');
  if (blocked) return blocked;
  if (!OBJECT_ID.test(id) || !OBJECT_ID.test(driverId)) {
    return { success: false, message: 'Invalid ride or driver.' };
  }
  try {
    const row = await rides.reassignRide(id, driverId);
    revalidatePath('/courier/rides');
    revalidatePath(`/courier/rides/${id}`);
    return { success: true, data: { id: row.id } };
  } catch (e) {
    return fail(e);
  }
}
