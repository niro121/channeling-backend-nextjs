'use client';

import { Checkbox, Label } from '@archmage/ui';
import {
  BILL_APPROVAL_CONFIRMATIONS,
  type BillApprovalConfirmations
} from '@/types/patient-bill-approval-request';

type BillApprovalConfirmationsFieldProps = {
  idPrefix: string;
  value: BillApprovalConfirmations;
  onChange: (next: BillApprovalConfirmations) => void;
  disabled?: boolean;
};

export function requiredBillApprovalConfirmationsChecked(value: BillApprovalConfirmations): boolean {
  return BILL_APPROVAL_CONFIRMATIONS.every((item) => !item.required || value[item.id]);
}

/** Checklist the requester ticks before sending a cancel / refund request. */
export function BillApprovalConfirmationsField({
  idPrefix,
  value,
  onChange,
  disabled
}: BillApprovalConfirmationsFieldProps) {
  return (
    <div className="space-y-2 rounded-md border border-border/60 bg-muted/20 p-3">
      <p className="text-xs font-medium">Before you send this request</p>
      {BILL_APPROVAL_CONFIRMATIONS.map((item) => {
        const id = `${idPrefix}-${item.id}`;
        return (
          <div key={item.id} className="flex items-start gap-2">
            <Checkbox
              id={id}
              checked={value[item.id]}
              disabled={disabled}
              onCheckedChange={(checked) => onChange({ ...value, [item.id]: checked === true })}
            />
            <Label htmlFor={id} className="cursor-pointer text-xs font-normal leading-snug">
              {item.label}
              {item.required ? <span className="text-destructive"> *</span> : null}
            </Label>
          </div>
        );
      })}
    </div>
  );
}
