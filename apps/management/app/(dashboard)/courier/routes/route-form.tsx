'use client';

import React, { useMemo } from 'react';
import { ErrorMessage, Form, Formik, FormikHelpers } from 'formik';
import * as Yup from 'yup';
import { useRouter } from 'next/navigation';
import {
  Button,
  CustomFormField,
  CustomSelectField,
  CustomSwitch,
  Label,
  useToast
} from '@archmage/ui';
import { ArrowDown, ArrowUp, Ban, Plus, Save, Trash2 } from 'lucide-react';
import { createRouteAction, updateRouteAction } from '@/app/actions/courier.actions';
import type { RouteFormValues } from '@/lib/courier/routes.service';
import { distanceMeters } from '@/lib/courier/geo';
import { useInnerPageHeader } from '@/app/(dashboard)/page-header-context';

export type CenterOption = {
  id: string;
  name: string;
  code: string | null;
  lat: number;
  lng: number;
};

export type RouteRecord = {
  id: string;
  name: string;
  code: string | null;
  active: boolean;
  centerIds: string[];
};

type RouteFormProps = {
  route: RouteRecord | null;
  centers: CenterOption[];
};

const validationSchema = Yup.object({
  name: Yup.string()
    .trim()
    .max(150, 'Must be less than 150 characters')
    .required('Name is required'),
  code: Yup.string().trim().max(50, 'Must be less than 50 characters'),
  active: Yup.boolean().required(),
  centerIds: Yup.array()
    .of(Yup.string().required())
    .min(1, 'Add at least one collection center to the route.')
});

const styleClasses = {
  parentDiv: 'grid w-full grid-cols-1 items-center gap-4 sm:grid-cols-4',
  labelClassName: 'text-sm text-black font-semibold capitalize',
  inputClassName: 'col-span-full w-full min-w-0 sm:col-span-3'
};

