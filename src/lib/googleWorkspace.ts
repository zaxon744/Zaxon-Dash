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
): () => void {
  return onAuthStateChanged(auth, (user: User | null) => {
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
    case 'auth/network-request-failed':
      return 'Network error while contacting Google. Please check your connection and try again.';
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

export async function googleSignIn(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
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

export async function fetchTodaysGoogleCalendarEvents(
  accessToken: string,
): Promise<{ events: CalendarEventItem[]; unauthorized: boolean; error?: string }> {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  const timeMin = encodeURIComponent(startOfToday.toISOString());
  const timeMax = encodeURIComponent(endOfToday.toISOString());

  try {
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=20&timeMin=${timeMin}&timeMax=${timeMax}`,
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
    const events: CalendarEventItem[] = [];

    for (const item of items) {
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

    return { events, unauthorized: false };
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
}

export interface PickedGooglePhoto {
  id: string;
  name: string;
  baseUrl: string;
}

export async function createGooglePhotosPickerSession(
  accessToken: string,
): Promise<{ session: PhotosPickerSession | null; unauthorized: boolean; error?: string }> {
  try {
    const res = await fetch('https://photospicker.googleapis.com/v1/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    if (res.status === 401 || res.status === 403) {
      return {
        session: null,
        unauthorized: res.status === 401,
        error: 'Please sign in again to grant Google Photos access.',
      };
    }
    if (!res.ok) {
      return {
        session: null,
        unauthorized: false,
        error: 'Could not start Google Photos Picker. Try again in a moment.',
      };
    }
    const data = (await res.json()) as {
      id?: string;
      pickerUri?: string;
      mediaItemsSet?: boolean;
    };
    if (!data.id || !data.pickerUri) {
      return {
        session: null,
        unauthorized: false,
        error: 'Unexpected response from Google Photos Picker.',
      };
    }
    return {
      session: {
        id: data.id,
        pickerUri: data.pickerUri,
        mediaItemsSet: data.mediaItemsSet,
      },
      unauthorized: false,
    };
  } catch {
    return {
      session: null,
      unauthorized: false,
      error: 'Unable to reach Google Photos right now.',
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
): Promise<{ items: PickedGooglePhoto[]; unauthorized: boolean; error?: string }> {
  try {
    const res = await fetch(
      `https://photospicker.googleapis.com/v1/mediaItems?sessionId=${encodeURIComponent(sessionId)}&pageSize=50`,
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
    const items: PickedGooglePhoto[] = [];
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
    }
    return { items, unauthorized: false };
  } catch {
    return { items: [], unauthorized: false, error: 'Failed to retrieve picked photos.' };
  }
}

export async function fetchGooglePhotoBlobUrl(
  accessToken: string,
  baseUrl: string,
): Promise<string | null> {
  try {
    const res = await fetch(`${baseUrl}=w1920-h1080`, {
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
