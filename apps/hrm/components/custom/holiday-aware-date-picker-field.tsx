'use client';

import * as React from 'react';
import { ErrorMessage } from 'formik';
import {
  endOfDay,
  endOfToday,
  format as fmt,
  isAfter,
  isBefore,
  isValid,
  startOfDay,
  startOfToday
} from 'date-fns';
import { CalendarIcon } from 'lucide-react';
import {
  Button,
  Calendar,
  CalendarDayButton,
  cn,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger
} from '@archmage/ui';
import {
  getHolidayDatesForPickerAction,
  type HolidayPickerDate
} from '@/app/actions/common-actions/holiday-picker.actions';

type ShadcnCaptionLayout = 'dropdown' | 'label' | 'dropdown-months' | 'dropdown-years';
type ExternalCaptionLayout = ShadcnCaptionLayout | 'buttons' | 'dropdown-buttons';

type StyleClasses = {
  parentDiv?: string;
  labelClassName?: string;
  inputClassName?: string;
};

export type HolidayAwareDatePickerFieldProps = {
  id: string;
  placeholder: string;
  value: Date | null | undefined;
  onChange: (value?: Date) => void;
  onBlur: React.FocusEventHandler<any>;
  disabled?: boolean;
  required: boolean;
  styleClasses?: StyleClasses;
  error?: string;
  touched?: boolean;
  disablePast?: boolean;
  disableFuture?: boolean;
  disabledDates?: (Date | string)[];
  minDate?: Date;
  maxDate?: Date;
  captionLayout?: ExternalCaptionLayout;
  fromYear?: number;
  toYear?: number;
  useFormikError?: boolean;
  /** When false, behaves like a normal date picker (no holiday fetch/styles). */
  highlightHolidays?: boolean;
};

