'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  ArrowRight,
  Clock,
  FilePlus2,
  Lock,
  Moon,
  MoonStar,
  ShieldAlert,
  Workflow
} from 'lucide-react';
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from '@archmage/ui';
import { CommonManagerHeader } from '@/components/common/common-manager-header';
import { usePermissions } from '@/components/hooks/use-permissions';
import { cn } from '@/lib/utils';

type ModuleCard = {
  href: string;
  title: string;
  description: string;
  step: string;
  icon: ReactNode;
  writeHint?: string;
};

type ProcessStep = {
  n: number;
  title: string;
  body: string;
  href?: string;
  linkLabel?: string;
};

const PROCESS_STEPS: ProcessStep[] = [
  {
    n: 1,
    title: 'Plan duties on Roster & Shifts',
    body: 'Publish or amend roster allocations first. Extra duties record otHours, night shifts record nightOt, and overnight shifts record otHours.',
    href: '/roster-shifts',
    linkLabel: 'Open Roster & Shifts Guide'
  },
  {
    n: 2,
    title: 'Submit Extra Duty OT (ED)',
    body: 'Select staff and shift date, click Load extra duties, pick the roster extra duty, and save. Hours are copied from RosterAllocation.otHours.',
    href: '/overtime-extra-duty',
    linkLabel: 'Open Extra Duty OT'
  },
  {
    n: 3,
    title: 'Submit Night OT (NT)',
    body: 'Load published or amended night shifts with nightOt > 0 (excluding extra duties). Hours are copied from RosterAllocation.nightOt.',
    href: '/overtime-night',
    linkLabel: 'Open Night OT'
  },
  {
    n: 4,
    title: 'Submit Overnight OT (ON)',
    body: 'Load published or amended overnight shifts with otHours > 0 (excluding extra duties and night-OT duties). Hours are copied from RosterAllocation.otHours.',
    href: '/overtime-overnight',
    linkLabel: 'Open Overnight OT'
  },
  {
    n: 5,
    title: 'Approve, reject, or cancel on OT Requests',
    body: 'Review all pending claims in one hub. Approve confirms the hours; reject or cancel requires a comment and frees the roster duty for a new claim.',
    href: '/overtime-requests',
    linkLabel: 'Open OT Requests'
  }
];

const MODULES: ModuleCard[] = [
  {
    href: '/overtime-requests',
    title: 'OT Requests',
    description:
      'Approval hub over all three review registers with summary cards, filters, and approve / reject / cancel actions.',
    step: 'Approve',
    icon: <Clock className="h-5 w-5" />,
    writeHint: 'edit to decide'
  },
  {
    href: '/overtime-extra-duty',
    title: 'Extra Duty OT',
    description:
      'Register for extra duties (allocationSource = extra). Prefix ED; hours copied from otHours.',
    step: 'Register',
    icon: <FilePlus2 className="h-5 w-5" />,
    writeHint: 'add / edit / delete'
  },
  {
    href: '/overtime-night',
    title: 'Night OT',
    description:
      'Register for night shifts with nightOt > 0 (not extra duties). Prefix NT; hours copied from nightOt.',
    step: 'Register',
    icon: <Moon className="h-5 w-5" />,
    writeHint: 'add / edit / delete'
  },
  {
    href: '/overtime-overnight',
    title: 'Overnight OT',
    description:
      'Register for overnight shifts with otHours > 0 (not extra or night-OT duties). Prefix ON; hours copied from otHours.',
    step: 'Register',
    icon: <MoonStar className="h-5 w-5" />,
    writeHint: 'add / edit / delete'
  }
];

const PERMISSION_ACTIONS = [
  {
    action: 'view',
    meaning:
      'Open Guide, OT Requests hub, and all three OT registers; load roster duties and export where available'
  },
  {
    action: 'add',
    meaning: 'Create Extra Duty OT, Night OT, and Overnight OT claims'
  },
  {
    action: 'edit',
    meaning:
      'Update pending claims and approve, reject, or cancel claims on OT Requests'
  },
  {
    action: 'delete',
    meaning: 'Delete pending claims from the three OT registers'
  }
] as const;

