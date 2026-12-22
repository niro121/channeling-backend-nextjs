'use client';

import { useState } from 'react';
import { format } from 'date-fns';
import { SearchIcon } from 'lucide-react';
import {
  Badge,
  BackButton,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from '@archmage/ui';
import {
  exportApprovalRequestsReportData,
  getApprovalRequestsReportData,
} from '@/app/actions/reports/approval-requests-report.action';
import { ExportWrapper } from '../../export-wrapper';
import {
  DateTimeRangePicker,
  getDefaultDateTimeRange,
} from '@/components/common/date-time-range-picker';
import { formatLkr } from '@/lib/patient-bills/calculations';
import type {
  ApprovalRequestsReportExportRow,
  ApprovalRequestsReportQuery,
  ApprovalRequestsReportRow,
} from '@/types/approval-requests-report';

type Props = {
  initialUserOptions: Array<{ id: string; name: string }>;
  capLabel: string;
};

const DATE_FIELD_OPTIONS = [
  { id: 'requested', name: 'Requested date' },
  { id: 'decided', name: 'Decision date' },
];

const TYPE_OPTIONS = [
  { id: 'bill_cancel', name: 'Bill cancellation' },
  { id: 'receipt_cancel', name: 'Payment cancellation' },
  { id: 'overpayment_refund', name: 'Excess refund' },
  { id: 'original_copy', name: 'Original copy' },
  { id: 'bill_edit', name: 'Bill edit' },
];

const STATUS_OPTIONS = [
  { id: 'pending', name: 'Pending' },
  { id: 'approved', name: 'Approved' },
  { id: 'rejected', name: 'Rejected' },
  { id: 'withdrawn', name: 'Withdrawn' },
  { id: 'completed', name: 'Completed' },
];

const EXPORT_COLUMNS = [
  'No.',
  'Requested Time',
  'Type',
  'Payment mode',
  'Details',
  'Amount',
  'Requested by',
  'Status',
  'Approved by',
  'Approved at',
  'Rejected by',
  'Rejected at',
  'Withdraw Time',
  'Completed at',
  'Completed reference',
  'Remarks',
  'Reject reason',
];

const EXPORT_KEYS: (keyof ApprovalRequestsReportExportRow)[] = [
  'no',
  'requestedAt',
  'type',
  'paymentMode',
  'details',
  'amount',
  'requestedBy',
  'status',
  'approvedBy',
  'approvedAt',
  'rejectedBy',
  'rejectedAt',
  'withdrawnAt',
  'completedAt',
  'completedReference',
  'remarks',
  'rejectReason',
];

function statusBadgeVariant(
  status: string
): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'approved' || status === 'completed') return 'default';
  if (status === 'rejected') return 'destructive';
  if (status === 'pending') return 'outline';
  return 'secondary';
}

function dash(value: string | null | undefined): string {
  const s = (value ?? '').trim();
  return s || '—';
}

function formatDt(value: Date | null | undefined): string {
  return value ? format(new Date(value), 'yyyy-MM-dd HH:mm') : '—';
}

