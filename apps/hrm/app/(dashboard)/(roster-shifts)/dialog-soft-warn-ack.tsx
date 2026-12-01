'use client';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@archmage/ui';

const MAX_VISIBLE = 8;

type DialogSoftWarnAckProps = {
  open: boolean;
  title?: string;
  warnings: string[];
  loading?: boolean;
  onOpenChange: (open: boolean) => void;
  onContinue: () => void | Promise<void>;
};

function cleanWarning(text: string): string {
  return text
    .replace(/\s*Continue allocating anyway\??\s*$/i, '')
    .replace(/\s*Continue anyway\??\s*$/i, '')
    .trim();
}

function classifyWarnings(warnings: string[]): {
  leave: string[];
  weeklyOff: string[];
  other: string[];
} {
  const leave: string[] = [];
  const weeklyOff: string[] = [];
  const other: string[] = [];

  for (const raw of warnings) {
    const text = cleanWarning(raw);
    if (!text) continue;
    const lower = text.toLowerCase();
    if (lower.includes('weekly off')) weeklyOff.push(text);
    else if (lower.includes('has leave') || lower.includes('leave covering'))
      leave.push(text);
    else other.push(text);
  }

  return { leave, weeklyOff, other };
}

/** Bold the staff label before “ has …”. */
function WarningLine({ text }: { text: string }) {
  const match = text.match(/^(.*?)\s+(has\s.+)$/i);
  if (!match) {
    return <span>{text}</span>;
  }
  return (
    <span>
      <span className="font-semibold text-foreground">{match[1]}</span>{' '}
      {match[2]}
    </span>
  );
}

function WarningGroup({
  label,
  items
}: {
  label: string;
  items: string[];
}) {
  if (!items.length) return null;
  const visible = items.slice(0, MAX_VISIBLE);
  const remaining = items.length - visible.length;

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
        <span className="ml-1 font-normal normal-case text-muted-foreground">
          ({items.length})
        </span>
      </p>
      <ul className="list-disc space-y-1.5 pl-4 text-sm text-foreground">
        {visible.map((item, index) => (
          <li key={`${label}-${index}`}>
            <WarningLine text={item} />
          </li>
        ))}
      </ul>
      {remaining > 0 ? (
        <p className="pl-4 text-xs text-muted-foreground">
          and {remaining} more…
        </p>
      ) : null}
    </div>
  );
}

/**
 * Soft-ack Continue dialog for weekly-off and leave-note overlaps.
 * Approved leave is no longer offered here: it is a hard rule for manual duties and
 * is flagged automatically on Fill and Copy.
 */
export default function DialogSoftWarnAck({
  open,
  title = 'Weekly off overlaps',
  warnings,
  loading = false,
  onOpenChange,
  onContinue
}: DialogSoftWarnAckProps) {
  const unique = [...new Set(warnings.map(cleanWarning).filter(Boolean))];
  const { leave, weeklyOff, other } = classifyWarnings(unique);
  const total = leave.length + weeklyOff.length + other.length;

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!loading) onOpenChange(next);
      }}
    >
      <AlertDialogContent className="sm:max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>
            {total > 0 ? (
              <>
                Found{' '}
                <span className="font-semibold text-foreground">{total}</span>{' '}
                overlap{total === 1 ? '' : 's'} with{' '}
                <span className="font-semibold text-foreground">weekly off</span>{' '}
                or leave. Continue anyway?
              </>
            ) : (
              'One or more staff have an overlap with this roster. Continue anyway?'
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {total > 0 ? (
          <div className="max-h-72 space-y-3 overflow-y-auto rounded-md border border-border bg-muted/30 px-3 py-3">
            <WarningGroup label="Weekly off days" items={weeklyOff} />
            <WarningGroup label="Leave notes" items={leave} />
            <WarningGroup label="Other" items={other} />
          </div>
        ) : null}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={loading}
            onClick={(event) => {
              event.preventDefault();
              void onContinue();
            }}
          >
            {loading ? 'Continuing…' : 'Continue'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
