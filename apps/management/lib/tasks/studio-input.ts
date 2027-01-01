import { fromColomboLocalInput } from '@/lib/tasks/constants';
import type { RecurringInput } from '@/lib/tasks/recurring';
import type { TaskInput } from '@/lib/tasks/service';

/** Request bodies from Ayu Studio can hold anything, so only values of the right type go on to the task service. */
type Body = Record<string, unknown>;
const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
const flag = (v: unknown) => (typeof v === 'boolean' ? v : undefined);

export async function readBody(request: Request): Promise<Body> {
  const body = await request.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? body : {};
}

/** `dueAt` is "YYYY-MM-DDTHH:mm" in Sri Lanka time, or "" for none. What is left out stays as it is. */
export const taskInput = (b: Body): Partial<TaskInput> => ({
  title: text(b.title),
  description: text(b.description),
  assigneeId: text(b.assigneeId),
  dueAt: text(b.dueAt) === undefined ? undefined : fromColomboLocalInput(text(b.dueAt)),
  priority: text(b.priority),
  requireCompletionNote: flag(b.requireCompletionNote)
});

export const recurringInput = (b: Body): RecurringInput => ({
  title: text(b.title) ?? '',
  description: text(b.description),
  priority: text(b.priority),
  assigneeId: text(b.assigneeId) ?? '',
  requireCompletionNote: flag(b.requireCompletionNote),
  frequency: text(b.frequency) ?? '',
  daysOfWeek: Array.isArray(b.daysOfWeek) ? b.daysOfWeek : [],
  dayOfMonth: typeof b.dayOfMonth === 'number' ? b.dayOfMonth : null,
  createTime: text(b.createTime),
  dueTime: text(b.dueTime)
});

export const str = (v: unknown) => text(v) ?? '';
