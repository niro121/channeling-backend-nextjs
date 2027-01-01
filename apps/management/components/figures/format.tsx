import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@archmage/ui';
import { cn } from '@/lib/utils';

export function rs(value: number): string {
  return `Rs ${Math.round(value).toLocaleString('en-US')}`;
}

/** From a million up: "Rs 127.61M". Smaller amounts stay in full. */
export const rsShort = (n: number) => (Math.abs(n) >= 1_000_000 ? `Rs ${(n / 1_000_000).toFixed(2)}M` : rs(n));

export function pct(value: number | null, digits = 0): string {
  return value == null ? '—' : `${(value * 100).toFixed(digits)}%`;
}

export function count(value: number): string {
  return value.toLocaleString('en-US');
}

/** ▲ 12% / ▼ 4% vs the previous period; "New" when there was nothing before. */
export function ChangePill({ value, inverse = false, className }: { value: number | null; inverse?: boolean; className?: string }) {
  if (value == null) {
    return <span className={cn('text-xs font-medium text-muted-foreground', className)}>New</span>;
  }
  const flat = Math.abs(value) < 0.005;
  const good = inverse ? value < 0 : value > 0;
  const Icon = flat ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 text-xs font-medium tabular-nums',
        flat ? 'text-muted-foreground' : good ? 'text-primary' : 'text-destructive',
        className
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {flat ? '0%' : `${Math.abs(value * 100).toFixed(0)}%`}
    </span>
  );
}

export function ModuleCard({
  title,
  description,
  className,
  children
}: {
  title: string;
  description?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className={cn('min-w-0', className)}>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
