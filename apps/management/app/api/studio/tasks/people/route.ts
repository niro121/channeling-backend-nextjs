import { studioTasks } from '@/lib/studio-access';
import { listAssignablePeople } from '@/lib/tasks/people';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/studio/tasks/people: who a task can be given to. */
export function GET(request: Request) {
  return studioTasks(request, async () => (await listAssignablePeople()).map(({ id, name }) => ({ id, name })));
}
