import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import { getLiveIndiaOrIplMatches } from './server/cricketService.ts';
import {
  isValidGoogleCalendarIcalUrl,
  parseTodaysEventsFromIcs,
  selectCalendarWindowWithFallback,
} from './server/icalParser.ts';
import {
  getPersonalCalendarEventsMerged,
  getPersonalDriveImage,
  getPersonalPhotosMerged,
  getPersonalSpotifyNowPlaying,
  getPersonalStatus,
  isPersonalAuthorized,
  sendPersonalSpotifyControl,
} from './server/personalService.ts';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteSpotifySession,
  getRedirectUri,
  getSpotifySession,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveSpotifySession,
} from './server/oauthHelpers.ts';

dotenv.config();

const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SPOTIFY_SCOPE = 'user-read-playback-state user-read-currently-playing user-modify-playback-state';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));
app.use(cookieParser());

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

// --- Health ---
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// --- Weather & Geocoding (Open-Meteo, no API key required) ---
const weatherCache = new Map<string, { ts: number; payload: unknown }>();

app.get('/api/geocode', async (req, res) => {
  const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
  if (q.length < 2 || q.length > 80) {
    res.json({ results: [] });
    return;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`;
    const r = await fetch(url, { signal: controller.signal });
    if (!r.ok) {
      res.status(502).json({ error: 'Geocoding unavailable' });
      return;
    }
    const data = (await r.json()) as {
      results?: Array<{
        id: number;
        name: string;
        admin1?: string;
        country?: string;
        latitude: number;
        longitude: number;
        timezone?: string;
      }>;
    };
    const results = (data.results || []).map((item) => ({
      id: item.id,
      name: item.name,
      region: [item.admin1, item.country].filter(Boolean).join(', '),
      latitude: item.latitude,
      longitude: item.longitude,
      timezone: item.timezone || 'auto',
    }));
    res.json({ results });
  } catch {
    res.status(500).json({ error: 'Failed to search locations' });
  } finally {
    clearTimeout(timeout);
  }
});

app.get('/api/weather', async (req, res) => {
  const lat = Number(req.query['lat']);
  const lon = Number(req.query['lon']);
  const unit = req.query['unit'] === 'F' ? 'fahrenheit' : 'celsius';
  const windUnit = unit === 'fahrenheit' ? 'mph' : 'kmh';

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    res.status(400).json({ error: 'Invalid coordinates' });
    return;
  }

  const cacheKey = `${lat.toFixed(2)},${lon.toFixed(2)},${unit}`;
  const hit = weatherCache.get(cacheKey);
  if (hit && Date.now() - hit.ts < 5 * 60 * 1000) {
    res.json(hit.payload);
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(String(lat))}` +
      `&longitude=${encodeURIComponent(String(lon))}` +
      `&current=temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,wind_speed_10m` +
      `&daily=temperature_2m_max,temperature_2m_min,weather_code` +
      `&temperature_unit=${unit}&wind_speed_unit=${windUnit}&timezone=auto&forecast_days=1`;
    const r = await fetch(url, { signal: controller.signal });
    if (!r.ok) {
      res.status(502).json({ error: 'Weather service unavailable' });
      return;
    }
    const data = (await r.json()) as {
      current?: {
        temperature_2m?: number;
        apparent_temperature?: number;
        relative_humidity_2m?: number;
        is_day?: number;
        weather_code?: number;
        wind_speed_10m?: number;
      };
      daily?: {
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
      };
      timezone?: string;
    };

    const payload = {
      temperature: Math.round(data.current?.temperature_2m ?? 0),
      feelsLike: Math.round(data.current?.apparent_temperature ?? 0),
      humidity: Math.round(data.current?.relative_humidity_2m ?? 0),
      windSpeed: Math.round(data.current?.wind_speed_10m ?? 0),
      windUnit: windUnit === 'mph' ? 'mph' : 'km/h',
      weatherCode: data.current?.weather_code ?? 0,
      isDay: data.current?.is_day === 1,
      high: Math.round(data.daily?.temperature_2m_max?.[0] ?? 0),
      low: Math.round(data.daily?.temperature_2m_min?.[0] ?? 0),
      unit: unit === 'fahrenheit' ? 'F' : 'C',
      timezone: data.timezone || '',
      updatedAt: new Date().toISOString(),
    };
    if (weatherCache.size > 200) {
      const oldest = weatherCache.keys().next().value;
      if (oldest) weatherCache.delete(oldest);
    }
    weatherCache.set(cacheKey, { ts: Date.now(), payload });
    res.json(payload);
  } catch {
    res.status(500).json({ error: 'Failed to load weather' });
  } finally {
    clearTimeout(timeout);
  }
});

