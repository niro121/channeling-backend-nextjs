import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

export { cn };

/** The small building blocks of the Altrumo figures, the same as Ayu Studio's so its screens fit here. */
export const Card = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn('rounded-2xl border bg-card text-card-foreground shadow-sm', className)} {...p} />;

const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

export function Button({ className, variant = 'primary', type = 'button', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'outline' | 'ghost' }) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex h-10 items-center justify-center gap-2 rounded-full px-5 text-sm font-medium transition-colors disabled:opacity-50',
        FOCUS,
        variant === 'primary' && 'bg-primary text-primary-foreground hover:bg-primary/90',
        variant === 'outline' && 'border bg-background hover:bg-secondary',
        variant === 'ghost' && 'hover:bg-secondary',
        className
      )}
      {...p}
    />
  );
}

export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => (
  <input className={cn('h-11 w-full rounded-xl border bg-white px-3 text-base sm:text-sm placeholder:text-placeholder', FOCUS, className)} {...p} />
);

export const Notice = ({ children }: { children: React.ReactNode }) => (
  <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">{children}</div>
);

/** One choice out of a few. Scrolls sideways where it doesn't fit. */
export function Choice<T extends { label: string }>({ label, options, value, onChange }: { label: string; options: readonly T[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex max-w-full overflow-x-auto rounded-full border p-0.5 [scrollbar-width:none]">
      {options.map((o) => (
        <button
          key={o.label}
          type="button"
          aria-pressed={value === o}
          className={cn(
            'shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:py-1',
            value === o ? 'bg-secondary font-medium text-primary' : 'text-muted-foreground hover:text-foreground'
          )}
          onClick={() => onChange(o)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** The phone lists show this many at first. */
export const PHONE_ROWS = 20;

export const ShowAll = ({ rows, onClick }: { rows: number; onClick: () => void }) => (
  <button type="button" className="w-full border-t px-4 py-3.5 text-sm font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" onClick={onClick}>
    Show all {rows.toLocaleString('en-US')}
  </button>
);

/** Sort order for the phone lists, which have no headings to tap. */
export function SortSelect<K extends string>({ columns, sort, onSort }: { columns: readonly { key: K; label: string }[]; sort: { key: K; down: boolean }; onSort: (key: K) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm text-muted-foreground">
      Sort by
      <select className="h-9 min-w-0 flex-1 rounded-xl border bg-white px-2 text-base text-foreground" value={sort.key} onChange={(e) => onSort(e.target.value as K)}>
        {columns.map((c) => (
          <option key={c.key} value={c.key}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );
}