const normalizeToYMD = (d: Date | string) => {
  const date = typeof d === 'string' ? new Date(d) : d;
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${day}`;
};

function HolidayDayButton({
  className,
  day,
  modifiers,
  holidayName,
  ...props
}: React.ComponentProps<typeof CalendarDayButton> & {
  holidayName?: string;
}) {
  return (
    <CalendarDayButton
      className={cn(
        modifiers.holiday && 'relative',
        modifiers.holiday &&
          !modifiers.selected &&
          'bg-amber-50 text-amber-950 font-semibold ring-1 ring-inset ring-amber-400/70 hover:bg-amber-100',
        modifiers.holiday &&
          modifiers.selected &&
          'ring-2 ring-amber-300 ring-offset-1',
        className
      )}
      day={day}
      modifiers={modifiers}
      title={holidayName || undefined}
      aria-label={
        holidayName
          ? `${day.date.toLocaleDateString()} — ${holidayName}`
          : undefined
      }
      {...props}
    >
      <span>{day.date.getDate()}</span>
      {modifiers.holiday ? (
        <span
          aria-hidden
          className="bg-amber-500 absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full"
        />
      ) : null}
    </CalendarDayButton>
  );
}

/**
 * HRM-only date picker that optionally highlights gazetted public holidays.
 * Keeps shared `@archmage/ui` CustomDatePickerField unchanged for other apps.
 */
export default function HolidayAwareDatePickerField({
  id,
  placeholder,
  value,
  onChange,
  onBlur,
  disabled = false,
  required,
  styleClasses,
  error,
  touched,
  disablePast = false,
  disableFuture = false,
  disabledDates = [],
  minDate,
  maxDate,
  captionLayout = 'dropdown-buttons',
  fromYear,
  toYear,
  useFormikError = true,
  highlightHolidays = true
}: HolidayAwareDatePickerFieldProps) {
  const [open, setOpen] = React.useState(false);
  const [displayMonth, setDisplayMonth] = React.useState<Date>(
    value && isValid(value) ? value : new Date()
  );
  const [holidaysByYear, setHolidaysByYear] = React.useState<
    Record<number, HolidayPickerDate[]>
  >({});
  const loadedYearsRef = React.useRef<Set<number>>(new Set());
  const loadingYearsRef = React.useRef<Set<number>>(new Set());

  const disabledSet = React.useMemo(() => {
    const set = new Set<string>();
    disabledDates.forEach((d) => set.add(normalizeToYMD(d)));
    return set;
  }, [disabledDates]);

  const holidayNameByKey = React.useMemo(() => {
    const map = new Map<string, string>();
    Object.values(holidaysByYear).forEach((list) => {
      list.forEach((h) => map.set(h.dateKey, h.name));
    });
    return map;
  }, [holidaysByYear]);

  const loadYear = React.useCallback(async (year: number) => {
    if (!highlightHolidays) return;
    if (loadedYearsRef.current.has(year) || loadingYearsRef.current.has(year)) {
      return;
    }
    loadingYearsRef.current.add(year);
    try {
      const result = await getHolidayDatesForPickerAction(year);
      loadedYearsRef.current.add(year);
      setHolidaysByYear((prev) => ({
        ...prev,
        [year]: result.isError ? [] : (result.data ?? [])
      }));
    } finally {
      loadingYearsRef.current.delete(year);
    }
  }, [highlightHolidays]);

  React.useEffect(() => {
    if (!highlightHolidays || !open) return;
    const year = displayMonth.getFullYear();
    void loadYear(year);
    void loadYear(year - 1);
    void loadYear(year + 1);
  }, [highlightHolidays, open, displayMonth, loadYear]);

  React.useEffect(() => {
    if (value && isValid(value)) {
      setDisplayMonth(value);
    }
  }, [value]);

  const isDisabled = React.useCallback(
    (date: Date) => {
      if (disablePast && isBefore(startOfDay(date), startOfToday())) return true;
      if (disableFuture && isAfter(endOfDay(date), endOfToday())) return true;
      if (minDate && isBefore(startOfDay(date), startOfDay(minDate))) return true;
      if (maxDate && isAfter(endOfDay(date), endOfDay(maxDate))) return true;
      if (disabledSet.has(normalizeToYMD(date))) return true;
      return false;
    },
    [disablePast, disableFuture, minDate, maxDate, disabledSet]
  );

  const isHoliday = React.useCallback(
    (date: Date) => holidayNameByKey.has(normalizeToYMD(date)),
    [holidayNameByKey]
  );

  const handleSelect = (selected?: Date) => {
    if (!selected) return;
    if (!isDisabled(selected)) {
      onChange(selected);
      setOpen(false);
    }
  };

  const mappedCaptionLayout: ShadcnCaptionLayout =
    captionLayout === 'buttons'
      ? 'label'
      : captionLayout === 'dropdown-buttons'
        ? 'dropdown'
        : (captionLayout ?? 'label');

  return (
    <div className={styleClasses?.parentDiv}>
      <Label htmlFor={id} className={styleClasses?.labelClassName || ''}>
        {placeholder}
        {required && <span className="text-red-600"> *</span>}
      </Label>

      <div className={styleClasses?.inputClassName}>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              onBlur={onBlur}
              className={cn(
                'w-99 pl-3 text-left font-normal p-2 gap-x-3 border rounded outline-none focus-visible:ring-0 focus-visible:ring-offset-0',
                !value && 'text-muted-foreground',
                error && touched ? 'border-red-600' : 'border-gray-300'
              )}
              id={id}
              aria-invalid={!!(error && touched)}
              aria-describedby={error && touched ? `${id}-error` : undefined}
            >
              {value && isValid(value) ? (
                fmt(value, 'PPP')
              ) : (
                <span>{placeholder}</span>
              )}
              <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
            </Button>
          </PopoverTrigger>

          <PopoverContent className="w-auto p-0" align="start">
            <Calendar
              mode="single"
              month={displayMonth}
              onMonthChange={setDisplayMonth}
              selected={value && isValid(value) ? value : undefined}
              onSelect={handleSelect}
              disabled={isDisabled}
              captionLayout={mappedCaptionLayout}
              startMonth={fromYear ? new Date(fromYear, 0) : undefined}
              endMonth={toYear ? new Date(toYear, 11) : undefined}
              modifiers={
                highlightHolidays ? { holiday: isHoliday } : undefined
              }
              components={
                highlightHolidays
                  ? {
                      DayButton: (dayProps) => (
                        <HolidayDayButton
                          {...dayProps}
                          holidayName={holidayNameByKey.get(
                            normalizeToYMD(dayProps.day.date)
                          )}
                        />
                      )
                    }
                  : undefined
              }
            />
            {highlightHolidays ? (
              <div className="text-muted-foreground border-t px-3 py-2 text-xs">
                <span className="inline-flex items-center gap-1.5">
                  <span className="bg-amber-500 inline-block h-1.5 w-1.5 rounded-full" />
                  Public holiday
                </span>
              </div>
            ) : null}
          </PopoverContent>
        </Popover>

        {error && touched ? (
          <div
            id={`${id}-error`}
            className="invalid-feedback text-red-600 text-sm whitespace-pre-wrap pt-1 sm:pt-0 mt-2"
          >
            {error}
          </div>
        ) : useFormikError ? (
          <ErrorMessage
            name={id}
            component="div"
            id={`${id}-error`}
            className="invalid-feedback text-red-600 text-sm whitespace-pre-wrap pt-1 sm:pt-0 mt-2"
          />
        ) : null}
      </div>
    </div>
  );
}
