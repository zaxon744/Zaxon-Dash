import crypto from 'node:crypto';
import {
  getClientDayBoundsUtcMs,
  isValidGoogleCalendarIcalUrl,
  parseTodaysEventsFromIcs,
  selectCalendarWindowWithFallback,
  type CalendarEventItem,
} from './icalParser.ts';

export interface PersonalStatus {
  personalMode: boolean;
  authRequired: boolean;
  authorized: boolean;
  calendar: boolean;
  spotify: boolean;
  drive: boolean;
  photosSource: 'google-photos' | 'google-drive' | null;
}

export interface PersonalDrivePhoto {
  id: string;
  name: string;
  url: string;
}

export interface PersonalSpotifyNowPlaying {
  isPlaying: boolean;
  progressMs?: number;
  durationMs?: number;
  track: {
    name: string;
    artist: string;
    album: string;
    artUrl: string;
    url: string;
  } | null;
}

interface TokenCacheEntry {
  accessToken: string;
  expiresAt: number;
}

let googleTokenCache: TokenCacheEntry | null = null;
let spotifyTokenCache: TokenCacheEntry | null = null;

export interface CalendarFeedStatus {
  url: string;
  label?: string;
  count: number;
  error?: string;
}

export interface AlbumFetchStatus {
  url: string;
  label?: string;
  count: number;
  error?: string;
}

interface IcsCacheEntry {
  rawIcs: string;
  expiresAt: number;
}

const icsFeedCache = new Map<string, IcsCacheEntry>();
const ICS_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 20;
const MAX_EXTRA_CALENDARS = 8;
const MAX_EXTRA_ALBUMS = 10;

interface SharedAlbumCacheEntry {
  photos: PersonalDrivePhoto[];
  expiresAt: number;
}

const sharedAlbumCache = new Map<string, SharedAlbumCacheEntry>();
const SHARED_ALBUM_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_SHARED_ALBUM_PHOTOS = 150;
const MAX_SHARED_ALBUM_HTML_BYTES = 4_000_000;
const MAX_SHARED_ALBUM_REDIRECTS = 5;
const SHARED_ALBUM_PHOTO_RE = /https:\/\/lh3\.googleusercontent\.com\/pw\/[A-Za-z0-9_-]{25,}/g;

