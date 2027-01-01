import { studioTasks } from '@/lib/studio-access';
import { addComment, changeTaskStatus, deleteComment, deleteTask, getTaskDetail, setWatching, TaskError, updateTask } from '@/lib/tasks/service';
import { readBody, str, taskInput } from '@/lib/tasks/studio-input';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> };

/** GET /api/studio/tasks/[id]: the task, its comments and its history. */
export function GET(request: Request, { params }: Context) {
  return studioTasks(request, async (actor) => getTaskDetail(actor, (await params).id));
}

/** POST /api/studio/tasks/[id] { action: update | status | comment | deleteComment | watch | delete, … } */
export function POST(request: Request, { params }: Context) {
  return studioTasks(request, async (actor) => {
    const { id } = await params;
    const body = await readBody(request);
    switch (body.action) {
      case 'update':
        return updateTask(actor, id, taskInput(body));
      case 'status':
        return changeTaskStatus(actor, id, str(body.status), str(body.note));
      case 'comment':
        return addComment(actor, id, str(body.body));
      case 'deleteComment':
        return deleteComment(actor, id, str(body.commentId));
      case 'watch':
        return setWatching(actor, id, body.watching === true);
      case 'delete':
        return deleteTask(actor, id);
      default:
        throw new TaskError('Unknown action.');
    }
  });
}
