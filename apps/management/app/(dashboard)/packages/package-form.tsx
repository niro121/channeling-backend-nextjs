'use client';

import React from 'react';
import { Form, Formik, FormikHelpers } from 'formik';
import * as Yup from 'yup';
import { useRouter } from 'next/navigation';
import { Badge, Button, CustomSelectField, CustomSwitch, Label, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, useToast } from '@archmage/ui';
import { Ban, Save } from 'lucide-react';
import { updatePackageAction } from '@/app/actions/packages.actions';
import { useInnerPageHeader } from '@/app/(dashboard)/page-header-context';
import type { PackageDetail, PackageFormValues } from '@/lib/packages/packages.service';
import { BUYER_NAMES } from './columns';

const validationSchema = Yup.object({ group: Yup.string().oneOf(['auto', 'company', 'public']).required('Choose who buys it'), focus: Yup.boolean().required() });

const styleClasses = {
  parentDiv: 'grid w-full grid-cols-1 items-center gap-4 sm:grid-cols-4',
  labelClassName: 'text-sm text-black font-semibold capitalize',
  inputClassName: 'col-span-full w-full min-w-0 sm:col-span-3'
};

const Fixed = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className={styleClasses.parentDiv}>
    <Label className={styleClasses.labelClassName}>{label}</Label>
    <div className={`${styleClasses.inputClassName} text-sm`}>{children}</div>
  </div>
);

export default function PackageForm({ data }: { data: PackageDetail }) {
  const saveAndCloseRef = React.useRef(false);
  const { toast } = useToast();
  const router = useRouter();
  useInnerPageHeader({ title: 'Edit package', subtitle: data.name });

  const handleSubmit = async (values: PackageFormValues, { setErrors }: FormikHelpers<PackageFormValues>) => {
    const closeAfterSave = saveAndCloseRef.current;
    const res = await updatePackageAction(data.id, values).catch(() => ({ success: false as const, message: 'Could not save the package.', error: undefined }));
    if (!res.success) {
      const issue = res.error?.issues?.group?.[0];
      if (issue) setErrors({ group: issue });
      toast({ variant: 'destructive', title: 'Error', description: res.message || 'Could not save the package.' });
      return;
    }
    toast({ variant: 'success', title: 'Success', description: 'Package was updated successfully.' });
    if (closeAfterSave) router.push('/packages');
    else router.refresh();
  };

  return (
    <Formik initialValues={{ group: data.group ?? 'auto', focus: data.focus }} validationSchema={validationSchema} onSubmit={handleSubmit} enableReinitialize>
      {(formik) => (
        <Form className="flex w-full flex-col gap-4 rounded-lg border p-6">
          <Fixed label="Name">{data.name}</Fixed>
          <Fixed label="Kind">
            <Badge variant={data.wellness ? 'secondary' : 'outline'}>{data.wellness ? 'Wellness' : 'Not wellness'}</Badge>
            <span className="ml-2 text-xs text-muted-foreground">Wellness when it has at least one lab test</span>
          </Fixed>
          <CustomSelectField
            id="group"
            placeholder="Buyer"
            required
            value={formik.values.group}
            onChange={(v) => void formik.setFieldValue('group', v)}
            options={[
              { id: 'auto', name: `From the name (${data.fromName ? BUYER_NAMES[data.fromName] : 'not clear'})` },
              { id: 'company', name: BUYER_NAMES.company },
              { id: 'public', name: BUYER_NAMES.public }
            ]}
            styleClasses={styleClasses}
          />
          <div className={styleClasses.parentDiv}>
            <Label className={styleClasses.labelClassName}>Focus package</Label>
            <div className={`${styleClasses.inputClassName} flex items-center justify-between gap-3`}>
              <p className="text-xs text-muted-foreground">Starred, and shown on the dashboards with its sales this month.</p>
              <CustomSwitch id="focus" checked={formik.values.focus} onChange={(checked) => void formik.setFieldValue('focus', checked)} />
            </div>
          </div>

          <div className="flex flex-col justify-end gap-3 sm:flex-row">
            <Button
              size="sm"
              variant="outline"
              className="w-full gap-1 border-red-500 text-red-500 transition-colors duration-100 ease-in-out hover:bg-red-500 hover:text-white sm:w-24"
              type="button"
              onClick={() => router.push('/packages')}
              disabled={formik.isSubmitting}
            >
              <Ban className="h-4 w-4" />
              <span>Cancel</span>
            </Button>
            {[false, true].map((close) => (
              <Button
                key={String(close)}
                disabled={formik.isSubmitting}
                size="sm"
                type="button"
                variant={close ? 'secondary' : 'default'}
                className="w-full gap-1 px-6 sm:w-auto"
                onClick={() => {
                  saveAndCloseRef.current = close;
                  void formik.submitForm();
                }}
              >
                <Save className="h-4 w-4" />
                <span>{close ? 'Save and Close' : 'Save'}</span>
              </Button>
            ))}
          </div>

          <div className="border-t pt-4">
            <h2 className="text-sm font-semibold">What Altrumo has in it</h2>
            <p className="text-xs text-muted-foreground">The name, codes and services come from Altrumo, so change them there.{!data.listed && ' This package is no longer in Altrumo’s list.'}</p>
            {data.versions.map((v) => (
              <div key={v.code} className="mt-3 overflow-hidden rounded-lg border">
                <p className="bg-muted/50 px-4 py-2 text-xs font-semibold">
                  {v.code} · {v.services.length} services
                </p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Code</TableHead>
                      <TableHead>Service</TableHead>
                      <TableHead>Department</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {v.services.map((s) => (
                      <TableRow key={s.code}>
                        <TableCell>{s.code}</TableCell>
                        <TableCell>{s.name || '—'}</TableCell>
                        <TableCell>
                          {s.dept || '—'} {s.lab && <Badge variant="secondary">Lab test</Badge>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ))}
          </div>
        </Form>
      )}
    </Formik>
  );
}