// --- Live Cricket (India Men's Senior Team & IPL only; blank otherwise) ---
app.get('/api/cricket/live', async (_req, res) => {
  try {
    const result = await getLiveIndiaOrIplMatches();
    res.json(result);
  } catch {
    res.json({ active: false, matches: [], source: 'none' });
  }
});

// --- Personal Auto-Sync Mode (zero login on iPad 4 / iPad Mini 2) ---
function readPersonalAccessKey(req: express.Request): string {
  const headerVal = req.headers['x-dayboard-key'];
  if (typeof headerVal === 'string' && headerVal.trim()) return headerVal.trim();
  const queryVal = req.query['key'];
  return typeof queryVal === 'string' ? queryVal.trim() : '';
}

app.get('/api/personal/status', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(getPersonalStatus(readPersonalAccessKey(req)));
});

const handlePersonalCalendar = async (req: express.Request, res: express.Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!isPersonalAuthorized(readPersonalAccessKey(req))) {
    res.status(401).json({ error: 'Invalid or missing access key.' });
    return;
  }
  const isPost = req.method === 'POST';
  const rawDays = isPost ? req.body?.days : req.query['days'];
  const rawTz = isPost ? req.body?.tzOffset : req.query['tzOffset'];
  const rawLookahead = isPost ? req.body?.lookahead : req.query['lookahead'];
  const extraCalendars =
    isPost && Array.isArray(req.body?.extraCalendars)
      ? (req.body.extraCalendars as Array<{ url: string; label?: string }>)
      : [];

  const days = Number(rawDays ?? 3);
  const tzOffset = rawTz !== undefined ? Number(rawTz) : undefined;
  const lookahead = rawLookahead !== undefined ? Number(rawLookahead) : 30;
  const result = await getPersonalCalendarEventsMerged({
    days: Number.isFinite(days) ? days : 3,
    tzOffsetMinutes: typeof tzOffset === 'number' && Number.isFinite(tzOffset) ? tzOffset : undefined,
    lookaheadDays: Number.isFinite(lookahead) ? lookahead : 30,
    extraCalendars,
  });
  res.status(result.ok ? 200 : 502).json({
    events: result.events,
    fallbackDate: result.fallbackDate,
    feeds: result.feeds,
    multipleSources: result.multipleSources,
    error: result.error,
    updatedAt: new Date().toISOString(),
  });
};

app.get('/api/personal/calendar', handlePersonalCalendar);
app.post('/api/personal/calendar', handlePersonalCalendar);

app.get('/api/personal/spotify/now-playing', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!isPersonalAuthorized(readPersonalAccessKey(req))) {
    res.status(401).json({ error: 'Invalid or missing access key.' });
    return;
  }
  res.json(await getPersonalSpotifyNowPlaying());
});

app.post('/api/personal/spotify/control', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!isPersonalAuthorized(readPersonalAccessKey(req))) {
    res.status(401).json({ error: 'Invalid or missing access key.' });
    return;
  }
  const action = typeof req.body?.action === 'string' ? req.body.action : '';
  const result = await sendPersonalSpotifyControl(action);
  res.status(result.status === 400 ? 400 : 200).json(result);
});

