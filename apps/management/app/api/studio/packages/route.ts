import { NextResponse } from 'next/server';
import { resolveRange } from '@/lib/collection-reports/compare';
import { getPackages } from '@/lib/packages/dashboard';
import { fail, studioCaller } from '@/lib/studio-access';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/studio/packages?from=YYYY-MM-DD&to=YYYY-MM-DD, for Ayu Studio. */
export async function GET(request: Request) {
  const caller = await studioCaller(request, 'wellness');
  if (caller instanceof NextResponse) return caller;

  const params = new URL(request.url).searchParams;
  const range = resolveRange(params.get('from'), params.get('to'));
  if (!range) return fail(400, 'invalid_input', 'Choose dates up to today, two years at most.');
  try {
    return NextResponse.json({ success: true, data: { ...(await getPackages(range)), canEdit: caller.canEditPackages } });
  } catch (error) {
    console.error('[studio packages]', error);
    return fail(500, 'server_error', 'Could not load the packages.');
  }
}
