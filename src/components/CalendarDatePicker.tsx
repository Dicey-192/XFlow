import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { DayOfWeekKey, WeeklyAvailability } from '../types/xflow';
import { parseISODate, toISODate } from '../utils/formatters';

interface CalendarDatePickerProps {
  value: string; // YYYY-MM-DD
  onChange: (nextIso: string) => void;
  weekStartDay?: 'monday' | 'sunday';
  availability?: WeeklyAvailability;
  label?: string;
  defaultOpen?: boolean;
}

const WEEKDAY_HEADERS_MON = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const WEEKDAY_HEADERS_SUN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const JS_DAY_TO_KEY: DayOfWeekKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export const CalendarDatePicker: React.FC<CalendarDatePickerProps> = ({
  value,
  onChange,
  weekStartDay = 'monday',
  availability,
  label,
  defaultOpen = false,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const selectedDate = useMemo(() => parseISODate(value), [value]);
  const [viewYear, setViewYear] = useState(() => selectedDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(() => selectedDate.getMonth());

  useEffect(() => {
    const parsed = parseISODate(value);
    setViewYear(parsed.getFullYear());
    setViewMonth(parsed.getMonth());
  }, [value]);

  const todayIso = toISODate(new Date());

  const monthLabel = useMemo(
    () =>
      new Date(viewYear, viewMonth, 1).toLocaleDateString('en-GB', {
        month: 'long',
        year: 'numeric',
      }),
    [viewYear, viewMonth]
  );

  const cells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const offset =
      weekStartDay === 'sunday' ? firstDay : firstDay === 0 ? 6 : firstDay - 1;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const list: Array<{ iso: string; dayNum: number; available: boolean } | null> = [];
    for (let i = 0; i < offset; i++) list.push(null);

    const monthStr = String(viewMonth + 1).padStart(2, '0');
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${viewYear}-${monthStr}-${String(d).padStart(2, '0')}`;
      const dayKey = JS_DAY_TO_KEY[new Date(viewYear, viewMonth, d).getDay()];
      const available = availability ? Boolean(availability[dayKey]?.enabled) : true;
      list.push({ iso, dayNum: d, available });
    }
    return list;
  }, [viewYear, viewMonth, weekStartDay, availability]);

  const stepMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const formattedSelected = selectedDate.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const headers = weekStartDay === 'sunday' ? WEEKDAY_HEADERS_SUN : WEEKDAY_HEADERS_MON;

  return (
    <div>
      {label && <span className="block text-sm font-medium text-white">{label}</span>}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="mt-2 flex min-h-[48px] w-full items-center justify-between gap-2 rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-left text-base text-white transition-colors hover:border-white/35 focus:border-white"
      >
        <span className="truncate">{formattedSelected}</span>
        <CalendarDays className="h-4 w-4 shrink-0 text-[#A1A1AA]" />
      </button>

      {open && (
        <div className="animate-fade-up mt-2 rounded-2xl border border-white/15 bg-[#0B0B0E] p-3.5 shadow-2xl">
          <div className="flex items-center justify-between pb-3">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              aria-label="Previous month"
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 text-[#A1A1AA] transition-colors hover:border-white/30 hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-semibold text-white">{monthLabel}</span>
            <button
              type="button"
              onClick={() => stepMonth(1)}
              aria-label="Next month"
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 text-[#A1A1AA] transition-colors hover:border-white/30 hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-[#71717A] pb-1.5">
            {headers.map((h) => (
              <span key={h}>{h}</span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {cells.map((cell, idx) => {
              if (!cell) return <div key={`empty-${idx}`} className="h-9" />;
              const isSelected = cell.iso === value;
              const isToday = cell.iso === todayIso;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => {
                    onChange(cell.iso);
                    setOpen(false);
                  }}
                  className={`relative flex h-9 items-center justify-center rounded-xl font-mono text-xs transition-all duration-150 active:scale-[0.94] ${
                    isSelected
                      ? 'bg-white font-semibold text-[#09090B]'
                      : isToday
                      ? 'border border-white/40 bg-white/10 font-semibold text-white'
                      : cell.available
                      ? 'text-white hover:bg-white/10'
                      : 'text-[#52525B] hover:bg-white/5 hover:text-[#A1A1AA]'
                  }`}
                >
                  {cell.dayNum}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
