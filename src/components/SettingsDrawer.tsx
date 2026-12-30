import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  ImagePlus,
  LayoutGrid,
  Move,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { WALLPAPERS } from '../data/wallpapers';
import { GoogleSignInButton } from './GoogleSignInButton';
import { GOOGLE_PROJECT_ID, type GoogleDriveAlbum, type PhotosPickerErrorKind } from '../lib/googleWorkspace';
import type {
  AlbumFetchStatus,
  CalendarFeedStatus,
  CustomPhoto,
} from '../types/dashboard';
import {
  DEFAULT_LANDSCAPE_LAYOUT,
  DEFAULT_PORTRAIT_LAYOUT,
  WIDGET_LABELS,
  type CityLocation,
  type DashboardSettings,
  type OrientationMode,
  type TextAlign,
  type WallpaperId,
  type WidgetConfig,
  type WidgetId,
} from '../types/dashboard';
import {
  buildSpotifyPkceAuthUrl,
  clearSpotifyPkcePending,
  exchangeSpotifyPkceCode,
  getSpotifyPkceRedirectUri,
} from '../lib/spotifyPkce';
import { searchCitiesDirect } from '../utils/location';
import {
  extractSpotifyEmbedUrl,
  isValidGoogleCalendarIcalUrl,
  isValidGooglePhotosSharedAlbumUrl,
  MAX_EXTRA_ALBUMS,
  MAX_EXTRA_CALENDARS,
} from '../utils/storage';

export type SettingsTab = 'general' | 'layout' | 'wallpapers' | 'schedule' | 'connections';

function formatDuration(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s === 0 ? `${m}m` : `${m}m ${s}s`;
}

function shortenLink(raw: string): string {
  try {
    const u = new URL(raw);
    const tail = u.pathname.length > 22 ? `…${u.pathname.slice(-16)}` : u.pathname;
    return `${u.hostname}${tail}`;
  } catch {
    return raw.length > 36 ? `${raw.slice(0, 33)}…` : raw;
  }
}

interface SettingsDrawerProps {
  open: boolean;
  initialTab: SettingsTab;
  activeOrientation: 'landscape' | 'portrait';
  settings: DashboardSettings;
  locating: boolean;
  serverSpotifyAvailable: boolean;
  spotifyConfigured: boolean;
  spotifyConnected: boolean;
  spotifyMode: 'none' | 'server' | 'pkce' | 'personal';
  googleUserLabel: string | null;
  rememberedGoogleEmail?: string | null;
  googleSigningIn: boolean;
  googleNotice: string | null;
  personalStatus: {
    personalMode: boolean;
    authRequired: boolean;
    authorized: boolean;
    calendar: boolean;
    spotify: boolean;
    drive: boolean;
    photosSource?: 'google-photos' | 'google-drive' | null;
  } | null;
  personalAccessKey: string;
  driveAlbums: GoogleDriveAlbum[];
  drivePhotoCount: number;
  driveLoading: boolean;
  albumFetchStatuses: AlbumFetchStatus[];
  calendarFeedStatuses: CalendarFeedStatus[];
  googlePhotos: CustomPhoto[];
  googlePhotosPicking: boolean;
  googlePhotosNotice: string | null;
  googlePhotosErrorKind: PhotosPickerErrorKind | null;
  onSaveAccessKey: (key: string) => void;
  onRefreshPersonalDrive: () => void;
  onUseCurrentLocation: () => void;
  onPickGooglePhotos: () => void;
  onCancelGooglePhotosPick: () => void;
  onClearGooglePhotos: () => void;
  onGoogleSignIn: () => void;
  onGoogleReconsent: () => void;
  onGoogleSignOut: () => void;
  onRefreshDriveAlbums: () => void;
  onClose: () => void;
  onChangeSettings: (next: DashboardSettings) => void;
  onUpdateWidget: (id: WidgetId, patch: Partial<WidgetConfig>) => void;
  onEnterEditMode: () => void;
  onSpotifyStatusChanged: () => void;
  onSpotifyPkceConnected: () => void;
  onSpotifyPkceDisconnected: () => void;
  onRefreshCalendar: () => void;
  onPreviewSleep: () => void;
}

