import { useEffect, useRef, useState } from 'react';
import { getWallpaperById } from '../data/wallpapers';
import type { CustomPhoto, WallpaperId } from '../types/dashboard';

interface WallpaperLayerProps {
  wallpaperId: WallpaperId;
  scrimOpacity: number;
  legacyMode: boolean;
  matrixSpeed: 'slow' | 'normal';
  customPhotos: CustomPhoto[];
  drivePhotos: CustomPhoto[];
  googlePhotos: CustomPhoto[];
  albumIntervalSec: number;
  albumFit?: 'cover' | 'contain';
  albumOrder?: 'sequential' | 'shuffle';
  albumMotion?: 'drift' | 'static';
  albumTransition?: 'fade' | 'none';
  albumBackdrop?: 'dark' | 'blur';
  albumBrightness?: number;
}

const MATRIX_CHARS = 'アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789ABCDEF';

function MatrixRainCanvas({ legacyMode, speed }: { legacyMode: boolean; speed: 'slow' | 'normal' }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let lastDraw = 0;
    const fontSize = legacyMode ? 9 : 10;
    const colWidth = legacyMode ? 12 : 11;
    let columns = 0;
    let drops: number[] = [];

    const resize = () => {
      // Slightly scaled internal buffer on legacy iPads for silky performance
      const scale = legacyMode ? 0.75 : 1;
      const w = Math.max(1, Math.floor(window.innerWidth * scale));
      const h = Math.max(1, Math.floor(window.innerHeight * scale));
      canvas.width = w;
      canvas.height = h;
      columns = Math.ceil(w / colWidth);
      drops = Array.from({ length: columns }, () => Math.floor(Math.random() * -50));
      ctx.fillStyle = '#030805';
      ctx.fillRect(0, 0, w, h);
    };

    resize();
    window.addEventListener('resize', resize);

    const frameInterval = legacyMode
      ? speed === 'slow' ? 140 : 100
      : speed === 'slow' ? 92 : 60;

    const drawFrame = (now: number) => {
      rafId = window.requestAnimationFrame(drawFrame);
      if (now - lastDraw < frameInterval) return;
      lastDraw = now;

      ctx.fillStyle = 'rgba(3, 8, 5, 0.095)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.font = `${fontSize}px "JetBrains Mono", monospace`;
      for (let i = 0; i < drops.length; i++) {
        const ch = MATRIX_CHARS.charAt(Math.floor(Math.random() * MATRIX_CHARS.length));
        const x = i * colWidth;
        const y = drops[i] * fontSize;

        // Subtle phosphor head & finer trailing emerald glyphs
        ctx.fillStyle = Math.random() > 0.94 ? '#bbf7d0' : 'rgba(34, 197, 94, 0.85)';
        ctx.fillText(ch, x, y);

        if (y > canvas.height && Math.random() > 0.978) {
          drops[i] = 0;
        }
        drops[i]++;
      }
    };

    if (prefersReduced) {
      // Static calm Matrix frame
      for (let pass = 0; pass < 24; pass++) {
        drawFrame(pass * 200);
      }
      window.cancelAnimationFrame(rafId);
    } else {
      rafId = window.requestAnimationFrame(drawFrame);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [legacyMode, speed]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute top-0 left-0 w-full h-full block bg-[#030805]"
    />
  );
}

function StarfieldCanvas({ legacyMode }: { legacyMode: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let lastDraw = 0;
    const starCount = legacyMode ? 65 : 140;
    let stars: Array<{ x: number; y: number; z: number; size: number }> = [];

    const resize = () => {
      const scale = legacyMode ? 0.75 : 1;
      canvas.width = Math.max(1, Math.floor(window.innerWidth * scale));
      canvas.height = Math.max(1, Math.floor(window.innerHeight * scale));
      stars = Array.from({ length: starCount }, () => ({
        x: (Math.random() - 0.5) * canvas.width,
        y: (Math.random() - 0.5) * canvas.height,
        z: Math.random() * canvas.width + 1,
        size: Math.random() * 1.6 + 0.4,
      }));
    };

    resize();
    window.addEventListener('resize', resize);

    const frameInterval = legacyMode ? 75 : 36;
    const step = (now: number) => {
      rafId = window.requestAnimationFrame(step);
      if (now - lastDraw < frameInterval) return;
      lastDraw = now;

      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;

      ctx.fillStyle = '#05070e';
      ctx.fillRect(0, 0, w, h);

      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        s.z -= legacyMode ? 2.2 : 2.8;
        if (s.z <= 1) {
          s.x = (Math.random() - 0.5) * w;
          s.y = (Math.random() - 0.5) * h;
          s.z = w;
        }
        const k = 260 / s.z;
        const px = s.x * k + cx;
        const py = s.y * k + cy;
        if (px < 0 || px > w || py < 0 || py > h) continue;
        const alpha = Math.min(0.9, Math.max(0.15, (1 - s.z / w) * 1.1));
        const r = Math.max(0.6, s.size * (1 - s.z / w) * 1.8);
        ctx.fillStyle = `rgba(226, 232, 240, ${alpha.toFixed(2)})`;
        ctx.fillRect(px, py, r, r);
      }
    };

    if (prefersReduced) {
      step(100);
      window.cancelAnimationFrame(rafId);
    } else {
      rafId = window.requestAnimationFrame(step);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [legacyMode]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute top-0 left-0 w-full h-full block bg-[#05070e]"
    />
  );
}

export function WallpaperLayer({
  wallpaperId,
  scrimOpacity,
  legacyMode,
  matrixSpeed,
  customPhotos,
  drivePhotos,
  googlePhotos,
  albumIntervalSec,
  albumFit = 'cover',
  albumOrder = 'sequential',
  albumMotion = 'drift',
  albumTransition = 'fade',
  albumBackdrop = 'dark',
  albumBrightness = 100,
}: WallpaperLayerProps) {
  const def = getWallpaperById(wallpaperId);
  const [albumIndex, setAlbumIndex] = useState(0);
  const [prevPhoto, setPrevPhoto] = useState<CustomPhoto | null>(null);
  const [fadingIn, setFadingIn] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [shuffleOrder, setShuffleOrder] = useState<number[]>([]);

  const isSlideshow =
    wallpaperId === 'google-photos' ||
    wallpaperId === 'google-album' ||
    wallpaperId === 'custom-album';

  const slideshowPhotos =
    wallpaperId === 'google-photos'
      ? googlePhotos
      : wallpaperId === 'google-album'
        ? drivePhotos
        : wallpaperId === 'custom-album'
          ? customPhotos
          : [];

  // Recompute Fisher-Yates shuffle order when photo list length or order mode changes
  useEffect(() => {
    const len = slideshowPhotos.length;
    if (len === 0) {
      setShuffleOrder([]);
      return;
    }
    const indices = Array.from({ length: len }, (_, i) => i);
    if (albumOrder === 'shuffle' && len > 1) {
      for (let i = len - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = indices[i];
        indices[i] = indices[j];
        indices[j] = tmp;
      }
    }
    setShuffleOrder(indices);
    setAlbumIndex(0);
  }, [slideshowPhotos.length, albumOrder, wallpaperId]);

  const activePhoto =
    slideshowPhotos.length > 0
      ? slideshowPhotos[
          (shuffleOrder.length === slideshowPhotos.length
            ? shuffleOrder[albumIndex % shuffleOrder.length]
            : albumIndex % slideshowPhotos.length)
        ] || null
      : null;

  const activePhotoRef = useRef<CustomPhoto | null>(null);
  useEffect(() => {
    if (activePhoto && activePhotoRef.current && activePhotoRef.current.id !== activePhoto.id) {
      if (albumTransition === 'fade') {
        const previous = activePhotoRef.current;
        setPrevPhoto(previous);
        setFadingIn(false);
        const raf = window.requestAnimationFrame(() => {
          setFadingIn(true);
        });
        const clearTimer = window.setTimeout(() => {
          setPrevPhoto(null);
          setFadingIn(false);
        }, 950);
        activePhotoRef.current = activePhoto;
        return () => {
          window.cancelAnimationFrame(raf);
          window.clearTimeout(clearTimer);
        };
      }
      setPrevPhoto(null);
      setFadingIn(false);
    }
    activePhotoRef.current = activePhoto;
  }, [activePhoto, albumTransition]);

  useEffect(() => {
    setImgFailed(false);
  }, [wallpaperId, albumIndex]);

  useEffect(() => {
    if (!isSlideshow || slideshowPhotos.length <= 1) {
      return;
    }
    const ms = Math.max(8, albumIntervalSec) * 1000;
    const timer = window.setInterval(() => {
      setAlbumIndex((idx) => (idx + 1) % slideshowPhotos.length);
    }, ms);
    return () => window.clearInterval(timer);
  }, [isSlideshow, slideshowPhotos.length, albumIntervalSec]);

  const clampedBrightness = Math.max(0.35, Math.min(1, albumBrightness / 100));
  const useBlurBackdrop = albumFit === 'contain' && albumBackdrop === 'blur' && !legacyMode;
  const imgFitClass = albumFit === 'contain' ? 'object-contain' : 'object-cover';
  const getMotionClass = (idx: number) =>
    albumMotion === 'drift' && albumFit === 'cover'
      ? idx % 2 === 0
        ? 'wp-drift-a'
        : 'wp-drift-b'
      : '';

  return (
    <div
      className="fixed top-0 left-0 w-full h-full overflow-hidden pointer-events-none"
      style={{ zIndex: 0 }}
      aria-hidden="true"
    >
      {wallpaperId === 'matrix-rain' && (
        <MatrixRainCanvas legacyMode={legacyMode} speed={matrixSpeed} />
      )}

      {wallpaperId === 'starfield' && <StarfieldCanvas legacyMode={legacyMode} />}

      {wallpaperId === 'tron-grid' && (
        <div className="absolute top-0 left-0 w-full h-full bg-[#04070d] overflow-hidden">
          <div
            className="absolute left-0 right-0 -top-[56px] bottom-0 wp-tron-scroll"
          />
          <div
            className={`absolute top-0 left-0 w-full h-full ${legacyMode ? '' : 'wp-ambient-glow'}`}
            style={{
              background:
                'radial-gradient(ellipse at 50% 0%, rgba(14, 116, 144, 0.34) 0%, rgba(4, 7, 13, 0) 68%)',
            }}
          />
        </div>
      )}

      {wallpaperId === 'outrun-sunset' && (
        <div className="absolute top-0 left-0 w-full h-full bg-outrun-sunset overflow-hidden">
          <div
            className={`absolute top-0 left-0 w-full h-full ${legacyMode ? '' : 'wp-ambient-glow'}`}
            style={{
              background:
                'radial-gradient(circle at 50% 56%, rgba(251, 146, 60, 0.24) 0%, rgba(190, 24, 93, 0.14) 38%, rgba(15, 10, 30, 0) 66%)',
            }}
          />
          <div className="outrun-sun wp-outrun-sun-motion" />
          <div
            className="absolute left-0 right-0 bottom-0 h-[33%] overflow-hidden"
            style={{
              background:
                'linear-gradient(180deg, rgba(12, 9, 24, 0.92) 0%, rgba(6, 4, 11, 0.98) 100%)',
              borderTop: '1px solid rgba(236, 72, 153, 0.35)',
            }}
          >
            <div className="absolute left-0 right-0 -top-[56px] bottom-0 wp-outrun-grid-scroll opacity-70" />
          </div>
        </div>
      )}

      {wallpaperId === 'obsidian' && (
        <div className="absolute top-0 left-0 w-full h-full bg-[#07090d] overflow-hidden">
          <div className="absolute -top-[20%] -left-[10%] w-[65vw] h-[65vw] rounded-full wp-obsidian-orb-1" />
          {!legacyMode && (
            <div className="absolute -bottom-[22%] -right-[12%] w-[60vw] h-[60vw] rounded-full wp-obsidian-orb-2" />
          )}
        </div>
      )}

      {isSlideshow && (
        <div className="absolute top-0 left-0 w-full h-full bg-[#07090d] overflow-hidden">
          {activePhoto && !imgFailed ? (
            <>
              {useBlurBackdrop && (
                <img
                  key={`bg-${activePhoto.id}`}
                  src={activePhoto.url}
                  alt=""
                  referrerPolicy="no-referrer"
                  aria-hidden="true"
                  className="absolute top-0 left-0 w-full h-full object-cover"
                  style={{
                    opacity: clampedBrightness * 0.45,
                    filter: 'blur(26px)',
                    transform: 'scale(1.12)',
                  }}
                />
              )}
              {prevPhoto && albumTransition === 'fade' && (
                <img
                  key={`prev-${prevPhoto.id}`}
                  src={prevPhoto.url}
                  alt=""
                  referrerPolicy="no-referrer"
                  aria-hidden="true"
                  className={`absolute top-0 left-0 w-full h-full ${imgFitClass}`}
                  style={{
                    opacity: fadingIn ? 0 : clampedBrightness,
                    transition: 'opacity 900ms ease',
                  }}
                />
              )}
              <img
                key={activePhoto.id}
                src={activePhoto.url}
                alt={activePhoto.name}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className={`absolute top-0 left-0 w-full h-full ${imgFitClass} ${getMotionClass(albumIndex)}`}
                style={{
                  opacity: clampedBrightness,
                  transition: albumTransition === 'fade' ? 'opacity 900ms ease' : undefined,
                }}
              />
            </>
          ) : (
            <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-br from-[#0f172a] via-[#090d16] to-[#04060a]">
              <div className="absolute -top-[20%] -left-[10%] w-[65vw] h-[65vw] rounded-full wp-obsidian-orb-1" />
            </div>
          )}
        </div>
      )}

      {def.image && !def.isPortraitPoster && !imgFailed && (
        <img
          key={def.id}
          src={def.image}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`absolute top-0 left-0 w-full h-full object-cover ${
            def.id === 'dune-arrakis'
              ? 'wp-drift-b'
              : def.id === 'interstellar'
                ? 'wp-drift-c'
                : 'wp-drift-a'
          }`}
        />
      )}

      {def.image && def.isPortraitPoster && !imgFailed && (
        <div className="absolute top-0 left-0 w-full h-full bg-[#090b10] flex items-center justify-center overflow-hidden">
          <div
            className={`absolute top-0 left-0 w-full h-full ${legacyMode ? '' : 'wp-ambient-glow'}`}
            style={{
              background:
                def.id === 'poster-monolith'
                  ? 'radial-gradient(ellipse at center, rgba(245, 158, 11, 0.16) 0%, rgba(9, 11, 16, 0) 68%)'
                  : 'radial-gradient(ellipse at center, rgba(56, 189, 248, 0.14) 0%, rgba(9, 11, 16, 0) 68%)',
            }}
          />
          <img
            key={def.id}
            src={def.image}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="relative h-full w-auto max-w-full object-contain opacity-90 wp-poster-breathe"
          />
        </div>
      )}

      {imgFailed && (
        <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-br from-[#111827] via-[#090d16] to-[#05070b]" />
      )}

      {/* Measured contrast scrim for crisp legibility across all wallpapers */}
      <div
        className="absolute top-0 left-0 w-full h-full"
        style={{ backgroundColor: `rgba(5, 7, 12, ${scrimOpacity.toFixed(2)})` }}
      />
      <div
        className="absolute top-0 left-0 w-full h-full"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(0,0,0,0) 35%, rgba(0,0,0,0.48) 100%)',
        }}
      />
    </div>
  );
}
