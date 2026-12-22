'use client';

import { useMemo, useState } from 'react';
import { Form, Formik, type FormikHelpers } from 'formik';
import * as Yup from 'yup';
import { SaveIcon } from 'lucide-react';
import { Button, CustomFormField, useToast } from '@archmage/ui';
import { usePermissions } from '@/components/hooks/use-permissions';
import {
  previewTimeframePolicyImpactAction,
  updateTimeframePolicyAction
} from '@/app/actions/settings-actions/timeframe-policy.actions';
import { mapTimeframePolicyToFormValues } from '@/lib/mappers/timeframe-policy-form.mapper';
import {
  hhMmToMinutes,
  minutesToHhMm,
  type TimeframePolicyFormValues,
  type TimeframePolicyImpactPreview,
  type TimeframePolicyUiRecord
} from '@/types/timeframe-policy';

const fieldStyleClasses = {
  parentDiv: 'grid grid-cols-1 gap-1.5 items-start',
  labelClassName:
    'text-xs font-medium uppercase tracking-wide text-muted-foreground',
  inputClassName: 'w-full'
};

const validationSchema = Yup.object({
  rosterDayStartTime: Yup.string()
    .required('Required')
    .test('hhmm', 'Use HH:mm (00:00–23:59)', (value) => hhMmToMinutes(value ?? '') != null),
  minRestMinutes: Yup.string()
    .required('Required')
    .test('rest', 'Enter a whole number from 0 to 1440', (value) => {
      if (value == null || value.trim() === '') return false;
      const n = Number(value);
      return Number.isInteger(n) && n >= 0 && n <= 1440;
    }),
  effectiveFrom: Yup.string().optional(),
  changeReason: Yup.string()
    .trim()
    .required('Change reason is required')
    .min(3, 'Enter at least 3 characters')
    .max(500, 'At most 500 characters')
});

function applyFieldErrors(
  helpers: FormikHelpers<TimeframePolicyFormValues>,
  errors: Record<string, unknown>
) {
  if (!errors || typeof errors !== 'object' || 'message' in errors) return;
  const fieldErrors: Record<string, string> = {};
  for (const [key, value] of Object.entries(errors)) {
    if (Array.isArray(value) && value[0]) {
      const formKey =
        key === 'rosterDayStartMinutes' ? 'rosterDayStartTime' : key;
      fieldErrors[formKey] = String(value[0]);
    }
  }
  if (Object.keys(fieldErrors).length) {
    helpers.setErrors(fieldErrors);
  }
}

type Props = {
  initialPolicy: TimeframePolicyUiRecord;
  onSaved: (
    policy: TimeframePolicyUiRecord
  ) => void | Promise<void>;
};

