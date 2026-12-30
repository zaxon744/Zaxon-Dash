export interface CalendarEventItem {
  id: string;
  title: string;
  start: string;
  end?: string;
  location?: string;
  allDay: boolean;
  calendarLabel?: string;
}

function unfoldIcsLines(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  const unfolded: string[] = [];
  for (const line of lines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else {
      unfolded.push(line);
    }
  }
  return unfolded;
}

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parseIcsDate(rawVal: string): { date: Date; allDay: boolean } | null {
  const clean = rawVal.trim();
  // YYYYMMDD (all-day)
  if (/^\d{8}$/.test(clean)) {
    const y = Number(clean.slice(0, 4));
    const m = Number(clean.slice(4, 6)) - 1;
    const d = Number(clean.slice(6, 8));
    return { date: new Date(y, m, d, 0, 0, 0), allDay: true };
  }
  // YYYYMMDDTHHMMSSZ or YYYYMMDDTHHMMSS
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/.exec(clean);
  if (!match) return null;
  const [, y, mo, d, h, mi, s, z] = match;
  if (z) {
    return {
      date: new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s))),
      allDay: false,
    };
  }
  return {
    date: new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)),
    allDay: false,
  };
}

export function isValidGoogleCalendarIcalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password || parsed.port) return false;
    if (parsed.hostname !== 'calendar.google.com') return false;
    if (!parsed.pathname.startsWith('/calendar/ical/')) return false;
    if (!parsed.pathname.endsWith('.ics')) return false;
    return true;
  } catch {
    return false;
  }
}

export function getClientDayBoundsUtcMs(timeZoneOffsetMinutes?: number): {
  tzOffset: number;
  startOfTodayUtcMs: number;
} {
  const now = new Date();
  const tzOffset =
    typeof timeZoneOffsetMinutes === 'number' && Number.isFinite(timeZoneOffsetMinutes)
      ? timeZoneOffsetMinutes
      : now.getTimezoneOffset();
  const localNowMs = now.getTime() - tzOffset * 60_000;
  const localDate = new Date(localNowMs);
  const startOfTodayUtcMs =
    Date.UTC(localDate.getUTCFullYear(), localDate.getUTCMonth(), localDate.getUTCDate(), 0, 0, 0) +
    tzOffset * 60_000;
  return { tzOffset, startOfTodayUtcMs };
}

export function getLocalDateKey(utcMs: number, tzOffset: number): string {
  const local = new Date(utcMs - tzOffset * 60_000);
  const y = local.getUTCFullYear();
  const m = String(local.getUTCMonth() + 1).padStart(2, '0');
  const d = String(local.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseTodaysEventsFromIcs(
  rawIcs: string,
  timeZoneOffsetMinutes?: number,
  days = 3,
  calendarLabel?: string,
): CalendarEventItem[] {
  const safeDays = Math.max(1, Math.min(45, Math.round(days)));
  const lines = unfoldIcsLines(rawIcs);
  const events: CalendarEventItem[] = [];
  const { startOfTodayUtcMs } = getClientDayBoundsUtcMs(timeZoneOffsetMinutes);
  const endOfWindowUtcMs = startOfTodayUtcMs + safeDays * 24 * 60 * 60_000;

  let current: {
    uid?: string;
    summary?: string;
    location?: string;
    dtstart?: { date: Date; allDay: boolean };
    dtend?: { date: Date; allDay: boolean };
  } | null = null;

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      current = {};
      continue;
    }
    if (line === 'END:VEVENT') {
      if (current?.dtstart && current.summary) {
        const startMs = current.dtstart.date.getTime();
        const endMs =
          current.dtend?.date.getTime() ??
          startMs + (current.dtstart.allDay ? 86_400_000 : 3_600_000);
        const overlapsWindow = startMs < endOfWindowUtcMs && endMs > startOfTodayUtcMs;
        if (overlapsWindow) {
          events.push({
            id: current.uid || `${current.summary}-${startMs}`,
            title: unescapeIcsText(current.summary),
            start: current.dtstart.date.toISOString(),
            end: current.dtend ? current.dtend.date.toISOString() : undefined,
            location: current.location ? unescapeIcsText(current.location) : undefined,
            allDay: current.dtstart.allDay,
            ...(calendarLabel ? { calendarLabel } : {}),
          });
        }
      }
      current = null;
      continue;
    }
    if (!current) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const keyPart = line.slice(0, colonIdx).toUpperCase();
    const valPart = line.slice(colonIdx + 1);
    const baseKey = keyPart.split(';')[0];

    if (baseKey === 'UID') current.uid = valPart.trim();
    else if (baseKey === 'SUMMARY') current.summary = valPart;
    else if (baseKey === 'LOCATION') current.location = valPart;
    else if (baseKey === 'DTSTART') {
      const parsed = parseIcsDate(valPart);
      if (parsed) current.dtstart = parsed;
    } else if (baseKey === 'DTEND') {
      const parsed = parseIcsDate(valPart);
      if (parsed) current.dtend = parsed;
    }
  }

  events.sort((a, b) => {
    const startDiff = new Date(a.start).getTime() - new Date(b.start).getTime();
    if (startDiff !== 0) return startDiff;
    if (a.allDay && !b.allDay) return -1;
    if (!a.allDay && b.allDay) return 1;
    return 0;
  });

  return events.slice(0, Math.min(200, Math.max(50, safeDays * 15)));
}

