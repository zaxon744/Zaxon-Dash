import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSnow,
  CloudSun,
  Moon,
  Sun,
} from 'lucide-react';
import type { CityLocation, WeatherData, WidgetConfig } from '../../types/dashboard';
import { describeWeatherCode, type WeatherIconKind } from '../../utils/weather';

interface WeatherWidgetProps {
  config: WidgetConfig;
  globalFontScale: number;
  location: CityLocation;
  weather: WeatherData | null;
  loading: boolean;
  locating?: boolean;
  error: string | null;
}

function WeatherGlyph({ kind, size }: { kind: WeatherIconKind; size: number }) {
  const props = { size, strokeWidth: 1.6, className: 'text-white/90 shrink-0' };
  switch (kind) {
    case 'sun':
      return <Sun {...props} />;
    case 'moon':
      return <Moon {...props} />;
    case 'cloud-sun':
      return <CloudSun {...props} />;
    case 'cloud-moon':
      return <CloudMoon {...props} />;
    case 'fog':
      return <CloudFog {...props} />;
    case 'drizzle':
      return <CloudDrizzle {...props} />;
    case 'rain':
      return <CloudRain {...props} />;
    case 'snow':
      return <CloudSnow {...props} />;
    case 'storm':
      return <CloudLightning {...props} />;
    default:
      return <Cloud {...props} />;
  }
}

export function WeatherWidget({
  config,
  globalFontScale,
  location,
  weather,
  loading,
  locating = false,
  error,
}: WeatherWidgetProps) {
  const scale = config.fontScale * globalFontScale;
  const isVertical = config.orientation === 'vertical';

  const alignClass =
    config.align === 'center'
      ? 'items-center text-center justify-center'
      : config.align === 'right'
        ? 'items-end text-right justify-end'
        : 'items-start text-left justify-start';

  if ((loading || locating) && !weather) {
    return (
      <div className={`w-full h-full flex flex-col justify-center ${alignClass} px-3 py-2`}>
        <div className="h-10 w-24 rounded bg-white/10" />
        <div className="text-xs text-white/50 mt-2">
          {locating ? 'Detecting location…' : 'Loading weather…'}
        </div>
      </div>
    );
  }

  if (error || !weather) {
    return (
      <div className={`w-full h-full flex flex-col justify-center ${alignClass} px-3 py-2 text-white/60`}>
        <span style={{ fontSize: `${Math.max(12, Math.round(14 * scale))}px` }}>
          {error || 'Set a location in Settings'}
        </span>
      </div>
    );
  }

  const info = describeWeatherCode(weather.weatherCode, weather.isDay);
  const forecast = weather.forecast && weather.forecast.length > 1 ? weather.forecast : [];

  const formatDayLabel = (dateStr: string, index: number): string => {
    if (index === 0) return 'Today';
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    try {
      return new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(d);
    } catch {
      return dateStr.slice(5);
    }
  };

  return (
    <div
      className={`w-full h-full flex flex-col justify-center ${alignClass} px-3 py-2 overflow-hidden`}
      style={{ textShadow: '0 1px 12px rgba(0,0,0,0.45)' }}
    >
      <div
        className={`flex ${isVertical ? 'flex-col items-center gap-1' : 'flex-row items-center gap-3'}`}
      >
        <WeatherGlyph kind={info.icon} size={Math.max(24, Math.round(36 * scale))} />
        <span
          className="font-display font-light text-white leading-none tabular-nums"
          style={{ fontSize: `${Math.max(26, Math.round(52 * scale))}px` }}
        >
          {weather.temperature}°{weather.unit}
        </span>
      </div>

      <div
        className="flex flex-wrap items-center gap-x-2 text-white/80 mt-1.5"
        style={{
          fontSize: `${Math.max(11, Math.round(14 * scale))}px`,
          justifyContent:
            config.align === 'center'
              ? 'center'
              : config.align === 'right'
                ? 'flex-end'
                : 'flex-start',
        }}
      >
        <span className="whitespace-nowrap">{location.name || 'Current Location'}</span>
        <span aria-hidden="true" className="text-white/40">·</span>
        <span className="whitespace-nowrap">{info.label}</span>
      </div>

      <div
        className="flex flex-wrap items-center gap-x-2 text-white/60 tabular-nums mt-0.5"
        style={{
          fontSize: `${Math.max(10, Math.round(12 * scale))}px`,
          justifyContent:
            config.align === 'center'
              ? 'center'
              : config.align === 'right'
                ? 'flex-end'
                : 'flex-start',
        }}
      >
        <span className="whitespace-nowrap">
          H {weather.high}° / L {weather.low}°
        </span>
        <span aria-hidden="true" className="text-white/35">·</span>
        <span className="whitespace-nowrap">Humidity {weather.humidity}%</span>
        <span aria-hidden="true" className="text-white/35">·</span>
        <span className="whitespace-nowrap">
          Wind {weather.windSpeed} {weather.windUnit}
        </span>
      </div>

      {forecast.length > 0 && (
        <div
          className={`mt-2.5 pt-2 border-t border-white/15 w-full overflow-y-auto settings-scroll ${
            isVertical
              ? 'flex flex-col gap-1'
              : 'flex flex-row flex-wrap gap-x-3.5 gap-y-1.5'
          }`}
          style={{
            justifyContent:
              isVertical
                ? undefined
                : config.align === 'center'
                  ? 'center'
                  : config.align === 'right'
                    ? 'flex-end'
                    : 'flex-start',
            fontSize: `${Math.max(10, Math.round(11 * scale))}px`,
          }}
        >
          {forecast.map((day, idx) => {
            const dayInfo = describeWeatherCode(day.weatherCode, true);
            if (isVertical) {
              return (
                <div
                  key={day.date}
                  className="flex items-center justify-between gap-3 w-full text-white/80 tabular-nums"
                >
                  <span className="min-w-[40px] text-left text-white/70">
                    {formatDayLabel(day.date, idx)}
                  </span>
                  <WeatherGlyph kind={dayInfo.icon} size={Math.max(13, Math.round(14 * scale))} />
                  <span className="whitespace-nowrap text-right">
                    <span className="text-white/95">{day.high}°</span>
                    <span className="text-white/45"> / {day.low}°</span>
                  </span>
                </div>
              );
            }
            return (
              <div
                key={day.date}
                className="flex flex-col items-center gap-0.5 tabular-nums min-w-[38px]"
              >
                <span className="text-white/60 leading-none">
                  {formatDayLabel(day.date, idx)}
                </span>
                <div className="my-0.5">
                  <WeatherGlyph kind={dayInfo.icon} size={Math.max(13, Math.round(15 * scale))} />
                </div>
                <span className="leading-none whitespace-nowrap">
                  <span className="text-white/95">{day.high}°</span>
                  <span className="text-white/45"> {day.low}°</span>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
