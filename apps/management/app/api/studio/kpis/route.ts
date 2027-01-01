import { NextResponse } from 'next/server';
import { getKpis } from '@/lib/kpis/dashboard';
import { fail, studioCaller } from '@/lib/studio-access';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/studio/kpis, for Ayu Studio: every weekly KPI sheet, its newest figures and what is missing. */
export async function GET(request: Request) {
  const caller = await studioCaller(request, 'kpis');
  if (caller instanceof NextResponse) return caller;
  try {
    return NextResponse.json({ success: true, data: await getKpis() });
  } catch (error) {
    console.error('[studio kpis]', error);
    return fail(500, 'server_error', 'Could not load the KPIs.');
  }
}
