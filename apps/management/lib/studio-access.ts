import 'server-only';
import { NextResponse } from 'next/server';
import { asAppUser } from '@/lib/channeling-user-api';
import { NO_TASK_PERMISSIONS, type TaskPermissions } from '@/lib/tasks/constants';
import { TaskError, type TaskActor } from '@/lib/tasks/service';

export const fail = (status: number, errorCode: string, message: string) => NextResponse.json({ success: false, errorCode, message }, { status });

type Overview = { collectionCentres?: boolean; wellness?: boolean; kpis?: boolean };
type Me = {
  success?: boolean;
  errorCode?: string;
  message?: string;
  userId?: string;
  name?: string | null;
  overview?: Overview;
  features?: { packages?: { edit?: boolean } };
  tasks?: Partial<TaskPermissions>;
};

/** Who is calling from Ayu Studio. Channeling issued their token, so channeling says who they are and what they may do, on every call. */
async function studioMe(request: Request): Promise<(Me & { userId: string }) | NextResponse> {
  const authorization = request.headers.get('authorization');
  const channeling = process.env.CHANNELING_API_URL?.replace(/\/$/, '');
  if (!authorization?.startsWith('Bearer ')) return fail(401, 'unauthorized', 'Unauthorized');
  if (!channeling) return fail(503, 'unavailable', 'Channeling is not connected.');
  let me: Me | null;
  try {
    const res = await fetch(`${channeling}/api/management/me`, {
      headers: { Authorization: authorization },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8_000)
    });
    me = await res.json();
    if (res.status === 401) return fail(401, 'unauthorized', 'Unauthorized');
    if (res.status === 403) return fail(403, me?.errorCode ?? 'forbidden', me?.message ?? 'Permission denied');
    if (!res.ok) throw new Error(`channeling answered ${res.status}`);
  } catch (error) {
    console.error('[studio] access check', error);
    return fail(503, 'unavailable', "The hospital system couldn't answer just now. Please try again.");
  }
  if (me?.success !== true || !me.userId) return fail(403, 'forbidden', 'Permission denied');
  return { ...me, userId: me.userId };
}

/** The caller, or the refusal to send when they may not see `needs`. */
export async function studioCaller(request: Request, needs: keyof Overview): Promise<{ id: string; name: string | null; canEditPackages: boolean } | NextResponse> {
  const me = await studioMe(request);
  if (me instanceof NextResponse) return me;
  if (me.overview?.[needs] !== true) return fail(403, 'forbidden', 'Permission denied');
  return { id: me.userId, name: me.name ?? null, canEditPackages: me.features?.packages?.edit === true };
}

const TASK_ERRORS = { forbidden: 403, not_found: 404, invalid_input: 400 } as const;

/** Answers a tasks request from Ayu Studio as that person. The task service applies the same rules as in the management app. */
export async function studioTasks(request: Request, work: (actor: TaskActor) => Promise<unknown>): Promise<NextResponse> {
  const me = await studioMe(request);
  if (me instanceof NextResponse) return me;
  const perms = { ...NO_TASK_PERMISSIONS, ...me.tasks };
  if (!perms.view) return fail(403, 'forbidden', "You don't have access to tasks.");
  try {
    const data = await asAppUser({ id: me.userId }, () => work({ userId: me.userId, perms }));
    return NextResponse.json(data === undefined ? { success: true } : { success: true, data });
  } catch (error) {
    if (error instanceof TaskError) return fail(TASK_ERRORS[error.code], error.code, error.message);
    console.error('[studio tasks]', error);
    return fail(500, 'server_error', 'Something went wrong. Please try again.');
  }
}