function setBoundedCache<T>(map: Map<string, T>, key: string, value: T): void {
  if (map.size >= MAX_CACHE_ENTRIES && !map.has(key)) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function env(name: string): string {
  return (process.env[name] || '').trim();
}

export function getPersonalConfig() {
  const accessKey = env('DAYBOARD_ACCESS_KEY');
  const calendarIcalUrl = env('GOOGLE_CALENDAR_ICAL_URL');
  const calendarId = env('GOOGLE_CALENDAR_ID') || 'primary';
  const googleClientId = env('GOOGLE_CLIENT_ID');
  const googleClientSecret = env('GOOGLE_CLIENT_SECRET');
  const googleRefreshToken = env('GOOGLE_REFRESH_TOKEN');
  const driveFolderId = env('GOOGLE_DRIVE_FOLDER_ID');
  const googlePhotosAlbumUrl = env('GOOGLE_PHOTOS_ALBUM_URL');
  const spotifyClientId = env('SPOTIFY_CLIENT_ID');
  const spotifyClientSecret = env('SPOTIFY_CLIENT_SECRET');
  const spotifyRefreshToken = env('SPOTIFY_REFRESH_TOKEN');

  const hasGoogleOAuth = Boolean(googleClientId && googleClientSecret && googleRefreshToken);
  const calendar = Boolean(calendarIcalUrl || hasGoogleOAuth);
  const hasSharedPhotosAlbum = Boolean(googlePhotosAlbumUrl);
  const hasDriveFolder = Boolean(hasGoogleOAuth && driveFolderId);
  const photosSource: 'google-photos' | 'google-drive' | null = hasSharedPhotosAlbum
    ? 'google-photos'
    : hasDriveFolder
      ? 'google-drive'
      : null;
  const drive = hasSharedPhotosAlbum || hasDriveFolder;
  const spotify = Boolean(spotifyClientId && spotifyClientSecret && spotifyRefreshToken);
  const personalMode = calendar || drive || spotify;

  return {
    accessKey,
    calendarIcalUrl,
    calendarId,
    googleClientId,
    googleClientSecret,
    googleRefreshToken,
    driveFolderId,
    googlePhotosAlbumUrl,
    spotifyClientId,
    spotifyClientSecret,
    spotifyRefreshToken,
    hasGoogleOAuth,
    hasSharedPhotosAlbum,
    hasDriveFolder,
    photosSource,
    calendar,
    drive,
    spotify,
    personalMode,
  };
}

export function isPersonalAuthorized(providedKey: string | undefined | null): boolean {
  const { accessKey } = getPersonalConfig();
  if (!accessKey) return true;
  if (!providedKey) return false;
  const a = crypto.createHash('sha256').update(accessKey, 'utf8').digest();
  const b = crypto.createHash('sha256').update(String(providedKey), 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function getPersonalStatus(providedKey: string | undefined | null): PersonalStatus {
  const cfg = getPersonalConfig();
  const authRequired = Boolean(cfg.accessKey);
  const authorized = isPersonalAuthorized(providedKey);
  return {
    personalMode: cfg.personalMode,
    authRequired,
    authorized,
    calendar: authorized ? cfg.calendar : false,
    spotify: authorized ? cfg.spotify : false,
    drive: authorized ? cfg.drive : false,
    photosSource: authorized ? cfg.photosSource : null,
  };
}

async function getGoogleAccessToken(): Promise<string | null> {
  const cfg = getPersonalConfig();
  if (!cfg.hasGoogleOAuth) return null;
  if (googleTokenCache && Date.now() < googleTokenCache.expiresAt) {
    return googleTokenCache.accessToken;
  }

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.googleClientId,
      client_secret: cfg.googleClientSecret,
      refresh_token: cfg.googleRefreshToken,
      grant_type: 'refresh_token',
    }),
  });

  if (!resp.ok) {
    googleTokenCache = null;
    return null;
  }

  const data = (await resp.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;
  const ttlMs = Math.max(60, (data.expires_in ?? 3600) - 60) * 1000;
  googleTokenCache = {
    accessToken: data.access_token,
    expiresAt: Date.now() + ttlMs,
  };
  return data.access_token;
}

async function getSpotifyAccessToken(): Promise<string | null> {
  const cfg = getPersonalConfig();
  if (!cfg.spotify) return null;
  if (spotifyTokenCache && Date.now() < spotifyTokenCache.expiresAt) {
    return spotifyTokenCache.accessToken;
  }

  const basic = Buffer.from(`${cfg.spotifyClientId}:${cfg.spotifyClientSecret}`).toString('base64');
  const resp = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: cfg.spotifyRefreshToken,
    }),
  });

  if (!resp.ok) {
    spotifyTokenCache = null;
    return null;
  }

  const data = (await resp.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;
  const ttlMs = Math.max(60, (data.expires_in ?? 3600) - 60) * 1000;
  spotifyTokenCache = {
    accessToken: data.access_token,
    expiresAt: Date.now() + ttlMs,
  };
  return data.access_token;
}

interface GoogleCalendarApiEvent {
  id?: string;
  summary?: string;
  location?: string;
  status?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
}