export default function ApprovalRequestsReportContent({ initialUserOptions, capLabel }: Props) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<ApprovalRequestsReportRow[]>([]);
  const [searched, setSearched] = useState(false);

  const [fromDate, setFromDate] = useState(() => getDefaultDateTimeRange().from);
  const [toDate, setToDate] = useState(() => getDefaultDateTimeRange().to);
  const [dateField, setDateField] = useState('requested');
  const [type, setType] = useState('__all__');
  const [status, setStatus] = useState('__all__');
  const [requestedById, setRequestedById] = useState('__all__');
  const [decidedById, setDecidedById] = useState('__all__');

  const buildQuery = (): ApprovalRequestsReportQuery => ({
    dateFrom: fromDate,
    dateTo: toDate,
    dateField,
    type,
    status,
    requestedById,
    decidedById,
  });

  const fetchReportData = async () => {
    if (!fromDate || !toDate) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Please select both from and to date & time',
      });
      return;
    }

    setLoading(true);
    try {
      const result = await getApprovalRequestsReportData(buildQuery());
      if (result.success) {
        setRows(result.data);
        setSearched(true);
      } else {
        toast({
          variant: 'destructive',
          title: 'Error',
          description: result.message || 'Failed to fetch report data',
        });
        setRows([]);
        setSearched(false);
      }
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error instanceof Error ? error.message : 'Failed to fetch report data',
      });
      setRows([]);
      setSearched(false);
    } finally {
      setLoading(false);
    }
  };

  const handleExport = async () => {
    if (!fromDate || !toDate) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Please select both from and to date & time',
      });
      return { success: false, message: 'Please select date & time range' };
    }
    return exportApprovalRequestsReportData(buildQuery());
  };

  const totalAmount = rows.reduce((sum, row) => sum + (row.amount ?? 0), 0);
  const fileDate = (value: string, fallback: string) => value.slice(0, 10) || fallback;

  return (
    <div className="space-y-6">
      <BackButton href="/reports" label="Back to Reports" />

      <Card>
        <CardHeader>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="text-2xl font-bold">Approval Requests Report</CardTitle>
              <CardDescription className="mt-1">
                View Approval Center bill cancellations, payment cancellations, excess refunds,
                original copies, and bill edits. Filter by period, type, status, requester, and who
                approved or rejected. Display is capped at {capLabel} records; use Export for
                PDF/Excel/Print.
              </CardDescription>
            </div>
            <div className="flex gap-2 shrink-0">
              <ExportWrapper<ApprovalRequestsReportExportRow>
                serverData={handleExport}
                columns={EXPORT_COLUMNS}
                keys={EXPORT_KEYS}
                title="Approval Requests Report"
                fileName={`approval-requests-${fileDate(fromDate, 'from')}-to-${fileDate(toDate, 'to')}`}
                showPrintButton
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-4">
            <DateTimeRangePicker
              label="Date & Time Range"
              from={fromDate}
              to={toDate}
              onChange={({ from, to }) => {
                setFromDate(from ?? '');
                setToDate(to ?? '');
              }}
            />

            <div className="space-y-2">
              <Label>Date applies to</Label>
              <Select value={dateField} onValueChange={setDateField}>
                <SelectTrigger className="w-[180px] h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DATE_FIELD_OPTIONS.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Type</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger className="w-[200px] h-9">
                  <SelectValue placeholder="All types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">All types</SelectItem>
                  {TYPE_OPTIONS.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="w-[160px] h-9">
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">All statuses</SelectItem>
                  {STATUS_OPTIONS.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Requested by</Label>
              <Select value={requestedById} onValueChange={setRequestedById}>
                <SelectTrigger className="w-[220px] h-9">
                  <SelectValue placeholder="All users" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">All users</SelectItem>
                  {initialUserOptions.map((user) => (
                    <SelectItem key={user.id} value={user.id}>
                      {user.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Decided by</Label>
              <Select value={decidedById} onValueChange={setDecidedById}>
                <SelectTrigger className="w-[220px] h-9">
                  <SelectValue placeholder="All users" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">All users</SelectItem>
                  {initialUserOptions.map((user) => (
                    <SelectItem key={user.id} value={user.id}>
                      {user.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Button
              onClick={fetchReportData}
              disabled={loading || !fromDate || !toDate}
              className="gap-2"
            >
              <SearchIcon className="h-4 w-4" />
              Search
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Approval requests</CardTitle>
              <CardDescription>
                {loading
                  ? 'Loading...'
                  : rows.length > 0
                    ? `Showing ${rows.length} request${rows.length === 1 ? '' : 's'}`
                    : searched
                      ? 'No approval requests found for the selected filters.'
                      : 'No approval requests found. Select filters and click Search.'}
              </CardDescription>
            </div>
            {rows.length > 0 ? (
              <div className="text-sm">
                <span className="text-muted-foreground">Total Amount </span>
                <span className="font-bold tabular-nums">{formatLkr(totalAmount)}</span>
              </div>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">Loading...</div>
          ) : rows.length === 0 ? (
            <div className="rounded-md border border-dashed px-6 py-10 text-center">
              <p className="text-sm font-medium">No results</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Select filters and click Search to load approval requests.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    {EXPORT_COLUMNS.map((column) => (
                      <TableHead key={column} className={column === 'Amount' ? 'text-right' : ''}>
                        {column}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row, index) => (
                    <TableRow key={row.id}>
                      <TableCell className="text-center tabular-nums">{index + 1}</TableCell>
                      <TableCell className="min-w-[140px] tabular-nums">
                        {formatDt(row.requestedAt)}
                      </TableCell>
                      <TableCell>{row.typeLabel}</TableCell>
                      <TableCell>{dash(row.paymentMode)}</TableCell>
                      <TableCell>
                        <div className="max-w-[260px]">
                          <div className="truncate" title={row.details}>
                            {dash(row.details)}
                          </div>
                          {row.detailsSub ? (
                            <div
                              className="truncate text-xs text-muted-foreground"
                              title={row.detailsSub}
                            >
                              {row.detailsSub}
                            </div>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.amount != null ? formatLkr(row.amount) : '—'}
                      </TableCell>
                      <TableCell>{dash(row.requestedByName)}</TableCell>
                      <TableCell>
                        <Badge variant={statusBadgeVariant(row.status)}>{row.statusLabel}</Badge>
                      </TableCell>
                      <TableCell>{dash(row.approvedByName)}</TableCell>
                      <TableCell className="tabular-nums">{formatDt(row.approvedAt)}</TableCell>
                      <TableCell>{dash(row.rejectedByName)}</TableCell>
                      <TableCell className="tabular-nums">{formatDt(row.rejectedAt)}</TableCell>
                      <TableCell className="tabular-nums">{formatDt(row.withdrawnAt)}</TableCell>
                      <TableCell className="tabular-nums">{formatDt(row.completedAt)}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {dash(row.completedReference)}
                      </TableCell>
                      <TableCell>
                        {row.remarks?.trim() ? (
                          <div className="max-w-[180px] truncate" title={row.remarks}>
                            {row.remarks}
                          </div>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell>
                        {row.rejectReason?.trim() ? (
                          <div
                            className="max-w-[180px] truncate text-destructive"
                            title={row.rejectReason}
                          >
                            {row.rejectReason}
                          </div>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="font-semibold bg-muted/50">
                    <TableCell colSpan={5} className="text-left">
                      Total
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatLkr(totalAmount)}
                    </TableCell>
                    <TableCell colSpan={11} />
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
