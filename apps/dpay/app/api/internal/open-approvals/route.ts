import { NextRequest, NextResponse } from 'next/server';
import { authPrisma } from '@archmage/db-auth';
import { countOpenBillApprovalsForUser } from '@/services/patient-bill-approval-requests/open-bill-approval.service';

/**
 * Channeling asks how many cancel / refund requests a cashier still has open in DPAY
 * (pending, or approved and not completed yet) before it lets them end a shift.
 * Same shared secret as /api/internal/shift-lines. The user is matched by email or username,
 * the same way DPAY matches the Channeling user.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.DPAY_SHIFT_LINES_SECRET?.trim();
  const provided = request.headers.get('x-dpay-shift-secret')?.trim();
  if (!secret || !provided || provided !== secret) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    email?: string | null;
    username?: string | null;
  } | null;
  const email = body?.email?.trim();
  const username = body?.username?.trim();

  const or: Array<{ email?: string; username?: string }> = [];
  if (email) or.push({ email });
  if (username) or.push({ username });
  if (or.length === 0) return NextResponse.json({ count: 0 });

  const user = await authPrisma.user.findFirst({ where: { OR: or }, select: { id: true } });
  if (!user) return NextResponse.json({ count: 0 });

  const count = await countOpenBillApprovalsForUser(user.id);
  return NextResponse.json({ count });
}
