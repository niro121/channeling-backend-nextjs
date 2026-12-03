'use client';

import { useState } from 'react';
import { CommonManagerHeader } from '@/components/common/common-manager-header';
import { minutesToHhMm, type TimeframePolicyChangeUiRecord, type TimeframePolicyUiRecord } from '@/types/timeframe-policy';
import SectionTimeframePolicyForm from './section-timeframe-policy-form';
import SectionTimeframePolicyHistory from './section-timeframe-policy-history';

type Props = {
  initialPolicy: TimeframePolicyUiRecord;
  initialHistory: TimeframePolicyChangeUiRecord[];
};

export default function TimeframePolicyWorkspace({
  initialPolicy,
  initialHistory
}: Props) {
  const [policy, setPolicy] = useState(initialPolicy);
  const [history, setHistory] = useState(initialHistory);

  const handleSaved = (next: TimeframePolicyUiRecord) => {
    setPolicy(next);
    setHistory((prev) => [
      {
        id: `local-${Date.now()}`,
        before: {
          rosterDayStartMinutes: policy.rosterDayStartMinutes,
          minRestMinutes: policy.minRestMinutes,
          timezone: policy.timezone,
          attributionRule: policy.attributionRule,
          effectiveFrom: policy.effectiveFrom
        },
        after: {
          rosterDayStartMinutes: next.rosterDayStartMinutes,
          minRestMinutes: next.minRestMinutes,
          timezone: next.timezone,
          attributionRule: next.attributionRule,
          effectiveFrom: next.effectiveFrom
        },
        changeReason: next.lastChangeReason ?? 'Updated',
        createdAt: next.updatedAt ?? new Date().toISOString(),
        createdByUser: next.updatedByUser
      },
      ...prev
    ].slice(0, 10));
  };

  return (
    <div className="space-y-6">
      <CommonManagerHeader
        title="Timeframe Policy"
        description="Hospital roster day start, rest rules, and related date-time settings."
      />

      <div className="rounded-lg border bg-card p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Current policy</h2>
          {policy.isDefault ? (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800">
              Code default (not saved yet)
            </span>
          ) : (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800">
              Stored setting
            </span>
          )}
        </div>

        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-xs text-muted-foreground">Roster day start</dt>
            <dd className="text-sm font-medium">
              {minutesToHhMm(policy.rosterDayStartMinutes)} Asia/Colombo
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Minimum rest</dt>
            <dd className="text-sm font-medium">
              {policy.minRestMinutes === 0
                ? 'Off (0 minutes)'
                : `${policy.minRestMinutes} minutes`}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Attribution</dt>
            <dd className="text-sm font-medium">Shift start</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Effective from</dt>
            <dd className="text-sm font-medium">
              {policy.effectiveFrom ? policy.effectiveFrom.slice(0, 10) : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Last updated</dt>
            <dd className="text-sm font-medium">
              {policy.updatedAt
                ? new Date(policy.updatedAt).toLocaleString()
                : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Last change reason</dt>
            <dd className="text-sm font-medium">
              {policy.lastChangeReason?.trim() || '—'}
            </dd>
          </div>
        </dl>
      </div>

      <SectionTimeframePolicyForm
        initialPolicy={policy}
        onSaved={handleSaved}
      />

      <SectionTimeframePolicyHistory history={history} />
    </div>
  );
}
