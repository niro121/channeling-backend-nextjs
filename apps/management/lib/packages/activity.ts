import 'server-only';
import { channelingFetchAs } from '@/lib/channeling-user-api';
import type { PackageChange } from './packages.service';

export type PackageEditor = { id: string; email?: string | null; source: 'management-app' | 'ayu-studio' };

/** Writes package changes to channeling's activity log, where everyone's activity is kept. The change itself stands if this fails. */
export async function logPackageChanges(editor: PackageEditor, changes: PackageChange[]): Promise<void> {
  for (const change of changes) {
    try {
      const res = await channelingFetchAs(editor, '/api/management/packages/activity', { method: 'POST', body: JSON.stringify({ ...change, source: editor.source }) });
      if (!res.ok) throw new Error(`channeling answered ${res.status}`);
    } catch (error) {
      console.error('[packages] activity log', change, error);
    }
  }
}