async function fetchGoogleIcsText(
  icalUrl: string,
): Promise<{ ok: boolean; rawIcs: string; error?: string }> {
  if (!isValidGoogleCalendarIcalUrl(icalUrl)) {
    return { ok: false, rawIcs: '', error: 'Invalid Google Calendar iCal URL.' };
  }
  const hit = icsFeedCache.get(icalUrl);
  if (hit && Date.now() < hit.expiresAt) {
    return { ok: true, rawIcs: hit.rawIcs };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const r = await fetch(icalUrl, {
      redirect: 'manual',
      signal: controller.signal,
      headers: { Accept: 'text/calendar' },
    });
    if (!r.ok) {
      return { ok: false, rawIcs: '', error: 'Could not read calendar feed.' };
    }
    const text = await r.text();
    if (text.length > 2_000_000) {
      return { ok: false, rawIcs: '', error: 'Calendar feed is too large.' };
    }
    setBoundedCache(icsFeedCache, icalUrl, {
      rawIcs: text,
      expiresAt: Date.now() + ICS_CACHE_TTL_MS,
    });
    return { ok: true, rawIcs: text };
  } catch {
    return { ok: false, rawIcs: '', error: 'Unable to fetch calendar feed.' };
  } finally {
    clearTimeout(timeout);
  }
}

