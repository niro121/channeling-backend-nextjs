'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Form, Formik, type FormikHelpers, type FormikProps } from 'formik';
import * as Yup from 'yup';
import { format } from 'date-fns';
import { X } from 'lucide-react';
import {
  Button,
  Combobox,
  CustomAlertDialog,
  CustomDatePickerField,
  CustomFormField,
  CustomSelectField,
  Label,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Switch,
  useToast
} from '@archmage/ui';
import { formatAuditDateTime } from '@/lib/utils/date';
import {
  dutyFormValuesToReplacePayload,
  dutyFormValuesToSavePayload,
  dutyRosterRowToFormValues,
  emptyDutyFormValues
} from '@/lib/mappers/duty-roster-form.mapper';
import { RosterLeaveHint } from '@/components/roster/leave-application-hint';
import {
  getDutyConflictPreviewAction,
  getStaffStandingAssignmentsForDutyAction,
  replaceDutyStaffAction,
  saveDutyAllocationAction
} from '@/app/actions/roster-actions/duty-roster.actions';
import {
  DUTY_ATTENDANCE_OPTIONS,
  type DutyConflictPreview,
  type DutyRosterFormOptions,
  type DutyRosterFormValues,
  type DutyRosterRow,
  type DutyRosterStaffOption,
  type DutyRosterStandingAssignmentOption
} from '@/types/roster';
import type { DutyRosterFormSheetMode } from './duty-roster-ui-context';
import { isDutyRowWriteLocked } from '@/lib/helpers/roster/duty-write-lock.helper';
import { buttonStyles } from '@/lib/utils/common-styles';

type SheetDutyFormProps = {
  open: boolean;
  mode: DutyRosterFormSheetMode;
  record: DutyRosterRow | null;
  defaultDate: Date;
  formOptions: DutyRosterFormOptions;
  onOpenChange: (open: boolean) => void;
};

/** Prefer Manage Roster department; fall back to employment working department. */
function defaultDutyDepartmentId(
  staff?: Pick<
    DutyRosterStaffOption,
    'rosterDepartmentId' | 'workingDepartmentId'
  > | null
): string {
  return staff?.rosterDepartmentId || staff?.workingDepartmentId || '';
}

const fieldStyleClasses = {
  parentDiv: 'grid grid-cols-1 gap-1.5 items-start',
  labelClassName: 'text-sm text-foreground font-semibold',
  inputClassName: 'w-full'
};

const ATTENDANCE_UNMARKED = 'unmarked';

const attendanceOptions = [
  { id: ATTENDANCE_UNMARKED, name: 'Not marked' },
  ...DUTY_ATTENDANCE_OPTIONS
];

function timesForShift(
  shiftTypeId: string,
  shiftTypes: DutyRosterFormOptions['shiftTypes'],
  standing?: DutyRosterStandingAssignmentOption | null
): { startTime: string; endTime: string } {
  if (standing && standing.shiftTypeId === shiftTypeId) {
    return {
      startTime: standing.startTime || '07:00',
      endTime: standing.endTime || '15:00'
    };
  }
  const found = shiftTypes.find((shift) => shift.id === shiftTypeId);
  return {
    startTime: found?.startTime ?? '07:00',
    endTime: found?.endTime ?? '15:00'
  };
}

function sheetCopy(mode: DutyRosterFormSheetMode) {
  if (mode === 'edit') {
    return {
      title: 'Edit Duty Assignment',
      description:
        'Update the record. All changes are captured in the audit trail.',
      saveLabel: 'Update',
      staffLabel: 'Staff Member',
      otherLabel: ''
    };
  }
  if (mode === 'swap') {
    return {
      title: 'Swap Shift',
      description: 'Swap the duty shift between two staff members.',
      saveLabel: 'Swap Shift',
      staffLabel: 'Staff Member',
      otherLabel: 'Swap With'
    };
  }
  if (mode === 'replace') {
    return {
      title: 'Replace Staff',
      description: 'Replace a rostered staff member with another.',
      saveLabel: 'Replace Staff',
      staffLabel: 'Staff to Replace',
      otherLabel: 'Replacement Staff'
    };
  }
  return {
    title: 'Assign Staff to Duty',
    description:
      'Allocate from a standing shift assignment, or use ad-hoc when none exists.',
    saveLabel: 'Save Assignment',
    staffLabel: 'Staff Member',
    otherLabel: ''
  };
}

function AutoShiftTimes({
  shiftTypeId,
  startTime,
  endTime,
  shiftTypes,
  standing,
  setFieldValue
}: {
  shiftTypeId: string;
  startTime: string;
  endTime: string;
  shiftTypes: DutyRosterFormOptions['shiftTypes'];
  standing: DutyRosterStandingAssignmentOption | null;
  setFieldValue: FormikProps<DutyRosterFormValues>['setFieldValue'];
}) {
  const next = timesForShift(shiftTypeId, shiftTypes, standing);
  useEffect(() => {
    if (!shiftTypeId) return;
    if (startTime !== next.startTime) {
      void setFieldValue('startTime', next.startTime);
    }
    if (endTime !== next.endTime) {
      void setFieldValue('endTime', next.endTime);
    }
  }, [
    endTime,
    next.endTime,
    next.startTime,
    setFieldValue,
    shiftTypeId,
    startTime
  ]);
  return null;
}

