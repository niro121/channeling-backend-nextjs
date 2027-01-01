'use server';

import { revalidatePath } from 'next/cache';
import { getManagementMe } from '@/lib/management-access';
import { logPackageChanges } from '@/lib/packages/activity';
import * as packages from '@/lib/packages/packages.service';
import { fetchServerSession } from '@/lib/session';

type Fail = { success: false; message: string };
type Result<T> = { success: true; data: T } | Fail;
type IssuesFail = { success: false; message?: string; error?: { message: string; issues?: Record<string, string[] | undefined> } };

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/** Checked with channeling on every call, so removing the privilege takes effect straight away. */
async function gate(action: 'view' | 'edit'): Promise<Fail | null> {
  const { access, features } = await getManagementMe();
  if (access === 'allowed' && features.packages[action]) return null;
  return { success: false, message: `Access denied: You don't have permission to ${action} packages.` };
}

async function log(changes: packages.PackageChange[]) {
  const user = (await fetchServerSession())?.user;
  if (user?.id) await logPackageChanges({ id: user.id, email: user.email, source: 'management-app' }, changes);
}

export async function getAllPackages(params: { page?: string; limit?: string; keyword?: string; wellness?: string; buyer?: string; listed?: string; focus?: string }): Promise<{
  success: boolean;
  message?: string;
  data: packages.PackageListRow[];
  totalRecords: number;
}> {
  const blocked = await gate('view');
  if (blocked) return { ...blocked, data: [], totalRecords: 0 };
  try {
    return { success: true, ...(await packages.listPackages({ ...params, page: Number(params.page), limit: Number(params.limit) })) };
  } catch (e) {
    console.error('[packages list]', e);
    return { success: false, message: 'Could not load the packages.', data: [], totalRecords: 0 };
  }
}

export async function getPackageAction(id: string): Promise<Result<packages.PackageDetail>> {
  const blocked = await gate('edit');
  if (blocked) return blocked;
  if (!OBJECT_ID.test(id)) return { success: false, message: 'Invalid package.' };
  const data = await packages.getPackage(id);
  return data ? { success: true, data } : { success: false, message: 'Package not found.' };
}

export async function updatePackageAction(id: string, input: packages.PackageFormValues): Promise<{ success: true; data: { id: string } } | IssuesFail> {
  const blocked = await gate('edit');
  if (blocked) return { ...blocked, error: { message: blocked.message } };
  if (!OBJECT_ID.test(id)) return { success: false, message: 'Invalid package.', error: { message: 'Invalid package.' } };
  try {
    const result = await packages.updatePackage(id, input);
    if (!result.success) return { success: false, message: result.error.message, error: result.error };
    await log(result.changes);
    revalidatePath('/packages');
    revalidatePath(`/packages/${id}/edit`);
    revalidatePath('/dashboard');
    revalidatePath('/wellness');
    return { success: true, data: result.data };
  } catch (e) {
    console.error('[packages update]', e);
    return { success: false, message: 'Could not save the package.', error: { message: 'Could not save the package.' } };
  }
}

export async function setPackageFocusAction(id: string, focus: boolean): Promise<Result<{ id: string }>> {
  const blocked = await gate('edit');
  if (blocked) return blocked;
  if (!OBJECT_ID.test(id) || typeof focus !== 'boolean') return { success: false, message: 'Invalid package.' };
  const changes = await packages.setPackageFocus(id, focus);
  if (!changes) return { success: false, message: 'Package not found.' };
  await log(changes);
  revalidatePath('/packages');
  revalidatePath('/dashboard');
  revalidatePath('/wellness');
  return { success: true, data: { id } };
}
