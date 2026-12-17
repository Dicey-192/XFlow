import {
  BillingMode,
  CurrencyCode,
  Project,
  RoundingRule,
  TimeBlock,
} from '../types/xflow';

export const CURRENCY_META: Record<
  CurrencyCode,
  { code: CurrencyCode; symbol: string; name: string; rateFromGbp: number }
> = {
  GBP: { code: 'GBP', symbol: '£', name: 'British Pound', rateFromGbp: 1 },
  USD: { code: 'USD', symbol: '$', name: 'US Dollar', rateFromGbp: 1.27 },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro', rateFromGbp: 1.17 },
  CAD: { code: 'CAD', symbol: 'CA$', name: 'Canadian Dollar', rateFromGbp: 1.77 },
  AUD: { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', rateFromGbp: 1.95 },
  JPY: { code: 'JPY', symbol: '¥', name: 'Japanese Yen', rateFromGbp: 195 },
};

export function convertFromGbp(amountGbp: number, currency: CurrencyCode): number {
  const rate = CURRENCY_META[currency]?.rateFromGbp ?? 1;
  return amountGbp * rate;
}

export function convertToGbp(amountInCurrency: number, currency: CurrencyCode): number {
  const rate = CURRENCY_META[currency]?.rateFromGbp ?? 1;
  return rate > 0 ? amountInCurrency / rate : amountInCurrency;
}

export function formatCurrency(
  amountGbp: number,
  currency: CurrencyCode = 'GBP',
  showDecimals = false
): string {
  const converted = convertFromGbp(amountGbp, currency);
  const decimals = currency === 'JPY' ? 0 : showDecimals ? 2 : 0;
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(converted);
}

export function applyRoundingHours(hours: number, rule: RoundingRule): number {
  if (rule === 'nearest_15') return Math.max(0.25, Math.round(hours * 4) / 4);
  if (rule === 'nearest_30') return Math.max(0.5, Math.round(hours * 2) / 2);
  return hours;
}

export function computeBlockValueGbp(
  block: TimeBlock,
  project: Project | undefined,
  roundingRule: RoundingRule = 'exact'
): number {
  if (project && !project.billable && !block.billingMode) return 0;

  const mode: BillingMode | undefined = block.billingMode ?? project?.billingMode;
  if (!mode) return 0;

  if (mode === 'fixed') {
    const fixed = block.fixedPrice ?? (project?.billable ? project.fixedPrice : 0);
    return Math.max(0, fixed);
  }

  const rate =
    block.hourlyRateOverride ?? (project?.billable ? project.hourlyRate : 0);
  if (rate <= 0) return 0;
  const billableHours = applyRoundingHours(block.durationHours, roundingRule);
  return billableHours * rate;
}

export function toISODate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDays(iso: string, delta: number): string {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + delta);
  return toISODate(d);
}

export function getMondayOfWeek(
  referenceDate: Date,
  weekStart: 'monday' | 'sunday' = 'monday'
): Date {
  const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const day = d.getDay();
  if (weekStart === 'sunday') {
    d.setDate(d.getDate() - day);
    return d;
  }
  const diffToMon = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMon);
  return d;
}

export function getWeekDates(
  weekOffset = 0,
  referenceDate = new Date(),
  weekStart: 'monday' | 'sunday' = 'monday'
): string[] {
  const start = getMondayOfWeek(referenceDate, weekStart);
  start.setDate(start.getDate() + weekOffset * 7);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return toISODate(d);
  });
}

export function getMonthInfo(monthOffset = 0, referenceDate = new Date()): {
  year: number;
  monthIndex: number;
  monthPrefix: string;
  label: string;
  dates: string[];
} {
  const target = new Date(referenceDate.getFullYear(), referenceDate.getMonth() + monthOffset, 1);
  const year = target.getFullYear();
  const monthIndex = target.getMonth();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const monthPrefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
  const dates = Array.from(
    { length: daysInMonth },
    (_, i) => `${monthPrefix}-${String(i + 1).padStart(2, '0')}`
  );
  return {
    year,
    monthIndex,
    monthPrefix,
    label: target.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }),
    dates,
  };
}

export function formatHours(hours: number): string {
  const totalMinutes = Math.max(0, Math.round(hours * 60));
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatTimeDecimal(decimalHour: number): string {
  const totalMinutes = Math.round((((decimalHour % 24) + 24) % 24) * 60) % (24 * 60);
  const hrs24 = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const period = hrs24 >= 12 ? 'PM' : 'AM';
  const hrs12 = hrs24 % 12 === 0 ? 12 : hrs24 % 12;
  return `${hrs12}:${String(mins).padStart(2, '0')} ${period}`;
}

export function decimalToTimeInput(decimalHour: number): string {
  const totalMinutes = Math.round((((decimalHour % 24) + 24) % 24) * 60) % (24 * 60);
  const hrs24 = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${String(hrs24).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function timeInputToDecimal(timeStr: string): number {
  const [hStr, mStr] = timeStr.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 9;
  return Math.max(0, Math.min(23.9833, h + m / 60));
}

export function durationToHoursMinutes(durationHours: number): {
  hours: number;
  minutes: number;
} {
  const totalMins = Math.max(1, Math.round(durationHours * 60));
  return {
    hours: Math.floor(totalMins / 60),
    minutes: totalMins % 60,
  };
}

export function formatDurationClock(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function getShortDayLabel(iso: string): string {
  return parseISODate(iso).toLocaleDateString('en-GB', { weekday: 'short' });
}

export function getSingleLetterDay(iso: string): string {
  return parseISODate(iso).toLocaleDateString('en-GB', { weekday: 'narrow' });
}

export function getDayNumber(iso: string): number {
  return parseISODate(iso).getDate();
}

export function getReadableDate(iso: string): string {
  return parseISODate(iso).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

export function getShortMonthDay(iso: string): string {
  return parseISODate(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
}

export function getMonthLabel(date = new Date()): string {
  return date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}
