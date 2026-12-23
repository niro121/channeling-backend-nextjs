import 'server-only';
import { z } from 'zod';
import { courierPrisma, RideStatus, RideStopStatus } from '@/lib/courier-prisma';

export const rideAssignSchema = z.object({
  routeId: z.string().min(1, 'Route is required'),
  driverId: z.string().min(1, 'Driver is required'),
  vehicleId: z
    .string()
    .optional()
    .nullable()
    .transform((v) => {
      const t = (v ?? '').trim();
      return t || null;
    }),
  scheduledAt: z
    .string()
    .optional()
    .nullable()
    .transform((v) => {
      const t = (v ?? '').trim();
      return t || null;
    }),
  code: z
    .string()
    .trim()
    .max(50)
    .optional()
    .nullable()
    .transform((v) => {
      const t = (v ?? '').trim();
      return t ? t.toUpperCase() : null;
    })
});

export type RideAssignFormValues = {
  routeId: string;
  driverId: string;
  vehicleId: string;
  scheduledAt: string;
  code: string;
};

export type RideListQuery = {
  page?: number;
  limit?: number;
  keyword?: string;
  status?: RideStatus | 'all' | '';
  driverId?: string;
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

function pad(n: number, width = 4) {
  return String(n).padStart(width, '0');
}

async function nextRideCode() {
  const day = new Date();
  const y = day.getFullYear();
  const m = pad(day.getMonth() + 1, 2);
  const d = pad(day.getDate(), 2);
  const prefix = `RIDE-${y}${m}${d}-`;
  const count = await courierPrisma.ride.count({
    where: { code: { startsWith: prefix } }
  });
  return `${prefix}${pad(count + 1)}`;
}

const rideListInclude = {
  route: { select: { id: true, name: true, code: true } },
  driver: { select: { id: true, displayName: true } },
  vehicle: { select: { id: true, plateNo: true, label: true } },
  stops: {
    orderBy: { sequence: 'asc' as const },
    include: { center: { select: { id: true, name: true, code: true } } }
  }
};

export async function listRides(opts?: { status?: RideStatus; driverId?: string }) {
  return courierPrisma.ride.findMany({
    where: {
      ...(opts?.status ? { status: opts.status } : {}),
      ...(opts?.driverId ? { driverId: opts.driverId } : {})
    },
    include: rideListInclude,
    orderBy: [{ scheduledAt: 'desc' }, { createdAt: 'desc' }]
  });
}

export async function listRidesPaginated(query: RideListQuery) {
  const page = Math.max(0, query.page ?? 0);
  const limit = Math.min(100, Math.max(1, query.limit ?? 10));
  const keyword = query.keyword?.trim() ?? '';

  const where: {
    status?: RideStatus;
    driverId?: string;
    OR?: Array<
      | { code: { contains: string; mode: 'insensitive' } }
      | { route: { name: { contains: string; mode: 'insensitive' } } }
      | { driver: { displayName: { contains: string; mode: 'insensitive' } } }
    >;
  } = {};

  if (query.status && query.status !== 'all') {
    where.status = query.status as RideStatus;
  }
  if (query.driverId) where.driverId = query.driverId;

  if (keyword) {
    where.OR = [
      { code: { contains: keyword, mode: 'insensitive' } },
      { route: { name: { contains: keyword, mode: 'insensitive' } } },
      { driver: { displayName: { contains: keyword, mode: 'insensitive' } } }
    ];
  }

  const [data, totalRecords] = await Promise.all([
    courierPrisma.ride.findMany({
      where,
      include: rideListInclude,
      orderBy: [{ scheduledAt: 'desc' }, { createdAt: 'desc' }],
      skip: page * limit,
      take: limit
    }),
    courierPrisma.ride.count({ where })
  ]);

  return { success: true as const, data, totalRecords };
}

export async function getRide(id: string) {
  return courierPrisma.ride.findUnique({
    where: { id },
    include: {
      route: true,
      driver: {
        include: { vehicle: true }
      },
      vehicle: true,
      stops: {
        orderBy: { sequence: 'asc' },
        include: { center: true }
      }
    }
  });
}

export async function createRide(input: RideAssignFormValues) {
  const parsed = rideAssignSchema.safeParse(input);
  if (!parsed.success) return validationFail(parsed.error);

  const data = parsed.data;
  let scheduledAt: Date | null = null;
  if (data.scheduledAt) {
    scheduledAt = new Date(data.scheduledAt);
    if (Number.isNaN(scheduledAt.getTime())) {
      return {
        success: false as const,
        error: { message: 'Validation failed', issues: { scheduledAt: ['Invalid schedule date.'] } }
      };
    }
  }

  const route = await courierPrisma.route.findUnique({
    where: { id: data.routeId },
    include: { stops: { orderBy: { sequence: 'asc' } } }
  });
  if (!route || !route.active) {
    return {
      success: false as const,
      error: { message: 'Validation failed', issues: { routeId: ['Choose an active route.'] } }
    };
  }
  if (route.stops.length === 0) {
    return {
      success: false as const,
      error: { message: 'Validation failed', issues: { routeId: ['That route has no stops.'] } }
    };
  }

  const driver = await courierPrisma.driver.findUnique({ where: { id: data.driverId } });
  if (!driver || !driver.active) {
    return {
      success: false as const,
      error: { message: 'Validation failed', issues: { driverId: ['Choose an active driver.'] } }
    };
  }

  const openRide = await courierPrisma.ride.findFirst({
    where: {
      driverId: driver.id,
      status: { in: [RideStatus.ASSIGNED, RideStatus.IN_PROGRESS] }
    },
    select: { id: true, code: true, status: true }
  });
  if (openRide) {
    return {
      success: false as const,
      error: {
        message: `Driver already has an open ride (${openRide.code}). Finish or cancel it first.`,
        issues: { driverId: ['Driver already has an open ride.'] }
      }
    };
  }

  let vehicleId = data.vehicleId || driver.vehicleId || null;
  if (vehicleId) {
    const vehicle = await courierPrisma.vehicle.findUnique({ where: { id: vehicleId } });
    if (!vehicle || !vehicle.active) {
      return {
        success: false as const,
        error: { message: 'Validation failed', issues: { vehicleId: ['Vehicle is missing or inactive.'] } }
      };
    }
  }

  const code = data.code || (await nextRideCode());
  const clash = await courierPrisma.ride.findFirst({ where: { code } });
  if (clash) {
    return {
      success: false as const,
      error: { message: 'Validation failed', issues: { code: ['Ride code is already used.'] } }
    };
  }

  const row = await courierPrisma.$transaction(async (tx) => {
    const ride = await tx.ride.create({
      data: {
        routeId: route.id,
        driverId: driver.id,
        vehicleId: vehicleId || undefined,
        code,
        status: RideStatus.ASSIGNED,
        scheduledAt: scheduledAt ?? new Date()
      }
    });
    for (const stop of route.stops) {
      await tx.rideStop.create({
        data: {
          rideId: ride.id,
          centerId: stop.centerId,
          sequence: stop.sequence,
          status: RideStopStatus.PENDING
        }
      });
    }
    return tx.ride.findUniqueOrThrow({
      where: { id: ride.id },
      include: {
        route: { select: { id: true, name: true, code: true } },
        driver: { select: { id: true, displayName: true } },
        stops: {
          orderBy: { sequence: 'asc' },
          include: { center: { select: { id: true, name: true } } }
        }
      }
    });
  });

  return { success: true as const, data: row };
}

export async function cancelRide(id: string) {
  const ride = await courierPrisma.ride.findUnique({ where: { id } });
  if (!ride) throw new Error('Ride not found.');
  if (ride.status === RideStatus.COMPLETED) {
    throw new Error('Completed rides cannot be canceled.');
  }
  if (ride.status === RideStatus.CANCELED) {
    throw new Error('Ride is already canceled.');
  }
  // IN_PROGRESS may already have Expo collects — cancel is allowed; UI confirms when collects exist.
  return courierPrisma.ride.update({
    where: { id },
    data: { status: RideStatus.CANCELED }
  });
}

export async function reassignRide(id: string, driverId: string) {
  const ride = await courierPrisma.ride.findUnique({ where: { id } });
  if (!ride) throw new Error('Ride not found.');
  if (ride.status !== RideStatus.ASSIGNED) {
    throw new Error('Only assigned (not started) rides can be reassigned.');
  }
  const driver = await courierPrisma.driver.findUnique({ where: { id: driverId } });
  if (!driver || !driver.active) throw new Error('Choose an active driver.');
  return courierPrisma.ride.update({
    where: { id },
    data: {
      driverId: driver.id,
      vehicleId: driver.vehicleId ?? ride.vehicleId
    },
    include: {
      driver: { select: { id: true, displayName: true } },
      route: { select: { id: true, name: true, code: true } }
    }
  });
}
