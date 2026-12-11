import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AiCaptionBlock, AiCaptionPlan, PreviewOverlayThumbItem } from '../types';
import { RotateCw, AlertCircle } from 'lucide-react';
import { DualScriptText } from './DualScriptText';
import { PreviewOverlayLayer, OverlayTransformPatch } from './PreviewOverlayLayer';

interface AiAnimatedPreviewProps {
  plan: AiCaptionPlan | null | undefined;
  aspectType: '9:16' | '16:9' | '1:1' | '4:5';
  duration: number;
  videoThumbUrl?: string | null;
  overlays?: PreviewOverlayThumbItem[];
  onOverlayTransformChange?: (id: string, patch: OverlayTransformPatch) => void;
  isPlaying: boolean;
  isAnalyzing: boolean;
  useLighting?: boolean;
  analyzeError?: string | null;
  emojiOverlay?: React.ReactNode;
  onRetryAnalyze?: () => void;
  onOpenAddCredits?: () => void;
  onPausePreview?: () => void;
}

function resolvePreviewCoords(
  block: AiCaptionBlock,
  aspectType: '9:16' | '16:9' | '1:1' | '4:5'
): { xPct: number; yPct: number; maxWidthPct: number } {
  const isLandscape = aspectType === '16:9';
  let xPct = typeof block.xPercent === 'number' && Number.isFinite(block.xPercent) ? block.xPercent : NaN;
  let yPct = typeof block.yPercent === 'number' && Number.isFinite(block.yPercent) ? block.yPercent : NaN;

  if (!Number.isFinite(xPct) || !Number.isFinite(yPct)) {
    const fallbackX = block.align === 'left' ? 30 : block.align === 'right' ? 70 : 50;
    let fallbackY = 50;
    switch (block.zone) {
      case 'top_safe':
        fallbackY = 14;
        break;
      case 'upper_mid':
        fallbackY = isLandscape ? 28 : 29;
        break;
      case 'center':
        fallbackY = 50;
        break;
      case 'lower_mid':
        fallbackY = isLandscape ? 69 : 68;
        break;
      case 'left_card':
        xPct = 26;
        fallbackY = isLandscape ? 58 : 55;
        break;
      case 'right_card':
        xPct = 74;
        fallbackY = isLandscape ? 58 : 55;
        break;
      case 'bottom_safe':
        fallbackY = isLandscape ? 85 : 83;
        break;
    }
    if (!Number.isFinite(xPct)) xPct = fallbackX;
    if (!Number.isFinite(yPct)) yPct = fallbackY;
  }

  xPct = Math.max(16, Math.min(84, xPct));
  yPct = Math.max(11, Math.min(87, yPct));
  const nearestEdgeMargin = Math.max(17, Math.min(xPct, 100 - xPct) - 5);
  const maxWidthPct = Math.min(88, Math.max(34, Math.round(nearestEdgeMargin * 2)));

  return { xPct, yPct, maxWidthPct };
}

function darkenHex(hex: string, factor = 0.34): string {
  const clean = (hex || '#ffffff').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#1e293b';
  const r = Math.max(12, Math.round(parseInt(clean.slice(0, 2), 16) * factor));
  const g = Math.max(14, Math.round(parseInt(clean.slice(2, 4), 16) * factor));
  const b = Math.max(20, Math.round(parseInt(clean.slice(4, 6), 16) * factor));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function isDarkHex(hex: string | undefined): boolean {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex.trim())) return false;
  const h = hex.trim().slice(1);
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const maxCh = Math.max(r, g, b);
  const minCh = Math.min(r, g, b);
  if (maxCh <= 0.22) return true;
  const sat = maxCh === 0 ? 0 : (maxCh - minCh) / maxCh;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum < 0.14 && sat < 0.35;
}