function dutyDateKey(dutyDate: Date | null): string {
  if (!dutyDate) return '';
  try {
    return format(dutyDate, 'yyyy-MM-dd');
  } catch {
    return '';
  }
}

function StandingAssignmentLoader({
  open,
  staffId,
  dutyDate,
  setAssignments,
  setLoadingAssignments,
  onStandingCoverageChange
}: {
  open: boolean;
  staffId: string;
  dutyDate: Date | null;
  setAssignments: (rows: DutyRosterStandingAssignmentOption[]) => void;
  setLoadingAssignments: (loading: boolean) => void;
  onStandingCoverageChange?: (input: {
    staffId: string;
    dateKey: string;
    hasCoverage: boolean;
  }) => void;
}) {
  useEffect(() => {
    if (!open || !staffId || !dutyDate) {
      setAssignments([]);
      return;
    }

    let cancelled = false;
    const dateKey = dutyDateKey(dutyDate);
    setLoadingAssignments(true);
    void getStaffStandingAssignmentsForDutyAction(staffId, dutyDate).then(
      (respond) => {
        if (cancelled) return;
        setLoadingAssignments(false);
        if (respond?.isError) {
          setAssignments([]);
          if (dateKey) {
            onStandingCoverageChange?.({
              staffId,
              dateKey,
              hasCoverage: false
            });
          }
          return;
        }
        const rows = respond?.data ?? [];
        setAssignments(rows);
        if (dateKey) {
          onStandingCoverageChange?.({
            staffId,
            dateKey,
            hasCoverage: rows.length > 0
          });
        }
      }
    );

    return () => {
      cancelled = true;
    };
  }, [
    dutyDate,
    onStandingCoverageChange,
    open,
    setAssignments,
    setLoadingAssignments,
    staffId
  ]);

  return null;
}

function WorkingDepartmentSync({
  staffId,
  useWorkingDepartment,
  dutyLocationDepartmentId,
  staff,
  setFieldValue
}: {
  staffId: string;
  useWorkingDepartment: boolean;
  dutyLocationDepartmentId: string;
  staff: DutyRosterFormOptions['staff'];
  setFieldValue: FormikProps<DutyRosterFormValues>['setFieldValue'];
}) {
  const previousKey = useRef('');
  useEffect(() => {
    const key = `${staffId}|${useWorkingDepartment ? '1' : '0'}`;
    if (previousKey.current === key) return;
    previousKey.current = key;
    if (!staffId || !useWorkingDepartment) return;
    const found = staff.find((row) => row.id === staffId);
    const nextDepartmentId = defaultDutyDepartmentId(found);
    void setFieldValue('dutyLocationDepartmentId', nextDepartmentId);
    if (nextDepartmentId !== dutyLocationDepartmentId) {
      void setFieldValue('dutyUnitId', '');
    }
  }, [
    dutyLocationDepartmentId,
    setFieldValue,
    staff,
    staffId,
    useWorkingDepartment
  ]);
  return null;
}

function applyFieldErrors(
  errorMap: Record<string, string | string[] | undefined> | undefined,
  setErrors: FormikHelpers<DutyRosterFormValues>['setErrors'],
  setTouched: FormikHelpers<DutyRosterFormValues>['setTouched']
) {
  const fieldErrors: Record<string, string> = {};
  Object.keys(errorMap ?? {}).forEach((key) => {
    if (
      key === 'message' ||
      key === 'softWarnings' ||
      key === 'requiresAck'
    ) {
      return;
    }
    const err = errorMap?.[key];
    const msg = Array.isArray(err) ? err[0] : err;
    if (msg) fieldErrors[key] = msg;
  });
  if (Object.keys(fieldErrors).length > 0) {
    setErrors(fieldErrors);
    setTouched(
      Object.keys(fieldErrors).reduce(
        (acc, key) => ({ ...acc, [key]: true }),
        {} as Record<string, boolean>
      )
    );
  }
  return (errorMap?.message as string) ?? undefined;
}

function actionMessage(errors: unknown): string | undefined {
  if (!errors || typeof errors !== 'object') return undefined;
  const map = errors as Record<string, string | string[] | undefined>;
  if (typeof map.message === 'string') return map.message;
  return undefined;
}