function formatKm(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(meters >= 10000 ? 0 : 1)} km`;
}

function mapServerIssues(
  issues: Record<string, string[] | undefined> | undefined,
  setErrors: FormikHelpers<RouteFormValues>['setErrors'],
  setTouched: FormikHelpers<RouteFormValues>['setTouched']
) {
  if (!issues) return;
  const fieldErrors: Record<string, string> = {};
  Object.keys(issues).forEach((key) => {
    const errors = issues[key];
    if (Array.isArray(errors) && errors.length > 0) {
      fieldErrors[key] = errors[0];
    }
  });
  if (Object.keys(fieldErrors).length === 0) return;
  setErrors(fieldErrors);
  setTouched(
    Object.keys(fieldErrors).reduce(
      (acc, key) => {
        acc[key] = true;
        return acc;
      },
      {} as Record<string, boolean>
    )
  );
}

export default function RouteForm({ route, centers }: RouteFormProps) {
  const [loading, setLoading] = React.useState(false);
  const [pickId, setPickId] = React.useState('');
  const saveAndCloseRef = React.useRef(false);
  const { toast } = useToast();
  const router = useRouter();
  const isEdit = Boolean(route?.id);

  useInnerPageHeader({
    title: isEdit ? 'Edit route' : 'New route',
    subtitle: isEdit ? route?.name : 'Ordered collection stops'
  });

  const byId = useMemo(() => new Map(centers.map((c) => [c.id, c])), [centers]);

  const initialValues: RouteFormValues = {
    name: route?.name ?? '',
    code: route?.code ?? '',
    active: route?.active ?? true,
    centerIds: route?.centerIds ?? []
  };

  const handleSubmit = async (
    values: RouteFormValues,
    { setErrors, setTouched }: FormikHelpers<RouteFormValues>
  ) => {
    const closeAfterSave = saveAndCloseRef.current;
    try {
      setLoading(true);
      const respond = route?.id
        ? await updateRouteAction(route.id, values)
        : await createRouteAction(values);
      setLoading(false);

      if (!respond?.success) {
        mapServerIssues(respond.error?.issues, setErrors, setTouched);
        toast({
          variant: 'destructive',
          title: 'Error',
          description: respond.error?.message || respond.message || 'Could not save route.'
        });
        return;
      }

      toast({
        variant: 'success',
        title: 'Success',
        description: isEdit ? 'Route was updated successfully.' : 'Route was created successfully.'
      });

      if (closeAfterSave) {
        router.push('/courier/routes');
      } else if (!isEdit) {
        router.push(`/courier/routes/${respond.data.id}/edit`);
      } else {
        router.refresh();
      }
    } catch (error: unknown) {
      setLoading(false);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error instanceof Error ? error.message : 'Could not save route.'
      });
    } finally {
      saveAndCloseRef.current = false;
    }
  };

  return (
    <Formik
      initialValues={initialValues}
      validationSchema={validationSchema}
      onSubmit={handleSubmit}
      enableReinitialize={isEdit}
    >
      {(formik) => {
        const available = centers.filter((c) => !formik.values.centerIds.includes(c.id));
        const move = (index: number, dir: -1 | 1) => {
          const next = [...formik.values.centerIds];
          const j = index + dir;
          if (j < 0 || j >= next.length) return;
          [next[index], next[j]] = [next[j], next[index]];
          formik.setFieldValue('centerIds', next);
        };
        const remove = (index: number) => {
          formik.setFieldValue(
            'centerIds',
            formik.values.centerIds.filter((_, i) => i !== index)
          );
        };
        const addStop = () => {
          if (!pickId || formik.values.centerIds.includes(pickId)) return;
          formik.setFieldValue('centerIds', [...formik.values.centerIds, pickId]);
          setPickId('');
        };

        const legs: Array<{ fromIndex: number; meters: number | null }> = [];
        let totalMeters = 0;
        let allLegsKnown = formik.values.centerIds.length >= 2;
        for (let i = 0; i < formik.values.centerIds.length - 1; i++) {
          const a = byId.get(formik.values.centerIds[i]);
          const b = byId.get(formik.values.centerIds[i + 1]);
          if (
            a &&
            b &&
            Number.isFinite(a.lat) &&
            Number.isFinite(a.lng) &&
            Number.isFinite(b.lat) &&
            Number.isFinite(b.lng)
          ) {
            const meters = distanceMeters(
              { lat: a.lat, lng: a.lng },
              { lat: b.lat, lng: b.lng }
            );
            legs.push({ fromIndex: i, meters });
            totalMeters += meters;
          } else {
            legs.push({ fromIndex: i, meters: null });
            allLegsKnown = false;
          }
        }

        return (
          <Form className="w-full">
            <div className="flex w-full flex-col gap-4 rounded-lg border p-6">
              <CustomFormField
                id="name"
                type="text"
                placeholder="Name"
                required
                value={formik.values.name}
                onChange={formik.handleChange}
                onBlur={formik.handleBlur}
                styleClasses={styleClasses}
              />
              <CustomFormField
                id="code"
                type="text"
                placeholder="Code"
                required={false}
                value={formik.values.code}
                onChange={formik.handleChange}
                onBlur={formik.handleBlur}
                styleClasses={styleClasses}
              />

              <div className={styleClasses.parentDiv}>
                <Label className={styleClasses.labelClassName}>
                  Stops<span className="text-red-600"> *</span>
                </Label>
                <div className={`${styleClasses.inputClassName} space-y-2`}>
                  <div className="flex gap-2">
                    <div className="min-w-0 flex-1">
                      <CustomSelectField
                        id="pickCenter"
                        placeholder="Add a center…"
                        label=" "
                        required={false}
                        value={pickId || undefined}
                        onChange={(value) => setPickId(value)}
                        options={available.map((c) => ({
                          id: c.id,
                          name: c.code ? `${c.name} (${c.code})` : c.name
                        }))}
                        styleClasses={{
                          parentDiv: 'grid w-full grid-cols-1',
                          labelClassName: 'sr-only',
                          inputClassName: 'w-full'
                        }}
                      />
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={addStop} disabled={!pickId}>
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                  <ErrorMessage name="centerIds" component="div" className="text-sm text-red-600" />
                  {formik.values.centerIds.length === 0 ? (
                    <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                      No stops yet. Add collection centers in order.
                    </p>
                  ) : (
                    <>
                      <ul className="divide-y overflow-hidden rounded-lg border">
                        {formik.values.centerIds.map((id, index) => {
                          const c = byId.get(id);
                          const leg = legs.find((l) => l.fromIndex === index);
                          return (
                            <React.Fragment key={`${id}-${index}`}>
                              <li className="flex items-center gap-2 px-3 py-2">
                                <span className="w-6 text-xs text-muted-foreground">{index + 1}</span>
                                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                                  {c?.name ?? id}
                                </span>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                  onClick={() => move(index, -1)}
                                  disabled={index === 0}
                                >
                                  <ArrowUp className="h-4 w-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                  onClick={() => move(index, 1)}
                                  disabled={index === formik.values.centerIds.length - 1}
                                >
                                  <ArrowDown className="h-4 w-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-destructive"
                                  onClick={() => remove(index)}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </li>
                              {leg ? (
                                <li className="bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
                                  {leg.meters != null
                                    ? `↓ ≈ ${formatKm(leg.meters)} to next (straight-line)`
                                    : '↓ Distance unavailable (missing coordinates)'}
                                </li>
                              ) : null}
                            </React.Fragment>
                          );
                        })}
                      </ul>
                      {formik.values.centerIds.length >= 2 ? (
                        <p className="text-sm font-medium">
                          Whole route ≈{' '}
                          {allLegsKnown ? formatKm(totalMeters) : '—'}{' '}
                          <span className="font-normal text-muted-foreground">
                            (straight-line sum of stop-to-stop)
                          </span>
                        </p>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          Add at least two stops to see route distance.
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className={styleClasses.parentDiv}>
                <Label className={styleClasses.labelClassName}>Active</Label>
                <div className={`${styleClasses.inputClassName} flex items-center justify-between gap-3`}>
                  <p className="text-xs text-muted-foreground">
                    Inactive routes cannot be assigned to new rides.
                  </p>
                  <CustomSwitch
                    id="active"
                    checked={formik.values.active}
                    onChange={(checked) => formik.setFieldValue('active', checked)}
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row justify-end gap-3">
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full sm:w-24 gap-1 border-red-500 text-red-500 transition-colors ease-in-out duration-100 hover:bg-red-500 hover:text-white"
                  type="button"
                  onClick={() => router.push('/courier/routes')}
                  disabled={loading}
                >
                  <Ban className="h-4 w-4" />
                  <span>Cancel</span>
                </Button>
                <Button
                  disabled={loading}
                  size="sm"
                  type="button"
                  className="w-full sm:w-auto gap-1 text-white px-6 transition-colors ease-in-out duration-100 hover:text-black"
                  onClick={() => {
                    saveAndCloseRef.current = false;
                    formik.submitForm();
                  }}
                >
                  <Save className="h-4 w-4" />
                  <span>Save</span>
                </Button>
                <Button
                  disabled={loading}
                  size="sm"
                  type="button"
                  variant="secondary"
                  className="w-full sm:w-auto gap-1 px-6"
                  onClick={() => {
                    saveAndCloseRef.current = true;
                    formik.submitForm();
                  }}
                >
                  <Save className="h-4 w-4" />
                  <span>Save and Close</span>
                </Button>
              </div>
            </div>
          </Form>
        );
      }}
    </Formik>
  );
}
