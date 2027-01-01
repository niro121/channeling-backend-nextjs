import 'server-only';
import { z } from 'zod';
import { courierPrisma, DriverStatus, RideStatus, RideStopStatus } from '@/lib/courier-prisma';
import { distanceMeters } from '@/lib/courier/geo';

const OBJECT_ID = /^[a-f0-9]{24}$/i;

const collectSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().positive().max(5000).optional().nullable(),
  recordedAt: z.string().datetime().optional().nullable(),
  /** Driver acknowledged they are outside the geofence and still want to collect. */
  forceOutsideRadius: z.boolean().optional()
});

export type CollectInput = z.infer<typeof collectSchema>;

const rideDetailInclude = {
  route: { select: { id: true, name: true, code: true } },
  vehicle: { select: { id: true, plateNo: true, label: true, type: true } },
  stops: {
    orderBy: { sequence: 'asc' as const },
    include: {
      center: {
        select: {
          id: true,
          name: true,
          code: true,
          address: true,
          lat: true,
          lng: true,
          radiusMeters: true
        }
      }
    }
  }
};

function mapRide(ride: Awaited<ReturnType<typeof getRideForDriverInternal>>) {
  if (!ride) return null;
  return {
    id: ride.id,
    code: ride.code,
    status: ride.status,
    scheduledAt: ride.scheduledAt?.toISOString() ?? null,
    startedAt: ride.startedAt?.toISOString() ?? null,
    completedAt: ride.completedAt?.toISOString() ?? null,
    route: ride.route,
    vehicle: ride.vehicle,
    stops: ride.stops.map((s) => ({
      id: s.id,
      sequence: s.sequence,
      status: s.status,
      collectedAt: s.collectedAt?.toISOString() ?? null,
      collectedLat: s.collectedLat,
      collectedLng: s.collectedLng,
      collectedAccuracy: s.collectedAccuracy,
      skippedAt: s.skippedAt?.toISOString() ?? null,
      center: s.center
    }))
  };
}

async function getRideForDriverInternal(rideId: string, driverId: string) {
  return courierPrisma.ride.findFirst({
    where: { id: rideId, driverId },
    include: rideDetailInclude
  });
}

export async function listDriverRides(driverId: string, opts?: { status?: string }) {
  const where: {
    driverId: string;
    status?: { in: Array<'ASSIGNED' | 'IN_PROGRESS'> } | 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELED';
  } = { driverId };

  if (opts?.status === 'active' || !opts?.status) {
    where.status = { in: [RideStatus.ASSIGNED, RideStatus.IN_PROGRESS] };
  } else if (
    opts.status === RideStatus.ASSIGNED ||
    opts.status === RideStatus.IN_PROGRESS ||
    opts.status === RideStatus.COMPLETED ||
    opts.status === RideStatus.CANCELED
  ) {
    where.status = opts.status;
  }

  const rides = await courierPrisma.ride.findMany({
    where,
    include: rideDetailInclude,
    orderBy: [{ scheduledAt: 'asc' }, { createdAt: 'desc' }]
  });

  return rides.map((r) => mapRide(r)!);
}

export async function getDriverRide(driverId: string, rideId: string) {
  if (!OBJECT_ID.test(rideId)) {
    return { success: false as const, status: 400, error: 'Invalid ride id' };
  }
  const ride = await getRideForDriverInternal(rideId, driverId);
  if (!ride) {
    return { success: false as const, status: 404, error: 'Ride not found' };
  }
  return { success: true as const, ride: mapRide(ride)! };
}

