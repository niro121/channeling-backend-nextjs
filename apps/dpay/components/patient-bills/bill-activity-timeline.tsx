'use client';

import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import {
  CheckCircle2,
  Clock,
  History,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  XCircle,
} from 'lucide-react';
import { Button } from '@archmage/ui';
import type {
  BillLineItem,
  PatientBillReceipt,
  PatientBillStatus,
} from '@/types/patient-bill';
import { formatLkr } from '@/lib/patient-bills/calculations';
import {
  paymentMethodLabel,
  paymentReferenceDisplay,
} from '@/lib/receipts/helpers';
import { BillActivityLogDialog } from './bill-activity-log-dialog';

type BillActivityTimelineProps = {
  billId: string;
  relatedEntityIds?: string[];
  createdAt: string;
  createdByName?: string | null;
  updatedAt: string;
  updatedByName?: string | null;
  outstandingAmount: number;
  dueAtClose?: number | null;
  receipts?: PatientBillReceipt[];
  lineItems?: BillLineItem[];
  status?: PatientBillStatus;
  canceledAt?: string | null;
  canceledByName?: string | null;
  closedAt?: string | null;
  closedByName?: string | null;
};

const DATE_TIME_SECONDS = 'dd/MM/yyyy hh:mm:ss a';
const DATE_TIME_SECONDS_24H = 'yyyy-MM-dd HH:mm:ss';

function formatAuditSubtitle(when: string, who?: string | null) {
  const dateLabel = format(new Date(when), DATE_TIME_SECONDS);
  const name = who?.trim();
  return name ? `${dateLabel} • by ${name}` : dateLabel;
}

function billWasUpdated(
  createdAt: string,
  updatedAt: string,
  closedAt?: string | null
) {
  const updatedMs = new Date(updatedAt).getTime();
  const createdMs = new Date(createdAt).getTime();
  if (updatedMs - createdMs <= 1000) return false;
  // Close and later patient-due payments bump updatedAt; those are not "Bill Updated".
  if (closedAt) {
    const closedMs = new Date(closedAt).getTime();
    if (updatedMs >= closedMs - 1000) return false;
  }
  return true;
}

function formatPaymentMeta(
  receipt: PatientBillReceipt,
  receipts: PatientBillReceipt[]
) {
  const date = format(new Date(receipt.paymentDate), DATE_TIME_SECONDS_24H);
  const method = paymentMethodLabel(receipt.paymentMethod);
  const parts = [date, method];

  const isRefund = receipt.status === 'refund';
  if (isRefund) {
    const refundNo = receipt.receiptNumber?.trim();
    if (refundNo) parts.push(refundNo);

    const original = receipt.refundOfReceiptId
      ? receipts.find((r) => r.id === receipt.refundOfReceiptId)
      : null;
    const originalNo = original?.receiptNumber?.trim();
    if (originalNo) parts.push(`Ref ${originalNo}`);
  } else {
    const receiptNo = receipt.receiptNumber?.trim();
    if (receiptNo) parts.push(receiptNo);

    const methodRef = paymentReferenceDisplay(receipt);
    if (methodRef !== '—') parts.push(methodRef);
  }

  return parts.join(' • ');
}

type TimelineEntry = {
  key: string;
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  iconClassName?: string;
  sortAt: number;
};

type TimelineItemProps = {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  isLast?: boolean;
  iconClassName?: string;
};

function TimelineItem({
  icon,
  title,
  subtitle,
  isLast,
  iconClassName = 'bg-emerald-800 text-white',
}: TimelineItemProps) {
  return (
    <div className="relative flex gap-3 pb-6 last:pb-0">
      {!isLast && (
        <span
          className="absolute left-4 top-8 bottom-0 w-px -translate-x-1/2 bg-border"
          aria-hidden
        />
      )}
      <div
        className={`relative z-[1] flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${iconClassName}`}
      >
        {icon}
      </div>
      <div className="min-w-0 pt-0.5">
        <p className="text-sm font-semibold leading-snug">{title}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
      </div>
    </div>
  );
}

