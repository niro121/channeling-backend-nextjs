import 'server-only';
import { z } from 'zod';
import type { Permissions } from '@archmage/shared';
import { authPrisma } from '@archmage/db-auth';
import { courierPrisma, DriverStatus } from '@/lib/courier-prisma';
import { hasPermission } from '@/lib/permissions';
import { isDashboardLoginUserType, userTypes } from '@/lib/roles';
import {
  COURIER_DRIVERS_DRIVE_ACTION,
  COURIER_DRIVERS_RESOURCE
} from '@/lib/courier/management-user-group-scope';

const OBJECT_ID = /^[a-f0-9]{24}$/i;

export const driverSchema = z.object({
  authUserId: z
    .string()
    .trim()
    .regex(OBJECT_ID, 'Select an eligible auth user'),
  displayName: z
    .string()
    .trim()
    .min(1, 'Display name is required')
    .max(150, 'Must be less than 150 characters'),
  licenseNo: z
    .string()
    .trim()
    .max(50, 'Must be less than 50 characters')
    .optional()
    .nullable()
    .transform((v) => {
      const t = (v ?? '').trim();
      return t || null;
    }),
  plateNo: z
    .string()
    .trim()
    .max(30, 'Must be less than 30 characters')
    .optional()
    .nullable()
    .transform((v) => {
      const t = (v ?? '').trim();
      return t ? t.toUpperCase() : null;
    }),
  vehicleLabel: z
    .string()
    .trim()
    .max(100, 'Must be less than 100 characters')
    .optional()
    .nullable()
    .transform((v) => {
      const t = (v ?? '').trim();
      return t || null;
    }),
  vehicleType: z
    .string()
    .trim()
    .max(50, 'Must be less than 50 characters')
    .optional()
    .nullable()
    .transform((v) => {
      const t = (v ?? '').trim();
      return t || null;
    }),
  active: z.boolean().default(true),
  routeIds: z.array(z.string().regex(OBJECT_ID)).optional().default([])
});

export type DriverFormValues = {
  authUserId: string;
  displayName: string;
  licenseNo: string;
  plateNo: string;
  vehicleLabel: string;
  vehicleType: string;
  active: boolean;
  routeIds: string[];
};

export type DriverListQuery = {
  page?: number;
  limit?: number;
  keyword?: string;
  active?: 'all' | 'true' | 'false';
};

export type EligibleAuthUser = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
};

export type AuthUserBrief = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
};

function validationFail(error: z.ZodError) {
  return {
    success: false as const,
    error: {
      message: 'Validation failed',
      issues: error.flatten().fieldErrors as Record<string, string[] | undefined>
    }
  };
}

const driverListInclude = {
  vehicle: true,
  _count: { select: { rides: true } }
};

async function getAuthUsersByIds(ids: string[]): Promise<Map<string, AuthUserBrief>> {
  const unique = [...new Set(ids.filter((id) => OBJECT_ID.test(id)))];
  if (unique.length === 0) return new Map();
  const users = await authPrisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true, email: true, phone: true }
  });
  return new Map(
    users.map((u) => [u.id, { id: u.id, name: u.name, email: u.email, phone: u.phone }])
  );
}

function withAuthUser<T extends { authUserId: string; displayName: string }>(
  row: T,
  authUsers: Map<string, AuthUserBrief>
) {
  const authUser = authUsers.get(row.authUserId) ?? {
    id: row.authUserId,
    name: row.displayName,
    email: '—',
    phone: null as string | null
  };
  return { ...row, authUser };
}

/**
 * Auth users who may be linked as courier drivers — same Channeling pattern as
 * listTaskPeople: active staff whose UserGroup has management-courier-drivers.drive
 * (no UserGroup.app filter; groups are configured in Channeling).
 */
function userHasCourierDrivePrivilege(permissions: Permissions | null): boolean {
  // No admin bypass — only the Channeling privilege counts (unlike listTaskPeople).
  return hasPermission(permissions, COURIER_DRIVERS_RESOURCE, COURIER_DRIVERS_DRIVE_ACTION);
}

