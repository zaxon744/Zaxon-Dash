export type WidgetId = 'clock' | 'weather' | 'calendar' | 'spotify' | 'cricket';

export type WidgetOrientation = 'horizontal' | 'vertical';
export type TextAlign = 'left' | 'center' | 'right';
export type SurfaceStyle = 'transparent' | 'translucent';
export type OrientationMode = 'auto' | 'landscape' | 'portrait';

export type WallpaperId =
  | 'blade-runner'
  | 'dune-arrakis'
  | 'interstellar'
  | 'matrix-rain'
  | 'starfield'
  | 'tron-grid'
  | 'outrun-sunset'
  | 'ghibli-twilight'
  | 'poster-noir'
  | 'poster-monolith'
  | 'obsidian'
  | 'google-photos'
  | 'google-album'
  | 'custom-album';

export interface WidgetConfig {
  id: WidgetId;
  visible: boolean;
  x: number; // % from left (0-95)
  y: number; // % from top (0-95)
  w: number; // % width (12-100)
  h: number; // % height (8-100)
  fontScale: number; // 0.65 - 1.75
  orientation: WidgetOrientation;
  align: TextAlign;
  surface: SurfaceStyle;
}

export interface CityLocation {
  name: string;
  region: string;
  latitude: number;
  longitude: number;
  timezone: string;
}

export interface CustomPhoto {
  id: string;
  name: string;
  url: string;
}

export interface ExtraCalendarConfig {
  id: string;
  label: string;
  url: string;
}

export interface SharedAlbumConfig {
  id: string;
  url: string;
  label?: string;
}

export interface CalendarFeedStatus {
  url: string;
  label?: string;
  count: number;
  error?: string;
}

export interface AlbumFetchStatus {
  url: string;
  label?: string;
  count: number;
  error?: string;
}

export interface DashboardSettings {
  orientationMode: OrientationMode;
  clock24h: boolean;
  showSeconds: boolean;
  showDate: boolean;
  tempUnit: 'C' | 'F';
  weatherDays: number; // 1 - 7
  calendarDays: number; // 1 - 14
  autoLocation: boolean;
  location: CityLocation;
  globalFontScale: number;
  legacyMode: boolean; // Optimizes rendering for iPad 4 / iPad Mini 2 (no backdrop blur, lower FPS)
  wallpaperId: WallpaperId;
  scrimOpacity: number; // 0.1 - 0.85
  matrixSpeed: 'slow' | 'normal';
  albumIntervalSec: number;
  albumFit: 'cover' | 'contain';
  albumOrder: 'sequential' | 'shuffle';
  albumMotion: 'drift' | 'static';
  albumTransition: 'fade' | 'none';
  albumBackdrop: 'dark' | 'blur';
  albumBrightness: number; // 35 - 100
  sleepEnabled: boolean;
  sleepStart: string; // HH:MM 24h
  sleepEnd: string; // HH:MM 24h
  sleepBrightness: number; // 8 - 45
  customPhotos: CustomPhoto[];
  googleCalendarIcalUrl: string;
  extraCalendars: ExtraCalendarConfig[];
  googlePhotosAlbumUrls: SharedAlbumConfig[];
  googleDriveAlbumId: string;
  spotifyEmbedUrl: string;
  spotifyClientId: string;
  layouts: {
    landscape: Record<WidgetId, WidgetConfig>;
    portrait: Record<WidgetId, WidgetConfig>;
  };
}

export interface WeatherForecastDay {
  date: string; // YYYY-MM-DD
  weatherCode: number;
  high: number;
  low: number;
}

export interface WeatherData {
  temperature: number;
  feelsLike: number;
  humidity: number;
  windSpeed: number;
  windUnit: string;
  weatherCode: number;
  isDay: boolean;
  high: number;
  low: number;
  unit: 'C' | 'F';
  timezone: string;
  updatedAt: string;
  forecast?: WeatherForecastDay[];
}

export interface CalendarEventItem {
  id: string;
  title: string;
  start: string;
  end?: string;
  location?: string;
  allDay: boolean;
  calendarLabel?: string;
}

export interface LiveCricketMatch {
  id: string;
  series: string;
  matchType: string;
  title: string;
  status: string;
  venue: string;
  isLive: boolean;
  teams: Array<{
    name: string;
    shortName: string;
    score: string;
  }>;
  category: 'india-mens' | 'ipl';
  updatedAt: string;
}

