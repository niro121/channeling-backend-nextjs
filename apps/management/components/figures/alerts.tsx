'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Info, PhoneCall, RotateCcw } from 'lucide-react';
import type { AlertHandling, AlertsData, StudioAlert } from '@/types/alerts';
import { handleCentreAlertAction } from '@/app/actions/collection-centres.actions';
import { bucketLabel } from './centre-chart';
import { count, ModuleCard, rs, rsShort } from './format';
import { Button, cn, Input, Notice } from './ui';

/** What the badge counts: not dealt with yet, and recent enough to act on. */
export const needsAction = (a: StudioAlert) => a.status === 'open' && a.level !== 'long';

export function groupAlerts(alerts: StudioAlert[]) {
  return {
    now: alerts.filter(needsAction),
    long: alerts.filter((a) => a.status === 'open' && a.level === 'long'),
    handled: alerts.filter((a) => a.status !== 'open')
  };
}

type Handle = (id: string, handling: AlertHandling) => Promise<string | null>;

export function AlertsPanel({ data }: { data: AlertsData | null }) {
  const router = useRouter();
  const handle: Handle = async (id, handling) => {
    const saved = await handleCentreAlertAction(id, handling).catch(() => ({ success: false as const, message: 'Could not save that. Check your connection and try again.', gone: false }));
    if (saved.success || saved.gone) router.refresh();
    return saved.success ? null : saved.message;
  };
  if (!data) return <Notice>Could not load the alerts. Please refresh.</Notice>;
  if (!data.checkedTo) return <Notice>The checks haven’t run yet. They run every night, once enough days are in.</Notice>;
  const { now, long, handled } = groupAlerts(data.alerts);
  const list = (alerts: StudioAlert[]) => (
    <ul className="flex flex-col divide-y">
      {alerts.map((a) => (
        <AlertItem key={a.id} alert={a} check={data.checks.find((c) => c.id === a.check)!} handle={handle} />
      ))}
    </ul>
  );
  return (
    <>
      <p className="text-sm text-muted-foreground">Checked every night, up to {bucketLabel(data.checkedTo)}. The dates on the other tabs don’t change this list.</p>
      <ModuleCard title={`Needs action (${count(now.length)})`} description="Most urgent first, then by the money involved">
        {now.length ? (
          list(now)
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Check className="h-4 w-4 text-primary" aria-hidden /> Nothing new to follow up.
          </p>
        )}
      </ModuleCard>
      {long.length > 0 && (
        <ModuleCard title={`Going on for over 60 days (${count(long.length)})`} description="Closed, or under a new code? Choose a known reason to clear them from here.">
          {list(long)}
        </ModuleCard>
      )}
      {handled.length > 0 && (
        <ModuleCard title={`Being handled (${count(handled.length)})`} description="These close by themselves when things are back to normal. A call opens again after 7 days if nothing changed.">
          {list(handled)}
        </ModuleCard>
      )}
      <ModuleCard title="What is checked">
        <dl className="flex flex-col gap-2 text-sm">
          {data.checks.map((c) => (
            <div key={c.id}>
              <dt className="font-medium">{c.title}</dt>
              <dd className="text-muted-foreground">{c.rule}</dd>
            </div>
          ))}
        </dl>
      </ModuleCard>
    </>
  );
}

const small = 'h-10 px-4 text-sm sm:h-8 sm:px-3 sm:text-xs';

function AlertItem({ alert: a, check, handle }: { alert: StudioAlert; check: AlertsData['checks'][number]; handle: Handle }) {
  const [form, setForm] = useState<'called' | 'known' | null>(null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = (status: 'called' | 'known') => {
    setForm(status);
    setReason(a.reason ?? '');
    setNote(a.note ?? '');
    setError(null);
  };
  const save = async (handling: AlertHandling) => {
    setBusy(true);
    const message = await handle(a.id, handling);
    setBusy(false);
    setError(message);
    if (!message) setForm(null);
  };
  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="basis-full sm:min-w-64 sm:flex-1 sm:basis-0">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{a.name}</span>
            <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', a.level === 'urgent' ? 'bg-red-50 text-destructive' : 'bg-secondary text-muted-foreground')}>
              {check.title}
              {a.level === 'urgent' && ' · urgent'}
            </span>
          </p>
          <p className="mt-1 text-sm text-muted-foreground">{a.text}</p>
          {a.hint && (
            <p className="mt-1 flex gap-1.5 text-sm">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
              {a.hint}
            </p>
          )}
          {a.status !== 'open' && (
            <p className="mt-1 text-sm">
              <span className="font-medium">{a.status === 'called' ? 'Called' : a.reason}</span>
              {a.note && ` · ${a.note}`}
              <span className="text-muted-foreground">
                {a.handledBy && ` · ${a.handledBy}`}
                {a.handledAt && `, ${new Date(a.handledAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Colombo' })}`}
              </span>
            </p>
          )}
        </div>
        <Weeks weeks={a.weeks} />
        <div className="ml-auto w-28 text-right">
          <p className="font-semibold tabular-nums" title={rs(a.perWeek)}>
            {rsShort(a.perWeek)}
          </p>
          <p className="text-xs text-muted-foreground">{check.amount}</p>
        </div>
      </div>
      {form ? (
        <form
          className="mt-3 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save({ status: form, reason: form === 'known' ? reason : null, note: note.trim() || null });
          }}
        >
          {form === 'known' && (
            <select
              aria-label="Reason"
              required
              autoFocus
              className="h-10 w-full rounded-xl border bg-white px-3 text-base sm:h-9 sm:w-auto sm:text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            >
              <option value="">Choose a reason</option>
              {check.reasons.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          )}
          <Input aria-label="Note" autoFocus={form === 'called'} className="h-10 sm:h-9 sm:w-72" maxLength={300} placeholder={form === 'called' ? 'What did they say? (optional)' : 'Note (optional)'} value={note} onChange={(e) => setNote(e.target.value)} />
          <Button type="submit" className={small} disabled={busy}>
            Save
          </Button>
          <Button variant="ghost" className={small} disabled={busy} onClick={() => setForm(null)}>
            Cancel
          </Button>
        </form>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="outline" className={small} disabled={busy} onClick={() => start('called')}>
            <PhoneCall className="h-3.5 w-3.5" aria-hidden /> Called
          </Button>
          <Button variant="outline" className={small} disabled={busy} onClick={() => start('known')}>
            Known reason
          </Button>
          {a.status !== 'open' && (
            <Button variant="ghost" className={small} disabled={busy} onClick={() => void save({ status: 'open', reason: null, note: a.note })}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Open again
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </li>
  );
}

/** Net total of each of the last 12 weeks, enough to see the shape. */
function Weeks({ weeks }: { weeks: StudioAlert['weeks'] }) {
  const top = Math.max(1, ...weeks.map((w) => w.net));
  if (!weeks.length) return null;
  return (
    <div className="w-40 shrink-0">
      <div className="flex h-10 items-end gap-0.5 border-b" role="img" aria-label={`Net total per week from ${bucketLabel(weeks[0].from)}: ${weeks.map((w) => rs(w.net)).join(', ')}`}>
        {weeks.map((w) => (
          <span key={w.from} className="flex h-full flex-1 items-end" title={`Week from ${bucketLabel(w.from)}: ${rs(w.net)}`}>
            <span className="w-full rounded-t-sm bg-primary/70" style={{ height: `${(Math.max(0, w.net) / top) * 100}%` }} />
          </span>
        ))}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">Weekly, from {bucketLabel(weeks[0].from)}</p>
    </div>
  );
}
