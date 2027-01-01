import 'server-only';
import { prisma } from '@/lib/prisma';
import { channelingFetchAs } from '@/lib/channeling-user-api';
import type { AlertSection } from '@/types/alerts';
import { handleAlert } from './engine';
import { SECTIONS } from './sections';

const MAX_NOTE = 300;
type Editor = { id: string; name: string | null; email?: string | null; source: 'management-app' | 'ayu-studio' };
type Refusal = { status: number; errorCode: string; message: string };
const refuse = (status: number, errorCode: string, message: string): Refusal => ({ status, errorCode, message });

/** Checks and saves what someone did about an alert, for the app and Ayu Studio. "Known" needs one of the check's reasons. Null when saved. */
export async function saveAlertHandling(section: AlertSection, id: string, input: Record<string, unknown>, by: Editor): Promise<Refusal | null> {
  const { status, reason = null, note = null } = input;
  if (!/^[0-9a-f]{24}$/.test(id)) return refuse(404, 'not_found', 'This alert is no longer there.');
  if (status !== 'open' && status !== 'called' && status !== 'known') return refuse(400, 'invalid_input', 'Unknown status.');
  if (note !== null && (typeof note !== 'string' || note.length > MAX_NOTE)) return refuse(400, 'invalid_input', `Keep the note under ${MAX_NOTE} characters.`);
  const alert = await prisma.managementAlert.findUnique({ where: { id }, select: { check: true, name: true } });
  const reasons = SECTIONS[section].checks.find((c) => c.id === alert?.check)?.reasons;
  if (!alert || !reasons) return refuse(404, 'not_found', 'This alert is no longer there.');
  if (status === 'known' && !(typeof reason === 'string' && reasons.includes(reason))) return refuse(400, 'invalid_input', 'Choose a reason.');
  const known = status === 'known' ? (reason as string) : null;
  if (!(await handleAlert(id, section, { status, reason: known, note: note?.trim() || null }, by))) return refuse(409, 'closed', 'This alert has already closed.');
  await log(by, { status, alertId: id, name: alert.name, reason: known });
  return null;
}

/** Writes it to channeling's activity log, where everyone's activity is kept. The change itself stands if this fails. */
async function log(by: Editor, change: { status: string; alertId: string; name: string; reason: string | null }) {
  try {
    const res = await channelingFetchAs(by, '/api/management/alerts/activity', { method: 'POST', body: JSON.stringify({ ...change, source: by.source }) });
    if (!res.ok) throw new Error(`channeling answered ${res.status}`);
  } catch (error) {
    console.error('[alerts] activity log', change.alertId, change.status, error);
  }
}
