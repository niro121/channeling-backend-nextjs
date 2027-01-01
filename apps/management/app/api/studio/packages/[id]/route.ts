import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { logPackageChanges } from '@/lib/packages/activity';
import { setPackageFocus } from '@/lib/packages/packages.service';
import { fail, studioCaller } from '@/lib/studio-access';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST /api/studio/packages/[id] { focus: boolean }: stars a package, or removes its star. Needs management-packages.edit. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const caller = await studioCaller(request, 'wellness');
  if (caller instanceof NextResponse) return caller;
  if (!caller.canEditPackages) return fail(403, 'forbidden', "You don't have permission to edit packages.");

  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { focus?: unknown } | null;
  if (typeof body?.focus !== 'boolean') return fail(400, 'invalid_input', 'Choose to star it or not.');
  if (!/^[0-9a-f]{24}$/.test(id)) return fail(404, 'not_found', 'This package is no longer there.');
  try {
    const changes = await setPackageFocus(id, body.focus);
    if (!changes) return fail(404, 'not_found', 'This package is no longer there.');
    await logPackageChanges({ id: caller.id, source: 'ayu-studio' }, changes);
    revalidatePath('/packages');
    revalidatePath('/dashboard');
    revalidatePath('/wellness');
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[studio packages] star', error);
    return fail(500, 'server_error', 'Could not save the star.');
  }
}