export default function SectionTimeframePolicyForm({
  initialPolicy,
  onSaved
}: Props) {
  const { toast } = useToast();
  const { has } = usePermissions();
  const canEdit = has('settings', 'edit');
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [impact, setImpact] = useState<TimeframePolicyImpactPreview | null>(
    null
  );

  const initialValues = useMemo(
    () => mapTimeframePolicyToFormValues(initialPolicy),
    [initialPolicy]
  );

  const runPreview = async (values: TimeframePolicyFormValues) => {
    const minutes = hhMmToMinutes(values.rosterDayStartTime);
    if (minutes == null) {
      toast({
        title: 'Invalid start time',
        description: 'Use HH:mm between 00:00 and 23:59.',
        variant: 'destructive'
      });
      return;
    }
    setPreviewing(true);
    try {
      const result = await previewTimeframePolicyImpactAction({
        rosterDayStartMinutes: minutes
      });
      if (result.isError || !result.data) {
        toast({
          title: 'Could not preview impact',
          description: String(
            (result.errors as { message?: string }).message ??
              'Please try again.'
          ),
          variant: 'destructive'
        });
        setImpact(null);
        return;
      }
      setImpact(result.data);
    } finally {
      setPreviewing(false);
    }
  };

  const handleSubmit = async (
    values: TimeframePolicyFormValues,
    helpers: FormikHelpers<TimeframePolicyFormValues>
  ) => {
    if (!canEdit) return;
    const minutes = hhMmToMinutes(values.rosterDayStartTime);
    if (minutes == null) {
      helpers.setFieldError('rosterDayStartTime', 'Use HH:mm (00:00–23:59)');
      return;
    }

    setSaving(true);
    try {
      const result = await updateTimeframePolicyAction({
        rosterDayStartMinutes: minutes,
        minRestMinutes: Number(values.minRestMinutes),
        effectiveFrom: values.effectiveFrom.trim()
          ? values.effectiveFrom.trim()
          : null,
        changeReason: values.changeReason.trim()
      });

      if (result.isError || !result.data) {
        applyFieldErrors(helpers, result.errors);
        toast({
          title: 'Could not save policy',
          description: String(
            (result.errors as { message?: string }).message ??
              'Please check the form and try again.'
          ),
          variant: 'destructive'
        });
        return;
      }

      await onSaved(result.data);
      setImpact(null);
      helpers.resetForm({
        values: {
          ...mapTimeframePolicyToFormValues(result.data),
          changeReason: ''
        }
      });
      toast({
        title: 'Timeframe policy saved',
        description: `Roster day now starts at ${minutesToHhMm(result.data.rosterDayStartMinutes)}.`
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-lg border bg-card p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Edit policy</h2>
        {initialPolicy.isDefault ? (
          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800">
            Saving creates the first stored row
          </span>
        ) : null}
      </div>

      {!canEdit ? (
        <p className="mb-3 text-sm text-muted-foreground">
          You can view this policy. Ask an administrator for Settings edit
          access to change it.
        </p>
      ) : null}

      <Formik
        enableReinitialize
        initialValues={initialValues}
        validationSchema={validationSchema}
        onSubmit={handleSubmit}
      >
        {(formik) => (
          <Form className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <CustomFormField
                id="rosterDayStartTime"
                type="text"
                placeholder="Roster day start (HH:mm)"
                value={formik.values.rosterDayStartTime}
                onChange={formik.handleChange}
                onBlur={formik.handleBlur}
                required
                disabled={!canEdit || saving}
                styleClasses={fieldStyleClasses}
              />
              <CustomFormField
                id="minRestMinutes"
                type="number"
                placeholder="Minimum rest (minutes)"
                value={formik.values.minRestMinutes}
                onChange={formik.handleChange}
                onBlur={formik.handleBlur}
                required
                min={0}
                max={1440}
                disabled={!canEdit || saving}
                styleClasses={fieldStyleClasses}
              />
              <CustomFormField
                id="effectiveFrom"
                type="date"
                placeholder="Effective from (optional)"
                value={formik.values.effectiveFrom}
                onChange={formik.handleChange}
                onBlur={formik.handleBlur}
                required={false}
                disabled={!canEdit || saving}
                styleClasses={fieldStyleClasses}
              />
            </div>

            <CustomFormField
              id="changeReason"
              type="text"
              placeholder="Change reason"
              value={formik.values.changeReason}
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              required
              disabled={!canEdit || saving}
              styleClasses={fieldStyleClasses}
            />

            <p className="text-xs text-muted-foreground">
              Timezone Asia/Colombo and shift-start attribution stay fixed in
              v1. Minimum rest 0 turns the rest check off.
            </p>

            {impact ? (
              <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-sm">
                <p className="font-medium">Impact preview</p>
                <p className="mt-1 text-muted-foreground">
                  Scanned {impact.dutiesScanned} published/amended duties.
                  Proposed start{' '}
                  {minutesToHhMm(impact.proposedRosterDayStartMinutes)}{' '}
                  (current{' '}
                  {minutesToHhMm(impact.currentRosterDayStartMinutes)}).
                </p>
                <ul className="mt-2 list-inside list-disc text-muted-foreground">
                  <li>
                    Would fail the one-window rule:{' '}
                    <span className="font-medium text-foreground">
                      {impact.wouldFailWindow}
                    </span>
                  </li>
                  <li>
                    Roster-day membership would flip:{' '}
                    <span className="font-medium text-foreground">
                      {impact.wouldFlipRosterDay}
                    </span>
                  </li>
                </ul>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={previewing || saving}
                onClick={() => void runPreview(formik.values)}
              >
                {previewing ? 'Previewing…' : 'Preview impact'}
              </Button>
              {canEdit ? (
                <Button type="submit" disabled={saving || previewing}>
                  <SaveIcon className="mr-2 h-4 w-4" />
                  {saving ? 'Saving…' : 'Save policy'}
                </Button>
              ) : null}
            </div>
          </Form>
        )}
      </Formik>
    </div>
  );
}
