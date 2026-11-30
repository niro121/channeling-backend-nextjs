'use client';

import { useCallback, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { RECEIPT_PAYMENT_METHOD } from '@archmage/shared';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Input,
  Label,
  SearchableSelector,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  useToast,
} from '@archmage/ui';
import {
  type DoctorOption,
  type EligibleDoctorBill,
  type StaffOption,
} from '@/types/doctor-payment';
import { formatLkr } from '@/lib/patient-bills/calculations';
import {
  hasRecordPaymentErrors,
  validatePaymentMethodFields,
} from '@/lib/patient-bills/payment-validations';
import { paymentMethodLabel } from '@/lib/receipts/helpers';
import { StatusBadge } from '@/components/patient-bills/status-badge';
import {
  emptyPaymentMethodValues,
  PaymentMethodFields,
  type PaymentMethodValues,
} from '@/components/receipts/payment-method-fields';
import {
  getDoctorPaymentByIdAction,
  getDoctorPaymentPrintSlipAction,
  getEligibleBillsForDoctorAction,
  markDoctorPaymentPrintedAction,
  processDoctorPaymentAction,
} from '@/app/actions/doctor-payments/doctor-payments.actions';
import { getReceiptLetterheadAction } from '@/app/actions/receipts/receipts.actions';
import { printDoctorPayment } from '@/lib/doctor-payments/print-doctor-payment';

type MakeDoctorPaymentClientProps = {
  doctors: DoctorOption[];
  staff: StaffOption[];
};

