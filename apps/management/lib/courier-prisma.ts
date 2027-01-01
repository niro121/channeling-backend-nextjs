import 'server-only';

/**
 * Courier uses the same Prisma client / MANAGEMENT_DATABASE_URL as tasks.
 * Re-exported here so courier services keep a stable import path.
 */
export { prisma as courierPrisma } from './prisma';
export { PrismaClient } from './generated/prisma-client';
export type {
  User,
  Session,
  Driver,
  DriverRoute,
  Vehicle,
  DriverShift,
  CollectionCenter,
  Route,
  RouteStop,
  Ride,
  RideStop
} from './generated/prisma-client';
export {
  Role,
  DriverStatus,
  RideStatus,
  RideStopStatus
} from './generated/prisma-client';