function derivePreviewContrastingGlow(textHex: string | undefined): string {
  if (!textHex || !/^#[0-9a-fA-F]{6}$/.test(textHex.trim())) return '#00f5d4';
  if (isDarkHex(textHex)) return '#00f5d4';
  const hStr = textHex.trim().slice(1);
  const r = parseInt(hStr.slice(0, 2), 16) / 255;
  const g = parseInt(hStr.slice(2, 4), 16) / 255;
  const b = parseInt(hStr.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : l > 0.5 ? d / (2 - max - min) : d / (max + min);
  if (s < 0.16 && l >= 0.72) return '#00f5d4';
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  if (h >= 38 && h <= 72) return '#ff2e74';
  if (h > 72 && h <= 168) return '#00c8ff';
  if (h > 168 && h <= 255) return '#d946ef';
  if (h >= 295 && h <= 346) return '#00e5ff';
  if (h > 346 || h < 22) return '#00e5ff';
  if (h >= 22 && h < 38) return '#00e5ff';
  return '#00f5d4';
}

interface PreviewToken {
  id: string;
  word: string;
  start: number;
  end: number;
  isBadge?: boolean;
  wordIdx: number;
}

function buildPreviewLayoutLines(
  block: AiCaptionBlock,
  isLarge: boolean,
  isMedium: boolean,
  forceSingleLine = false
): PreviewToken[][] {
  const tokens: PreviewToken[] = [];
  const rawSuffix = typeof block.suffix === 'string' ? block.suffix.trim() : '';
  const safeSuffix = /^[?!]$/.test(rawSuffix) ? rawSuffix : '';
  block.words.forEach((w, idx) => {
    const isLast = idx === block.words.length - 1;
    const text =
      isLast && safeSuffix && !/[?？!।]$/.test(w.word) ? `${w.word}${safeSuffix}` : w.word;
    tokens.push({ id: w.id, word: text, start: w.start, end: w.end, wordIdx: idx });
  });

  if (tokens.length <= 1 || forceSingleLine) return tokens.length ? [tokens] : [];
  const totalChars = tokens.map((t) => t.word).join(' ').length;
  const shouldTwoLines =
    block.layoutMode === 'multi_line' ||
    (isLarge && (tokens.length >= 3 || totalChars > 13)) ||
    (isMedium && (tokens.length >= 4 || totalChars > 18)) ||
    (!isLarge && !isMedium && (tokens.length >= 4 || totalChars > 21));

  if (!shouldTwoLines || (tokens.length === 2 && totalChars <= 10)) {
    return [tokens];
  }

  let bestSplit = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < tokens.length; i++) {
    const l1 = tokens.slice(0, i).map((t) => t.word).join(' ').length;
    const l2 = tokens.slice(i).map((t) => t.word).join(' ').length;
    const diff = Math.abs(l1 - l2);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestSplit = i;
    }
  }
  return [tokens.slice(0, bestSplit), tokens.slice(bestSplit)];
}

const PREVIEW_SPARKLE_SLOTS: Array<{
  leftPct: number;
  topPct: number;
  kind: 'star' | 'dot';
  sizePx: number;
  speed: number;
  phase: number;
}> = [
  { leftPct: -10, topPct: 8, kind: 'dot', sizePx: 6, speed: 6.2, phase: 0.2 },
  { leftPct: 108, topPct: 12, kind: 'dot', sizePx: 5.5, speed: 5.5, phase: 1.4 },
  { leftPct: -13, topPct: 68, kind: 'dot', sizePx: 4.5, speed: 7.0, phase: 2.3 },
  { leftPct: 111, topPct: 66, kind: 'dot', sizePx: 4.5, speed: 6.4, phase: 3.1 },
  { leftPct: 18, topPct: -14, kind: 'dot', sizePx: 4, speed: 5.8, phase: 0.9 },
  { leftPct: 84, topPct: -12, kind: 'dot', sizePx: 5, speed: 6.8, phase: 2.0 },
  { leftPct: 12, topPct: 106, kind: 'dot', sizePx: 4.5, speed: 5.9, phase: 3.7 },
  { leftPct: 88, topPct: 104, kind: 'dot', sizePx: 4, speed: 6.6, phase: 1.1 },
];

