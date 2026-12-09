import { notFound, redirect } from 'next/navigation';
import { getPatientBillByIdAction } from '@/app/actions/patient-bills/patient-bills.actions';
import { getPatientBillEditSummaryAction } from '@/app/actions/patient-bills/bill-edit-request.actions';
import { PatientBillForm } from '@/components/patient-bills/patient-bill-form';

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function EditPatientBillPage({ params }: PageProps) {
  const { id } = await params;
  const result = await getPatientBillByIdAction(id);

  if (!result.success || !result.data) {
    notFound();
  }

  if (result.data.status === 'cancelled' || result.data.status === 'closed') {
    redirect(`/patient-bills/${id}`);
  }

  // One open edit request per bill: send the user to it instead of a second form.
  const editSummary = await getPatientBillEditSummaryAction(id);
  if (editSummary.open) {
    redirect(`/patient-bills/${id}`);
  }

  return <PatientBillForm bill={result.data} isEditPage />;
}
