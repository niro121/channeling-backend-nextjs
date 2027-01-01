import { studioTasks } from '@/lib/studio-access';
import { createTask, listTasks } from '@/lib/tasks/service';
import { readBody, taskInput } from '@/lib/tasks/studio-input';
import type { TaskListScope } from '@/types/tasks';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const SCOPES: TaskListScope[] = ['mine', 'created', 'watching', 'all'];

/** GET /api/studio/tasks?scope=mine|created|watching|all&q=. Open tasks, and closed ones of the last 14 days. */
export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return studioTasks(request, (actor) => listTasks(actor, { scope: SCOPES.find((s) => s === params.get('scope')), q: params.get('q') ?? undefined }));
}

/** POST /api/studio/tasks { title, description?, assigneeId?, dueAt?, priority?, requireCompletionNote? } */
export function POST(request: Request) {
  return studioTasks(request, async (actor) => {
    const input = taskInput(await readBody(request));
    return createTask(actor, { ...input, title: input.title ?? '' });
  });
}
