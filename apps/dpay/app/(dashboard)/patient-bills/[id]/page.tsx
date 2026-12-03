import { notFound } from 'next/navigation';
import { getPatientBillByIdAction } from '@/app/actions/patient-bills/patient-bills.actions';
import { getPatientBillEditSummaryAction } from '@/app/actions/patient-bills/bill-edit-request.actions';
import { getBillApprovalSummaryAction } from '@/app/actions/patient-bills/bill-approval-request.actions';
import { PatientBillDetailView } from '@/components/patient-bills/patient-bill-detail';
import { fetchServerSession } from '@/lib/session';
import { userTypes } from '@/lib/roles';

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function PatientBillDetailPage({ params }: PageProps) {

  const { id } = await params;
  const result = await getPatientBillByIdAction(id);

  if (!result.success || !result.data) {
    notFound();
  }

  const [editSummary, approvalSummary, session] = await Promise.all([
    getPatientBillEditSummaryAction(id),
    getBillApprovalSummaryAction(id),
    fetchServerSession(),
  ]);

  return (
    <PatientBillDetailView
      bill={result.data}
      editRequests={editSummary}
      approvals={approvalSummary}
      currentUserId={session?.user?.id ?? null}
      canReopenClosedBill={session?.user?.userType === userTypes.admin}
    />
  );
}
