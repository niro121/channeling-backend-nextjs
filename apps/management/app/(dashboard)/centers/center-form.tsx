'use client';

import React from 'react';
import { Form, Formik, FormikHelpers } from 'formik';
import * as Yup from 'yup';
import { useRouter } from 'next/navigation';
import { Button, CustomFormField, CustomSwitch, Label, useToast } from '@archmage/ui';
import { Ban, Save } from 'lucide-react';
import { createCenterAction, updateCenterAction } from '@/app/actions/courier.actions';
import type { CenterFormValues } from '@/lib/courier/centers.service';
import { useInnerPageHeader } from '@/app/(dashboard)/page-header-context';
import CenterLocationPicker from './center-location-picker';

export type CenterRecord = {
  id: string;
  name: string;
  code: string | null;
  address: string | null;
  lat: number;
  lng: number;
  radiusMeters: number;
  active: boolean;
};

type CenterFormProps = {
  center: CenterRecord | null;
};

const validationSchema = Yup.object({
  name: Yup.string()
    .trim()
    .max(150, 'Must be less than 150 characters')
    .required('Name is required'),
  code: Yup.string().trim().max(50, 'Must be less than 50 characters'),
  address: Yup.string().trim().max(300, 'Must be less than 300 characters'),
  lat: Yup.number()
    .typeError('Latitude must be a number')
    .min(-90, 'Latitude must be between -90 and 90')
    .max(90, 'Latitude must be between -90 and 90')
    .required('Latitude is required'),
  lng: Yup.number()
    .typeError('Longitude must be a number')
    .min(-180, 'Longitude must be between -180 and 180')
    .max(180, 'Longitude must be between -180 and 180')
    .required('Longitude is required'),
  radiusMeters: Yup.number()
    .typeError('Radius must be a number')
    .integer('Radius must be a whole number')
    .min(10, 'Radius must be at least 10 meters')
    .max(5000, 'Radius must be at most 5000 meters')
    .required('Radius is required'),
  active: Yup.boolean().required()
});

const styleClasses = {
  parentDiv: 'grid w-full grid-cols-1 items-center gap-4 sm:grid-cols-4',
  labelClassName: 'text-sm text-black font-semibold capitalize',
  inputClassName: 'col-span-full w-full min-w-0 sm:col-span-3'
};

function mapServerIssues(
  issues: Record<string, string[] | undefined> | undefined,
  setErrors: FormikHelpers<CenterFormValues>['setErrors'],
  setTouched: FormikHelpers<CenterFormValues>['setTouched']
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

export default function CenterForm({ center }: CenterFormProps) {
  const [loading, setLoading] = React.useState(false);
  const saveAndCloseRef = React.useRef(false);
  const { toast } = useToast();
  const router = useRouter();
  const isEdit = Boolean(center?.id);

  useInnerPageHeader({
    title: isEdit ? 'Edit center' : 'New center',
    subtitle: isEdit ? center?.name : 'Collection point'
  });

  const initialValues: CenterFormValues = {
    name: center?.name ?? '',
    code: center?.code ?? '',
    address: center?.address ?? '',
    lat: center?.lat ?? '',
    lng: center?.lng ?? '',
    radiusMeters: center?.radiusMeters ?? 50,
    active: center?.active ?? true
  };

  const handleSubmit = async (
    values: CenterFormValues,
    { setErrors, setTouched }: FormikHelpers<CenterFormValues>
  ) => {
    const closeAfterSave = saveAndCloseRef.current;
    try {
      setLoading(true);
      const respond = center?.id
        ? await updateCenterAction(center.id, values)
        : await createCenterAction(values);
      setLoading(false);

      if (!respond?.success) {
        mapServerIssues(respond.error?.issues, setErrors, setTouched);
        toast({
          variant: 'destructive',
          title: 'Error',
          description: respond.error?.message || respond.message || 'Could not save center.'
        });
        return;
      }

      toast({
        variant: 'success',
        title: 'Success',
        description: isEdit ? 'Center was updated successfully.' : 'Center was created successfully.'
      });

      if (closeAfterSave) {
        router.push('/centers');
      } else if (!isEdit) {
        router.push(`/centers/${respond.data.id}/edit`);
      } else {
        router.refresh();
      }
    } catch (error: unknown) {
      setLoading(false);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error instanceof Error ? error.message : 'Could not save center.'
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
      {(formik) => (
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
            <CustomFormField
              id="address"
              type="text"
              placeholder="Address"
              required={false}
              value={formik.values.address}
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              styleClasses={styleClasses}
            />

            <CenterLocationPicker
              address={formik.values.address}
              lat={formik.values.lat}
              lng={formik.values.lng}
              styleClasses={styleClasses}
              onCoordsChange={(lat, lng) => {
                formik.setFieldValue('lat', lat);
                formik.setFieldValue('lng', lng);
                formik.setFieldTouched('lat', true, false);
                formik.setFieldTouched('lng', true, false);
              }}
              onGeocodeMessage={(message, variant) => {
                if (!message) return;
                toast({
                  variant: variant === 'success' ? 'success' : 'destructive',
                  title: variant === 'success' ? 'Location found' : 'Map',
                  description: message
                });
              }}
            />

            <CustomFormField
              id="lat"
              type="number"
              placeholder="Latitude"
              required
              value={formik.values.lat}
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              styleClasses={styleClasses}
            />
            <CustomFormField
              id="lng"
              type="number"
              placeholder="Longitude"
              required
              value={formik.values.lng}
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              styleClasses={styleClasses}
            />
            <div className="flex w-full flex-col gap-1">
              <CustomFormField
                id="radiusMeters"
                type="number"
                placeholder="Collect radius (meters)"
                required
                min={10}
                max={5000}
                value={formik.values.radiusMeters}
                onChange={formik.handleChange}
                onBlur={formik.handleBlur}
                styleClasses={styleClasses}
              />
              <p className="text-xs text-muted-foreground sm:pl-[calc(25%+0.5rem)]">
                Drivers must be within this circle to mark Collected (default 50).
              </p>
            </div>

            <div className={styleClasses.parentDiv}>
              <Label className={styleClasses.labelClassName}>Active</Label>
              <div className={`${styleClasses.inputClassName} flex items-center justify-between gap-3`}>
                <p className="text-xs text-muted-foreground">
                  Inactive centers cannot be added to new routes.
                </p>
                <CustomSwitch
                  id="active"
                  checked={formik.values.active}
                  onChange={(checked) => formik.setFieldValue('active', checked)}
                />
              </div>
            </div>

            <div className="flex flex-col justify-end gap-3 sm:flex-row">
              <Button
                size="sm"
                variant="outline"
                className="w-full gap-1 border-red-500 text-red-500 transition-colors duration-100 ease-in-out hover:bg-red-500 hover:text-white sm:w-24"
                type="button"
                onClick={() => router.push('/centers')}
                disabled={loading}
              >
                <Ban className="h-4 w-4" />
                <span>Cancel</span>
              </Button>
              <Button
                disabled={loading}
                size="sm"
                type="button"
                className="w-full gap-1 px-6 text-white transition-colors duration-100 ease-in-out hover:text-black sm:w-auto"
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
                className="w-full gap-1 px-6 sm:w-auto"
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
      )}
    </Formik>
  );
}