export async function getPersonalCalendarEventsMerged(options: {
  days?: number;
  tzOffsetMinutes?: number;
  lookaheadDays?: number;
  extraCalendars?: Array<{ url: string; label?: string }>;
}): Promise<{
  ok: boolean;
  events: CalendarEventItem[];
  fallbackDate?: string;
  feeds: CalendarFeedStatus[];
  multipleSources: boolean;
  error?: string;
}> {
  const cfg = getPersonalConfig();
  const safeDays = Math.max(1, Math.min(14, Math.round(Number(options.days) || 3)));
  const safeLookahead = Math.max(0, Math.min(30, Math.round(options.lookaheadDays ?? 30)));
  const totalFetchDays = safeDays + safeLookahead;

  const extraInputs = Array.isArray(options.extraCalendars) ? options.extraCalendars : [];
  const seenUrls = new Set<string>();
  const extraFeeds: Array<{ url: string; label?: string }> = [];
  if (cfg.calendarIcalUrl) {
    seenUrls.add(cfg.calendarIcalUrl);
  }
  for (const item of extraInputs) {
    const cleanUrl = typeof item?.url === 'string' ? item.url.trim() : '';
    if (!cleanUrl || seenUrls.has(cleanUrl)) continue;
    seenUrls.add(cleanUrl);
    const cleanLabel = typeof item?.label === 'string' ? item.label.trim().slice(0, 40) : '';
    extraFeeds.push({ url: cleanUrl, ...(cleanLabel ? { label: cleanLabel } : {}) });
    if (extraFeeds.length >= MAX_EXTRA_CALENDARS) break;
  }

  const hasServerSource = Boolean(cfg.calendarIcalUrl || cfg.hasGoogleOAuth);
  if (!hasServerSource && extraFeeds.length === 0) {
    return {
      ok: false,
      events: [],
      feeds: [],
      multipleSources: false,
      error: 'Personal calendar is not configured.',
    };
  }

  const totalSources = (hasServerSource ? 1 : 0) + extraFeeds.length;
  const multipleSources = totalSources > 1;
  const feedStatuses: CalendarFeedStatus[] = [];
  const collected: CalendarEventItem[] = [];
  let anyOk = false;
  let primaryError: string | undefined;

  const tasks: Array<Promise<void>> = [];

  if (cfg.calendarIcalUrl) {
    tasks.push(
      (async () => {
        const res = await fetchGoogleIcsText(cfg.calendarIcalUrl);
        if (!res.ok) {
          primaryError = res.error;
          feedStatuses.push({ url: cfg.calendarIcalUrl, label: 'Primary', count: 0, error: res.error });
          return;
        }
        anyOk = true;
        const parsed = parseTodaysEventsFromIcs(
          res.rawIcs,
          options.tzOffsetMinutes,
          totalFetchDays,
          multipleSources ? 'Primary' : undefined,
        );
        collected.push(...parsed);
        feedStatuses.push({ url: cfg.calendarIcalUrl, label: 'Primary', count: parsed.length });
      })(),
    );
  } else if (cfg.hasGoogleOAuth) {
    tasks.push(
      (async () => {
        try {
          const token = await getGoogleAccessToken();
          if (!token) {
            primaryError = 'Google refresh token could not be refreshed.';
            feedStatuses.push({ url: 'google-oauth', label: 'Primary', count: 0, error: primaryError });
            return;
          }
          const { startOfTodayUtcMs } = getClientDayBoundsUtcMs(options.tzOffsetMinutes);
          const endOfWindowUtcMs = startOfTodayUtcMs + totalFetchDays * 24 * 60 * 60_000 - 1;
          const timeMin = encodeURIComponent(new Date(startOfTodayUtcMs).toISOString());
          const timeMax = encodeURIComponent(new Date(endOfWindowUtcMs).toISOString());
          const maxResults = Math.min(200, Math.max(50, totalFetchDays * 10));
          const calId = encodeURIComponent(cfg.calendarId);
          const res = await fetch(
            `https://www.googleapis.com/calendar/v3/calendars/${calId}/events?singleEvents=true&orderBy=startTime&maxResults=${maxResults}&timeMin=${timeMin}&timeMax=${timeMax}`,
            { headers: { Authorization: `Bearer ${token}` } },
          );
          if (!res.ok) {
            primaryError = 'Could not load Google Calendar events.';
            feedStatuses.push({ url: 'google-oauth', label: 'Primary', count: 0, error: primaryError });
            return;
          }
          const data = (await res.json()) as { items?: GoogleCalendarApiEvent[] };
          const items: CalendarEventItem[] = [];
          for (const item of data.items || []) {
            if (item.status === 'cancelled') continue;
            const startIso = item.start?.dateTime || item.start?.date;
            if (!startIso) continue;
            items.push({
              id: item.id || `${item.summary || 'event'}-${startIso}`,
              title: item.summary || 'Untitled event',
              start: item.start?.dateTime
                ? item.start.dateTime
                : new Date(`${item.start?.date}T00:00:00`).toISOString(),
              end: item.end?.dateTime
                ? item.end.dateTime
                : item.end?.date
                  ? new Date(`${item.end?.date}T00:00:00`).toISOString()
                  : undefined,
              location: item.location,
              allDay: Boolean(item.start?.date && !item.start?.dateTime),
              ...(multipleSources ? { calendarLabel: 'Primary' } : {}),
            });
          }
          anyOk = true;
          collected.push(...items);
          feedStatuses.push({ url: 'google-oauth', label: 'Primary', count: items.length });
        } catch {
          primaryError = 'Unable to reach Google Calendar.';
          feedStatuses.push({ url: 'google-oauth', label: 'Primary', count: 0, error: primaryError });
        }
      })(),
    );
  }

  for (const extra of extraFeeds) {
    tasks.push(
      (async () => {
        const res = await fetchGoogleIcsText(extra.url);
        if (!res.ok) {
          feedStatuses.push({ url: extra.url, label: extra.label, count: 0, error: res.error });
          return;
        }
        anyOk = true;
        const parsed = parseTodaysEventsFromIcs(
          res.rawIcs,
          options.tzOffsetMinutes,
          totalFetchDays,
          multipleSources && extra.label ? extra.label : undefined,
        );
        collected.push(...parsed);
        feedStatuses.push({ url: extra.url, label: extra.label, count: parsed.length });
      })(),
    );
  }

  await Promise.all(tasks);

  if (!anyOk) {
    return {
      ok: false,
      events: [],
      feeds: feedStatuses,
      multipleSources,
      error: primaryError || feedStatuses[0]?.error || 'Unable to load calendars.',
    };
  }

  const selected = selectCalendarWindowWithFallback(
    collected,
    safeDays,
    options.tzOffsetMinutes,
    safeLookahead,
  );
  return {
    ok: true,
    events: selected.events,
    fallbackDate: selected.fallbackDate,
    feeds: feedStatuses,
    multipleSources,
  };
}

export async function getPersonalCalendarEvents(
  days = 3,
  tzOffsetMinutes?: number,
): Promise<{ ok: boolean; events: CalendarEventItem[]; fallbackDate?: string; error?: string }> {
  const res = await getPersonalCalendarEventsMerged({
    days,
    tzOffsetMinutes,
    lookaheadDays: 30,
  });
  return {
    ok: res.ok,
    events: res.events,
    fallbackDate: res.fallbackDate,
    error: res.error,
  };
}

