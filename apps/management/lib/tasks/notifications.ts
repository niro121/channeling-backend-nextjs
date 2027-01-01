import 'server-only';
import { channelingUserJson } from '@/lib/channeling-user-api';
import { TaskError } from '@/lib/tasks/service';
import type { TaskNotificationItem } from '@/types/tasks';

const PATH = '/api/management/tasks/notifications';

/** The current user's task notifications. Channeling stores them, and also pushes them to phones. */
export async function listTaskNotifications(): Promise<{ items: TaskNotificationItem[]; unread: number }> {
  const result = await channelingUserJson<{
    success: boolean;
    items?: { id: string; type: string; title: string; message: string | null; referenceId: string | null; readAt: string | null; createdAt: string }[];
    unread?: number;
  }>(`${PATH}?limit=30`);
  if (!result.success) throw new TaskError('Could not load notifications.');
  return {
    unread: result.unread ?? 0,
    items: (result.items ?? []).map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      message: n.message,
      taskId: n.referenceId,
      read: n.readAt != null,
      createdAt: n.createdAt
    }))
  };
}

/** Marks one task's notifications read, or all of them. */
export async function markTaskNotificationsRead(taskId?: string): Promise<void> {
  await channelingUserJson(PATH, { method: 'POST', body: JSON.stringify(taskId ? { taskId } : {}) });
}
