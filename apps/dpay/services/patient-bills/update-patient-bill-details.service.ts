import prisma from '@/lib/prisma';
import { requireActiveShift } from '@/lib/dpay-shift';
import type { PatientBillDraft } from '@/types/patient-bill';
import {
  DISCHARGE_BEFORE_ADMISSION,
  isDischargeBeforeAdmission,
} from '@/lib/patient-bills/validations';
import { normalizeMrn, validateMrn } from '@/lib/patient-bills/mrn';

export type UpdatePatientBillDetailsResult =
  | { success: true; id: string }
  | { success: false; message: string };

export async function updatePatientBillDetails(
  id: string,
  details: Pick<
    PatientBillDraft,
    'admissionDate' | 'dischargeDate' | 'customerName' | 'customerNicPhone' | 'customerAddress'
  > & { mrn?: string },
  updatedBy?: string | null,
  updatedByName?: string | null
): Promise<UpdatePatientBillDetailsResult> {
  if (!id?.trim()) {
    return { success: false, message: 'Invalid bill ID' };
  }

  if (!details.admissionDate) {
    return { success: false, message: 'Admission date is required' };
  }

  if (!details.customerName.trim()) {
    return { success: false, message: 'Customer name is required' };
  }

  if (isDischargeBeforeAdmission(details.admissionDate, details.dischargeDate)) {
    return { success: false, message: DISCHARGE_BEFORE_ADMISSION };
  }

  const shiftGate = await requireActiveShift(updatedBy);
  if (!shiftGate.success) return { success: false, message: shiftGate.message };

  try {
    const existing = await prisma.patientBill.findUnique({
      where: { id },
      select: { id: true, status: true, mrn: true },
    });

    if (!existing) {
      return { success: false, message: 'Patient bill not found' };
    }

    if (existing.status === 'cancelled') {
      return { success: false, message: 'Cannot edit a cancelled patient bill.' };
    }

    if (existing.status === 'closed') {
      return { success: false, message: 'Cannot edit a closed patient bill.' };
    }

    // Legacy bills without an MRN are not forced to enter one; once set it must stay valid.
    const mrnProvided = details.mrn !== undefined;
    if (mrnProvided) {
      const mrnError = validateMrn(details.mrn, { required: Boolean(existing.mrn?.trim()) });
      if (mrnError) {
        return { success: false, message: mrnError };
      }
    }

    await prisma.patientBill.update({
      where: { id },
      data: {
        ...(mrnProvided ? { mrn: normalizeMrn(details.mrn) || null } : {}),
        admissionDate: new Date(details.admissionDate),
        dischargeDate: details.dischargeDate ? new Date(details.dischargeDate) : null,
        customerName: details.customerName.trim(),
        customerNicPhone: details.customerNicPhone.trim() || null,
        customerAddress: details.customerAddress.trim() || null,
        updatedBy: updatedBy ?? undefined,
        updatedByName: updatedByName ?? undefined,
      },
    });

    return { success: true, id };
  } catch (error: unknown) {
    console.error('updatePatientBillDetails error', error);
    const message =
      error instanceof Error ? error.message : 'Failed to update patient bill';
    return { success: false, message };
  }
}
