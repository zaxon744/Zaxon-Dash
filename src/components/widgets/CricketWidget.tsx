import type { LiveCricketMatch, WidgetConfig } from '../../types/dashboard';

interface CricketWidgetProps {
  config: WidgetConfig;
  globalFontScale: number;
  matches: LiveCricketMatch[];
  editMode: boolean;
}

export function CricketWidget({
  config,
  globalFontScale,
  matches,
  editMode,
}: CricketWidgetProps) {
  const scale = config.fontScale * globalFontScale;
  const isVertical = config.orientation === 'vertical';

  // Per user request: completely blank when no India Men's Senior Team or IPL match is live.
  if (matches.length === 0) {
    if (!editMode) return null;
    return (
      <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center text-white/50">
        <span className="text-xs font-medium text-white/75">
          Live Cricket (India Men / IPL)
        </span>
        <span className="text-[11px] mt-1">
          Hidden automatically when no live match is active.
        </span>
      </div>
    );
  }

  const primary = matches[0];

  return (
    <div className="w-full h-full flex flex-col justify-center p-4 overflow-hidden">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10 shrink-0">
        <span
          className="text-white/75 font-medium truncate"
          style={{ fontSize: `${Math.max(11, Math.round(13 * scale))}px` }}
        >
          {primary.series}
          {primary.matchType ? ` · ${primary.matchType}` : ''}
        </span>
        <span
          className="text-emerald-300 font-medium whitespace-nowrap shrink-0"
          style={{ fontSize: `${Math.max(10, Math.round(12 * scale))}px` }}
        >
          Live
        </span>
      </div>

      <div
        className={`flex ${isVertical ? 'flex-col gap-2' : 'flex-row items-center justify-between gap-6'} pt-3`}
      >
        {primary.teams.map((team, idx) => (
          <div
            key={`${primary.id}-${team.shortName}-${idx}`}
            className="flex items-baseline justify-between gap-3 min-w-0 flex-1"
          >
            <span
              className="font-display font-medium text-white truncate"
              style={{ fontSize: `${Math.max(14, Math.round(20 * scale))}px` }}
            >
              {team.shortName}
            </span>
            <span
              className="font-mono-tabular font-semibold text-white whitespace-nowrap"
              style={{ fontSize: `${Math.max(14, Math.round(20 * scale))}px` }}
            >
              {team.score || '—'}
            </span>
          </div>
        ))}
      </div>

      <div
        className="text-white/70 truncate mt-2"
        style={{ fontSize: `${Math.max(11, Math.round(13 * scale))}px` }}
      >
        {primary.status}
        {primary.venue ? ` · ${primary.venue}` : ''}
      </div>
    </div>
  );
}
