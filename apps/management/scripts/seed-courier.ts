/**
 * Seed courier collections in MANAGEMENT_DATABASE_URL.
 * Run: npm run db:courier:seed -w @archmage/management
 *
 * Drivers link to Auth DB users (authUserId). Set SEED_DRIVER_AUTH_USER_ID to a real
 * Auth User.id, or the seed uses a placeholder ObjectId for local ride demos only.
 */
import {
  PrismaClient,
  DriverStatus,
  RideStatus,
  RideStopStatus,
  Role
} from '../lib/generated/prisma-client';

const prisma = new PrismaClient();

/** 24-char hex placeholder when SEED_DRIVER_AUTH_USER_ID is unset. */
const PLACEHOLDER_AUTH_USER_ID = 'aaaaaaaaaaaaaaaaaaaaaaaa';

async function main() {
  const adminPasswordHash = 'seed-only-not-for-login';
  const admin = await prisma.user.upsert({
    where: { email: 'admin@courier.local' },
    update: {
      passwordHash: adminPasswordHash,
      role: Role.ADMIN,
      active: true
    },
    create: {
      email: 'admin@courier.local',
      passwordHash: adminPasswordHash,
      role: Role.ADMIN,
      active: true
    }
  });

  const vehicle = await prisma.vehicle.upsert({
    where: { plateNo: 'CAB-1001' },
    update: { active: true, label: 'Demo Bike', type: 'bike' },
    create: {
      plateNo: 'CAB-1001',
      label: 'Demo Bike',
      type: 'bike',
      active: true
    }
  });

  const authUserId =
    process.env.SEED_DRIVER_AUTH_USER_ID?.trim() &&
    /^[a-f0-9]{24}$/i.test(process.env.SEED_DRIVER_AUTH_USER_ID.trim())
      ? process.env.SEED_DRIVER_AUTH_USER_ID.trim()
      : PLACEHOLDER_AUTH_USER_ID;

  const driver = await prisma.driver.upsert({
    where: { authUserId },
    update: {
      displayName: 'Demo Driver',
      vehicleId: vehicle.id,
      status: DriverStatus.OFFLINE,
      active: true,
      licenseNo: 'B1234567'
    },
    create: {
      authUserId,
      vehicleId: vehicle.id,
      displayName: 'Demo Driver',
      licenseNo: 'B1234567',
      status: DriverStatus.OFFLINE,
      active: true
    }
  });

  const centerDefs = [
    {
      code: 'CC-COL-01',
      name: 'Colombo Fort Center',
      address: 'Fort, Colombo',
      lat: 6.9344,
      lng: 79.8428
    },
    {
      code: 'CC-COL-02',
      name: 'Borella Center',
      address: 'Borella, Colombo',
      lat: 6.9147,
      lng: 79.8772
    },
    {
      code: 'CC-COL-03',
      name: 'Nugegoda Center',
      address: 'Nugegoda',
      lat: 6.8649,
      lng: 79.8997
    }
  ] as const;

  const centers = [];
  for (const def of centerDefs) {
    const center = await prisma.collectionCenter.upsert({
      where: { code: def.code },
      update: {
        name: def.name,
        address: def.address,
        lat: def.lat,
        lng: def.lng,
        radiusMeters: 50,
        active: true
      },
      create: {
        ...def,
        radiusMeters: 50,
        active: true
      }
    });
    centers.push(center);
  }

  const route = await prisma.route.upsert({
    where: { code: 'RT-COL-DEMO' },
    update: { name: 'Colombo Demo Route', active: true },
    create: {
      name: 'Colombo Demo Route',
      code: 'RT-COL-DEMO',
      active: true
    }
  });

  await prisma.routeStop.deleteMany({ where: { routeId: route.id } });
  for (let i = 0; i < centers.length; i++) {
    await prisma.routeStop.create({
      data: {
        routeId: route.id,
        centerId: centers[i].id,
        sequence: i + 1
      }
    });
  }

  const existingRide = await prisma.ride.findFirst({
    where: { code: 'RIDE-DEMO-001' }
  });

  if (!existingRide) {
    const ride = await prisma.ride.create({
      data: {
        code: 'RIDE-DEMO-001',
        routeId: route.id,
        driverId: driver.id,
        vehicleId: vehicle.id,
        status: RideStatus.ASSIGNED,
        scheduledAt: new Date()
      }
    });

    for (let i = 0; i < centers.length; i++) {
      await prisma.rideStop.create({
        data: {
          rideId: ride.id,
          centerId: centers[i].id,
          sequence: i + 1,
          status: RideStopStatus.PENDING
        }
      });
    }
  }

  console.log('Courier seed complete (MANAGEMENT_DATABASE_URL).');
  console.log(`  Legacy local admin user id: ${admin.id} (not used for Expo login)`);
  console.log(`  Driver authUserId: ${authUserId} → driver ${driver.id}`);
  if (authUserId === PLACEHOLDER_AUTH_USER_ID) {
    console.log(
      '  Tip: set SEED_DRIVER_AUTH_USER_ID to a real Auth User.id, and grant management-courier-drivers.drive on their management UserGroup.'
    );
  }
  console.log(`  Route:  RT-COL-DEMO with ${centers.length} centers`);
  console.log('  Ride:   RIDE-DEMO-001 assigned to demo driver');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