function ContextCard({
  staff,
  standing,
  adhocShiftLabel,
  useStanding
}: {
  staff: DutyRosterFormOptions['staff'][number] | undefined;
  standing: DutyRosterStandingAssignmentOption | null;
  adhocShiftLabel: string;
  useStanding: boolean;
}) {
  if (!staff) return null;

  return (
    <div className="space-y-2 rounded-lg border border-border bg-muted/40 px-3 py-3 text-sm">
      <p className="font-semibold text-foreground">Duty context</p>
      <div className="grid grid-cols-1 gap-1.5 text-muted-foreground sm:grid-cols-2">
        <p>
          Staff:{' '}
          <span className="text-foreground">{staff.name}</span>
        </p>
        <p>
          Institution:{' '}
          <span className="text-foreground">
            {staff.institutionName || '—'}
          </span>
        </p>
        <p>
          Working dept:{' '}
          <span className="text-foreground">
            {staff.workingDepartmentName || '—'}
          </span>
        </p>
        <p>
          Roster dept:{' '}
          <span className="text-foreground">
            {useStanding
              ? standing?.rosterDepartmentName ||
                staff.rosterDepartmentName ||
                '—'
              : staff.rosterDepartmentName || '—'}
          </span>
        </p>
        <p>
          Roster:{' '}
          <span className="text-foreground">
            {useStanding
              ? standing?.rosterCode || standing?.rosterName || staff.roster || '—'
              : staff.roster || '—'}
          </span>
        </p>
        {useStanding && standing ? (
          <>
            <p>
              Assignment:{' '}
              <span className="text-foreground">{standing.name}</span>
            </p>
            <p>
              Shift:{' '}
              <span className="text-foreground">{standing.shiftName}</span>
            </p>
            <p>
              Times:{' '}
              <span className="text-foreground">
                {standing.startTime} – {standing.endTime}
              </span>
            </p>
            <p>
              Effective:{' '}
              <span className="text-foreground">
                {standing.effectiveFrom
                  ? format(new Date(standing.effectiveFrom), 'dd MMM yyyy')
                  : '—'}
                {standing.effectiveTo
                  ? ` – ${format(new Date(standing.effectiveTo), 'dd MMM yyyy')}`
                  : ' – open'}
              </span>
            </p>
            <p>
              Rotation:{' '}
              <span className="text-foreground">
                {standing.rotationPattern || '—'}
              </span>
            </p>
            <p>
              Weekly off:{' '}
              <span className="text-foreground">
                {standing.weeklyOffDay || '—'}
              </span>
            </p>
          </>
        ) : (
          <p className="sm:col-span-2">
            Mode:{' '}
            <span className="text-foreground">
              Ad-hoc duty
              {adhocShiftLabel ? ` — ${adhocShiftLabel}` : ''}
            </span>
          </p>
        )}
      </div>
    </div>
  );
}

function DutyConflictStrip({
  preview
}: {
  preview: DutyConflictPreview | null;
}) {
  if (!preview) return null;
  if (
    !preview.blocksSave &&
    !preview.infoMessage &&
    preview.softWarnMessages.length === 0
  ) {
    return null;
  }

  return (
    <div className="space-y-2">
      {preview.blocksSave ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
          {preview.blockReason ??
            'Cannot save this duty for the selected staff and date.'}
        </div>
      ) : null}
      {!preview.blocksSave && preview.infoMessage ? (
        <div className="rounded-lg border border-sky-300/60 bg-sky-50 px-3 py-2.5 text-sm text-sky-950 dark:border-sky-500/40 dark:bg-sky-950/30 dark:text-sky-100">
          {preview.infoMessage}
        </div>
      ) : null}
      {!preview.blocksSave
        ? preview.softWarnMessages.map((message) => (
            <div
              key={message}
              className="rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-100"
            >
              {message}
            </div>
          ))
        : null}
    </div>
  );
}

function DutyConflictPreviewEffect({
  open,
  enabled,
  staffId,
  dutyDate,
  shiftTypeId,
  excludeAllocationId,
  onPreview
}: {
  open: boolean;
  enabled: boolean;
  staffId: string;
  dutyDate: Date | null;
  shiftTypeId: string;
  excludeAllocationId?: string | null;
  onPreview: (preview: DutyConflictPreview | null) => void;
}) {
  useEffect(() => {
    if (!open || !enabled || !staffId || !dutyDate) {
      onPreview(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        const response = await getDutyConflictPreviewAction({
          staffId,
          dutyDate,
          shiftTypeId,
          excludeAllocationId
        });
        if (cancelled) return;
        if (response.isError || !response.data) {
          onPreview(null);
          return;
        }
        onPreview(response.data);
      })();
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    dutyDate,
    enabled,
    excludeAllocationId,
    onPreview,
    open,
    shiftTypeId,
    staffId
  ]);

  return null;
}

