import { Project, RecurringSeries, TimeBlock } from '../types/xflow';
import { parseISODate } from '../utils/formatters';
import { toRRuleString } from '../utils/recurrence';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIcsDateTimeLocal(dateIso: string, decimalHour: number): string {
  const base = parseISODate(dateIso);
  const hrs = Math.floor(decimalHour);
  const mins = Math.round((decimalHour - hrs) * 60);
  const dt = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hrs, mins, 0);
  return `${dt.getFullYear()}${pad2(dt.getMonth() + 1)}${pad2(dt.getDate())}T${pad2(
    dt.getHours()
  )}${pad2(dt.getMinutes())}00`;
}

function toIcsStamp(d = new Date()): string {
  return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}T${pad2(
    d.getUTCHours()
  )}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`;
}

function escapeIcs(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export function buildIcsCalendar(
  blocks: TimeBlock[],
  seriesList: RecurringSeries[],
  projects: Project[],
  timezone: string,
  stripDescriptions = false
): string {
  const projMap = new Map(projects.map((p) => [p.id, p]));
  const dtstamp = toIcsStamp();
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//xflow//Time Blocking//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  const pushReminder = (mins?: number) => {
    if (typeof mins === 'number' && mins > 0) {
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        'DESCRIPTION:xflow reminder',
        `TRIGGER:-PT${Math.round(mins)}M`,
        'END:VALARM'
      );
    }
  };

  for (const block of blocks) {
    if (block.isRecurringVirtual) continue;
    const proj = projMap.get(block.projectId);
    const desc = stripDescriptions
      ? 'Scheduled in xflow'
      : [proj ? `Project: ${proj.name} (${proj.client})` : '', block.notes ?? '', 'Synced from xflow']
          .filter(Boolean)
          .join('\n');

    lines.push(
      'BEGIN:VEVENT',
      `UID:${block.id}@xflow.local`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;TZID=${timezone}:${toIcsDateTimeLocal(block.date, block.startHour)}`,
      `DTEND;TZID=${timezone}:${toIcsDateTimeLocal(
        block.date,
        block.startHour + block.durationHours
      )}`,
      `SUMMARY:${escapeIcs(block.title)}`,
      `DESCRIPTION:${escapeIcs(desc)}`
    );
    pushReminder(block.reminderMinutes);
    lines.push('END:VEVENT');
  }

  for (const series of seriesList) {
    const proj = projMap.get(series.projectId);
    const desc = stripDescriptions
      ? 'Recurring booking in xflow'
      : [
          proj ? `Project: ${proj.name} (${proj.client})` : '',
          series.notes ?? '',
          'Synced from xflow',
        ]
          .filter(Boolean)
          .join('\n');

    lines.push(
      'BEGIN:VEVENT',
      `UID:${series.id}@xflow.local`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;TZID=${timezone}:${toIcsDateTimeLocal(series.rule.startDate, series.startHour)}`,
      `DTEND;TZID=${timezone}:${toIcsDateTimeLocal(
        series.rule.startDate,
        series.startHour + series.durationHours
      )}`,
      toRRuleString(series.rule)
    );

    for (const exDate of series.excludedDates ?? []) {
      lines.push(
        `EXDATE;TZID=${timezone}:${toIcsDateTimeLocal(exDate, series.startHour)}`
      );
    }

    lines.push(`SUMMARY:${escapeIcs(series.title)}`, `DESCRIPTION:${escapeIcs(desc)}`);
    pushReminder(series.reminderMinutes);
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadIcsFile(filename: string, icsContent: string): void {
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
