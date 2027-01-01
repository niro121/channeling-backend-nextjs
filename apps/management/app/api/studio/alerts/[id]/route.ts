import { NextResponse } from 'next/server';
import { saveAlertHandling } from '@/lib/alerts/save';
import { isSection, SECTION_ACCESS } from '@/lib/alerts/sections';
import { fail, studioCaller } from '@/lib/studio-access';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST /api/studio/alerts/[id] { section, status: open | called | known, reason?, note? }. "Known" needs one of the check's reasons. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const section = body?.section;
  if (!body || !isSection(section)) return fail(400, 'invalid_input', 'Unknown section.');
  const caller = await studioCaller(request, SECTION_ACCESS[section]);
  if (caller instanceof NextResponse) return caller;

  try {
    const refused = await saveAlertHandling(section, id, body, { ...caller, source: 'ayu-studio' });
    return refused ? fail(refused.status, refused.errorCode, refused.message) : NextResponse.json({ success: true });
  } catch (error) {
    console.error('[studio alerts] save', error);
    return fail(500, 'server_error', 'Could not save that.');
  }
}
