import { useEffect, useState } from 'react';
import type { WidgetConfig } from '../../types/dashboard';

interface ClockWidgetProps {
  config: WidgetConfig;
  globalFontScale: number;
  clock24h: boolean;
  showSeconds: boolean;
  showDate: boolean;
  timezone?: string;
}

export function ClockWidget({
  config,
  globalFontScale,
  clock24h,
  showSeconds,
  showDate,
  timezone,
}: ClockWidgetProps) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const intervalMs = showSeconds ? 1000 : 15000;
    const id = window.setInterval(() => {
      setNow(new Date());
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [showSeconds]);

  const scale = config.fontScale * globalFontScale;

  const formatTime = () => {
    try {
      const opts: Intl.DateTimeFormatOptions = {
        hour: clock24h ? '2-digit' : 'numeric',
        minute: '2-digit',
        hour12: !clock24h,
        ...(showSeconds ? { second: '2-digit' } : {}),
        ...(timezone ? { timeZone: timezone } : {}),
      };
      const parts = new Intl.DateTimeFormat('en-US', opts).formatToParts(now);
      const timeStr = parts
        .filter((p) => p.type !== 'dayPeriod' && !(p.type === 'literal' && p.value.trim() === ''))
        .map((p) => p.value)
        .join('')
        .trim();
      const period = parts.find((p) => p.type === 'dayPeriod')?.value || '';
      return { timeStr, period };
    } catch {
      const h = now.getHours();
      const m = String(now.getMinutes()).padStart(2, '0');
      const s = String(now.getSeconds()).padStart(2, '0');
      if (clock24h) {
        return { timeStr: `${String(h).padStart(2, '0')}:${m}${showSeconds ? `:${s}` : ''}`, period: '' };
      }
      const h12 = h % 12 || 12;
      return {
        timeStr: `${h12}:${m}${showSeconds ? `:${s}` : ''}`,
        period: h >= 12 ? 'PM' : 'AM',
      };
    }
  };

  const formatDate = () => {
    try {
      return new Intl.DateTimeFormat('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        ...(timezone ? { timeZone: timezone } : {}),
      }).format(now);
    } catch {
      return now.toDateString();
    }
  };

  const { timeStr, period } = formatTime();
  const isHorizontal = config.orientation === 'horizontal';
  const alignClass =
    config.align === 'center'
      ? 'items-center text-center'
      : config.align === 'right'
        ? 'items-end text-right'
        : 'items-start text-left';

  const justifyClass =
    config.align === 'center'
      ? 'justify-center'
      : config.align === 'right'
        ? 'justify-end'
        : 'justify-start';

  return (
    <div
      className={`w-full h-full flex ${isHorizontal ? `flex-row flex-wrap items-baseline gap-x-5 gap-y-1 ${justifyClass}` : `flex-col justify-center ${alignClass}`} px-2 py-1 overflow-hidden`}
    >
      <div className="flex items-baseline gap-2 leading-none">
        <span
          className="font-display font-light tracking-tight text-white tabular-nums whitespace-nowrap"
          style={{
            fontSize: `${Math.max(28, Math.round(78 * scale))}px`,
            textShadow: '0 2px 18px rgba(0,0,0,0.45)',
          }}
        >
          {timeStr}
        </span>
        {!clock24h && period && (
          <span
            className="font-display font-normal text-white/70 whitespace-nowrap"
            style={{ fontSize: `${Math.max(14, Math.round(22 * scale))}px` }}
          >
            {period}
          </span>
        )}
      </div>

      {showDate && (
        <div
          className="font-display font-normal text-white/80 tracking-wide whitespace-nowrap truncate max-w-full"
          style={{
            fontSize: `${Math.max(13, Math.round(20 * scale))}px`,
            marginTop: isHorizontal ? 0 : `${Math.round(6 * scale)}px`,
            textShadow: '0 1px 12px rgba(0,0,0,0.5)',
          }}
        >
          {formatDate()}
        </div>
      )}
    </div>
  );
}