const handlePersonalPhotos = async (req: express.Request, res: express.Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const key = readPersonalAccessKey(req);
  if (!isPersonalAuthorized(key)) {
    res.status(401).json({ error: 'Invalid or missing access key.' });
    return;
  }
  const extraAlbumUrls =
    req.method === 'POST' && Array.isArray(req.body?.albumUrls)
      ? (req.body.albumUrls as Array<{ url: string; label?: string }>)
      : [];
  const result = await getPersonalPhotosMerged({
    accessKeyParam: key || undefined,
    extraAlbumUrls,
  });
  res.status(result.ok ? 200 : 502).json({
    photos: result.photos,
    albums: result.albums,
    error: result.error,
  });
};

app.get('/api/personal/drive/photos', handlePersonalPhotos);
app.post('/api/personal/drive/photos', handlePersonalPhotos);

app.get('/api/personal/drive/image', async (req, res) => {
  if (!isPersonalAuthorized(readPersonalAccessKey(req))) {
    res.status(401).type('text/plain').send('Unauthorized');
    return;
  }
  const fileId = typeof req.query['id'] === 'string' ? req.query['id'].trim() : '';
  const result = await getPersonalDriveImage(fileId);
  if (!result.ok || !result.data) {
    res.status(result.status).setHeader('Cache-Control', 'no-store').type('text/plain').send('Image unavailable');
    return;
  }
  res
    .status(200)
    .setHeader('Cache-Control', 'private, max-age=3600')
    .type(result.contentType)
    .send(result.data);
});

// --- Google Calendar iCal Feed Proxy (strictly allowlisted to calendar.google.com) ---
app.post('/api/calendar/ical', async (req, res) => {
  const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const tzOffsetMinutes =
    typeof req.body?.tzOffsetMinutes === 'number' && Number.isFinite(req.body.tzOffsetMinutes)
      ? req.body.tzOffsetMinutes
      : undefined;
  const days =
    typeof req.body?.days === 'number' && Number.isFinite(req.body.days)
      ? Math.max(1, Math.min(14, Math.round(req.body.days)))
      : 1;

  if (!isValidGoogleCalendarIcalUrl(url)) {
    res.status(400).json({
      error: 'Please enter a valid Google Calendar iCal URL (https://calendar.google.com/calendar/ical/.../.ics).',
    });
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const r = await fetch(url, {
      signal: controller.signal,
      redirect: 'manual',
      headers: { Accept: 'text/calendar' },
    });
    if (!r.ok) {
      res.status(400).json({ error: 'Could not read that Google Calendar feed. Check that the link is active.' });
      return;
    }
    const text = await r.text();
    if (text.length > 2_000_000) {
      res.status(413).json({ error: 'Calendar feed is too large.' });
      return;
    }
    const rawEvents = parseTodaysEventsFromIcs(text, tzOffsetMinutes, days + 30);
    const selected = selectCalendarWindowWithFallback(rawEvents, days, tzOffsetMinutes, 30);
    res.json({
      events: selected.events,
      fallbackDate: selected.fallbackDate,
      updatedAt: new Date().toISOString(),
    });
  } catch {
    res.status(500).json({ error: 'Unable to fetch calendar feed right now.' });
  } finally {
    clearTimeout(timeout);
  }
});

// --- Spotify OAuth 2.0 & Playback API ---
async function getValidSpotifyToken(sessionId: string | undefined): Promise<string | null> {
  const session = getSpotifySession(sessionId);
  if (!session || !sessionId) return null;
  if (Date.now() < session.tokenExpiresAt) {
    return session.accessToken;
  }
  if (!session.refreshToken) return null;

  const clientId = process.env['SPOTIFY_CLIENT_ID'] || '';
  const clientSecret = process.env['SPOTIFY_CLIENT_SECRET'] || '';
  if (!clientId || !clientSecret) return null;

  try {
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const resp = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: session.refreshToken,
      }),
    });
    if (!resp.ok) {
      deleteSpotifySession(sessionId);
      return null;
    }
    const data = (await resp.json()) as {
      access_token?: string;
      expires_in?: number;
      refresh_token?: string;
    };
    if (!data.access_token) return null;
    saveSpotifySession(
      sessionId,
      data.access_token,
      data.expires_in ?? 3600,
      data.refresh_token || session.refreshToken,
    );
    return data.access_token;
  } catch {
    return null;
  }
}

