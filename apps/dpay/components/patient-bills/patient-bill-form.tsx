'use client';

import { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Save } from 'lucide-react';
import { BackButton, Button, useToast } from '@archmage/ui';
import type {
  PatientBillDetail,
  PatientBillDraft,
  PatientBillFormErrors,
} from '@/types/patient-bill';
import { calculatePatientBillSummary } from '@/lib/patient-bills/calculations';
import { createInitialDraft } from '@/lib/patient-bills/form-utils';
import { recordToDraft } from '@/lib/patient-bills/mappers';
import {
  hasPatientBillDetailsErrors,
  hasValidationErrors,
  validatePatientBillDetailsForm,
  validatePatientBillForm,
} from '@/lib/patient-bills/validations';
import { usePatientBillDraft } from '@/hooks/patient-bills/use-patient-bill-draft';
import { createPatientBillAction } from '@/app/actions/patient-bills/patient-bills.actions';
import { requestPatientBillEditAction } from '@/app/actions/patient-bills/bill-edit-request.actions';
import {
  billToEditValues,
  diffBillEditValues,
  normalizeProposedValues,
} from '@/lib/patient-bills/edit-request';
import type { BillEditField, BillEditValues } from '@/types/patient-bill-edit-request';
import { RequestBillEditDialog } from './request-bill-edit-dialog';
import { BillInformationSection } from './bill-information-section';
import { BillSummaryCard } from './bill-summary-card';
import { BillBreakdownSection } from './bill-breakdown-section';

type PatientBillFormProps = {
  bill?: PatientBillDetail;
  isEditPage?: boolean;
};