export async function listDriverEligibleAuthUsers(opts?: {
  /** Keep this user in the list even if no longer eligible (edit form). */
  includeAuthUserId?: string | null;
  /** Exclude users already linked to another Driver (except includeAuthUserId). */
  excludeLinked?: boolean;
}): Promise<EligibleAuthUser[]> {
  const users = await authPrisma.user.findMany({
    where: { status: 1, userType: { in: [userTypes.admin, userTypes.staff] } },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      userType: true,
      userGroup: { select: { status: true, permissions: true } }
    },
    orderBy: { name: 'asc' }
  });

  let list: EligibleAuthUser[] = users
    .filter((u) => {
      if (!isDashboardLoginUserType(u.userType)) return false;
      if (!u.userGroup || u.userGroup.status !== 1) return false;
      const permissions = (u.userGroup.permissions as Permissions | null) ?? null;
      return userHasCourierDrivePrivilege(permissions);
    })
    .map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phone
    }));

  if (opts?.excludeLinked !== false) {
    const linked = await courierPrisma.driver.findMany({
      select: { authUserId: true }
    });
    const linkedIds = new Set(linked.map((d) => d.authUserId));
    const keep = opts?.includeAuthUserId;
    list = list.filter((u) => !linkedIds.has(u.id) || u.id === keep);
  }

  if (opts?.includeAuthUserId && OBJECT_ID.test(opts.includeAuthUserId)) {
    if (!list.some((u) => u.id === opts.includeAuthUserId)) {
      const extra = await authPrisma.user.findUnique({
        where: { id: opts.includeAuthUserId },
        select: { id: true, name: true, email: true, phone: true }
      });
      if (extra) {
        list = [
          { id: extra.id, name: extra.name, email: extra.email, phone: extra.phone },
          ...list
        ];
      }
    }
  }

  return list;
}

async function isAuthUserEligibleForDriver(authUserId: string): Promise<boolean> {
  if (!OBJECT_ID.test(authUserId)) return false;
  const user = await authPrisma.user.findFirst({
    where: {
      id: authUserId,
      status: 1,
      userType: { in: [userTypes.admin, userTypes.staff] }
    },
    select: {
      userType: true,
      userGroup: { select: { status: true, permissions: true } }
    }
  });
  if (!user || !isDashboardLoginUserType(user.userType)) return false;
  if (!user.userGroup || user.userGroup.status !== 1) return false;
  const permissions = (user.userGroup.permissions as Permissions | null) ?? null;
  return userHasCourierDrivePrivilege(permissions);
}

async function assertEligibleAuthUser(authUserId: string, exceptDriverId?: string) {
  if (!(await isAuthUserEligibleForDriver(authUserId))) {
    return {
      success: false as const,
      error: {
        message: 'Validation failed',
        issues: {
          authUserId: [
            'User is not eligible. In Channeling, grant their UserGroup “Management Courier Drivers → Eligible to be assigned as a courier driver”.'
          ]
        }
      }
    };
  }

  const clash = await courierPrisma.driver.findFirst({
    where: {
      authUserId,
      ...(exceptDriverId ? { id: { not: exceptDriverId } } : {})
    },
    select: { id: true }
  });
  if (clash) {
    return {
      success: false as const,
      error: {
        message: 'Validation failed',
        issues: { authUserId: ['This user is already linked to another driver.'] }
      }
    };
  }

  return { success: true as const };
}

export async function listDrivers(opts?: { activeOnly?: boolean }) {
  const rows = await courierPrisma.driver.findMany({
    where: opts?.activeOnly ? { active: true } : undefined,
    include: driverListInclude,
    orderBy: [{ active: 'desc' }, { displayName: 'asc' }]
  });
  const authUsers = await getAuthUsersByIds(rows.map((r) => r.authUserId));
  return rows.map((r) => withAuthUser(r, authUsers));
}