function computeBlockTransform(
  block: AiCaptionBlock,
  currentTime: number
): { opacity: number; transform: string; filter?: string } {
  const elapsed = currentTime - block.start;
  const remaining = block.end - currentTime;
  const inDur = Math.min(0.22, Math.max(0.09, (block.end - block.start) * 0.36));
  const outDur = Math.min(0.20, Math.max(0.085, (block.end - block.start) * 0.34));

  const baseRotZ = Number(block.rotateDeg) || 0;
  const baseTiltX = Number(block.tiltXDeg) || 0;
  const baseTiltY = Number(block.tiltYDeg) || 0;
  const isFlip3d = block.effect3d === 'flip_3d';

  let opacity = 1;
  let tx = 0;
  let ty = 0;
  let sx = 1;
  let sy = 1;
  let rotZ = baseRotZ;
  let rotX = baseTiltX;
  let rotY = baseTiltY;
  let skewX = 0;
  let blurPx = 0;

  if (elapsed < inDur) {
    const p = Math.max(0, Math.min(1, elapsed / inDur));
    const ease = 1 - Math.pow(1 - p, 3);
    opacity = Math.min(1, p * 1.6);

    if (isFlip3d && block.inAnimation !== 'swing_in' && block.inAnimation !== 'glitch_in') {
      const startFry = baseTiltY >= 0 ? baseTiltY - 64 : baseTiltY + 64;
      const overFry = baseTiltY >= 0 ? baseTiltY + 10 : baseTiltY - 10;
      rotY =
        p < 0.6
          ? startFry + (p / 0.6) * (overFry - startFry)
          : overFry + ((p - 0.6) / 0.4) * (baseTiltY - overFry);
      rotX = baseTiltX + (1 - ease) * 14;
      const sc = p < 0.6 ? 0.86 + (p / 0.6) * 0.19 : 1.05 - ((p - 0.6) / 0.4) * 0.05;
      sx = sc;
      sy = sc;
    } else {
      switch (block.inAnimation) {
        case 'pop_bounce': {
          const sc = p < 0.6 ? 0.6 + (p / 0.6) * 0.52 : 1.12 - ((p - 0.6) / 0.4) * 0.12;
          sx = sc;
          sy = sc;
          break;
        }
        case 'zoom_in': {
          const sc = 0.4 + ease * 0.64;
          sx = sc;
          sy = sc;
          break;
        }
        case 'zoom_slam': {
          const sc = p < 0.6 ? 1.72 - (p / 0.6) * 0.77 : 0.95 + ((p - 0.6) / 0.4) * 0.05;
          sx = sc;
          sy = sc;
          break;
        }
        case 'elastic_drop': {
          ty = -(1 - ease) * 26;
          sx = p < 0.55 ? 1.08 - (p / 0.55) * 0.12 : 0.96 + ((p - 0.55) / 0.45) * 0.04;
          sy = p < 0.55 ? 0.86 + (p / 0.55) * 0.24 : 1.10 - ((p - 0.55) / 0.45) * 0.10;
          break;
        }
        case 'flip_in': {
          sy = p < 0.6 ? 0.18 + (p / 0.6) * 0.90 : 1.08 - ((p - 0.6) / 0.4) * 0.08;
          rotX = p < 0.6 ? baseTiltX + 32 - (p / 0.6) * 36 : baseTiltX - 4 + ((p - 0.6) / 0.4) * 4;
          rotZ = p < 0.6 ? baseRotZ - 6 + (p / 0.6) * 7 : baseRotZ + 1 - ((p - 0.6) / 0.4) * 1;
          break;
        }
        case 'swing_in': {
          rotZ = p < 0.6 ? baseRotZ - 14 + (p / 0.6) * 18 : baseRotZ + 4 - ((p - 0.6) / 0.4) * 4;
          const sc = 0.78 + ease * 0.22;
          sx = sc;
          sy = sc;
          break;
        }
        case 'blur_focus': {
          blurPx = (1 - ease) * 8;
          const sc = 1.14 - ease * 0.14;
          sx = sc;
          sy = sc;
          break;
        }
        case 'glitch_in': {
          skewX = p < 0.5 ? -20 : p < 0.85 ? 12 : 0;
          tx = p < 0.4 ? -4 : p < 0.75 ? 4 : 0;
          sx = p < 0.5 ? 1.12 : 1.0;
          sy = p < 0.5 ? 0.92 : 1.0;
          break;
        }
        case 'slide_up':
          ty = (1 - ease) * 22;
          break;
        case 'slide_down':
          ty = -(1 - ease) * 22;
          break;
        case 'slide_left':
          tx = (1 - ease) * 28;
          break;
        case 'slide_right':
          tx = -(1 - ease) * 28;
          break;
        case 'fade':
        case 'typewriter':
        default:
          break;
      }
    }
  } else if (remaining < outDur) {
    const p = Math.max(0, Math.min(1, remaining / outDur));
    opacity = p;
    switch (block.outAnimation) {
      case 'slide_down':
        ty = (1 - p) * 18;
        break;
      case 'slide_up':
        ty = -(1 - p) * 18;
        break;
      case 'slide_left':
        tx = -(1 - p) * 24;
        break;
      case 'slide_right':
        tx = (1 - p) * 24;
        break;
      case 'zoom_out':
      case 'pop_out': {
        const sc = 0.45 + p * 0.55;
        sx = sc;
        sy = sc;
        break;
      }
      case 'zoom_burst': {
        const sc = 1 + (1 - p) * 0.45;
        sx = sc;
        sy = sc;
        break;
      }
      case 'blur_out': {
        blurPx = (1 - p) * 8;
        const sc = 1 + (1 - p) * 0.08;
        sx = sc;
        sy = sc;
        break;
      }
      case 'flip_out': {
        sy = 0.12 + p * 0.88;
        rotX = baseTiltX - (1 - p) * 28;
        rotZ = baseRotZ + (1 - p) * 5;
        break;
      }
      case 'rotate_out': {
        rotZ = baseRotZ + (1 - p) * 12;
        const sc = 0.55 + p * 0.45;
        sx = sc;
        sy = sc;
        break;
      }
      case 'glitch_out': {
        skewX = (1 - p) * 22;
        sx = 1 + (1 - p) * 0.18;
        sy = 0.8 + p * 0.2;
        break;
      }
      case 'fade':
      default:
        break;
    }
  }

  return {
    opacity,
    transform: `perspective(420px) translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) rotateX(${rotX.toFixed(1)}deg) rotateY(${rotY.toFixed(1)}deg) rotate(${rotZ.toFixed(1)}deg) skewX(${skewX.toFixed(1)}deg) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`,
    filter: blurPx > 0.2 ? `blur(${blurPx.toFixed(1)}px)` : undefined,
  };
}

