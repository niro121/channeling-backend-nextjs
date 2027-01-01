import { studioTasks } from '@/lib/studio-access';
import { deleteRecurring, setRecurringActive, updateRecurring } from '@/lib/tasks/recurring';
import { TaskError } from '@/lib/tasks/service';
import { readBody, recurringInput } from '@/lib/tasks/studio-input';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST /api/studio/tasks/recurring/[id] { action: update | active | delete, … }. Tasks it already made stay. */
export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return studioTasks(request, async (actor) => {
    const { id } = await params;
    const body = await readBody(request);
    switch (body.action) {
      case 'update':
        return updateRecurring(actor, id, recurringInput(body));
      case 'active':
        return setRecurringActive(actor, id, body.active === true);
      case 'delete':
        return deleteRecurring(actor, id);
      default:
        throw new TaskError('Unknown action.');
    }
  });
}
