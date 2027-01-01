'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Combobox } from '@/components/common/combobox';
import { Selector } from '@/components/common/selector';
import { FileSpreadsheet, FileText, Loader2, Printer, SearchIcon } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/hooks/use-toast';
import { getPreviousDayWhtAmountData } from '@/app/actions/reports/previous-day-wht-amount.report.action';
import type {
  PreviousDayWhtAmountContentProps,
  PreviousDayWhtAmountRow,
} from '@/types/reports/previous-day-wht-amount';
import {
  PREVIOUS_DAY_WHT_DATE_TYPE_OPTIONS,
  PREVIOUS_DAY_WHT_FEE_MODE_OPTIONS,
} from '@/types/reports/previous-day-wht-amount';
import { withAllBranchesOptions } from '@/lib/report-branch-options';
import { formatExportFileName } from '@/lib/utils';
import { ReportGenerationDetailsCard } from '@/components/common/report-generation-details';
import {
  ReportPrintLayout,
  downloadBrandedReportExcel,
  downloadBrandedReportPdf,
  toBrandedPdfSummaryItems,
} from '@/components/common/report-print';
import type { ReportPrintSummaryItem } from '@/components/common/report-print';
import { ReportEmptyStateCard } from '@/components/common/report-empty-state';

/** Default to yesterday (YYYY-MM-DD). */
function defaultReportDate() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDayLabel(reportDate: string) {
  const day = reportDate.trim().slice(0, 10);
  if (!day) return reportDate;
  return `${day} 00:00 – ${day} 23:59`;
}

const money = (n: number) =>
  Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const REPORT_TITLE = 'Channel Income Report';