function closedBillSubtitle(
  closedAt: string | null | undefined,
  closedByName: string | null | undefined,
  dueAtClose: number | null | undefined,
  outstandingAmount: number
) {
  const due =
    dueAtClose != null && dueAtClose > 0
      ? dueAtClose
      : outstandingAmount > 0
        ? outstandingAmount
        : 0;
  const statusPart =
    due > 0
      ? `Locked • patient due ${formatLkr(due)}`
      : 'Bill is locked and cannot be modified';

  if (!closedAt) return statusPart;

  const when = format(new Date(closedAt), DATE_TIME_SECONDS_24H);
  const who = closedByName?.trim();
  return [statusPart, when, who ? `by ${who}` : null].filter(Boolean).join(' • ');
}

export function BillActivityTimeline({
  billId,
  relatedEntityIds = [],
  createdAt,
  createdByName,
  updatedAt,
  updatedByName,
  outstandingAmount,
  dueAtClose,
  receipts = [],
  lineItems = [],
  status,
  canceledAt,
  canceledByName,
  closedAt,
  closedByName,
}: BillActivityTimelineProps) {
  const [logOpen, setLogOpen] = useState(false);
  const createdSubtitle = formatAuditSubtitle(createdAt, createdByName);
  const paymentEvents = [...receipts].sort(
    (a, b) => new Date(a.paymentDate).getTime() - new Date(b.paymentDate).getTime()
  );
  const isCancelled = status === 'cancelled';
  const isClosed = status === 'closed';
  const isFullySettled =
    !isCancelled && !isClosed && outstandingAmount <= 0 && paymentEvents.length > 0;
  const showUpdated = billWasUpdated(createdAt, updatedAt, closedAt);
  const relatedIdsKey = useMemo(
    () => relatedEntityIds.join(','),
    [relatedEntityIds]
  );
  const stableRelatedIds = useMemo(
    () => (relatedIdsKey ? relatedIdsKey.split(',') : []),
    [relatedIdsKey]
  );

  const items: {
    key: string;
    icon: React.ReactNode;
    title: string;
    subtitle: string;
    iconClassName?: string;
  }[] = [
    {
      key: 'created',
      icon: <Plus className="h-4 w-4" />,
      title: 'Bill Created',
      subtitle: createdSubtitle,
    },
  ];

  if (showUpdated) {
    items.push({
      key: 'updated',
      icon: <Pencil className="h-4 w-4" />,
      title: 'Bill Updated',
      subtitle: formatAuditSubtitle(updatedAt, updatedByName),
      iconClassName: 'bg-blue-600 text-white',
    });
  }

  const datedEvents: TimelineEntry[] = [];

  for (const item of lineItems) {
    const doctorLabel = item.doctorName?.trim() || 'Doctor';
    if (item.createdAt) {
      datedEvents.push({
        key: `line-added-${item.id}`,
        icon: <Plus className="h-4 w-4" />,
        title: `Doctor charge added — ${doctorLabel} — ${formatLkr(item.amount)}`,
        subtitle: formatAuditSubtitle(item.createdAt, item.createdByName),
        iconClassName: 'bg-teal-700 text-white',
        sortAt: new Date(item.createdAt).getTime(),
      });
    }
    if (item.deletedAt) {
      datedEvents.push({
        key: `line-removed-${item.id}`,
        icon: <Trash2 className="h-4 w-4" />,
        title: `Doctor charge removed — ${doctorLabel} — ${formatLkr(item.amount)}`,
        subtitle: formatAuditSubtitle(item.deletedAt, item.deletedByName),
        iconClassName: 'bg-rose-600 text-white',
        sortAt: new Date(item.deletedAt).getTime(),
      });
    }
  }

  for (const receipt of paymentEvents) {
    const isRefund = receipt.status === 'refund';
    datedEvents.push({
      key: receipt.id,
      icon: <Receipt className="h-4 w-4" />,
      title: isRefund
        ? `Refund issued — ${formatLkr(receipt.amountPaid)}`
        : `Payment received — ${formatLkr(receipt.amountPaid)}`,
      subtitle: formatPaymentMeta(receipt, receipts),
      iconClassName: isRefund ? 'bg-amber-600 text-white' : undefined,
      sortAt: new Date(receipt.paymentDate).getTime(),
    });
  }

  // Closed bills can still collect patient due, so place "Bill Closed" by closedAt
  // among payments instead of always forcing it to the end of the timeline.
  const hasDatedClose = isClosed && Boolean(closedAt);
  if (hasDatedClose && closedAt) {
    datedEvents.push({
      key: 'closed',
      icon: <CheckCircle2 className="h-4 w-4" />,
      title: 'Bill Closed',
      subtitle: closedBillSubtitle(
        closedAt,
        closedByName,
        dueAtClose,
        outstandingAmount
      ),
      iconClassName: 'bg-indigo-700 text-white',
      sortAt: new Date(closedAt).getTime(),
    });
  }

  datedEvents.sort((a, b) => a.sortAt - b.sortAt);
  for (const event of datedEvents) {
    items.push({
      key: event.key,
      icon: event.icon,
      title: event.title,
      subtitle: event.subtitle,
      iconClassName: event.iconClassName,
    });
  }

  if (isCancelled) {
    const when = canceledAt
      ? format(new Date(canceledAt), DATE_TIME_SECONDS_24H)
      : null;
    const who = canceledByName?.trim();
    const subtitleParts = [when, who ? `by ${who}` : null].filter(Boolean);

    items.push({
      key: 'cancelled',
      icon: <XCircle className="h-4 w-4" />,
      title: 'Bill Cancelled',
      subtitle: subtitleParts.join(' • ') || 'Cancelled',
      iconClassName: 'bg-red-600 text-white',
    });
  } else if (isClosed && !hasDatedClose) {
    // Legacy closed bills without closedAt keep the previous terminal placement.
    items.push({
      key: 'closed',
      icon: <CheckCircle2 className="h-4 w-4" />,
      title: 'Bill Closed',
      subtitle: closedBillSubtitle(
        closedAt,
        closedByName,
        dueAtClose,
        outstandingAmount
      ),
      iconClassName: 'bg-indigo-700 text-white',
    });
  } else if (isFullySettled) {
    const lastPayment = paymentEvents[paymentEvents.length - 1];
    items.push({
      key: 'settled',
      icon: <CheckCircle2 className="h-4 w-4" />,
      title: 'Fully Settled',
      subtitle: lastPayment
        ? `Ready to close • ${format(new Date(lastPayment.paymentDate), DATE_TIME_SECONDS_24H)}`
        : 'Ready to close',
    });
  } else if (status === 'draft') {
    items.push({
      key: 'draft',
      icon: <Clock className="h-4 w-4" />,
      title: 'Awaiting doctor charges',
      subtitle: 'Draft admission — add line items to continue billing',
      iconClassName: 'bg-sky-600 text-white',
    });
  } else if (outstandingAmount > 0) {
    items.push({
      key: 'awaiting',
      icon: <Clock className="h-4 w-4" />,
      title: `Awaiting ${formatLkr(outstandingAmount)}`,
      subtitle: 'Outstanding balance remaining',
      iconClassName: 'bg-orange-500 text-white',
    });
  }

  return (
    <>
      <div className="rounded-lg border bg-card shadow-sm">
        <div className="flex items-center justify-between gap-3 border-b p-5">
          <h2 className="text-base font-semibold">Activity Timeline</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
            title="View full activity log"
            onClick={() => setLogOpen(true)}
          >
            <History className="h-4 w-4" />
            <span className="sr-only">View full activity log</span>
          </Button>
        </div>

        <div className="p-5">
          {items.map((item, index) => (
            <TimelineItem
              key={item.key}
              icon={item.icon}
              title={item.title}
              subtitle={item.subtitle}
              iconClassName={item.iconClassName}
              isLast={index === items.length - 1}
            />
          ))}
        </div>
      </div>

      <BillActivityLogDialog
        open={logOpen}
        onOpenChange={setLogOpen}
        billId={billId}
        relatedEntityIds={stableRelatedIds}
      />
    </>
  );
}
