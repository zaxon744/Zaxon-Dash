export interface CalendarEventItem {
  id: string;
  title: string;
  start: string;
  end?: string;
  location?: string;
  allDay: boolean;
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
    if (parsed.hostname !== 'calendar.google.com') return false;
    if (!parsed.pathname.startsWith('/calendar/ical/')) return false;
    if (!parsed.pathname.endsWith('.ics')) return false;
    return true;
  } catch {
    return false;
  }
}

export function parseTodaysEventsFromIcs(
  rawIcs: string,
  timeZoneOffsetMinutes?: number,
  days = 1,
): CalendarEventItem[] {
  const safeDays = Math.max(1, Math.min(14, Math.round(days)));
  const lines = unfoldIcsLines(rawIcs);
  const events: CalendarEventItem[] = [];

  const now = new Date();
  const tzOffset = typeof timeZoneOffsetMinutes === 'number' && Number.isFinite(timeZoneOffsetMinutes)
    ? timeZoneOffsetMinutes
    : now.getTimezoneOffset();

  // Compute start/end window in the client's local timezone
  const localNowMs = now.getTime() - tzOffset * 60_000;
  const localDate = new Date(localNowMs);
  const startOfDayUtcMs =
    Date.UTC(localDate.getUTCFullYear(), localDate.getUTCMonth(), localDate.getUTCDate(), 0, 0, 0) +
    tzOffset * 60_000;
  const endOfDayUtcMs = startOfDayUtcMs + safeDays * 24 * 60 * 60_000;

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
        const endMs = current.dtend?.date.getTime() ?? startMs + (current.dtstart.allDay ? 86_400_000 : 3_600_000);
        const overlapsToday = startMs < endOfDayUtcMs && endMs > startOfDayUtcMs;
        if (overlapsToday) {
          events.push({
            id: current.uid || `${current.summary}-${startMs}`,
            title: unescapeIcsText(current.summary),
            start: current.dtstart.date.toISOString(),
            end: current.dtend ? current.dtend.date.toISOString() : undefined,
            location: current.location ? unescapeIcsText(current.location) : undefined,
            allDay: current.dtstart.allDay,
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
    if (a.allDay && !b.allDay) return -1;
    if (!a.allDay && b.allDay) return 1;
    return new Date(a.start).getTime() - new Date(b.start).getTime();
  });

  return events.slice(0, Math.min(50, safeDays * 15));
}