app.get('/api/spotify/status', (req, res) => {
  const configured = Boolean(
    process.env['SPOTIFY_CLIENT_ID'] && process.env['SPOTIFY_CLIENT_SECRET'],
  );
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const connected = Boolean(getSpotifySession(sid));
  res.json({ configured, connected });
});

app.get('/api/spotify/url', (_req, res) => {
  const clientId = process.env['SPOTIFY_CLIENT_ID'];
  const clientSecret = process.env['SPOTIFY_CLIENT_SECRET'];
  if (!clientId || !clientSecret) {
    res.status(503).json({
      error: 'Spotify live controls require SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in Settings > Secrets. You can also paste any Spotify playlist link below to embed it directly.',
    });
    return;
  }

  const { state, nonce } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getRedirectUri('/auth/callback'),
    response_type: 'code',
    scope: SPOTIFY_SCOPE,
    state,
  });
  res.json({ url: `${SPOTIFY_AUTHORIZE_URL}?${params.toString()}` });
});

app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  if (error || !code || !consumeOAuthState(state, stateNonce)) {
    res.status(400).type('html').send(renderOAuthCallbackHtml(false, error || 'Invalid state'));
    return;
  }

  try {
    const clientId = process.env['SPOTIFY_CLIENT_ID'] || '';
    const clientSecret = process.env['SPOTIFY_CLIENT_SECRET'] || '';
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

    const tokenResp = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: getRedirectUri('/auth/callback'),
      }),
    });

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
    };
    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error || 'Token exchange failed');
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveSpotifySession(
      sessionId,
      tokenData.access_token,
      tokenData.expires_in ?? 3600,
      tokenData.refresh_token,
    );
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('Spotify callback error:', err);
    res.status(500).type('html').send(renderOAuthCallbackHtml(false, 'Token exchange failed'));
  }
});

app.post('/api/spotify/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSpotifySession(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

app.get('/api/spotify/now-playing', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = await getValidSpotifyToken(sid);
  if (!token) {
    res.status(401).json({ error: 'Not connected' });
    return;
  }

  try {
    const r = await fetch('https://api.spotify.com/v1/me/player/currently-playing', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (r.status === 204) {
      res.json({ isPlaying: false, track: null });
      return;
    }
    if (r.status === 401) {
      deleteSpotifySession(sid);
      res.status(401).json({ error: 'Session expired' });
      return;
    }
    if (!r.ok) {
      res.json({ isPlaying: false, track: null });
      return;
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
      res.json({ isPlaying: false, track: null });
      return;
    }
    res.json({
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
    });
  } catch {
    res.status(500).json({ error: 'Failed to load playback' });
  }
});

app.post('/api/spotify/control', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = await getValidSpotifyToken(sid);
  if (!token) {
    res.status(401).json({ error: 'Not connected' });
    return;
  }
  const action = req.body?.action;
  const endpoints: Record<string, { method: string; url: string }> = {
    play: { method: 'PUT', url: 'https://api.spotify.com/v1/me/player/play' },
    pause: { method: 'PUT', url: 'https://api.spotify.com/v1/me/player/pause' },
    next: { method: 'POST', url: 'https://api.spotify.com/v1/me/player/next' },
    previous: { method: 'POST', url: 'https://api.spotify.com/v1/me/player/previous' },
  };
  const target = typeof action === 'string' ? endpoints[action] : undefined;
  if (!target) {
    res.status(400).json({ error: 'Invalid action' });
    return;
  }
  try {
    const r = await fetch(target.url, {
      method: target.method,
      headers: { Authorization: `Bearer ${token}` },
    });
    res.json({ ok: r.ok || r.status === 204, status: r.status });
  } catch {
    res.status(500).json({ error: 'Playback command failed' });
  }
});

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
