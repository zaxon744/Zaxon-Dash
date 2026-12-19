import type { CityLocation, WeatherData, WeatherForecastDay } from '../types/dashboard';

export function getDeviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
}

export function hasValidLocation(loc: CityLocation | null | undefined): boolean {
  if (!loc) return false;
  if (!Number.isFinite(loc.latitude) || !Number.isFinite(loc.longitude)) return false;
  if (loc.latitude === 0 && loc.longitude === 0 && !loc.name.trim()) return false;
  return true;
}

async function reverseGeocode(lat: number, lon: number): Promise<{ name: string; region: string }> {
  try {
    const url =
      `https://api.bigdatacloud.net/data/reverse-geocode-client` +
      `?latitude=${encodeURIComponent(String(lat))}` +
      `&longitude=${encodeURIComponent(String(lon))}` +
      `&localityLanguage=en`;
    const r = await fetch(url);
    if (!r.ok) return { name: 'Current Location', region: '' };
    const data = (await r.json()) as {
      city?: string;
      locality?: string;
      principalSubdivision?: string;
      countryName?: string;
    };
    const name = data.city || data.locality || data.principalSubdivision || 'Current Location';
    const region = [data.principalSubdivision, data.countryName]
      .filter((part) => part && part !== name)
      .join(', ');
    return { name, region };
  } catch {
    return { name: 'Current Location', region: '' };
  }
}

function getBrowserCoordinates(): Promise<{ latitude: number; longitude: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          });
        },
        () => resolve(null),
        {
          enableHighAccuracy: false,
          timeout: 6000,
          maximumAge: 10 * 60 * 1000,
        },
      );
    } catch {
      resolve(null);
    }
  });
}

async function detectLocationByIp(): Promise<CityLocation | null> {
  const deviceTz = getDeviceTimezone();

  // Primary HTTPS CORS IP geolocation service
  try {
    const r = await fetch('https://get.geojs.io/v1/ip/geo.json');
    if (r.ok) {
      const data = (await r.json()) as {
        city?: string;
        region?: string;
        country?: string;
        latitude?: string;
        longitude?: string;
        timezone?: string;
      };
      const lat = Number(data.latitude);
      const lon = Number(data.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        return {
          name: data.city || data.region || 'Current Location',
          region: [data.region, data.country].filter(Boolean).join(', '),
          latitude: lat,
          longitude: lon,
          timezone: deviceTz || data.timezone || '',
        };
      }
    }
  } catch {
    // Fall through to secondary provider
  }

  // Secondary HTTPS CORS IP geolocation service
  try {
    const r = await fetch('https://ipwho.is/');
    if (r.ok) {
      const data = (await r.json()) as {
        success?: boolean;
        city?: string;
        region?: string;
        country?: string;
        latitude?: number;
        longitude?: number;
        timezone?: { id?: string };
      };
      if (data.success !== false && typeof data.latitude === 'number' && typeof data.longitude === 'number') {
        return {
          name: data.city || data.region || 'Current Location',
          region: [data.region, data.country].filter(Boolean).join(', '),
          latitude: data.latitude,
          longitude: data.longitude,
          timezone: deviceTz || data.timezone?.id || '',
        };
      }
    }
  } catch {
    // Both IP providers unreachable
  }

  return null;
}

export async function detectCurrentLocation(): Promise<CityLocation | null> {
  const coords = await getBrowserCoordinates();
  if (coords) {
    const place = await reverseGeocode(coords.latitude, coords.longitude);
    return {
      name: place.name,
      region: place.region,
      latitude: coords.latitude,
      longitude: coords.longitude,
      timezone: getDeviceTimezone(),
    };
  }
  return detectLocationByIp();
}

export async function fetchWeatherDirect(
  lat: number,
  lon: number,
  unit: 'C' | 'F',
  days = 1,
): Promise<WeatherData> {
  const safeDays = Math.max(1, Math.min(7, Math.round(days)));
  const tempUnit = unit === 'F' ? 'fahrenheit' : 'celsius';
  const windUnitParam = unit === 'F' ? 'mph' : 'kmh';
  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${encodeURIComponent(String(lat))}` +
    `&longitude=${encodeURIComponent(String(lon))}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min` +
    `&temperature_unit=${tempUnit}` +
    `&wind_speed_unit=${windUnitParam}` +
    `&timezone=auto&forecast_days=${safeDays}`;

  const r = await fetch(url);
  if (!r.ok) {
    throw new Error('Weather service unavailable');
  }
  const data = (await r.json()) as {
    timezone?: string;
    current?: {
      temperature_2m?: number;
      relative_humidity_2m?: number;
      apparent_temperature?: number;
      is_day?: number;
      weather_code?: number;
      wind_speed_10m?: number;
    };
    daily?: {
      time?: string[];
      weather_code?: number[];
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
    };
  };

  if (!data.current) {
    throw new Error('Incomplete weather response');
  }

  const times = Array.isArray(data.daily?.time) ? data.daily.time : [];
  const forecast: WeatherForecastDay[] = times.slice(0, safeDays).map((dateStr, idx) => ({
    date: dateStr,
    weatherCode: data.daily?.weather_code?.[idx] ?? 0,
    high: Math.round(data.daily?.temperature_2m_max?.[idx] ?? data.current?.temperature_2m ?? 0),
    low: Math.round(data.daily?.temperature_2m_min?.[idx] ?? data.current?.temperature_2m ?? 0),
  }));

  return {
    temperature: Math.round(data.current.temperature_2m ?? 0),
    feelsLike: Math.round(data.current.apparent_temperature ?? data.current.temperature_2m ?? 0),
    humidity: Math.round(data.current.relative_humidity_2m ?? 0),
    windSpeed: Math.round(data.current.wind_speed_10m ?? 0),
    windUnit: unit === 'F' ? 'mph' : 'km/h',
    weatherCode: data.current.weather_code ?? 0,
    isDay: data.current.is_day === 1,
    high: Math.round(data.daily?.temperature_2m_max?.[0] ?? data.current.temperature_2m ?? 0),
    low: Math.round(data.daily?.temperature_2m_min?.[0] ?? data.current.temperature_2m ?? 0),
    unit,
    timezone: data.timezone || getDeviceTimezone(),
    updatedAt: new Date().toISOString(),
    forecast,
  };
}

export async function searchCitiesDirect(query: string): Promise<CityLocation[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const url =
    `https://geocoding-api.open-meteo.com/v1/search` +
    `?name=${encodeURIComponent(q)}&count=6&language=en&format=json`;
  const r = await fetch(url);
  if (!r.ok) return [];
  const data = (await r.json()) as {
    results?: Array<{
      name?: string;
      admin1?: string;
      country?: string;
      latitude?: number;
      longitude?: number;
      timezone?: string;
    }>;
  };
  return (data.results || [])
    .filter(
      (item): item is {
        name: string;
        admin1?: string;
        country?: string;
        latitude: number;
        longitude: number;
        timezone?: string;
      } =>
        Boolean(
          item.name &&
            typeof item.latitude === 'number' &&
            typeof item.longitude === 'number',
        ),
    )
    .map((item) => ({
      name: item.name,
      region: [item.admin1, item.country].filter(Boolean).join(', '),
      latitude: item.latitude,
      longitude: item.longitude,
      timezone: item.timezone || '',
    }));
}
