'use client';

import React from 'react';
import { Form, Formik, FormikHelpers } from 'formik';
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
import { Ban, Save } from 'lucide-react';
import { createDriverAction, updateDriverAction } from '@/app/actions/courier.actions';
import type { DriverFormValues } from '@/lib/courier/drivers.service';
import { useInnerPageHeader } from '@/app/(dashboard)/page-header-context';

export type EligibleUserOption = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
};

export type DriverRecord = {
  id: string;
  authUserId: string;
  displayName: string;
  licenseNo: string | null;
  plateNo: string | null;
  vehicleLabel: string | null;
  vehicleType: string | null;
  active: boolean;
  routeIds: string[];
};

export type RouteOption = {
  id: string;
  name: string;
  code: string | null;
};

type DriverFormProps = {
  driver: DriverRecord | null;
  eligibleUsers: EligibleUserOption[];
  routes: RouteOption[];
};

const styleClasses = {
  parentDiv: 'grid w-full grid-cols-1 items-center gap-4 sm:grid-cols-4',
  labelClassName: 'text-sm text-black font-semibold capitalize',
  inputClassName: 'col-span-full w-full min-w-0 sm:col-span-3'
};

function mapServerIssues(
  issues: Record<string, string[] | undefined> | undefined,
  setErrors: FormikHelpers<DriverFormValues>['setErrors'],
  setTouched: FormikHelpers<DriverFormValues>['setTouched']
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

export default function DriverForm({ driver, eligibleUsers, routes }: DriverFormProps) {
  const [loading, setLoading] = React.useState(false);
  const saveAndCloseRef = React.useRef(false);
  const { toast } = useToast();
  const router = useRouter();
  const isEdit = Boolean(driver?.id);

  useInnerPageHeader({
    title: isEdit ? 'Edit driver' : 'New driver',
    subtitle: isEdit ? driver?.displayName : 'Link an eligible Auth user'
  });

  const selectOptions = eligibleUsers.map((u) => ({
    id: u.id,
    name: `${u.name} (${u.email})`
  }));

  const initialValues: DriverFormValues = {
    authUserId: driver?.authUserId ?? '',
    displayName: driver?.displayName ?? '',
    licenseNo: driver?.licenseNo ?? '',
    plateNo: driver?.plateNo ?? '',
    vehicleLabel: driver?.vehicleLabel ?? '',
    vehicleType: driver?.vehicleType ?? '',
    active: driver?.active ?? true,
    routeIds: driver?.routeIds ?? []
  };

  const validationSchema = Yup.object({
    authUserId: Yup.string().trim().required('Select an eligible auth user'),
    displayName: Yup.string()
      .trim()
      .max(150, 'Must be less than 150 characters')
      .required('Display name is required'),
    licenseNo: Yup.string().trim().max(50, 'Must be less than 50 characters'),
    plateNo: Yup.string().trim().max(30, 'Must be less than 30 characters'),
    vehicleLabel: Yup.string().trim().max(100, 'Must be less than 100 characters'),
    vehicleType: Yup.string().trim().max(50, 'Must be less than 50 characters'),
    active: Yup.boolean().required()
  });

  const handleSubmit = async (
    values: DriverFormValues,
    { setErrors, setTouched }: FormikHelpers<DriverFormValues>
  ) => {
    const closeAfterSave = saveAndCloseRef.current;
    try {
      setLoading(true);
      const respond = driver?.id
        ? await updateDriverAction(driver.id, values)
        : await createDriverAction(values);
      setLoading(false);

      if (!respond?.success) {
        mapServerIssues(respond.error?.issues, setErrors, setTouched);
        toast({
          variant: 'destructive',
          title: 'Error',
          description: respond.error?.message || respond.message || 'Could not save driver.'
        });
        return;
      }

      toast({
        variant: 'success',
        title: 'Success',
        description: isEdit ? 'Driver was updated successfully.' : 'Driver was created successfully.'
      });

      if (closeAfterSave) {
        router.push('/courier/drivers');
      } else if (!isEdit) {
        router.push(`/courier/drivers/${respond.data.id}/edit`);
      } else {
        router.refresh();
      }
    } catch (error: unknown) {
      setLoading(false);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error instanceof Error ? error.message : 'Could not save driver.'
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
            <CustomSelectField
              id="authUserId"
              placeholder="Auth user"
              label="Auth user"
              required
              value={formik.values.authUserId}
              onChange={(value) => {
                formik.setFieldValue('authUserId', value);
                const picked = eligibleUsers.find((u) => u.id === value);
                if (picked && !formik.values.displayName.trim()) {
                  formik.setFieldValue('displayName', picked.name);
                }
              }}
              options={selectOptions}
              styleClasses={styleClasses}
              emptyString={
                selectOptions.length === 0
                  ? 'No eligible users. In Channeling, enable Management Courier Drivers → drive on their UserGroup.'
                  : undefined
              }
            />
            <CustomFormField
              id="displayName"
              type="text"
              placeholder="Display name"
              required
              value={formik.values.displayName}
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              styleClasses={styleClasses}
            />
            <CustomFormField
              id="licenseNo"
              type="text"
              placeholder="License no"
              required={false}
              value={formik.values.licenseNo}
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              styleClasses={styleClasses}
            />
            <CustomFormField
              id="plateNo"
              type="text"
              placeholder="Vehicle plate"
              required={false}
              value={formik.values.plateNo}
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              styleClasses={styleClasses}
            />
            <CustomFormField
              id="vehicleType"
              type="text"
              placeholder="Vehicle type"
              required={false}
              value={formik.values.vehicleType}
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              styleClasses={styleClasses}
            />
            <CustomFormField
              id="vehicleLabel"
              type="text"
              placeholder="Vehicle label"
              required={false}
              value={formik.values.vehicleLabel}
              onChange={formik.handleChange}
              onBlur={formik.handleBlur}
              styleClasses={styleClasses}
            />

            <div className={styleClasses.parentDiv}>
              <Label className={styleClasses.labelClassName}>Active</Label>
              <div className={`${styleClasses.inputClassName} flex items-center justify-between gap-3`}>
                <p className="text-xs text-muted-foreground">
                  Inactive drivers cannot be assigned to new rides. Login uses the Auth DB account —
                  no local password here.
                </p>
                <CustomSwitch
                  id="active"
                  checked={formik.values.active}
                  onChange={(checked) => formik.setFieldValue('active', checked)}
                />
              </div>
            </div>

            <div className={styleClasses.parentDiv}>
              <Label className={styleClasses.labelClassName}>Allocated routes</Label>
              <div className={`${styleClasses.inputClassName} space-y-2`}>
                <p className="text-xs text-muted-foreground">
                  Driver can start rides on these routes from the app. Only one open ride at a time.
                </p>
                {routes.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No active routes available.</p>
                ) : (
                  <div className="grid gap-2 rounded-md border p-3 sm:grid-cols-2">
                    {routes.map((route) => {
                      const checked = formik.values.routeIds.includes(route.id);
                      return (
                        <label
                          key={route.id}
                          className="flex cursor-pointer items-start gap-2 text-sm"
                        >
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...formik.values.routeIds, route.id]
                                : formik.values.routeIds.filter((id) => id !== route.id);
                              formik.setFieldValue('routeIds', next);
                            }}
                          />
                          <span>
                            <span className="font-medium">{route.name}</span>
                            {route.code ? (
                              <span className="text-muted-foreground"> · {route.code}</span>
                            ) : null}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row justify-end gap-3">
              <Button
                size="sm"
                variant="outline"
                className="w-full sm:w-24 gap-1 border-red-500 text-red-500 transition-colors ease-in-out duration-100 hover:bg-red-500 hover:text-white"
                type="button"
                onClick={() => router.push('/courier/drivers')}
                disabled={loading}
              >
                <Ban className="h-4 w-4" />
                <span>Cancel</span>
              </Button>
              <Button
                disabled={loading || selectOptions.length === 0}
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
                disabled={loading || selectOptions.length === 0}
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
      )}
    </Formik>
  );
}