export async function listDriversPaginated(query: DriverListQuery) {
  const page = Math.max(0, query.page ?? 0);
  const limit = Math.min(100, Math.max(1, query.limit ?? 10));
  const keyword = query.keyword?.trim() ?? '';

  const where: {
    active?: boolean;
    OR?: Array<
      | { displayName: { contains: string; mode: 'insensitive' } }
      | { licenseNo: { contains: string; mode: 'insensitive' } }
      | { vehicle: { plateNo: { contains: string; mode: 'insensitive' } } }
      | { authUserId: { in: string[] } }
    >;
  } = {};

  if (query.active === 'true') where.active = true;
  if (query.active === 'false') where.active = false;

  if (keyword) {
    const authMatches = await authPrisma.user.findMany({
      where: {
        OR: [
          { email: { contains: keyword, mode: 'insensitive' } },
          { name: { contains: keyword, mode: 'insensitive' } },
          { phone: { contains: keyword, mode: 'insensitive' } }
        ]
      },
      select: { id: true },
      take: 100
    });
    where.OR = [
      { displayName: { contains: keyword, mode: 'insensitive' } },
      { licenseNo: { contains: keyword, mode: 'insensitive' } },
      { vehicle: { plateNo: { contains: keyword, mode: 'insensitive' } } },
      ...(authMatches.length ? [{ authUserId: { in: authMatches.map((u) => u.id) } }] : [])
    ];
  }

  const [data, totalRecords] = await Promise.all([
    courierPrisma.driver.findMany({
      where,
      include: driverListInclude,
      orderBy: [{ active: 'desc' }, { displayName: 'asc' }],
      skip: page * limit,
      take: limit
    }),
    courierPrisma.driver.count({ where })
  ]);

  const authUsers = await getAuthUsersByIds(data.map((r) => r.authUserId));
  return {
    success: true as const,
    data: data.map((r) => withAuthUser(r, authUsers)),
    totalRecords
  };
}

export async function getDriver(id: string) {
  const row = await courierPrisma.driver.findUnique({
    where: { id },
    include: {
      vehicle: true,
      allocatedRoutes: { select: { routeId: true } }
    }
  });
  if (!row) return null;
  const authUsers = await getAuthUsersByIds([row.authUserId]);
  const mapped = withAuthUser(row, authUsers);
  return {
    ...mapped,
    routeIds: row.allocatedRoutes.map((a) => a.routeId)
  };
}

async function syncDriverRoutes(driverId: string, routeIds: string[]) {
  const unique = [...new Set(routeIds.filter((id) => OBJECT_ID.test(id)))];
  let filtered: string[] = [];
  if (unique.length > 0) {
    const routes = await courierPrisma.route.findMany({
      where: { id: { in: unique }, active: true },
      select: { id: true }
    });
    const valid = new Set(routes.map((r) => r.id));
    filtered = unique.filter((id) => valid.has(id));
  }

  await courierPrisma.$transaction(async (tx) => {
    await tx.driverRoute.deleteMany({ where: { driverId } });
    if (filtered.length === 0) return;
    await tx.driverRoute.createMany({
      data: filtered.map((routeId) => ({ driverId, routeId }))
    });
  });
}

async function upsertVehicle(plateNo: string | null, label?: string | null, type?: string | null) {
  if (!plateNo) return null;
  return courierPrisma.vehicle.upsert({
    where: { plateNo },
    update: {
      label: label || undefined,
      type: type || undefined
      // Do not force active: true — keep existing vehicle active flag.
    },
    create: {
      plateNo,
      label: label || undefined,
      type: type || undefined,
      active: true
    }
  });
}