async function findOpenRideForDriver(driverId: string, excludeRideId?: string) {
  return courierPrisma.ride.findFirst({
    where: {
      driverId,
      status: { in: [RideStatus.ASSIGNED, RideStatus.IN_PROGRESS] },
      ...(excludeRideId ? { id: { not: excludeRideId } } : {})
    },
    select: { id: true, code: true, status: true }
  });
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

export async function listDriverAllocatedRoutes(driverId: string) {
  const rows = await courierPrisma.driverRoute.findMany({
    where: {
      driverId,
      route: { active: true }
    },
    include: {
      route: {
        select: {
          id: true,
          name: true,
          code: true,
          active: true,
          stops: {
            orderBy: { sequence: 'asc' },
            include: {
              center: {
                select: {
                  id: true,
                  name: true,
                  code: true,
                  address: true,
                  lat: true,
                  lng: true
                }
              }
            }
          }
        }
      }
    },
    orderBy: { createdAt: 'asc' }
  });

  return rows
    .filter((r) => r.route.active && r.route.stops.length > 0)
    .map((r) => ({
      id: r.route.id,
      name: r.route.name,
      code: r.route.code,
      stopCount: r.route.stops.length,
      stops: r.route.stops.map((s) => ({
        sequence: s.sequence,
        centerId: s.center.id,
        name: s.center.name,
        code: s.center.code,
        address: s.center.address,
        lat: s.center.lat,
        lng: s.center.lng
      }))
    }));
}

export async function getDriverAllocatedRoute(driverId: string, routeId: string) {
  if (!OBJECT_ID.test(routeId)) {
    return { success: false as const, status: 400, error: 'Invalid route id' };
  }
  const allocation = await courierPrisma.driverRoute.findUnique({
    where: { driverId_routeId: { driverId, routeId } }
  });
  if (!allocation) {
    return { success: false as const, status: 404, error: 'Route not allocated' };
  }
  const routes = await listDriverAllocatedRoutes(driverId);
  const route = routes.find((r) => r.id === routeId);
  if (!route) {
    return { success: false as const, status: 404, error: 'Route not found or inactive' };
  }
  return { success: true as const, route };
}

/**
 * Driver self-starts a ride on an allocated route.
 * Creates the ride and moves it straight to IN_PROGRESS.
 * Blocked if the driver already has an ASSIGNED or IN_PROGRESS ride.
 */
export async function createAndStartDriverRide(driverId: string, raw: unknown) {
  const parsed = z
    .object({ routeId: z.string().regex(OBJECT_ID, 'Invalid route id') })
    .safeParse(raw);
  if (!parsed.success) {
    return {
      success: false as const,
      status: 400,
      error: 'Validation failed',
      issues: parsed.error.flatten().fieldErrors
    };
  }

  const { routeId } = parsed.data;
  const driver = await courierPrisma.driver.findUnique({ where: { id: driverId } });
  if (!driver || !driver.active) {
    return { success: false as const, status: 403, error: 'Driver is inactive' };
  }

  const open = await findOpenRideForDriver(driverId);
  if (open) {
    return {
      success: false as const,
      status: 409,
      error: `You already have an open ride (${open.code}). Finish or cancel it first.`,
      code: 'ride_already_open',
      openRideId: open.id
    };
  }

  const allocation = await courierPrisma.driverRoute.findUnique({
    where: { driverId_routeId: { driverId, routeId } }
  });
  if (!allocation) {
    return {
      success: false as const,
      status: 403,
      error: 'This route is not allocated to you.',
      code: 'route_not_allocated'
    };
  }

  const route = await courierPrisma.route.findUnique({
    where: { id: routeId },
    include: { stops: { orderBy: { sequence: 'asc' } } }
  });
  if (!route || !route.active) {
    return { success: false as const, status: 404, error: 'Route not found or inactive' };
  }
  if (route.stops.length === 0) {
    return { success: false as const, status: 422, error: 'That route has no stops' };
  }

  const now = new Date();
  const code = await nextRideCode();

  const rideId = await courierPrisma.$transaction(async (tx) => {
    const stillOpen = await tx.ride.findFirst({
      where: {
        driverId,
        status: { in: [RideStatus.ASSIGNED, RideStatus.IN_PROGRESS] }
      },
      select: { id: true }
    });
    if (stillOpen) {
      throw new Error('RIDE_ALREADY_OPEN');
    }

    const ride = await tx.ride.create({
      data: {
        routeId: route.id,
        driverId,
        vehicleId: driver.vehicleId || undefined,
        code,
        status: RideStatus.IN_PROGRESS,
        scheduledAt: now,
        startedAt: now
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

    await tx.driver.update({
      where: { id: driverId },
      data: { status: DriverStatus.ON_TRIP, lastSeenAt: now }
    });

    return ride.id;
  }).catch((e: unknown) => {
    if (e instanceof Error && e.message === 'RIDE_ALREADY_OPEN') {
      return null;
    }
    throw e;
  });

  if (!rideId) {
    return {
      success: false as const,
      status: 409,
      error: 'You already have an open ride. Finish or cancel it first.',
      code: 'ride_already_open'
    };
  }

  const refreshed = await getRideForDriverInternal(rideId, driverId);
  return { success: true as const, ride: mapRide(refreshed)! };
}

export async function startDriverRide(driverId: string, rideId: string) {
  if (!OBJECT_ID.test(rideId)) {
    return { success: false as const, status: 400, error: 'Invalid ride id' };
  }
  const ride = await getRideForDriverInternal(rideId, driverId);
  if (!ride) {
    return { success: false as const, status: 404, error: 'Ride not found' };
  }
  if (ride.status === RideStatus.IN_PROGRESS) {
    return { success: true as const, ride: mapRide(ride)! };
  }
  if (ride.status !== RideStatus.ASSIGNED) {
    return {
      success: false as const,
      status: 409,
      error: `Cannot start a ride with status ${ride.status}`
    };
  }

  const otherOpen = await findOpenRideForDriver(driverId, rideId);
  if (otherOpen) {
    return {
      success: false as const,
      status: 409,
      error: `You already have an open ride (${otherOpen.code}). Finish or cancel it first.`,
      code: 'ride_already_open',
      openRideId: otherOpen.id
    };
  }

  const [updated] = await courierPrisma.$transaction([
    courierPrisma.ride.update({
      where: { id: rideId },
      data: { status: RideStatus.IN_PROGRESS, startedAt: new Date() },
      include: rideDetailInclude
    }),
    courierPrisma.driver.update({
      where: { id: driverId },
      data: { status: DriverStatus.ON_TRIP, lastSeenAt: new Date() }
    })
  ]);

  return { success: true as const, ride: mapRide(updated)! };
}

export async function collectDriverRideStop(
  driverId: string,
  rideId: string,
  stopId: string,
  raw: unknown
) {
  if (!OBJECT_ID.test(rideId) || !OBJECT_ID.test(stopId)) {
    return { success: false as const, status: 400, error: 'Invalid ride or stop id' };
  }

  const parsed = collectSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      success: false as const,
      status: 400,
      error: 'Validation failed',
      issues: parsed.error.flatten().fieldErrors
    };
  }

  const data = parsed.data;
  if (data.accuracy != null && data.accuracy > 100) {
    return {
      success: false as const,
      status: 422,
      error: 'GPS accuracy is too low. Move to an open area and try again.',
      code: 'accuracy_too_low'
    };
  }

  const ride = await getRideForDriverInternal(rideId, driverId);
  if (!ride) {
    return { success: false as const, status: 404, error: 'Ride not found' };
  }
  if (ride.status !== RideStatus.IN_PROGRESS) {
    return {
      success: false as const,
      status: 409,
      error: 'Ride must be in progress. Start the route first.',
      code: 'ride_not_in_progress'
    };
  }

  const stop = ride.stops.find((s) => s.id === stopId);
  if (!stop) {
    return { success: false as const, status: 404, error: 'Stop not found on this ride' };
  }

  if (stop.status === RideStopStatus.COLLECTED) {
    return { success: true as const, ride: mapRide(ride)!, alreadyCollected: true };
  }
  if (stop.status === RideStopStatus.SKIPPED) {
    return {
      success: false as const,
      status: 409,
      error: 'This stop was skipped and cannot be collected.',
      code: 'stop_skipped'
    };
  }

  const meters = distanceMeters(
    { lat: stop.center.lat, lng: stop.center.lng },
    { lat: data.lat, lng: data.lng }
  );
  const radius = stop.center.radiusMeters ?? 50;
  if (meters > radius && !data.forceOutsideRadius) {
    return {
      success: false as const,
      status: 422,
      error: `You are too far from the collection center (${Math.round(meters)}m). Must be within ${radius}m.`,
      code: 'outside_radius',
      distanceMeters: Math.round(meters),
      radiusMeters: radius
    };
  }

  const recordedAt = data.recordedAt ? new Date(data.recordedAt) : new Date();

  await courierPrisma.$transaction([
    courierPrisma.rideStop.update({
      where: { id: stopId },
      data: {
        status: RideStopStatus.COLLECTED,
        collectedAt: recordedAt,
        collectedLat: data.lat,
        collectedLng: data.lng,
        collectedAccuracy: data.accuracy ?? null
      }
    }),
    courierPrisma.driver.update({
      where: { id: driverId },
      data: {
        lastLat: data.lat,
        lastLng: data.lng,
        lastSeenAt: recordedAt
      }
    })
  ]);

  const refreshed = await getRideForDriverInternal(rideId, driverId);
  return { success: true as const, ride: mapRide(refreshed)!, alreadyCollected: false };
}

export async function skipDriverRideStop(driverId: string, rideId: string, stopId: string) {
  if (!OBJECT_ID.test(rideId) || !OBJECT_ID.test(stopId)) {
    return { success: false as const, status: 400, error: 'Invalid ride or stop id' };
  }

  const ride = await getRideForDriverInternal(rideId, driverId);
  if (!ride) {
    return { success: false as const, status: 404, error: 'Ride not found' };
  }
  if (ride.status !== RideStatus.IN_PROGRESS) {
    return {
      success: false as const,
      status: 409,
      error: 'Ride must be in progress to skip a stop.'
    };
  }

  const stop = ride.stops.find((s) => s.id === stopId);
  if (!stop) {
    return { success: false as const, status: 404, error: 'Stop not found on this ride' };
  }
  if (stop.status === RideStopStatus.COLLECTED) {
    return {
      success: false as const,
      status: 409,
      error: 'Cannot skip a collected stop.'
    };
  }
  if (stop.status === RideStopStatus.SKIPPED) {
    return { success: true as const, ride: mapRide(ride)! };
  }

  await courierPrisma.rideStop.update({
    where: { id: stopId },
    data: { status: RideStopStatus.SKIPPED, skippedAt: new Date() }
  });

  const refreshed = await getRideForDriverInternal(rideId, driverId);
  return { success: true as const, ride: mapRide(refreshed)! };
}

export async function completeDriverRide(driverId: string, rideId: string) {
  if (!OBJECT_ID.test(rideId)) {
    return { success: false as const, status: 400, error: 'Invalid ride id' };
  }

  const ride = await getRideForDriverInternal(rideId, driverId);
  if (!ride) {
    return { success: false as const, status: 404, error: 'Ride not found' };
  }
  if (ride.status === RideStatus.COMPLETED) {
    return { success: true as const, ride: mapRide(ride)! };
  }
  if (ride.status !== RideStatus.IN_PROGRESS) {
    return {
      success: false as const,
      status: 409,
      error: 'Ride must be in progress to finish.'
    };
  }

  const pending = ride.stops.filter((s) => s.status === RideStopStatus.PENDING);
  if (pending.length > 0) {
    return {
      success: false as const,
      status: 422,
      error: `${pending.length} stop(s) still pending. Collect or skip them before finishing.`,
      code: 'stops_pending',
      pendingStopIds: pending.map((s) => s.id)
    };
  }

  const [updated] = await courierPrisma.$transaction([
    courierPrisma.ride.update({
      where: { id: rideId },
      data: { status: RideStatus.COMPLETED, completedAt: new Date() },
      include: rideDetailInclude
    }),
    courierPrisma.driver.update({
      where: { id: driverId },
      data: { status: DriverStatus.ONLINE, lastSeenAt: new Date() }
    })
  ]);

  return { success: true as const, ride: mapRide(updated)! };
}

export async function cancelDriverRide(driverId: string, rideId: string) {
  if (!OBJECT_ID.test(rideId)) {
    return { success: false as const, status: 400, error: 'Invalid ride id' };
  }

  const ride = await getRideForDriverInternal(rideId, driverId);
  if (!ride) {
    return { success: false as const, status: 404, error: 'Ride not found' };
  }
  if (ride.status === RideStatus.CANCELED) {
    return { success: true as const, ride: mapRide(ride)! };
  }
  if (ride.status === RideStatus.COMPLETED) {
    return {
      success: false as const,
      status: 409,
      error: 'Completed rides cannot be canceled.'
    };
  }
  if (ride.status !== RideStatus.ASSIGNED && ride.status !== RideStatus.IN_PROGRESS) {
    return {
      success: false as const,
      status: 409,
      error: `Cannot cancel a ride with status ${ride.status}`
    };
  }

  const [updated] = await courierPrisma.$transaction([
    courierPrisma.ride.update({
      where: { id: rideId },
      data: { status: RideStatus.CANCELED },
      include: rideDetailInclude
    }),
    courierPrisma.driver.update({
      where: { id: driverId },
      data: { status: DriverStatus.ONLINE, lastSeenAt: new Date() }
    })
  ]);

  return { success: true as const, ride: mapRide(updated)! };
}