export async function getPersonalSpotifyNowPlaying(): Promise<PersonalSpotifyNowPlaying> {
  const token = await getSpotifyAccessToken();
  if (!token) {
    return { isPlaying: false, track: null };
  }
  try {
    const r = await fetch('https://api.spotify.com/v1/me/player/currently-playing', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (r.status === 204 || !r.ok) {
      return { isPlaying: false, track: null };
    }
    const data = (await r.json()) as {
      is_playing?: boolean;
      progress_ms?: number;
      item?: {
        name?: string;
        duration_ms?: number;
        artists?: Array<{ name?: string }>;
        album?: { name?: string; images?: Array<{ url?: string }> };
        external_urls?: { spotify?: string };
      };
    };
    if (!data.item?.name) {
      return { isPlaying: false, track: null };
    }
    return {
      isPlaying: Boolean(data.is_playing),
      progressMs: data.progress_ms ?? 0,
      durationMs: data.item.duration_ms ?? 0,
      track: {
        name: data.item.name,
        artist: (data.item.artists || []).map((a) => a.name).filter(Boolean).join(', '),
        album: data.item.album?.name || '',
        artUrl: data.item.album?.images?.[0]?.url || '',
        url: data.item.external_urls?.spotify || '',
      },
    };
  } catch {
    return { isPlaying: false, track: null };
  }
}

export async function sendPersonalSpotifyControl(
  action: string,
): Promise<{ ok: boolean; status: number }> {
  const endpoints: Record<string, { method: string; url: string }> = {
    play: { method: 'PUT', url: 'https://api.spotify.com/v1/me/player/play' },
    pause: { method: 'PUT', url: 'https://api.spotify.com/v1/me/player/pause' },
    next: { method: 'POST', url: 'https://api.spotify.com/v1/me/player/next' },
    previous: { method: 'POST', url: 'https://api.spotify.com/v1/me/player/previous' },
  };
  const target = endpoints[action];
  if (!target) {
    return { ok: false, status: 400 };
  }
  const token = await getSpotifyAccessToken();
  if (!token) {
    return { ok: false, status: 503 };
  }
  try {
    const r = await fetch(target.url, {
      method: target.method,
      headers: { Authorization: `Bearer ${token}` },
    });
    return { ok: r.ok || r.status === 204, status: r.status };
  } catch {
    return { ok: false, status: 500 };
  }
}

const VALID_DRIVE_ID_RE = /^[a-zA-Z0-9_-]{6,120}$/;

function isValidGooglePhotosAlbumUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password || parsed.port) return false;
    if (parsed.hostname === 'photos.app.goo.gl') {
      return /^\/[A-Za-z0-9_-]{6,64}\/?$/.test(parsed.pathname);
    }
    if (parsed.hostname === 'photos.google.com') {
      return parsed.pathname.startsWith('/share/') && parsed.pathname.length > 10;
    }
    return false;
  } catch {
    return false;
  }
}

function extractSharedAlbumPhotoUrls(html: string): PersonalDrivePhoto[] {
  const seen = new Set<string>();
  const photos: PersonalDrivePhoto[] = [];
  SHARED_ALBUM_PHOTO_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = SHARED_ALBUM_PHOTO_RE.exec(html)) !== null) {
    const baseUrl = match[0];
    if (seen.has(baseUrl)) continue;
    try {
      const parsed = new URL(baseUrl);
      if (
        parsed.protocol !== 'https:' ||
        parsed.hostname !== 'lh3.googleusercontent.com' ||
        parsed.username ||
        parsed.password ||
        parsed.port ||
        !parsed.pathname.startsWith('/pw/')
      ) {
        continue;
      }
    } catch {
      continue;
    }
    seen.add(baseUrl);
    const idHash = crypto.createHash('sha256').update(baseUrl).digest('hex').slice(0, 12);
    photos.push({
      id: `gp-${idHash}`,
      name: `Album Photo ${photos.length + 1}`,
      url: `${baseUrl}=w1280-h960`,
    });
    if (photos.length >= MAX_SHARED_ALBUM_PHOTOS) break;
  }

  return photos;
}