export async function createDriver(input: DriverFormValues) {
  const parsed = driverSchema.safeParse(input);
  if (!parsed.success) return validationFail(parsed.error);

  const data = parsed.data;
  const eligibility = await assertEligibleAuthUser(data.authUserId);
  if (!eligibility.success) return eligibility;

  const vehicle = await upsertVehicle(data.plateNo, data.vehicleLabel, data.vehicleType);
  const row = await courierPrisma.driver.create({
    data: {
      authUserId: data.authUserId,
      displayName: data.displayName,
      licenseNo: data.licenseNo || undefined,
      vehicleId: vehicle?.id,
      status: DriverStatus.OFFLINE,
      active: data.active
    },
    include: { vehicle: true }
  });
  await syncDriverRoutes(row.id, data.routeIds ?? []);

  const authUsers = await getAuthUsersByIds([row.authUserId]);
  return {
    success: true as const,
    data: { ...withAuthUser(row, authUsers), routeIds: data.routeIds ?? [] }
  };
}

export async function updateDriver(id: string, input: DriverFormValues) {
  const existing = await courierPrisma.driver.findUnique({ where: { id } });
  if (!existing) {
    return { success: false as const, error: { message: 'Driver not found.' } };
  }

  const parsed = driverSchema.safeParse(input);
  if (!parsed.success) return validationFail(parsed.error);

  const data = parsed.data;
  const eligibility = await assertEligibleAuthUser(data.authUserId, id);
  if (!eligibility.success) return eligibility;

  const vehicle = await upsertVehicle(data.plateNo, data.vehicleLabel, data.vehicleType);
  const row = await courierPrisma.driver.update({
    where: { id },
    data: {
      authUserId: data.authUserId,
      displayName: data.displayName,
      licenseNo: data.licenseNo || undefined,
      vehicleId: vehicle?.id ?? null,
      active: data.active
    },
    include: { vehicle: true }
  });
  await syncDriverRoutes(row.id, data.routeIds ?? []);

  const authUsers = await getAuthUsersByIds([row.authUserId]);
  return {
    success: true as const,
    data: { ...withAuthUser(row, authUsers), routeIds: data.routeIds ?? [] }
  };
}

export async function getDriverLinkCounts(id: string) {
  const row = await courierPrisma.driver.findUnique({
    where: { id },
    select: {
      id: true,
      _count: { select: { rides: true, shifts: true } }
    }
  });
  if (!row) return null;
  return {
    id: row.id,
    rides: row._count.rides,
    shifts: row._count.shifts
  };
}

/** Hard-delete a driver. Blocks if any rides reference it. Leaves Vehicle rows intact. */
export async function deleteDriver(id: string) {
  const existing = await courierPrisma.driver.findUnique({
    where: { id },
    select: { id: true, _count: { select: { rides: true } } }
  });
  if (!existing) throw new Error('Driver not found.');
  if (existing._count.rides > 0) {
    throw new Error(
      `Cannot delete: this driver has ${existing._count.rides} ride(s). Cancel or complete them first.`
    );
  }

  await courierPrisma.$transaction(async (tx) => {
    await tx.driverRoute.deleteMany({ where: { driverId: id } });
    await tx.driverShift.deleteMany({ where: { driverId: id } });
    await tx.driver.delete({ where: { id } });
  });

  return { id };
}

export async function bulkDeleteDrivers(ids: string[]) {
  if (!ids.length) return { count: 0 };
  const unique = [...new Set(ids)];
  const rows = await courierPrisma.driver.findMany({
    where: { id: { in: unique } },
    select: {
      id: true,
      displayName: true,
      _count: { select: { rides: true } }
    }
  });
  const blocked = rows.filter((r) => r._count.rides > 0);
  if (blocked.length > 0) {
    const names = blocked
      .slice(0, 3)
      .map((r) => r.displayName)
      .join(', ');
    throw new Error(
      `Cannot delete ${blocked.length} driver(s) that have rides${names ? ` (${names}${blocked.length > 3 ? '…' : ''})` : ''}.`
    );
  }

  await courierPrisma.$transaction(async (tx) => {
    await tx.driverShift.deleteMany({ where: { driverId: { in: unique } } });
    await tx.driver.deleteMany({ where: { id: { in: unique } } });
  });

  return { count: rows.length };
}
