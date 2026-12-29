import { useEffect, useState } from 'react';

interface SleepOverlayProps {
  clock24h: boolean;
  showSeconds: boolean;
  timezone?: string;
  brightness: number; // 8 - 45
  onWake: () => void;
}

function formatSleepTime(date: Date, clock24h: boolean, showSeconds: boolean, timezone?: string): string {
  const options: Intl.DateTimeFormatOptions = {
    hour: clock24h ? '2-digit' : 'numeric',
    minute: '2-digit',
    hour12: !clock24h,
  };
  if (showSeconds) options.second = '2-digit';
  if (timezone) options.timeZone = timezone;
  try {
    return new Intl.DateTimeFormat(clock24h ? 'en-GB' : 'en-US', options)
      .format(date)
      .replace(/\s?(AM|PM)$/i, '');
  } catch {
    const h = date.getHours();
    const m = String(date.getMinutes()).padStart(2, '0');
    const hh = clock24h ? String(h).padStart(2, '0') : String(h % 12 || 12);
    const sec = showSeconds ? `:${String(date.getSeconds()).padStart(2, '0')}` : '';
    return `${hh}:${m}${sec}`;
  }
}

function pickRandomPosition(): { left: number; top: number } {
  // Keep well inside viewport edges so big clock digits never clip on landscape or portrait iPads
  const left = 12 + Math.random() * 76;
  const top = 16 + Math.random() * 68;
  return { left, top };
}

export function SleepOverlay({
  clock24h,
  showSeconds,
  timezone,
  brightness,
  onWake,
}: SleepOverlayProps) {
  const [now, setNow] = useState(() => new Date());
  const [pos, setPos] = useState(() => ({ left: 50, top: 50 }));

  useEffect(() => {
    const tick = window.setInterval(() => setNow(new Date()), showSeconds ? 1000 : 15000);
    return () => window.clearInterval(tick);
  }, [showSeconds]);

  useEffect(() => {
    const drift = window.setInterval(() => {
      setPos(pickRandomPosition());
    }, 45000);
    return () => window.clearInterval(drift);
  }, []);

  const safeOpacity = Math.max(0.08, Math.min(0.45, brightness / 100));
  const timeText = formatSleepTime(now, clock24h, showSeconds, timezone);

  return (
    <button
      type="button"
      onClick={onWake}
      aria-label="Wake dashboard"
      className="fixed top-0 left-0 w-full h-full bg-black border-0 p-0 cursor-pointer overflow-hidden"
      style={{ zIndex: 80 }}
    >
      <span
        className="font-display font-light tracking-tight text-white tabular-nums whitespace-nowrap select-none"
        style={{
          position: 'absolute',
          left: `${pos.left.toFixed(1)}%`,
          top: `${pos.top.toFixed(1)}%`,
          transform: 'translate(-50%, -50%)',
          fontSize: 'clamp(58px, 16vw, 176px)',
          lineHeight: 1,
          opacity: safeOpacity,
          transition: 'left 3s ease, top 3s ease, opacity 600ms ease',
        }}
      >
        {timeText}
      </span>
    </button>
  );
}
