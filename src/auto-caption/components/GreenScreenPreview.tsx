import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ImageOverlayItem, PreviewOverlayThumbItem, SubtitleStyle, WordItem } from '../types';
import { groupGreenScreenWords } from '../utils/wordSplitter';
import { DualScriptText } from './DualScriptText';
import { PreviewOverlayLayer, OverlayTransformPatch } from './PreviewOverlayLayer';

interface GreenScreenPreviewProps {
  sampleWords: WordItem[];
  activeWordIndex: number;
  style: SubtitleStyle;
  aspectType: '9:16' | '16:9' | '1:1' | '4:5';
  videoUrl?: string;
  greenScreenBgClips?: ImageOverlayItem[];
  bgOverlayItems?: PreviewOverlayThumbItem[];
  foregroundOverlays?: PreviewOverlayThumbItem[];
  onBgTransformChange?: (id: string, patch: OverlayTransformPatch) => void;
  onOverlayTransformChange?: (id: string, patch: OverlayTransformPatch) => void;
  currentTime?: number;
  isPlaying?: boolean;
  onStyleChange?: (newStyle: SubtitleStyle) => void;
  onPausePreview?: () => void;
}

function darkenHex(hex: string, factor: number): string {
  const clean = (hex || '#ffffff').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = Math.max(0, Math.min(255, Math.round(parseInt(full.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(full.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(full.slice(4, 6), 16) * factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b
    .toString(16)
    .padStart(2, '0')}`;
}

const EMPTY_BG_CLIPS: ImageOverlayItem[] = [];

export interface Text3dPreviewLayerProps {
  sampleWords: WordItem[];
  activeWordIndex: number;
  style: SubtitleStyle;
  aspectType: '9:16' | '16:9' | '1:1' | '4:5';
  isPlaying?: boolean;
  zIndexClass?: string;
}

export const Text3dPreviewLayer: React.FC<Text3dPreviewLayerProps> = ({
  sampleWords,
  activeWordIndex,
  style,
  aspectType,
  isPlaying = false,
  zIndexClass = 'z-10',
}) => {
  const groups = useMemo(() => groupGreenScreenWords(sampleWords), [sampleWords]);
  const activeWordId = sampleWords[activeWordIndex]?.id;
  const activeGroup = useMemo(
    () =>
      groups.find((g) => g.some((w) => w.id === activeWordId)) ||
      groups[0] ||
      sampleWords.slice(0, 2),
    [groups, activeWordId, sampleWords]
  );

  const defaultYPct = style.animationMode === 'text_3d' ? 68 : 36;
  const yPct = Math.max(14, Math.min(86, Number(style.greenScreenYPercent ?? defaultYPct)));
  const xPct = Math.max(10, Math.min(90, Number(style.greenScreenTextXPercent ?? 50)));

  const textHex = style.baseColor || '#ffffff';
  const activeHex = style.activeColor || '#ffe600';
  const outlineHex = style.outlineColor || '#05070d';
  const glowHex = style.glowColor || '#00f5d4';

  const sliderSize = Math.max(80, Math.min(130, Number(style.fontSize) || 88));
  const previewScale =
    aspectType === '16:9'
      ? 0.34
      : aspectType === '1:1'
      ? 0.34
      : aspectType === '4:5'
      ? 0.33
      : 0.32;
  const lineJoinChars = activeGroup.map((w) => w.word).join(' ').length;
  const shouldStack =
    activeGroup.length >= 2 &&
    (((aspectType === '9:16' || aspectType === '4:5') && lineJoinChars > 10) ||
      lineJoinChars > 15);
  const previewLines = shouldStack
    ? activeGroup.length === 2
      ? [[activeGroup[0]], [activeGroup[1]]]
      : [activeGroup.slice(0, 2), activeGroup.slice(2)]
    : [activeGroup];

  const maxLineChars = Math.max(4, ...previewLines.map((ln) => ln.map((w) => w.word).join(' ').length));
  const targetPreviewPx = Math.round(sliderSize * previewScale);
  const previewFontSize = Math.max(
    22,
    Math.min(targetPreviewPx, Math.round((aspectType === '16:9' ? 300 : 218) / (maxLineChars * 0.62)))
  );

  const cleanHex = (textHex.replace('#', '') + '000000').slice(0, 6);
  const isDarkText =
    parseInt(cleanHex.slice(0, 2), 16) < 40 &&
    parseInt(cleanHex.slice(2, 4), 16) < 40 &&
    parseInt(cleanHex.slice(4, 6), 16) < 40;
  const extrudeMid = isDarkText ? '#475569' : darkenHex(textHex, 0.54);
  const extrudeDeep = isDarkText ? '#1e293b' : darkenHex(textHex, 0.28);

  const outlinePx = Math.max(2, Math.min(18, Number(style.outlineWidth ?? 6)));
  const glowPx = Math.max(6, Math.min(36, Number(style.glowSize ?? 18)));
  const previewStrokePx = Math.max(1, Number((outlinePx * 0.42).toFixed(2)));
  const [pulsePhase, setPulsePhase] = useState(0);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => {
      setPulsePhase((p) => (p + 1) % 2);
    }, 520);
    return () => clearInterval(timer);
  }, [isPlaying]);

  return (
    <div
      className={`absolute w-[94%] ${zIndexClass} pointer-events-none select-none flex flex-col items-center justify-center gap-0.5 transition-all duration-150`}
      style={{
        left: `${xPct}%`,
        top: `${yPct}%`,
        transform: 'translate(-50%, -50%) perspective(480px) rotateX(8deg) rotateY(-4deg)',
        fontFamily: `"${style.fontFamily}", sans-serif`,
      }}
    >
      {previewLines.map((lineWords, lIdx) => (
        <div
          key={lIdx}
          className="flex flex-nowrap items-center justify-center gap-1.5 max-w-full"
        >
          {lineWords.map((item) => {
            const isAct = item.id === activeWordId;
            const wordGlow = isAct ? activeHex : glowHex;
            const haloBlur1 = Math.round(glowPx * (pulsePhase === 0 ? 0.55 : 0.85));
            const haloBlur2 = Math.round(glowPx * (pulsePhase === 0 ? 1.1 : 1.55));
            const extrudeShadow = [
              `1px 1.2px 0 ${extrudeMid}`,
              `2px 2.4px 0 ${extrudeMid}`,
              `3px 3.6px 0 ${extrudeDeep}`,
              `4px 4.8px 0 ${extrudeDeep}`,
              `5px 6px 0 ${outlineHex}`,
              `0 0 ${haloBlur1}px ${wordGlow}`,
              `0 0 ${haloBlur2}px ${wordGlow}`,
            ].join(', ');

            return (
              <span
                key={item.id}
                className="inline-block font-black whitespace-nowrap transition-all duration-300"
                style={{
                  fontSize: `${previewFontSize}px`,
                  lineHeight: 1.06,
                  color: isAct ? activeHex : textHex,
                  WebkitTextStroke: `${previewStrokePx}px ${outlineHex}`,
                  paintOrder: 'stroke fill',
                  textShadow: extrudeShadow,
                  transform: isAct ? 'scale(1.06)' : 'scale(1.01)',
                  letterSpacing: '-0.01em',
                }}
              >
                <DualScriptText text={item.word} bengaliFont={style.fontFamily} />
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
};

export const GreenScreenPreview: React.FC<GreenScreenPreviewProps> = ({
  sampleWords,
  activeWordIndex,
  style,
  aspectType,
  videoUrl,
  greenScreenBgClips = EMPTY_BG_CLIPS,
  bgOverlayItems,
  foregroundOverlays,
  onBgTransformChange,
  onOverlayTransformChange,
  currentTime = 0,
  isPlaying = false,
  onStyleChange,
  onPausePreview,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rawFrameRef = useRef<{
    imageData: ImageData;
    width: number;
    height: number;
    cornerRgb: [number, number, number];
  } | null>(null);
  const [hasKeyedPresenter, setHasKeyedPresenter] = useState(false);
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: 270,
    height: 480,
  });
  const [isDragging, setIsDragging] = useState(false);
  const [dragMode, setDragMode] = useState<'move' | 'resize'>('move');
  const dragStartRef = useRef<{
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    initialOffX: number;
    initialOffY: number;
    initialScale: number;
    centerClientX: number;
    centerClientY: number;
    initDist: number;
    lastOffX: number;
    lastOffY: number;
    lastScale: number;
  } | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const pendingStylePatchRef = useRef<Partial<SubtitleStyle> | null>(null);
  const latestStyleRef = useRef(style);
  latestStyleRef.current = style;
  const onStyleChangeRef = useRef(onStyleChange);
  onStyleChangeRef.current = onStyleChange;

  const flushPendingStylePatch = () => {
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    const patch = pendingStylePatchRef.current;
    if (patch && onStyleChangeRef.current) {
      pendingStylePatchRef.current = null;
      const next = { ...latestStyleRef.current, ...patch };
      latestStyleRef.current = next;
      onStyleChangeRef.current(next);
    }
  };

  useEffect(() => {
    return () => {
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      pendingStylePatchRef.current = null;
      dragStartRef.current = null;
    };
  }, []);

  // Monitor rendered thumbnail dimensions to accurately translate video pixel offsets
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let rafId = 0;
    const updateSize = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const width = el.clientWidth;
        const height = el.clientHeight;
        if (width > 0 && height > 0) {
          setContainerSize((prev) =>
            Math.abs(prev.width - width) <= 1 && Math.abs(prev.height - height) <= 1
              ? prev
              : { width, height }
          );
        }
      });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  // Extract a single representative frame once per videoUrl
  useEffect(() => {
    let cancelled = false;
    rawFrameRef.current = null;
    setHasKeyedPresenter((prev) => (prev ? false : prev));

    if (!videoUrl) return;

    const video = document.createElement('video');
    if (!videoUrl.startsWith('blob:') && !videoUrl.startsWith('data:')) {
      video.crossOrigin = 'anonymous';
    }
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = videoUrl;

    const captureFrame = () => {
      if (cancelled) return;
      try {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        if (!vw || !vh) return;

        const maxSide = 360;
        const scale = Math.min(1, maxSide / Math.max(vw, vh));
        const cw = Math.max(64, Math.round(vw * scale));
        const ch = Math.max(64, Math.round(vh * scale));

        const off = document.createElement('canvas');
        off.width = cw;
        off.height = ch;
        const ctx = off.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;

        ctx.drawImage(video, 0, 0, cw, ch);
        const imgData = ctx.getImageData(0, 0, cw, ch);

        // Sample average top-left & top-right corner pixels for auto chroma key
        const d = imgData.data;
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let cnt = 0;
        const samplePts: Array<[number, number]> = [
          [4, 4],
          [8, 4],
          [4, 8],
          [cw - 5, 4],
          [cw - 9, 4],
          [cw - 5, 8],
        ];
        for (const [sx, sy] of samplePts) {
          const idx = (Math.max(0, Math.min(ch - 1, sy)) * cw + Math.max(0, Math.min(cw - 1, sx))) * 4;
          sumR += d[idx];
          sumG += d[idx + 1];
          sumB += d[idx + 2];
          cnt++;
        }
        const cornerRgb: [number, number, number] = [
          Math.round(sumR / Math.max(1, cnt)),
          Math.round(sumG / Math.max(1, cnt)),
          Math.round(sumB / Math.max(1, cnt)),
        ];

        rawFrameRef.current = { imageData: imgData, width: cw, height: ch, cornerRgb };
        setHasKeyedPresenter((prev) => (prev ? prev : true));
      } catch {
        // Fallback silently to studio silhouette if cross-origin prevents pixel access
      }
    };

    const handleLoaded = () => {
      const targetTime =
        Number.isFinite(video.duration) && video.duration > 0.6 ? 0.35 : 0.05;
      try {
        video.currentTime = targetTime;
      } catch {
        captureFrame();
      }
    };

    const handleSeeked = () => {
      captureFrame();
    };

    video.addEventListener('loadeddata', handleLoaded, { once: true });
    video.addEventListener('seeked', handleSeeked, { once: true });
    video.addEventListener('canplay', handleLoaded, { once: true });

    const safetyTimer = setTimeout(() => {
      if (!cancelled && !rawFrameRef.current && video.readyState >= 2) {
        handleLoaded();
      }
    }, 800);

    return () => {
      cancelled = true;
      clearTimeout(safetyTimer);
      video.removeEventListener('loadeddata', handleLoaded);
      video.removeEventListener('seeked', handleSeeked);
      video.removeEventListener('canplay', handleLoaded);
      video.src = '';
    };
  }, [videoUrl]);

  // Run fast live chroma-key + despill pass whenever key sliders change
  useEffect(() => {
    const raw = rawFrameRef.current;
    const canvas = canvasRef.current;
    if (!hasKeyedPresenter || !raw || !canvas) return;

    canvas.width = raw.width;
    canvas.height = raw.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const out = new ImageData(new Uint8ClampedArray(raw.imageData.data), raw.width, raw.height);
    const data = out.data;

    const mode = style.greenScreenKeyColor || 'auto';
    let keyR = 0;
    let keyG = 255;
    let keyB = 0;
    if (mode === 'blue') {
      keyR = 0;
      keyG = 70;
      keyB = 255;
    } else if (mode === 'auto') {
      const [cr, cg, cb] = raw.cornerRgb;
      const greenDominant = cg > cr + 20 && cg > cb + 18;
      const blueDominant = cb > cr + 20 && cb > cg + 15;
      if (greenDominant || blueDominant) {
        keyR = cr;
        keyG = cg;
        keyB = cb;
      }
    }

    const sim = Math.max(0.02, Math.min(0.45, Number(style.greenScreenSimilarity ?? 0.08)));
    const blend = Math.max(0.02, Math.min(0.22, Number(style.greenScreenBlend ?? 0.08)));
    const simDist = sim * 441.67; // sqrt(255^2 * 3)
    const blendDist = blend * 441.67;
    const isBlueKey = mode === 'blue' || (mode === 'auto' && keyB > keyG + 15);

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const dr = r - keyR;
      const dg = g - keyG;
      const db = b - keyB;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);

      if (dist < simDist) {
        data[i + 3] = 0;
      } else if (dist < simDist + blendDist) {
        const t = (dist - simDist) / Math.max(1, blendDist);
        data[i + 3] = Math.round(t * 255);
      }

      // Soft edge despill
      if (data[i + 3] > 0) {
        if (!isBlueKey && g > Math.max(r, b)) {
          data[i + 1] = Math.round(g * 0.5 + Math.max(r, b) * 0.5);
        } else if (isBlueKey && b > Math.max(r, g)) {
          data[i + 2] = Math.round(b * 0.5 + Math.max(r, g) * 0.5);
        }
      }
    }

    ctx.putImageData(out, 0, 0);
  }, [
    hasKeyedPresenter,
    style.greenScreenKeyColor,
    style.greenScreenSimilarity,
    style.greenScreenBlend,
  ]);

  const bgType = style.greenScreenBgType || 'gradient';
  const bgColor1 = style.greenScreenBgColor || '#0f172a';
  const bgColor2 = style.greenScreenBgColor2 || '#1e1b4b';

  // Compute live thumbnail translate coordinates from 1080p video space
  const baseW = aspectType === '16:9' ? 1920 : 1080;
  const baseH =
    aspectType === '16:9'
      ? 1080
      : aspectType === '1:1'
      ? 1080
      : aspectType === '4:5'
      ? 1350
      : 1920;
  const ratioX = containerSize.width > 0 ? containerSize.width / baseW : 0.25;
  const ratioY = containerSize.height > 0 ? containerSize.height / baseH : 0.25;

  const fgScale = Math.max(0.35, Math.min(2.2, Number(style.greenScreenScale ?? 1.0)));
  const rawOffX = Number(style.greenScreenOffsetX ?? 0);
  const rawOffY = Number(style.greenScreenOffsetY ?? 0);

  const tx = Math.round(rawOffX * ratioX);
  const ty = Math.round(rawOffY * ratioY);

  // Direct drag & corner-resize handlers on thumbnail
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    onPausePreview?.();
    if (!onStyleChange) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setDragMode('move');
    dragStartRef.current = {
      mode: 'move',
      startX: e.clientX,
      startY: e.clientY,
      initialOffX: rawOffX,
      initialOffY: rawOffY,
      initialScale: fgScale,
      centerClientX: e.clientX,
      centerClientY: e.clientY,
      initDist: 1,
      lastOffX: rawOffX,
      lastOffY: rawOffY,
      lastScale: fgScale,
    };
    setIsDragging(true);
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    onPausePreview?.();
    if (!onStyleChange) return;
    e.stopPropagation();
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const rect = containerRef.current?.getBoundingClientRect();
    const raw = rawFrameRef.current;
    const fitRatio = raw
      ? Math.min(containerSize.width / raw.width, containerSize.height / raw.height)
      : 1;
    const baseH = raw ? raw.height * fitRatio : containerSize.height * 0.72;
    const curH = baseH * fgScale;
    const centerClientX = rect ? rect.left + containerSize.width / 2 + tx : e.clientX;
    const centerClientY = rect ? rect.top + containerSize.height + ty - curH / 2 : e.clientY;
    const initDist = Math.max(24, Math.hypot(e.clientX - centerClientX, e.clientY - centerClientY));

    setDragMode('resize');
    dragStartRef.current = {
      mode: 'resize',
      startX: e.clientX,
      startY: e.clientY,
      initialOffX: rawOffX,
      initialOffY: rawOffY,
      initialScale: fgScale,
      centerClientX,
      centerClientY,
      initDist,
      lastOffX: rawOffX,
      lastOffY: rawOffY,
      lastScale: fgScale,
    };
    setIsDragging(true);
  };

  const scheduleStylePatch = (patch: Partial<SubtitleStyle>) => {
    pendingStylePatchRef.current = patch;
    if (dragRafRef.current === null) {
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = null;
        const p = pendingStylePatchRef.current;
        if (p && onStyleChangeRef.current) {
          pendingStylePatchRef.current = null;
          const next = { ...latestStyleRef.current, ...p };
          latestStyleRef.current = next;
          onStyleChangeRef.current(next);
        }
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!isDragging || !dragStartRef.current || !onStyleChange) return;
    const d = dragStartRef.current;
    if (d.mode === 'resize') {
      e.stopPropagation();
      const curDist = Math.hypot(e.clientX - d.centerClientX, e.clientY - d.centerClientY);
      const nextScale = Math.max(
        0.35,
        Math.min(2.2, Number((d.initialScale * (curDist / d.initDist)).toFixed(2)))
      );
      if (nextScale === d.lastScale) return;
      d.lastScale = nextScale;
      scheduleStylePatch({ greenScreenScale: nextScale });
      return;
    }

    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;

    const deltaX = Math.round(dx / Math.max(0.05, ratioX));
    const deltaY = Math.round(dy / Math.max(0.05, ratioY));

    const nextX = Math.max(-800, Math.min(800, d.initialOffX + deltaX));
    const nextY = Math.max(-600, Math.min(600, d.initialOffY + deltaY));
    if (nextX === d.lastOffX && nextY === d.lastOffY) return;
    d.lastOffX = nextX;
    d.lastOffY = nextY;

    scheduleStylePatch({
      greenScreenOffsetX: nextX,
      greenScreenOffsetY: nextY,
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (isDragging) {
      flushPendingStylePatch();
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      setIsDragging(false);
      dragStartRef.current = null;
    }
  };

  const handleDoubleClick = () => {
    if (onStyleChange) {
      onStyleChange({
        ...style,
        greenScreenScale: 1.0,
        greenScreenOffsetX: 0,
        greenScreenOffsetY: 0,
      });
    }
  };

  void greenScreenBgClips;

  const bgBlurPct =
    bgType === 'image' && style.greenScreenBgImage
      ? Math.max(0, Math.min(100, Number(style.greenScreenBgBlur ?? 0)))
      : 0;
  const bgBlurPx =
    bgBlurPct > 0
      ? Number(((bgBlurPct / 100) * 28 * Math.min(ratioX, ratioY)).toFixed(2))
      : 0;

  const backgroundStyle: React.CSSProperties =
    bgType === 'image' && style.greenScreenBgImage
      ? {
          backgroundImage: `url(${style.greenScreenBgImage})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          ...(bgBlurPx > 0 ? { filter: `blur(${bgBlurPx}px)`, transform: 'scale(1.06)' } : {}),
        }
      : bgType === 'solid'
      ? { backgroundColor: bgColor1 }
      : {
          backgroundImage: `radial-gradient(circle at 50% 34%, ${bgColor2} 0%, ${bgColor1} 82%)`,
        };

  return (
    <div
      ref={containerRef}
      onClick={() => onPausePreview?.()}
      className="relative w-full h-full flex-1 flex flex-col justify-between overflow-hidden rounded-xl select-none"
    >
      {/* Layer 1A: Studio Background (isolated so custom image blur never affects text or presenter) */}
      <div
        className="pointer-events-none absolute inset-0 z-0"
        style={backgroundStyle}
      />

      {/* Layer 1B: Active Timestamp Background Clip (Natural Aspect Ratio — No Forced Zoom/Crop) */}
      <PreviewOverlayLayer
        overlays={bgOverlayItems}
        currentTime={currentTime}
        aspectType={aspectType}
        zIndexClass="z-[1]"
        variant="bg"
        renderMode="media"
      />

      {/* Layer 2: Behind-Person Huge 3D Animated Lighting Text */}
      <Text3dPreviewLayer
        sampleWords={sampleWords}
        activeWordIndex={activeWordIndex}
        style={style}
        aspectType={aspectType}
        isPlaying={isPlaying}
        zIndexClass="z-10"
      />

      {/* Layer 3: Chroma-Keyed Presenter Cutout IN FRONT OF Caption with Live Scale & Move */}
      {!style.isAudioSource && (
        <div className="absolute inset-0 z-20 pointer-events-none flex items-end justify-center overflow-hidden">
          <div
            className={`relative w-full h-full flex items-end justify-center select-none ${
              onStyleChange
                ? 'pointer-events-auto cursor-grab active:cursor-grabbing'
                : 'pointer-events-none'
            } ${
              isDragging
                ? 'ring-1 ring-cyan-400/80'
                : 'hover:ring-1 hover:ring-cyan-500/40'
            }`}
            style={{
              transform: `translate3d(${tx}px, ${ty}px, 0) scale(${fgScale})`,
              transformOrigin: 'bottom center',
              transition: isDragging ? 'none' : 'transform 100ms ease-out',
            }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onDoubleClick={handleDoubleClick}
            title="Drag presenter to move · Drag corners to resize · Double-click to reset."
          >
            {hasKeyedPresenter ? (
              <canvas
                ref={canvasRef}
                className="w-full h-full object-contain object-bottom drop-shadow-[0_12px_24px_rgba(0,0,0,0.65)]"
              />
            ) : (
              <svg
                viewBox="0 0 220 260"
                className="w-[62%] h-[68%] opacity-90 drop-shadow-[0_10px_24px_rgba(0,0,0,0.85)]"
                fill="none"
              >
                <defs>
                  <linearGradient id="gsSilhouetteGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#334155" />
                    <stop offset="100%" stopColor="#0f172a" />
                  </linearGradient>
                </defs>
                <circle cx="110" cy="64" r="34" fill="url(#gsSilhouetteGrad)" stroke="#475569" strokeWidth="2" />
                <path
                  d="M42 260 C42 178 68 126 110 126 C152 126 178 178 178 260 Z"
                  fill="url(#gsSilhouetteGrad)"
                  stroke="#475569"
                  strokeWidth="2"
                />
              </svg>
            )}

          </div>
        </div>
      )}

      {/* Layer 3B: Interactive Border, Drag & Resize Controls for Active BG Clip */}
      <PreviewOverlayLayer
        overlays={bgOverlayItems}
        currentTime={currentTime}
        aspectType={aspectType}
        zIndexClass="z-[24]"
        variant="bg"
        renderMode="controls"
        onTransformChange={onBgTransformChange}
        onInteractionStart={onPausePreview}
      />

      {/* Layer 3C: Foreground Overlay Static Thumbnails (~5-6 KB) with Interactive Border, Drag & Resize */}
      <PreviewOverlayLayer
        overlays={foregroundOverlays}
        currentTime={currentTime}
        aspectType={aspectType}
        zIndexClass="z-[26]"
        variant="overlay"
        renderMode="full"
        onTransformChange={onOverlayTransformChange}
        onInteractionStart={onPausePreview}
      />

      {/* Interactive 4-Corner Presenter Resize Handles (clamped inside preview so corners always stay grabbable) */}
      {!style.isAudioSource &&
        onStyleChange &&
        (() => {
          const raw = rawFrameRef.current;
          const fitRatio = raw
            ? Math.min(containerSize.width / raw.width, containerSize.height / raw.height)
            : 1;
          const baseW = raw ? raw.width * fitRatio : containerSize.width * 0.62;
          const baseH = raw ? raw.height * fitRatio : containerSize.height * 0.72;
          const curW = baseW * fgScale;
          const curH = baseH * fgScale;
          const anchorX = containerSize.width / 2 + tx;
          const anchorY = containerSize.height + ty;

          const visLeft = Math.max(6, Math.min(containerSize.width - 30, anchorX - curW / 2));
          const visRight = Math.min(containerSize.width - 6, Math.max(visLeft + 24, anchorX + curW / 2));
          const visTop = Math.max(6, Math.min(containerSize.height - 30, anchorY - curH));
          const visBottom = Math.min(containerSize.height - 6, Math.max(visTop + 24, anchorY));
          const boxW = Math.max(24, visRight - visLeft);
          const boxH = Math.max(24, visBottom - visTop);

          return (
            <div
              style={{
                position: 'absolute',
                left: `${visLeft}px`,
                top: `${visTop}px`,
                width: `${boxW}px`,
                height: `${boxH}px`,
                zIndex: 25,
                pointerEvents: 'none',
              }}
              className={`rounded-lg border border-dashed transition-colors ${
                isDragging && dragMode === 'resize'
                  ? 'border-amber-300/90'
                  : 'border-cyan-400/40'
              }`}
            >
              {(
                [
                  { key: 'tl', pos: '-top-2 -left-2 cursor-nwse-resize' },
                  { key: 'tr', pos: '-top-2 -right-2 cursor-nesw-resize' },
                  { key: 'bl', pos: '-bottom-2 -left-2 cursor-nesw-resize' },
                  { key: 'br', pos: '-bottom-2 -right-2 cursor-nwse-resize' },
                ] as const
              ).map((c) => (
                <button
                  key={c.key}
                  type="button"
                  title="Drag corner to resize Presenter"
                  onPointerDown={handleResizePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  style={{ touchAction: 'none', pointerEvents: 'auto' }}
                  className={`absolute ${c.pos} w-4 h-4 rounded-full bg-amber-300 hover:bg-amber-200 border-2 border-slate-950 shadow-md transition-transform hover:scale-110`}
                />
              ))}
            </div>
          );
        })()}

    </div>
  );
};

