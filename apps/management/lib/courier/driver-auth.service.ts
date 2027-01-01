import 'server-only';
import * as argon2 from 'argon2';
import type { Permissions } from '@archmage/shared';
import { authPrisma } from '@archmage/db-auth';
import { courierPrisma, DriverStatus } from '@/lib/courier-prisma';
import { issueCourierDriverToken } from '@/lib/courier-driver-auth';
import { hasPermission } from '@/lib/permissions';
import { isDashboardLoginUserType } from '@/lib/roles';
import {
  COURIER_DRIVERS_DRIVE_ACTION,
  COURIER_DRIVERS_RESOURCE
} from '@/lib/courier/management-user-group-scope';
import { MIN_PASSWORD_LENGTH, PASSWORD_REGEX } from '@/lib/validations/password';

export type DriverAppUserPayload = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
};

export type DriverAppDriverPayload = {
  id: string;
  displayName: string;
  licenseNo: string | null;
  status: string;
  active: boolean;
  lastSeenAt: string | null;
  lastLat: number | null;
  lastLng: number | null;
  vehicle: {
    id: string;
    plateNo: string;
    label: string | null;
    type: string | null;
  } | null;
};

export type DriverAppLoginResult =
  | {
      success: true;
      accessToken: string;
      expiresIn: number;
      tokenType: 'Bearer';
      user: DriverAppUserPayload;
      driver: DriverAppDriverPayload;
    }
  | { success: false; status: number; error: string };

function toDriverPayload(driver: {
  id: string;
  displayName: string;
  licenseNo: string | null;
  status: string;
  active: boolean;
  lastSeenAt: Date | null;
  lastLat: number | null;
  lastLng: number | null;
  vehicle: {
    id: string;
    plateNo: string;
    label: string | null;
    type: string | null;
  } | null;
}): DriverAppDriverPayload {
  return {
    id: driver.id,
    displayName: driver.displayName,
    licenseNo: driver.licenseNo,
    status: driver.status,
    active: driver.active,
    lastSeenAt: driver.lastSeenAt?.toISOString() ?? null,
    lastLat: driver.lastLat,
    lastLng: driver.lastLng,
    vehicle: driver.vehicle
  };
}

function hasDrivePrivilege(permissions: Permissions | null): boolean {
  // No admin bypass — only Channeling UserGroup privilege counts.
  return hasPermission(permissions, COURIER_DRIVERS_RESOURCE, COURIER_DRIVERS_DRIVE_ACTION);
}

/**
 * Expo driver login: Auth DB credentials → linked courier Driver (authUserId) with drive privilege.
 * Identifier may be email or username (same as dashboard / doctor-app).
 */
export async function driverAppLogin(
  identifier: string,
  password: string
): Promise<DriverAppLoginResult> {
  const trimmed = identifier.trim();
  if (!trimmed || !password) {
    return { success: false, status: 400, error: 'Email/username and password required' };
  }

  const user = await authPrisma.user.findFirst({
    where: {
      OR: [
        { email: { equals: trimmed, mode: 'insensitive' } },
        { username: { equals: trimmed, mode: 'insensitive' } }
      ]
    },
    include: { userGroup: { select: { status: true, permissions: true } } }
  });

  if (!user?.password || user.status !== 1) {
    return { success: false, status: 401, error: 'Invalid credentials' };
  }

  if (!isDashboardLoginUserType(user.userType)) {
    return { success: false, status: 401, error: 'Invalid credentials' };
  }

  const valid = await argon2.verify(user.password, password);
  if (!valid) {
    return { success: false, status: 401, error: 'Invalid credentials' };
  }

  // Driver Expo allows the admin-set first password (no mustChangePassword gate).
  // Management / Channeling web login may still require a password change.

  const permissions = (user.userGroup?.permissions as Permissions | null) ?? null;
  if (user.userGroup && user.userGroup.status !== 1) {
    return { success: false, status: 403, error: 'User group is inactive' };
  }
  if (!hasDrivePrivilege(permissions)) {
    return {
      success: false,
      status: 403,
      error:
        'Not eligible as a courier driver. Ask an admin to grant Management Courier Drivers → drive.'
    };
  }

  const driver = await courierPrisma.driver.findUnique({
    where: { authUserId: user.id },
    include: { vehicle: true }
  });

  if (!driver || !driver.active) {
    return {
      success: false,
      status: 403,
      error: 'No active driver profile linked to this account.'
    };
  }

  const { accessToken, expiresIn } = await issueCourierDriverToken({
    authUserId: user.id,
    driverId: driver.id
  });

  return {
    success: true,
    accessToken,
    expiresIn,
    tokenType: 'Bearer',
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone
    },
    driver: toDriverPayload(driver)
  };
}

