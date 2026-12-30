import {
  getPersonalCalendarEventsMerged,
  getPersonalDriveImage,
  getPersonalPhotosMerged,
  getPersonalSpotifyNowPlaying,
  getPersonalStatus,
  isPersonalAuthorized,
  sendPersonalSpotifyControl,
} from '../../server/personalService.ts';

interface NetlifyEvent {
  path?: string;
  httpMethod?: string;
  headers?: Record<string, string | undefined>;
  queryStringParameters?: Record<string, string | undefined> | null;
  body?: string | null;
  isBase64Encoded?: boolean;
}

interface NetlifyResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  isBase64Encoded?: boolean;
}

function json(statusCode: number, payload: unknown): NetlifyResponse {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
    body: JSON.stringify(payload),
  };
}

function getAccessKey(event: NetlifyEvent): string {
  const headers = event.headers || {};
  const fromHeader = headers['x-dayboard-key'] || headers['X-Dayboard-Key'] || headers['X-DAYBOARD-KEY'];
  if (fromHeader) return fromHeader.trim();
  const fromQuery = event.queryStringParameters?.['key'];
  return fromQuery ? fromQuery.trim() : '';
}

function getSubPath(rawPath: string): string {
  const clean = (rawPath || '').split('?')[0];
  return clean
    .replace(/^\/\.netlify\/functions\/personal/, '')
    .replace(/^\/api\/personal/, '') || '/';
}

function parseJsonBody(event: NetlifyEvent): Record<string, unknown> | null {
  try {
    const rawBody = event.isBase64Encoded && event.body
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : event.body || '{}';
    if (rawBody.length > 64_000) return null;
    const parsed = JSON.parse(rawBody);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function handler(event: NetlifyEvent): Promise<NetlifyResponse> {
  const method = (event.httpMethod || 'GET').toUpperCase();
  const subPath = getSubPath(event.path || '');
  const key = getAccessKey(event);

  if (subPath === '/status' && method === 'GET') {
    return json(200, getPersonalStatus(key));
  }

  if (!isPersonalAuthorized(key)) {
    return json(401, { error: 'Invalid or missing access key.' });
  }

  if (subPath === '/calendar' && (method === 'GET' || method === 'POST')) {
    const body = method === 'POST' ? parseJsonBody(event) : null;
    if (method === 'POST' && !body) {
      return json(400, { error: 'Invalid request body.' });
    }
    const rawDays = method === 'POST' ? body?.['days'] : event.queryStringParameters?.['days'];
    const rawTz = method === 'POST' ? body?.['tzOffset'] : event.queryStringParameters?.['tzOffset'];
    const rawLookahead = method === 'POST' ? body?.['lookahead'] : event.queryStringParameters?.['lookahead'];
    const rawExtra = method === 'POST' && Array.isArray(body?.['extraCalendars'])
      ? (body['extraCalendars'] as Array<{ url: string; label?: string }>)
      : [];

    const days = Number(rawDays ?? 3);
    const tzOffset = rawTz !== undefined ? Number(rawTz) : undefined;
    const lookahead = rawLookahead !== undefined ? Number(rawLookahead) : 30;
    const result = await getPersonalCalendarEventsMerged({
      days: Number.isFinite(days) ? days : 3,
      tzOffsetMinutes: typeof tzOffset === 'number' && Number.isFinite(tzOffset) ? tzOffset : undefined,
      lookaheadDays: Number.isFinite(lookahead) ? lookahead : 30,
      extraCalendars: rawExtra,
    });
    return json(result.ok ? 200 : 502, {
      events: result.events,
      fallbackDate: result.fallbackDate,
      feeds: result.feeds,
      multipleSources: result.multipleSources,
      error: result.error,
      updatedAt: new Date().toISOString(),
    });
  }

  if (subPath === '/spotify/now-playing' && method === 'GET') {
    const data = await getPersonalSpotifyNowPlaying();
    return json(200, data);
  }

  if (subPath === '/spotify/control' && method === 'POST') {
    const parsed = parseJsonBody(event);
    if (!parsed) {
      return json(400, { error: 'Invalid request body.' });
    }
    const action = typeof parsed['action'] === 'string' ? parsed['action'] : '';
    const result = await sendPersonalSpotifyControl(action);
    return json(result.status === 400 ? 400 : 200, result);
  }

  if (subPath === '/drive/photos' && (method === 'GET' || method === 'POST')) {
    const body = method === 'POST' ? parseJsonBody(event) : null;
    if (method === 'POST' && !body) {
      return json(400, { error: 'Invalid request body.' });
    }
    const extraAlbumUrls = method === 'POST' && Array.isArray(body?.['albumUrls'])
      ? (body['albumUrls'] as Array<{ url: string; label?: string }>)
      : [];
    const result = await getPersonalPhotosMerged({
      accessKeyParam: key || undefined,
      extraAlbumUrls,
    });
    return json(result.ok ? 200 : 502, {
      photos: result.photos,
      albums: result.albums,
      error: result.error,
    });
  }

  if (subPath === '/drive/image' && method === 'GET') {
    const fileId = (event.queryStringParameters?.['id'] || '').trim();
    const result = await getPersonalDriveImage(fileId);
    if (!result.ok || !result.data) {
      return {
        statusCode: result.status,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        },
        body: 'Image unavailable',
      };
    }
    return {
      statusCode: 200,
      headers: {
        'Content-Type': result.contentType,
        'Cache-Control': 'private, max-age=3600',
      },
      body: result.data.toString('base64'),
      isBase64Encoded: true,
    };
  }

  return json(404, { error: 'Not found' });
}