export function selectCalendarWindowWithFallback(
  allEvents: CalendarEventItem[],
  days = 3,
  timeZoneOffsetMinutes?: number,
  lookaheadDays = 30,
): { events: CalendarEventItem[]; fallbackDate?: string } {
  const safeDays = Math.max(1, Math.min(14, Math.round(days)));
  const safeLookahead = Math.max(0, Math.min(30, Math.round(lookaheadDays)));
  const { tzOffset, startOfTodayUtcMs } = getClientDayBoundsUtcMs(timeZoneOffsetMinutes);
  const endOfPrimaryUtcMs = startOfTodayUtcMs + safeDays * 24 * 60 * 60_000;
  const endOfLookaheadUtcMs = endOfPrimaryUtcMs + safeLookahead * 24 * 60 * 60_000;

  // Deduplicate by UID/id + start timestamp
  const seen = new Set<string>();
  const unique: CalendarEventItem[] = [];
  for (const ev of allEvents) {
    const startMs = new Date(ev.start).getTime();
    if (Number.isNaN(startMs)) continue;
    const dedupeKey = `${ev.id}|${startMs}|${ev.title}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    unique.push(ev);
  }

  const sortEvents = (list: CalendarEventItem[]) =>
    list.sort((a, b) => {
      const startDiff = new Date(a.start).getTime() - new Date(b.start).getTime();
      if (startDiff !== 0) return startDiff;
      if (a.allDay && !b.allDay) return -1;
      if (!a.allDay && b.allDay) return 1;
      return 0;
    });

  const getEventEndMs = (ev: CalendarEventItem, startMs: number) => {
    if (ev.end) {
      const parsedEnd = new Date(ev.end).getTime();
      if (!Number.isNaN(parsedEnd) && parsedEnd > startMs) return parsedEnd;
    }
    return startMs + (ev.allDay ? 86_400_000 : 3_600_000);
  };

  // Primary window check
  const primary = unique.filter((ev) => {
    const startMs = new Date(ev.start).getTime();
    const endMs = getEventEndMs(ev, startMs);
    return startMs < endOfPrimaryUtcMs && endMs > startOfTodayUtcMs;
  });

  if (primary.length > 0) {
    return { events: sortEvents(primary).slice(0, Math.min(50, safeDays * 15)) };
  }

  if (safeLookahead <= 0) {
    return { events: [] };
  }

  // Fallback: find the earliest upcoming day with events within lookaheadDays
  const futureCandidates = sortEvents(
    unique.filter((ev) => {
      const startMs = new Date(ev.start).getTime();
      const endMs = getEventEndMs(ev, startMs);
      return startMs < endOfLookaheadUtcMs && endMs > endOfPrimaryUtcMs;
    }),
  );

  if (futureCandidates.length === 0) {
    return { events: [] };
  }

  const firstMs = Math.max(endOfPrimaryUtcMs, new Date(futureCandidates[0].start).getTime());
  const fallbackDate = getLocalDateKey(firstMs, tzOffset);
  const [fy, fm, fd] = fallbackDate.split('-').map(Number);
  const dayStartUtcMs = Date.UTC(fy, fm - 1, fd, 0, 0, 0) + tzOffset * 60_000;
  const dayEndUtcMs = dayStartUtcMs + 24 * 60 * 60_000;

  const fallbackEvents = futureCandidates.filter((ev) => {
    const startMs = new Date(ev.start).getTime();
    const endMs = getEventEndMs(ev, startMs);
    return startMs < dayEndUtcMs && endMs > dayStartUtcMs;
  });

  return {
    events: fallbackEvents.slice(0, 25),
    fallbackDate,
  };
}
