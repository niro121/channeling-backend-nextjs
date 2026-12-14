import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Button } from '@archmage/ui';
import { listPatientBillEditRequestsAction } from '@/app/actions/patient-bills/bill-edit-request.actions';
import {
  countBillApprovalsToAttendAction,
  listBillApprovalRequestsAction
} from '@/app/actions/patient-bills/bill-approval-request.actions';
import { fetchServerSession } from '@/lib/session';
import { ApprovalsContent } from './approvals-content';
import { BillApprovalsContent } from './bill-approvals-content';

type PageProps = {
  searchParams?: Promise<{ type?: string; view?: string; status?: string; page?: string }>;
};

function TabLabel({ label, count }: { label: string; count: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {label}
      {count > 0 ? (
        <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-semibold leading-4 text-white">
          {count}
        </span>
      ) : null}
    </span>
  );
}

export default async function ApprovalsPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const session = await fetchServerSession();
  const userId = session?.user?.id;
  if (!userId) redirect('/unauthorized-access');

  // First pass only tells us what the user may do, so the default tab can be "to approve".
  const [editProbe, actionsAttend] = await Promise.all([
    listPatientBillEditRequestsAction({ view: 'attend', limit: 10, page: 1 }),
    countBillApprovalsToAttendAction()
  ]);
  const editAttend = editProbe.success && editProbe.canApprove ? editProbe.total : 0;

  const requestedType = params?.type === 'edit' || params?.type === 'actions' ? params.type : null;
  const type = requestedType ?? (editAttend > 0 ? 'edit' : 'actions');

  const status = params?.status === 'all' ? 'all' : 'open';
  const page = params?.page ? Math.max(1, Number(params.page) || 1) : 1;

  const tabs = (
    <div className="flex flex-wrap items-center gap-2 border-b pb-3">
      <Button asChild size="sm" variant={type === 'actions' ? 'default' : 'outline'}>
        <Link href="/approvals?type=actions">
          <TabLabel label="Cancel & refunds" count={actionsAttend} />
        </Link>
      </Button>
      <Button asChild size="sm" variant={type === 'edit' ? 'default' : 'outline'}>
        <Link href="/approvals?type=edit">
          <TabLabel label="Bill edits" count={editAttend} />
        </Link>
      </Button>
    </div>
  );

  const header = (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Approval Center</h1>
    </div>
  );

  if (type === 'edit') {
    const probeView = editProbe.success && editProbe.canApprove ? 'attend' : 'mine';
    const view = params?.view === 'mine' || probeView === 'mine' ? 'mine' : 'attend';
    const result = await listPatientBillEditRequestsAction({ view, status, page, limit: 20 });
    if (!result.success) redirect('/unauthorized-access');

    return (
      <div className="space-y-6">
        {header}
        {tabs}
        <ApprovalsContent
          view={view}
          status={status}
          canApprove={result.canApprove}
          data={result.data}
          total={result.total}
          page={result.page}
          limit={result.limit}
        />
      </div>
    );
  }

  const probe = await listBillApprovalRequestsAction({ view: 'attend', limit: 10, page: 1 });
  if (!probe.success) redirect('/unauthorized-access');

  const view = params?.view === 'mine' || !probe.access.canAttend ? 'mine' : 'attend';
  const result = await listBillApprovalRequestsAction({ view, status, page, limit: 20 });
  if (!result.success) redirect('/unauthorized-access');

  return (
    <div className="space-y-6">
      {header}
      {tabs}
      <BillApprovalsContent
        view={view}
        status={status}
        access={result.access}
        currentUserId={userId}
        data={result.data}
        total={result.total}
        page={result.page}
        limit={result.limit}
      />
    </div>
  );
}