export function MakeDoctorPaymentClient({ doctors, staff }: MakeDoctorPaymentClientProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();

  const [doctorName, setDoctorName] = useState('');
  const [bills, setBills] = useState<EligibleDoctorBill[]>([]);
  const [selectedLineItemIds, setSelectedLineItemIds] = useState<Set<string>>(new Set());
  const [processedLineItemIds, setProcessedLineItemIds] = useState<Set<string>>(new Set());
  const [billsLoaded, setBillsLoaded] = useState(false);
  const [loadingBills, setLoadingBills] = useState(false);

  const [payment, setPayment] = useState<PaymentMethodValues>(() =>
    emptyPaymentMethodValues(RECEIPT_PAYMENT_METHOD.CASH)
  );
  const [paymentErrors, setPaymentErrors] = useState<
    ReturnType<typeof validatePaymentMethodFields>
  >({});
  const [remarks, setRemarks] = useState('');
  const [handedStaffId, setHandedStaffId] = useState('');
  const [showPayConfirm, setShowPayConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleBanksError = useCallback(
    (message: string) => {
      toast({
        variant: 'destructive',
        title: 'Could not load banks',
        description: message,
      });
    },
    [toast]
  );

  const resetPaymentForm = () => {
    setPayment(emptyPaymentMethodValues(RECEIPT_PAYMENT_METHOD.CASH));
    setPaymentErrors({});
    setRemarks('');
    setHandedStaffId('');
  };

  const processedBills = useMemo(
    () => bills.filter((b) => processedLineItemIds.has(b.lineItemId)),
    [bills, processedLineItemIds]
  );

  const totalSelectedAmount = useMemo(
    () => processedBills.reduce((sum, b) => sum + b.payableAmount, 0),
    [processedBills]
  );

  const netAmount = Math.round(totalSelectedAmount * 100) / 100;

  const selectedCount = selectedLineItemIds.size;
  const paymentReady = processedLineItemIds.size > 0;

  const handleLoadBills = () => {
    if (!doctorName.trim()) {
      toast({
        variant: 'destructive',
        title: 'Select a doctor',
        description: 'Choose a doctor before loading bills.',
      });
      return;
    }

    setLoadingBills(true);
    startTransition(async () => {
      try {
        const rows = await getEligibleBillsForDoctorAction(doctorName);
        setBills(rows);
        setSelectedLineItemIds(new Set());
        setProcessedLineItemIds(new Set());
        setBillsLoaded(true);
        resetPaymentForm();
        if (rows.length === 0) {
          toast({
            title: 'No eligible bills',
            description: 'No open bills are waiting for payment for this doctor.',
          });
        }
      } catch (error) {
        toast({
          variant: 'destructive',
          title: 'Failed to load bills',
          description: error instanceof Error ? error.message : 'Something went wrong.',
        });
      } finally {
        setLoadingBills(false);
      }
    });
  };

  const toggleLineItem = (lineItemId: string) => {
    setSelectedLineItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(lineItemId)) next.delete(lineItemId);
      else next.add(lineItemId);
      return next;
    });
  };

  const selectAll = () => {
    setSelectedLineItemIds(new Set(bills.map((b) => b.lineItemId)));
  };

  const deselectAll = () => {
    setSelectedLineItemIds(new Set());
  };

  const handleProcessSelected = () => {
    if (selectedLineItemIds.size === 0) {
      toast({
        variant: 'destructive',
        title: 'No bills selected',
        description: 'Select at least one bill line item to process.',
      });
      return;
    }
    setProcessedLineItemIds(new Set(selectedLineItemIds));
  };

  const validatePaymentForm = (): string | null => {
    if (processedLineItemIds.size === 0) return 'Process selected bills before paying.';
    if (totalSelectedAmount <= 0) return 'Payable amount must be greater than zero.';
    const methodErrors = validatePaymentMethodFields({
      paymentMethod: payment.paymentMethod,
      bank: payment.bank,
      bankId: payment.bankId,
      cardReference: payment.cardReference,
      slipReference: payment.slipReference,
      slipDate: payment.slipDate,
    });
    setPaymentErrors(methodErrors);
    if (hasRecordPaymentErrors(methodErrors)) {
      return 'Please complete the payment method details.';
    }
    return null;
  };

  const handlePayNowClick = () => {
    const error = validatePaymentForm();
    if (error) {
      toast({ variant: 'destructive', title: 'Cannot pay', description: error });
      return;
    }
    setShowPayConfirm(true);
  };

  /** Opens the print preview for the receipt just issued. Never blocks the payment flow. */
  const printPaidReceipt = async (paymentId: string) => {
    try {
      const detail = await getDoctorPaymentByIdAction(paymentId);
      if (!detail) return;

      const [letterhead, printed, slip] = await Promise.all([
        getReceiptLetterheadAction(detail.locationId),
        markDoctorPaymentPrintedAction(detail.id),
        getDoctorPaymentPrintSlipAction(detail.id),
      ]);

      printDoctorPayment(detail, {
        locationName: letterhead.locationName,
        addressLine: letterhead.addressLine,
        isDuplicate: printed.success && printed.isDuplicate,
        createdByCode: slip.createdByCode,
        canceledByCode: slip.canceledByCode,
        printedByCode: slip.printedByCode,
      });
    } catch {
      toast({
        variant: 'destructive',
        title: 'Print failed',
        description: 'Payment was saved. You can print the receipt from Doctor Payments.',
      });
    }
  };

  const handleConfirmPay = async () => {
    const error = validatePaymentForm();
    if (error) {
      toast({ variant: 'destructive', title: 'Cannot pay', description: error });
      return;
    }

    setSubmitting(true);
    try {
      const result = await processDoctorPaymentAction({
        doctorName,
        lineItemIds: Array.from(processedLineItemIds),
        paymentMethod: payment.paymentMethod,
        bank: payment.bank,
        bankId: payment.bankId || undefined,
        cardReference: payment.cardReference,
        slipReference: payment.slipReference,
        slipDate: payment.slipDate,
        remarks: remarks.trim() || undefined,
        handedToStaff:
          staff.find((member) => member.id === handedStaffId)?.name.trim() || undefined,
      });

      if (result.success) {
        toast({
          title: 'Payment completed',
          description: `Receipt: ${result.receiptNumber}`,
        });
        setShowPayConfirm(false);
        await printPaidReceipt(result.paymentId);
        router.push('/doctor-payments');
        router.refresh();
      } else {
        toast({
          variant: 'destructive',
          title: 'Payment failed',
          description: result.message,
        });
      }
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Payment failed',
        description: err instanceof Error ? err.message : 'Something went wrong.',
      });
    } finally {
      setSubmitting(false);
      setShowPayConfirm(false);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Doctor Payment</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Select a doctor, load open bills with unpaid doctor fees, then pay. Patient
            payment is not required.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5 h-9"
          onClick={() => router.push('/doctor-payments')}
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </Button>
      </div>

      {/* 1. Select Doctor */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">1. Select Doctor</CardTitle>
          <CardDescription>
            Choose the doctor and load unpaid doctor fee lines ready for payout.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="flex-1 space-y-2 min-w-0">
              <Label>Doctor</Label>
              {doctors.length > 0 ? (
                <SearchableSelector
                  label="Doctor"
                  placeholder="Search doctor..."
                  value={doctorName || '__all__'}
                  defaultValue="__all__"
                  options={doctors}
                  onChange={(value) => {
                    setDoctorName(value === '__all__' ? '' : value);
                    setBills([]);
                    setSelectedLineItemIds(new Set());
                    setProcessedLineItemIds(new Set());
                    setBillsLoaded(false);
                  }}
                  className="w-full"
                />
              ) : (
                <div className="rounded-md border border-dashed bg-muted/30 px-3 py-2.5 text-sm text-muted-foreground">
                  No doctors with unpaid fee lines on open patient bills (pending, partial,
                  or paid). Add doctor charges on a patient bill, then return here.
                </div>
              )}
            </div>
            <Button
              type="button"
              className="h-10 shrink-0"
              onClick={handleLoadBills}
              disabled={loadingBills || isPending || !doctorName}
            >
              {(loadingBills || isPending) && (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              )}
              Load Bills
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 2. Bills Ready for Payment */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="text-base">2. Bills Ready for Payment</CardTitle>
              <CardDescription>
                Select fee lines to include in this payout. Each unpaid doctor line item is
                listed separately, even when they share the same patient bill. Patient
                collection status is shown for reference — unpaid patient bills are still
                eligible.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={selectAll}
                disabled={bills.length === 0}
              >
                Select All
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={deselectAll}
                disabled={selectedCount === 0}
              >
                Deselect All
              </Button>
            </div>
          </div>
          <div className="mt-2 rounded-md border bg-muted/40 px-3 py-2 w-fit">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Total Selected Payable Amount
            </p>
            <p className="text-lg font-semibold tabular-nums">
              {formatLkr(
                bills
                  .filter((b) => selectedLineItemIds.has(b.lineItemId))
                  .reduce((sum, b) => sum + b.payableAmount, 0)
              )}
            </p>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10" />
                  <TableHead>Bill Number</TableHead>
                  <TableHead>BHT No</TableHead>
                  <TableHead>Patient Name</TableHead>
                  <TableHead>Patient Status</TableHead>
                  <TableHead>Admission Date</TableHead>
                  <TableHead>Doctor</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Doctor Fee (LKR)</TableHead>
                  <TableHead className="text-right">Discount (LKR)</TableHead>
                  <TableHead className="text-right">Refund (LKR)</TableHead>
                  <TableHead className="text-right">Payable Amount (LKR)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!billsLoaded ? (
                  <TableRow>
                    <TableCell colSpan={12} className="h-24 text-center text-muted-foreground">
                      Select a doctor and click Load Bills.
                    </TableCell>
                  </TableRow>
                ) : bills.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={12} className="h-24 text-center text-muted-foreground">
                      No eligible bills for this doctor.
                    </TableCell>
                  </TableRow>
                ) : (
                  bills.map((bill) => (
                    <TableRow key={bill.lineItemId}>
                      <TableCell>
                        <Checkbox
                          checked={selectedLineItemIds.has(bill.lineItemId)}
                          onCheckedChange={() => toggleLineItem(bill.lineItemId)}
                          aria-label={`Select ${bill.billNumber} ${bill.description}`}
                        />
                      </TableCell>
                      <TableCell className="font-medium whitespace-nowrap">
                        {bill.billNumber}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{bill.bxtNumber}</TableCell>
                      <TableCell>{bill.patientName}</TableCell>
                      <TableCell>
                        <StatusBadge status={bill.billStatus} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {format(new Date(bill.admissionDate), 'dd MMM yyyy')}
                      </TableCell>
                      <TableCell>{bill.doctorName}</TableCell>
                      <TableCell className="max-w-[220px] truncate text-muted-foreground">
                        {bill.description}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatLkr(bill.doctorFee)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {formatLkr(bill.discount)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {formatLkr(bill.refund)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-medium">
                        {formatLkr(bill.payableAmount)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {selectedCount} of {bills.length} line item(s) selected.
            </p>
            <Button
              type="button"
              onClick={handleProcessSelected}
              disabled={selectedCount === 0}
            >
              Process Selected Bills
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 3. Payment */}
      <Card className={!paymentReady ? 'opacity-60' : undefined}>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">3. Payment</CardTitle>
          <CardDescription>
            Review amounts and confirm payment details.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div className="space-y-2">
              <Label>Total Selected Amount</Label>
              <Input
                readOnly
                value={formatLkr(totalSelectedAmount)}
                className="tabular-nums bg-muted/40"
              />
            </div>
            <div className="space-y-2">
              <Label>Net Amount</Label>
              <Input
                readOnly
                value={formatLkr(netAmount)}
                className="tabular-nums font-semibold text-emerald-700 bg-muted/40"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-md border bg-muted/20 p-4">
              <PaymentMethodFields
                value={payment}
                onChange={(next) => {
                  setPayment(next);
                  setPaymentErrors({});
                }}
                errors={paymentErrors}
                disabled={!paymentReady}
                allowedMethods={[RECEIPT_PAYMENT_METHOD.CASH]}
                onBanksError={handleBanksError}
              />
            </div>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Handed to staff</Label>
                <SearchableSelector
                  label="Handed to staff"
                  placeholder="Select staff (optional)"
                  value={handedStaffId || '__all__'}
                  defaultValue="__all__"
                  options={[{ id: '__all__', name: 'None' }, ...staff]}
                  onChange={(value) => setHandedStaffId(value === '__all__' ? '' : value)}
                  disabled={!paymentReady}
                  className="w-full"
                />
              </div>
              <div className="space-y-2">
                <Label>Remarks</Label>
                <Textarea
                  placeholder="Enter remarks (optional)"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  disabled={!paymentReady}
                  rows={4}
                />
                <p className="text-xs text-muted-foreground">
                  Method: {paymentMethodLabel(payment.paymentMethod)}
                </p>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => router.push('/doctor-payments')}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handlePayNowClick}
              disabled={!paymentReady || submitting}
            >
              Pay Now
            </Button>
          </div>
        </CardContent>
      </Card>

      <AlertDialog open={showPayConfirm} onOpenChange={setShowPayConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm doctor payment</AlertDialogTitle>
            <AlertDialogDescription>
              You are about to process the doctor payment for {processedLineItemIds.size}{' '}
              line item{processedLineItemIds.size !== 1 ? 's' : ''} via{' '}
              <strong>{paymentMethodLabel(payment.paymentMethod)}</strong>. This will create a
              receipt and mark the selected fee lines as paid to the doctor.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="rounded-lg border bg-muted/40 px-4 py-3 text-sm space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">Amount</span>
            </div>
            <dl className="space-y-2 text-foreground">
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Gross (paying this time)</dt>
                <dd className="tabular-nums font-medium">{formatLkr(totalSelectedAmount)}</dd>
              </div>
              <div className="flex justify-between gap-4 border-t border-border pt-2 mt-2">
                <dt className="font-medium">Net amount</dt>
                <dd className="tabular-nums font-semibold">{formatLkr(netAmount)}</dd>
              </div>
            </dl>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmPay();
              }}
              disabled={submitting}
              className="cursor-pointer"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Confirm & Pay — {formatLkr(netAmount)}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