export default function OvertimeGuideWorkspace() {
  const { has, canAccess } = usePermissions();
  const canViewGuide =
    has('overtime-requests', 'view') || canAccess('/overtime');

  return (
    <div className="space-y-8">
      <CommonManagerHeader
        title="Overtime Guide"
        description="How roster duties become confirmed overtime claims across Extra Duty OT, Night OT, Overnight OT, and the OT Requests hub."
      />

      <Card className="rounded-lg border border-border shadow-sm">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Lock className="h-5 w-5 text-primary" />
            Permissions
          </CardTitle>
          <CardDescription>
            This Guide and every Overtime screen use the single Auth resource{' '}
            <strong>OT Requests</strong> (
            <code className="rounded bg-muted px-1 py-0.5 text-xs">
              overtime-requests
            </code>
            ). Grant it on the user’s User Group, then re-login.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {PERMISSION_ACTIONS.map((row) => {
              const granted = has('overtime-requests', row.action);
              return (
                <Badge
                  key={row.action}
                  variant="secondary"
                  className={cn(
                    'rounded-full border-0 font-medium capitalize',
                    granted
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-100'
                      : 'bg-muted text-muted-foreground hover:bg-muted'
                  )}
                >
                  {row.action}
                  {granted ? ' · granted' : ' · not granted'}
                </Badge>
              );
            })}
          </div>
          <ul className="space-y-2 text-sm text-muted-foreground">
            {PERMISSION_ACTIONS.map((row) => (
              <li key={row.action} className="flex gap-2">
                <span className="w-14 shrink-0 font-medium capitalize text-foreground">
                  {row.action}
                </span>
                <span>{row.meaning}</span>
              </li>
            ))}
          </ul>
          {!canViewGuide ? (
            <p className="text-sm text-amber-800 dark:text-amber-300">
              You do not have <strong>view</strong> on OT Requests. Ask an admin
              to grant it on your User Group.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card className="rounded-lg border border-border shadow-sm">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Workflow className="h-5 w-5 text-primary" />
            The simple story
          </CardTitle>
          <CardDescription>
            Roster & Shifts plans duties and OT hours → Overtime registers
            confirm those hours as claims → OT Requests approves them for
            reports and payroll.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="rounded-md bg-muted px-2.5 py-1 font-medium text-foreground">
              Roster & Shifts
            </span>
            <ArrowRight className="h-3.5 w-3.5" />
            <span className="rounded-md bg-muted px-2.5 py-1 font-medium text-foreground">
              Extra Duty · Night · Overnight
            </span>
            <ArrowRight className="h-3.5 w-3.5" />
            <span className="rounded-md bg-muted px-2.5 py-1 font-medium text-foreground">
              OT Requests (Approve)
            </span>
            <ArrowRight className="h-3.5 w-3.5" />
            <span className="rounded-md bg-muted px-2.5 py-1 font-medium text-foreground">
              Reports & Payroll
            </span>
          </div>
        </CardContent>
      </Card>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">End-to-end procedure</h2>
        <ol className="grid gap-3 lg:grid-cols-2">
          {PROCESS_STEPS.map((step) => {
            const linkOk = Boolean(step.href && canAccess(step.href));
            return (
              <li key={step.n}>
                <Card className="h-full rounded-lg border border-border shadow-sm">
                  <CardContent className="flex gap-3 p-4">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold tabular-nums text-primary">
                      {step.n}
                    </span>
                    <div className="min-w-0 space-y-1.5">
                      <p className="font-semibold">{step.title}</p>
                      <p className="text-sm text-muted-foreground">
                        {step.body}
                      </p>
                      {linkOk && step.href ? (
                        <Link
                          href={step.href}
                          className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                        >
                          {step.linkLabel}
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Module group</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {MODULES.map((mod) => {
            const allowed = canAccess(mod.href);
            const card = (
              <div
                className={cn(
                  'group block h-full rounded-lg border border-border bg-card p-4 shadow-sm transition-colors',
                  allowed
                    ? 'hover:border-primary/40 hover:bg-muted/20'
                    : 'opacity-60'
                )}
              >
                <div className="mb-3 flex items-start justify-between gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary">
                    {mod.icon}
                  </span>
                  <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {mod.step}
                  </span>
                </div>
                <p
                  className={cn(
                    'font-semibold',
                    allowed && 'group-hover:text-primary'
                  )}
                >
                  {mod.title}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {mod.description}
                </p>
                {mod.writeHint ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Needs <span className="font-medium">{mod.writeHint}</span>{' '}
                    on OT Requests
                  </p>
                ) : null}
                {allowed ? (
                  <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary">
                    Open
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                ) : (
                  <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-muted-foreground">
                    No access
                  </span>
                )}
              </div>
            );

            return allowed ? (
              <Link key={mod.href} href={mod.href}>
                {card}
              </Link>
            ) : (
              <div key={mod.href}>{card}</div>
            );
          })}
        </div>
      </section>

      <Card className="rounded-lg border border-amber-200/80 bg-amber-50/50 shadow-sm dark:border-amber-900/50 dark:bg-amber-950/20">
        <CardContent className="flex gap-3 p-4">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" />
          <div className="space-y-1 text-sm">
            <p className="font-semibold text-foreground">Hard rules</p>
            <ul className="list-inside list-disc space-y-1 text-muted-foreground">
              <li>
                Hours are <strong>copied server-side</strong> from the linked
                roster allocation at save — the form never accepts typed hours.
              </li>
              <li>
                Only <strong>one pending or approved claim</strong> is allowed
                per roster duty across all three registers. Rejecting or
                cancelling a claim frees the duty.
              </li>
              <li>
                An extra duty that uses a night or overnight shift type belongs{' '}
                <strong>only to Extra Duty OT</strong>.
              </li>
              <li>
                <strong>Day Off / PH</strong> holiday pay and night, meal, and
                overnight allowances stay on their Roster & Shifts screens.
              </li>
            </ul>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
