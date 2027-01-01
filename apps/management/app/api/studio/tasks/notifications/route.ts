import { studioTasks } from '@/lib/studio-access';
import { listTaskNotifications, markTaskNotificationsRead } from '@/lib/tasks/notifications';
import { myTaskCounts } from '@/lib/tasks/service';
import { readBody, str } from '@/lib/tasks/studio-input';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/studio/tasks/notifications: the bell, and the numbers beside Tasks in the menu. */
export function GET(request: Request) {
  return studioTasks(request, async (actor) => {
    const [notifications, counts] = await Promise.all([listTaskNotifications(), myTaskCounts(actor)]);
    return { ...notifications, ...counts };
  });
}

/** POST /api/studio/tasks/notifications { taskId? }: marks one task's notifications read, or all. */
export function POST(request: Request) {
  return studioTasks(request, async () => markTaskNotificationsRead(str((await readBody(request)).taskId) || undefined));
}