async function getPersonalSharedAlbumPhotos(
  albumUrl: string,
): Promise<{ ok: boolean; photos: PersonalDrivePhoto[]; error?: string }> {
  if (!isValidGooglePhotosAlbumUrl(albumUrl)) {
    return {
      ok: false,
      photos: [],
      error: 'Must be a https://photos.app.goo.gl/... or https://photos.google.com/share/... link.',
    };
  }

  const hit = sharedAlbumCache.get(albumUrl);
  if (hit && Date.now() < hit.expiresAt) {
    return { ok: true, photos: hit.photos };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    let currentUrl = albumUrl;
    let res: Response | null = null;

    for (let hop = 0; hop <= MAX_SHARED_ALBUM_REDIRECTS; hop++) {
      res = await fetch(currentUrl, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'en-US,en;q=0.9',
          'User-Agent': 'Mozilla/5.0 (compatible; Dayboard/1.0)',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location || hop === MAX_SHARED_ALBUM_REDIRECTS) {
          return { ok: false, photos: [], error: 'Could not follow shared album link.' };
        }
        const nextUrl = new URL(location, currentUrl).toString();
        if (!isValidGooglePhotosAlbumUrl(nextUrl)) {
          return { ok: false, photos: [], error: 'Shared album link redirected outside Google Photos.' };
        }
        currentUrl = nextUrl;
        continue;
      }
      break;
    }

    if (!res || !res.ok) {
      return { ok: false, photos: [], error: 'Could not load Google Photos shared album.' };
    }

    const html = await res.text();
    if (html.length > MAX_SHARED_ALBUM_HTML_BYTES) {
      return { ok: false, photos: [], error: 'Shared album page is too large.' };
    }

    const photos = extractSharedAlbumPhotoUrls(html);
    if (photos.length === 0) {
      return {
        ok: false,
        photos: [],
        error: 'No photos found in that shared album link. Make sure link sharing is enabled.',
      };
    }

    setBoundedCache(sharedAlbumCache, albumUrl, {
      photos,
      expiresAt: Date.now() + SHARED_ALBUM_CACHE_TTL_MS,
    });
    return { ok: true, photos };
  } catch {
    return { ok: false, photos: [], error: 'Unable to reach Google Photos shared album.' };
  } finally {
    clearTimeout(timeout);
  }
}

