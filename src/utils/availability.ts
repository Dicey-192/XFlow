import {
  DayOfWeekKey,
  GoogleCalendarEvent,
  TimeBlock,
  WeeklyAvailability,
} from '../types/xflow';
import { formatTimeDecimal, parseISODate, toISODate } from './formatters';

export const ORDERED_DAYS_MONDAY: DayOfWeekKey[] = [
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
];

export const ORDERED_DAYS_SUNDAY: DayOfWeekKey[] = [
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
];

export const DAY_KEY_LABELS: Record<DayOfWeekKey, { short: string; full: string }> = {
  mon: { short: 'Mon', full: 'Monday' },
  tue: { short: 'Tue', full: 'Tuesday' },
  wed: { short: 'Wed', full: 'Wednesday' },
  thu: { short: 'Thu', full: 'Thursday' },
  fri: { short: 'Fri', full: 'Friday' },
  sat: { short: 'Sat', full: 'Saturday' },
  sun: { short: 'Sun', full: 'Sunday' },
};

export function dateIsoToDayKey(dateIso: string): DayOfWeekKey {
  const jsDay = parseISODate(dateIso).getDay(); // 0=Sun..6=Sat
  const map: DayOfWeekKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return map[jsDay] ?? 'mon';
}

export interface AvailabilitySlot {
  date: string;
  startHour: number;
  endHour: number;
  durationHours: number;
}

export interface DayAvailabilitySummary {
  date: string;
  dayKey: DayOfWeekKey;
  enabled: boolean;
  windowStart: number;
  windowEnd: number;
  availableHours: number;
  bookedHours: number;
  openHours: number;
  openSlots: AvailabilitySlot[];
}

export interface WeekAvailabilitySummary {
  totalAvailableHours: number;
  totalBookedHours: number;
  totalOpenHours: number;
  days: DayAvailabilitySummary[];
}

export function getDayAvailabilitySummary(
  dateIso: string,
  availability: WeeklyAvailability,
  blocksOnDay: TimeBlock[],
  externalEventsOnDay: GoogleCalendarEvent[],
  bufferMinutes = 0
): DayAvailabilitySummary {
  const dayKey = dateIsoToDayKey(dateIso);
  const cfg = availability[dayKey] ?? { enabled: false, startHour: 9, endHour: 17 };

  if (!cfg.enabled || cfg.endHour <= cfg.startHour) {
    const booked = Math.round(blocksOnDay.reduce((s, b) => s + b.durationHours, 0) * 100) / 100;
    return {
      date: dateIso,
      dayKey,
      enabled: false,
      windowStart: cfg.startHour,
      windowEnd: cfg.endHour,
      availableHours: 0,
      bookedHours: booked,
      openHours: 0,
      openSlots: [],
    };
  }

  const winStart = Math.max(0, cfg.startHour);
  const winEnd = Math.min(24, cfg.endHour);
  const availableHours = Math.max(0, Math.round((winEnd - winStart) * 100) / 100);
  const bufferHours = Math.max(0, bufferMinutes / 60);

  // Build busy intervals clamped to availability window
  const intervals: Array<[number, number]> = [];
  for (const b of blocksOnDay) {
    const s = Math.max(winStart, b.startHour);
    const e = Math.min(winEnd, b.startHour + b.durationHours + bufferHours);
    if (e > s) intervals.push([s, e]);
  }

  for (const ev of externalEventsOnDay) {
    if (ev.isAllDay) continue;
    const sDate = new Date(ev.startUtc);
    const eDate = new Date(ev.endUtc);
    if (toISODate(sDate) !== dateIso && toISODate(eDate) !== dateIso) continue;
    const sHr = sDate.getHours() + sDate.getMinutes() / 60;
    const eHr = eDate.getHours() + eDate.getMinutes() / 60;
    const clampedS = Math.max(winStart, sHr);
    const clampedE = Math.min(winEnd, eHr > sHr ? eHr : 24);
    if (clampedE > clampedS) intervals.push([clampedS, clampedE]);
  }

  intervals.sort((a, b) => a[0] - b[0]);

  const merged: Array<[number, number]> = [];
  for (const [s, e] of intervals) {
    if (merged.length === 0 || s > merged[merged.length - 1][1]) {
      merged.push([s, e]);
    } else {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
    }
  }

  const bookedInsideWindow =
    Math.round(merged.reduce((acc, [s, e]) => acc + (e - s), 0) * 100) / 100;

  const openSlots: AvailabilitySlot[] = [];
  let cursor = winStart;
  for (const [s, e] of merged) {
    if (s - cursor >= 0.25) {
      openSlots.push({
        date: dateIso,
        startHour: Math.round(cursor * 100) / 100,
        endHour: Math.round(s * 100) / 100,
        durationHours: Math.round((s - cursor) * 100) / 100,
      });
    }
    cursor = Math.max(cursor, e);
  }
  if (winEnd - cursor >= 0.25) {
    openSlots.push({
      date: dateIso,
      startHour: Math.round(cursor * 100) / 100,
      endHour: Math.round(winEnd * 100) / 100,
      durationHours: Math.round((winEnd - cursor) * 100) / 100,
    });
  }

  const openHours = Math.round(openSlots.reduce((s, slot) => s + slot.durationHours, 0) * 100) / 100;

  return {
    date: dateIso,
    dayKey,
    enabled: true,
    windowStart: winStart,
    windowEnd: winEnd,
    availableHours,
    bookedHours: bookedInsideWindow,
    openHours,
    openSlots,
  };
}

export function getWeekAvailabilitySummary(
  weekDates: string[],
  availability: WeeklyAvailability,
  resolvedBlocks: TimeBlock[],
  externalEvents: GoogleCalendarEvent[],
  bufferMinutes = 0
): WeekAvailabilitySummary {
  const days = weekDates.map((dateIso) => {
    const dayBlocks = resolvedBlocks.filter((b) => b.date === dateIso);
    const dayExternal = externalEvents.filter(
      (ev) => !ev.isAllDay && toISODate(new Date(ev.startUtc)) === dateIso
    );
    return getDayAvailabilitySummary(dateIso, availability, dayBlocks, dayExternal, bufferMinutes);
  });

  return {
    totalAvailableHours: Math.round(days.reduce((s, d) => s + d.availableHours, 0) * 10) / 10,
    totalBookedHours: Math.round(days.reduce((s, d) => s + d.bookedHours, 0) * 10) / 10,
    totalOpenHours: Math.round(days.reduce((s, d) => s + d.openHours, 0) * 10) / 10,
    days,
  };
}

export function checkAvailabilityConflict(
  dateIso: string,
  startHour: number,
  durationHours: number,
  availability: WeeklyAvailability
): { hasIssue: boolean; reason?: string } {
  const dayKey = dateIsoToDayKey(dateIso);
  const cfg = availability[dayKey];
  if (!cfg || !cfg.enabled) {
    return {
      hasIssue: true,
      reason: `Outside availability: ${DAY_KEY_LABELS[dayKey].full} is marked unavailable.`,
    };
  }
  const endHour = startHour + durationHours;
  if (startHour < cfg.startHour || endHour > cfg.endHour) {
    return {
      hasIssue: true,
      reason: `Outside ${DAY_KEY_LABELS[dayKey].full} availability (${formatTimeDecimal(
        cfg.startHour
      )} – ${formatTimeDecimal(cfg.endHour)}).`,
    };
  }
  return { hasIssue: false };
}
