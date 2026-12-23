import 'server-only';
import { z } from 'zod';
import { courierPrisma } from '@/lib/courier-prisma';

export const centerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(150, 'Must be less than 150 characters'),
  code: z
    .string()
    .trim()
    .max(50, 'Must be less than 50 characters')
    .optional()
    .nullable()
    .transform((v) => {
      const t = (v ?? '').trim();
      return t ? t.toUpperCase() : null;
    }),
  address: z
    .string()
    .trim()
    .max(300, 'Must be less than 300 characters')
    .optional()
    .nullable()
    .transform((v) => {
      const t = (v ?? '').trim();
      return t || null;
    }),
  lat: z.coerce.number().min(-90, 'Latitude must be between -90 and 90').max(90, 'Latitude must be between -90 and 90'),
  lng: z.coerce
    .number()
    .min(-180, 'Longitude must be between -180 and 180')
    .max(180, 'Longitude must be between -180 and 180'),
  radiusMeters: z.coerce
    .number()
    .int('Radius must be a whole number')
    .min(10, 'Radius must be at least 10 meters')
    .max(5000, 'Radius must be at most 5000 meters')
    .default(50),
  active: z.boolean().default(true)
});

export type CenterFormValues = {
  name: string;
  code: string;
  address: string;
  lat: string | number;
  lng: string | number;
  radiusMeters: string | number;
  active: boolean;
};

export type CenterListQuery = {
  page?: number;
  limit?: number;
  keyword?: string;
  active?: 'all' | 'true' | 'false';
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

/** Still used by route builder (active centers only). */
export async function listCenters(opts?: { activeOnly?: boolean }) {
  return courierPrisma.collectionCenter.findMany({
    where: opts?.activeOnly ? { active: true } : undefined,
    orderBy: [{ active: 'desc' }, { name: 'asc' }]
  });
}

export async function listCentersPaginated(query: CenterListQuery) {
  const page = Math.max(0, query.page ?? 0);
  const limit = Math.min(100, Math.max(1, query.limit ?? 10));
  const keyword = query.keyword?.trim() ?? '';

  const where: {
    active?: boolean;
    OR?: Array<{ name?: { contains: string; mode: 'insensitive' }; code?: { contains: string; mode: 'insensitive' }; address?: { contains: string; mode: 'insensitive' } }>;
  } = {};

  if (query.active === 'true') where.active = true;
  if (query.active === 'false') where.active = false;

  if (keyword) {
    where.OR = [
      { name: { contains: keyword, mode: 'insensitive' } },
      { code: { contains: keyword, mode: 'insensitive' } },
      { address: { contains: keyword, mode: 'insensitive' } }
    ];
  }

  const [data, totalRecords] = await Promise.all([
    courierPrisma.collectionCenter.findMany({
      where,
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
      skip: page * limit,
      take: limit
    }),
    courierPrisma.collectionCenter.count({ where })
  ]);

  return { success: true as const, data, totalRecords };
}

export async function getCenter(id: string) {
  return courierPrisma.collectionCenter.findUnique({ where: { id } });
}

export async function createCenter(input: CenterFormValues) {
  const parsed = centerSchema.safeParse(input);
  if (!parsed.success) return validationFail(parsed.error);

  const data = parsed.data;
  if (data.code) {
    const exists = await courierPrisma.collectionCenter.findUnique({ where: { code: data.code } });
    if (exists) {
      return {
        success: false as const,
        error: { message: 'Validation failed', issues: { code: ['Center code is already used.'] } }
      };
    }
  }

  const row = await courierPrisma.collectionCenter.create({
    data: {
      name: data.name,
      code: data.code ?? undefined,
      address: data.address ?? undefined,
      lat: data.lat,
      lng: data.lng,
      radiusMeters: data.radiusMeters,
      active: data.active
    }
  });
  return { success: true as const, data: row };
}

export async function updateCenter(id: string, input: CenterFormValues) {
  const existing = await courierPrisma.collectionCenter.findUnique({ where: { id } });
  if (!existing) {
    return { success: false as const, error: { message: 'Center not found.' } };
  }

  const parsed = centerSchema.safeParse(input);
  if (!parsed.success) return validationFail(parsed.error);

  const data = parsed.data;
  if (data.code && data.code !== existing.code) {
    const clash = await courierPrisma.collectionCenter.findUnique({ where: { code: data.code } });
    if (clash) {
      return {
        success: false as const,
        error: { message: 'Validation failed', issues: { code: ['Center code is already used.'] } }
      };
    }
  }

  const row = await courierPrisma.collectionCenter.update({
    where: { id },
    data: {
      name: data.name,
      code: data.code,
      address: data.address,
      lat: data.lat,
      lng: data.lng,
      radiusMeters: data.radiusMeters,
      active: data.active
    }
  });
  return { success: true as const, data: row };
}

export async function getCenterLinkCounts(id: string) {
  const row = await courierPrisma.collectionCenter.findUnique({
    where: { id },
    select: {
      id: true,
      _count: { select: { routeStops: true, rideStops: true } }
    }
  });
  if (!row) return null;
  return {
    id: row.id,
    routeStops: row._count.routeStops,
    rideStops: row._count.rideStops
  };
}

/**
 * Hard-delete a center. Blocks if used on any ride stop (history).
 * Removes the center from routes (deletes RouteStop rows) then deletes the center.
 */
export async function deleteCenter(id: string) {
  const existing = await courierPrisma.collectionCenter.findUnique({
    where: { id },
    select: {
      id: true,
      _count: { select: { routeStops: true, rideStops: true } }
    }
  });
  if (!existing) throw new Error('Center not found.');
  if (existing._count.rideStops > 0) {
    throw new Error(
      `Cannot delete: this center is used on ${existing._count.rideStops} ride stop(s). Cancel or complete related rides first.`
    );
  }

  await courierPrisma.$transaction(async (tx) => {
    await tx.routeStop.deleteMany({ where: { centerId: id } });
    await tx.collectionCenter.delete({ where: { id } });
  });

  return { id };
}

export async function bulkDeleteCenters(ids: string[]) {
  if (!ids.length) return { count: 0 };
  const unique = [...new Set(ids)];
  const rows = await courierPrisma.collectionCenter.findMany({
    where: { id: { in: unique } },
    select: {
      id: true,
      name: true,
      _count: { select: { rideStops: true } }
    }
  });
  const blocked = rows.filter((r) => r._count.rideStops > 0);
  if (blocked.length > 0) {
    const names = blocked
      .slice(0, 3)
      .map((r) => r.name)
      .join(', ');
    throw new Error(
      `Cannot delete ${blocked.length} center(s) used on rides${names ? ` (${names}${blocked.length > 3 ? '…' : ''})` : ''}.`
    );
  }

  await courierPrisma.$transaction(async (tx) => {
    await tx.routeStop.deleteMany({ where: { centerId: { in: unique } } });
    await tx.collectionCenter.deleteMany({ where: { id: { in: unique } } });
  });

  return { count: rows.length };
}
