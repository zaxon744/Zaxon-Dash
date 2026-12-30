import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Eye,
  EyeOff,
  Minus,
  Move,
  Plus,
  Settings,
} from 'lucide-react';
import { DraggableWidget } from './components/DraggableWidget';
import { SettingsDrawer, type SettingsTab } from './components/SettingsDrawer';
import { SleepOverlay } from './components/SleepOverlay';
import { WallpaperLayer } from './components/WallpaperLayer';
import { CalendarWidget } from './components/widgets/CalendarWidget';
import { ClockWidget } from './components/widgets/ClockWidget';
import { CricketWidget } from './components/widgets/CricketWidget';
import { SpotifyWidget } from './components/widgets/SpotifyWidget';
import { WeatherWidget } from './components/widgets/WeatherWidget';
import {
  clearCachedToken,
  createGooglePhotosPickerSession,
  deleteGooglePhotosPickerSession,
  fetchDrivePhotoBlobUrl,
  fetchGoogleDriveAlbums,
  fetchGoogleDrivePhotoList,
  fetchGooglePhotoBlobUrl,
  fetchGooglePhotosPickerItems,
  fetchTodaysGoogleCalendarEvents,
  formatGoogleAuthError,
  googleSignIn,
  googleSignOut,
  initGoogleAuth,
  MAX_GOOGLE_PHOTOS_PICK,
  pollGooglePhotosPickerSession,
  type GoogleDriveAlbum,
  type PhotosPickerErrorKind,
} from './lib/googleWorkspace';
import {
  clearSpotifyPkceTokens,
  fetchSpotifyNowPlayingDirect,
  hasSpotifyPkceSession,
  sendSpotifyControlDirect,
} from './lib/spotifyPkce';
import {
  WIDGET_LABELS,
  type AlbumFetchStatus,
  type CalendarEventItem,
  type CalendarFeedStatus,
  type CustomPhoto,
  type DashboardSettings,
  type LiveCricketMatch,
  type SpotifyNowPlaying,
  type WeatherData,
  type WidgetConfig,
  type WidgetId,
} from './types/dashboard';
import {
  detectCurrentLocation,
  fetchWeatherDirect,
  hasValidLocation,
} from './utils/location';
import { loadAccessKey, loadSettings, saveAccessKey, saveSettings } from './utils/storage';

interface PersonalStatus {
  personalMode: boolean;
  authRequired: boolean;
  authorized: boolean;
  calendar: boolean;
  spotify: boolean;
  drive: boolean;
  photosSource?: 'google-photos' | 'google-drive' | null;
}

function readInitialAccessKey(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = (params.get('key') || '').trim();
    if (fromUrl) {
      saveAccessKey(fromUrl);
      params.delete('key');
      const qs = params.toString();
      const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', nextUrl);
      return fromUrl;
    }
  } catch {
    // Fallback to stored key on restricted browsers
  }
  return loadAccessKey();
}

function detectViewportOrientation(): 'landscape' | 'portrait' {
  if (typeof window === 'undefined') return 'landscape';
  return window.innerWidth >= window.innerHeight ? 'landscape' : 'portrait';
}

function parseHhMmToMinutes(value: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function isWithinSleepSchedule(
  now: Date,
  startStr: string,
  endStr: string,
  timezone?: string,
): boolean {
  const startMin = parseHhMmToMinutes(startStr);
  const endMin = parseHhMmToMinutes(endStr);
  if (startMin === null || endMin === null || startMin === endMin) return false;

  let currentMin: number;
  try {
    if (timezone) {
      const parts = new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: timezone,
      }).formatToParts(now);
      const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? now.getHours());
      const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? now.getMinutes());
      currentMin = (hh % 24) * 60 + mm;
    } else {
      currentMin = now.getHours() * 60 + now.getMinutes();
    }
  } catch {
    currentMin = now.getHours() * 60 + now.getMinutes();
  }

  // Overnight window (e.g. 23:00 -> 06:30)
  if (startMin > endMin) {
    return currentMin >= startMin || currentMin < endMin;
  }
  // Same-day window (e.g. 13:00 -> 15:00)
  return currentMin >= startMin && currentMin < endMin;
}