export function PatientBillForm({ bill, isEditPage = false }: PatientBillFormProps) {
  const router = useRouter();
  const { toast } = useToast();
  const { loadDraft, discardDraft } = usePatientBillDraft();
  const [draft, setDraft] = useState<PatientBillDraft>(() => {
    if (isEditPage && bill) return recordToDraft(bill);
    return createInitialDraft();
  });
  const [errors, setErrors] = useState<PatientBillFormErrors>({});
  const [hydrated, setHydrated] = useState(isEditPage);
  const [isSaving, startSaveTransition] = useTransition();
  const [pendingEdit, setPendingEdit] = useState<{
    changedFields: BillEditField[];
    previousValues: BillEditValues;
    proposedValues: BillEditValues;
  } | null>(null);

  useEffect(() => {
    if (isEditPage) return;

    const stored = loadDraft();
    if (stored) {
      setDraft({
        ...stored,
        mrn: stored.mrn ?? '',
        billNumber: '',
        admissionDate: new Date().toISOString(),
      });
    }
    setHydrated(true);
  }, [isEditPage, loadDraft]);

  const summary = useMemo(() => calculatePatientBillSummary(draft.lineItems), [draft.lineItems]);

  const updateDraft = useCallback((patch: Partial<PatientBillDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setErrors({});
  }, []);

  const updateLineItems = useCallback((lineItems: PatientBillDraft['lineItems']) => {
    setDraft((prev) => ({ ...prev, lineItems }));
    setErrors({});
  }, []);

  const handleSubmitEditRequest = (remarks: string) => {
    if (!pendingEdit || !bill) return;
    startSaveTransition(async () => {
      const result = await requestPatientBillEditAction(bill.id, {
        values: {
          bxtNumber: draft.bxtNumber,
          admissionDate: draft.admissionDate,
          dischargeDate: draft.dischargeDate,
          customerName: draft.customerName,
          mrn: draft.mrn,
          customerNicPhone: draft.customerNicPhone,
          customerAddress: draft.customerAddress,
        },
        remarks,
      });
      if (!result.success) {
        toast({ variant: 'destructive', title: 'Request failed', description: result.message });
        return;
      }
      setPendingEdit(null);
      toast({
        title: 'Sent for approval',
        description: 'The bill will update once an approver approves your request.',
      });
      router.push(`/patient-bills/${bill.id}`);
      router.refresh();
    });
  };

  const handleSaveBill = () => {
    const validationErrors = isEditPage
      ? validatePatientBillDetailsForm(draft, { mrnRequired: Boolean(bill?.mrn?.trim()) })
      : validatePatientBillForm(draft);
    setErrors(validationErrors);

    const hasErrors = isEditPage
      ? hasPatientBillDetailsErrors(validationErrors)
      : hasValidationErrors(validationErrors);

    if (hasErrors) {
      toast({
        variant: 'destructive',
        title: 'Validation failed',
        description: 'Please complete all required fields before saving.',
      });
      return;
    }

    if (isEditPage) {
      // Header edits never save directly. They are sent for approval with remarks.
      const previousValues = billToEditValues({
        bxtNumber: bill!.bxtNumber,
        admissionDate: bill!.admissionDate,
        dischargeDate: bill!.dischargeDate ?? null,
        customerName: bill!.customerName,
        mrn: bill!.mrn ?? null,
        customerNicPhone: bill!.customerNicPhone ?? null,
        customerAddress: bill!.customerAddress ?? null,
      });
      const proposedValues = normalizeProposedValues({
        bxtNumber: draft.bxtNumber,
        admissionDate: draft.admissionDate,
        dischargeDate: draft.dischargeDate,
        customerName: draft.customerName,
        mrn: draft.mrn,
        customerNicPhone: draft.customerNicPhone,
        customerAddress: draft.customerAddress,
      });
      const changedFields = diffBillEditValues(previousValues, proposedValues);
      if (changedFields.length === 0) {
        toast({ title: 'No changes', description: 'Change at least one field to request an edit.' });
        return;
      }
      setPendingEdit({ changedFields, previousValues, proposedValues });
      return;
    }

    startSaveTransition(async () => {
      const result = await createPatientBillAction(draft);
      if (!result.success) {
        toast({
          variant: 'destructive',
          title: 'Save failed',
          description: result.message,
        });
        return;
      }

      discardDraft();
      const isDraftSave = summary.lineItemCount === 0;
      toast({
        title: isDraftSave ? 'Draft admission saved' : 'Bill saved',
        description: isDraftSave
          ? `Saved as ${result.bxtNumber} · ${result.billNumber}. Add doctor charges when ready.`
          : `Saved as ${result.bxtNumber} · ${result.billNumber}`,
      });
      router.push(`/patient-bills/${result.id}`);
      router.refresh();
    });
  };

  if (!hydrated) {
    return null;
  }

  const backHref = isEditPage ? `/patient-bills/${bill!.id}` : '/patient-bills';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-3">
          <BackButton href={backHref} label={isEditPage ? 'Back to Bill' : 'Back to Bills'} />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              {isEditPage ? 'Edit Patient Bill' : 'Create Patient Bill'}
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              {isEditPage
                ? 'Changes to these details need approval. The bill is updated once an approver approves your request. Manage doctor charges from the bill detail page.'
                : 'Enter BHT manually. Bill number is assigned on save. You can save admission details as Draft, then add doctor charges later.'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            onClick={handleSaveBill}
            disabled={isSaving}
          >
            <Save className="h-4 w-4" />
            {isSaving ? 'Saving…' : isEditPage ? 'Submit for Approval' : 'Save Bill'}
          </Button>
        </div>
      </div>

      <div className={`grid gap-6 ${isEditPage ? '' : 'lg:grid-cols-3'}`}>
        <div className={isEditPage ? '' : 'lg:col-span-2'}>
          <BillInformationSection
            draft={draft}
            errors={errors}
            onChange={updateDraft}
            lockAdmissionDate={!isEditPage}
            mrnRequired={!isEditPage || Boolean(bill?.mrn?.trim())}
          />
        </div>
        {!isEditPage && <BillSummaryCard summary={summary} />}
      </div>

      {!isEditPage && (
        <BillBreakdownSection
          lineItems={draft.lineItems}
          summary={summary}
          errors={errors}
          onChange={updateLineItems}
        />
      )}

      {!isEditPage && (
        <p className="text-xs text-muted-foreground">
          <button
            type="button"
            className="underline hover:text-foreground"
            onClick={() => {
              discardDraft();
              setDraft(createInitialDraft());
              setErrors({});
              toast({ title: 'Draft discarded' });
            }}
          >
            Discard saved draft
          </button>
          {' · '}
          <Link href="/patient-bills" className="underline hover:text-foreground">
            Return to list
          </Link>
        </p>
      )}

      {isEditPage && bill && pendingEdit ? (
        <RequestBillEditDialog
          open
          onOpenChange={(next) => {
            if (!next) setPendingEdit(null);
          }}
          billNumber={bill.billNumber}
          changedFields={pendingEdit.changedFields}
          previousValues={pendingEdit.previousValues}
          proposedValues={pendingEdit.proposedValues}
          submitting={isSaving}
          onSubmit={handleSubmitEditRequest}
        />
      ) : null}
    </div>
  );
}