export async function getPersonalPhotosMerged(options: {
  accessKeyParam?: string;
  extraAlbumUrls?: Array<{ url: string; label?: string }>;
}): Promise<{
  ok: boolean;
  photos: PersonalDrivePhoto[];
  albums: AlbumFetchStatus[];
  error?: string;
}> {
  const cfg = getPersonalConfig();
  const extraInputs = Array.isArray(options.extraAlbumUrls) ? options.extraAlbumUrls : [];
  const seenUrls = new Set<string>();
  const extraAlbums: Array<{ url: string; label?: string }> = [];
  if (cfg.hasSharedPhotosAlbum) {
    seenUrls.add(cfg.googlePhotosAlbumUrl);
  }
  for (const item of extraInputs) {
    const cleanUrl = typeof item?.url === 'string' ? item.url.trim() : '';
    if (!cleanUrl || seenUrls.has(cleanUrl)) continue;
    seenUrls.add(cleanUrl);
    const cleanLabel = typeof item?.label === 'string' ? item.label.trim().slice(0, 40) : '';
    extraAlbums.push({ url: cleanUrl, ...(cleanLabel ? { label: cleanLabel } : {}) });
    if (extraAlbums.length >= MAX_EXTRA_ALBUMS) break;
  }

  const hasServerSource = cfg.hasSharedPhotosAlbum || cfg.hasDriveFolder;
  if (!hasServerSource && extraAlbums.length === 0) {
    return {
      ok: false,
      photos: [],
      albums: [],
      error: 'No photo albums configured.',
    };
  }

  const albumStatuses: AlbumFetchStatus[] = [];
  const seenPhotoIds = new Set<string>();
  const merged: PersonalDrivePhoto[] = [];
  let anyOk = false;
  let firstError: string | undefined;

  const appendUnique = (items: PersonalDrivePhoto[]) => {
    for (const p of items) {
      if (seenPhotoIds.has(p.id)) continue;
      seenPhotoIds.add(p.id);
      merged.push(p);
    }
  };

  const tasks: Array<Promise<void>> = [];

  if (cfg.hasSharedPhotosAlbum) {
    tasks.push(
      (async () => {
        const res = await getPersonalSharedAlbumPhotos(cfg.googlePhotosAlbumUrl);
        if (!res.ok) {
          firstError = firstError || res.error;
          albumStatuses.push({ url: 'server-album', label: 'Primary Album', count: 0, error: res.error });
          return;
        }
        anyOk = true;
        appendUnique(res.photos);
        albumStatuses.push({ url: 'server-album', label: 'Primary Album', count: res.photos.length });
      })(),
    );
  } else if (cfg.hasDriveFolder) {
    tasks.push(
      (async () => {
        const res = await getPersonalDriveFolderPhotos(options.accessKeyParam);
        if (!res.ok) {
          firstError = firstError || res.error;
          albumStatuses.push({ url: 'drive-folder', label: 'Drive Folder', count: 0, error: res.error });
          return;
        }
        anyOk = true;
        appendUnique(res.photos);
        albumStatuses.push({ url: 'drive-folder', label: 'Drive Folder', count: res.photos.length });
      })(),
    );
  }

  for (const extra of extraAlbums) {
    tasks.push(
      (async () => {
        const res = await getPersonalSharedAlbumPhotos(extra.url);
        if (!res.ok) {
          firstError = firstError || res.error;
          albumStatuses.push({ url: extra.url, label: extra.label, count: 0, error: res.error });
          return;
        }
        anyOk = true;
        appendUnique(res.photos);
        albumStatuses.push({ url: extra.url, label: extra.label, count: res.photos.length });
      })(),
    );
  }

  await Promise.all(tasks);

  if (!anyOk) {
    return {
      ok: false,
      photos: [],
      albums: albumStatuses,
      error: firstError || 'Could not load any photo albums.',
    };
  }

  return {
    ok: true,
    photos: merged,
    albums: albumStatuses,
  };
}

export async function getPersonalDrivePhotos(
  accessKeyParam?: string,
): Promise<{ ok: boolean; photos: PersonalDrivePhoto[]; error?: string }> {
  const res = await getPersonalPhotosMerged({ accessKeyParam });
  return { ok: res.ok, photos: res.photos, error: res.error };
}

async function getPersonalDriveFolderPhotos(
  accessKeyParam?: string,
): Promise<{ ok: boolean; photos: PersonalDrivePhoto[]; error?: string }> {
  const cfg = getPersonalConfig();
  if (!cfg.hasDriveFolder) {
    return { ok: false, photos: [], error: 'Personal photo source is not configured.' };
  }
  if (!VALID_DRIVE_ID_RE.test(cfg.driveFolderId)) {
    return { ok: false, photos: [], error: 'GOOGLE_DRIVE_FOLDER_ID looks invalid.' };
  }

  try {
    const token = await getGoogleAccessToken();
    if (!token) {
      return { ok: false, photos: [], error: 'Google refresh token could not be refreshed.' };
    }

    const q = encodeURIComponent(
      `'${cfg.driveFolderId}' in parents and mimeType contains 'image/' and trashed = false`,
    );
    const photos: PersonalDrivePhoto[] = [];
    let pageToken: string | undefined;
    const keyQuery =
      cfg.accessKey && accessKeyParam ? `&key=${encodeURIComponent(accessKeyParam)}` : '';

    do {
      const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
      const res = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${q}&fields=nextPageToken,files(id,name)&pageSize=100&orderBy=name${tokenParam}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!res.ok) {
        return { ok: false, photos: [], error: 'Could not list Google Drive folder.' };
      }
      const data = (await res.json()) as {
        nextPageToken?: string;
        files?: Array<{ id?: string; name?: string }>;
      };
      for (const f of data.files || []) {
        if (!f.id || !VALID_DRIVE_ID_RE.test(f.id)) continue;
        photos.push({
          id: f.id,
          name: f.name || 'Drive Photo',
          url: `/api/personal/drive/image?id=${encodeURIComponent(f.id)}${keyQuery}`,
        });
        if (photos.length >= 100) {
          return { ok: true, photos };
        }
      }
      pageToken = data.nextPageToken;
    } while (pageToken && photos.length < 100);

    return { ok: true, photos };
  } catch {
    return { ok: false, photos: [], error: 'Unable to reach Google Drive.' };
  }
}

