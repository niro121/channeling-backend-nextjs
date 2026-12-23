import 'server-only';
import { z } from 'zod';
import { courierPrisma } from '@/lib/courier-prisma';

export const routeSchema = z.object({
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
  active: z.boolean().default(true),
  centerIds: z
    .array(z.string().min(1))
    .min(1, 'Add at least one collection center to the route.')
});

export type RouteFormValues = {
  name: string;
  code: string;
  active: boolean;
  centerIds: string[];
};

export type RouteListQuery = {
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

const routeListInclude = {
  stops: {
    orderBy: { sequence: 'asc' as const },
    include: { center: true }
  },
  _count: { select: { rides: true } }
};

/** Unpaginated list for ride assignment pickers. */
export async function listRoutes(opts?: { activeOnly?: boolean }) {
  return courierPrisma.route.findMany({
    where: opts?.activeOnly ? { active: true } : undefined,
    include: routeListInclude,
    orderBy: [{ active: 'desc' }, { name: 'asc' }]
  });
}

export async function listRoutesPaginated(query: RouteListQuery) {
  const page = Math.max(0, query.page ?? 0);
  const limit = Math.min(100, Math.max(1, query.limit ?? 10));
  const keyword = query.keyword?.trim() ?? '';

  const where: {
    active?: boolean;
    OR?: Array<{ name: { contains: string; mode: 'insensitive' } } | { code: { contains: string; mode: 'insensitive' } }>;
  } = {};

  if (query.active === 'true') where.active = true;
  if (query.active === 'false') where.active = false;

  if (keyword) {
    where.OR = [
      { name: { contains: keyword, mode: 'insensitive' } },
      { code: { contains: keyword, mode: 'insensitive' } }
    ];
  }

  const [data, totalRecords] = await Promise.all([
    courierPrisma.route.findMany({
      where,
      include: routeListInclude,
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
      skip: page * limit,
      take: limit
    }),
    courierPrisma.route.count({ where })
  ]);

  return { success: true as const, data, totalRecords };
}

export async function getRoute(id: string) {
  return courierPrisma.route.findUnique({
    where: { id },
    include: {
      stops: {
        orderBy: { sequence: 'asc' },
        include: { center: true }
      }
    }
  });
}

async function assertCentersExist(
  centerIds: string[],
  opts?: { requireActive?: boolean }
): Promise<{ success: true } | { success: false; issues: Record<string, string[]> }> {
  const unique = [...new Set(centerIds)];
  if (unique.length !== centerIds.length) {
    return {
      success: false,
      issues: { centerIds: ['The same center cannot appear twice on a route.'] }
    };
  }
  const requireActive = opts?.requireActive !== false;
  const found = await courierPrisma.collectionCenter.findMany({
    where: {
      id: { in: centerIds },
      ...(requireActive ? { active: true } : {})
    },
    select: { id: true }
  });
  if (found.length !== centerIds.length) {
    return {
      success: false,
      issues: {
        centerIds: [
          requireActive
            ? 'One or more centers are missing or inactive.'
            : 'One or more centers are missing.'
        ]
      }
    };
  }
  return { success: true };
}

export async function createRoute(input: RouteFormValues) {
  const parsed = routeSchema.safeParse(input);
  if (!parsed.success) return validationFail(parsed.error);

  const data = parsed.data;
  const centersOk = await assertCentersExist(data.centerIds, { requireActive: true });
  if (!centersOk.success) {
    return {
      success: false as const,
      error: { message: 'Validation failed', issues: centersOk.issues }
    };
  }

  if (data.code) {
    const exists = await courierPrisma.route.findUnique({ where: { code: data.code } });
    if (exists) {
      return {
        success: false as const,
        error: { message: 'Validation failed', issues: { code: ['Route code is already used.'] } }
      };
    }
  }

  const row = await courierPrisma.$transaction(async (tx) => {
    const route = await tx.route.create({
      data: {
        name: data.name,
        code: data.code ?? undefined,
        active: data.active
      }
    });
    for (let i = 0; i < data.centerIds.length; i++) {
      await tx.routeStop.create({
        data: {
          routeId: route.id,
          centerId: data.centerIds[i],
          sequence: i + 1
        }
      });
    }
    return tx.route.findUniqueOrThrow({
      where: { id: route.id },
      include: {
        stops: { orderBy: { sequence: 'asc' }, include: { center: true } }
      }
    });
  });

  return { success: true as const, data: row };
}

export async function updateRoute(id: string, input: RouteFormValues) {
  const existing = await courierPrisma.route.findUnique({ where: { id } });
  if (!existing) {
    return { success: false as const, error: { message: 'Route not found.' } };
  }

  const parsed = routeSchema.safeParse(input);
  if (!parsed.success) return validationFail(parsed.error);

  const data = parsed.data;
  const centersOk = await assertCentersExist(data.centerIds, { requireActive: false });
  if (!centersOk.success) {
    return {
      success: false as const,
      error: { message: 'Validation failed', issues: centersOk.issues }
    };
  }

  if (data.code && data.code !== existing.code) {
    const clash = await courierPrisma.route.findUnique({ where: { code: data.code } });
    if (clash) {
      return {
        success: false as const,
        error: { message: 'Validation failed', issues: { code: ['Route code is already used.'] } }
      };
    }
  }

  const row = await courierPrisma.$transaction(async (tx) => {
    await tx.route.update({
      where: { id },
      data: {
        name: data.name,
        code: data.code,
        active: data.active
      }
    });
    await tx.routeStop.deleteMany({ where: { routeId: id } });
    for (let i = 0; i < data.centerIds.length; i++) {
      await tx.routeStop.create({
        data: {
          routeId: id,
          centerId: data.centerIds[i],
          sequence: i + 1
        }
      });
    }
    return tx.route.findUniqueOrThrow({
      where: { id },
      include: {
        stops: { orderBy: { sequence: 'asc' }, include: { center: true } }
      }
    });
  });

  return { success: true as const, data: row };
}

export async function getRouteLinkCounts(id: string) {
  const row = await courierPrisma.route.findUnique({
    where: { id },
    select: {
      id: true,
      _count: { select: { stops: true, rides: true } }
    }
  });
  if (!row) return null;
  return {
    id: row.id,
    stops: row._count.stops,
    rides: row._count.rides
  };
}

/** Hard-delete a route. Blocks if any rides reference it. */
export async function deleteRoute(id: string) {
  const existing = await courierPrisma.route.findUnique({
    where: { id },
    select: { id: true, _count: { select: { rides: true } } }
  });
  if (!existing) throw new Error('Route not found.');
  if (existing._count.rides > 0) {
    throw new Error(
      `Cannot delete: this route has ${existing._count.rides} ride(s). Cancel or complete them first.`
    );
  }

  await courierPrisma.$transaction(async (tx) => {
    await tx.routeStop.deleteMany({ where: { routeId: id } });
    await tx.route.delete({ where: { id } });
  });

  return { id };
}

export async function bulkDeleteRoutes(ids: string[]) {
  if (!ids.length) return { count: 0 };
  const unique = [...new Set(ids)];
  const rows = await courierPrisma.route.findMany({
    where: { id: { in: unique } },
    select: {
      id: true,
      name: true,
      _count: { select: { rides: true } }
    }
  });
  const blocked = rows.filter((r) => r._count.rides > 0);
  if (blocked.length > 0) {
    const names = blocked
      .slice(0, 3)
      .map((r) => r.name)
      .join(', ');
    throw new Error(
      `Cannot delete ${blocked.length} route(s) that have rides${names ? ` (${names}${blocked.length > 3 ? '…' : ''})` : ''}.`
    );
  }

  await courierPrisma.$transaction(async (tx) => {
    await tx.routeStop.deleteMany({ where: { routeId: { in: unique } } });
    await tx.route.deleteMany({ where: { id: { in: unique } } });
  });

  return { count: rows.length };
}
