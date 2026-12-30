import { CalendarDays } from 'lucide-react';
import { GoogleSignInButton } from '../GoogleSignInButton';
import type { CalendarEventItem, WidgetConfig } from '../../types/dashboard';

interface CalendarWidgetProps {
  config: WidgetConfig;
  globalFontScale: number;
  events: CalendarEventItem[];
  days?: number;
  fallbackDate?: string;
  connected: boolean;
  sourceLabel?: string;
  loading: boolean;
  error: string | null;
  clock24h: boolean;
  googleSigningIn: boolean;
  googleNotice?: string | null;
  accessKeyRequired?: boolean;
  onGoogleSignIn: () => void;
  onOpenConnections: () => void;
}

function formatEventTime(iso: string, allDay: boolean, clock24h: boolean): string {
  if (allDay) return 'All day';
  try {
    return new Intl.DateTimeFormat('en-US', {
      hour: clock24h ? '2-digit' : 'numeric',
      minute: '2-digit',
      hour12: !clock24h,
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function getLocalDayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'unknown';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1);
  const day = String(d.getDate());
  return `${y}-${m.length < 2 ? '0' + m : m}-${day.length < 2 ? '0' + day : day}`;
}

function formatDayHeading(dayKey: string): string {
  const parts = dayKey.split('-');
  if (parts.length !== 3) return dayKey;
  const target = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  if (diffDays === -1) return 'Yesterday';
  try {
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).format(target);
  } catch {
    return dayKey;
  }
}

export function CalendarWidget({
  config,
  globalFontScale,
  events,
  days = 3,
  fallbackDate,
  connected,
  sourceLabel,
  loading,
  error,
  clock24h,
  googleSigningIn,
  googleNotice,
  accessKeyRequired = false,
  onGoogleSignIn,
  onOpenConnections,
}: CalendarWidgetProps) {
  const scale = config.fontScale * globalFontScale;
  const isHorizontal = config.orientation === 'horizontal';
  const safeDays = Math.max(1, Math.round(days));
  const isFallback = Boolean(fallbackDate && events.length > 0);
  const headingText = isFallback
    ? 'Next Up'
    : safeDays === 1
      ? "Today's Calendar"
      : `Next ${safeDays} Days`;

  const groupedEvents: Array<{ dayKey: string; label: string; items: CalendarEventItem[] }> = [];
  if (isFallback && fallbackDate) {
    groupedEvents.push({
      dayKey: fallbackDate,
      label: formatDayHeading(fallbackDate),
      items: events,
    });
  } else if (safeDays > 1 && events.length > 0) {
    const byKey: Record<string, CalendarEventItem[]> = {};
    const order: string[] = [];
    for (const ev of events) {
      const k = getLocalDayKey(ev.start);
      if (!byKey[k]) {
        byKey[k] = [];
        order.push(k);
      }
      byKey[k].push(ev);
    }
    for (const k of order) {
      groupedEvents.push({ dayKey: k, label: formatDayHeading(k), items: byKey[k] });
    }
  }

  return (
    <div className="w-full h-full flex flex-col p-4 overflow-hidden">
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10 shrink-0">
        <span
          className="font-display font-medium text-white/90 whitespace-nowrap"
          style={{ fontSize: `${Math.max(12, Math.round(15 * scale))}px` }}
        >
          {headingText}
        </span>
        {connected && (
          <span
            className="text-white/50 tabular-nums whitespace-nowrap truncate"
            style={{ fontSize: `${Math.max(10, Math.round(12 * scale))}px` }}
          >
            {sourceLabel ? `${sourceLabel} · ` : ''}
            {events.length} {events.length === 1 ? 'event' : 'events'}
          </span>
        )}
      </div>

      {!connected ? (
        accessKeyRequired ? (
          <div className="flex-1 flex flex-col items-start justify-center gap-3 py-2">
            <div className="flex items-center gap-2 text-white/85">
              <CalendarDays size={16} strokeWidth={1.6} className="shrink-0" />
              <span style={{ fontSize: `${Math.max(12, Math.round(14 * scale))}px` }}>
                Access key required
              </span>
            </div>
            <p
              className="text-white/55 leading-relaxed max-w-xs"
              style={{ fontSize: `${Math.max(11, Math.round(12 * scale))}px` }}
            >
              Enter your personal dashboard key once in Settings to load your calendar, Drive photos, and Spotify.
            </p>
            <button
              type="button"
              onClick={onOpenConnections}
              className="px-3.5 py-2 text-xs font-medium text-slate-950 bg-white hover:bg-white/90 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Settings
            </button>
          </div>
        ) : (
        <div className="flex-1 flex flex-col items-start justify-center gap-3 py-2">
          <div className="flex items-center gap-2 text-white/80">
            <CalendarDays size={16} strokeWidth={1.6} className="shrink-0" />
            <span style={{ fontSize: `${Math.max(12, Math.round(14 * scale))}px` }}>
              Connect your Google Calendar
            </span>
          </div>
          <p
            className="text-white/55 leading-relaxed max-w-xs"
            style={{ fontSize: `${Math.max(11, Math.round(12 * scale))}px` }}
          >
            Sign in with Google to view your upcoming events and rotate your Google Drive photo albums.
          </p>
          <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
            <GoogleSignInButton
              onClick={onGoogleSignIn}
              disabled={googleSigningIn}
              label={googleSigningIn ? 'Signing in…' : 'Sign in with Google'}
            />
            <button
              type="button"
              onClick={onOpenConnections}
              className="px-3 py-2 text-xs font-medium text-white/75 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Or use iCal link
            </button>
          </div>
          {googleNotice && (
            <p className="text-xs text-rose-300/95 leading-relaxed max-w-sm">
              {googleNotice}
            </p>
          )}
        </div>
        )
      ) : loading && events.length === 0 ? (
        <div className="flex-1 flex flex-col gap-3 pt-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="h-3.5 w-14 rounded bg-white/10" />
              <div className="h-3.5 flex-1 rounded bg-white/10" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="flex-1 flex flex-col justify-center gap-2.5">
          <p className="text-rose-300/90 text-xs">{error}</p>
          <div className="flex items-center gap-2">
            <GoogleSignInButton
              onClick={onGoogleSignIn}
              disabled={googleSigningIn}
              label="Reconnect Google"
            />
            <button
              type="button"
              onClick={onOpenConnections}
              className="px-3 py-2 text-xs font-medium text-white/75 hover:text-white transition-colors cursor-pointer"
            >
              Settings
            </button>
          </div>
        </div>
      ) : events.length === 0 ? (
        <div className="flex-1 flex items-center text-white/55">
          <span style={{ fontSize: `${Math.max(12, Math.round(14 * scale))}px` }}>
            Nothing scheduled in the next 30 days.
          </span>
        </div>
      ) : safeDays > 1 || isFallback ? (
        <div className="flex-1 overflow-y-auto settings-scroll pt-2 space-y-3">
          {groupedEvents.map((group) => (
            <div key={group.dayKey}>
              <div
                className="text-white/65 font-medium pb-1 border-b border-white/8 mb-1"
                style={{ fontSize: `${Math.max(10, Math.round(11 * scale))}px` }}
              >
                {group.label}
              </div>
              <ul
                className={
                  isHorizontal
                    ? 'flex flex-row flex-wrap gap-x-6 gap-y-2 content-start'
                    : 'divide-y divide-white/8'
                }
              >
                {group.items.map((ev) => (
                  <li
                    key={`${ev.id}-${ev.start}`}
                    className={
                      isHorizontal
                        ? 'min-w-[180px] flex-1 max-w-sm py-1'
                        : 'py-2 flex items-baseline gap-3'
                    }
                  >
                    <span
                      className="font-mono-tabular text-white/60 whitespace-nowrap shrink-0"
                      style={{
                        fontSize: `${Math.max(11, Math.round(12 * scale))}px`,
                        minWidth: isHorizontal ? undefined : `${Math.round(62 * scale)}px`,
                      }}
                    >
                      {formatEventTime(ev.start, ev.allDay, clock24h)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div
                        className="text-white/92 font-medium truncate"
                        style={{ fontSize: `${Math.max(12, Math.round(14 * scale))}px` }}
                      >
                        {ev.title}
                      </div>
                      {(ev.location || ev.calendarLabel) && (
                        <div
                          className="text-white/45 truncate mt-0.5"
                          style={{ fontSize: `${Math.max(10, Math.round(11 * scale))}px` }}
                        >
                          {ev.location ? ev.location : ''}
                          {ev.location && ev.calendarLabel ? ' · ' : ''}
                          {ev.calendarLabel ? ev.calendarLabel : ''}
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <ul
          className={`flex-1 overflow-y-auto settings-scroll pt-2 ${
            isHorizontal
              ? 'flex flex-row flex-wrap gap-x-6 gap-y-3 content-start'
              : 'divide-y divide-white/8'
          }`}
        >
          {events.map((ev) => (
            <li
              key={`${ev.id}-${ev.start}`}
              className={
                isHorizontal
                  ? 'min-w-[180px] flex-1 max-w-sm py-1'
                  : 'py-2.5 flex items-baseline gap-3'
              }
            >
              <span
                className="font-mono-tabular text-white/60 whitespace-nowrap shrink-0"
                style={{
                  fontSize: `${Math.max(11, Math.round(12 * scale))}px`,
                  minWidth: isHorizontal ? undefined : `${Math.round(62 * scale)}px`,
                }}
              >
                {formatEventTime(ev.start, ev.allDay, clock24h)}
              </span>
              <div className="min-w-0 flex-1">
                <div
                  className="text-white/92 font-medium truncate"
                  style={{ fontSize: `${Math.max(12, Math.round(15 * scale))}px` }}
                >
                  {ev.title}
                </div>
                {(ev.location || ev.calendarLabel) && (
                  <div
                    className="text-white/45 truncate mt-0.5"
                    style={{ fontSize: `${Math.max(10, Math.round(12 * scale))}px` }}
                  >
                    {ev.location ? ev.location : ''}
                    {ev.location && ev.calendarLabel ? ' · ' : ''}
                    {ev.calendarLabel ? ev.calendarLabel : ''}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