export const AiAnimatedPreview: React.FC<AiAnimatedPreviewProps> = ({
  plan,
  aspectType,
  duration,
  videoThumbUrl,
  overlays,
  onOverlayTransformChange,
  isPlaying,
  isAnalyzing,
  useLighting = false,
  analyzeError,
  emojiOverlay,
  onRetryAnalyze,
  onOpenAddCredits,
  onPausePreview,
}) => {
  const stageMaxWClass =
    aspectType === '16:9'
      ? 'max-w-[360px]'
      : aspectType === '1:1'
      ? 'max-w-[300px]'
      : aspectType === '4:5'
      ? 'max-w-[270px]'
      : 'max-w-[260px]';
  const stageAspectClass =
    aspectType === '16:9'
      ? 'aspect-[16/9] max-w-[360px]'
      : aspectType === '1:1'
      ? 'aspect-[1/1] max-w-[300px]'
      : aspectType === '4:5'
      ? 'aspect-[4/5] max-w-[270px]'
      : 'aspect-[9/16] max-w-[260px]';
  const totalDur = useMemo(() => {
    if (plan?.blocks && plan.blocks.length > 0) {
      const lastEnd = Math.max(...plan.blocks.map((b) => b.end));
      return Math.max(1.5, duration || lastEnd, lastEnd);
    }
    return Math.max(3, duration || 10);
  }, [plan, duration]);

  const [currentTime, setCurrentTime] = useState(0);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);

  useEffect(() => {
    setCurrentTime((prev) => (prev === 0 ? prev : 0));
    lastTsRef.current = null;
  }, [plan]);

  useEffect(() => {
    if (!isPlaying || isAnalyzing || !plan || plan.blocks.length === 0) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lastTsRef.current = null;
      return;
    }

    const tick = (now: number) => {
      if (lastTsRef.current !== null) {
        const dt = (now - lastTsRef.current) / 1000;
        setCurrentTime((prev) => {
          const next = prev + dt;
          return next > totalDur ? 0 : next;
        });
      }
      lastTsRef.current = now;
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lastTsRef.current = null;
    };
  }, [isPlaying, isAnalyzing, plan, totalDur]);

  if (isAnalyzing) {
    return (
      <div className="w-full flex flex-col items-center">
        <div
          className={`relative ${stageAspectClass} w-full mx-auto rounded-2xl bg-gradient-to-b from-[#0e1626] to-[#080d17] border border-[#00f5d4]/30 overflow-hidden shadow-2xl flex flex-col items-center justify-center text-center px-4 gap-3 p-3.5`}
        >
          <div className="w-10 h-10 rounded-full border-2 border-[#00f5d4]/30 border-t-[#00f5d4] animate-spin" />
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#00f5d4]">AI Analyzing Script & Rhythm...</p>
            <p className="text-[10px] text-slate-400">
              Detecting questions, answers, hooks, fonts & zones
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (analyzeError) {
    const isCreditErr = !/refund/i.test(analyzeError) && /credit/i.test(analyzeError);
    return (
      <div className="w-full flex flex-col items-center">
        <div
          className={`relative ${stageAspectClass} w-full mx-auto rounded-2xl bg-gradient-to-b from-[#0e1626] to-[#080d17] border border-[#00f5d4]/30 overflow-hidden shadow-2xl flex flex-col items-center justify-center text-center px-4 gap-2.5 p-3.5`}
        >
          <AlertCircle className="w-7 h-7 text-amber-400" />
          <p className="text-[11px] text-amber-200 leading-relaxed max-w-[220px]">{analyzeError}</p>
          <div className="flex items-center gap-2">
            {isCreditErr && onOpenAddCredits ? (
              <button
                type="button"
                onClick={onOpenAddCredits}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00f5d4]/20 hover:bg-[#00f5d4]/30 text-[#00f5d4] text-[11px] font-semibold border border-[#00f5d4]/40 cursor-pointer"
              >
                <span>Add Credits</span>
              </button>
            ) : null}
            {onRetryAnalyze && (
              <button
                type="button"
                onClick={onRetryAnalyze}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold border border-slate-700 cursor-pointer"
              >
                <RotateCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!plan || plan.blocks.length === 0) {
    return (
      <div className="w-full flex flex-col items-center">
        <div
          className={`relative ${stageAspectClass} w-full mx-auto rounded-2xl bg-gradient-to-b from-[#0e1626] to-[#080d17] border border-[#00f5d4]/30 overflow-hidden shadow-2xl flex flex-col items-center justify-center text-center px-4 gap-2 p-3.5`}
        >
          {videoThumbUrl && (
            <>
              <img
                src={videoThumbUrl}
                alt=""
                decoding="async"
                draggable={false}
                className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover z-0 opacity-55"
              />
              <div className="pointer-events-none absolute inset-0 bg-slate-950/45 z-[1]" />
            </>
          )}
          <div className="relative z-10 flex flex-col items-center gap-1.5">
            <p className="text-xs font-medium text-slate-100 drop-shadow">Select Size & Screen Pops above</p>
            <p className="text-[10px] text-slate-300 drop-shadow">Click Generate to preview your AI animated captions</p>
          </div>
        </div>
      </div>
    );
  }

  const planFormat = plan.format || 'small';
  const isLargePlan = planFormat === 'large';
  const isMediumPlan = planFormat === 'medium';
  const isSingleLinePlan = plan.popMode === 'single_line';
  const activeBlocks = plan.blocks.filter(
    (b) => currentTime >= b.start && currentTime <= b.end
  );
  const scaleFactor =
    aspectType === '16:9'
      ? 0.36
      : aspectType === '1:1'
      ? 0.42
      : aspectType === '4:5'
      ? 0.43
      : 0.44;
  const stagePx =
    aspectType === '16:9'
      ? 320
      : aspectType === '1:1'
      ? 270
      : aspectType === '4:5'
      ? 248
      : 228;

  return (
    <div className="w-full flex flex-col items-center">
      <div
        onClick={() => onPausePreview?.()}
        className={`relative ${stageAspectClass} w-full mx-auto rounded-2xl bg-gradient-to-b from-[#0e1626] to-[#080d17] border border-[#00f5d4]/30 overflow-hidden shadow-2xl flex flex-col justify-between p-3.5`}
      >
        {videoThumbUrl && (
          <>
            <img
              src={videoThumbUrl}
              alt=""
              decoding="async"
              draggable={false}
              className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover z-0"
            />
            <div className="pointer-events-none absolute inset-0 bg-black/20 z-[1]" />
          </>
        )}
        <PreviewOverlayLayer
          overlays={overlays}
          currentTime={currentTime}
          aspectType={aspectType}
          zIndexClass="z-[5]"
          renderMode="media"
        />
        <PreviewOverlayLayer
          overlays={overlays}
          currentTime={currentTime}
          aspectType={aspectType}
          zIndexClass="z-[25]"
          renderMode="controls"
          onTransformChange={onOverlayTransformChange}
          onInteractionStart={onPausePreview}
        />
        {emojiOverlay}
        {/* Live Timed Kinetic Stage */}
        <div className="pointer-events-none relative z-10 flex-1 w-full overflow-hidden">
        {activeBlocks.map((block) => {
          const { xPct, yPct, maxWidthPct } = resolvePreviewCoords(block, aspectType);
          const { opacity, transform, filter } = computeBlockTransform(block, currentTime);
          const applyLighting = Boolean(useLighting) && !block.boxBgColor;

          // Flexible 1-line OR balanced 2-line layout (or strict 1 horizontal line in 'single_line' mode!)
          const layoutLines = buildPreviewLayoutLines(block, isLargePlan, isMediumPlan, isSingleLinePlan);
          const longestLineChars = Math.max(
            2,
            ...layoutLines.map((ln) => ln.map((t) => t.word).join(' ').length)
          );
          const isWordByWord =
            (block.entryMode === 'word_by_word' || block.inAnimation === 'typewriter') &&
            block.words.length > 1;
          const visibleLines = isWordByWord
            ? layoutLines
                .map((ln) => ln.filter((tok) => tok.isBadge || tok.wordIdx === 0 || currentTime >= tok.start))
                .filter((ln) => ln.length > 0)
            : layoutLines;

          const effWidthPct = maxWidthPct;
          const availPx = stagePx * (effWidthPct / 100);
          const basePreviewPx = Math.round(
            block.fontSize * scaleFactor * (isLargePlan ? 0.90 : isMediumPlan ? 0.92 : 0.92)
          );
          const maxFitPx = Math.floor(availPx / Math.max(2.5, longestLineChars * 0.56));
          const previewPx = Math.max(
            isLargePlan ? 16 : isMediumPlan ? 13 : 11,
            Math.min(basePreviewPx, maxFitPx)
          );

          const emphasisSet = new Set(block.emphasisWordIds || []);
          const hasExtrude3d =
            !block.boxBgColor && (block.effect3d === 'extrude' || block.effect3d === 'isometric_pop');

          const lightingColor =
            block.lightingColor ||
            block.glowColor ||
            derivePreviewContrastingGlow(block.textColor);
          const sparkleScale = isLargePlan ? 1 : isMediumPlan ? 0.85 : 0.72;
          const elapsed = Math.max(0, currentTime - block.start);
          const blockDur = Math.max(0.18, block.end - block.start);
          const beamPulse = 0.34 + 0.14 * Math.sin(elapsed * 5.2);
          const sweepDur = Math.min(0.48, Math.max(0.22, blockDur * 0.62));
          const sweepProgress = elapsed / sweepDur;
          const showSweep = applyLighting && sweepProgress >= 0 && sweepProgress <= 1;

          const renderWordToken = (tok: PreviewToken) => {
            if (tok.isBadge) {
              const badgeOutline = block.outlineColor || '#050b14';
              return (
                <span
                  key={tok.id}
                  className="font-extrabold mr-0.5 inline-block whitespace-nowrap"
                  style={{
                    color: block.highlightColor,
                    WebkitTextStroke: !block.boxBgColor ? `1.8px ${badgeOutline}` : undefined,
                    paintOrder: !block.boxBgColor ? 'stroke fill' : undefined,
                    textShadow: !block.boxBgColor ? '0 2px 4px rgba(0,0,0,0.9)' : undefined,
                  }}
                >
                  {tok.word}
                </span>
              );
            }

            const isSpokenActive = currentTime >= tok.start && currentTime <= tok.end;
            const isEmph = emphasisSet.has(tok.id);
            const isSingleWordBlock = block.words.length === 1;
            const wordColor =
              !isSingleWordBlock && (isSpokenActive || isEmph)
                ? block.highlightColor
                : block.textColor;
            const wordIsDark = !block.boxBgColor && isDarkHex(wordColor);

            // Always apply crisp high-contrast solid outline on unboxed words so every letter is ultra-clear
            const effOutlineColor = block.boxBgColor
              ? undefined
              : block.outlineColor
              ? block.outlineColor
              : wordIsDark
              ? '#ffffff'
              : '#050b14';
            const strokePx = effOutlineColor
              ? Math.max(
                  1.7,
                  Math.min(
                    3.4,
                    (block.outlineWidth || (wordIsDark ? 6 : isLargePlan ? 5 : 4)) *
                      (isLargePlan ? 0.48 : 0.44)
                  )
                )
              : 0;

            const extrudeBaseHex = wordIsDark
              ? effOutlineColor || '#cbd5e1'
              : wordColor;
            const extrudeShade = wordIsDark
              ? darkenHex(extrudeBaseHex, 0.72)
              : darkenHex(extrudeBaseHex, 0.34);
            const extrudeDeep = wordIsDark
              ? darkenHex(extrudeBaseHex, 0.45)
              : darkenHex(extrudeBaseHex, 0.16);
            const extrudeShadow = hasExtrude3d
              ? `1px 1.2px 0 ${extrudeShade}, 2px 2.4px 0 ${extrudeShade}, 3px 3.6px 0 ${extrudeDeep}, 4px 4.8px 0 ${wordIsDark ? '#475569' : '#05070d'}`
              : '';

            const hasSubtleGlow =
              !block.boxBgColor &&
              !applyLighting &&
              (block.glowEffect === 'neon' || Boolean(block.glowColor));
            const effGlowColor = applyLighting
              ? lightingColor
              : block.glowColor || lightingColor;

            const crispDrop = '0 2px 5px rgba(0,0,0,0.92), 0 0 2px rgba(0,0,0,0.85)';
            const glowShadow = block.boxBgColor
              ? 'none'
              : applyLighting
              ? `0 0 6px ${effGlowColor}, 0 0 15px ${effGlowColor}cc, 0 0 26px ${effGlowColor}77, ${crispDrop}`
              : hasSubtleGlow
              ? `0 0 9px ${effGlowColor}aa, ${crispDrop}`
              : crispDrop;

            // Voice-synced word pop-in scale when word_by_word adds a new word
            let wordScale = isSpokenActive ? (isLargePlan ? 1.05 : 1.06) : 1;
            if (isWordByWord && tok.wordIdx > 0) {
              const wElapsed = currentTime - tok.start;
              if (wElapsed >= 0 && wElapsed < 0.14) {
                const wp = wElapsed / 0.14;
                wordScale = 1.16 - wp * 0.11;
              }
            }

            return (
              <span
                key={tok.id}
                className="inline-block whitespace-nowrap"
                style={{
                  color: wordColor,
                  transform: `scale(${wordScale.toFixed(3)})`,
                  WebkitTextStroke: effOutlineColor ? `${strokePx}px ${effOutlineColor}` : undefined,
                  paintOrder: effOutlineColor ? 'stroke fill' : undefined,
                  textShadow:
                    extrudeShadow && glowShadow !== 'none'
                      ? `${extrudeShadow}, ${glowShadow}`
                      : extrudeShadow || glowShadow,
                }}
              >
                <DualScriptText text={tok.word} bengaliFont={block.fontFamily} />
              </span>
            );
          };

          return (
            <div
              key={block.id}
              className="absolute pointer-events-none flex flex-col items-center justify-center text-center"
              style={{
                left: `${xPct}%`,
                top: `${yPct}%`,
                maxWidth: `${effWidthPct}%`,
                transform: 'translate(-50%, -50%)',
                opacity,
              }}
            >
              <div
                className={`relative transition-none flex flex-col items-center justify-center ${
                  isLargePlan
                    ? 'leading-[1.08] font-extrabold'
                    : 'leading-[1.16] font-bold'
                }`}
                style={{
                  transform,
                  filter,
                  transformStyle: 'preserve-3d',
                  fontFamily: `"${block.fontFamily}", sans-serif`,
                  fontSize: `${previewPx}px`,
                  backgroundColor: block.boxBgColor ? `${block.boxBgColor}e6` : 'transparent',
                  padding: block.boxBgColor ? '4px 10px' : '0px',
                  borderRadius: block.boxBgColor ? '8px' : '0px',
                  border: block.boxBgColor ? `1px solid ${block.highlightColor}66` : 'none',
                  boxShadow: block.boxBgColor ? '0 4px 14px rgba(0,0,0,0.45)' : 'none',
                }}
              >
                {/* Perimeter Lighting: Horizontal Backlight Bloom (only when Use Lighting Effect is checked) */}
                {applyLighting && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-x-3 top-1/2 -translate-y-1/2 h-[62%] rounded-full"
                    style={{
                      background: `radial-gradient(ellipse at center, ${lightingColor}cc 0%, ${lightingColor}50 48%, transparent 78%)`,
                      filter: isLargePlan ? 'blur(11px)' : 'blur(8px)',
                      opacity: beamPulse,
                      zIndex: 0,
                    }}
                  />
                )}

                {/* Perimeter Lighting: Entrance Energy Light Sweep Streak */}
                {showSweep && (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 120 26"
                    className="pointer-events-none absolute top-1/2 -translate-y-1/2 w-[82%] h-4 overflow-visible"
                    style={{
                      left: `${-14 + sweepProgress * 38}%`,
                      opacity: Math.sin(sweepProgress * Math.PI) * 0.92,
                      filter: `drop-shadow(0 0 5px ${lightingColor}) drop-shadow(0 0 10px ${lightingColor})`,
                      zIndex: 2,
                    }}
                  >
                    <path
                      d="M 4 20 Q 62 12 116 4 Q 62 18 4 20 Z"
                      fill="#ffffff"
                    />
                  </svg>
                )}

                {/* Crisp Solid Foreground Typography (1-line or balanced 2-line) */}
                <div className="relative z-10 flex flex-col items-center justify-center gap-0.5">
                  {visibleLines.map((ln, lineIdx) => (
                    <div
                      key={lineIdx}
                      className="inline-flex flex-nowrap items-center justify-center gap-x-1.5 whitespace-nowrap"
                    >
                      {ln.map(renderWordToken)}
                    </div>
                  ))}
                </div>

                {/* Perimeter Lighting: Twinkling Starburst Sparkles & Bokeh Light Dots */}
                {applyLighting &&
                  PREVIEW_SPARKLE_SLOTS.map((slot, spIdx) => {
                    const wave = 0.5 + 0.5 * Math.sin(elapsed * slot.speed + slot.phase);
                    const spOpacity = 0.25 + wave * 0.75;
                    const spScale = (0.72 + wave * 0.48) * sparkleScale;
                    const driftFactor = Math.min(1, elapsed / blockDur);
                    const driftX = (slot.leftPct < 50 ? -3.5 : 3.5) * driftFactor;
                    const driftY = (slot.topPct < 50 ? -3 : 3) * driftFactor;

                    return (
                      <div
                        key={spIdx}
                        aria-hidden="true"
                        className="pointer-events-none absolute"
                        style={{
                          left: `${slot.leftPct}%`,
                          top: `${slot.topPct}%`,
                          opacity: spOpacity,
                          transform: `translate(-50%, -50%) translate(${driftX.toFixed(1)}px, ${driftY.toFixed(1)}px) scale(${spScale.toFixed(2)})`,
                          zIndex: 20,
                        }}
                      >
                          <span
                            className="block rounded-full bg-white"
                            style={{
                              width: `${slot.sizePx}px`,
                              height: `${slot.sizePx}px`,
                              boxShadow: `0 0 5px 1.5px ${lightingColor}, 0 0 9px ${lightingColor}`,
                            }}
                          />
                      </div>
                    );
                  })}
              </div>
            </div>
          );
        })}
        </div>
      </div>

      {/* Linear Duration Scrubber cleanly below Live Preview */}
      <div className={`w-full ${stageMaxWClass} mx-auto mt-2.5 px-1 flex items-center gap-2`}>
        <span className="text-[10px] font-mono text-slate-400 tabular-nums w-8">
          {currentTime.toFixed(1)}s
        </span>
        <input
          type="range"
          min={0}
          max={totalDur}
          step={0.05}
          value={Math.min(totalDur, currentTime)}
          onChange={(e) => {
            onPausePreview?.();
            setCurrentTime(Number(e.target.value));
          }}
          className="flex-1 h-1 accent-[#00f5d4] cursor-pointer"
          aria-label="Preview timeline"
        />
        <span className="text-[10px] font-mono text-slate-500 tabular-nums w-8 text-right">
          {totalDur.toFixed(1)}s
        </span>
      </div>
    </div>
  );
};