export function SettingsDrawer({
  open,
  initialTab,
  activeOrientation,
  settings,
  locating,
  serverSpotifyAvailable,
  spotifyConfigured,
  spotifyConnected,
  spotifyMode,
  googleUserLabel,
  rememberedGoogleEmail,
  googleSigningIn,
  googleNotice,
  personalStatus,
  personalAccessKey,
  driveAlbums,
  drivePhotoCount,
  driveLoading,
  albumFetchStatuses,
  calendarFeedStatuses,
  googlePhotos,
  googlePhotosPicking,
  googlePhotosNotice,
  googlePhotosErrorKind,
  onSaveAccessKey,
  onRefreshPersonalDrive,
  onUseCurrentLocation,
  onPickGooglePhotos,
  onCancelGooglePhotosPick,
  onClearGooglePhotos,
  onGoogleSignIn,
  onGoogleReconsent,
  onGoogleSignOut,
  onRefreshDriveAlbums,
  onClose,
  onChangeSettings,
  onUpdateWidget,
  onEnterEditMode,
  onSpotifyStatusChanged,
  onSpotifyPkceConnected,
  onSpotifyPkceDisconnected,
  onRefreshCalendar,
  onPreviewSleep,
}: SettingsDrawerProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [selectedWidget, setSelectedWidget] = useState<WidgetId>('clock');
  const [cityQuery, setCityQuery] = useState('');
  const [cityResults, setCityResults] = useState<CityLocation[]>([]);
  const [searchingCity, setSearchingCity] = useState(false);
  const [calendarDraft, setCalendarDraft] = useState(settings.googleCalendarIcalUrl);
  const [calendarNotice, setCalendarNotice] = useState<string | null>(null);
  const [spotifyDraft, setSpotifyDraft] = useState(settings.spotifyEmbedUrl);
  const [spotifyClientIdDraft, setSpotifyClientIdDraft] = useState(settings.spotifyClientId);
  const [spotifyNotice, setSpotifyNotice] = useState<string | null>(null);
  const [spotifyConnecting, setSpotifyConnecting] = useState(false);
  const [photoUrlDraft, setPhotoUrlDraft] = useState('');
  const [extraAlbumUrlDraft, setExtraAlbumUrlDraft] = useState('');
  const [extraAlbumLabelDraft, setExtraAlbumLabelDraft] = useState('');
  const [extraAlbumNotice, setExtraAlbumNotice] = useState<string | null>(null);
  const [extraCalLabelDraft, setExtraCalLabelDraft] = useState('');
  const [extraCalUrlDraft, setExtraCalUrlDraft] = useState('');
  const [extraCalNotice, setExtraCalNotice] = useState<string | null>(null);
  const [accessKeyDraft, setAccessKeyDraft] = useState(personalAccessKey);
  const [accessKeyNotice, setAccessKeyNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);

  const handleCopyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Clipboard API fallback ignored on restricted contexts
    }
  };

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    setCalendarDraft(settings.googleCalendarIcalUrl);
  }, [settings.googleCalendarIcalUrl]);

  useEffect(() => {
    setSpotifyDraft(settings.spotifyEmbedUrl);
  }, [settings.spotifyEmbedUrl]);

  useEffect(() => {
    setSpotifyClientIdDraft(settings.spotifyClientId);
  }, [settings.spotifyClientId]);

  useEffect(() => {
    setAccessKeyDraft(personalAccessKey);
  }, [personalAccessKey]);

  // Spotify OAuth popup message listener (supports both server OAuth & public-client PKCE)
  useEffect(() => {
    const onMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        if (pollRef.current !== null) window.clearInterval(pollRef.current);
        popupRef.current = null;
        setSpotifyConnecting(false);
        setSpotifyNotice('Spotify connected.');
        onSpotifyStatusChanged();
      } else if (
        event.data?.type === 'OAUTH_PKCE_CODE' &&
        typeof event.data.code === 'string' &&
        typeof event.data.state === 'string'
      ) {
        if (pollRef.current !== null) window.clearInterval(pollRef.current);
        popupRef.current = null;
        const result = await exchangeSpotifyPkceCode(event.data.code, event.data.state);
        setSpotifyConnecting(false);
        if (result.ok) {
          setSpotifyNotice('Spotify connected.');
          onSpotifyPkceConnected();
        } else {
          setSpotifyNotice(result.error || 'Could not finish Spotify sign-in.');
        }
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        if (pollRef.current !== null) window.clearInterval(pollRef.current);
        popupRef.current = null;
        clearSpotifyPkcePending();
        setSpotifyConnecting(false);
        setSpotifyNotice(event.data?.error || 'Could not connect Spotify.');
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (pollRef.current !== null) window.clearInterval(pollRef.current);
    };
  }, [onSpotifyStatusChanged, onSpotifyPkceConnected]);

  if (!open) return null;

  const activeLayout = settings.layouts[activeOrientation];
  const widgetCfg = activeLayout[selectedWidget];

  const handleCitySearch = async () => {
    const q = cityQuery.trim();
    if (q.length < 2) return;
    setSearchingCity(true);
    try {
      const results = await searchCitiesDirect(q);
      setCityResults(results);
    } finally {
      setSearchingCity(false);
    }
  };

  const handleSelectCity = (loc: CityLocation) => {
    onChangeSettings({ ...settings, autoLocation: false, location: loc });
    setCityResults([]);
    setCityQuery('');
  };

  const handleResetLayout = () => {
    const preset =
      activeOrientation === 'landscape' ? DEFAULT_LANDSCAPE_LAYOUT : DEFAULT_PORTRAIT_LAYOUT;
    onChangeSettings({
      ...settings,
      layouts: {
        ...settings.layouts,
        [activeOrientation]: preset,
      },
    });
  };

  const handleSaveCalendarUrl = () => {
    const trimmed = calendarDraft.trim();
    if (!trimmed) {
      onChangeSettings({ ...settings, googleCalendarIcalUrl: '' });
      setCalendarNotice('Calendar link removed.');
      return;
    }
    if (!trimmed.startsWith('https://calendar.google.com/calendar/ical/') || !trimmed.endsWith('.ics')) {
      setCalendarNotice(
        'Enter a valid Google Calendar secret/public iCal URL ending in .ics.',
      );
      return;
    }
    onChangeSettings({ ...settings, googleCalendarIcalUrl: trimmed });
    setCalendarNotice('Calendar link saved. Syncing events…');
    window.setTimeout(() => onRefreshCalendar(), 100);
  };

  const handleAddExtraAlbum = () => {
    const url = extraAlbumUrlDraft.trim();
    const label = extraAlbumLabelDraft.trim().slice(0, 40);
    if (!url) {
      setExtraAlbumNotice('Enter a Google Photos shared album link.');
      return;
    }
    if (!isValidGooglePhotosSharedAlbumUrl(url)) {
      setExtraAlbumNotice('Enter a valid photos.app.goo.gl or photos.google.com/share/ link.');
      return;
    }
    if (settings.googlePhotosAlbumUrls.length >= MAX_EXTRA_ALBUMS) {
      setExtraAlbumNotice(`Maximum of ${MAX_EXTRA_ALBUMS} additional albums reached.`);
      return;
    }
    if (settings.googlePhotosAlbumUrls.some((a) => a.url === url)) {
      setExtraAlbumNotice('That album link is already added.');
      return;
    }
    const next = {
      ...settings,
      wallpaperId: 'google-album' as WallpaperId,
      googlePhotosAlbumUrls: [
        ...settings.googlePhotosAlbumUrls,
        {
          id: `album-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          url,
          ...(label ? { label } : {}),
        },
      ],
    };
    onChangeSettings(next);
    setExtraAlbumUrlDraft('');
    setExtraAlbumLabelDraft('');
    setExtraAlbumNotice('Album added. Syncing photos…');
  };

  const handleRemoveExtraAlbum = (id: string) => {
    onChangeSettings({
      ...settings,
      googlePhotosAlbumUrls: settings.googlePhotosAlbumUrls.filter((a) => a.id !== id),
    });
    setExtraAlbumNotice('Album removed.');
  };

  const handleAddExtraCalendar = () => {
    const url = extraCalUrlDraft.trim();
    const label = extraCalLabelDraft.trim().slice(0, 40);
    if (!url) {
      setExtraCalNotice('Enter a Google Calendar iCal (.ics) address.');
      return;
    }
    if (!isValidGoogleCalendarIcalUrl(url)) {
      setExtraCalNotice('Enter a valid https://calendar.google.com/calendar/ical/…/.ics link.');
      return;
    }
    if (settings.extraCalendars.length >= MAX_EXTRA_CALENDARS) {
      setExtraCalNotice(`Maximum of ${MAX_EXTRA_CALENDARS} additional calendars reached.`);
      return;
    }
    if (settings.extraCalendars.some((c) => c.url === url)) {
      setExtraCalNotice('That calendar link is already added.');
      return;
    }
    const next = {
      ...settings,
      extraCalendars: [
        ...settings.extraCalendars,
        {
          id: `cal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          label,
          url,
        },
      ],
    };
    onChangeSettings(next);
    setExtraCalLabelDraft('');
    setExtraCalUrlDraft('');
    setExtraCalNotice('Calendar added. Syncing events…');
  };

  const handleRemoveExtraCalendar = (id: string) => {
    onChangeSettings({
      ...settings,
      extraCalendars: settings.extraCalendars.filter((c) => c.id !== id),
    });
    setExtraCalNotice('Calendar removed.');
  };

  const handleSaveSpotifyEmbed = () => {
    const trimmed = spotifyDraft.trim();
    if (!trimmed) {
      onChangeSettings({ ...settings, spotifyEmbedUrl: '' });
      setSpotifyNotice('Spotify embed cleared.');
      return;
    }
    const embed = extractSpotifyEmbedUrl(trimmed);
    if (!embed) {
      setSpotifyNotice('Paste a valid open.spotify.com track, album, or playlist link.');
      return;
    }
    onChangeSettings({ ...settings, spotifyEmbedUrl: embed });
    setSpotifyDraft(embed);
    setSpotifyNotice('Spotify player updated.');
  };

  const handleConnectSpotify = async () => {
    setSpotifyNotice(null);
    setSpotifyConnecting(true);

    // Server-backed OAuth when available & configured (AI Studio Express host)
    if (spotifyConfigured) {
      const popup = window.open('about:blank', 'spotify_oauth', 'width=560,height=680');
      if (!popup) {
        setSpotifyConnecting(false);
        setSpotifyNotice('Please allow pop-ups in your browser to connect Spotify.');
        return;
      }
      try {
        const resp = await fetch('/api/spotify/url', { credentials: 'include' });
        const contentType = resp.headers.get('content-type') || '';
        if (!resp.ok || !contentType.includes('application/json')) {
          popup.close();
          setSpotifyConnecting(false);
          setSpotifyNotice('Server Spotify sign-in is unavailable here. Enter a Spotify Client ID below.');
          return;
        }
        const data = (await resp.json()) as { url?: string; error?: string };
        if (!data.url) {
          popup.close();
          setSpotifyConnecting(false);
          setSpotifyNotice(data.error || 'Spotify live login is not configured yet.');
          return;
        }
        popup.location.href = data.url;
        popupRef.current = popup;
        pollRef.current = window.setInterval(() => {
          if (!popup.closed) return;
          if (pollRef.current !== null) window.clearInterval(pollRef.current);
          popupRef.current = null;
          setSpotifyConnecting(false);
          onSpotifyStatusChanged();
        }, 500);
      } catch {
        popup.close();
        setSpotifyConnecting(false);
        setSpotifyNotice('Unable to start Spotify sign-in right now.');
      }
      return;
    }

    // Secret-free Public-Client PKCE OAuth (works on Netlify and static hosting)
    const clientId = spotifyClientIdDraft.trim();
    if (!clientId) {
      setSpotifyConnecting(false);
      setSpotifyNotice(
        'Enter your Spotify Client ID below (no secret needed), or paste a Spotify playlist link above.',
      );
      return;
    }

    // Open popup synchronously inside user click so iPad Safari allows it
    const popup = window.open('about:blank', 'spotify_oauth', 'width=560,height=680');
    if (!popup) {
      setSpotifyConnecting(false);
      setSpotifyNotice('Please allow pop-ups in your browser to connect Spotify.');
      return;
    }

    try {
      if (clientId !== settings.spotifyClientId) {
        onChangeSettings({ ...settings, spotifyClientId: clientId });
      }
      const authUrl = await buildSpotifyPkceAuthUrl(clientId);
      popup.location.href = authUrl;
      popupRef.current = popup;
      pollRef.current = window.setInterval(() => {
        if (!popup.closed) return;
        if (pollRef.current !== null) window.clearInterval(pollRef.current);
        popupRef.current = null;
        clearSpotifyPkcePending();
        setSpotifyConnecting(false);
      }, 500);
    } catch (err) {
      popup.close();
      clearSpotifyPkcePending();
      setSpotifyConnecting(false);
      setSpotifyNotice(
        err instanceof Error ? err.message : 'Unable to start Spotify sign-in right now.',
      );
    }
  };

  const handleDisconnectSpotify = async () => {
    if (spotifyMode === 'pkce') {
      onSpotifyPkceDisconnected();
      setSpotifyNotice('Spotify disconnected.');
      return;
    }
    try {
      await fetch('/api/spotify/logout', { method: 'POST', credentials: 'include' });
      onSpotifyStatusChanged();
      setSpotifyNotice('Spotify disconnected.');
    } catch {
      setSpotifyNotice('Could not disconnect right now.');
    }
  };

  const handleAddPhotoUrl = () => {
    const url = photoUrlDraft.trim();
    if (!url.startsWith('https://')) return;
    onChangeSettings({
      ...settings,
      wallpaperId: 'custom-album',
      customPhotos: [
        ...settings.customPhotos,
        { id: `photo-${Date.now()}`, name: 'Album photo', url },
      ],
    });
    setPhotoUrlDraft('');
  };

  const handleLocalFileUpload = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    Array.from(files).slice(0, 8).forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          onChangeSettings({
            ...settings,
            wallpaperId: 'custom-album',
            customPhotos: [
              ...settings.customPhotos,
              {
                id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                name: file.name,
                url: reader.result,
              },
            ],
          });
        }
      };
      reader.readAsDataURL(file);
    });
  };

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'general', label: 'General' },
    { id: 'layout', label: 'Layout' },
    { id: 'wallpapers', label: 'Wallpapers' },
    { id: 'schedule', label: 'Schedule' },
    { id: 'connections', label: 'Connections' },
  ];

  return (
    <div
      className="fixed top-0 left-0 w-full h-full flex justify-end"
      style={{ zIndex: 60 }}
      role="dialog"
      aria-modal="true"
      aria-label="Dashboard Settings"
    >
      <button
        type="button"
        aria-label="Close settings overlay"
        onClick={onClose}
        className="flex-1 bg-black/55 cursor-pointer"
      />

      <aside className="w-full max-w-md h-full bg-[#0c1018] border-l border-white/12 flex flex-col text-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 shrink-0">
          <h2 className="font-display text-lg font-medium tracking-tight">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="p-2 rounded-md text-white/65 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Segmented Tab Bar */}
        <div className="flex items-center gap-1 px-4 pt-3 pb-2 border-b border-white/10 shrink-0 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === t.id
                  ? 'bg-white/14 text-white'
                  : 'text-white/55 hover:text-white/90 hover:bg-white/6'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto settings-scroll px-5 py-5 space-y-6">
          {tab === 'general' && (
            <>
              <section className="space-y-3">
                <h3 className="text-sm font-medium text-white/90">Orientation</h3>
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-white/6 rounded-lg">
                  {(['auto', 'landscape', 'portrait'] as OrientationMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onChangeSettings({ ...settings, orientationMode: mode })}
                      className={`py-2 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                        settings.orientationMode === mode
                          ? 'bg-white text-slate-950'
                          : 'text-white/70 hover:text-white'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-white/50">
                  Active profile: <span className="text-white/80 capitalize">{activeOrientation}</span>.
                  Landscape and portrait layouts are saved separately.
                </p>
              </section>

              <section className="space-y-3 pt-4 border-t border-white/10">
                <h3 className="text-sm font-medium text-white/90">Clock & Weather</h3>
                <div className="flex items-center justify-between py-1">
                  <span className="text-sm text-white/75">24-hour time</span>
                  <ToggleSwitch
                    checked={settings.clock24h}
                    onChange={(v) => onChangeSettings({ ...settings, clock24h: v })}
                  />
                </div>
                <div className="flex items-center justify-between py-1">
                  <span className="text-sm text-white/75">Show seconds</span>
                  <ToggleSwitch
                    checked={settings.showSeconds}
                    onChange={(v) => onChangeSettings({ ...settings, showSeconds: v })}
                  />
                </div>
                <div className="flex items-center justify-between py-1">
                  <span className="text-sm text-white/75">Show date</span>
                  <ToggleSwitch
                    checked={settings.showDate}
                    onChange={(v) => onChangeSettings({ ...settings, showDate: v })}
                  />
                </div>
                <div className="flex items-center justify-between py-1">
                  <span className="text-sm text-white/75">Temperature unit</span>
                  <div className="flex items-center gap-1 p-0.5 bg-white/8 rounded-md">
                    {(['C', 'F'] as const).map((unit) => (
                      <button
                        key={unit}
                        type="button"
                        onClick={() => onChangeSettings({ ...settings, tempUnit: unit })}
                        className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                          settings.tempUnit === unit
                            ? 'bg-white text-slate-950'
                            : 'text-white/70 hover:text-white'
                        }`}
                      >
                        °{unit}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 py-1">
                  <span className="text-sm text-white/75">Weather days</span>
                  <div className="flex items-center gap-1 p-0.5 bg-white/8 rounded-md">
                    {[1, 3, 5, 7].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => onChangeSettings({ ...settings, weatherDays: d })}
                        className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer tabular-nums ${
                          settings.weatherDays === d
                            ? 'bg-white text-slate-950'
                            : 'text-white/70 hover:text-white'
                        }`}
                      >
                        {d}d
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 py-1">
                  <span className="text-sm text-white/75">Calendar days</span>
                  <div className="flex items-center gap-1 p-0.5 bg-white/8 rounded-md">
                    {[1, 3, 5, 7, 14].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => onChangeSettings({ ...settings, calendarDays: d })}
                        className={`px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer tabular-nums ${
                          settings.calendarDays === d
                            ? 'bg-white text-slate-950'
                            : 'text-white/70 hover:text-white'
                        }`}
                      >
                        {d}d
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              <section className="space-y-2.5 pt-4 border-t border-white/10">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium text-white/90">Weather &amp; Time Location</h3>
                  <button
                    type="button"
                    onClick={onUseCurrentLocation}
                    disabled={locating}
                    className="text-xs text-sky-300 hover:text-sky-200 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {locating ? 'Locating…' : 'Use Current Location'}
                  </button>
                </div>
                <p className="text-xs text-white/55">
                  Current:{' '}
                  {settings.location.name
                    ? `${settings.location.name}${settings.location.region ? `, ${settings.location.region}` : ''}`
                    : locating
                      ? 'Detecting current location…'
                      : 'Not set yet'}
                  {settings.autoLocation && settings.location.name ? ' (Auto)' : ''}
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={cityQuery}
                    onChange={(e) => setCityQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleCitySearch();
                    }}
                    placeholder="Search city..."
                    className="flex-1 bg-white/8 border border-white/12 rounded-md px-3 py-2 text-sm text-white placeholder-white/40 focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    onClick={handleCitySearch}
                    disabled={searchingCity}
                    className="px-3 py-2 bg-white/12 hover:bg-white/20 rounded-md text-white transition-colors cursor-pointer"
                    aria-label="Search city"
                  >
                    <Search size={16} />
                  </button>
                </div>
                {cityResults.length > 0 && (
                  <ul className="divide-y divide-white/8 border border-white/10 rounded-md overflow-hidden bg-white/4">
                    {cityResults.map((c, idx) => (
                      <li key={`${c.latitude}-${c.longitude}-${idx}`}>
                        <button
                          type="button"
                          onClick={() => handleSelectCity(c)}
                          className="w-full text-left px-3 py-2 text-sm hover:bg-white/10 transition-colors cursor-pointer"
                        >
                          <div className="text-white">{c.name}</div>
                          {c.region && <div className="text-xs text-white/50">{c.region}</div>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="space-y-3 pt-4 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium text-white/90">Global Font Scale</h3>
                  <span className="font-mono-tabular text-xs text-white/60">
                    {Math.round(settings.globalFontScale * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.7}
                  max={1.45}
                  step={0.05}
                  value={settings.globalFontScale}
                  onChange={(e) =>
                    onChangeSettings({ ...settings, globalFontScale: Number(e.target.value) })
                  }
                  className="w-full accent-sky-400"
                />
              </section>

              <section className="space-y-2 pt-4 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-medium text-white/90">
                      Classic iPad Mode
                    </h3>
                    <p className="text-xs text-white/50 mt-0.5">
                      Smooth rendering for iPad 4 &amp; iPad Mini 2. Disables heavy blur and reduces animation load.
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={settings.legacyMode}
                    onChange={(v) => onChangeSettings({ ...settings, legacyMode: v })}
                  />
                </div>
              </section>
            </>
          )}

          {tab === 'layout' && (
            <>
              <section className="space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEnterEditMode();
                  }}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-md bg-white text-slate-950 font-medium text-sm hover:bg-white/90 transition-colors cursor-pointer"
                >
                  <Move size={15} />
                  Drag &amp; Resize Widgets on Screen
                </button>
                <p className="text-xs text-white/50">
                  Editing <span className="capitalize text-white/80">{activeOrientation}</span> layout.
                </p>
              </section>

              <section className="space-y-2 pt-4 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium text-white/90">Widgets</h3>
                  <button
                    type="button"
                    onClick={handleResetLayout}
                    className="flex items-center gap-1 text-xs text-white/55 hover:text-white cursor-pointer"
                  >
                    <RotateCcw size={12} />
                    Reset Preset
                  </button>
                </div>
                <div className="divide-y divide-white/8 border border-white/10 rounded-lg overflow-hidden">
                  {(Object.keys(WIDGET_LABELS) as WidgetId[]).map((id) => {
                    const cfg = activeLayout[id];
                    const isSel = selectedWidget === id;
                    return (
                      <div
                        key={id}
                        className={`flex items-center justify-between px-3 py-2.5 ${
                          isSel ? 'bg-white/10' : 'hover:bg-white/5'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedWidget(id)}
                          className="flex items-center gap-2 text-left flex-1 min-w-0 cursor-pointer"
                        >
                          <LayoutGrid size={14} className={isSel ? 'text-sky-300' : 'text-white/40'} />
                          <span className="text-sm truncate">{WIDGET_LABELS[id]}</span>
                        </button>
                        <ToggleSwitch
                          checked={cfg.visible}
                          onChange={(v) => onUpdateWidget(id, { visible: v })}
                        />
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="space-y-4 pt-4 border-t border-white/10">
                <h3 className="text-sm font-medium text-white/90">
                  {WIDGET_LABELS[selectedWidget]} Options
                </h3>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-white/65">Item orientation</span>
                  <div className="flex gap-1 p-0.5 bg-white/8 rounded-md">
                    {(['horizontal', 'vertical'] as const).map((ori) => (
                      <button
                        key={ori}
                        type="button"
                        onClick={() => onUpdateWidget(selectedWidget, { orientation: ori })}
                        className={`px-2.5 py-1 text-xs rounded capitalize cursor-pointer ${
                          widgetCfg.orientation === ori
                            ? 'bg-white text-slate-950 font-medium'
                            : 'text-white/70 hover:text-white'
                        }`}
                      >
                        {ori}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-white/65">Alignment</span>
                  <div className="flex gap-1 p-0.5 bg-white/8 rounded-md">
                    {(['left', 'center', 'right'] as TextAlign[]).map((a) => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => onUpdateWidget(selectedWidget, { align: a })}
                        className={`px-2.5 py-1 text-xs rounded capitalize cursor-pointer ${
                          widgetCfg.align === a
                            ? 'bg-white text-slate-950 font-medium'
                            : 'text-white/70 hover:text-white'
                        }`}
                      >
                        {a}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-white/65">Panel style</span>
                  <div className="flex gap-1 p-0.5 bg-white/8 rounded-md">
                    {(['transparent', 'translucent'] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => onUpdateWidget(selectedWidget, { surface: s })}
                        className={`px-2.5 py-1 text-xs rounded capitalize cursor-pointer ${
                          widgetCfg.surface === s
                            ? 'bg-white text-slate-950 font-medium'
                            : 'text-white/70 hover:text-white'
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-white/65">Font size</span>
                    <span className="font-mono-tabular text-white/75">
                      {Math.round(widgetCfg.fontScale * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.65}
                    max={1.75}
                    step={0.05}
                    value={widgetCfg.fontScale}
                    onChange={(e) =>
                      onUpdateWidget(selectedWidget, { fontScale: Number(e.target.value) })
                    }
                    className="w-full accent-sky-400"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4 pt-1">
                  <SliderField
                    label="Left (X)"
                    value={widgetCfg.x}
                    min={0}
                    max={Math.max(0, 100 - widgetCfg.w)}
                    suffix="%"
                    onChange={(v) => onUpdateWidget(selectedWidget, { x: v })}
                  />
                  <SliderField
                    label="Top (Y)"
                    value={widgetCfg.y}
                    min={0}
                    max={Math.max(0, 100 - widgetCfg.h)}
                    suffix="%"
                    onChange={(v) => onUpdateWidget(selectedWidget, { y: v })}
                  />
                  <SliderField
                    label="Width"
                    value={widgetCfg.w}
                    min={14}
                    max={Math.max(14, 100 - widgetCfg.x)}
                    suffix="%"
                    onChange={(v) => onUpdateWidget(selectedWidget, { w: v })}
                  />
                  <SliderField
                    label="Height"
                    value={widgetCfg.h}
                    min={8}
                    max={Math.max(8, 100 - widgetCfg.y)}
                    suffix="%"
                    onChange={(v) => onUpdateWidget(selectedWidget, { h: v })}
                  />
                </div>
              </section>
            </>
          )}

          {tab === 'wallpapers' && (
            <>
              <section className="grid grid-cols-2 gap-2.5">
                {WALLPAPERS.map((wp) => {
                  const active = settings.wallpaperId === wp.id;
                  return (
                    <button
                      key={wp.id}
                      type="button"
                      onClick={() =>
                        onChangeSettings({ ...settings, wallpaperId: wp.id as WallpaperId })
                      }
                      className={`group relative rounded-lg overflow-hidden text-left border transition-colors cursor-pointer ${
                        active ? 'border-sky-400' : 'border-white/12 hover:border-white/30'
                      }`}
                    >
                      <div className="h-20 w-full relative overflow-hidden bg-[#0a0d14]">
                        {wp.image ? (
                          <img
                            src={wp.image}
                            alt={wp.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className={`w-full h-full ${wp.previewClass || 'bg-[#07090d]'}`} />
                        )}
                        {wp.id === 'matrix-rain' && (
                          <div className="absolute inset-0 flex items-center justify-center font-mono-tabular text-[11px] text-emerald-400/80 tracking-widest">
                            01 ｱｲ 10
                          </div>
                        )}
                        {active && (
                          <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-sky-400 text-slate-950 flex items-center justify-center">
                            <Check size={12} strokeWidth={2.5} />
                          </span>
                        )}
                      </div>
                      <div className="px-2.5 py-2 bg-[#111622]">
                        <div className="text-xs font-medium text-white truncate">{wp.name}</div>
                        <div className="text-[11px] text-white/45 truncate">{wp.category}</div>
                      </div>
                    </button>
                  );
                })}
              </section>

              <section className="space-y-4 pt-4 border-t border-white/10">
                <SliderField
                  label="Dark Overlay Scrim"
                  value={Math.round(settings.scrimOpacity * 100)}
                  min={0}
                  max={85}
                  suffix="%"
                  onChange={(v) => onChangeSettings({ ...settings, scrimOpacity: v / 100 })}
                />

                {settings.wallpaperId === 'matrix-rain' && (
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-white/70">Matrix rain speed</span>
                    <div className="flex gap-1 p-0.5 bg-white/8 rounded-md">
                      {(['slow', 'normal'] as const).map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => onChangeSettings({ ...settings, matrixSpeed: sp })}
                          className={`px-3 py-1 text-xs rounded capitalize cursor-pointer ${
                            settings.matrixSpeed === sp
                              ? 'bg-white text-slate-950 font-medium'
                              : 'text-white/70 hover:text-white'
                          }`}
                        >
                          {sp}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* Google Photos (Official Picker API — hidden when Personal Auto-Sync provides album) */}
              {!(personalStatus?.drive && personalStatus.authorized) && (
              <section className="space-y-3 pt-4 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium text-white/90">Google Photos Albums</h3>
                  {googlePhotos.length > 0 && (
                    <span className="text-xs text-white/50 tabular-nums">
                      {googlePhotos.length} selected
                    </span>
                  )}
                </div>
                {!googleUserLabel ? (
                  <div className="space-y-2.5">
                    <p className="text-xs text-white/55 leading-relaxed">
                      Sign in with Google to browse your Google Photos albums and pick photos for your dashboard slideshow.
                    </p>
                    <GoogleSignInButton
                      onClick={onGoogleSignIn}
                      disabled={googleSigningIn}
                      label={googleSigningIn ? 'Signing in…' : 'Sign in with Google'}
                    />
                    {googleNotice && (
                      <p className="text-xs text-rose-300 leading-relaxed">{googleNotice}</p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-xs text-white/55 leading-relaxed">
                      Select up to 200 photos from Google Photos (first 3 load immediately, the rest
                      stream in quietly). Type an album name in the picker search bar to find its
                      photos faster—or use <strong>Google Drive Albums</strong> below to select an
                      entire folder by name.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={onPickGooglePhotos}
                        disabled={googlePhotosPicking}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-white text-slate-950 hover:bg-white/90 text-xs font-medium transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <ImagePlus size={14} />
                        {googlePhotosPicking ? 'Waiting for selection…' : 'Pick from Google Photos'}
                      </button>
                      {googlePhotosPicking && (
                        <button
                          type="button"
                          onClick={onCancelGooglePhotosPick}
                          className="px-3 py-2 rounded-md bg-white/10 hover:bg-white/18 text-xs text-white/80 cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                      {googlePhotos.length > 0 && !googlePhotosPicking && (
                        <button
                          type="button"
                          onClick={onClearGooglePhotos}
                          className="px-3 py-2 rounded-md bg-white/10 hover:bg-white/18 text-xs text-white/80 cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    {googlePhotosNotice && (
                      <div className="space-y-2">
                        <p
                          className={`text-xs leading-relaxed ${
                            googlePhotosErrorKind ? 'text-rose-300' : 'text-sky-300'
                          }`}
                        >
                          {googlePhotosNotice}
                        </p>
                        {googlePhotosErrorKind === 'api-disabled' && (
                          <a
                            href={`https://console.cloud.google.com/apis/library/photospicker.googleapis.com?project=${encodeURIComponent(GOOGLE_PROJECT_ID)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/12 hover:bg-white/20 text-xs font-medium text-white transition-colors"
                          >
                            <ExternalLink size={12} />
                            Enable Photos Picker API
                          </a>
                        )}
                        {googlePhotosErrorKind === 'missing-scope' && (
                          <button
                            type="button"
                            onClick={onGoogleReconsent}
                            disabled={googleSigningIn}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/12 hover:bg-white/20 text-xs font-medium text-white transition-colors cursor-pointer disabled:opacity-60"
                          >
                            <RefreshCw size={12} />
                            {googleSigningIn ? 'Reconnecting…' : 'Reconnect & Allow Photos'}
                          </button>
                        )}
                      </div>
                    )}
                    {googlePhotos.length > 0 && (
                      <>
                        <SliderField
                          label="Slide Interval"
                          value={settings.albumIntervalSec}
                          min={10}
                          max={180}
                          suffix="s"
                          onChange={(v) => onChangeSettings({ ...settings, albumIntervalSec: v })}
                        />
                        <div className="grid grid-cols-4 gap-1.5">
                          {googlePhotos.slice(0, 8).map((p) => (
                            <div
                              key={p.id}
                              className="h-12 rounded overflow-hidden border border-white/12 bg-white/5"
                            >
                              <img
                                src={p.url}
                                alt={p.name}
                                className="w-full h-full object-cover"
                              />
                            </div>
                          ))}
                        </div>
                        {settings.wallpaperId !== 'google-photos' && (
                          <button
                            type="button"
                            onClick={() => onChangeSettings({ ...settings, wallpaperId: 'google-photos' })}
                            className="px-3 py-1.5 rounded-md bg-white/12 hover:bg-white/20 text-xs font-medium text-white cursor-pointer"
                          >
                            Use Google Photos Wallpaper
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </section>
              )}

              <section className="space-y-3 pt-4 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium text-white/90">
                    {personalStatus?.photosSource === 'google-photos' && personalStatus.authorized
                      ? 'Shared Photo Albums'
                      : settings.googlePhotosAlbumUrls.length > 0
                        ? 'Shared Photo Albums'
                        : 'Google Drive Albums'}
                  </h3>
                  {(googleUserLabel ||
                    (personalStatus?.drive && personalStatus.authorized) ||
                    settings.googlePhotosAlbumUrls.length > 0) && (
                    <span className="text-xs text-white/50 tabular-nums">
                      {driveLoading ? 'Loading…' : `${drivePhotoCount} photos`}
                    </span>
                  )}
                </div>
                {personalStatus?.drive && personalStatus.authorized ? (
                  <div className="space-y-2.5">
                    <p className="text-xs text-white/55 leading-relaxed">
                      {personalStatus.photosSource === 'google-photos'
                        ? 'All photos from your configured album and any additional links below are mixed into one rotating slideshow.'
                        : 'All photos from your configured Google Drive folder and any additional album links below are mixed into one rotating slideshow.'}
                    </p>
                    <div className="flex items-center gap-2">
                      {settings.wallpaperId !== 'google-album' && (
                        <button
                          type="button"
                          onClick={() => onChangeSettings({ ...settings, wallpaperId: 'google-album' })}
                          className="px-3 py-1.5 rounded-md bg-white text-slate-950 hover:bg-white/90 text-xs font-medium cursor-pointer"
                        >
                          {personalStatus.photosSource === 'google-photos'
                            ? 'Use Shared Albums'
                            : 'Use Drive Folder'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onRefreshPersonalDrive}
                        disabled={driveLoading}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/12 hover:bg-white/20 text-xs text-white cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw size={12} />
                        Refresh
                      </button>
                    </div>
                  </div>
                ) : !googleUserLabel ? (
                  <div className="space-y-2.5">
                    <p className="text-xs text-white/55">
                      Add Google Photos shared album links below or sign in with Google to rotate photos as your wallpaper.
                    </p>
                    <GoogleSignInButton
                      onClick={onGoogleSignIn}
                      disabled={googleSigningIn}
                      label={googleSigningIn ? 'Signing in…' : 'Sign in with Google'}
                    />
                    {googleNotice && (
                      <p className="text-xs text-rose-300 leading-relaxed">{googleNotice}</p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2">
                      <select
                        value={settings.googleDriveAlbumId}
                        onChange={(e) =>
                          onChangeSettings({
                            ...settings,
                            wallpaperId: 'google-album',
                            googleDriveAlbumId: e.target.value,
                          })
                        }
                        className="flex-1 bg-white/8 border border-white/12 rounded-md px-3 py-2 text-xs text-white focus:outline-none focus:border-white/40"
                      >
                        {driveAlbums.length === 0 ? (
                          <option value="all" className="bg-[#0c1018]">
                            All Google Photos
                          </option>
                        ) : (
                          driveAlbums.map((a) => (
                            <option key={a.id} value={a.id} className="bg-[#0c1018]">
                              {a.name}
                            </option>
                          ))
                        )}
                      </select>
                      <button
                        type="button"
                        onClick={onRefreshDriveAlbums}
                        aria-label="Refresh albums"
                        className="p-2 rounded-md bg-white/10 hover:bg-white/18 text-white/80 hover:text-white cursor-pointer"
                      >
                        <RefreshCw size={14} />
                      </button>
                    </div>
                    <SliderField
                      label="Slide Interval"
                      value={settings.albumIntervalSec}
                      min={10}
                      max={180}
                      suffix="s"
                      onChange={(v) => onChangeSettings({ ...settings, albumIntervalSec: v })}
                    />
                    {settings.wallpaperId !== 'google-album' && (
                      <button
                        type="button"
                        onClick={() => onChangeSettings({ ...settings, wallpaperId: 'google-album' })}
                        className="px-3 py-1.5 rounded-md bg-white/12 hover:bg-white/20 text-xs font-medium text-white cursor-pointer"
                      >
                        Use Drive Album Wallpaper
                      </button>
                    )}
                  </div>
                )}

                {/* Additional Shared Google Photos Album Links */}
                <div className="pt-3 border-t border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-white/85">Additional Shared Albums</span>
                    <span className="text-[11px] text-white/45 tabular-nums">
                      {settings.googlePhotosAlbumUrls.length} / {MAX_EXTRA_ALBUMS}
                    </span>
                  </div>

                  {personalStatus?.drive && personalStatus.authorized && (() => {
                    const primaryStatus = albumFetchStatuses.find(
                      (s) => s.url === 'server-album' || s.url === 'drive-folder',
                    );
                    if (!primaryStatus) return null;
                    return (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border border-white/10 bg-white/4 text-xs">
                        <div className="min-w-0">
                          <div className="text-white/90 font-medium">
                            {primaryStatus.label || 'Primary Album'}
                          </div>
                          <div className="text-[11px] text-white/45 truncate">
                            {primaryStatus.error ? primaryStatus.error : 'Server album'}
                          </div>
                        </div>
                        <span className="text-[11px] text-white/60 tabular-nums shrink-0">
                          {primaryStatus.count} photos
                        </span>
                      </div>
                    );
                  })()}

                  {settings.googlePhotosAlbumUrls.length > 0 && (
                    <div className="space-y-1.5">
                      {settings.googlePhotosAlbumUrls.map((album) => {
                        const status = albumFetchStatuses.find((s) => s.url === album.url);
                        return (
                          <div
                            key={album.id}
                            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border border-white/10 bg-white/4 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-white/90 font-medium truncate">
                                {album.label || shortenLink(album.url)}
                              </div>
                              <div className="text-[11px] text-white/45 truncate">
                                {status?.error
                                  ? status.error
                                  : album.label
                                    ? shortenLink(album.url)
                                    : 'Shared album link'}
                              </div>
                            </div>
                            <span className="text-[11px] text-white/60 tabular-nums shrink-0">
                              {status ? `${status.count}` : '—'}
                            </span>
                            <button
                              type="button"
                              aria-label="Remove album"
                              onClick={() => handleRemoveExtraAlbum(album.id)}
                              className="p-1.5 rounded bg-white/8 hover:bg-white/16 text-white/75 hover:text-white cursor-pointer shrink-0"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="space-y-2 pt-1">
                    <div>
                      <label htmlFor="extra-album-label" className="block text-[11px] text-white/60 mb-1">
                        Album Name (optional)
                      </label>
                      <input
                        id="extra-album-label"
                        type="text"
                        maxLength={40}
                        value={extraAlbumLabelDraft}
                        onChange={(e) => setExtraAlbumLabelDraft(e.target.value)}
                        className="w-full bg-white/8 border border-white/12 rounded-md px-3 py-1.5 text-xs text-white focus:outline-none focus:border-white/40"
                      />
                    </div>
                    <div>
                      <label htmlFor="extra-album-url" className="block text-[11px] text-white/60 mb-1">
                        Google Photos Shared Album Link
                      </label>
                      <input
                        id="extra-album-url"
                        type="url"
                        value={extraAlbumUrlDraft}
                        onChange={(e) => setExtraAlbumUrlDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAddExtraAlbum();
                        }}
                        className="w-full bg-white/8 border border-white/12 rounded-md px-3 py-1.5 text-xs text-white focus:outline-none focus:border-white/40"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAddExtraAlbum}
                        className="px-3 py-1.5 rounded-md bg-white text-slate-950 hover:bg-white/90 text-xs font-medium cursor-pointer"
                      >
                        Add Album
                      </button>
                      {settings.googlePhotosAlbumUrls.length > 0 && !(personalStatus?.drive && personalStatus.authorized) && (
                        <>
                          {settings.wallpaperId !== 'google-album' && (
                            <button
                              type="button"
                              onClick={() => onChangeSettings({ ...settings, wallpaperId: 'google-album' })}
                              className="px-3 py-1.5 rounded-md bg-white/12 hover:bg-white/20 text-xs text-white cursor-pointer"
                            >
                              Use Shared Albums
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={onRefreshPersonalDrive}
                            disabled={driveLoading}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/18 text-xs text-white cursor-pointer disabled:opacity-60"
                          >
                            <RefreshCw size={12} />
                            Refresh
                          </button>
                        </>
                      )}
                    </div>
                    {extraAlbumNotice && (
                      <p className="text-[11px] text-white/65 leading-relaxed">{extraAlbumNotice}</p>
                    )}
                    <p className="text-[11px] text-white/45 leading-relaxed">
                      Saved on this device only.
                    </p>
                  </div>
                </div>
              </section>

              {/* Album Photo Frame Display Settings */}
              <section className="space-y-3 pt-4 border-t border-white/10">
                <h3 className="text-sm font-medium text-white/90">Photo Frame Display</h3>

                <SliderField
                  label="Display Duration"
                  value={settings.albumIntervalSec}
                  min={10}
                  max={1800}
                  step={10}
                  suffix=""
                  formatValue={formatDuration}
                  mono
                  onChange={(v) => onChangeSettings({ ...settings, albumIntervalSec: v })}
                />

                <SliderField
                  label="Photo Brightness"
                  value={settings.albumBrightness}
                  min={35}
                  max={100}
                  suffix="%"
                  mono
                  onChange={(v) => onChangeSettings({ ...settings, albumBrightness: v })}
                />

                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-white/65">Photo fit</span>
                  <div className="flex gap-1 p-0.5 bg-white/8 rounded-md">
                    {([
                      ['cover', 'Fill screen'],
                      ['contain', 'Original ratio'],
                    ] as const).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => onChangeSettings({ ...settings, albumFit: val })}
                        className={`px-2.5 py-1 text-xs rounded transition-colors cursor-pointer ${
                          settings.albumFit === val
                            ? 'bg-white text-slate-950 font-medium'
                            : 'text-white/70 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {settings.albumFit === 'contain' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-white/65">Side fill</span>
                    <div className="flex gap-1 p-0.5 bg-white/8 rounded-md">
                      {([
                        ['dark', 'Dark'],
                        ['blur', 'Soft blur'],
                      ] as const).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => onChangeSettings({ ...settings, albumBackdrop: val })}
                          className={`px-2.5 py-1 text-xs rounded transition-colors cursor-pointer ${
                            settings.albumBackdrop === val
                              ? 'bg-white text-slate-950 font-medium'
                              : 'text-white/70 hover:text-white'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-white/65">Order</span>
                  <div className="flex gap-1 p-0.5 bg-white/8 rounded-md">
                    {([
                      ['sequential', 'In order'],
                      ['shuffle', 'Shuffle'],
                    ] as const).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => onChangeSettings({ ...settings, albumOrder: val })}
                        className={`px-2.5 py-1 text-xs rounded transition-colors cursor-pointer ${
                          settings.albumOrder === val
                            ? 'bg-white text-slate-950 font-medium'
                            : 'text-white/70 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-white/65">Motion</span>
                  <div className="flex gap-1 p-0.5 bg-white/8 rounded-md">
                    {([
                      ['drift', 'Gentle pan'],
                      ['static', 'Still'],
                    ] as const).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => onChangeSettings({ ...settings, albumMotion: val })}
                        className={`px-2.5 py-1 text-xs rounded transition-colors cursor-pointer ${
                          settings.albumMotion === val
                            ? 'bg-white text-slate-950 font-medium'
                            : 'text-white/70 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-white/65">Transition</span>
                  <div className="flex gap-1 p-0.5 bg-white/8 rounded-md">
                    {([
                      ['fade', 'Fade'],
                      ['none', 'Cut'],
                    ] as const).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => onChangeSettings({ ...settings, albumTransition: val })}
                        className={`px-2.5 py-1 text-xs rounded transition-colors cursor-pointer ${
                          settings.albumTransition === val
                            ? 'bg-white text-slate-950 font-medium'
                            : 'text-white/70 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              <section className="space-y-3 pt-4 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium text-white/90">Local Photo Slideshow</h3>
                  <span className="text-xs text-white/50 tabular-nums">
                    {settings.customPhotos.length} photos
                  </span>
                </div>
                <p className="text-xs text-white/50">
                  Upload local photos or paste HTTPS image links for a rotating album wallpaper.
                </p>

                <label className="flex items-center justify-center gap-2 py-2 px-3 rounded-md bg-white/10 hover:bg-white/16 text-xs font-medium text-white cursor-pointer transition-colors">
                  <ImagePlus size={14} />
                  Upload Photos from Device
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => handleLocalFileUpload(e.target.files)}
                  />
                </label>

                <div className="flex gap-2">
                  <input
                    type="url"
                    value={photoUrlDraft}
                    onChange={(e) => setPhotoUrlDraft(e.target.value)}
                    placeholder="https://... image link"
                    className="flex-1 bg-white/8 border border-white/12 rounded-md px-3 py-2 text-xs text-white placeholder-white/40 focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    onClick={handleAddPhotoUrl}
                    className="px-3 py-2 bg-white/12 hover:bg-white/20 rounded-md text-xs font-medium text-white cursor-pointer"
                  >
                    Add
                  </button>
                </div>

                {settings.customPhotos.length > 0 && (
                  <>
                    <SliderField
                      label="Slide Interval"
                      value={settings.albumIntervalSec}
                      min={10}
                      max={180}
                      suffix="s"
                      onChange={(v) => onChangeSettings({ ...settings, albumIntervalSec: v })}
                    />
                    <div className="grid grid-cols-3 gap-2">
                      {settings.customPhotos.map((p) => (
                        <div key={p.id} className="relative h-16 rounded overflow-hidden border border-white/12">
                          <img src={p.url} alt={p.name} className="w-full h-full object-cover" />
                          <button
                            type="button"
                            aria-label="Remove photo"
                            onClick={() =>
                              onChangeSettings({
                                ...settings,
                                customPhotos: settings.customPhotos.filter((item) => item.id !== p.id),
                              })
                            }
                            className="absolute top-1 right-1 p-1 rounded bg-black/70 text-white/80 hover:text-white cursor-pointer"
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </section>
            </>
          )}

          {tab === 'schedule' && (
            <>
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-medium text-white/95">Sleep Schedule</h3>
                    <p className="text-xs text-white/55 mt-0.5 leading-relaxed">
                      Dims the display to black during sleep hours and floats a large low-brightness clock across the screen.
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={settings.sleepEnabled}
                    onChange={(v) => onChangeSettings({ ...settings, sleepEnabled: v })}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="sleep-start-time"
                      className="block text-xs text-white/65"
                    >
                      Sleep starts
                    </label>
                    <input
                      id="sleep-start-time"
                      type="time"
                      value={settings.sleepStart}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (/^([01]\d|2[0-3]):([0-5]\d)$/.test(val)) {
                          onChangeSettings({ ...settings, sleepStart: val });
                        }
                      }}
                      className="w-full bg-white/8 border border-white/12 rounded-md px-3 py-2 text-sm font-mono-tabular text-white focus:outline-none focus:border-white/40"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="sleep-end-time"
                      className="block text-xs text-white/65"
                    >
                      Wake up
                    </label>
                    <input
                      id="sleep-end-time"
                      type="time"
                      value={settings.sleepEnd}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (/^([01]\d|2[0-3]):([0-5]\d)$/.test(val)) {
                          onChangeSettings({ ...settings, sleepEnd: val });
                        }
                      }}
                      className="w-full bg-white/8 border border-white/12 rounded-md px-3 py-2 text-sm font-mono-tabular text-white focus:outline-none focus:border-white/40"
                    />
                  </div>
                </div>

                <SliderField
                  label="Sleep Clock Brightness"
                  value={settings.sleepBrightness}
                  min={8}
                  max={45}
                  suffix="%"
                  mono
                  onChange={(v) => onChangeSettings({ ...settings, sleepBrightness: v })}
                />

                <div className="pt-2 space-y-2">
                  <button
                    type="button"
                    onClick={onPreviewSleep}
                    className="w-full py-2 px-3 rounded-md bg-white text-slate-950 hover:bg-white/90 text-xs font-medium transition-colors cursor-pointer"
                  >
                    Preview Sleep Mode
                  </button>
                  <p className="text-[11px] text-white/45 leading-relaxed">
                    Tap anywhere on the sleep screen to wake the dashboard for 60 seconds.
                  </p>
                </div>
              </section>
            </>
          )}

          {tab === 'connections' && (
            <>
              {/* Personal Auto-Sync (Zero Login on iPad 4 / Mini 2) */}
              {personalStatus?.personalMode && (
                <section className="space-y-3 pb-5 border-b border-white/10">
                  <h3 className="text-sm font-medium text-white/95">Personal Auto-Sync</h3>
                  <p className="text-xs text-white/55 leading-relaxed">
                    {personalStatus.authorized
                      ? 'Active on this device without signing in.'
                      : 'Enter your dashboard access key to unlock your personal calendar, Drive folder, and Spotify.'}
                  </p>
                  {personalStatus.authorized && (
                    <div className="text-xs text-white/75 space-y-1">
                      <div>Calendar: {personalStatus.calendar ? 'Connected' : 'Not configured'}</div>
                      <div>
                        {personalStatus.photosSource === 'google-photos'
                          ? 'Google Photos album: Connected'
                          : `Google Drive folder: ${personalStatus.drive ? 'Connected' : 'Not configured'}`}
                      </div>
                      <div>Spotify: {personalStatus.spotify ? 'Connected' : 'Not configured'}</div>
                    </div>
                  )}
                  {(personalStatus.authRequired || personalAccessKey) && (
                    <div className="space-y-2 pt-1">
                      <label className="block text-[11px] text-white/60" htmlFor="dayboard-access-key">
                        Access Key
                      </label>
                      <input
                        id="dayboard-access-key"
                        type="password"
                        value={accessKeyDraft}
                        onChange={(e) => setAccessKeyDraft(e.target.value)}
                        className="w-full bg-white/8 border border-white/12 rounded-md px-3 py-2 text-xs text-white focus:outline-none focus:border-white/40"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onSaveAccessKey(accessKeyDraft);
                            setAccessKeyNotice(accessKeyDraft.trim() ? 'Access key saved.' : 'Access key cleared.');
                          }}
                          className="px-3 py-1.5 rounded-md bg-white text-slate-950 hover:bg-white/90 text-xs font-medium cursor-pointer"
                        >
                          Save Key
                        </button>
                        {personalAccessKey && (
                          <button
                            type="button"
                            onClick={() => {
                              setAccessKeyDraft('');
                              onSaveAccessKey('');
                              setAccessKeyNotice('Access key cleared.');
                            }}
                            className="px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/18 text-xs text-white/80 cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      {accessKeyNotice && (
                        <p className="text-xs text-white/65">{accessKeyNotice}</p>
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* Additional Google Calendars (.ics links) */}
              <section className="space-y-3 pb-5 border-b border-white/10">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium text-white/95">Calendars</h3>
                  <span className="text-[11px] text-white/45 tabular-nums">
                    {settings.extraCalendars.length} / {MAX_EXTRA_CALENDARS}
                  </span>
                </div>
                <p className="text-xs text-white/55 leading-relaxed">
                  Add secret iCal (.ics) addresses from additional calendars in your Google account to merge all events into one list.
                </p>

                {personalStatus?.calendar && personalStatus.authorized && (() => {
                  const primaryFeed = calendarFeedStatuses.find((f) => f.label === 'Primary');
                  return (
                    <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border border-white/10 bg-white/4 text-xs">
                      <div className="min-w-0">
                        <div className="text-white/90 font-medium">Primary</div>
                        <div className="text-[11px] text-white/45 truncate">
                          {primaryFeed?.error ? primaryFeed.error : 'Server calendar'}
                        </div>
                      </div>
                      <span className="text-[11px] text-white/60 tabular-nums shrink-0">
                        {primaryFeed ? `${primaryFeed.count} events` : 'Connected'}
                      </span>
                    </div>
                  );
                })()}

                {settings.extraCalendars.length > 0 && (
                  <div className="space-y-1.5">
                    {settings.extraCalendars.map((cal) => {
                      const status = calendarFeedStatuses.find((f) => f.url === cal.url);
                      return (
                        <div
                          key={cal.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border border-white/10 bg-white/4 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-white/90 font-medium truncate">
                              {cal.label || shortenLink(cal.url)}
                            </div>
                            <div className="text-[11px] text-white/45 truncate">
                              {status?.error
                                ? status.error
                                : cal.label
                                  ? shortenLink(cal.url)
                                  : 'iCal feed'}
                            </div>
                          </div>
                          <span className="text-[11px] text-white/60 tabular-nums shrink-0">
                            {status ? `${status.count}` : '—'}
                          </span>
                          <button
                            type="button"
                            aria-label="Remove calendar"
                            onClick={() => handleRemoveExtraCalendar(cal.id)}
                            className="p-1.5 rounded bg-white/8 hover:bg-white/16 text-white/75 hover:text-white cursor-pointer shrink-0"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="space-y-2 pt-1">
                  <div>
                    <label htmlFor="extra-cal-label" className="block text-[11px] text-white/60 mb-1">
                      Calendar Name
                    </label>
                    <input
                      id="extra-cal-label"
                      type="text"
                      maxLength={40}
                      value={extraCalLabelDraft}
                      onChange={(e) => setExtraCalLabelDraft(e.target.value)}
                      className="w-full bg-white/8 border border-white/12 rounded-md px-3 py-1.5 text-xs text-white focus:outline-none focus:border-white/40"
                    />
                  </div>
                  <div>
                    <label htmlFor="extra-cal-url" className="block text-[11px] text-white/60 mb-1">
                      Google Calendar iCal (.ics) Address
                    </label>
                    <input
                      id="extra-cal-url"
                      type="url"
                      value={extraCalUrlDraft}
                      onChange={(e) => setExtraCalUrlDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleAddExtraCalendar();
                      }}
                      className="w-full bg-white/8 border border-white/12 rounded-md px-3 py-1.5 text-xs text-white focus:outline-none focus:border-white/40"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAddExtraCalendar}
                      className="px-3 py-1.5 rounded-md bg-white text-slate-950 hover:bg-white/90 text-xs font-medium cursor-pointer"
                    >
                      Add Calendar
                    </button>
                    <button
                      type="button"
                      onClick={onRefreshCalendar}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/18 text-xs text-white cursor-pointer"
                    >
                      <RefreshCw size={12} />
                      Refresh
                    </button>
                  </div>
                  {extraCalNotice && (
                    <p className="text-[11px] text-white/65 leading-relaxed">{extraCalNotice}</p>
                  )}
                  <p className="text-[11px] text-white/45 leading-relaxed">
                    Saved on this device only.
                  </p>
                </div>
              </section>

              {/* Google Account (hidden when Personal Auto-Sync is active) */}
              {!(personalStatus?.personalMode && personalStatus.authorized) && (
              <section className="space-y-3">
                <h3 className="text-sm font-medium text-white/95">Google Account</h3>
                <p className="text-xs text-white/55 leading-relaxed">
                  Connect once with read-only access to show today's Google Calendar events, pick
                  Google Photos albums, and rotate Google Drive photo albums.
                </p>

                {googleUserLabel ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-white/12 bg-white/5 px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-white truncate">
                        {googleUserLabel}
                      </div>
                      <div className="text-[11px] text-white/50">
                        Calendar, Photos &amp; Drive connected
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onGoogleSignOut}
                      className="px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/18 text-xs text-white/85 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Sign out
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <GoogleSignInButton
                      onClick={onGoogleSignIn}
                      disabled={googleSigningIn}
                      label={
                        googleSigningIn
                          ? 'Signing in…'
                          : rememberedGoogleEmail
                            ? `Reconnect ${rememberedGoogleEmail}`
                            : 'Sign in with Google'
                      }
                    />
                    <p className="text-[11px] text-white/45 leading-relaxed">
                      For security on static hosting (like Netlify), Google &amp; Spotify access
                      tokens stay only in memory and clear on page reload. Your Spotify Client ID
                      stays saved for quick reconnect—or use the iCal link and Spotify Embed player
                      for permanent zero-login wall displays.
                    </p>
                  </div>
                )}

                {googleNotice && <p className="text-xs text-sky-300">{googleNotice}</p>}

                <div className="pt-3 space-y-2 border-t border-white/8">
                  <p className="text-[11px] text-white/50 leading-relaxed">
                    Optional fallback: paste a Google Calendar iCal (.ics) address to display events
                    without signing in.
                  </p>
                  <input
                    type="url"
                    value={calendarDraft}
                    onChange={(e) => setCalendarDraft(e.target.value)}
                    placeholder="https://calendar.google.com/calendar/ical/.../basic.ics"
                    className="w-full bg-white/8 border border-white/12 rounded-md px-3 py-2 text-xs text-white placeholder-white/35 focus:outline-none focus:border-sky-400"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSaveCalendarUrl}
                      className="px-3 py-1.5 rounded-md bg-white/12 hover:bg-white/20 text-white text-xs font-medium transition-colors cursor-pointer"
                    >
                      Save iCal Link
                    </button>
                    {settings.googleCalendarIcalUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setCalendarDraft('');
                          onChangeSettings({ ...settings, googleCalendarIcalUrl: '' });
                          setCalendarNotice('Calendar link cleared.');
                        }}
                        className="px-3 py-1.5 rounded-md bg-white/8 text-xs text-white/75 hover:bg-white/14 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  {calendarNotice && <p className="text-xs text-sky-300">{calendarNotice}</p>}
                </div>
              </section>
              )}

              {/* Spotify */}
              <section className="space-y-3 pt-5 border-t border-white/10">
                <h3 className="text-sm font-medium text-white/95">Spotify</h3>
                {spotifyMode === 'personal' ? (
                  <p className="text-xs text-white/60 leading-relaxed">
                    Connected via Personal Auto-Sync (displays only while music is playing).
                  </p>
                ) : (
                  <>
                    <p className="text-xs text-white/55 leading-relaxed">
                      Paste any Spotify playlist, album, or track link to embed the official player
                      immediately—or connect your Spotify account for live Now Playing controls.
                    </p>

                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={spotifyDraft}
                        onChange={(e) => setSpotifyDraft(e.target.value)}
                        placeholder="https://open.spotify.com/playlist/..."
                        className="flex-1 bg-white/8 border border-white/12 rounded-md px-3 py-2 text-xs text-white placeholder-white/35 focus:outline-none focus:border-sky-400"
                      />
                      <button
                        type="button"
                        onClick={handleSaveSpotifyEmbed}
                        className="px-3 py-2 rounded-md bg-white/12 hover:bg-white/20 text-xs font-medium text-white cursor-pointer"
                      >
                        Apply
                      </button>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      {spotifyConnected ? (
                        <button
                          type="button"
                          onClick={handleDisconnectSpotify}
                          className="px-3.5 py-2 rounded-md bg-white/12 hover:bg-white/20 text-xs font-medium text-white cursor-pointer"
                        >
                          Disconnect Spotify Account
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleConnectSpotify}
                          disabled={spotifyConnecting}
                          className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-white text-slate-950 hover:bg-white/90 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                        >
                          <ExternalLink size={13} />
                          {spotifyConnecting ? 'Connecting…' : 'Connect Spotify Account'}
                        </button>
                      )}
                    </div>
                  </>
                )}

                {!spotifyConfigured && !spotifyConnected && (
                  <div className="rounded-lg border border-white/10 bg-white/4 p-3 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-white/85">Live Controls Setup</span>
                      {serverSpotifyAvailable && (
                        <button
                          type="button"
                          onClick={onSpotifyStatusChanged}
                          className="flex items-center gap-1 text-[11px] text-white/60 hover:text-white cursor-pointer"
                        >
                          <RefreshCw size={11} />
                          Check Status
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-white/55 leading-relaxed">
                      Enter your Spotify app's public <strong>Client ID</strong> (no client secret
                      required) and add the redirect URL below in your Spotify Developer Dashboard:
                    </p>
                    <input
                      type="text"
                      value={spotifyClientIdDraft}
                      onChange={(e) => {
                        setSpotifyClientIdDraft(e.target.value);
                        onChangeSettings({ ...settings, spotifyClientId: e.target.value.trim() });
                      }}
                      placeholder="Spotify Client ID (32-character string)"
                      className="w-full bg-black/35 border border-white/12 rounded px-2.5 py-1.5 text-[11px] font-mono-tabular text-white placeholder-white/35 focus:outline-none focus:border-sky-400"
                    />
                    <div className="flex items-center gap-2 bg-black/35 border border-white/10 rounded px-2.5 py-1.5">
                      <span className="font-mono-tabular text-[11px] text-white/75 truncate flex-1">
                        {getSpotifyPkceRedirectUri()}
                      </span>
                      <button
                        type="button"
                        aria-label="Copy callback URL"
                        onClick={() => handleCopyText('spotify-cb', getSpotifyPkceRedirectUri())}
                        className="flex items-center gap-1 text-[11px] text-sky-300 hover:text-sky-200 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedKey === 'spotify-cb' ? <Check size={12} /> : <Copy size={12} />}
                        {copiedKey === 'spotify-cb' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    {serverSpotifyAvailable && (
                      <p className="text-[11px] text-white/45 leading-relaxed">
                        Or configure <span className="font-mono-tabular text-white/65">SPOTIFY_CLIENT_ID</span> and{' '}
                        <span className="font-mono-tabular text-white/65">SPOTIFY_CLIENT_SECRET</span> in
                        Secrets with callback{' '}
                        <span className="font-mono-tabular text-white/65">
                          {typeof window !== 'undefined'
                            ? `${window.location.origin}/auth/callback`
                            : '/auth/callback'}
                        </span>.
                      </p>
                    )}
                  </div>
                )}

                {spotifyNotice && <p className="text-xs text-sky-300 leading-relaxed">{spotifyNotice}</p>}
              </section>

              {/* Live Cricket */}
              <section className="space-y-1.5 pt-5 border-t border-white/10">
                <h3 className="text-sm font-medium text-white/95">Live Cricket Scores</h3>
                <p className="text-xs text-white/55 leading-relaxed">
                  Automatically checks live matches featuring the India Men's Senior National Team
                  and the IPL every 60 seconds, staying completely blank when no match is live.
                  Adding <span className="font-mono-tabular text-white/75">CRICKET_API_KEY</span>{' '}
                  in Netlify Environment Variables is optional—when empty, it uses the public live feed automatically.
                </p>
              </section>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

function ToggleSwitch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`w-10 h-5 rounded-full relative transition-colors shrink-0 cursor-pointer ${
        checked ? 'bg-sky-400' : 'bg-white/18'
      }`}
    >
      <span
        className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
          checked ? 'left-5.5' : 'left-0.5'
        }`}
      />
    </button>
  );
}

function SliderField({
  label,
  value,
  min,
  max,
  step = 1,
  suffix,
  formatValue,
  mono = false,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix: string;
  formatValue?: (v: number) => string;
  mono?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs">
        <span className="text-white/60">{label}</span>
        <span className="font-mono-tabular text-white/80">
          {formatValue ? formatValue(value) : `${value}${suffix}`}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className={`w-full ${mono ? 'accent-white' : 'accent-sky-400'}`}
      />
    </div>
  );
}
