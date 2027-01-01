import { studioTasks } from '@/lib/studio-access';
import { createRecurring, listRecurring } from '@/lib/tasks/recurring';
import { readBody, recurringInput } from '@/lib/tasks/studio-input';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/studio/tasks/recurring */
export function GET(request: Request) {
  return studioTasks(request, (actor) => listRecurring(actor));
}

/** POST /api/studio/tasks/recurring { title, assigneeId, frequency, … } */
export function POST(request: Request) {
  return studioTasks(request, async (actor) => createRecurring(actor, recurringInput(await readBody(request))));
}