export async function driverAppGetSession(
  authUserId: string,
  driverId: string
): Promise<
  | { success: true; user: DriverAppUserPayload; driver: DriverAppDriverPayload }
  | { success: false; status: number; error: string }
> {
  const user = await authPrisma.user.findUnique({
    where: { id: authUserId },
    select: { id: true, name: true, email: true, phone: true, status: true }
  });
  if (!user || user.status !== 1) {
    return { success: false, status: 401, error: 'Unauthorized' };
  }

  const driver = await courierPrisma.driver.findFirst({
    where: { id: driverId, authUserId, active: true },
    include: { vehicle: true }
  });
  if (!driver) {
    return { success: false, status: 403, error: 'Driver profile not found' };
  }

  return {
    success: true,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone
    },
    driver: toDriverPayload(driver)
  };
}

/**
 * Update display name (Auth User.name + Driver.displayName). Email cannot be changed.
 */
export async function driverAppUpdateProfile(
  authUserId: string,
  driverId: string,
  input: { name: string }
): Promise<
  | { success: true; user: DriverAppUserPayload; driver: DriverAppDriverPayload }
  | { success: false; status: number; error: string }
> {
  const name = input.name.trim();
  if (name.length < 2) {
    return { success: false, status: 400, error: 'Name must be at least 2 characters' };
  }
  if (name.length > 100) {
    return { success: false, status: 400, error: 'Name is too long' };
  }

  const session = await driverAppGetSession(authUserId, driverId);
  if (!session.success) return session;

  const [user] = await Promise.all([
    authPrisma.user.update({
      where: { id: authUserId },
      data: { name },
      select: { id: true, name: true, email: true, phone: true }
    }),
    courierPrisma.driver.update({
      where: { id: driverId },
      data: { displayName: name }
    })
  ]);

  const driver = await courierPrisma.driver.findUniqueOrThrow({
    where: { id: driverId },
    include: { vehicle: true }
  });

  return {
    success: true,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone
    },
    driver: toDriverPayload(driver)
  };
}

export async function driverAppChangePassword(
  authUserId: string,
  input: { currentPassword: string; newPassword: string; confirmPassword?: string }
): Promise<{ success: true; message: string } | { success: false; status: number; error: string }> {
  const currentPassword = input.currentPassword;
  const newPassword = input.newPassword.trim();
  const confirmPassword =
    typeof input.confirmPassword === 'string' ? input.confirmPassword.trim() : undefined;

  if (!currentPassword || !newPassword) {
    return { success: false, status: 400, error: 'Current and new password are required' };
  }
  if (confirmPassword !== undefined && newPassword !== confirmPassword) {
    return { success: false, status: 400, error: 'New password and confirmation do not match' };
  }
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    return {
      success: false,
      status: 400,
      error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters`
    };
  }
  if (!PASSWORD_REGEX.test(newPassword)) {
    return {
      success: false,
      status: 400,
      error:
        'Password must include uppercase, lowercase, number, and special character, with no spaces'
    };
  }
  if (currentPassword === newPassword) {
    return {
      success: false,
      status: 400,
      error: 'New password must be different from the current password'
    };
  }

  const user = await authPrisma.user.findUnique({
    where: { id: authUserId },
    select: { id: true, password: true, status: true }
  });
  if (!user?.password || user.status !== 1) {
    return { success: false, status: 401, error: 'Unauthorized' };
  }

  const valid = await argon2.verify(user.password, currentPassword);
  if (!valid) {
    return { success: false, status: 400, error: 'Current password is incorrect' };
  }

  const hashedPassword = await argon2.hash(newPassword);
  await authPrisma.user.update({
    where: { id: authUserId },
    data: { password: hashedPassword, mustChangePassword: false }
  });

  return { success: true, message: 'Password updated' };
}

export async function driverAppHeartbeat(
  driverId: string,
  input: { lat?: number; lng?: number; status?: 'ONLINE' | 'OFFLINE' }
): Promise<{ success: true; driver: DriverAppDriverPayload } | { success: false; status: number; error: string }> {
  const existing = await courierPrisma.driver.findFirst({
    where: { id: driverId, active: true }
  });
  if (!existing) {
    return { success: false, status: 404, error: 'Driver not found' };
  }

  const driver = await courierPrisma.driver.update({
    where: { id: driverId },
    data: {
      lastSeenAt: new Date(),
      ...(typeof input.lat === 'number' ? { lastLat: input.lat } : {}),
      ...(typeof input.lng === 'number' ? { lastLng: input.lng } : {}),
      ...(input.status === 'ONLINE'
        ? { status: DriverStatus.ONLINE }
        : input.status === 'OFFLINE'
          ? { status: DriverStatus.OFFLINE }
          : {})
    },
    include: { vehicle: true }
  });

  return { success: true, driver: toDriverPayload(driver) };
}