export interface SpotifyNowPlaying {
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

export const WIDGET_LABELS: Record<WidgetId, string> = {
  clock: 'Clock & Date',
  weather: 'Weather',
  calendar: 'Calendar',
  spotify: 'Spotify (When Playing)',
  cricket: 'Live Cricket (India / IPL)',
};

export const DEFAULT_LANDSCAPE_LAYOUT: Record<WidgetId, WidgetConfig> = {
  clock: {
    id: 'clock',
    visible: true,
    x: 4,
    y: 6,
    w: 44,
    h: 28,
    fontScale: 1.05,
    orientation: 'vertical',
    align: 'left',
    surface: 'transparent',
  },
  weather: {
    id: 'weather',
    visible: true,
    x: 68,
    y: 6,
    w: 28,
    h: 22,
    fontScale: 1.0,
    orientation: 'horizontal',
    align: 'right',
    surface: 'transparent',
  },
  calendar: {
    id: 'calendar',
    visible: true,
    x: 4,
    y: 40,
    w: 38,
    h: 46,
    fontScale: 0.95,
    orientation: 'vertical',
    align: 'left',
    surface: 'translucent',
  },
  cricket: {
    id: 'cricket',
    visible: true,
    x: 46,
    y: 40,
    w: 50,
    h: 20,
    fontScale: 1.0,
    orientation: 'horizontal',
    align: 'left',
    surface: 'translucent',
  },
  spotify: {
    id: 'spotify',
    visible: true,
    x: 46,
    y: 64,
    w: 50,
    h: 22,
    fontScale: 0.95,
    orientation: 'horizontal',
    align: 'left',
    surface: 'translucent',
  },
};

export const DEFAULT_PORTRAIT_LAYOUT: Record<WidgetId, WidgetConfig> = {
  clock: {
    id: 'clock',
    visible: true,
    x: 6,
    y: 4,
    w: 88,
    h: 20,
    fontScale: 1.0,
    orientation: 'vertical',
    align: 'center',
    surface: 'transparent',
  },
  weather: {
    id: 'weather',
    visible: true,
    x: 6,
    y: 25,
    w: 88,
    h: 12,
    fontScale: 0.95,
    orientation: 'horizontal',
    align: 'center',
    surface: 'transparent',
  },
  cricket: {
    id: 'cricket',
    visible: true,
    x: 6,
    y: 39,
    w: 88,
    h: 14,
    fontScale: 0.95,
    orientation: 'horizontal',
    align: 'left',
    surface: 'translucent',
  },
  calendar: {
    id: 'calendar',
    visible: true,
    x: 6,
    y: 55,
    w: 88,
    h: 25,
    fontScale: 0.92,
    orientation: 'vertical',
    align: 'left',
    surface: 'translucent',
  },
  spotify: {
    id: 'spotify',
    visible: true,
    x: 6,
    y: 82,
    w: 88,
    h: 14,
    fontScale: 0.9,
    orientation: 'horizontal',
    align: 'left',
    surface: 'translucent',
  },
};

export const DEFAULT_SETTINGS: DashboardSettings = {
  orientationMode: 'auto',
  clock24h: false,
  showSeconds: false,
  showDate: true,
  tempUnit: 'C',
  weatherDays: 1,
  calendarDays: 3,
  autoLocation: true,
  location: {
    name: '',
    region: '',
    latitude: 0,
    longitude: 0,
    timezone: '',
  },
  globalFontScale: 1.0,
  legacyMode: false,
  wallpaperId: 'blade-runner',
  scrimOpacity: 0.34,
  matrixSpeed: 'normal',
  albumIntervalSec: 30,
  albumFit: 'cover',
  albumOrder: 'sequential',
  albumMotion: 'drift',
  albumTransition: 'fade',
  albumBackdrop: 'dark',
  albumBrightness: 100,
  sleepEnabled: false,
  sleepStart: '23:00',
  sleepEnd: '06:30',
  sleepBrightness: 18,
  customPhotos: [],
  googleCalendarIcalUrl: '',
  extraCalendars: [],
  googlePhotosAlbumUrls: [],
  googleDriveAlbumId: 'all',
  spotifyEmbedUrl: '',
  spotifyClientId: '',
  layouts: {
    landscape: DEFAULT_LANDSCAPE_LAYOUT,
    portrait: DEFAULT_PORTRAIT_LAYOUT,
  },
};