export default function App() {
  const [settings, setSettings] = useState<DashboardSettings>(() => loadSettings());
  const [viewportOri, setViewportOri] = useState<'landscape' | 'portrait'>(() =>
    detectViewportOrientation(),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [editMode, setEditMode] = useState(false);
  const [selectedWidget, setSelectedWidget] = useState<WidgetId>('clock');
  const [sleepPreview, setSleepPreview] = useState(false);
  const [sleepWakeUntil, setSleepWakeUntil] = useState(0);
  const [sleepNow, setSleepNow] = useState(() => new Date());

  // Google Workspace Auth & Data (access token strictly in-memory)
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [rememberedGoogleEmail, setRememberedGoogleEmail] = useState<string | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [googleNotice, setGoogleNotice] = useState<string | null>(null);

  const [driveAlbums, setDriveAlbums] = useState<GoogleDriveAlbum[]>([]);
  const [drivePhotos, setDrivePhotos] = useState<CustomPhoto[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const driveBlobUrlsRef = useRef<string[]>([]);

  const [googlePhotos, setGooglePhotos] = useState<CustomPhoto[]>([]);
  const [googlePhotosPicking, setGooglePhotosPicking] = useState(false);
  const [googlePhotosNotice, setGooglePhotosNotice] = useState<string | null>(null);
  const [googlePhotosErrorKind, setGooglePhotosErrorKind] = useState<PhotosPickerErrorKind | null>(null);
  const googlePhotosBlobUrlsRef = useRef<string[]>([]);
  const photosPollRef = useRef<number | null>(null);
  const activePhotosSessionRef = useRef<string | null>(null);
  const photosLoadingRef = useRef(false);
  const photosDownloadGenRef = useRef(0);

  // Live data states
  const [locating, setLocating] = useState(false);
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  const [calendarEvents, setCalendarEvents] = useState<CalendarEventItem[]>([]);
  const [calendarFallbackDate, setCalendarFallbackDate] = useState<string | undefined>(undefined);
  const [calendarFeedStatuses, setCalendarFeedStatuses] = useState<CalendarFeedStatus[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarError, setCalendarError] = useState<string | null>(null);

  const [cricketMatches, setCricketMatches] = useState<LiveCricketMatch[]>([]);

  const [personalAccessKey, setPersonalAccessKey] = useState<string>(() => readInitialAccessKey());
  const [personalStatus, setPersonalStatus] = useState<PersonalStatus | null>(null);
  const [personalDrivePhotos, setPersonalDrivePhotos] = useState<CustomPhoto[]>([]);
  const [albumFetchStatuses, setAlbumFetchStatuses] = useState<AlbumFetchStatus[]>([]);
  const [personalDriveLoading, setPersonalDriveLoading] = useState(false);

  const [serverSpotifyAvailable, setServerSpotifyAvailable] = useState(false);
  const [spotifyConfigured, setSpotifyConfigured] = useState(false);
  const [spotifyMode, setSpotifyMode] = useState<'none' | 'server' | 'pkce' | 'personal'>('none');
  const [nowPlaying, setNowPlaying] = useState<SpotifyNowPlaying | null>(null);
  const spotifyConnected = spotifyMode !== 'none';

  const activeOrientation: 'landscape' | 'portrait' =
    settings.orientationMode === 'auto' ? viewportOri : settings.orientationMode;
  const activeLayout = settings.layouts[activeOrientation];

  const revokeDriveBlobs = useCallback(() => {
    driveBlobUrlsRef.current.forEach((url) => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore already-revoked object URLs
      }
    });
    driveBlobUrlsRef.current = [];
  }, []);

  const revokeGooglePhotoBlobs = useCallback(() => {
    googlePhotosBlobUrlsRef.current.forEach((url) => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore already-revoked object URLs
      }
    });
    googlePhotosBlobUrlsRef.current = [];
  }, []);

  const stopPhotosPolling = useCallback(() => {
    if (photosPollRef.current !== null) {
      window.clearInterval(photosPollRef.current);
      photosPollRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopPhotosPolling();
      revokeDriveBlobs();
      revokeGooglePhotoBlobs();
    };
  }, [stopPhotosPolling, revokeDriveBlobs, revokeGooglePhotoBlobs]);

  // Listen for Firebase Google Auth changes
  useEffect(() => {
    return initGoogleAuth(
      (signedInUser, accessToken) => {
        setGoogleUser(signedInUser);
        setGoogleToken(accessToken);
      },
      () => {
        photosDownloadGenRef.current += 1;
        stopPhotosPolling();
        setGoogleUser(null);
        setGoogleToken(null);
        setDriveAlbums([]);
        revokeDriveBlobs();
        setDrivePhotos([]);
        revokeGooglePhotoBlobs();
        setGooglePhotos([]);
        setGooglePhotosPicking(false);
      },
      (remembered) => {
        setRememberedGoogleEmail(remembered?.email || null);
      },
    );
  }, [stopPhotosPolling, revokeDriveBlobs, revokeGooglePhotoBlobs]);

  const handleGoogleSignIn = useCallback(async () => {
    setGoogleSigningIn(true);
    setGoogleNotice(null);
    setGooglePhotosNotice(null);
    setGooglePhotosErrorKind(null);
    try {
      const { user, accessToken } = await googleSignIn(
        rememberedGoogleEmail ? { loginHint: rememberedGoogleEmail } : undefined,
      );
      setGoogleUser(user);
      setGoogleToken(accessToken);
      setRememberedGoogleEmail(user.email || null);
      setGoogleNotice('Connected to Google Calendar, Photos & Drive.');
    } catch (err) {
      console.error('Google Sign-In error:', err);
      setGoogleNotice(formatGoogleAuthError(err));
    } finally {
      setGoogleSigningIn(false);
    }
  }, [rememberedGoogleEmail]);

  const handleGoogleReconsent = useCallback(async () => {
    setGoogleSigningIn(true);
    setGoogleNotice(null);
    setGooglePhotosNotice(null);
    setGooglePhotosErrorKind(null);
    try {
      const { user, accessToken } = await googleSignIn({
        forceConsent: true,
        loginHint: rememberedGoogleEmail || undefined,
      });
      setGoogleUser(user);
      setGoogleToken(accessToken);
      setRememberedGoogleEmail(user.email || null);
      setGoogleNotice('Updated Google permissions.');
      setGooglePhotosNotice('Permissions updated. Click "Pick from Google Photos" again.');
    } catch (err) {
      console.error('Google Reconsent error:', err);
      const msg = formatGoogleAuthError(err);
      setGoogleNotice(msg);
      setGooglePhotosNotice(msg);
      setGooglePhotosErrorKind('other');
    } finally {
      setGoogleSigningIn(false);
    }
  }, [rememberedGoogleEmail]);

  const handleGoogleSignOut = useCallback(async () => {
    photosDownloadGenRef.current += 1;
    stopPhotosPolling();
    await googleSignOut();
    setGoogleUser(null);
    setRememberedGoogleEmail(null);
    setGoogleToken(null);
    setDriveAlbums([]);
    revokeDriveBlobs();
    setDrivePhotos([]);
    revokeGooglePhotoBlobs();
    setGooglePhotos([]);
    setGooglePhotosPicking(false);
    setGooglePhotosNotice(null);
    setGooglePhotosErrorKind(null);
    setCalendarEvents([]);
    setCalendarError(null);
    setGoogleNotice('Signed out of Google.');
  }, [stopPhotosPolling, revokeDriveBlobs, revokeGooglePhotoBlobs]);

  const handleClearGooglePhotos = useCallback(() => {
    photosDownloadGenRef.current += 1;
    stopPhotosPolling();
    revokeGooglePhotoBlobs();
    setGooglePhotos([]);
    setGooglePhotosErrorKind(null);
    setGooglePhotosNotice('Google Photos selection cleared.');
  }, [stopPhotosPolling, revokeGooglePhotoBlobs]);

  const handleCancelGooglePhotosPick = useCallback(() => {
    photosDownloadGenRef.current += 1;
    stopPhotosPolling();
    const sid = activePhotosSessionRef.current;
    activePhotosSessionRef.current = null;
    photosLoadingRef.current = false;
    setGooglePhotosPicking(false);
    setGooglePhotosErrorKind(null);
    setGooglePhotosNotice('Selection cancelled.');
    if (sid && googleToken) {
      deleteGooglePhotosPickerSession(googleToken, sid);
    }
  }, [googleToken, stopPhotosPolling]);

  const handlePickGooglePhotos = useCallback(async () => {
    if (!googleToken) return;
    stopPhotosPolling();
    if (activePhotosSessionRef.current) {
      deleteGooglePhotosPickerSession(googleToken, activePhotosSessionRef.current);
      activePhotosSessionRef.current = null;
    }
    photosLoadingRef.current = false;
    setGooglePhotosPicking(true);
    setGooglePhotosErrorKind(null);
    setGooglePhotosNotice('Opening Google Photos Picker…');

    // Open popup synchronously during click gesture so iPad Safari does not block it
    const popup = window.open('about:blank', 'google_photos_picker', 'width=900,height=720');
    if (!popup) {
      setGooglePhotosPicking(false);
      setGooglePhotosErrorKind('other');
      setGooglePhotosNotice('Pop-up was blocked. Please allow pop-ups for this site and try again.');
      return;
    }

    const created = await createGooglePhotosPickerSession(googleToken, MAX_GOOGLE_PHOTOS_PICK);
    if (created.unauthorized) {
      popup.close();
      const msg = created.error || 'Please sign in again to grant Google Photos access.';
      setGoogleToken(null);
      setGoogleUser(null);
      setGooglePhotosPicking(false);
      setGoogleNotice(msg);
      setGooglePhotosNotice(msg);
      setGooglePhotosErrorKind('unauthorized');
      return;
    }
    if (!created.session) {
      popup.close();
      setGooglePhotosPicking(false);
      setGooglePhotosErrorKind(created.errorKind || 'other');
      setGooglePhotosNotice(created.error || 'Could not open Google Photos Picker.');
      return;
    }

    const sessionId = created.session.id;
    activePhotosSessionRef.current = sessionId;

    const basePickerUri = created.session.pickerUri.replace(/\/+$/, '');
    const pickerUrl = basePickerUri.includes('?') ? basePickerUri : `${basePickerUri}/autoclose`;
    popup.location.href = pickerUrl;

    setGooglePhotosNotice(
      `Select up to ${MAX_GOOGLE_PHOTOS_PICK} photos in the Google Photos window and click Done.`,
    );

    const loadPickedItems = async () => {
      if (photosLoadingRef.current) return;
      photosLoadingRef.current = true;
      stopPhotosPolling();
      setGooglePhotosNotice('Loading selected photos…');

      const itemsRes = await fetchGooglePhotosPickerItems(
        googleToken,
        sessionId,
        MAX_GOOGLE_PHOTOS_PICK,
      );
      if (itemsRes.unauthorized) {
        activePhotosSessionRef.current = null;
        photosLoadingRef.current = false;
        const msg = itemsRes.error || 'Session expired. Please sign in again.';
        setGoogleToken(null);
        setGoogleUser(null);
        setGooglePhotosPicking(false);
        setGoogleNotice(msg);
        setGooglePhotosNotice(msg);
        setGooglePhotosErrorKind('unauthorized');
        return;
      }
      if (itemsRes.error) {
        activePhotosSessionRef.current = null;
        photosLoadingRef.current = false;
        setGooglePhotosPicking(false);
        setGooglePhotosErrorKind('other');
        setGooglePhotosNotice(itemsRes.error);
        return;
      }
      if (itemsRes.items.length === 0) {
        activePhotosSessionRef.current = null;
        photosLoadingRef.current = false;
        setGooglePhotosPicking(false);
        setGooglePhotosNotice('No photos were selected.');
        deleteGooglePhotosPickerSession(googleToken, sessionId);
        return;
      }

      const myGen = ++photosDownloadGenRef.current;
      const items = itemsRes.items.slice(0, MAX_GOOGLE_PHOTOS_PICK);
      const loaded: CustomPhoto[] = [];
      const newUrls: string[] = [];
      const compact = settings.legacyMode;

      revokeGooglePhotoBlobs();
      googlePhotosBlobUrlsRef.current = newUrls;

      // Download the first 3 immediately so the slideshow starts right away
      const initialCount = Math.min(3, items.length);
      for (let i = 0; i < initialCount; i++) {
        if (photosDownloadGenRef.current !== myGen) return;
        const item = items[i];
        const blobUrl = await fetchGooglePhotoBlobUrl(googleToken, item.baseUrl, compact);
        if (photosDownloadGenRef.current !== myGen) {
          if (blobUrl) URL.revokeObjectURL(blobUrl);
          return;
        }
        if (blobUrl) {
          newUrls.push(blobUrl);
          loaded.push({ id: item.id, name: item.name, url: blobUrl });
        }
      }

      activePhotosSessionRef.current = null;
      photosLoadingRef.current = false;
      setGooglePhotosPicking(false);

      if (loaded.length > 0) {
        setGooglePhotos([...loaded]);
        setGooglePhotosErrorKind(null);
        setSettings((prev) => {
          const next = { ...prev, wallpaperId: 'google-photos' as const };
          saveSettings(next);
          return next;
        });
        if (items.length > initialCount) {
          setGooglePhotosNotice(
            `Showing ${loaded.length} of ${items.length} photos (loading remaining in background)…`,
          );
        } else {
          setGooglePhotosNotice(
            `Loaded ${loaded.length} ${loaded.length === 1 ? 'photo' : 'photos'} from Google Photos.`,
          );
        }
      }

      // Download remaining photos gently in background (2 concurrent) so older iPads stay smooth
      if (items.length > initialCount) {
        let nextIndex = initialCount;
        const worker = async () => {
          while (nextIndex < items.length) {
            if (photosDownloadGenRef.current !== myGen) return;
            const idx = nextIndex++;
            const item = items[idx];
            const blobUrl = await fetchGooglePhotoBlobUrl(googleToken, item.baseUrl, compact);
            if (photosDownloadGenRef.current !== myGen) {
              if (blobUrl) URL.revokeObjectURL(blobUrl);
              return;
            }
            if (blobUrl) {
              newUrls.push(blobUrl);
              loaded.push({ id: item.id, name: item.name, url: blobUrl });
              if (loaded.length % 5 === 0 || loaded.length === items.length) {
                setGooglePhotos([...loaded]);
                setGooglePhotosNotice(
                  `Loading ${loaded.length} of ${items.length} photos from Google Photos…`,
                );
              }
            }
          }
        };
        await Promise.all([worker(), worker()]);
      }

      if (photosDownloadGenRef.current !== myGen) return;
      deleteGooglePhotosPickerSession(googleToken, sessionId);

      if (loaded.length > 0) {
        setGooglePhotos([...loaded]);
        setGooglePhotosErrorKind(null);
        setGooglePhotosNotice(
          `Loaded ${loaded.length} ${loaded.length === 1 ? 'photo' : 'photos'} from Google Photos.`,
        );
      } else {
        setGooglePhotosErrorKind('other');
        setGooglePhotosNotice('Could not download the selected photos. Please try again.');
      }
    };

    const pollIntervalMs = Math.min(10000, Math.max(3000, created.session.pollIntervalMs ?? 4000));
    const timeoutMs = Math.min(30 * 60 * 1000, Math.max(5 * 60 * 1000, created.session.timeoutMs ?? 15 * 60 * 1000));
    const startedAt = Date.now();
    let pollInFlight = false;

    // Do NOT delete the session based on popup.closed — Google Photos sends COOP headers
    // that can cause popup.closed to falsely report true while the picker is still open.
    photosPollRef.current = window.setInterval(async () => {
      if (pollInFlight || photosLoadingRef.current) return;
      if (activePhotosSessionRef.current !== sessionId) {
        stopPhotosPolling();
        return;
      }
      if (Date.now() - startedAt > timeoutMs) {
        stopPhotosPolling();
        activePhotosSessionRef.current = null;
        setGooglePhotosPicking(false);
        setGooglePhotosErrorKind('other');
        setGooglePhotosNotice('Picker session timed out. Click "Pick from Google Photos" to try again.');
        deleteGooglePhotosPickerSession(googleToken, sessionId);
        return;
      }
      pollInFlight = true;
      try {
        const status = await pollGooglePhotosPickerSession(googleToken, sessionId);
        if (activePhotosSessionRef.current !== sessionId) return;
        if (status.unauthorized) {
          stopPhotosPolling();
          activePhotosSessionRef.current = null;
          const msg = 'Google session expired. Please sign in again.';
          setGoogleToken(null);
          setGoogleUser(null);
          setGooglePhotosPicking(false);
          setGoogleNotice(msg);
          setGooglePhotosNotice(msg);
          setGooglePhotosErrorKind('unauthorized');
          return;
        }
        if (status.mediaItemsSet) {
          await loadPickedItems();
        }
      } finally {
        pollInFlight = false;
      }
    }, pollIntervalMs);
  }, [googleToken, settings.legacyMode, stopPhotosPolling, revokeGooglePhotoBlobs]);

  // Persist settings cleanly
  const updateSettings = useCallback((next: DashboardSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const updateWidget = useCallback(
    (id: WidgetId, patch: Partial<WidgetConfig>) => {
      setSettings((prev) => {
        const ori: 'landscape' | 'portrait' =
          prev.orientationMode === 'auto' ? detectViewportOrientation() : prev.orientationMode;
        const next: DashboardSettings = {
          ...prev,
          layouts: {
            ...prev.layouts,
            [ori]: {
              ...prev.layouts[ori],
              [id]: {
                ...prev.layouts[ori][id],
                ...patch,
                id,
              },
            },
          },
        };
        saveSettings(next);
        return next;
      });
    },
    [],
  );

  // Track viewport orientation changes (works on iPad rotation)
  useEffect(() => {
    const onResize = () => setViewportOri(detectViewportOrientation());
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  // Periodic check for Sleep Schedule transitions
  useEffect(() => {
    const timer = window.setInterval(() => setSleepNow(new Date()), 15 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Auto-detect current location on boot when autoLocation is enabled
  const runAutoLocation = useCallback(async () => {
    setLocating(true);
    setWeatherError(null);
    try {
      const detected = await detectCurrentLocation();
      if (detected) {
        setSettings((prev) => {
          const next: DashboardSettings = {
            ...prev,
            autoLocation: true,
            location: detected,
          };
          saveSettings(next);
          return next;
        });
      } else {
        setWeatherError('Could not detect location. Search a city in Settings.');
      }
    } catch {
      setWeatherError('Could not detect location. Search a city in Settings.');
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    if (settings.autoLocation) {
      runAutoLocation();
    }
    // Only auto-run on initial mount or when autoLocation is toggled back on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.autoLocation]);

  // Fetch Weather directly from Open-Meteo (works on both Netlify and AI Studio)
  const fetchWeather = useCallback(async () => {
    if (!hasValidLocation(settings.location)) return;
    setWeatherLoading(true);
    setWeatherError(null);
    try {
      const data = await fetchWeatherDirect(
        settings.location.latitude,
        settings.location.longitude,
        settings.tempUnit,
        settings.weatherDays,
      );
      setWeather(data);
    } catch {
      setWeatherError('Could not load weather');
    } finally {
      setWeatherLoading(false);
    }
  }, [settings.location, settings.tempUnit, settings.weatherDays]);

  useEffect(() => {
    fetchWeather();
    const timer = window.setInterval(fetchWeather, 15 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [fetchWeather]);

  // Check Personal Auto-Sync status (Netlify Functions / Express server env vars)
  const refreshPersonalStatus = useCallback(async (overrideKey?: string) => {
    const keyToUse = overrideKey !== undefined ? overrideKey : personalAccessKey;
    try {
      const headers: Record<string, string> = {};
      if (keyToUse) headers['x-dayboard-key'] = keyToUse;
      const r = await fetch('/api/personal/status', { headers });
      const contentType = r.headers.get('content-type') || '';
      if (!r.ok || !contentType.includes('application/json')) {
        setPersonalStatus(null);
        return;
      }
      const data = (await r.json()) as PersonalStatus;
      setPersonalStatus(data);
    } catch {
      setPersonalStatus(null);
    }
  }, [personalAccessKey]);

  useEffect(() => {
    refreshPersonalStatus();
  }, [refreshPersonalStatus]);

  const handleSaveAccessKey = useCallback(
    (nextKey: string) => {
      const trimmed = nextKey.trim();
      saveAccessKey(trimmed);
      setPersonalAccessKey(trimmed);
      refreshPersonalStatus(trimmed);
    },
    [refreshPersonalStatus],
  );

  // Load personal Google Photos / Drive folder photos merged with extra shared album links
  const canFetchPersonalPhotos = Boolean(
    (personalStatus?.drive && personalStatus.authorized) ||
      (personalStatus?.authorized !== false && settings.googlePhotosAlbumUrls.length > 0),
  );

  const loadPersonalDrivePhotos = useCallback(async () => {
    if (!canFetchPersonalPhotos) {
      setPersonalDrivePhotos([]);
      setAlbumFetchStatuses([]);
      return;
    }
    setPersonalDriveLoading(true);
    try {
      const headers: Record<string, string> = {};
      if (personalAccessKey) headers['x-dayboard-key'] = personalAccessKey;
      const extraAlbums = settings.googlePhotosAlbumUrls;
      const r =
        extraAlbums.length > 0
          ? await fetch('/api/personal/drive/photos', {
              method: 'POST',
              headers: { ...headers, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                albumUrls: extraAlbums.map((a) => ({ label: a.label, url: a.url })),
              }),
            })
          : await fetch('/api/personal/drive/photos', { headers });
      const contentType = r.headers.get('content-type') || '';
      if (!r.ok || !contentType.includes('application/json')) {
        return;
      }
      const data = (await r.json()) as {
        photos?: CustomPhoto[];
        albums?: AlbumFetchStatus[];
      };
      if (Array.isArray(data.photos)) {
        setPersonalDrivePhotos(data.photos);
      }
      if (Array.isArray(data.albums)) {
        setAlbumFetchStatuses(data.albums);
      }
    } catch {
      // Keep previously loaded photos on transient network blip
    } finally {
      setPersonalDriveLoading(false);
    }
  }, [canFetchPersonalPhotos, personalAccessKey, settings.googlePhotosAlbumUrls]);

  useEffect(() => {
    if (canFetchPersonalPhotos) {
      loadPersonalDrivePhotos();
      const timer = window.setInterval(loadPersonalDrivePhotos, 30 * 60 * 1000);
      return () => window.clearInterval(timer);
    }
    setPersonalDrivePhotos([]);
    setAlbumFetchStatuses([]);
  }, [canFetchPersonalPhotos, loadPersonalDrivePhotos]);

  // Fetch Calendar (Personal Auto-Sync + extra iCal links, Google API when signed in, else single iCal link)
  const usePersonalCalendarEndpoint = Boolean(
    (personalStatus?.calendar && personalStatus.authorized) ||
      (personalStatus?.authorized !== false && settings.extraCalendars.length > 0),
  );

  const fetchCalendar = useCallback(async () => {
    if (usePersonalCalendarEndpoint) {
      setCalendarLoading(true);
      setCalendarError(null);
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (personalAccessKey) headers['x-dayboard-key'] = personalAccessKey;
        const tzOffset = new Date().getTimezoneOffset();
        const r = await fetch('/api/personal/calendar', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            days: settings.calendarDays,
            tzOffset,
            lookahead: 30,
            extraCalendars: settings.extraCalendars.map((c) => ({
              label: c.label,
              url: c.url,
            })),
          }),
        });
        const contentType = r.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          setCalendarError('Could not reach personal calendar endpoint.');
          return;
        }
        const data = (await r.json()) as {
          events?: CalendarEventItem[];
          fallbackDate?: string;
          feeds?: CalendarFeedStatus[];
          error?: string;
        };
        if (!r.ok) {
          setCalendarError(data.error || 'Could not load calendar');
          return;
        }
        setCalendarEvents(Array.isArray(data.events) ? data.events : []);
        setCalendarFallbackDate(typeof data.fallbackDate === 'string' ? data.fallbackDate : undefined);
        setCalendarFeedStatuses(Array.isArray(data.feeds) ? data.feeds : []);
      } catch {
        setCalendarError('Could not reach personal calendar');
      } finally {
        setCalendarLoading(false);
      }
      return;
    }

    if (googleToken) {
      setCalendarLoading(true);
      setCalendarError(null);
      const res = await fetchTodaysGoogleCalendarEvents(googleToken, settings.calendarDays, 30);
      setCalendarLoading(false);
      if (res.unauthorized) {
        setGoogleToken(null);
        setGoogleUser(null);
        setCalendarError(res.error || 'Session expired. Please sign in again.');
        return;
      }
      if (res.error) {
        setCalendarError(res.error);
        return;
      }
      setCalendarEvents(res.events);
      setCalendarFallbackDate(res.fallbackDate);
      setCalendarFeedStatuses([]);
      return;
    }

    const url = settings.googleCalendarIcalUrl.trim();
    if (!url) {
      setCalendarEvents([]);
      setCalendarFallbackDate(undefined);
      setCalendarFeedStatuses([]);
      setCalendarError(null);
      return;
    }
    setCalendarLoading(true);
    setCalendarError(null);
    try {
      const r = await fetch('/api/calendar/ical', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          tzOffsetMinutes: new Date().getTimezoneOffset(),
          days: settings.calendarDays,
        }),
      });
      const contentType = r.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setCalendarError('iCal proxy is unavailable on static hosting. Please use Sign in with Google.');
        return;
      }
      const data = (await r.json()) as {
        events?: CalendarEventItem[];
        fallbackDate?: string;
        error?: string;
      };
      if (!r.ok) {
        setCalendarError(data.error || 'Could not load calendar');
        return;
      }
      setCalendarEvents(Array.isArray(data.events) ? data.events : []);
      setCalendarFallbackDate(typeof data.fallbackDate === 'string' ? data.fallbackDate : undefined);
      setCalendarFeedStatuses([]);
    } catch {
      setCalendarError('Could not reach calendar feed');
    } finally {
      setCalendarLoading(false);
    }
  }, [
    usePersonalCalendarEndpoint,
    personalAccessKey,
    googleToken,
    settings.googleCalendarIcalUrl,
    settings.extraCalendars,
    settings.calendarDays,
  ]);

  useEffect(() => {
    fetchCalendar();
    const timer = window.setInterval(fetchCalendar, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [fetchCalendar]);

  // Load Google Drive albums when signed in
  const loadDriveAlbums = useCallback(async () => {
    if (!googleToken) return;
    const res = await fetchGoogleDriveAlbums(googleToken);
    if (res.unauthorized) {
      clearCachedToken();
      setGoogleToken(null);
      setGoogleUser(null);
      return;
    }
    setDriveAlbums(res.albums);
  }, [googleToken]);

  useEffect(() => {
    if (googleToken) {
      loadDriveAlbums();
    }
  }, [googleToken, loadDriveAlbums]);

  // Load rotating Google Drive photo blobs for selected album
  useEffect(() => {
    if (!googleToken || settings.wallpaperId !== 'google-album') {
      return;
    }
    let cancelled = false;
    const loadPhotos = async () => {
      setDriveLoading(true);
      const listRes = await fetchGoogleDrivePhotoList(googleToken, settings.googleDriveAlbumId);
      if (cancelled) return;
      if (listRes.unauthorized) {
        setGoogleToken(null);
        setGoogleUser(null);
        setDriveLoading(false);
        return;
      }
      const loaded: CustomPhoto[] = [];
      const newUrls: string[] = [];
      // Cap at 12 photos for smooth memory usage on older iPads
      for (const file of listRes.photos.slice(0, 12)) {
        if (cancelled) break;
        const blobUrl = await fetchDrivePhotoBlobUrl(googleToken, file.id);
        if (blobUrl) {
          newUrls.push(blobUrl);
          loaded.push({ id: file.id, name: file.name, url: blobUrl });
        }
      }
      if (cancelled) {
        newUrls.forEach((u) => URL.revokeObjectURL(u));
        return;
      }
      revokeDriveBlobs();
      driveBlobUrlsRef.current = newUrls;
      setDrivePhotos(loaded);
      setDriveLoading(false);
    };
    loadPhotos();
    return () => {
      cancelled = true;
    };
  }, [googleToken, settings.wallpaperId, settings.googleDriveAlbumId, revokeDriveBlobs]);

  // Poll live India Men's Senior National Team & IPL cricket scores (blank otherwise)
  const fetchCricket = useCallback(async () => {
    try {
      const r = await fetch('/api/cricket/live');
      const contentType = r.headers.get('content-type') || '';
      if (!r.ok || !contentType.includes('application/json')) {
        setCricketMatches([]);
        return;
      }
      const data = (await r.json()) as { active?: boolean; matches?: LiveCricketMatch[] };
      setCricketMatches(data.active && Array.isArray(data.matches) ? data.matches : []);
    } catch {
      setCricketMatches([]);
    }
  }, []);

  useEffect(() => {
    fetchCricket();
    const timer = window.setInterval(fetchCricket, 60 * 1000);
    return () => window.clearInterval(timer);
  }, [fetchCricket]);

  // Spotify status & live playback polling (Personal Auto-Sync, Express OAuth, or static PKCE)
  const refreshSpotifyStatus = useCallback(async () => {
    if (personalStatus?.spotify && personalStatus.authorized) {
      setSpotifyMode('personal');
      return;
    }
    if (hasSpotifyPkceSession()) {
      setSpotifyMode('pkce');
    }
    try {
      const r = await fetch('/api/spotify/status', { credentials: 'include' });
      const contentType = r.headers.get('content-type') || '';
      if (!r.ok || !contentType.includes('application/json')) {
        setServerSpotifyAvailable(false);
        setSpotifyConfigured(false);
        if (!hasSpotifyPkceSession()) {
          setSpotifyMode('none');
          setNowPlaying(null);
        }
        return;
      }
      setServerSpotifyAvailable(true);
      const data = (await r.json()) as { configured?: boolean; connected?: boolean };
      setSpotifyConfigured(Boolean(data.configured));
      if (data.connected) {
        setSpotifyMode('server');
      } else if (hasSpotifyPkceSession()) {
        setSpotifyMode('pkce');
      } else {
        setSpotifyMode('none');
        setNowPlaying(null);
      }
    } catch {
      setServerSpotifyAvailable(false);
      setSpotifyConfigured(false);
      if (!hasSpotifyPkceSession()) {
        setSpotifyMode('none');
        setNowPlaying(null);
      }
    }
  }, [personalStatus]);

  useEffect(() => {
    refreshSpotifyStatus();
  }, [refreshSpotifyStatus]);

  useEffect(() => {
    if (spotifyMode === 'none') return;
    const poll = async () => {
      if (spotifyMode === 'personal') {
        try {
          const headers: Record<string, string> = {};
          if (personalAccessKey) headers['x-dayboard-key'] = personalAccessKey;
          const r = await fetch('/api/personal/spotify/now-playing', { headers });
          if (r.status === 401) {
            setNowPlaying(null);
            return;
          }
          const contentType = r.headers.get('content-type') || '';
          if (r.ok && contentType.includes('application/json')) {
            setNowPlaying((await r.json()) as SpotifyNowPlaying);
          }
        } catch {
          // Ignore transient poll errors
        }
        return;
      }
      if (spotifyMode === 'pkce') {
        const res = await fetchSpotifyNowPlayingDirect();
        if (res.unauthorized) {
          setSpotifyMode('none');
          setNowPlaying(null);
          return;
        }
        if (res.data) setNowPlaying(res.data);
        return;
      }
      try {
        const r = await fetch('/api/spotify/now-playing', { credentials: 'include' });
        if (r.status === 401) {
          setSpotifyMode('none');
          setNowPlaying(null);
          return;
        }
        const contentType = r.headers.get('content-type') || '';
        if (r.ok && contentType.includes('application/json')) {
          const data = (await r.json()) as SpotifyNowPlaying;
          setNowPlaying(data);
        }
      } catch {
        // Ignore transient poll errors
      }
    };
    poll();
    const timer = window.setInterval(poll, 12 * 1000);
    return () => window.clearInterval(timer);
  }, [spotifyMode, personalAccessKey]);

  const handleSpotifyControl = async (action: 'play' | 'pause' | 'next' | 'previous') => {
    if (spotifyMode === 'personal') {
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (personalAccessKey) headers['x-dayboard-key'] = personalAccessKey;
        await fetch('/api/personal/spotify/control', {
          method: 'POST',
          headers,
          body: JSON.stringify({ action }),
        });
        window.setTimeout(async () => {
          const pollHeaders: Record<string, string> = {};
          if (personalAccessKey) pollHeaders['x-dayboard-key'] = personalAccessKey;
          const r = await fetch('/api/personal/spotify/now-playing', { headers: pollHeaders });
          const contentType = r.headers.get('content-type') || '';
          if (r.ok && contentType.includes('application/json')) {
            setNowPlaying((await r.json()) as SpotifyNowPlaying);
          }
        }, 450);
      } catch {
        // Ignore control errors
      }
      return;
    }
    if (spotifyMode === 'pkce') {
      await sendSpotifyControlDirect(action);
      window.setTimeout(async () => {
        const res = await fetchSpotifyNowPlayingDirect();
        if (res.data) setNowPlaying(res.data);
      }, 450);
      return;
    }
    try {
      await fetch('/api/spotify/control', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      window.setTimeout(async () => {
        const r = await fetch('/api/spotify/now-playing', { credentials: 'include' });
        const contentType = r.headers.get('content-type') || '';
        if (r.ok && contentType.includes('application/json')) {
          setNowPlaying((await r.json()) as SpotifyNowPlaying);
        }
      }, 450);
    } catch {
      // Ignore control errors
    }
  };

  const handleSpotifyPkceConnected = useCallback(() => {
    setSpotifyMode('pkce');
  }, []);

  const handleSpotifyPkceDisconnected = useCallback(() => {
    clearSpotifyPkceTokens();
    setSpotifyMode('none');
    setNowPlaying(null);
  }, []);

  const openConnections = () => {
    setSettingsTab('connections');
    setSettingsOpen(true);
  };

  const openSettings = (tab: SettingsTab = 'general') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  const selectedCfg = activeLayout[selectedWidget];
  const personalCalendarActive = Boolean(personalStatus?.calendar && personalStatus.authorized);
  const personalAccessKeyRequired = Boolean(personalStatus?.personalMode && !personalStatus.authorized);
  const activeDrivePhotos = canFetchPersonalPhotos ? personalDrivePhotos : drivePhotos;
  const activeDriveLoading = canFetchPersonalPhotos ? personalDriveLoading : driveLoading;
  const calendarConnected = Boolean(
    usePersonalCalendarEndpoint || googleToken || settings.googleCalendarIcalUrl.trim(),
  );
  const calendarSourceLabel = personalCalendarActive
    ? 'Personal'
    : usePersonalCalendarEndpoint
      ? 'iCal'
      : googleToken
        ? 'Google'
        : settings.googleCalendarIcalUrl.trim()
          ? 'iCal'
          : '';
  const googleUserLabel = googleUser ? googleUser.displayName || googleUser.email || 'Google Account' : null;
  const spotifyPlaying = Boolean(spotifyConnected && nowPlaying?.isPlaying && nowPlaying?.track);
  const activeTimezone = settings.autoLocation ? undefined : settings.location.timezone || undefined;
  const sleepActive =
    sleepPreview ||
    (settings.sleepEnabled &&
      sleepNow.getTime() >= sleepWakeUntil &&
      isWithinSleepSchedule(sleepNow, settings.sleepStart, settings.sleepEnd, activeTimezone));

  return (
    <div
      className={`relative w-screen h-screen overflow-hidden bg-[#07090d] text-white ${
        settings.legacyMode ? '' : 'glass-enabled'
      }`}
    >
      {/* Background Wallpaper Layer */}
      <WallpaperLayer
        wallpaperId={settings.wallpaperId}
        scrimOpacity={settings.scrimOpacity}
        legacyMode={settings.legacyMode}
        matrixSpeed={settings.matrixSpeed}
        customPhotos={settings.customPhotos}
        drivePhotos={activeDrivePhotos}
        googlePhotos={googlePhotos}
        albumIntervalSec={settings.albumIntervalSec}
        albumFit={settings.albumFit}
        albumOrder={settings.albumOrder}
        albumMotion={settings.albumMotion}
        albumTransition={settings.albumTransition}
        albumBackdrop={settings.albumBackdrop}
        albumBrightness={settings.albumBrightness}
      />

      {/* Customizable Freeform Widget Canvas */}
      <main
        className="relative w-full h-full"
        style={{ zIndex: 10 }}
        aria-label="Dayboard Dashboard"
      >
        <DraggableWidget
          config={activeLayout.clock}
          editMode={editMode}
          selected={selectedWidget === 'clock'}
          onSelect={setSelectedWidget}
          onUpdate={updateWidget}
        >
          <ClockWidget
            config={activeLayout.clock}
            globalFontScale={settings.globalFontScale}
            clock24h={settings.clock24h}
            showSeconds={settings.showSeconds}
            showDate={settings.showDate}
            timezone={settings.autoLocation ? undefined : settings.location.timezone || undefined}
          />
        </DraggableWidget>

        <DraggableWidget
          config={activeLayout.weather}
          editMode={editMode}
          selected={selectedWidget === 'weather'}
          onSelect={setSelectedWidget}
          onUpdate={updateWidget}
        >
          <WeatherWidget
            config={activeLayout.weather}
            globalFontScale={settings.globalFontScale}
            location={settings.location}
            weather={weather}
            loading={weatherLoading}
            locating={locating}
            error={weatherError}
          />
        </DraggableWidget>

        <DraggableWidget
          config={activeLayout.calendar}
          editMode={editMode}
          selected={selectedWidget === 'calendar'}
          onSelect={setSelectedWidget}
          onUpdate={updateWidget}
        >
          <CalendarWidget
            config={activeLayout.calendar}
            globalFontScale={settings.globalFontScale}
            events={calendarEvents}
            days={settings.calendarDays}
            fallbackDate={calendarFallbackDate}
            connected={calendarConnected}
            sourceLabel={calendarSourceLabel}
            loading={calendarLoading}
            error={calendarError}
            clock24h={settings.clock24h}
            googleSigningIn={googleSigningIn}
            googleNotice={googleNotice}
            accessKeyRequired={personalAccessKeyRequired}
            onGoogleSignIn={handleGoogleSignIn}
            onOpenConnections={openConnections}
          />
        </DraggableWidget>

        <DraggableWidget
          config={activeLayout.cricket}
          editMode={editMode}
          selected={selectedWidget === 'cricket'}
          onSelect={setSelectedWidget}
          onUpdate={updateWidget}
          hiddenWhenEmpty={cricketMatches.length === 0}
        >
          <CricketWidget
            config={activeLayout.cricket}
            globalFontScale={settings.globalFontScale}
            matches={cricketMatches}
            editMode={editMode}
          />
        </DraggableWidget>

        <DraggableWidget
          config={activeLayout.spotify}
          editMode={editMode}
          selected={selectedWidget === 'spotify'}
          onSelect={setSelectedWidget}
          onUpdate={updateWidget}
          hiddenWhenEmpty={!spotifyPlaying}
        >
          <SpotifyWidget
            config={activeLayout.spotify}
            globalFontScale={settings.globalFontScale}
            connected={spotifyConnected}
            nowPlaying={nowPlaying}
            editMode={editMode}
            onControl={handleSpotifyControl}
            onOpenConnections={openConnections}
          />
        </DraggableWidget>
      </main>

      {/* Subtle Ambient Corner Controls */}
      <div
        className="fixed top-3 right-3 flex items-center gap-1.5 opacity-45 hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200"
        style={{ zIndex: 50 }}
      >
        <button
          type="button"
          onClick={() => setEditMode((v) => !v)}
          aria-label={editMode ? 'Finish editing layout' : 'Edit widget layout'}
          title={editMode ? 'Done Editing' : 'Edit Layout'}
          className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
            editMode
              ? 'bg-sky-400 text-slate-950 border-sky-300'
              : 'bg-black/45 text-white/90 border-white/15 hover:bg-black/70'
          }`}
        >
          {editMode ? <Check size={15} /> : <Move size={15} />}
          <span className="hidden sm:inline">{editMode ? 'Done' : 'Layout'}</span>
        </button>
        <button
          type="button"
          onClick={() => openSettings('general')}
          aria-label="Open Settings"
          title="Settings"
          className="p-2 rounded-lg bg-black/45 text-white/90 border border-white/15 hover:bg-black/70 transition-colors cursor-pointer"
        >
          <Settings size={15} />
        </button>
      </div>

      {/* Live Layout Editor Quick Bar */}
      {editMode && selectedCfg && (
        <div
          className="fixed bottom-4 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-2 px-3 py-2 rounded-xl bg-[#0c1018]/95 border border-white/15 shadow-2xl max-w-[95vw]"
          style={{ zIndex: 55 }}
        >
          <span className="text-xs font-medium text-white px-1.5 whitespace-nowrap">
            {WIDGET_LABELS[selectedWidget]}
          </span>

          <div className="h-4 w-px bg-white/15 hidden sm:block" />

          <button
            type="button"
            onClick={() =>
              updateWidget(selectedWidget, {
                orientation: selectedCfg.orientation === 'horizontal' ? 'vertical' : 'horizontal',
              })
            }
            className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-xs text-white capitalize whitespace-nowrap cursor-pointer"
          >
            {selectedCfg.orientation}
          </button>

          <div className="flex items-center gap-0.5 bg-white/8 rounded-md p-0.5">
            {(
              [
                ['left', AlignLeft],
                ['center', AlignCenter],
                ['right', AlignRight],
              ] as const
            ).map(([alignKey, Icon]) => (
              <button
                key={alignKey}
                type="button"
                aria-label={`Align ${alignKey}`}
                onClick={() => updateWidget(selectedWidget, { align: alignKey })}
                className={`p-1 rounded cursor-pointer ${
                  selectedCfg.align === alignKey
                    ? 'bg-white text-slate-950'
                    : 'text-white/70 hover:text-white'
                }`}
              >
                <Icon size={13} />
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 bg-white/8 rounded-md px-1.5 py-0.5">
            <button
              type="button"
              aria-label="Decrease font size"
              onClick={() =>
                updateWidget(selectedWidget, {
                  fontScale: Math.max(0.65, Math.round((selectedCfg.fontScale - 0.1) * 100) / 100),
                })
              }
              className="p-1 text-white/75 hover:text-white cursor-pointer"
            >
              <Minus size={12} />
            </button>
            <span className="font-mono-tabular text-[11px] text-white/80 min-w-[34px] text-center">
              {Math.round(selectedCfg.fontScale * 100)}%
            </span>
            <button
              type="button"
              aria-label="Increase font size"
              onClick={() =>
                updateWidget(selectedWidget, {
                  fontScale: Math.min(1.75, Math.round((selectedCfg.fontScale + 0.1) * 100) / 100),
                })
              }
              className="p-1 text-white/75 hover:text-white cursor-pointer"
            >
              <Plus size={12} />
            </button>
          </div>

          <button
            type="button"
            aria-label={selectedCfg.visible ? 'Hide widget' : 'Show widget'}
            onClick={() => updateWidget(selectedWidget, { visible: !selectedCfg.visible })}
            className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          >
            {selectedCfg.visible ? <Eye size={14} /> : <EyeOff size={14} />}
          </button>

          <button
            type="button"
            onClick={() => setEditMode(false)}
            className="px-3 py-1 rounded-md bg-white text-slate-950 text-xs font-medium hover:bg-white/90 whitespace-nowrap cursor-pointer"
          >
            Done
          </button>
        </div>
      )}

      {/* Settings Drawer */}
      <SettingsDrawer
        open={settingsOpen}
        initialTab={settingsTab}
        activeOrientation={activeOrientation}
        settings={settings}
        locating={locating}
        serverSpotifyAvailable={serverSpotifyAvailable}
        spotifyConfigured={spotifyConfigured}
        spotifyConnected={spotifyConnected}
        spotifyMode={spotifyMode}
        googleUserLabel={googleUserLabel}
        rememberedGoogleEmail={rememberedGoogleEmail}
        googleSigningIn={googleSigningIn}
        googleNotice={googleNotice}
        personalStatus={personalStatus}
        personalAccessKey={personalAccessKey}
        driveAlbums={driveAlbums}
        drivePhotoCount={activeDrivePhotos.length}
        driveLoading={activeDriveLoading}
        albumFetchStatuses={albumFetchStatuses}
        calendarFeedStatuses={calendarFeedStatuses}
        googlePhotos={googlePhotos}
        googlePhotosPicking={googlePhotosPicking}
        googlePhotosNotice={googlePhotosNotice}
        googlePhotosErrorKind={googlePhotosErrorKind}
        onSaveAccessKey={handleSaveAccessKey}
        onRefreshPersonalDrive={loadPersonalDrivePhotos}
        onUseCurrentLocation={runAutoLocation}
        onPickGooglePhotos={handlePickGooglePhotos}
        onCancelGooglePhotosPick={handleCancelGooglePhotosPick}
        onClearGooglePhotos={handleClearGooglePhotos}
        onGoogleSignIn={handleGoogleSignIn}
        onGoogleReconsent={handleGoogleReconsent}
        onGoogleSignOut={handleGoogleSignOut}
        onRefreshDriveAlbums={loadDriveAlbums}
        onClose={() => setSettingsOpen(false)}
        onChangeSettings={updateSettings}
        onUpdateWidget={updateWidget}
        onEnterEditMode={() => setEditMode(true)}
        onSpotifyStatusChanged={refreshSpotifyStatus}
        onSpotifyPkceConnected={handleSpotifyPkceConnected}
        onSpotifyPkceDisconnected={handleSpotifyPkceDisconnected}
        onRefreshCalendar={fetchCalendar}
        onPreviewSleep={() => {
          setSettingsOpen(false);
          setEditMode(false);
          setSleepPreview(true);
        }}
      />

      {/* Sleep Schedule Overlay */}
      {sleepActive && (
        <SleepOverlay
          clock24h={settings.clock24h}
          showSeconds={settings.showSeconds}
          timezone={activeTimezone}
          brightness={settings.sleepBrightness}
          onWake={() => {
            if (sleepPreview) {
              setSleepPreview(false);
            } else {
              setSleepWakeUntil(Date.now() + 60 * 1000);
              setSleepNow(new Date());
            }
          }}
        />
      )}
    </div>
  );
}
