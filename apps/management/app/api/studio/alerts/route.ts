import { NextResponse } from 'next/server';
import { getAlerts } from '@/lib/alerts/engine';
import { isSection, SECTION_ACCESS } from '@/lib/alerts/sections';
import { fail, studioCaller } from '@/lib/studio-access';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/studio/alerts?section=wellness, for people who may see that section. */
export async function GET(request: Request) {
  const section = new URL(request.url).searchParams.get('section');
  if (!isSection(section)) return fail(400, 'invalid_input', 'Unknown section.');
  const caller = await studioCaller(request, SECTION_ACCESS[section]);
  if (caller instanceof NextResponse) return caller;
  try {
    return NextResponse.json({ success: true, data: await getAlerts(section) });
  } catch (error) {
    console.error('[studio alerts]', error);
    return fail(500, 'server_error', 'Could not load the alerts.');
  }
}
