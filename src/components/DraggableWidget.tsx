import type { MouseEvent as ReactMouseEvent, ReactNode, TouchEvent as ReactTouchEvent } from 'react';
import { Move, Scaling } from 'lucide-react';
import { WIDGET_LABELS, type WidgetConfig, type WidgetId } from '../types/dashboard';

interface DraggableWidgetProps {
  config: WidgetConfig;
  editMode: boolean;
  selected: boolean;
  onSelect: (id: WidgetId) => void;
  onUpdate: (id: WidgetId, patch: Partial<WidgetConfig>) => void;
  children: ReactNode;
  hiddenWhenEmpty?: boolean;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function snap(val: number): number {
  return Math.round(val / 2) * 2;
}

export function DraggableWidget({
  config,
  editMode,
  selected,
  onSelect,
  onUpdate,
  children,
  hiddenWhenEmpty,
}: DraggableWidgetProps) {
  if (!config.visible && !editMode) return null;
  if (hiddenWhenEmpty && !editMode) return null;

  const startInteraction = (mode: 'move' | 'resize', clientX: number, clientY: number) => {
    onSelect(config.id);
    const startX = clientX;
    const startY = clientY;
    const origX = config.x;
    const origY = config.y;
    const origW = config.w;
    const origH = config.h;
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;

    const handleMove = (curX: number, curY: number) => {
      const dxPct = ((curX - startX) / vw) * 100;
      const dyPct = ((curY - startY) / vh) * 100;

      if (mode === 'move') {
        const nextX = snap(clamp(origX + dxPct, 0, Math.max(0, 100 - origW)));
        const nextY = snap(clamp(origY + dyPct, 0, Math.max(0, 100 - origH)));
        onUpdate(config.id, { x: nextX, y: nextY });
      } else {
        const nextW = snap(clamp(origW + dxPct, 14, Math.max(14, 100 - origX)));
        const nextH = snap(clamp(origH + dyPct, 8, Math.max(8, 100 - origY)));
        onUpdate(config.id, { w: nextW, h: nextH });
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      e.preventDefault();
      handleMove(e.clientX, e.clientY);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 0) return;
      e.preventDefault();
      handleMove(e.touches[0].clientX, e.touches[0].clientY);
    };
    const cleanup = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', cleanup);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', cleanup);
      window.removeEventListener('touchcancel', cleanup);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', cleanup);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', cleanup);
    window.addEventListener('touchcancel', cleanup);
  };

  const handleMoveMouseDown = (e: ReactMouseEvent) => {
    if (!editMode) return;
    e.stopPropagation();
    e.preventDefault();
    startInteraction('move', e.clientX, e.clientY);
  };

  const handleMoveTouchStart = (e: ReactTouchEvent) => {
    if (!editMode || e.touches.length === 0) return;
    e.stopPropagation();
    startInteraction('move', e.touches[0].clientX, e.touches[0].clientY);
  };

  const handleResizeMouseDown = (e: ReactMouseEvent) => {
    if (!editMode) return;
    e.stopPropagation();
    e.preventDefault();
    startInteraction('resize', e.clientX, e.clientY);
  };

  const handleResizeTouchStart = (e: ReactTouchEvent) => {
    if (!editMode || e.touches.length === 0) return;
    e.stopPropagation();
    startInteraction('resize', e.touches[0].clientX, e.touches[0].clientY);
  };

  const surfaceClass =
    config.surface === 'translucent' ? 'widget-surface' : 'widget-surface-transparent';

  return (
    <div
      onMouseDown={editMode ? handleMoveMouseDown : undefined}
      onTouchStart={editMode ? handleMoveTouchStart : undefined}
      onClick={editMode ? (e) => { e.stopPropagation(); onSelect(config.id); } : undefined}
      className={`absolute rounded-xl transition-opacity duration-150 ${surfaceClass} ${
        editMode
          ? `cursor-move ${selected ? 'ring-2 ring-sky-400/90 border-sky-300/60 bg-slate-950/60' : 'ring-1 ring-dashed ring-white/35 bg-slate-950/35'}`
          : ''
      } ${!config.visible && editMode ? 'opacity-40' : 'opacity-100'}`}
      style={{
        left: `${config.x}%`,
        top: `${config.y}%`,
        width: `${config.w}%`,
        height: `${config.h}%`,
        zIndex: editMode ? (selected ? 30 : 20) : 10,
      }}
    >
      <div className={`w-full h-full overflow-hidden rounded-xl ${editMode ? 'pointer-events-none' : ''}`}>
        {children}
      </div>

      {editMode && (
        <>
          <div className="absolute -top-6 left-0 flex items-center gap-1.5 text-[11px] font-medium text-white/90 bg-slate-950/90 border border-white/15 px-2 py-0.5 rounded whitespace-nowrap pointer-events-none">
            <Move size={11} className="text-sky-300" />
            <span>{WIDGET_LABELS[config.id]}</span>
            {!config.visible && <span className="text-white/50">· Hidden</span>}
          </div>

          <button
            type="button"
            aria-label={`Resize ${WIDGET_LABELS[config.id]}`}
            onMouseDown={handleResizeMouseDown}
            onTouchStart={handleResizeTouchStart}
            className="absolute bottom-1 right-1 w-8 h-8 flex items-center justify-center rounded-md bg-slate-950/85 border border-white/25 text-white/85 hover:text-white hover:bg-sky-500/80 cursor-nwse-resize"
            style={{ zIndex: 40 }}
          >
            <Scaling size={14} />
          </button>
        </>
      )}
    </div>
  );
}
