import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { CalendarEventItem } from '../types/dashboard';

export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
  'https://www.googleapis.com/auth/photospicker.mediaitems.readonly',
];

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

export const GOOGLE_PROJECT_ID = firebaseConfig.projectId;

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));

let isSigningIn = false;
// Strictly in-memory token cache (never persisted to localStorage or sessionStorage)
let cachedAccessToken: string | null = null;

export interface GoogleDriveAlbum {
  id: string;
  name: string;
}

export interface GoogleDrivePhotoFile {
  id: string;
  name: string;
}

export function initGoogleAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
  onRememberedUser?: (user: User | null) => void,
): () => void {
  return onAuthStateChanged(auth, (user: User | null) => {
    onRememberedUser?.(user);
    if (user && cachedAccessToken) {
      onAuthSuccess?.(user, cachedAccessToken);
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export function formatGoogleAuthError(err: unknown): string {
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
  const authErr = err as { code?: string; message?: string } | null;
  const code = authErr?.code || '';

  switch (code) {
    case 'auth/unauthorized-domain':
      return `This domain (${host}) isn't authorized for Google Sign-In yet. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains.`;
    case 'auth/popup-blocked':
      return `Pop-up was blocked. Please allow pop-ups for ${host} and try again.`;
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in window was closed before finishing.';
    case 'auth/operation-not-allowed':
      return 'Google sign-in is disabled in Firebase Authentication settings.';
    case 'auth/network-request-failed': {
      const customMsg = (authErr as { customData?: { message?: string } } | null)?.customData?.message;
      const rawDetail = customMsg || authErr?.message || '';
      const cleanDetail =
        rawDetail && rawDetail !== 'Firebase: Error (auth/network-request-failed).'
          ? ` (${rawDetail.slice(0, 160)})`
          : '';
      return `Network error while contacting Google. Please check your connection and try again.${cleanDetail}`;
    }
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
      return 'Firebase app configuration is not authorized for this domain.';
    default:
      if (code) {
        return `Google sign-in failed (${code}).`;
      }
      if (authErr?.message) {
        return authErr.message;
      }
      return 'Sign-in could not be completed. Please allow pop-ups and try again.';
  }
}

export async function googleSignIn(options?: {
  forceConsent?: boolean;
  loginHint?: string;
}): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const useCustom = Boolean(options?.forceConsent || options?.loginHint);
    const authProvider = useCustom
      ? (() => {
          const p = new GoogleAuthProvider();
          SCOPES.forEach((scope) => p.addScope(scope));
          const params: Record<string, string> = {};
          if (options?.forceConsent) {
            params['prompt'] = 'consent';
            params['include_granted_scopes'] = 'true';
          }
          if (options?.loginHint) {
            params['login_hint'] = options.loginHint;
          }
          p.setCustomParameters(params);
          return p;
        })()
      : provider;
    const result = await signInWithPopup(auth, authProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain a Google access token. Please try signing in again.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getAccessToken(): string | null {
  return cachedAccessToken;
}

export async function googleSignOut(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

export function clearCachedToken(): void {
  cachedAccessToken = null;
}

interface GoogleCalendarApiEvent {
  id?: string;
  summary?: string;
  location?: string;
  status?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
}

function toLocalDayKeyFromDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1);
  const day = String(d.getDate());
  return `${y}-${m.length < 2 ? '0' + m : m}-${day.length < 2 ? '0' + day : day}`;
}

export async function fetchTodaysGoogleCalendarEvents(
  accessToken: string,
  days = 3,
  lookaheadDays = 30,
): Promise<{ events: CalendarEventItem[]; fallbackDate?: string; unauthorized: boolean; error?: string }> {
  const safeDays = Math.max(1, Math.min(14, Math.round(days)));
  const safeLookahead = Math.max(0, Math.min(30, Math.round(lookaheadDays)));
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const primaryEnd = new Date(startOfToday);
  primaryEnd.setDate(primaryEnd.getDate() + safeDays);
  const fetchEnd = new Date(primaryEnd);
  fetchEnd.setDate(fetchEnd.getDate() + safeLookahead);

  const timeMin = encodeURIComponent(startOfToday.toISOString());
  const timeMax = encodeURIComponent(fetchEnd.toISOString());
  const maxResults = Math.min(150, (safeDays + safeLookahead) * 10);

  try {
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=${maxResults}&timeMin=${timeMin}&timeMax=${timeMax}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );

    if (res.status === 401) {
      clearCachedToken();
      return { events: [], unauthorized: true, error: 'Google session expired. Please sign in again.' };
    }
    if (!res.ok) {
      return { events: [], unauthorized: false, error: 'Could not load Google Calendar events.' };
    }

    const data = (await res.json()) as { items?: GoogleCalendarApiEvent[] };
    const items = Array.isArray(data.items) ? data.items : [];
    const allEvents: CalendarEventItem[] = [];

    for (const item of items) {
      if (item.status === 'cancelled') continue;
      const startIso = item.start?.dateTime || item.start?.date;
      if (!startIso) continue;
      allEvents.push({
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

    const primaryStartMs = startOfToday.getTime();
    const primaryEndMs = primaryEnd.getTime();
    const primaryEvents = allEvents.filter((ev) => {
      const s = new Date(ev.start).getTime();
      const e = ev.end ? new Date(ev.end).getTime() : s;
      return e >= primaryStartMs && s < primaryEndMs;
    });
    if (primaryEvents.length > 0 || safeLookahead === 0) {
      return { events: primaryEvents, unauthorized: false };
    }

    let earliestStartMs = Infinity;
    for (const ev of allEvents) {
      const s = new Date(ev.start).getTime();
      if (s >= primaryEndMs && s < earliestStartMs) {
        earliestStartMs = s;
      }
    }
    if (!Number.isFinite(earliestStartMs)) {
      return { events: [], unauthorized: false };
    }
    const targetDay = new Date(earliestStartMs);
    targetDay.setHours(0, 0, 0, 0);
    const targetEnd = new Date(targetDay);
    targetEnd.setDate(targetEnd.getDate() + 1);
    const fallbackEvents = allEvents.filter((ev) => {
      const s = new Date(ev.start).getTime();
      const e = ev.end ? new Date(ev.end).getTime() : s;
      return e >= targetDay.getTime() && s < targetEnd.getTime();
    });

    return {
      events: fallbackEvents,
      fallbackDate: toLocalDayKeyFromDate(targetDay),
      unauthorized: false,
    };
  } catch {
    return { events: [], unauthorized: false, error: 'Unable to reach Google Calendar.' };
  }
}

export async function fetchGoogleDriveAlbums(
  accessToken: string,
): Promise<{ albums: GoogleDriveAlbum[]; unauthorized: boolean }> {
  try {
    const q = encodeURIComponent(
      "mimeType = 'application/vnd.google-apps.folder' and trashed = false",
    );
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=30&orderBy=modifiedTime%20desc`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    if (res.status === 401) {
      clearCachedToken();
      return { albums: [], unauthorized: true };
    }
    if (!res.ok) return { albums: [], unauthorized: false };

    const data = (await res.json()) as { files?: Array<{ id?: string; name?: string }> };
    const albums: GoogleDriveAlbum[] = [
      { id: 'all', name: 'All Google Photos' },
      ...(data.files || [])
        .filter((f): f is { id: string; name: string } => Boolean(f.id && f.name))
        .map((f) => ({ id: f.id, name: f.name })),
    ];
    return { albums, unauthorized: false };
  } catch {
    return { albums: [], unauthorized: false };
  }
}

export async function fetchGoogleDrivePhotoList(
  accessToken: string,
  albumId: string,
): Promise<{ photos: GoogleDrivePhotoFile[]; unauthorized: boolean }> {
  try {
    const safeAlbumId = albumId.replace(/[^a-zA-Z0-9_-]/g, '');
    const queryStr =
      safeAlbumId && safeAlbumId !== 'all'
        ? `'${safeAlbumId}' in parents and mimeType contains 'image/' and trashed = false`
        : "mimeType contains 'image/' and trashed = false";
    const q = encodeURIComponent(queryStr);
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=20&orderBy=modifiedTime%20desc`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    if (res.status === 401) {
      clearCachedToken();
      return { photos: [], unauthorized: true };
    }
    if (!res.ok) return { photos: [], unauthorized: false };

    const data = (await res.json()) as { files?: Array<{ id?: string; name?: string }> };
    const photos = (data.files || [])
      .filter((f): f is { id: string; name: string } => Boolean(f.id && f.name))
      .map((f) => ({ id: f.id, name: f.name }));
    return { photos, unauthorized: false };
  } catch {
    return { photos: [], unauthorized: false };
  }
}

export async function fetchDrivePhotoBlobUrl(
  accessToken: string,
  fileId: string,
): Promise<string | null> {
  try {
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    if (!res.ok) return null;
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

// --- Google Photos Picker API ---
export interface PhotosPickerSession {
  id: string;
  pickerUri: string;
  mediaItemsSet?: boolean;
  pollIntervalMs?: number;
  timeoutMs?: number;
}

function parseGoogleDurationMs(raw?: string): number | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const match = /^(\d+(?:\.\d+)?)s$/.exec(raw.trim());
  if (!match) return undefined;
  const seconds = Number(match[1]);
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : undefined;
}

export interface PickedGooglePhoto {
  id: string;
  name: string;
  baseUrl: string;
}

export type PhotosPickerErrorKind = 'api-disabled' | 'missing-scope' | 'unauthorized' | 'other';

async function parseGooglePhotosApiError(res: Response): Promise<{
  kind: PhotosPickerErrorKind;
  message: string;
}> {
  let status = '';
  let rawMessage = '';
  let reasons: string[] = [];

  try {
    const body = (await res.json()) as {
      error?: {
        status?: string;
        message?: string;
        details?: Array<{ reason?: string }>;
        errors?: Array<{ reason?: string }>;
      };
    };
    status = body.error?.status || '';
    rawMessage = body.error?.message || '';
    reasons = [
      ...(body.error?.details || []).map((d) => d.reason || ''),
      ...(body.error?.errors || []).map((e) => e.reason || ''),
    ].filter(Boolean);
  } catch {
    // Non-JSON response
  }

  console.error('Google Photos Picker API error:', {
    httpStatus: res.status,
    status,
    reasons,
    message: rawMessage,
  });

  const combined = `${status} ${reasons.join(' ')} ${rawMessage}`.toLowerCase();

  if (
    reasons.includes('SERVICE_DISABLED') ||
    combined.includes('service_disabled') ||
    combined.includes('has not been used in project') ||
    combined.includes('is disabled')
  ) {
    return {
      kind: 'api-disabled',
      message: `Google Photos Picker API is not enabled in Google Cloud project "${GOOGLE_PROJECT_ID}". Enable it, wait a minute, and try again.`,
    };
  }

  if (
    reasons.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT') ||
    reasons.includes('insufficientPermissions') ||
    combined.includes('insufficient authentication scopes') ||
    combined.includes('insufficient permission')
  ) {
    return {
      kind: 'missing-scope',
      message:
        'Your Google sign-in does not have Google Photos permission yet. Click "Reconnect & Allow Photos" and check the Google Photos box.',
    };
  }

  if (res.status === 401 || status === 'UNAUTHENTICATED') {
    return {
      kind: 'unauthorized',
      message: 'Google session expired. Please sign in again.',
    };
  }

  return {
    kind: 'other',
    message: rawMessage
      ? `Google Photos Picker error (${res.status}): ${rawMessage}`
      : `Could not start Google Photos Picker (HTTP ${res.status}).`,
  };
}

export const MAX_GOOGLE_PHOTOS_PICK = 200;

export async function createGooglePhotosPickerSession(
  accessToken: string,
  maxItems: number = MAX_GOOGLE_PHOTOS_PICK,
): Promise<{
  session: PhotosPickerSession | null;
  unauthorized: boolean;
  errorKind?: PhotosPickerErrorKind;
  error?: string;
}> {
  try {
    const safeMax = Math.max(1, Math.min(2000, Math.floor(maxItems)));
    const res = await fetch('https://photospicker.googleapis.com/v1/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pickingConfig: {
          maxItemCount: String(safeMax),
        },
      }),
    });
    if (!res.ok) {
      const parsed = await parseGooglePhotosApiError(res);
      return {
        session: null,
        unauthorized: parsed.kind === 'unauthorized',
        errorKind: parsed.kind,
        error: parsed.message,
      };
    }
    const data = (await res.json()) as {
      id?: string;
      pickerUri?: string;
      mediaItemsSet?: boolean;
      pollingConfig?: {
        pollInterval?: string;
        timeoutIn?: string;
      };
    };
    if (!data.id || !data.pickerUri) {
      return {
        session: null,
        unauthorized: false,
        errorKind: 'other',
        error: 'Unexpected response from Google Photos Picker.',
      };
    }
    return {
      session: {
        id: data.id,
        pickerUri: data.pickerUri,
        mediaItemsSet: data.mediaItemsSet,
        pollIntervalMs: parseGoogleDurationMs(data.pollingConfig?.pollInterval),
        timeoutMs: parseGoogleDurationMs(data.pollingConfig?.timeoutIn),
      },
      unauthorized: false,
    };
  } catch (err) {
    console.error('Google Photos Picker network error:', err);
    return {
      session: null,
      unauthorized: false,
      errorKind: 'other',
      error: 'Unable to reach Google Photos right now. Check your network or pop-up/extension settings.',
    };
  }
}

export async function pollGooglePhotosPickerSession(
  accessToken: string,
  sessionId: string,
): Promise<{ mediaItemsSet: boolean; unauthorized: boolean; error?: string }> {
  try {
    const res = await fetch(
      `https://photospicker.googleapis.com/v1/sessions/${encodeURIComponent(sessionId)}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    if (res.status === 401) {
      clearCachedToken();
      return { mediaItemsSet: false, unauthorized: true, error: 'Google session expired.' };
    }
    if (!res.ok) {
      return { mediaItemsSet: false, unauthorized: false, error: 'Could not check picker status.' };
    }
    const data = (await res.json()) as { mediaItemsSet?: boolean };
    return { mediaItemsSet: Boolean(data.mediaItemsSet), unauthorized: false };
  } catch {
    return { mediaItemsSet: false, unauthorized: false, error: 'Network error checking picker.' };
  }
}

export async function fetchGooglePhotosPickerItems(
  accessToken: string,
  sessionId: string,
  maxItems: number = MAX_GOOGLE_PHOTOS_PICK,
): Promise<{ items: PickedGooglePhoto[]; unauthorized: boolean; error?: string }> {
  const items: PickedGooglePhoto[] = [];
  let pageToken: string | undefined;

  try {
    do {
      const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
      const res = await fetch(
        `https://photospicker.googleapis.com/v1/mediaItems?sessionId=${encodeURIComponent(sessionId)}&pageSize=100${tokenParam}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );
      if (res.status === 401) {
        clearCachedToken();
        return { items: [], unauthorized: true, error: 'Google session expired.' };
      }
      if (!res.ok) {
        return { items: [], unauthorized: false, error: 'Could not load selected photos.' };
      }
      const data = (await res.json()) as {
        nextPageToken?: string;
        mediaItems?: Array<{
          id?: string;
          type?: string;
          mediaFile?: {
            baseUrl?: string;
            filename?: string;
            mimeType?: string;
          };
        }>;
      };
      for (const item of data.mediaItems || []) {
        const mf = item.mediaFile;
        if (!item.id || !mf?.baseUrl) continue;
        if (item.type && item.type !== 'PHOTO') continue;
        if (mf.mimeType && !mf.mimeType.startsWith('image/')) continue;
        items.push({
          id: item.id,
          name: mf.filename || 'Google Photo',
          baseUrl: mf.baseUrl,
        });
        if (items.length >= maxItems) {
          return { items, unauthorized: false };
        }
      }
      pageToken = data.nextPageToken;
    } while (pageToken && items.length < maxItems);

    return { items, unauthorized: false };
  } catch {
    return { items, unauthorized: false, error: 'Failed to retrieve picked photos.' };
  }
}

export async function fetchGooglePhotoBlobUrl(
  accessToken: string,
  baseUrl: string,
  compact = false,
): Promise<string | null> {
  try {
    const sizeParam = compact ? '=w1280-h720' : '=w1920-h1080';
    const res = await fetch(`${baseUrl}${sizeParam}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export async function deleteGooglePhotosPickerSession(
  accessToken: string,
  sessionId: string,
): Promise<void> {
  try {
    await fetch(
      `https://photospicker.googleapis.com/v1/sessions/${encodeURIComponent(sessionId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
  } catch {
    // Best-effort cleanup
  }
}
