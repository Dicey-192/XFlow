import {
  GoogleCalendarEvent,
  GoogleCalendarSource,
  TimeBlock,
} from '../types/xflow';
import { parseISODate } from '../utils/formatters';

export function getLocalTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function blockToUtcRange(
  dateIso: string,
  startHour: number,
  durationHours: number
): { startUtc: string; endUtc: string } {
  const base = parseISODate(dateIso);
  const startHours = Math.floor(startHour);
  const startMins = Math.round((startHour - startHours) * 60);
  const startLocal = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    startHours,
    startMins,
    0
  );
  const endLocal = new Date(startLocal.getTime() + durationHours * 3600 * 1000);
  return {
    startUtc: startLocal.toISOString(),
    endUtc: endLocal.toISOString(),
  };
}

export function utcIsoToLocalBlockTiming(
  startUtc: string,
  endUtc: string
): { date: string; startHour: number; durationHours: number } {
  const s = new Date(startUtc);
  const e = new Date(endUtc);
  const y = s.getFullYear();
  const m = String(s.getMonth() + 1).padStart(2, '0');
  const d = String(s.getDate()).padStart(2, '0');
  const startHour = Math.round((s.getHours() + s.getMinutes() / 60) * 12) / 12;
  const diffHours = Math.max(1 / 60, Math.round(((e.getTime() - s.getTime()) / 3600000) * 12) / 12);
  return {
    date: `${y}-${m}-${d}`,
    startHour,
    durationHours: diffHours,
  };
}

export async function fetchGoogleCalendars(
  accessToken: string,
  hiddenIds: string[]
): Promise<GoogleCalendarSource[]> {
  const res = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 401) throw new Error('GOOGLE_TOKEN_EXPIRED');
  if (!res.ok) throw new Error('Unable to load Google calendars');

  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      summary?: string;
      accessRole?: string;
      primary?: boolean;
    }>;
  };
  const hiddenSet = new Set(hiddenIds);
  return (data.items ?? []).map((cal) => ({
    id: cal.id,
    name: cal.primary ? `${cal.summary || 'Primary'}` : cal.summary || 'Google Calendar',
    readOnly: cal.accessRole !== 'owner' && cal.accessRole !== 'writer',
    visible: !hiddenSet.has(cal.id),
  }));
}

