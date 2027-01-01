'use server';

import { saveAlertHandling } from '@/lib/alerts/save';
import { getManagementMe } from '@/lib/management-access';
import { fetchServerSession } from '@/lib/session';
import type { AlertHandling } from '@/types/alerts';

/** Says what was done about a collection centre alert. `gone`: it has closed or is no longer there. */
export async function handleCentreAlertAction(id: string, handling: AlertHandling): Promise<{ success: true } | { success: false; message: string; gone?: boolean }> {
  const [{ access, features, userId }, session] = await Promise.all([getManagementMe(), fetchServerSession()]);
  if (access !== 'allowed' || !features.collectionCentres.view || !userId) return { success: false, message: "Access denied: You don't have permission to see collection centres." };
  try {
    const by = { id: userId, name: session?.user?.name ?? null, email: session?.user?.email, source: 'management-app' as const };
    const refused = await saveAlertHandling('wellness', String(id), { ...handling }, by);
    return refused ? { success: false, message: refused.message, gone: refused.errorCode === 'closed' || refused.errorCode === 'not_found' } : { success: true };
  } catch (e) {
    console.error('[collection centre alerts] save', e);
    return { success: false, message: 'Could not save that.' };
  }
}
