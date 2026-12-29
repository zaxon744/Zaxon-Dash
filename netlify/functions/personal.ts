import {
  getPersonalCalendarEvents,
  getPersonalDriveImage,
  getPersonalDrivePhotos,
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

  if (subPath === '/calendar' && method === 'GET') {
    const days = Number(event.queryStringParameters?.['days'] || 1);
    const rawTz = event.queryStringParameters?.['tzOffset'];
    const tzOffset = rawTz !== undefined ? Number(rawTz) : undefined;
    const result = await getPersonalCalendarEvents(
      Number.isFinite(days) ? days : 1,
      typeof tzOffset === 'number' && Number.isFinite(tzOffset) ? tzOffset : undefined,
    );
    return json(result.ok ? 200 : 502, {
      events: result.events,
      error: result.error,
      updatedAt: new Date().toISOString(),
    });
  }

  if (subPath === '/spotify/now-playing' && method === 'GET') {
    const data = await getPersonalSpotifyNowPlaying();
    return json(200, data);
  }

  if (subPath === '/spotify/control' && method === 'POST') {
    let action = '';
    try {
      const rawBody = event.isBase64Encoded && event.body
        ? Buffer.from(event.body, 'base64').toString('utf8')
        : event.body || '{}';
      const parsed = JSON.parse(rawBody) as { action?: unknown };
      if (typeof parsed.action === 'string') action = parsed.action;
    } catch {
      return json(400, { error: 'Invalid request body.' });
    }
    const result = await sendPersonalSpotifyControl(action);
    return json(result.status === 400 ? 400 : 200, result);
  }

  if (subPath === '/drive/photos' && method === 'GET') {
    const result = await getPersonalDrivePhotos(key || undefined);
    return json(result.ok ? 200 : 502, {
      photos: result.photos,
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