export async function fetchGoogleEvents(
  accessToken: string,
  calendars: GoogleCalendarSource[],
  timeMinUtc: string,
  timeMaxUtc: string
): Promise<GoogleCalendarEvent[]> {
  const visible = calendars.filter((c) => c.visible);
  const allEvents: GoogleCalendarEvent[] = [];

  await Promise.all(
    visible.map(async (cal) => {
      const url = new URL(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal.id)}/events`
      );
      url.searchParams.set('timeMin', timeMinUtc);
      url.searchParams.set('timeMax', timeMaxUtc);
      url.searchParams.set('singleEvents', 'true');
      url.searchParams.set('orderBy', 'startTime');
      url.searchParams.set('maxResults', '150');

      const res = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (res.status === 401) throw new Error('GOOGLE_TOKEN_EXPIRED');
      if (!res.ok) return;

      const data = (await res.json()) as {
        items?: Array<{
          id: string;
          summary?: string;
          etag?: string;
          recurringEventId?: string;
          start?: { dateTime?: string; date?: string };
          end?: { dateTime?: string; date?: string };
        }>;
      };

      for (const item of data.items ?? []) {
        const isAllDay = Boolean(item.start?.date && !item.start?.dateTime);
        const startUtc = item.start?.dateTime
          ? new Date(item.start.dateTime).toISOString()
          : item.start?.date
          ? `${item.start.date}T00:00:00.000Z`
          : null;
        const endUtc = item.end?.dateTime
          ? new Date(item.end.dateTime).toISOString()
          : item.end?.date
          ? `${item.end.date}T00:00:00.000Z`
          : null;
        if (!startUtc || !endUtc) continue;

        allEvents.push({
          id: item.id,
          calendarId: cal.id,
          calendarName: cal.name,
          title: item.summary || '(Untitled event)',
          startUtc,
          endUtc,
          isAllDay,
          isRecurring: Boolean(item.recurringEventId),
          readOnly: cal.readOnly,
          etag: item.etag,
        });
      }
    })
  );

  return allEvents;
}

export async function createGoogleCalendarEvent(
  accessToken: string,
  calendarId: string,
  payload: {
    title: string;
    description: string;
    startUtc: string;
    endUtc: string;
    timezone: string;
    reminderMinutes?: number;
    recurrence?: string[];
  }
): Promise<{ eventId: string; etag?: string }> {
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: payload.title,
        description: payload.description,
        start: { dateTime: payload.startUtc, timeZone: payload.timezone },
        end: { dateTime: payload.endUtc, timeZone: payload.timezone },
        ...(payload.recurrence && payload.recurrence.length > 0
          ? { recurrence: payload.recurrence }
          : {}),
        reminders:
          typeof payload.reminderMinutes === 'number' && payload.reminderMinutes > 0
            ? {
                useDefault: false,
                overrides: [{ method: 'popup', minutes: payload.reminderMinutes }],
              }
            : { useDefault: true },
      }),
    }
  );
  if (res.status === 401) throw new Error('GOOGLE_TOKEN_EXPIRED');
  if (!res.ok) throw new Error('Failed to export time block to Google Calendar');
  const data = (await res.json()) as { id: string; etag?: string };
  return { eventId: data.id, etag: data.etag };
}

export async function updateGoogleCalendarEvent(
  accessToken: string,
  calendarId: string,
  eventId: string,
  payload: {
    title: string;
    description: string;
    startUtc: string;
    endUtc: string;
    timezone: string;
    reminderMinutes?: number;
    recurrence?: string[];
  }
): Promise<{ etag?: string }> {
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      calendarId
    )}/events/${encodeURIComponent(eventId)}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: payload.title,
        description: payload.description,
        start: { dateTime: payload.startUtc, timeZone: payload.timezone },
        end: { dateTime: payload.endUtc, timeZone: payload.timezone },
        ...(payload.recurrence ? { recurrence: payload.recurrence } : {}),
        reminders:
          typeof payload.reminderMinutes === 'number' && payload.reminderMinutes > 0
            ? {
                useDefault: false,
                overrides: [{ method: 'popup', minutes: payload.reminderMinutes }],
              }
            : { useDefault: true },
      }),
    }
  );
  if (res.status === 401) throw new Error('GOOGLE_TOKEN_EXPIRED');
  if (!res.ok) throw new Error('Failed to update Google Calendar event');
  const data = (await res.json()) as { etag?: string };
  return { etag: data.etag };
}

export async function deleteGoogleCalendarEvent(
  accessToken: string,
  calendarId: string,
  eventId: string
): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      calendarId
    )}/events/${encodeURIComponent(eventId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (res.status === 401) throw new Error('GOOGLE_TOKEN_EXPIRED');
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    throw new Error('Failed to delete Google Calendar event');
  }
}

export function detectBlockOverlaps(
  dateIso: string,
  startHour: number,
  durationHours: number,
  externalEvents: GoogleCalendarEvent[],
  existingBlocks: TimeBlock[],
  ignoreBlockId?: string
) {
  const { startUtc, endUtc } = blockToUtcRange(dateIso, startHour, durationHours);
  const startMs = new Date(startUtc).getTime();
  const endMs = new Date(endUtc).getTime();

  const externalConflicts = externalEvents.filter((ev) => {
    if (ev.isAllDay) return false;
    return startMs < new Date(ev.endUtc).getTime() && endMs > new Date(ev.startUtc).getTime();
  });

  const endHour = startHour + durationHours;
  const blockConflicts = existingBlocks.filter((b) => {
    if (b.id === ignoreBlockId || b.date !== dateIso) return false;
    return startHour < b.startHour + b.durationHours && endHour > b.startHour;
  });

  return { externalConflicts, blockConflicts };
}
