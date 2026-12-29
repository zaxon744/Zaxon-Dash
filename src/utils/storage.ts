import {
  DEFAULT_LANDSCAPE_LAYOUT,
  DEFAULT_PORTRAIT_LAYOUT,
  DEFAULT_SETTINGS,
  type DashboardSettings,
  type WidgetConfig,
  type WidgetId,
} from '../types/dashboard';

const STORAGE_KEY = 'dayboard_settings_v1';
const ACCESS_KEY_STORAGE_KEY = 'dayboard_access_key_v1';

export function loadAccessKey(): string {
  try {
    return (window.localStorage.getItem(ACCESS_KEY_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveAccessKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (trimmed) {
      window.localStorage.setItem(ACCESS_KEY_STORAGE_KEY, trimmed);
    } else {
      window.localStorage.removeItem(ACCESS_KEY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors on older Safari private browsing
  }
}

function mergeLayout(
  saved: Partial<Record<WidgetId, Partial<WidgetConfig>>> | undefined,
  fallback: Record<WidgetId, WidgetConfig>,
): Record<WidgetId, WidgetConfig> {
  const result = {} as Record<WidgetId, WidgetConfig>;
  (Object.keys(fallback) as WidgetId[]).forEach((id) => {
    result[id] = {
      ...fallback[id],
      ...(saved?.[id] || {}),
      id,
    };
  });
  return result;
}

export function detectLikelyLegacyDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  // Detect older iOS (iOS 9-13 typical on iPad 4 / iPad Mini 2)
  const iosMatch = /OS (\d+)_/.exec(ua);
  if (iosMatch && Number(iosMatch[1]) <= 13) return true;
  if (/iPad/i.test(ua) && (navigator.hardwareConcurrency || 4) <= 2) return true;
  return false;
}

export function loadSettings(): DashboardSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_SETTINGS,
        legacyMode: detectLikelyLegacyDevice(),
      };
    }
    const parsed = JSON.parse(raw) as Partial<DashboardSettings>;
    const savedLoc = parsed.location;
    const isOldDefaultMumbai =
      !savedLoc ||
      (savedLoc.name === 'Mumbai' &&
        Math.abs((savedLoc.latitude ?? 0) - 19.076) < 0.01 &&
        Math.abs((savedLoc.longitude ?? 0) - 72.8777) < 0.01);

    const autoLocation =
      typeof parsed.autoLocation === 'boolean'
        ? parsed.autoLocation
        : isOldDefaultMumbai;

    const location =
      autoLocation && isOldDefaultMumbai
        ? { ...DEFAULT_SETTINGS.location }
        : {
            ...DEFAULT_SETTINGS.location,
            ...(savedLoc || {}),
          };

    const clampInt = (val: unknown, min: number, max: number, fallback: number): number => {
      if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
      return Math.max(min, Math.min(max, Math.round(val)));
    };

    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      weatherDays: clampInt(parsed.weatherDays, 1, 7, DEFAULT_SETTINGS.weatherDays),
      calendarDays: clampInt(parsed.calendarDays, 1, 14, DEFAULT_SETTINGS.calendarDays),
      albumIntervalSec: clampInt(parsed.albumIntervalSec, 10, 1800, DEFAULT_SETTINGS.albumIntervalSec),
      albumFit: parsed.albumFit === 'contain' ? 'contain' : 'cover',
      albumOrder: parsed.albumOrder === 'shuffle' ? 'shuffle' : 'sequential',
      albumMotion: parsed.albumMotion === 'static' ? 'static' : 'drift',
      albumTransition: parsed.albumTransition === 'none' ? 'none' : 'fade',
      albumBackdrop: parsed.albumBackdrop === 'blur' ? 'blur' : 'dark',
      albumBrightness: clampInt(parsed.albumBrightness, 35, 100, DEFAULT_SETTINGS.albumBrightness),
      sleepEnabled: typeof parsed.sleepEnabled === 'boolean' ? parsed.sleepEnabled : DEFAULT_SETTINGS.sleepEnabled,
      sleepStart:
        typeof parsed.sleepStart === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(parsed.sleepStart)
          ? parsed.sleepStart
          : DEFAULT_SETTINGS.sleepStart,
      sleepEnd:
        typeof parsed.sleepEnd === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(parsed.sleepEnd)
          ? parsed.sleepEnd
          : DEFAULT_SETTINGS.sleepEnd,
      sleepBrightness: clampInt(parsed.sleepBrightness, 8, 45, DEFAULT_SETTINGS.sleepBrightness),
      autoLocation,
      location,
      spotifyClientId: typeof parsed.spotifyClientId === 'string' ? parsed.spotifyClientId : '',
      customPhotos: Array.isArray(parsed.customPhotos) ? parsed.customPhotos : [],
      layouts: {
        landscape: mergeLayout(parsed.layouts?.landscape, DEFAULT_LANDSCAPE_LAYOUT),
        portrait: mergeLayout(parsed.layouts?.portrait, DEFAULT_PORTRAIT_LAYOUT),
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: DashboardSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota errors on older Safari private browsing
  }
}

export function extractSpotifyEmbedUrl(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  try {
    // Support spotify:playlist:ID URI format
    const uriMatch = /^spotify:(track|album|playlist|episode|show):([a-zA-Z0-9]+)$/.exec(trimmed);
    if (uriMatch) {
      return `https://open.spotify.com/embed/${uriMatch[1]}/${uriMatch[2]}?utm_source=generator&theme=0`;
    }
    const url = new URL(trimmed);
    if (url.hostname !== 'open.spotify.com') return null;
    const parts = url.pathname.split('/').filter(Boolean);
    // Strip optional intl-xx segment
    const cleanParts = parts[0]?.startsWith('intl-') ? parts.slice(1) : parts;
    if (cleanParts[0] === 'embed' && cleanParts.length >= 3) {
      return `https://open.spotify.com/embed/${cleanParts[1]}/${cleanParts[2]}?utm_source=generator&theme=0`;
    }
    const kind = cleanParts[0];
    const id = cleanParts[1];
    if (['track', 'album', 'playlist', 'episode', 'show'].includes(kind || '') && /^[a-zA-Z0-9]+$/.test(id || '')) {
      return `https://open.spotify.com/embed/${kind}/${id}?utm_source=generator&theme=0`;
    }
    return null;
  } catch {
    return null;
  }
}