export async function getPersonalDriveImage(fileId: string): Promise<{
  ok: boolean;
  status: number;
  contentType: string;
  data: Buffer | null;
}> {
  if (!VALID_DRIVE_ID_RE.test(fileId)) {
    return { ok: false, status: 400, contentType: 'text/plain', data: null };
  }
  const cfg = getPersonalConfig();
  if (!cfg.hasDriveFolder) {
    return { ok: false, status: 503, contentType: 'text/plain', data: null };
  }

  try {
    const token = await getGoogleAccessToken();
    if (!token) {
      return { ok: false, status: 502, contentType: 'text/plain', data: null };
    }

    // Fetch metadata first so we can verify folder membership and serve a fast
    // 1280px JPEG thumbnail (stays well below Netlify's 6 MB payload cap & converts HEIC for iPad 4).
    const metaRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,mimeType,size,parents,thumbnailLink,trashed`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!metaRes.ok) {
      return { ok: false, status: metaRes.status === 404 ? 404 : 502, contentType: 'text/plain', data: null };
    }
    const meta = (await metaRes.json()) as {
      mimeType?: string;
      size?: string;
      parents?: string[];
      thumbnailLink?: string;
      trashed?: boolean;
    };

    if (
      meta.trashed ||
      !meta.mimeType?.startsWith('image/') ||
      (Array.isArray(meta.parents) && !meta.parents.includes(cfg.driveFolderId))
    ) {
      return { ok: false, status: 404, contentType: 'text/plain', data: null };
    }

    const maxBytes = 4_200_000;

    if (meta.thumbnailLink) {
      const sizedUrl = meta.thumbnailLink.includes('=s')
        ? meta.thumbnailLink.replace(/=s\d+.*$/, '=s1280')
        : `${meta.thumbnailLink}=s1280`;
      const thumbRes = await fetch(sizedUrl, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (thumbRes.ok) {
        const ct = thumbRes.headers.get('content-type') || 'image/jpeg';
        if (ct.startsWith('image/')) {
          const buf = Buffer.from(await thumbRes.arrayBuffer());
          if (buf.length > 0 && buf.length <= maxBytes) {
            return { ok: true, status: 200, contentType: ct, data: buf };
          }
        }
      }
    }

    // Fallback to raw file if thumbnail unavailable and within safe serverless limit
    const sizeNum = Number(meta.size || 0);
    if (sizeNum > 0 && sizeNum <= maxBytes) {
      const mediaRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (mediaRes.ok) {
        const ct = mediaRes.headers.get('content-type') || meta.mimeType || 'image/jpeg';
        if (ct.startsWith('image/')) {
          const buf = Buffer.from(await mediaRes.arrayBuffer());
          if (buf.length > 0 && buf.length <= maxBytes) {
            return { ok: true, status: 200, contentType: ct, data: buf };
          }
        }
      }
    }

    return { ok: false, status: 413, contentType: 'text/plain', data: null };
  } catch {
    return { ok: false, status: 502, contentType: 'text/plain', data: null };
  }
}
