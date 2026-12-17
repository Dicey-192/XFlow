import {
  RecurrenceRule,
  RecurrenceWeekday,
  RecurringSeries,
  TimeBlock,
} from '../types/xflow';
import { addDays, parseISODate, toISODate } from './formatters';

export const WEEKDAY_CODES: RecurrenceWeekday[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

export const WEEKDAY_SHORT_LABELS: Record<RecurrenceWeekday, string> = {
  MO: 'Mon',
  TU: 'Tue',
  WE: 'Wed',
  TH: 'Thu',
  FR: 'Fri',
  SA: 'Sat',
  SU: 'Sun',
};

export const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function jsDayToRecurrenceWeekday(jsDay: number): RecurrenceWeekday {
  // Date.getDay(): 0=Sun..6=Sat
  const map: RecurrenceWeekday[] = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  return map[jsDay] ?? 'MO';
}

export function buildVirtualOccurrenceId(seriesId: string, dateIso: string): string {
  return `occ::${seriesId}::${dateIso}`;
}

export function parseVirtualOccurrenceId(
  id: string
): { seriesId: string; occurrenceDate: string } | null {
  if (!id.startsWith('occ::')) return null;
  const parts = id.split('::');
  if (parts.length !== 3) return null;
  return { seriesId: parts[1], occurrenceDate: parts[2] };
}

export function toRRuleString(rule: RecurrenceRule): string {
  const parts: string[] = [`FREQ=${rule.frequency.toUpperCase()}`];
  const interval = Math.max(1, Math.round(rule.interval || 1));
  if (interval > 1) {
    parts.push(`INTERVAL=${interval}`);
  }

  if (rule.frequency === 'weekly') {
    const days =
      rule.byWeekdays && rule.byWeekdays.length > 0
        ? rule.byWeekdays
        : [jsDayToRecurrenceWeekday(parseISODate(rule.startDate).getDay())];
    parts.push(`BYDAY=${days.join(',')}`);
  } else if (rule.frequency === 'monthly') {
    const day = rule.byMonthDay ?? parseISODate(rule.startDate).getDate();
    parts.push(`BYMONTHDAY=${Math.max(1, Math.min(31, day))}`);
  } else if (rule.frequency === 'yearly') {
    const base = parseISODate(rule.startDate);
    const month = rule.byMonth ?? base.getMonth() + 1;
    const day = rule.byMonthDay ?? base.getDate();
    parts.push(`BYMONTH=${Math.max(1, Math.min(12, month))}`);
    parts.push(`BYMONTHDAY=${Math.max(1, Math.min(31, day))}`);
  }

  if (rule.endDate) {
    const compact = rule.endDate.replace(/-/g, '');
    parts.push(`UNTIL=${compact}T235959Z`);
  }

  return `RRULE:${parts.join(';')}`;
}

export function formatRecurrenceSummary(rule: RecurrenceRule): string {
  const intervalPrefix =
    rule.interval > 1
      ? `Every ${rule.interval} ${
          rule.frequency === 'weekly'
            ? 'weeks'
            : rule.frequency === 'monthly'
            ? 'months'
            : 'years'
        }`
      : rule.frequency === 'weekly'
      ? 'Weekly'
      : rule.frequency === 'monthly'
      ? 'Monthly'
      : 'Yearly';

  let detail = '';
  if (rule.frequency === 'weekly') {
    const days =
      rule.byWeekdays && rule.byWeekdays.length > 0
        ? rule.byWeekdays.map((d) => WEEKDAY_SHORT_LABELS[d]).join(', ')
        : WEEKDAY_SHORT_LABELS[jsDayToRecurrenceWeekday(parseISODate(rule.startDate).getDay())];
    detail = `on ${days}`;
  } else if (rule.frequency === 'monthly') {
    const day = rule.byMonthDay ?? parseISODate(rule.startDate).getDate();
    detail = `on day ${day}`;
  } else {
    const base = parseISODate(rule.startDate);
    const month = rule.byMonth ?? base.getMonth() + 1;
    const day = rule.byMonthDay ?? base.getDate();
    detail = `on ${day} ${MONTH_SHORT_NAMES[Math.max(0, Math.min(11, month - 1))]}`;
  }

  const endSuffix = rule.endDate ? ` · ends ${rule.endDate}` : '';
  return `${intervalPrefix} ${detail}${endSuffix}`;
}

export function matchesRecurrenceDate(rule: RecurrenceRule, dateIso: string): boolean {
  if (dateIso < rule.startDate) return false;
  if (rule.endDate && dateIso > rule.endDate) return false;

  const d = parseISODate(dateIso);
  const start = parseISODate(rule.startDate);
  const interval = Math.max(1, Math.round(rule.interval || 1));

  if (rule.frequency === 'weekly') {
    const days =
      rule.byWeekdays && rule.byWeekdays.length > 0
        ? rule.byWeekdays
        : [jsDayToRecurrenceWeekday(start.getDay())];
    const code = jsDayToRecurrenceWeekday(d.getDay());
    if (!days.includes(code)) return false;
    if (interval === 1) return true;
    const diffDays = Math.floor((d.getTime() - start.getTime()) / 86400000);
    const weekDelta = Math.floor(diffDays / 7);
    return weekDelta % interval === 0;
  }

  if (rule.frequency === 'monthly') {
    const targetDay = rule.byMonthDay ?? start.getDate();
    const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const effectiveDay = Math.min(targetDay, daysInMonth);
    if (d.getDate() !== effectiveDay) return false;
    if (interval === 1) return true;
    const monthsDiff =
      (d.getFullYear() - start.getFullYear()) * 12 + (d.getMonth() - start.getMonth());
    return monthsDiff >= 0 && monthsDiff % interval === 0;
  }

  // Yearly
  const targetMonth = rule.byMonth ?? start.getMonth() + 1;
  const targetDay = rule.byMonthDay ?? start.getDate();
  if (d.getMonth() + 1 !== targetMonth) return false;
  const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const effectiveDay = Math.min(targetDay, daysInMonth);
  if (d.getDate() !== effectiveDay) return false;
  if (interval === 1) return true;
  const yearDiff = d.getFullYear() - start.getFullYear();
  return yearDiff >= 0 && yearDiff % interval === 0;
}

/**
 * Generates materialized TimeBlocks combining standalone/detached TimeBlocks
 * and virtual occurrences from RecurringSeries inside [rangeStartIso, rangeEndIso].
 */
export function resolveScheduleBlocks(
  blocks: TimeBlock[],
  seriesList: RecurringSeries[],
  rangeStartIso?: string,
  rangeEndIso?: string
): TimeBlock[] {
  const today = new Date();
  const startIso = rangeStartIso ?? addDays(toISODate(today), -60);
  const endIso = rangeEndIso ?? addDays(toISODate(today), 90);

  if (seriesList.length === 0) return blocks;

  const detachedKeys = new Set<string>();
  for (const b of blocks) {
    if (b.seriesId && b.occurrenceDate) {
      detachedKeys.add(`${b.seriesId}::${b.occurrenceDate}`);
    }
  }

  const virtuals: TimeBlock[] = [];

  for (const series of seriesList) {
    const excluded = new Set(series.excludedDates ?? []);
    const completed = new Set(series.completedDates ?? []);

    const effectiveStart =
      series.rule.startDate > startIso ? series.rule.startDate : startIso;
    const effectiveEnd =
      series.rule.endDate && series.rule.endDate < endIso ? series.rule.endDate : endIso;

    if (effectiveStart > effectiveEnd) continue;

    let cursor = effectiveStart;
    // Safety cap of 420 days per series expansion window
    let guard = 0;
    while (cursor <= effectiveEnd && guard < 420) {
      guard += 1;
      if (
        !excluded.has(cursor) &&
        !detachedKeys.has(`${series.id}::${cursor}`) &&
        matchesRecurrenceDate(series.rule, cursor)
      ) {
        virtuals.push({
          id: buildVirtualOccurrenceId(series.id, cursor),
          title: series.title,
          projectId: series.projectId,
          date: cursor,
          startHour: series.startHour,
          durationHours: series.durationHours,
          status: completed.has(cursor) ? 'completed' : 'scheduled',
          billingMode: series.billingMode,
          hourlyRateOverride: series.hourlyRateOverride,
          fixedPrice: series.fixedPrice,
          notes: series.notes,
          reminderMinutes: series.reminderMinutes,
          externalSync: series.externalSync,
          seriesId: series.id,
          occurrenceDate: cursor,
          isRecurringVirtual: true,
        });
      }
      cursor = addDays(cursor, 1);
    }
  }

  return [...blocks, ...virtuals];
}