export default function PreviousDayWhtAmountReportContent({
  locationOptions,
  currentUserName,
}: PreviousDayWhtAmountContentProps) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [loadingExcel, setLoadingExcel] = useState(false);
  const [rows, setRows] = useState<PreviousDayWhtAmountRow[]>([]);
  const [totals, setTotals] = useState<PreviousDayWhtAmountRow | null>(null);
  const [whtAmount, setWhtAmount] = useState(0);
  const [netTotal, setNetTotal] = useState(0);
  const [reportMeta, setReportMeta] = useState<{
    reportDate: string;
    branchLabel: string;
    feeModeLabel: string;
    generatedBy: string;
    generatedAt: string;
  } | null>(null);

  const [reportDate, setReportDate] = useState(defaultReportDate());
  const [locationId, setLocationId] = useState('__all__');
  const [feeMode, setFeeMode] = useState<'all' | 'hospital_fee_only' | 'professional_fee_only'>(
    'hospital_fee_only'
  );

  const branchOptions = withAllBranchesOptions(locationOptions);
  const optionListsLoading = false;

  const onSearch = async () => {
    if (optionListsLoading) {
      toast({ variant: 'destructive', title: 'Please wait', description: 'Filter options are still loading.' });
      return;
    }
    if (!reportDate?.trim()) {
      toast({ variant: 'destructive', title: 'Date required', description: 'Select a report date.' });
      return;
    }
    setLoading(true);
    try {
      const res = await getPreviousDayWhtAmountData({
        reportDate,
        locationId: locationId !== '__all__' ? locationId : undefined,
        feeMode,
      });
      if (!res.success) {
        toast({ variant: 'destructive', title: 'Error', description: res.message || 'Failed to load report' });
        setRows([]);
        setTotals(null);
        setWhtAmount(0);
        setNetTotal(0);
        setReportMeta(null);
        return;
      }
      setRows(res.data ?? []);
      setTotals(res.totals ?? null);
      setWhtAmount(Number(res.whtAmount ?? 0));
      setNetTotal(Number(res.netTotal ?? 0));
      setReportMeta({
        reportDate,
        branchLabel: branchOptions.find((o) => o.id === locationId)?.name ?? 'All Branches',
        feeModeLabel:
          feeMode === 'hospital_fee_only'
            ? 'Hospital Fee Only'
            : feeMode === 'professional_fee_only'
              ? 'Professional Fee Only'
              : 'All',
        generatedBy: currentUserName,
        generatedAt: new Date().toLocaleString(),
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to load report';
      toast({ variant: 'destructive', title: 'Error', description: msg });
      setRows([]);
      setTotals(null);
      setWhtAmount(0);
      setNetTotal(0);
      setReportMeta(null);
    } finally {
      setLoading(false);
    }
  };

  const renderReportMetaCard = () =>
    reportMeta ? (
      <ReportGenerationDetailsCard
        items={[
          {
            label: 'Filters',
            value: (
              <>
                <div>
                  Date Type: Session Date | Day: {formatDayLabel(reportMeta.reportDate)}
                </div>
                <div>
                  Branch: {reportMeta.branchLabel} | Fee Type: {reportMeta.feeModeLabel}
                </div>
              </>
            ),
            smColSpan: 2,
          },
          { label: 'Generated by', value: <span className="font-semibold">{reportMeta.generatedBy}</span> },
          { label: 'Generated at', value: <span className="font-semibold">{reportMeta.generatedAt}</span> },
        ]}
      />
    ) : null;

  const buildSummaryItems = (meta: NonNullable<typeof reportMeta>): ReportPrintSummaryItem[] => [
    { label: 'Period', value: formatDayLabel(meta.reportDate) },
    { label: 'Date Type', value: 'Session Date' },
    { label: 'Branch', value: meta.branchLabel },
    { label: 'Fee Type', value: meta.feeModeLabel },
    { label: 'Generated By', value: meta.generatedBy },
    { label: 'Generated At', value: meta.generatedAt },
  ];

  const handlePrint = () => window.print();

  const footerRowsForExport = (totalsRow: PreviousDayWhtAmountRow | null) => {
    const out: Array<{
      no: string;
      bookingType: string;
      totalChannel: string;
      discount: string;
      cancel: string;
      refund: string;
      nettAmount: string;
    }> = [];
    if (totalsRow) {
      out.push({
        no: '',
        bookingType: totalsRow.bookingType,
        totalChannel: money(totalsRow.totalChannel),
        discount: money(totalsRow.discount),
        cancel: money(totalsRow.cancel),
        refund: money(totalsRow.refund),
        nettAmount: money(totalsRow.nettAmount),
      });
    }
    out.push({
      no: '',
      bookingType: 'WHT Amount',
      totalChannel: '',
      discount: '',
      cancel: '',
      refund: '',
      nettAmount: money(whtAmount),
    });
    out.push({
      no: '',
      bookingType: 'Net Total',
      totalChannel: '',
      discount: '',
      cancel: '',
      refund: '',
      nettAmount: money(netTotal),
    });
    return out;
  };

  const handleDownloadPdf = async () => {
    if (rows.length === 0) {
      toast({ variant: 'destructive', title: 'No data', description: 'Run a search first to download PDF.' });
      return;
    }
    if (!reportMeta) {
      toast({ variant: 'destructive', title: 'No data', description: 'Run a search first to download PDF.' });
      return;
    }
    const data = [
      ...rows.map((r, idx) => ({
        no: String(idx + 1),
        bookingType: r.bookingType,
        totalChannel: money(r.totalChannel),
        discount: money(r.discount),
        cancel: money(r.cancel),
        refund: money(r.refund),
        nettAmount: money(r.nettAmount),
      })),
      ...footerRowsForExport(totals),
    ];
    await downloadBrandedReportPdf({
      reportName: REPORT_TITLE,
      summaryItems: toBrandedPdfSummaryItems(buildSummaryItems(reportMeta)),
      generatedAt: reportMeta.generatedAt,
      data,
      columns: ['#', 'Booking Type', 'Total Channel', 'Discount', 'Cancel', 'Refund', 'Nett Amount'],
      keys: ['no', 'bookingType', 'totalChannel', 'discount', 'cancel', 'refund', 'nettAmount'],
      fileName: `${formatExportFileName('channel-income-report')}.pdf`,
      orientation: 'portrait',
      compactTable: true,
    });
  };

  const handleDownloadExcel = async () => {
    if (rows.length === 0 || !reportMeta) {
      toast({ variant: 'destructive', title: 'No data', description: 'Run a search first to download Excel.' });
      return;
    }
    setLoadingExcel(true);
    try {
      type ExcelRow = {
        no: number | null;
        bookingType: string;
        totalChannel: number | null;
        discount: number | null;
        cancel: number | null;
        refund: number | null;
        nettAmount: number;
      };
      const data: ExcelRow[] = [
        ...rows.map((r, idx) => ({
          no: idx + 1,
          bookingType: r.bookingType,
          totalChannel: r.totalChannel,
          discount: r.discount,
          cancel: r.cancel,
          refund: r.refund,
          nettAmount: r.nettAmount,
        })),
        ...(totals
          ? [
              {
                no: null,
                bookingType: totals.bookingType,
                totalChannel: totals.totalChannel,
                discount: totals.discount,
                cancel: totals.cancel,
                refund: totals.refund,
                nettAmount: totals.nettAmount,
              },
            ]
          : []),
        {
          no: null,
          bookingType: 'WHT Amount',
          totalChannel: null,
          discount: null,
          cancel: null,
          refund: null,
          nettAmount: whtAmount,
        },
        {
          no: null,
          bookingType: 'Net Total',
          totalChannel: null,
          discount: null,
          cancel: null,
          refund: null,
          nettAmount: netTotal,
        },
      ];
      await downloadBrandedReportExcel({
        reportName: REPORT_TITLE,
        summaryItems: toBrandedPdfSummaryItems(buildSummaryItems(reportMeta)),
        generatedAt: reportMeta.generatedAt,
        data,
        columns: ['#', 'Booking Type', 'Total Channel', 'Discount', 'Cancel', 'Refund', 'Nett Amount'],
        keys: ['no', 'bookingType', 'totalChannel', 'discount', 'cancel', 'refund', 'nettAmount'],
        columnNumberFormats: [
          '0',
          undefined,
          '#,##0.00',
          '#,##0.00',
          '#,##0.00',
          '#,##0.00',
          '#,##0.00',
        ],
        fileName: `${formatExportFileName('channel-income-report')}.xlsx`,
        sheetName: REPORT_TITLE,
        orientation: 'portrait',
        compactTable: true,
      });
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Excel export failed',
        description: error instanceof Error ? error.message : 'Unable to generate Excel.',
      });
    } finally {
      setLoadingExcel(false);
    }
  };

  return (
    <div className="w-full py-2 space-y-3 previous-day-wht-print-root">
      <style>{`
        @media print {
          .previous-day-wht-print-root {
            width: 100% !important;
            max-width: none !important;
            margin-left: 0 !important;
            margin-right: 0 !important;
            padding-left: 0 !important;
            padding-right: 0 !important;
          }
          .previous-day-wht-print-root .rpt-print-root,
          .previous-day-wht-print-root .rpt-print-body,
          .previous-day-wht-print-root .rpt-print-header,
          .previous-day-wht-print-root .rpt-print-summary {
            width: 100% !important;
            max-width: none !important;
            box-sizing: border-box !important;
          }
          .previous-day-wht-print-root > div {
            width: 100% !important;
            max-width: none !important;
            margin-left: 0 !important;
            margin-right: 0 !important;
          }
          .previous-day-wht-print-root .rpt-print-body .overflow-x-auto,
          .previous-day-wht-print-root .rpt-print-body .overflow-auto,
          .previous-day-wht-print-root .rpt-print-body .overflow-hidden,
          .previous-day-wht-print-root .rpt-print-body .rounded-md {
            overflow: visible !important;
            width: 100% !important;
            max-width: none !important;
            border: none !important;
            border-radius: 0 !important;
            box-shadow: none !important;
          }

          .previous-day-wht-print-root .rpt-print-root table.pdw-print-table {
            table-layout: fixed !important;
            width: 100% !important;
            max-width: 100% !important;
            border-collapse: collapse !important;
            border: 0.5pt solid #000 !important;
          }
          .previous-day-wht-print-root .rpt-print-root table.pdw-print-table th,
          .previous-day-wht-print-root .rpt-print-root table.pdw-print-table td {
            width: auto !important;
            font-size: 5.5pt !important;
            font-weight: 400 !important;
            padding: 0.7mm !important;
            line-height: 1.15 !important;
            text-align: left !important;
            white-space: normal !important;
            word-break: break-word !important;
            overflow-wrap: anywhere !important;
            overflow: hidden !important;
            border: 0.5pt solid #000 !important;
            color: #000 !important;
            background: #fff !important;
            vertical-align: middle !important;
            box-sizing: border-box !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .previous-day-wht-print-root .rpt-print-root table.pdw-print-table thead th {
            font-size: 5pt !important;
            font-weight: 700 !important;
            background: #e8e8e8 !important;
          }
          .previous-day-wht-print-root .rpt-print-root table.pdw-print-table th:first-child,
          .previous-day-wht-print-root .rpt-print-root table.pdw-print-table td:first-child {
            border-left: 0.7pt solid #000 !important;
          }
          .previous-day-wht-print-root .rpt-print-root table.pdw-print-table th:last-child,
          .previous-day-wht-print-root .rpt-print-root table.pdw-print-table td:last-child {
            border-right: 0.7pt solid #000 !important;
          }
          .previous-day-wht-print-root .rpt-print-root tr.rpt-print-total td {
            font-weight: 700 !important;
            background: #f3f3f3 !important;
          }
          .previous-day-wht-print-root .rpt-print-root tr {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
        }
      `}</style>
      <Card className="print:shadow-none print:border-0 print:bg-white">
        <CardHeader className="pb-2 print:hidden">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
              <CardTitle className="text-xl font-bold">{REPORT_TITLE}</CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Session-day income by booking channel type. Cancel, refund, and WHT follow the receipt day. A WHT cancel subtracts on the cancel receipt day. Net Total includes WHT.
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={handlePrint} className="gap-2">
                <Printer />
                Print
              </Button>
              <Button variant="outline" size="sm" onClick={handleDownloadPdf} className="gap-2">
                <FileText />
                PDF
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void handleDownloadExcel();
                }}
                disabled={loadingExcel}
                className="gap-2"
              >
                {loadingExcel ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileSpreadsheet className="h-4 w-4" />
                )}
                Excel
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4 items-start mb-4 pb-3 border-b print:hidden">
            <div className="flex flex-wrap items-end gap-3">
              <Selector
                label="Date Type"
                options={PREVIOUS_DAY_WHT_DATE_TYPE_OPTIONS.map((x) => ({ id: x.id, name: x.name }))}
                value="session_date"
                showDefaultOption={false}
                disabled
                onChange={() => undefined}
              />
              <div className="w-[200px]">
                <label className="text-sm font-semibold mb-2 block">Date</label>
                <Input
                  type="date"
                  value={reportDate}
                  onChange={(e) => setReportDate(e.target.value)}
                  className="h-10 w-full py-0"
                />
              </div>
              <Selector
                label="Fee Type"
                options={PREVIOUS_DAY_WHT_FEE_MODE_OPTIONS.map((x) => ({ id: x.id, name: x.name }))}
                value={feeMode}
                showDefaultOption={false}
                onChange={(v) =>
                  setFeeMode((v as 'all' | 'hospital_fee_only' | 'professional_fee_only') ?? 'hospital_fee_only')
                }
              />
              <Combobox
                label="All Branches"
                options={branchOptions}
                value={locationId}
                defaultValue="__all__"
                clearable
                onChange={(v) => setLocationId(v ?? '__all__')}
                loading={optionListsLoading}
              />
              <Button onClick={onSearch} disabled={loading || optionListsLoading} className="gap-2">
                <SearchIcon className="h-4 w-4" />
                Search
              </Button>
            </div>
          </div>

          {loading ? (
            <div className="text-center py-8">Loading...</div>
          ) : !reportMeta ? (
            <div className="print:hidden">
              <ReportEmptyStateCard
                title="Run a search to view results"
                description="Select filters and click Search."
              />
            </div>
          ) : rows.length === 0 ? (
            <div className="print:hidden">
              <ReportEmptyStateCard
                title="No results"
                description="No data available. Apply filters and click Search."
              />
            </div>
          ) : (
            <ReportPrintLayout
              reportName={REPORT_TITLE}
              pageSize="A4 portrait"
              pageMargins="7mm 5mm 18mm"
              generatedAt={reportMeta.generatedAt}
              summaryItems={buildSummaryItems(reportMeta)}
            >
              <div className="space-y-3">
                <div className="print:hidden">{renderReportMetaCard()}</div>
                <div className="rounded-md border overflow-x-auto">
                  <Table className="pdw-print-table text-[11px] [&_th]:px-1.5 [&_td]:px-1.5 [&_th]:border-r [&_th:last-child]:border-r-0 [&_td]:border-r [&_td:last-child]:border-r-0">
                    <TableHeader>
                      <TableRow className="bg-muted/40 text-muted-foreground">
                        <TableHead className="text-center font-semibold w-10">#</TableHead>
                        <TableHead className="font-semibold">Booking Type</TableHead>
                        <TableHead className="text-right font-semibold">Total Channel</TableHead>
                        <TableHead className="text-right font-semibold">Discount</TableHead>
                        <TableHead className="text-right font-semibold">Cancel</TableHead>
                        <TableHead className="text-right font-semibold">Refund</TableHead>
                        <TableHead className="text-right font-semibold">Nett Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((r, idx) => (
                        <TableRow key={r.key} className="border-b border-border/50">
                          <TableCell className="text-center tabular-nums">{idx + 1}</TableCell>
                          <TableCell>{r.bookingType}</TableCell>
                          <TableCell className="text-right tabular-nums">{money(r.totalChannel)}</TableCell>
                          <TableCell className="text-right tabular-nums">{money(r.discount)}</TableCell>
                          <TableCell className="text-right tabular-nums">{money(r.cancel)}</TableCell>
                          <TableCell className="text-right tabular-nums">{money(r.refund)}</TableCell>
                          <TableCell className="text-right tabular-nums font-semibold">{money(r.nettAmount)}</TableCell>
                        </TableRow>
                      ))}
                      {totals && (
                        <TableRow className="rpt-print-total font-semibold bg-muted/50">
                          <TableCell />
                          <TableCell>{totals.bookingType}</TableCell>
                          <TableCell className="text-right tabular-nums">{money(totals.totalChannel)}</TableCell>
                          <TableCell className="text-right tabular-nums">{money(totals.discount)}</TableCell>
                          <TableCell className="text-right tabular-nums">{money(totals.cancel)}</TableCell>
                          <TableCell className="text-right tabular-nums">{money(totals.refund)}</TableCell>
                          <TableCell className="text-right tabular-nums">{money(totals.nettAmount)}</TableCell>
                        </TableRow>
                      )}
                      <TableRow className="rpt-print-total font-semibold bg-muted/40">
                        <TableCell />
                        <TableCell>WHT Amount</TableCell>
                        <TableCell />
                        <TableCell />
                        <TableCell />
                        <TableCell />
                        <TableCell className="text-right tabular-nums">{money(whtAmount)}</TableCell>
                      </TableRow>
                      <TableRow className="rpt-print-total font-semibold bg-muted/50">
                        <TableCell />
                        <TableCell>Net Total</TableCell>
                        <TableCell />
                        <TableCell />
                        <TableCell />
                        <TableCell />
                        <TableCell className="text-right tabular-nums">{money(netTotal)}</TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
                <div className="print:hidden">{renderReportMetaCard()}</div>
              </div>
            </ReportPrintLayout>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
