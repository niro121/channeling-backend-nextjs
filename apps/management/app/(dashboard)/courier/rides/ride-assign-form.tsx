'use client';

import React from 'react';
import { Form, Formik, FormikHelpers } from 'formik';
import * as Yup from 'yup';
import { useRouter } from 'next/navigation';
import { Button, CustomFormField, CustomSelectField, useToast } from '@archmage/ui';
import { Ban, Save } from 'lucide-react';
import { createRideAction } from '@/app/actions/courier.actions';
import type { RideAssignFormValues } from '@/lib/courier/rides.service';
import { useInnerPageHeader } from '@/app/(dashboard)/page-header-context';

type Option = { id: string; name: string; code: string | null; stopCount: number };
type DriverOption = { id: string; displayName: string; plateNo: string | null };

const validationSchema = Yup.object({
  routeId: Yup.string().required('Route is required'),
  driverId: Yup.string().required('Driver is required'),
  vehicleId: Yup.string(),
  scheduledAt: Yup.string(),
  code: Yup.string().max(50, 'Must be less than 50 characters')
});

const styleClasses = {
  parentDiv: 'grid w-full grid-cols-1 items-center gap-4 sm:grid-cols-4',
  labelClassName: 'text-sm text-black font-semibold capitalize',
  inputClassName: 'col-span-full w-full min-w-0 sm:col-span-3'
};

function mapServerIssues(
  issues: Record<string, string[] | undefined> | undefined,
  setErrors: FormikHelpers<RideAssignFormValues>['setErrors'],
  setTouched: FormikHelpers<RideAssignFormValues>['setTouched']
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

export default function RideAssignForm({
  routes,
  drivers
}: {
  routes: Option[];
  drivers: DriverOption[];
}) {
  const [loading, setLoading] = React.useState(false);
  const { toast } = useToast();
  const router = useRouter();

  useInnerPageHeader({ title: 'Assign ride', subtitle: 'Route → driver' });

  if (routes.length === 0 || drivers.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
        Need at least one active route and one active driver before assigning a ride.
      </div>
    );
  }

  const initialValues: RideAssignFormValues = {
    routeId: routes[0]?.id ?? '',
    driverId: drivers[0]?.id ?? '',
    vehicleId: '',
    scheduledAt: '',
    code: ''
  };

  const routeOptions = routes.map((r) => ({
    id: r.id,
    name: `${r.name}${r.code ? ` (${r.code})` : ''} · ${r.stopCount} stops`
  }));
  const driverOptions = drivers.map((d) => ({
    id: d.id,
    name: `${d.displayName}${d.plateNo ? ` · ${d.plateNo}` : ''}`
  }));

  const handleSubmit = async (
    values: RideAssignFormValues,
    { setErrors, setTouched }: FormikHelpers<RideAssignFormValues>
  ) => {
    try {
      setLoading(true);
      const respond = await createRideAction(values);
      setLoading(false);
      if (!respond?.success) {
        mapServerIssues(respond.error?.issues, setErrors, setTouched);
        toast({
          variant: 'destructive',
          title: 'Error',
          description: respond.error?.message || respond.message || 'Could not assign ride.'
        });
        return;
      }
      toast({
        variant: 'success',
        title: 'Success',
        description: 'Ride was assigned successfully.'
      });
      router.push(`/courier/rides/${respond.data.id}`);
    } catch (error: unknown) {
      setLoading(false);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error instanceof Error ? error.message : 'Could not assign ride.'
      });
    }
  };

  return (
    <Formik
      initialValues={initialValues}
      validationSchema={validationSchema}
      onSubmit={handleSubmit}
    >
      {(formik) => (
        <Form className="w-full">
          <div className="flex w-full flex-col gap-4 rounded-lg border p-6">
            <CustomSelectField
              id="routeId"
              placeholder="Route"
              label="Route"
              required
              value={formik.values.routeId}
              onChange={(value) => formik.setFieldValue('routeId', value)}
              options={routeOptions}
              styleClasses={styleClasses}
            />
            <CustomSelectField
              id="driverId"
              placeholder="Driver"
              label="Driver"
              required
              value={formik.values.driverId}
              onChange={(value) => formik.setFieldValue('driverId', value)}
              options={driverOptions}
              styleClasses={styleClasses}
            />

            <CustomFormField
              id="scheduledAt"
              type="datetime-local"
              placeholder="Scheduled (optional — blank uses now)"
              required={false}
              value={formik.values.scheduledAt}
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              styleClasses={styleClasses}
            />
            <CustomFormField
              id="code"
              type="text"
              placeholder="Ride code"
              required={false}
              value={formik.values.code}
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              styleClasses={styleClasses}
            />

            <div className="flex flex-col sm:flex-row justify-end gap-3">
              <Button
                size="sm"
                variant="outline"
                className="w-full sm:w-24 gap-1 border-red-500 text-red-500 transition-colors ease-in-out duration-100 hover:bg-red-500 hover:text-white"
                type="button"
                onClick={() => router.push('/courier/rides')}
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
                onClick={() => formik.submitForm()}
              >
                <Save className="h-4 w-4" />
                <span>Assign</span>
              </Button>
            </div>
          </div>
        </Form>
      )}
    </Formik>
  );
}
