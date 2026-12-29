import crypto from 'node:crypto';
import {
  isValidGoogleCalendarIcalUrl,
  parseTodaysEventsFromIcs,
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

interface SharedAlbumCacheEntry {
  url: string;
  photos: PersonalDrivePhoto[];
  expiresAt: number;
}

let sharedAlbumCache: SharedAlbumCacheEntry | null = null;
const SHARED_ALBUM_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_SHARED_ALBUM_PHOTOS = 150;
const MAX_SHARED_ALBUM_HTML_BYTES = 4_000_000;
const MAX_SHARED_ALBUM_REDIRECTS = 5;
const SHARED_ALBUM_PHOTO_RE = /https:\/\/lh3\.googleusercontent\.com\/pw\/[A-Za-z0-9_-]{25,}/g;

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

export async function getPersonalCalendarEvents(
  days = 1,
  tzOffsetMinutes?: number,
): Promise<{ ok: boolean; events: CalendarEventItem[]; error?: string }> {
  const cfg = getPersonalConfig();
  const safeDays = Math.max(1, Math.min(14, Math.round(Number(days) || 1)));

  // Priority 1: Secret Google Calendar iCal feed (no OAuth token needed)
  if (cfg.calendarIcalUrl) {
    if (!isValidGoogleCalendarIcalUrl(cfg.calendarIcalUrl)) {
      return {
        ok: false,
        events: [],
        error: 'Configured GOOGLE_CALENDAR_ICAL_URL is invalid.',
      };
    }
    try {
      const r = await fetch(cfg.calendarIcalUrl, {
        redirect: 'manual',
        headers: { Accept: 'text/calendar' },
      });
      if (!r.ok) {
        return { ok: false, events: [], error: 'Could not read calendar feed.' };
      }
      const text = await r.text();
      if (text.length > 2_000_000) {
        return { ok: false, events: [], error: 'Calendar feed is too large.' };
      }
      return {
        ok: true,
        events: parseTodaysEventsFromIcs(text, tzOffsetMinutes, safeDays),
      };
    } catch {
      return { ok: false, events: [], error: 'Unable to fetch calendar feed.' };
    }
  }

  // Priority 2: Google Calendar API using server-side refresh token
  if (cfg.hasGoogleOAuth) {
    try {
      const token = await getGoogleAccessToken();
      if (!token) {
        return { ok: false, events: [], error: 'Google refresh token could not be refreshed.' };
      }

      const now = new Date();
      const tzOffset =
        typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)
          ? tzOffsetMinutes
          : now.getTimezoneOffset();
      const localNowMs = now.getTime() - tzOffset * 60_000;
      const localDate = new Date(localNowMs);
      const startOfDayUtcMs =
        Date.UTC(localDate.getUTCFullYear(), localDate.getUTCMonth(), localDate.getUTCDate(), 0, 0, 0) +
        tzOffset * 60_000;
      const endOfWindowUtcMs = startOfDayUtcMs + safeDays * 24 * 60 * 60_000 - 1;

      const timeMin = encodeURIComponent(new Date(startOfDayUtcMs).toISOString());
      const timeMax = encodeURIComponent(new Date(endOfWindowUtcMs).toISOString());
      const maxResults = Math.min(50, safeDays * 15);
      const calId = encodeURIComponent(cfg.calendarId);

      const res = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${calId}/events?singleEvents=true&orderBy=startTime&maxResults=${maxResults}&timeMin=${timeMin}&timeMax=${timeMax}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );

      if (!res.ok) {
        return { ok: false, events: [], error: 'Could not load Google Calendar events.' };
      }

      const data = (await res.json()) as { items?: GoogleCalendarApiEvent[] };
      const events: CalendarEventItem[] = [];
      for (const item of data.items || []) {
        if (item.status === 'cancelled') continue;
        const startIso = item.start?.dateTime || item.start?.date;
        if (!startIso) continue;
        events.push({
          id: item.id || `${item.summary || 'event'}-${startIso}`,
          title: item.summary || 'Untitled event',
          start: item.start?.dateTime
            ? item.start.dateTime
            : new Date(`${item.start?.date}T00:00:00`).toISOString(),
          end: item.end?.dateTime
            ? item.end.dateTime
            : item.end?.date
              ? new Date(`${item.end.date}T00:00:00`).toISOString()
              : undefined,
          location: item.location,
          allDay: Boolean(item.start?.date && !item.start?.dateTime),
        });
      }
      return { ok: true, events };
    } catch {
      return { ok: false, events: [], error: 'Unable to reach Google Calendar.' };
    }
  }

  return { ok: false, events: [], error: 'Personal calendar is not configured.' };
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
      error: 'GOOGLE_PHOTOS_ALBUM_URL must be a https://photos.app.goo.gl/... or https://photos.google.com/share/... link.',
    };
  }

  if (sharedAlbumCache && sharedAlbumCache.url === albumUrl && Date.now() < sharedAlbumCache.expiresAt) {
    return { ok: true, photos: sharedAlbumCache.photos };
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

    sharedAlbumCache = {
      url: albumUrl,
      photos,
      expiresAt: Date.now() + SHARED_ALBUM_CACHE_TTL_MS,
    };
    return { ok: true, photos };
  } catch {
    return { ok: false, photos: [], error: 'Unable to reach Google Photos shared album.' };
  } finally {
    clearTimeout(timeout);
  }
}

export async function getPersonalDrivePhotos(
  accessKeyParam?: string,
): Promise<{ ok: boolean; photos: PersonalDrivePhoto[]; error?: string }> {
  const cfg = getPersonalConfig();
  if (cfg.hasSharedPhotosAlbum) {
    return getPersonalSharedAlbumPhotos(cfg.googlePhotosAlbumUrl);
  }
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
