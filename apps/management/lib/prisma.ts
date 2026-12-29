import 'server-only';
import { PrismaClient } from './generated/prisma-client';

// Management-domain client (tasks + courier) — generated from prisma/schema.prisma into lib/generated.
// Doesn't share @prisma/client with channeling or db-auth. Auth users live in @archmage/db-auth.

const globalForPrisma = globalThis as unknown as { managementPrisma?: PrismaClient };

function createPrismaClient() {
  return new PrismaClient();
}

/**
 * In next dev, HMR can keep an old PrismaClient on globalThis after `prisma generate`
 * adds models (e.g. driverRoute). Recreate if a known courier delegate is missing.
 */
function getPrismaClient() {
  const existing = globalForPrisma.managementPrisma;
  if (existing && typeof (existing as { driverRoute?: unknown }).driverRoute !== 'undefined') {
    return existing;
  }
  const client = createPrismaClient();
  if (process.env.NODE_ENV !== 'production') {
    globalForPrisma.managementPrisma = client;
  }
  return client;
}

export const prisma = getPrismaClient();
