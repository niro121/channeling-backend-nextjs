'use server';

import prisma from '@/lib/prisma';

/**
 * Earliest session date with unpaid doctor payment for this doctor.
 * Optional locationId limits the search to that session branch.
 * Used to default Make Doctor Payment "From date".
 */
export type GetEarliestPendingPaymentDateResult =
  | { success: true; dateFrom: string | null }
  | { success: false; errorCode: string; message: string };

function toISODateLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;

function normalizeLocationId(locationId?: string | null): string | undefined {
  const id = locationId?.trim();
  if (!id || id === '__all__') return undefined;
  return OBJECT_ID_RE.test(id) ? id : undefined;
}

export async function getEarliestPendingPaymentDateService(params: {
  doctorId: string;
  /** Session branch. Omit / null / `__all__` = all branches. */
  locationId?: string | null;
}): Promise<GetEarliestPendingPaymentDateResult> {
  const doctorId = params.doctorId?.trim();
  if (!doctorId) {
    return { success: false, errorCode: 'VALIDATION', message: 'Doctor is required.' };
  }
  const sessionLocationId = normalizeLocationId(params.locationId);

  try {
    // Read the doctor's unpaid bookings first (indexed). Filtering sessions with `bookings: { some }`
    // makes Prisma join every booking of every session before it filters.
    const unpaidBookings = await prisma.booking.findMany({
      where: { doctorId, status: 1, doctorPayment: false, sessionId: { not: null } },
      select: { sessionId: true },
    });
    const sessionIds = [
      ...new Set(unpaidBookings.map((b) => b.sessionId).filter((id): id is string => Boolean(id))),
    ];
    if (sessionIds.length === 0) return { success: true, dateFrom: null };

    const session = await prisma.session.findFirst({
      where: {
        doctorId,
        ...(sessionLocationId ? { locationId: sessionLocationId } : {}),
        id: { in: sessionIds },
      },
      orderBy: { date: 'asc' },
      select: { date: true },
    });

    if (!session?.date) {
      return { success: true, dateFrom: null };
    }

    const d = session.date instanceof Date ? session.date : new Date(session.date);
    if (Number.isNaN(d.getTime())) {
      return { success: true, dateFrom: null };
    }

    return { success: true, dateFrom: toISODateLocal(d) };
  } catch (error: unknown) {
    console.error('getEarliestPendingPaymentDateService error:', error);
    return {
      success: false,
      errorCode: 'SERVER',
      message: error instanceof Error ? error.message : 'Failed to load earliest pending payment date.',
    };
  }
}