export default function SheetDutyForm({
  open,
  mode,
  record,
  defaultDate,
  formOptions,
  onOpenChange
}: SheetDutyFormProps) {
  const { toast } = useToast();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmDescription, setConfirmDescription] = useState('');
  const [conflictPreview, setConflictPreview] =
    useState<DutyConflictPreview | null>(null);
  const [standingAssignments, setStandingAssignments] = useState<
    DutyRosterStandingAssignmentOption[]
  >([]);
  const [loadingAssignments, setLoadingAssignments] = useState(false);
  /** Staff/date keys already auto-flipped off (avoid toast spam). */
  const autoAdhocKeysRef = useRef<Set<string>>(new Set());
  /** Staff/date keys already auto-flipped on. */
  const autoStandingKeysRef = useRef<Set<string>>(new Set());
  /** User manually chose ad-hoc while coverage existed — don't force standing back on for that staff/date. */
  const userForcedAdhocKeysRef = useRef<Set<string>>(new Set());
  const coverageContextRef = useRef('');
  const pendingAckRef = useRef(false);
  const pendingSubmitRef = useRef<{
    values: DutyRosterFormValues;
    helpers: FormikHelpers<DutyRosterFormValues>;
  } | null>(null);
  const formikRef = useRef<FormikProps<DutyRosterFormValues> | null>(null);

  const initialValues = useMemo(() => {
    if (record && (mode === 'edit' || mode === 'swap' || mode === 'replace')) {
      return dutyRosterRowToFormValues(record, defaultDate);
    }
    return emptyDutyFormValues(defaultDate);
  }, [defaultDate, mode, record]);

  useEffect(() => {
    if (!open) {
      autoAdhocKeysRef.current.clear();
      autoStandingKeysRef.current.clear();
      userForcedAdhocKeysRef.current.clear();
      coverageContextRef.current = '';
      setStandingAssignments([]);
      setConflictPreview(null);
      return;
    }
    // Preserve intentional ad-hoc on edit/swap/replace — don't auto-flip to standing.
    if (
      record &&
      !initialValues.useStandingAssignment &&
      initialValues.staffId
    ) {
      const dateKey = dutyDateKey(initialValues.dutyDate);
      if (dateKey) {
        userForcedAdhocKeysRef.current.add(
          `${initialValues.staffId}|${dateKey}`
        );
      }
    }
  }, [initialValues, open, record]);

  const handleStandingCoverageChange = useMemo(() => {
    return (input: {
      staffId: string;
      dateKey: string;
      hasCoverage: boolean;
    }) => {
      const key = `${input.staffId}|${input.dateKey}`;
      const formik = formikRef.current;
      if (!formik) return;

      if (coverageContextRef.current !== key) {
        coverageContextRef.current = key;
      }

      if (!input.hasCoverage) {
        autoStandingKeysRef.current.delete(key);
        if (!formik.values.useStandingAssignment) return;
        if (autoAdhocKeysRef.current.has(key)) {
          void formik.setFieldValue('useStandingAssignment', false);
          void formik.setFieldValue('staffShiftAssignmentId', '');
          void formik.setFieldValue('shiftTypeId', '');
          return;
        }
        autoAdhocKeysRef.current.add(key);
        void formik.setFieldValue('useStandingAssignment', false);
        void formik.setFieldValue('staffShiftAssignmentId', '');
        void formik.setFieldValue('shiftTypeId', '');
        toast({
          title: 'Switched to ad-hoc duty',
          description:
            'No standing assignment covers this duty date. Pick a shift type manually, or create a Shift Assignment for that window.'
        });
        return;
      }

      // Coverage exists for this staff × date.
      autoAdhocKeysRef.current.delete(key);
      if (formik.values.useStandingAssignment) return;
      if (userForcedAdhocKeysRef.current.has(key)) return;
      if (autoStandingKeysRef.current.has(key)) {
        void formik.setFieldValue('useStandingAssignment', true);
        return;
      }
      autoStandingKeysRef.current.add(key);
      void formik.setFieldValue('useStandingAssignment', true);
      void formik.setFieldValue('staffShiftAssignmentId', '');
      void formik.setFieldValue('shiftTypeId', '');
      toast({
        title: 'Switched to standing assignment',
        description:
          'A covering Shift Assignment exists for this duty date. Select the assigned shift.'
      });
    };
  }, [toast]);
  const copy = sheetCopy(mode);
  const needsOtherStaff = mode === 'swap' || mode === 'replace';
  const showAudit = mode === 'edit' || !!record;
  const isLocked = isDutyRowWriteLocked(record);
  const showDutyPlace = mode === 'assign' || mode === 'edit';

  const validationSchema = useMemo(
    () =>
      Yup.object({
        staffId: Yup.string().required('Staff member is required'),
        otherStaffId: needsOtherStaff
          ? Yup.string()
              .required(
                mode === 'swap'
                  ? 'Swap with staff is required'
                  : 'Replacement staff is required'
              )
              .notOneOf(
                [Yup.ref('staffId')],
                'Select a different registered staff member'
              )
          : Yup.string(),
        staffShiftAssignmentId: Yup.string().when(
          ['useStandingAssignment'],
          {
            is: true,
            then: (schema) =>
              needsOtherStaff
                ? schema
                : schema.required('Assigned shift is required'),
            otherwise: (schema) => schema
          }
        ),
        shiftTypeId:
          mode === 'swap' || mode === 'replace'
            ? Yup.string()
            : Yup.string().required('Shift is required'),
        dutyDate: Yup.date().nullable().required('Duty date is required'),
        dutyLocationDepartmentId: showDutyPlace
          ? Yup.string().required('Duty department is required')
          : Yup.string(),
        comments: Yup.string().max(500, 'Must be less than 500 characters')
      }),
    [mode, needsOtherStaff, showDutyPlace]
  );

  const auditCreatedBy = record?.createdUser?.name || record?.createdBy || '—';
  const auditUpdatedBy = record?.updatedUser?.name || record?.updatedBy || '—';
  const auditCreatedAt = record?.createdAt
    ? formatAuditDateTime(record.createdAt)
    : '—';
  const auditUpdatedAt = record?.updatedAt
    ? formatAuditDateTime(record.updatedAt)
    : '—';

  const persistDuty = async (
    values: DutyRosterFormValues,
    helpers: FormikHelpers<DutyRosterFormValues>
  ) => {
    setLoading(true);
    try {
      const respond =
        mode === 'replace'
          ? await replaceDutyStaffAction(
              dutyFormValuesToReplacePayload(values, record?.id)
            )
          : await saveDutyAllocationAction(
              dutyFormValuesToSavePayload(values, record?.id, {
                acknowledgedWarnings: pendingAckRef.current
              })
            );

      if (respond?.isError) {
        const errorMap = respond.errors as Record<
          string,
          string | string[] | boolean | undefined
        >;

        if (errorMap.requiresAck && mode !== 'replace') {
          const softWarnings = Array.isArray(errorMap.softWarnings)
            ? errorMap.softWarnings.filter(
                (item): item is string => typeof item === 'string'
              )
            : [];
          pendingSubmitRef.current = { values, helpers };
          setConfirmDescription(
            softWarnings.join(' ') ||
              (typeof errorMap.message === 'string'
                ? errorMap.message
                : 'This staff member has leave on that date. Continue anyway?')
          );
          setConfirmOpen(true);
          return;
        }

        const message =
          applyFieldErrors(
            errorMap as Record<string, string | string[] | undefined>,
            helpers.setErrors,
            helpers.setTouched
          ) ?? actionMessage(respond.errors);
        toast({
          variant: 'destructive',
          title: 'Error',
          description:
            message ??
            (mode === 'replace'
              ? 'Duty staff could not be replaced.'
              : 'Duty assignment could not be saved.')
        });
        return;
      }

      pendingAckRef.current = false;
      toast({
        variant: 'success',
        title: 'Success',
        description:
          mode === 'edit'
            ? 'Duty assignment updated.'
            : mode === 'replace'
              ? 'Duty staff replaced.'
              : 'Duty assignment saved.'
      });
      onOpenChange(false);
      router.refresh();
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'Duty assignment could not be saved.'
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
        >
          <SheetHeader className="shrink-0 space-y-1 border-b border-border bg-background px-6 py-4 pr-14 text-left">
            <SheetTitle>{copy.title}</SheetTitle>
            <SheetDescription>{copy.description}</SheetDescription>
          </SheetHeader>

          <Formik
            initialValues={initialValues}
            enableReinitialize
            validationSchema={validationSchema}
            onSubmit={async (values, helpers) => {
              pendingAckRef.current = false;
              await persistDuty(values, helpers);
            }}
          >
            {(formik) => {
              formikRef.current = formik;
              const selectedStaff = formOptions.staff.find(
                (row) => row.id === formik.values.staffId
              );
              const selectedStanding =
                standingAssignments.find(
                  (row) => row.id === formik.values.staffShiftAssignmentId
                ) ?? null;
              const adhocShift = formOptions.shiftTypes.find(
                (row) => row.id === formik.values.shiftTypeId
              );
              const previewShiftTypeId = formik.values.useStandingAssignment
                ? (selectedStanding?.shiftTypeId ||
                    formik.values.shiftTypeId ||
                    '')
                : formik.values.shiftTypeId || '';
              const institutionId = selectedStaff?.institutionId ?? '';
              const departmentOptions = (
                institutionId
                  ? formOptions.departments.filter(
                      (d) => d.institutionId === institutionId
                    )
                  : formOptions.departments
              ).map((d) => ({ id: d.id, name: d.name }));
              if (
                formik.values.dutyLocationDepartmentId &&
                !departmentOptions.some(
                  (d) => d.id === formik.values.dutyLocationDepartmentId
                )
              ) {
                const orphan = formOptions.departments.find(
                  (d) => d.id === formik.values.dutyLocationDepartmentId
                );
                if (orphan) {
                  departmentOptions.unshift({
                    id: orphan.id,
                    name: orphan.name
                  });
                }
              }
              return (
                <Form className="flex min-h-0 flex-1 flex-col">
                  <StandingAssignmentLoader
                    open={open}
                    staffId={formik.values.staffId}
                    dutyDate={formik.values.dutyDate}
                    setAssignments={setStandingAssignments}
                    setLoadingAssignments={setLoadingAssignments}
                    onStandingCoverageChange={handleStandingCoverageChange}
                  />
                  <AutoShiftTimes
                    shiftTypeId={formik.values.shiftTypeId}
                    startTime={formik.values.startTime}
                    endTime={formik.values.endTime}
                    shiftTypes={formOptions.shiftTypes}
                    standing={selectedStanding}
                    setFieldValue={formik.setFieldValue}
                  />
                  {showDutyPlace ? (
                    <WorkingDepartmentSync
                      staffId={formik.values.staffId}
                      useWorkingDepartment={formik.values.useWorkingDepartment}
                      dutyLocationDepartmentId={
                        formik.values.dutyLocationDepartmentId
                      }
                      staff={formOptions.staff}
                      setFieldValue={formik.setFieldValue}
                    />
                  ) : null}

                  <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
                    {isLocked ? (
                      <p className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2.5 text-sm text-orange-800">
                        This duty or its roster period is published. Direct
                        changes are rejected — use Roster Amendments instead.
                      </p>
                    ) : null}

                    {showDutyPlace ? (
                      <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
                        <div>
                          <p className="text-sm font-semibold text-foreground">
                            From standing assignment
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Auto-switches with staff × duty date coverage.
                            Manually turn off to force ad-hoc even when a
                            standing assignment exists.
                          </p>
                        </div>
                        <Switch
                          checked={formik.values.useStandingAssignment}
                          onCheckedChange={(checked) => {
                            const dateKey = dutyDateKey(
                              formik.values.dutyDate
                            );
                            const key =
                              formik.values.staffId && dateKey
                                ? `${formik.values.staffId}|${dateKey}`
                                : '';
                            if (key) {
                              if (!checked) {
                                userForcedAdhocKeysRef.current.add(key);
                                autoStandingKeysRef.current.delete(key);
                              } else {
                                userForcedAdhocKeysRef.current.delete(key);
                                autoAdhocKeysRef.current.delete(key);
                              }
                            }
                            void formik.setFieldValue(
                              'useStandingAssignment',
                              checked
                            );
                            void formik.setFieldValue(
                              'staffShiftAssignmentId',
                              ''
                            );
                            void formik.setFieldValue('shiftTypeId', '');
                          }}
                          disabled={isLocked}
                        />
                      </div>
                    ) : null}

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className={fieldStyleClasses.parentDiv}>
                        <Label className={fieldStyleClasses.labelClassName}>
                          {copy.staffLabel} *
                        </Label>
                        <div className={fieldStyleClasses.inputClassName}>
                          <Combobox
                            label={copy.staffLabel}
                            options={formOptions.staff}
                            value={formik.values.staffId}
                            defaultValue=""
                            clearable={mode === 'assign'}
                            disabled={
                              mode === 'edit' ||
                              mode === 'swap' ||
                              mode === 'replace'
                            }
                            triggerClassName="w-full max-w-none font-normal!"
                            popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                            onChange={(value) => {
                              void formik.setFieldValue('staffId', value);
                              void formik.setFieldValue(
                                'staffShiftAssignmentId',
                                ''
                              );
                              if (formik.values.useStandingAssignment) {
                                void formik.setFieldValue('shiftTypeId', '');
                              }
                            }}
                          />
                        </div>
                        {formik.touched.staffId && formik.errors.staffId ? (
                          <p className="text-xs text-destructive">
                            {formik.errors.staffId}
                          </p>
                        ) : null}
                      </div>

                      {needsOtherStaff ? (
                        <div className={fieldStyleClasses.parentDiv}>
                          <Label className={fieldStyleClasses.labelClassName}>
                            {copy.otherLabel} *
                          </Label>
                          <div className={fieldStyleClasses.inputClassName}>
                            <Combobox
                              label={copy.otherLabel}
                              options={formOptions.staff.filter(
                                (staff) => staff.id !== formik.values.staffId
                              )}
                              value={formik.values.otherStaffId}
                              defaultValue=""
                              clearable
                              triggerClassName="w-full max-w-none font-normal!"
                              popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                              onChange={(value) =>
                                formik.setFieldValue('otherStaffId', value)
                              }
                            />
                          </div>
                        </div>
                      ) : null}

                      <CustomDatePickerField
                        fromYear={2000}
                        toYear={new Date().getFullYear() + 5}
                        id="dutyFormDate"
                        placeholder="Duty Date"
                        value={formik.values.dutyDate}
                        onChange={(value) => {
                          void formik.setFieldValue('dutyDate', value ?? null);
                          void formik.setFieldValue(
                            'staffShiftAssignmentId',
                            ''
                          );
                          if (formik.values.useStandingAssignment) {
                            void formik.setFieldValue('shiftTypeId', '');
                          }
                        }}
                        onBlur={formik.handleBlur}
                        required
                        disabled={mode !== 'assign'}
                        useFormikError={false}
                        error={
                          typeof formik.errors.dutyDate === 'string'
                            ? formik.errors.dutyDate
                            : undefined
                        }
                        touched={Boolean(formik.touched.dutyDate)}
                        styleClasses={fieldStyleClasses}
                      />

                      {showDutyPlace && formik.values.useStandingAssignment ? (
                        <div className={fieldStyleClasses.parentDiv}>
                          <Label className={fieldStyleClasses.labelClassName}>
                            Assigned Shift *
                          </Label>
                          <div className={fieldStyleClasses.inputClassName}>
                            <Combobox
                              label={
                                loadingAssignments
                                  ? 'Loading assignments…'
                                  : 'Select assigned shift'
                              }
                              options={standingAssignments}
                              value={formik.values.staffShiftAssignmentId}
                              defaultValue=""
                              clearable
                              disabled={
                                isLocked ||
                                !formik.values.staffId ||
                                !formik.values.dutyDate ||
                                loadingAssignments
                              }
                              triggerClassName="w-full max-w-none font-normal!"
                              popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                              onChange={(value) => {
                                const found = standingAssignments.find(
                                  (row) => row.id === value
                                );
                                void formik.setFieldValue(
                                  'staffShiftAssignmentId',
                                  value
                                );
                                void formik.setFieldValue(
                                  'shiftTypeId',
                                  found?.shiftTypeId ?? ''
                                );
                              }}
                            />
                          </div>
                          {formik.touched.staffShiftAssignmentId &&
                          formik.errors.staffShiftAssignmentId ? (
                            <p className="text-xs text-destructive">
                              {formik.errors.staffShiftAssignmentId}
                            </p>
                          ) : null}
                          {!loadingAssignments &&
                          formik.values.staffId &&
                          formik.values.dutyDate &&
                          standingAssignments.length === 0 ? (
                            <div className="space-y-1.5">
                              <p className="text-xs text-muted-foreground">
                                No standing assignment covers this date (outside
                                effective window, or none exist).
                              </p>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs"
                                onClick={() => {
                                  void formik.setFieldValue(
                                    'useStandingAssignment',
                                    false
                                  );
                                  void formik.setFieldValue(
                                    'staffShiftAssignmentId',
                                    ''
                                  );
                                  void formik.setFieldValue('shiftTypeId', '');
                                }}
                              >
                                Use ad-hoc duty
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      ) : null}

                      {showDutyPlace && !formik.values.useStandingAssignment ? (
                        <CustomSelectField
                          id="shiftTypeId"
                          placeholder="Shift"
                          value={formik.values.shiftTypeId}
                          onChange={(value) =>
                            formik.setFieldValue('shiftTypeId', value)
                          }
                          required
                          disabled={isLocked}
                          options={formOptions.shiftTypes}
                          styleClasses={fieldStyleClasses}
                        />
                      ) : null}

                      {needsOtherStaff ? (
                        <CustomSelectField
                          id="shiftTypeId"
                          placeholder="Shift"
                          value={formik.values.shiftTypeId}
                          onChange={(value) =>
                            formik.setFieldValue('shiftTypeId', value)
                          }
                          required={false}
                          disabled
                          options={formOptions.shiftTypes}
                          styleClasses={fieldStyleClasses}
                        />
                      ) : null}

                      <CustomFormField
                        id="startTime"
                        type="time"
                        placeholder="Start Time"
                        value={formik.values.startTime}
                        onChange={formik.handleChange}
                        onBlur={formik.handleBlur}
                        required={false}
                        disabled
                        styleClasses={fieldStyleClasses}
                      />
                      <CustomFormField
                        id="endTime"
                        type="time"
                        placeholder="End Time"
                        value={formik.values.endTime}
                        onChange={formik.handleChange}
                        onBlur={formik.handleBlur}
                        required={false}
                        disabled
                        styleClasses={fieldStyleClasses}
                      />
                    </div>

                    {showDutyPlace &&
                    (selectedStaff || selectedStanding) ? (
                      <ContextCard
                        staff={selectedStaff}
                        standing={selectedStanding}
                        adhocShiftLabel={adhocShift?.name ?? ''}
                        useStanding={formik.values.useStandingAssignment}
                      />
                    ) : null}

                    {mode === 'assign' || mode === 'edit' ? (
                      <>
                        <DutyConflictPreviewEffect
                          open={open}
                          enabled={!isLocked}
                          staffId={formik.values.staffId}
                          dutyDate={formik.values.dutyDate}
                          shiftTypeId={previewShiftTypeId}
                          excludeAllocationId={
                            mode === 'edit' ? record?.id : null
                          }
                          onPreview={setConflictPreview}
                        />
                        <DutyConflictStrip preview={conflictPreview} />
                      </>
                    ) : null}

                    {mode === 'swap' ? (
                      <>
                        <RosterLeaveHint
                          open={open}
                          staffId={formik.values.staffId}
                          date={formik.values.dutyDate}
                          startTime={formik.values.startTime}
                          staffLabel={selectedStaff?.name}
                        />
                        <RosterLeaveHint
                          open={open}
                          staffId={formik.values.otherStaffId}
                          date={formik.values.dutyDate}
                          startTime={formik.values.startTime}
                          staffLabel={
                            formOptions.staff.find(
                              (s) => s.id === formik.values.otherStaffId
                            )?.name
                          }
                        />
                      </>
                    ) : null}

                    {mode === 'replace' ? (
                      <RosterLeaveHint
                        open={open}
                        staffId={formik.values.otherStaffId}
                        date={formik.values.dutyDate}
                        startTime={formik.values.startTime}
                        staffLabel={
                          formOptions.staff.find(
                            (s) => s.id === formik.values.otherStaffId
                          )?.name
                        }
                      />
                    ) : null}

                    {showDutyPlace ? (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
                          <div>
                            <p className="text-sm font-semibold text-foreground">
                              Use home roster department
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Defaults to the Manage Roster department, then
                              employment department. Turn off to pick another
                              department at the same institution.
                            </p>
                          </div>
                          <Switch
                            checked={formik.values.useWorkingDepartment}
                            onCheckedChange={(checked) => {
                              void formik.setFieldValue(
                                'useWorkingDepartment',
                                checked
                              );
                              if (!checked) return;
                              void formik.setFieldValue(
                                'dutyLocationDepartmentId',
                                defaultDutyDepartmentId(selectedStaff)
                              );
                              void formik.setFieldValue('dutyUnitId', '');
                            }}
                            disabled={isLocked || !formik.values.staffId}
                          />
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div className={fieldStyleClasses.parentDiv}>
                            <Label
                              className={fieldStyleClasses.labelClassName}
                            >
                              Working Location
                            </Label>
                            <div className="rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-sm text-foreground">
                              {selectedStaff?.institutionName || (
                                <span className="text-muted-foreground">
                                  Select a staff member to see institution
                                </span>
                              )}
                            </div>
                          </div>

                          <CustomSelectField
                            id="dutyLocationDepartmentId"
                            placeholder="Duty Department"
                            value={formik.values.dutyLocationDepartmentId}
                            onChange={(value) => {
                              void formik.setFieldValue(
                                'dutyLocationDepartmentId',
                                value
                              );
                              void formik.setFieldValue('dutyUnitId', '');
                            }}
                            required
                            disabled={
                              isLocked || formik.values.useWorkingDepartment
                            }
                            options={departmentOptions}
                            styleClasses={fieldStyleClasses}
                          />

                          <div className={fieldStyleClasses.parentDiv}>
                            <Label
                              className={fieldStyleClasses.labelClassName}
                            >
                              Unit
                            </Label>
                            <div className={fieldStyleClasses.inputClassName}>
                              <Combobox
                                label="Select unit"
                                options={(formOptions.units ?? []).filter(
                                  (unit) =>
                                    !formik.values.dutyLocationDepartmentId ||
                                    unit.departmentId ===
                                      formik.values.dutyLocationDepartmentId
                                )}
                                value={formik.values.dutyUnitId}
                                defaultValue=""
                                clearable
                                disabled={
                                  isLocked ||
                                  !formik.values.dutyLocationDepartmentId
                                }
                                triggerClassName="w-full max-w-none font-normal!"
                                popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                                onChange={(value) =>
                                  void formik.setFieldValue('dutyUnitId', value)
                                }
                              />
                            </div>
                            <p className="text-xs text-muted-foreground">
                              Published units for the selected duty department
                              (optional).
                            </p>
                          </div>

                          <div className={fieldStyleClasses.parentDiv}>
                            <Label
                              className={fieldStyleClasses.labelClassName}
                            >
                              Supervisor
                            </Label>
                            <div className={fieldStyleClasses.inputClassName}>
                              <Combobox
                                label="Select supervisor"
                                options={formOptions.supervisors.filter(
                                  (row) => row.id !== formik.values.staffId
                                )}
                                value={formik.values.supervisorId}
                                defaultValue=""
                                clearable
                                disabled={isLocked}
                                triggerClassName="w-full max-w-none font-normal!"
                                popoverClassName="w-[var(--radix-popover-trigger-width)] min-w-60"
                                onChange={(value) =>
                                  formik.setFieldValue('supervisorId', value)
                                }
                              />
                            </div>
                          </div>

                          <CustomSelectField
                            id="attendance"
                            placeholder="Attendance"
                            value={formik.values.attendance}
                            onChange={(value) =>
                              formik.setFieldValue('attendance', value)
                            }
                            required={false}
                            disabled={isLocked}
                            options={attendanceOptions}
                            styleClasses={fieldStyleClasses}
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <CustomSelectField
                          id="attendance"
                          placeholder="Attendance"
                          value={formik.values.attendance}
                          onChange={(value) =>
                            formik.setFieldValue('attendance', value)
                          }
                          required={false}
                          disabled={needsOtherStaff}
                          options={attendanceOptions}
                          styleClasses={fieldStyleClasses}
                        />
                      </div>
                    )}

                    <CustomFormField
                      id="comments"
                      type="textarea"
                      placeholder="Comments"
                      value={formik.values.comments}
                      onChange={formik.handleChange}
                      onBlur={formik.handleBlur}
                      required={false}
                      disabled={needsOtherStaff || isLocked}
                      styleClasses={fieldStyleClasses}
                    />

                    <div className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground sm:grid-cols-2">
                      <p>
                        Created by: {showAudit ? auditCreatedBy : '—'}
                        {showAudit && auditCreatedAt !== '—'
                          ? ` · ${auditCreatedAt}`
                          : null}
                      </p>
                      <p className="sm:text-right">
                        Last updated: {showAudit ? auditUpdatedBy : '—'}
                        {showAudit && auditUpdatedAt !== '—'
                          ? ` · ${auditUpdatedAt}`
                          : null}
                      </p>
                    </div>
                  </div>

                  <SheetFooter className="shrink-0 flex-row justify-end gap-2 border-t border-border bg-background px-6 py-4 sm:space-x-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={loading}
                      className={buttonStyles.cancel.normal}
                      onClick={() => onOpenChange(false)}
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={
                        loading ||
                        isLocked ||
                        ((mode === 'assign' || mode === 'edit') &&
                          Boolean(conflictPreview?.blocksSave))
                      }
                      className={buttonStyles.save}
                    >
                      {loading
                        ? mode === 'edit'
                          ? 'Updating...'
                          : 'Saving...'
                        : copy.saveLabel}
                    </Button>
                  </SheetFooter>
                </Form>
              );
            }}
          </Formik>
        </SheetContent>
      </Sheet>

      <CustomAlertDialog
        open={confirmOpen}
        title="Staff has leave on this date"
        description={confirmDescription}
        loading={loading}
        handleVisibilityChange={(nextOpen) => {
          if (!nextOpen) {
            pendingSubmitRef.current = null;
            pendingAckRef.current = false;
          }
          setConfirmOpen(nextOpen);
        }}
        handleContinue={async () => {
          const pending = pendingSubmitRef.current;
          if (!pending) {
            setConfirmOpen(false);
            return;
          }
          pendingAckRef.current = true;
          setConfirmOpen(false);
          await persistDuty(pending.values, pending.helpers);
          pendingSubmitRef.current = null;
        }}
      />
    </>
  );
}
