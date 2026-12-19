import type { SpotifyNowPlaying } from '../types/dashboard';

const SPOTIFY_SCOPES =
  'user-read-playback-state user-read-currently-playing user-modify-playback-state';

// Strictly in-memory token & PKCE state (never stored in localStorage or sessionStorage)
let pendingState: string | null = null;
let pendingVerifier: string | null = null;
let pendingClientId: string | null = null;
let pendingRedirectUri: string | null = null;

let activeClientId: string | null = null;
let accessToken: string | null = null;
let refreshToken: string | null = null;
let expiresAtMs = 0;

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  window.crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function computeS256Challenge(verifier: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(verifier);
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}

export function isSpotifyPkceSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.crypto?.getRandomValues === 'function' &&
    typeof window.crypto?.subtle?.digest === 'function'
  );
}

export function getSpotifyPkceRedirectUri(): string {
  if (typeof window === 'undefined') return '/auth-callback.html';
  return `${window.location.origin}/auth-callback.html`;
}

export function hasSpotifyPkceSession(): boolean {
  return Boolean(accessToken && activeClientId);
}

export function clearSpotifyPkcePending(): void {
  pendingState = null;
  pendingVerifier = null;
  pendingClientId = null;
  pendingRedirectUri = null;
}

export function clearSpotifyPkceTokens(): void {
  clearSpotifyPkcePending();
  activeClientId = null;
  accessToken = null;
  refreshToken = null;
  expiresAtMs = 0;
}

export async function buildSpotifyPkceAuthUrl(rawClientId: string): Promise<string> {
  const clientId = rawClientId.trim();
  if (!clientId) {
    throw new Error('Enter your Spotify Client ID first.');
  }
  if (!/^[a-zA-Z0-9]{16,64}$/.test(clientId)) {
    throw new Error('That Spotify Client ID format does not look valid.');
  }
  if (!isSpotifyPkceSupported()) {
    throw new Error('This browser does not support secure PKCE login. Try the Spotify Embed option below.');
  }

  const state = randomBase64Url(24);
  const verifier = randomBase64Url(48);
  const challenge = await computeS256Challenge(verifier);
  const redirectUri = getSpotifyPkceRedirectUri();

  pendingState = state;
  pendingVerifier = verifier;
  pendingClientId = clientId;
  pendingRedirectUri = redirectUri;

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: SPOTIFY_SCOPES,
    state,
    show_dialog: 'true',
  });

  return `https://accounts.spotify.com/authorize?${params.toString()}`;
}

export async function exchangeSpotifyPkceCode(
  code: string,
  state: string,
): Promise<{ ok: boolean; error?: string }> {
  const expectedState = pendingState;
  const verifier = pendingVerifier;
  const clientId = pendingClientId;
  const redirectUri = pendingRedirectUri;

  // Single-use: immediately clear pending PKCE values
  clearSpotifyPkcePending();

  if (!expectedState || !verifier || !clientId || !redirectUri) {
    return { ok: false, error: 'Spotify sign-in session expired. Please try again.' };
  }
  if (!state || state !== expectedState) {
    return { ok: false, error: 'Spotify state check failed. Please try connecting again.' };
  }

  try {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: verifier,
    });

    const resp = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    const data = (await resp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error_description?: string;
      error?: string;
    };

    if (!resp.ok || !data.access_token) {
      return {
        ok: false,
        error:
          data.error_description ||
          data.error ||
          'Spotify rejected the login token exchange. Double-check your Client ID and Redirect URI.',
      };
    }

    activeClientId = clientId;
    accessToken = data.access_token;
    refreshToken = data.refresh_token || null;
    expiresAtMs = Date.now() + (data.expires_in || 3600) * 1000;
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to complete Spotify sign-in right now.' };
  }
}

async function getValidAccessToken(): Promise<string | null> {
  if (!accessToken || !activeClientId) return null;
  if (Date.now() < expiresAtMs - 30_000) return accessToken;
  if (!refreshToken) {
    clearSpotifyPkceTokens();
    return null;
  }

  try {
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: activeClientId,
    });
    const resp = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!resp.ok) {
      clearSpotifyPkceTokens();
      return null;
    }
    const data = (await resp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) {
      clearSpotifyPkceTokens();
      return null;
    }
    accessToken = data.access_token;
    if (data.refresh_token) refreshToken = data.refresh_token;
    expiresAtMs = Date.now() + (data.expires_in || 3600) * 1000;
    return accessToken;
  } catch {
    return null;
  }
}

export async function fetchSpotifyNowPlayingDirect(): Promise<{
  unauthorized: boolean;
  data: SpotifyNowPlaying | null;
}> {
  const token = await getValidAccessToken();
  if (!token) return { unauthorized: true, data: null };

  try {
    const r = await fetch('https://api.spotify.com/v1/me/player/currently-playing', {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (r.status === 401) {
      clearSpotifyPkceTokens();
      return { unauthorized: true, data: null };
    }
    if (r.status === 204) {
      return { unauthorized: false, data: { isPlaying: false, track: null } };
    }
    if (!r.ok) {
      return { unauthorized: false, data: null };
    }

    const payload = (await r.json()) as {
      is_playing?: boolean;
      progress_ms?: number;
      item?: {
        name?: string;
        duration_ms?: number;
        artists?: Array<{ name?: string }>;
        album?: {
          name?: string;
          images?: Array<{ url?: string }>;
        };
        external_urls?: { spotify?: string };
      } | null;
    };

    const item = payload.item;
    if (!item?.name) {
      return { unauthorized: false, data: { isPlaying: false, track: null } };
    }

    return {
      unauthorized: false,
      data: {
        isPlaying: Boolean(payload.is_playing),
        progressMs: payload.progress_ms ?? 0,
        durationMs: item.duration_ms ?? 0,
        track: {
          name: item.name,
          artist: (item.artists || [])
            .map((a) => a.name)
            .filter(Boolean)
            .join(', '),
          album: item.album?.name || '',
          artUrl: item.album?.images?.[0]?.url || '',
          url: item.external_urls?.spotify || '',
        },
      },
    };
  } catch {
    return { unauthorized: false, data: null };
  }
}

export async function sendSpotifyControlDirect(
  action: 'play' | 'pause' | 'next' | 'previous',
): Promise<boolean> {
  const token = await getValidAccessToken();
  if (!token) return false;

  const map: Record<typeof action, { method: 'PUT' | 'POST'; path: string }> = {
    play: { method: 'PUT', path: 'play' },
    pause: { method: 'PUT', path: 'pause' },
    next: { method: 'POST', path: 'next' },
    previous: { method: 'POST', path: 'previous' },
  };
  const cfg = map[action];
  try {
    const r = await fetch(`https://api.spotify.com/v1/me/player/${cfg.path}`, {
      method: cfg.method,
      headers: { Authorization: `Bearer ${token}` },
    });
    return r.ok || r.status === 204;
  } catch {
    return false;
  }
}
