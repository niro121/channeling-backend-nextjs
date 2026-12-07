'use client';

import { ColumnDef } from '@tanstack/react-table';
import { Badge } from '@archmage/ui';
import {
  CONFIRMATION_RECOMMENDATION_LABELS,
  CONFIRMATION_REVIEW_STATUS_LABELS,
  type ConfirmationReviewRecord,
  type ConfirmationReviewStatus
} from '@/types/performance';
import ConfirmationReviewRecordActions from './record-actions';

const statusClassName: Record<ConfirmationReviewStatus, string> = {
  draft: 'border-0 bg-slate-100 text-slate-700 hover:bg-slate-100',
  pending_review: 'border-0 bg-amber-100 text-amber-800 hover:bg-amber-100',
  approved: 'border-0 bg-emerald-100 text-emerald-800 hover:bg-emerald-100',
  completed: 'border-0 bg-green-100 text-green-800 hover:bg-green-100',
  pending_approval:
    'border-0 bg-orange-100 text-orange-800 hover:bg-orange-100',
  overdue: 'border-0 bg-red-100 text-red-700 hover:bg-red-100'
};

export const CONFIRMATION_REVIEW_EXPORT_COLUMNS = [
  'Staff Code',
  'Staff Name',
  'Department',
  'Designation',
  'Joining Date',
  'Probation End Date',
  'Review Due Date',
  'Reviewer',
  'Review Date',
  'Recommendation',
  'Confirmation Status'
] as const;

export const CONFIRMATION_REVIEW_EXPORT_KEYS = [
  'staffCode',
  'staffName',
  'department',
  'designation',
  'joiningDate',
  'probationEndDate',
  'reviewDueDate',
  'reviewer',
  'reviewDate',
  'recommendation',
  'confirmationStatus'
] as const;

const dateCell = (value: string) => (
  <span className="whitespace-nowrap tabular-nums">{value || '—'}</span>
);

export const confirmationReviewColumns: ColumnDef<ConfirmationReviewRecord>[] =
  [
    {
      accessorKey: 'staffCode',
      header: () => <div className="whitespace-nowrap">Staff Code</div>,
      cell: ({ row }) => (
        <span className="whitespace-nowrap font-medium">
          {row.original.staffCode}
        </span>
      )
    },
    {
      accessorKey: 'staffName',
      header: () => <div className="whitespace-nowrap">Staff Name</div>,
      cell: ({ row }) => (
        <span className="whitespace-nowrap font-medium">
          {row.original.staffName}
        </span>
      )
    },
    {
      accessorKey: 'department',
      header: 'Department',
      cell: ({ row }) => (
        <span className="whitespace-nowrap">{row.original.department}</span>
      )
    },
    {
      accessorKey: 'designation',
      header: 'Designation',
      cell: ({ row }) => (
        <span className="whitespace-nowrap">{row.original.designation}</span>
      )
    },
    {
      accessorKey: 'joiningDate',
      header: () => <div className="whitespace-nowrap">Joining Date</div>,
      cell: ({ row }) => dateCell(row.original.joiningDate)
    },
    {
      accessorKey: 'probationEndDate',
      header: () => <div className="whitespace-nowrap">Probation End Date</div>,
      cell: ({ row }) => dateCell(row.original.probationEndDate)
    },
    {
      accessorKey: 'reviewDueDate',
      header: () => <div className="whitespace-nowrap">Review Due Date</div>,
      cell: ({ row }) => dateCell(row.original.reviewDueDate)
    },
    {
      accessorKey: 'reviewer',
      header: 'Reviewer',
      cell: ({ row }) => (
        <span className="whitespace-nowrap">{row.original.reviewer}</span>
      )
    },
    {
      accessorKey: 'reviewDate',
      header: () => <div className="whitespace-nowrap">Review Date</div>,
      cell: ({ row }) => dateCell(row.original.reviewDate)
    },
    {
      accessorKey: 'recommendation',
      header: 'Recommendation',
      cell: ({ row }) => {
        const recommendation = row.original.recommendation;
        return (
          <span className="whitespace-nowrap">
            {recommendation
              ? CONFIRMATION_RECOMMENDATION_LABELS[recommendation]
              : '—'}
          </span>
        );
      }
    },
    {
      accessorKey: 'confirmationStatus',
      header: () => <div className="whitespace-nowrap">Confirmation Status</div>,
      cell: ({ row }) => {
        const status = row.original.confirmationStatus;
        return (
          <Badge variant="secondary" className={statusClassName[status]}>
            {CONFIRMATION_REVIEW_STATUS_LABELS[status]}
          </Badge>
        );
      }
    },
    {
      id: 'actions',
      header: () => <div className="text-right">Actions</div>,
      cell: ({ row }) => (
        <ConfirmationReviewRecordActions record={row.original} />
      ),
      enableHiding: false
    }
  ];
