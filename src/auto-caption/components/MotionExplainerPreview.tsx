import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, LayoutGrid, Loader2, Move, RotateCw } from 'lucide-react';
import {
  ImageOverlayItem,
  MotionExplainerBox,
  MotionExplainerCaptionInAnim,
  MotionExplainerCaptionOutAnim,
  MotionExplainerPlan,
  MotionExplainerPresenterAnim,
  MotionExplainerScene,
  MotionExplainerTheme,
  PreviewOverlayThumbItem,
  SubtitleStyle,
  WordItem,
} from '../types';
import { PreviewOverlayLayer, OverlayTransformPatch } from './PreviewOverlayLayer';
import { MOTION_EXPLAINER_THEMES } from '../constants';
import { getExplainerIconUrl } from '../motionExplainerCatalog';
import {
  blendExplainerHexColors,
  computeBoxRect,
  computeKineticCaptionLayout,
  computeMotionExplainerSceneLayout,
  fitExplainerText,
  getCanonicalCanvasSize,
  getDefaultExplainerBoxForAspect,
  getSampleExplainerPlan,
  LayoutTextSpec,
  resolveExplainerDirectorConfig,
  resolveSceneDirectorFrame,
  resolveSceneVisualPalette,
  shouldSceneUse3dLayout,
} from '../utils/motionExplainerLayout';
import { buildCodedSceneDocumentHtml } from '../utils/codedMotionSanitizer';
import { DualScriptText } from './DualScriptText';

interface MotionExplainerPreviewProps {
  plan?: MotionExplainerPlan | null;
  words: WordItem[];
  box?: MotionExplainerBox;
  themeId?: MotionExplainerTheme;
  useGreenScreen: boolean;
  behindPresenter: boolean;
  style: SubtitleStyle;
  aspectType: '9:16' | '16:9' | '1:1' | '4:5';
  duration: number;
  videoUrl?: string;
  videoThumbUrl?: string | null;
  greenScreenBgClips?: ImageOverlayItem[];
  bgOverlayItems?: PreviewOverlayThumbItem[];
  onBgTransformChange?: (id: string, patch: OverlayTransformPatch) => void;
  isPlaying: boolean;
  isAnalyzing?: boolean;
  analyzeError?: string | null;
  onBoxChange: (nextBox: MotionExplainerBox) => void;
  onPresenterOffsetChange?: (offsetX: number, offsetY: number) => void;
  onPresenterScaleChange?: (nextScale: number) => void;
  onRetryAnalyze?: () => void;
  onGeneratePlan?: () => void;
  explainerRate?: number;
  isClaudeMode?: boolean;
  onToggleClaudeMode?: (enabled: boolean) => void;
  onUploadSlotImage?: (sceneIndex: number, slotIndex: number, file: File) => void;
  onPausePreview?: () => void;
}

const PREVIEW_IMPORTANT_REGEX =
  /(?:\d|[০-৯]|[%×৳$])|\b(free|secret|best|top|must|warning|mistake|success|money|profit|growth|hack|bonus|offer|viral|master|ai|pro|vip|smart|double|triple|instant)\b|(?:ফ্রি|বিনামূল্যে|লাখ|কোটি|হাজার|সাবধান|ভুল|সঠিক|রহস্য|গোপন|জাদু|ম্যাজিক|শক্তিশালী|সেরা|টপ|প্রথম|জরুরি|অবিশ্বাস্য|আসল|নকল|লাভ|প্রফিট|গ্রোথ|সফল|হ্যাক|বোনাস|অফার|সীমিত|চমক|গ্যারান্টি|এআই|স্মার্ট|গুরুত্বপূর্ণ|সহজ|দ্রুত)/i;

function tokenIsImportant(raw: string, list?: string[]): boolean {
  const clean = (raw || '').replace(/[।,!?'"()[\]{}:;]+/g, '').trim().toLowerCase();
  if (!clean) return false;
  if (PREVIEW_IMPORTANT_REGEX.test(raw)) return true;
  if (Array.isArray(list)) {
    for (const kw of list) {
      const kClean = (kw || '').replace(/[।,!?'"()[\]{}:;]+/g, '').trim().toLowerCase();
      if (kClean && (clean === kClean || clean.includes(kClean) || kClean.includes(clean))) {
        return true;
      }
    }
  }
  return false;
}

function hexToRgbaCss(hex: string | undefined, alpha: number, fallbackRgba: string): string {
  const raw = (hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{3,6}$/.test(raw)) return fallbackRgba;
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(2)})`;
}

function renderExplainerLinesWithHighlights(
  spec: LayoutTextSpec | undefined,
  fallbackText: string,
  bengaliFont: SubtitleStyle['fontFamily'],
  highlightColor: string,
  importantWords?: string[],
  englishFont?: string
): { node: React.ReactNode; hasImportant: boolean } {
  let hasImportant = false;
  const lines =
    spec?.fittedLines && spec.fittedLines.length > 0
      ? spec.fittedLines
      : (fallbackText || '').split('\n').filter(Boolean);

  const node = (
    <>
      {lines.map((line, lIdx) => {
        const tokens = line.split(/\s+/).filter(Boolean);
        return (
          <React.Fragment key={`ln-${lIdx}`}>
            {lIdx > 0 && <br />}
            {tokens.map((tok, idx) => {
              const isImp = tokenIsImportant(tok, importantWords);
              if (isImp) hasImportant = true;
              return (
                <React.Fragment key={`${lIdx}-${idx}-${tok}`}>
                  {idx > 0 && ' '}
                  {isImp ? (
                    <span
                      style={{
                        fontSize: '1.35em',
                        fontWeight: 900,
                        color: highlightColor,
                      }}
                    >
                      <DualScriptText
                        text={tok}
                        bengaliFont={bengaliFont}
                        englishFont={englishFont}
                      />
                    </span>
                  ) : (
                    <DualScriptText
                      text={tok}
                      bengaliFont={bengaliFont}
                      englishFont={englishFont}
                    />
                  )}
                </React.Fragment>
              );
            })}
          </React.Fragment>
        );
      })}
    </>
  );
  return { node, hasImportant };
}

function getEnterAnimCss(
  enterAnim: string | undefined,
  isPunch: boolean,
  kineticZoomEnabled: boolean
): string | undefined {
  if (!kineticZoomEnabled) return undefined;
  switch (enterAnim) {
    case 'elastic_bounce':
      return isPunch
        ? 'meEnterElastic 70ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards'
        : 'meEnterElastic 60ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards';
    case 'slide_up':
      return 'meEnterSlideUp 55ms cubic-bezier(0.16, 1, 0.3, 1) forwards';
    case 'slide_left':
      return 'meEnterSlideLeft 55ms cubic-bezier(0.16, 1, 0.3, 1) forwards';
    case 'draw_sweep':
      return 'meEnterDrawSweep 65ms cubic-bezier(0.22, 1, 0.36, 1) forwards';
    case 'type_reveal':
      return 'meEnterTypeReveal 70ms steps(18, end) forwards';
    case 'zoom_blur':
      return 'meEnterZoomBlur 60ms cubic-bezier(0.16, 1, 0.3, 1) forwards';
    case 'split_unfold':
      return 'meEnterSplitUnfold 65ms cubic-bezier(0.25, 1, 0.5, 1) forwards';
    case 'kinetic_pop':
    default:
      return isPunch
        ? 'meZoomSettle 65ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards'
        : 'meSoftSettle 50ms cubic-bezier(0.16, 1, 0.3, 1) forwards';
  }
}

function getIconMotionCss(
  iconMotion: string | undefined,
  revealed: boolean
): string | undefined {
  if (!revealed) return undefined;
  switch (iconMotion) {
    case 'float_drift':
      return 'meIconPop 55ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards, meIconFloat 2.6s ease-in-out 55ms infinite';
    case 'pulse_glow':
      return 'meIconPop 50ms ease-out forwards, meIconPulse 1.8s ease-in-out 50ms infinite';
    case 'slide_in':
      return 'meIconSlideIn 55ms cubic-bezier(0.16, 1, 0.3, 1) forwards';
    case 'spin_settle':
      return 'meIconSpinSettle 70ms cubic-bezier(0.22, 1, 0.36, 1) forwards';
    case 'draw_wipe':
      return 'meIconDrawWipe 60ms cubic-bezier(0.16, 1, 0.3, 1) forwards';
    case 'pop_bounce':
    default:
      return 'meIconPop 60ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards';
  }
}

function getPresenterAnimCss(
  anim: MotionExplainerPresenterAnim | undefined,
  sceneDurSec: number,
  directorEnabled: boolean,
  isPlaying: boolean,
  useGreenScreen = false
): string | undefined {
  if (!isPlaying) return undefined;
  const durMs = Math.max(480, Math.min(2600, Math.round(sceneDurSec * 850)));
  const effectiveAnim = useGreenScreen && anim === 'zoom_in' ? 'pop_up' : anim;
  switch (effectiveAnim) {
    case 'fade_in':
      return 'mePresFadeIn 420ms ease-out forwards';
    case 'fade_out':
      return `mePresFadeOut ${Math.max(400, Math.round(sceneDurSec * 1000))}ms ease-in forwards`;
    case 'fade_in_out':
      return `mePresFadeInOut ${Math.max(650, Math.round(sceneDurSec * 1000))}ms ease-in-out forwards`;
    case 'slide_left':
      return 'mePresSlideLeft 440ms cubic-bezier(0.22, 1, 0.36, 1) forwards';
    case 'slide_right':
      return 'mePresSlideRight 440ms cubic-bezier(0.22, 1, 0.36, 1) forwards';
    case 'slide_up':
      return 'mePresSlideUp 440ms cubic-bezier(0.22, 1, 0.36, 1) forwards';
    case 'pop_up':
      return 'mePresPopUp 380ms cubic-bezier(0.22, 1, 0.36, 1) forwards';
    case 'elastic_pop':
      return useGreenScreen
        ? 'mePresPopUp 420ms cubic-bezier(0.22, 1, 0.36, 1) forwards'
        : 'mePresElasticPop 480ms cubic-bezier(0.22, 1, 0.36, 1) forwards';
    case 'zoom_in':
      return `mePresZoomIn ${durMs}ms cubic-bezier(0.22, 1, 0.36, 1) forwards`;
    case 'zoom_out':
      return useGreenScreen
        ? `mePresGsZoomOut ${durMs}ms cubic-bezier(0.22, 1, 0.36, 1) forwards`
        : `mePresZoomOut ${durMs}ms cubic-bezier(0.22, 1, 0.36, 1) forwards`;
    case 'breathe_float':
      return useGreenScreen
        ? 'mePresGsBreathe 3.4s ease-in-out infinite'
        : 'mePresBreathe 3.4s ease-in-out infinite';
    case 'none':
      return directorEnabled
        ? useGreenScreen
          ? 'mePresGsBreathe 4.2s ease-in-out infinite'
          : 'mePresenterBreath 4.2s ease-in-out infinite'
        : undefined;
    default:
      return directorEnabled
        ? useGreenScreen
          ? 'mePresGsBreathe 4.2s ease-in-out infinite'
          : 'mePresenterBreath 4.2s ease-in-out infinite'
        : undefined;
  }
}

function getSceneTransitionCss(
  transition: string | undefined,
  isPlaying: boolean
): string | undefined {
  if (!isPlaying || !transition || transition === 'none') return undefined;
  switch (transition) {
    case 'cross_dissolve':
      return 'meTransDissolve 60ms ease-out forwards';
    case 'zoom_through':
      return 'meTransZoomThrough 65ms cubic-bezier(0.16, 1, 0.3, 1) forwards';
    case 'whip_pan':
      return 'meTransWhipPan 55ms cubic-bezier(0.16, 1, 0.3, 1) forwards';
    case 'flash_cut':
      return 'meTransFlashCut 50ms ease-out forwards';
    case 'glitch':
      return 'meTransGlitch 55ms steps(4, end) forwards';
    default:
      return undefined;
  }
}

function getKineticCaptionAnimCss(
  inAnim: MotionExplainerCaptionInAnim,
  outAnim: MotionExplainerCaptionOutAnim,
  isExiting: boolean
): string {
  if (isExiting) {
    switch (outAnim) {
      case 'zoom_out':
        return 'meCapOutZoom 60ms ease-in forwards';
      case 'pop_out':
        return 'meCapOutPop 55ms ease-in forwards';
      case 'slide_down':
        return 'meCapOutSlideDown 60ms ease-in forwards';
      case 'slide_up':
        return 'meCapOutSlideUp 60ms ease-in forwards';
      case 'slide_left':
        return 'meCapOutSlideLeft 60ms ease-in forwards';
      case 'slide_right':
        return 'meCapOutSlideRight 60ms ease-in forwards';
      case 'blur_out':
        return 'meCapOutBlur 70ms ease-in forwards';
      case 'fade':
      default:
        return 'meCapOutFade 55ms ease-in forwards';
    }
  }
  switch (inAnim) {
    case 'elastic_drop':
      return 'meEnterElastic 65ms cubic-bezier(0.22, 1, 0.36, 1) forwards';
    case 'zoom_in':
      return 'meZoomSettle 60ms cubic-bezier(0.22, 1, 0.36, 1) forwards';
    case 'blur_focus':
      return 'meEnterZoomBlur 55ms cubic-bezier(0.22, 1, 0.36, 1) forwards';
    case 'slide_up':
      return 'meEnterSlideUp 50ms cubic-bezier(0.22, 1, 0.36, 1) forwards';
    case 'slide_left':
      return 'meEnterSlideLeft 50ms cubic-bezier(0.22, 1, 0.36, 1) forwards';
    case 'slide_right':
      return 'mePresSlideRight 50ms cubic-bezier(0.22, 1, 0.36, 1) forwards';
    case 'fade':
      return 'mePresFadeIn 45ms ease-out forwards';
    case 'pop_bounce':
    default:
      return 'meIconPop 50ms cubic-bezier(0.22, 1, 0.36, 1) forwards';
  }
}

interface CodedSceneFrameProps {
  scene: MotionExplainerScene;
  boxRect: { x: number; y: number; w: number; h: number; r: number };
  themeId?: MotionExplainerTheme;
  currentTime: number;
  isPlaying: boolean;
}

const CodedSceneFrame: React.FC<CodedSceneFrameProps> = ({
  scene,
  boxRect,
  themeId,
  currentTime,
  isPlaying,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const slotKey = (scene.slots || [])
    .map((sl) => `${sl.id}:${sl.iconId}:${sl.customImageDataUrl ? sl.customImageDataUrl.length : 0}`)
    .join('|');

  const docHtml = useMemo(() => {
    const originPrefix = typeof window !== 'undefined' ? window.location.origin : '';
    const slotImages = (scene.slots || []).map((sl, idx) => ({
      index: idx,
      src: sl.customImageDataUrl,
      fallbackIconUrl: getExplainerIconUrl(sl.iconId),
      label: sl.label,
    }));
    return buildCodedSceneDocumentHtml({
      codedSceneHtml: scene.codedSceneHtml || '',
      scene,
      width: boxRect.w,
      height: boxRect.h,
      theme: themeId,
      slotImages,
      originPrefix,
      isServerRender: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene.id, scene.codedSceneHtml, boxRect.w, boxRect.h, themeId, slotKey]);

  const postSync = () => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const tRel = Math.max(0, currentTime - (Number(scene.start) || 0));
    win.postMessage({ type: 'coded_motion_sync', t: tRel, isPlaying }, '*');
  };

  useEffect(() => {
    postSync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTime, isPlaying, scene.id, scene.start, docHtml]);

  return (
    <div
      style={{
        position: 'absolute',
        left: `${boxRect.x}px`,
        top: `${boxRect.y}px`,
        width: `${boxRect.w}px`,
        height: `${boxRect.h}px`,
        borderRadius: `${boxRect.r}px`,
        overflow: 'hidden',
        pointerEvents: 'none',
        animation: getSceneTransitionCss(scene.transition, isPlaying),
      }}
    >
      <iframe
        ref={iframeRef}
        title={`Coded Motion Scene ${scene.id}`}
        sandbox="allow-scripts"
        srcDoc={docHtml}
        onLoad={postSync}
        style={{
          width: '100%',
          height: '100%',
          border: 'none',
          background: 'transparent',
          display: 'block',
          pointerEvents: 'none',
        }}
      />
    </div>
  );
};

const EMPTY_BG_CLIPS: ImageOverlayItem[] = [];

export const MotionExplainerPreview: React.FC<MotionExplainerPreviewProps> = ({
  plan,
  words,
  box,
  themeId = 'glass_dark',
  useGreenScreen,
  behindPresenter,
  style,
  aspectType,
  duration,
  videoUrl,
  videoThumbUrl = null,
  greenScreenBgClips = EMPTY_BG_CLIPS,
  bgOverlayItems,
  onBgTransformChange,
  isPlaying,
  isAnalyzing = false,
  analyzeError = null,
  onBoxChange,
  onPresenterOffsetChange,
  onPresenterScaleChange,
  onRetryAnalyze,
  onGeneratePlan,
  explainerRate = 3,
  isClaudeMode = true,
  onToggleClaudeMode,
  onUploadSlotImage,
  onPausePreview,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const rawFrameRef = useRef<{
    imageData: ImageData;
    width: number;
    height: number;
    cornerRgb: [number, number, number];
  } | null>(null);

  const [hasKeyedPresenter, setHasKeyedPresenter] = useState(false);
  const [keyedThumbUrl, setKeyedThumbUrl] = useState<string | null>(null);
  const [normalThumbUrl, setNormalThumbUrl] = useState<string | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>(() =>
    aspectType === '16:9'
      ? { w: 360, h: 202.5 }
      : aspectType === '1:1'
      ? { w: 300, h: 300 }
      : aspectType === '4:5'
      ? { w: 270, h: 337.5 }
      : { w: 260, h: 462.2 }
  );
  const [currentTime, setCurrentTime] = useState(0);
  const [presenterDragKind, setPresenterDragKind] = useState<'none' | 'move' | 'resize'>('none');

  const activeDragRef = useRef<{
    mode: 'move' | 'resize' | 'presenter' | 'presenter_resize';
    startX: number;
    startY: number;
    initBox: MotionExplainerBox;
    initOffX: number;
    initOffY: number;
    initScale: number;
    centerClientX: number;
    centerClientY: number;
    initDist: number;
    lastX: number;
    lastY: number;
    lastW: number;
    lastH: number;
    lastOffX: number;
    lastOffY: number;
    lastScale: number;
  } | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const pendingDragActionRef = useRef<(() => void) | null>(null);

  const flushPendingDragAction = () => {
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    const fn = pendingDragActionRef.current;
    if (fn) {
      pendingDragActionRef.current = null;
      fn();
    }
  };

  useEffect(() => {
    return () => {
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      pendingDragActionRef.current = null;
      activeDragRef.current = null;
    };
  }, []);

  const canonical = useMemo(() => getCanonicalCanvasSize(aspectType), [aspectType]);
  const defaultBox = useMemo(() => getDefaultExplainerBoxForAspect(aspectType), [aspectType]);

  const safeBox: MotionExplainerBox = useMemo(
    () => ({
      xPct: box?.xPct ?? defaultBox.xPct,
      yPct: box?.yPct ?? defaultBox.yPct,
      wPct: box?.wPct ?? defaultBox.wPct,
      hPct: box?.hPct ?? defaultBox.hPct,
    }),
    [box, defaultBox]
  );

  // Measure rendered preview stage pixels cleanly for exact 1:1 canonical scaling
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    let rafId = 0;
    const sync = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const w = el.clientWidth;
        const h = el.clientHeight;
        if (w > 0 && h > 0) {
          setStageSize((prev) =>
            Math.abs(prev.w - w) <= 1 && Math.abs(prev.h - h) <= 1 ? prev : { w, h }
          );
        }
      });
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [aspectType]);

  const shouldSkipMainVideoExtract = !useGreenScreen && Boolean(videoThumbUrl);

  // Extract single ultra-lightweight (~5-10 KB) low-res thumbnail once per videoUrl
  // (shared for Normal preview <img> AND Green Screen canvas cutout; releases video immediately so mobile never hangs)
  useEffect(() => {
    let cancelled = false;
    let captured = false;
    rawFrameRef.current = null;
    setHasKeyedPresenter((prev) => (prev ? false : prev));
    setKeyedThumbUrl((prev) => (prev === null ? prev : null));
    setNormalThumbUrl((prev) => (prev === null ? prev : null));

    if (!videoUrl) return;
    // When Green Screen is OFF and a ~5-6 KB main video thumbnail is already provided, skip decoding the main video
    if (shouldSkipMainVideoExtract) return;

    const video = document.createElement('video');
    if (!videoUrl.startsWith('blob:') && !videoUrl.startsWith('data:')) {
      video.crossOrigin = 'anonymous';
    }
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.src = videoUrl;

    const releaseVideo = () => {
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {}
    };

    const captureFrame = () => {
      if (cancelled || captured) return;
      try {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        if (!vw || !vh) return;
        captured = true;
        const maxSide = 260;
        const sc = Math.min(1, maxSide / Math.max(vw, vh));
        const cw = Math.max(64, Math.round(vw * sc));
        const ch = Math.max(64, Math.round(vh * sc));
        const off = document.createElement('canvas');
        off.width = cw;
        off.height = ch;
        const ctx = off.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          releaseVideo();
          return;
        }
        ctx.drawImage(video, 0, 0, cw, ch);

        // Save lightweight ~5-10 KB low-quality JPEG thumbnail for non-blocking preview
        try {
          const tinyJpeg = off.toDataURL('image/jpeg', 0.55);
          if (!cancelled) setNormalThumbUrl((prev) => (prev === tinyJpeg ? prev : tinyJpeg));
        } catch {}

        // Also cache corner-sampled ImageData for Green Screen chroma-key preview
        try {
          const imgData = ctx.getImageData(0, 0, cw, ch);
          const d = imgData.data;
          const pts: Array<[number, number]> = [
            [4, 4],
            [8, 4],
            [cw - 5, 4],
            [cw - 9, 4],
          ];
          let sr = 0,
            sg = 0,
            sb = 0;
          pts.forEach(([sx, sy]) => {
            const i =
              (Math.max(0, Math.min(ch - 1, sy)) * cw + Math.max(0, Math.min(cw - 1, sx))) * 4;
            sr += d[i];
            sg += d[i + 1];
            sb += d[i + 2];
          });
          rawFrameRef.current = {
            imageData: imgData,
            width: cw,
            height: ch,
            cornerRgb: [Math.round(sr / 4), Math.round(sg / 4), Math.round(sb / 4)],
          };
          if (!cancelled) setHasKeyedPresenter((prev) => (prev ? prev : true));
        } catch {}
      } catch {} finally {
        releaseVideo();
      }
    };

    const onLoaded = () => {
      if (cancelled || captured) return;
      try {
        video.currentTime = Number.isFinite(video.duration) && video.duration > 0.6 ? 0.35 : 0.05;
      } catch {
        captureFrame();
      }
    };
    const onSeeked = () => captureFrame();

    video.addEventListener('loadeddata', onLoaded, { once: true });
    video.addEventListener('seeked', onSeeked, { once: true });
    return () => {
      cancelled = true;
      video.removeEventListener('loadeddata', onLoaded);
      video.removeEventListener('seeked', onSeeked);
      releaseVideo();
    };
  }, [videoUrl, useGreenScreen, shouldSkipMainVideoExtract]);

  // Run lightweight chroma-key on captured presenter thumbnail inside rAF (throttled & never synchronously sets state in useEffect)
  useEffect(() => {
    const raw = rawFrameRef.current;
    if (!useGreenScreen || !hasKeyedPresenter || !raw) {
      setKeyedThumbUrl((prev) => (prev === null ? prev : null));
      return;
    }
    let cancelled = false;
    const rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      const canvas = document.createElement('canvas');
      canvas.width = raw.width;
      canvas.height = raw.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const out = new ImageData(new Uint8ClampedArray(raw.imageData.data), raw.width, raw.height);
      const data = out.data;
      const mode = style.greenScreenKeyColor || 'auto';
      let kr = 0,
        kg = 255,
        kb = 0;
      if (mode === 'blue') {
        kr = 0;
        kg = 70;
        kb = 255;
      } else if (mode === 'auto') {
        const [cr, cg, cb] = raw.cornerRgb;
        if ((cg > cr + 20 && cg > cb + 18) || (cb > cr + 20 && cb > cg + 15)) {
          kr = cr;
          kg = cg;
          kb = cb;
        }
      }
      const simDist =
        Math.max(0.02, Math.min(0.45, Number(style.greenScreenSimilarity ?? 0.08))) * 441.67;
      const blendDist =
        Math.max(0.02, Math.min(0.22, Number(style.greenScreenBlend ?? 0.08))) * 441.67;
      const isBlueKey = mode === 'blue' || (mode === 'auto' && kb > kg + 15);

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const dist = Math.sqrt((r - kr) ** 2 + (g - kg) ** 2 + (b - kb) ** 2);
        if (dist < simDist) {
          data[i + 3] = 0;
        } else if (dist < simDist + blendDist) {
          data[i + 3] = Math.round(((dist - simDist) / Math.max(1, blendDist)) * 255);
        }
        if (data[i + 3] > 0) {
          if (!isBlueKey && g > Math.max(r, b)) {
            data[i + 1] = Math.round(g * 0.5 + Math.max(r, b) * 0.5);
          } else if (isBlueKey && b > Math.max(r, g)) {
            data[i + 2] = Math.round(b * 0.5 + Math.max(r, g) * 0.5);
          }
        }
      }
      ctx.putImageData(out, 0, 0);
      try {
        const nextKeyed = canvas.toDataURL('image/png');
        if (!cancelled) {
          setKeyedThumbUrl((prev) => (prev === nextKeyed ? prev : nextKeyed));
        }
      } catch {
        if (!cancelled) {
          setKeyedThumbUrl((prev) => (prev === null ? prev : null));
        }
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [
    useGreenScreen,
    hasKeyedPresenter,
    style.greenScreenKeyColor,
    style.greenScreenSimilarity,
    style.greenScreenBlend,
  ]);

  const effectivePlan = useMemo(() => {
    if (plan && Array.isArray(plan.scenes) && plan.scenes.length > 0) return plan;
    return getSampleExplainerPlan(aspectType, words);
  }, [plan, aspectType, words]);

  const isSampleMode = !(plan && Array.isArray(plan.scenes) && plan.scenes.length > 0);
  const loopDuration = useMemo(() => {
    if (isSampleMode) {
      return Math.max(3, duration || 6);
    }
    const lastSceneEnd = effectivePlan.scenes.reduce(
      (acc, sc) => Math.max(acc, Number(sc.end) || 0),
      0
    );
    return Math.max(3, lastSceneEnd || duration || 6);
  }, [isSampleMode, effectivePlan, duration]);

  // Playback timer loop
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      setCurrentTime((prev) => {
        const next = prev + Math.min(0.1, dt);
        return next >= loopDuration ? 0 : next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, loopDuration]);

  const activeSceneIndex = useMemo(() => {
    const idx = effectivePlan.scenes.findIndex(
      (sc) => currentTime >= sc.start && currentTime <= sc.end
    );
    return idx >= 0 ? idx : 0;
  }, [effectivePlan, currentTime]);

  const activeScene = effectivePlan.scenes[activeSceneIndex] || effectivePlan.scenes[0];

  const resolvedBgClips = useMemo(() => {
    if (!useGreenScreen || greenScreenBgClips.length === 0 || words.length === 0) return [];
    const wordMap = new Map<string, WordItem>();
    words.forEach((w) => wordMap.set(w.id, w));
    const list = greenScreenBgClips
      .map((bg) => {
        const matched = (bg.wordIds || [])
          .map((id) => wordMap.get(id))
          .filter((w): w is WordItem => Boolean(w));
        if (matched.length === 0) return null;
        const bs = Math.min(...matched.map((w) => Number(w.start) || 0));
        const be = Math.max(...matched.map((w) => Number(w.end) || 0));
        return {
          ...bg,
          start: Math.max(0, bs),
          end: Math.max(bs + 0.1, be),
        };
      })
      .filter((c): c is ImageOverlayItem & { start: number; end: number } => Boolean(c))
      .sort((a, b) => a.start - b.start);

    for (let i = 1; i < list.length; i++) {
      if (list[i].start < list[i - 1].end) {
        list[i].start = list[i - 1].end;
      }
    }
    return list;
  }, [useGreenScreen, greenScreenBgClips, words]);

  const activeBgClip = useMemo(() => {
    if (resolvedBgClips.length === 0) return null;
    return (
      resolvedBgClips.find((bg, idx) => {
        const isLast = idx === resolvedBgClips.length - 1;
        return currentTime >= bg.start && (isLast ? currentTime <= bg.end : currentTime < bg.end);
      }) || null
    );
  }, [resolvedBgClips, currentTime]);

  const director = useMemo(
    () => resolveExplainerDirectorConfig(style.motionExplainerDirector, useGreenScreen),
    [style.motionExplainerDirector, useGreenScreen]
  );

  const stageSceneForDirector = useMemo(
    () =>
      isSampleMode
        ? {
            ...activeScene,
            shotMode: 'presenter_full' as const,
            presenterAnim: 'none' as const,
          }
        : activeScene,
    [isSampleMode, activeScene]
  );

  const isAudioSource = Boolean(style.isAudioSource) || Boolean(director.audioOnly);
  const directorWithAudio = useMemo(
    () => (isAudioSource ? { ...director, audioOnly: true } : director),
    [director, isAudioSource]
  );

  const directorFrame = useMemo(
    () =>
      resolveSceneDirectorFrame({
        scene: stageSceneForDirector,
        fallbackBox: safeBox,
        director: directorWithAudio,
        useGreenScreen,
        behindPresenter,
        canvasW: canonical.w,
        canvasH: canonical.h,
      }),
    [stageSceneForDirector, safeBox, directorWithAudio, useGreenScreen, behindPresenter, canonical.w, canonical.h]
  );

  const palette = useMemo(
    () => resolveSceneVisualPalette(activeScene, activeSceneIndex, (themeId || 'glass_dark') as MotionExplainerTheme, director),
    [activeScene, activeSceneIndex, themeId, director]
  );

  // Compute layout directly in canonical canvas pixels (1080x1920, 1920x1080, 1080x1080)
  // so every font size, line wrap, card radius & icon matches FFmpeg render 1:1.
  const boxRect = useMemo(
    () => computeBoxRect(directorFrame.box, canonical.w, canonical.h),
    [directorFrame.box, canonical.w, canonical.h]
  );

  const layout = useMemo(
    () => computeMotionExplainerSceneLayout(activeScene, boxRect, aspectType),
    [activeScene, boxRect, aspectType]
  );

  const theme = useMemo(
    () => MOTION_EXPLAINER_THEMES.find((t) => t.id === themeId) || MOTION_EXPLAINER_THEMES[0],
    [themeId]
  );

  const stageScaleX = stageSize.w / canonical.w;
  const stageScaleY = stageSize.h / canonical.h;
  const stageScale = Math.min(stageScaleX, stageScaleY);

  // Pointer drag & resize handling on the interactive Explainer Box or Presenter stage
  const startPointer = (
    e: React.PointerEvent,
    mode: 'move' | 'resize' | 'presenter' | 'presenter_resize'
  ) => {
    onPausePreview?.();
    e.stopPropagation();
    e.preventDefault();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}

    const initScale = Math.max(0.35, Math.min(2.2, Number(style.greenScreenScale ?? 1.0)));
    const initOffX = style.greenScreenOffsetX ?? 0;
    const initOffY = style.greenScreenOffsetY ?? 0;
    const rect = stageRef.current?.getBoundingClientRect();
    const fitRatio = rawFrameRef.current
      ? Math.min(stageSize.w / rawFrameRef.current.width, stageSize.h / rawFrameRef.current.height)
      : 1;
    const basePresH = rawFrameRef.current ? rawFrameRef.current.height * fitRatio : stageSize.h * 0.72;
    const curPresH = basePresH * initScale;
    const centerClientX = rect ? rect.left + stageSize.w / 2 + initOffX * stageScaleX : e.clientX;
    const centerClientY = rect
      ? rect.top + stageSize.h + initOffY * stageScaleY - curPresH / 2
      : e.clientY;
    const initDist = Math.max(24, Math.hypot(e.clientX - centerClientX, e.clientY - centerClientY));

    if (mode === 'presenter') setPresenterDragKind('move');
    else if (mode === 'presenter_resize') setPresenterDragKind('resize');

    activeDragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      initBox: { ...safeBox },
      initOffX,
      initOffY,
      initScale,
      centerClientX,
      centerClientY,
      initDist,
      lastX: safeBox.xPct,
      lastY: safeBox.yPct,
      lastW: safeBox.wPct,
      lastH: safeBox.hPct,
      lastOffX: initOffX,
      lastOffY: initOffY,
      lastScale: initScale,
    };
  };

  const scheduleDragAction = (fn: () => void) => {
    pendingDragActionRef.current = fn;
    if (dragRafRef.current === null) {
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = null;
        const action = pendingDragActionRef.current;
        if (action) {
          pendingDragActionRef.current = null;
          action();
        }
      });
    }
  };

  const movePointer = (e: React.PointerEvent) => {
    const d = activeDragRef.current;
    if (!d) return;
    e.stopPropagation();

    if (d.mode === 'presenter_resize') {
      if (!onPresenterScaleChange) return;
      const curDist = Math.hypot(e.clientX - d.centerClientX, e.clientY - d.centerClientY);
      const nextScale = Math.max(
        0.35,
        Math.min(2.2, Number((d.initScale * (curDist / d.initDist)).toFixed(2)))
      );
      if (nextScale === d.lastScale) return;
      d.lastScale = nextScale;
      scheduleDragAction(() => onPresenterScaleChange(nextScale));
      return;
    }

    if (d.mode === 'presenter') {
      if (!onPresenterOffsetChange) return;
      const rx = Math.max(0.05, stageScaleX);
      const ry = Math.max(0.05, stageScaleY);
      const nextX = Math.max(-800, Math.min(800, Math.round(d.initOffX + (e.clientX - d.startX) / rx)));
      const nextY = Math.max(-600, Math.min(600, Math.round(d.initOffY + (e.clientY - d.startY) / ry)));
      if (nextX === d.lastOffX && nextY === d.lastOffY) return;
      d.lastOffX = nextX;
      d.lastOffY = nextY;
      scheduleDragAction(() => onPresenterOffsetChange(nextX, nextY));
      return;
    }

    const dxPct = ((e.clientX - d.startX) / Math.max(120, stageSize.w)) * 100;
    const dyPct = ((e.clientY - d.startY) / Math.max(120, stageSize.h)) * 100;

    if (d.mode === 'move') {
      const nextX = Math.max(2, Math.min(98 - d.initBox.wPct, Math.round(d.initBox.xPct + dxPct)));
      const nextY = Math.max(2, Math.min(98 - d.initBox.hPct, Math.round(d.initBox.yPct + dyPct)));
      if (nextX === d.lastX && nextY === d.lastY) return;
      d.lastX = nextX;
      d.lastY = nextY;
      scheduleDragAction(() => onBoxChange({ ...d.initBox, xPct: nextX, yPct: nextY }));
    } else {
      const maxW = 98 - d.initBox.xPct;
      const maxH = 98 - d.initBox.yPct;
      const nextW = Math.max(28, Math.min(maxW, Math.round(d.initBox.wPct + dxPct)));
      const nextH = Math.max(20, Math.min(maxH, Math.round(d.initBox.hPct + dyPct)));
      if (nextW === d.lastW && nextH === d.lastH) return;
      d.lastW = nextW;
      d.lastH = nextH;
      scheduleDragAction(() => onBoxChange({ ...d.initBox, wPct: nextW, hPct: nextH }));
    }
  };

  const endPointer = (e?: React.PointerEvent) => {
    if (e) e.stopPropagation();
    flushPendingDragAction();
    activeDragRef.current = null;
    setPresenterDragKind((prev) => (prev === 'none' ? prev : 'none'));
  };

  const showStudioBg = useGreenScreen;

  const bgStyle: React.CSSProperties = useMemo(() => {
    if (!showStudioBg) return {};
    if (style.greenScreenBgType === 'image' && style.greenScreenBgImage) {
      return {
        backgroundImage: `url(${style.greenScreenBgImage})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      };
    }
    if (style.greenScreenBgType === 'solid') {
      return { backgroundColor: style.greenScreenBgColor || '#0f172a' };
    }
    return {
      background: `radial-gradient(circle at 50% 35%, ${
        style.greenScreenBgColor2 || '#1e1b4b'
      }, ${style.greenScreenBgColor || '#0f172a'})`,
    };
  }, [
    showStudioBg,
    style.greenScreenBgType,
    style.greenScreenBgImage,
    style.greenScreenBgColor,
    style.greenScreenBgColor2,
  ]);

  const fgScale = Math.max(0.35, Math.min(2.2, Number(style.greenScreenScale ?? 1.0)));
  const fgOffX = (style.greenScreenOffsetX ?? 0) * stageScaleX;
  const fgOffY = (style.greenScreenOffsetY ?? 0) * stageScaleY;
  const gsBgBlurPct =
    showStudioBg &&
    style.greenScreenBgType === 'image' &&
    style.greenScreenBgImage
      ? Math.max(0, Math.min(100, Number(style.greenScreenBgBlur ?? 0)))
      : 0;
  const gsBgBlurPx =
    gsBgBlurPct > 0
      ? Number(((gsBgBlurPct / 100) * 28 * stageScale).toFixed(2))
      : 0;

  const isTransparent = palette.isTransparent || themeId === 'transparent';
  const isLightPaper = palette.isLightPaper;
  const importantHighlightColor = palette.importantColor;
  const cardBgCss = isTransparent
    ? 'transparent'
    : `linear-gradient(145deg, ${hexToRgbaCss(palette.subCardBg, 0.36, 'rgba(255,255,255,0.08)')} 0%, ${hexToRgbaCss(palette.cardBg, 0.56, 'rgba(15,23,42,0.45)')} 100%)`;
  const subCardCss = isTransparent
    ? 'transparent'
    : `linear-gradient(135deg, ${hexToRgbaCss(palette.subCardBg, 0.44, 'rgba(255,255,255,0.08)')} 0%, ${hexToRgbaCss(palette.cardBg, 0.42, 'rgba(15,23,42,0.34)')} 100%)`;

  const renderNormalVideoLayer = () => {
    if (useGreenScreen || isAudioSource) return null;
    const isPip = directorFrame.shotMode === 'presenter_pip' && directorFrame.pipRect;
    const isHidden = directorFrame.hidePresenter;
    const pr = directorFrame.pipRect;

    const containerStyle: React.CSSProperties = isPip && pr
      ? {
          position: 'absolute',
          left: `${pr.x * stageScale}px`,
          top: `${pr.y * stageScale}px`,
          width: `${pr.w * stageScale}px`,
          height: `${pr.h * stageScale}px`,
          borderRadius: `${pr.r * stageScale}px`,
          border: `2px solid ${palette.accentColor}`,
          backgroundColor: palette.bg2,
          boxShadow: '0 10px 26px rgba(0, 0, 0, 0.5)',
          zIndex: 21,
          overflow: 'hidden',
          opacity: 1,
          transition: 'all 280ms cubic-bezier(0.22, 1, 0.36, 1)',
        }
      : {
          position: 'absolute',
          inset: 0,
          zIndex: 5,
          overflow: 'hidden',
          opacity: isHidden ? 0 : 1,
          transition: 'opacity 220ms ease-out',
        };

    const isKineticCaptionScene = activeScene.sceneKind === 'kinetic_caption';
    const sceneDurSec = Math.max(0.4, (activeScene.end || 2) - (activeScene.start || 0));
    const effectiveZoom = director.lockStaticPresenter
      ? 1.0
      : isKineticCaptionScene
      ? Math.max(1, directorFrame.presenterZoom)
      : directorFrame.presenterZoom;
    const videoTransform = isPip
      ? 'scale(1.62)'
      : `scale(${effectiveZoom})`;
    const presAnimCss =
      !isHidden && !isPip && !director.lockStaticPresenter
        ? getPresenterAnimCss(activeScene.presenterAnim, sceneDurSec, director.enabled, isPlaying)
        : undefined;

    const effectiveNormalThumbUrl = videoThumbUrl || normalThumbUrl;
    return (
      <div className="pointer-events-none" style={containerStyle}>
        {effectiveNormalThumbUrl ? (
          <div
            key={`norm-pres-${activeScene.id}-${activeScene.presenterAnim || 'def'}`}
            className="w-full h-full"
            style={{ animation: presAnimCss, transformOrigin: '50% 6%' }}
          >
            <img
              src={effectiveNormalThumbUrl}
              alt="Video thumbnail preview"
              decoding="async"
              draggable={false}
              className={`w-full h-full ${isPip ? 'object-cover' : 'object-contain'}`}
              style={{
                objectPosition: isPip ? '50% 6%' : 'center center',
                transform: videoTransform,
                transformOrigin: isPip ? '50% 5%' : '50% 3%',
                transition: 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            />
          </div>
        ) : (
          <div className="w-full h-full bg-slate-900/80 flex items-center justify-center text-[10px] text-slate-400 font-mono">
            Thumbnail Preview
          </div>
        )}
      </div>
    );
  };

  // Presenter layer matches GreenScreenPreview & FFmpeg using cached lightweight thumbnail
  const renderPresenterLayer = () => {
    if (!useGreenScreen || isAudioSource) return null;
    if (directorFrame.hidePresenter) {
      return null;
    }

    const isPip = directorFrame.shotMode === 'presenter_pip' && directorFrame.pipRect;
    const pr = directorFrame.pipRect;
    const sceneDurSec = Math.max(0.4, (activeScene.end || 2) - (activeScene.start || 0));
    const gsPresAnimCss = director.lockStaticPresenter
      ? undefined
      : getPresenterAnimCss(
          activeScene.presenterAnim,
          sceneDurSec,
          director.enabled,
          isPlaying,
          true
        );

    if (isPip && pr) {
      const isTopPip = (directorFrame.pipCorner || '').startsWith('top_');
      return (
        <div
          className="pointer-events-none absolute overflow-hidden flex items-end justify-center"
          style={{
            left: `${pr.x * stageScale}px`,
            top: `${pr.y * stageScale}px`,
            width: `${pr.w * stageScale}px`,
            height: `${pr.h * stageScale}px`,
            zIndex: behindPresenter ? 15 : 21,
            transition: 'all 280ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <div
            key={`gs-pip-${activeScene.id}-${activeScene.presenterAnim || 'def'}-${directorFrame.pipCorner}`}
            className="w-full h-full flex items-end justify-center"
            style={{ animation: gsPresAnimCss, transformOrigin: '50% 10%' }}
          >
            {keyedThumbUrl ? (
              <img
                src={keyedThumbUrl}
                alt="Presenter cutout"
                draggable={false}
                className="w-full h-full object-contain drop-shadow-[0_10px_22px_rgba(0,0,0,0.65)]"
                style={{
                  objectPosition: isTopPip ? '50% 10%' : '50% 100%',
                }}
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-[9px] text-slate-300 font-mono">
                Presenter
              </div>
            )}
          </div>
        </div>
      );
    }

    // Never zoom IN on Green Screen presenter (keeps full body/upper-torso framed cleanly)
    const activeScale = director.lockStaticPresenter
      ? fgScale
      : fgScale * Math.min(1, directorFrame.presenterZoom || 1);
    return (
      <div
        className="pointer-events-none absolute inset-0 flex items-end justify-center overflow-hidden"
        style={{ zIndex: behindPresenter ? 15 : 5 }}
      >
        <div
          className="relative w-full h-full flex items-end justify-center"
          style={{
            transform: `translate3d(${fgOffX}px, ${fgOffY}px, 0) scale(${activeScale})`,
            transformOrigin: 'bottom center',
            transition:
              presenterDragKind !== 'none'
                ? 'none'
                : 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <div
            key={`gs-pres-${activeScene.id}-${activeScene.presenterAnim || 'def'}`}
            className="w-full h-full flex items-end justify-center"
            style={{ animation: gsPresAnimCss, transformOrigin: '50% 10%' }}
          >
            {keyedThumbUrl ? (
              <img
                src={keyedThumbUrl}
                alt="Presenter thumbnail"
                draggable={false}
                className="w-full h-full object-contain object-bottom drop-shadow-[0_12px_24px_rgba(0,0,0,0.65)]"
              />
            ) : (
              <div className="w-3/5 h-3/4 rounded-t-full bg-slate-800/50 border border-white/10 flex items-center justify-center text-[10px] text-slate-400 font-mono">
                Presenter
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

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
      ? `aspect-[16/9] ${stageMaxWClass}`
      : aspectType === '1:1'
      ? `aspect-[1/1] ${stageMaxWClass}`
      : aspectType === '4:5'
      ? `aspect-[4/5] ${stageMaxWClass}`
      : `aspect-[9/16] ${stageMaxWClass}`;

  const sceneFont = activeScene.fontFamily || plan?.recommendedFont || style.fontFamily;
  const sceneEnglishFont = activeScene.englishFontFamily || plan?.recommendedEnglishFont || 'Poppins';
  const sceneAccent = palette.accentColor;
  const sceneBorder = palette.border;
  const sceneTitleColor = palette.titleColor;
  const sceneCardBg = cardBgCss;

  const textStrokeStyle: React.CSSProperties =
    palette.outlineColor !== 'none' && palette.outlineWidth > 0
      ? {
          WebkitTextStroke: `${Math.max(0.8, palette.outlineWidth * 0.9)}px ${palette.outlineColor}`,
          paintOrder: 'stroke fill',
        }
      : {};

  const glowShadowCss =
    palette.glowColor !== 'none' && palette.glowStrength > 0
      ? `0 0 ${Math.round(palette.glowStrength * 1.6)}px ${palette.glowColor}99`
      : undefined;

  const combinedTextShadow = [
    glowShadowCss,
    isTransparent ? '0 4px 14px rgba(0,0,0,0.9)' : undefined,
  ]
    .filter(Boolean)
    .join(', ') || undefined;

  const titleRendered = renderExplainerLinesWithHighlights(
    layout.titleSpec,
    activeScene.title,
    sceneFont,
    importantHighlightColor,
    activeScene.importantWords,
    sceneEnglishFont
  );

  const isKineticScene = activeScene.sceneKind === 'kinetic_caption';
  const is3dLayout = shouldSceneUse3dLayout(activeScene, director);
  const outerDepthHex = blendExplainerHexColors(palette.cardBg, '#020617', 0.68);
  const cardDepthHex = blendExplainerHexColors(palette.subCardBg, '#020617', 0.66);
  const accentDepthHex = blendExplainerHexColors(sceneAccent, '#020617', 0.56);
  const accentLightHex = blendExplainerHexColors(sceneAccent, '#ffffff', 0.34);
  const kineticLayout = useMemo(
    () =>
      isKineticScene
        ? computeKineticCaptionLayout(activeScene, canonical.w, canonical.h)
        : null,
    [isKineticScene, activeScene, canonical.w, canonical.h]
  );

  // Scaled stage box rect in CSS preview pixels for interactive drag/resize overlay handle
  const uiBoxLeft = boxRect.x * stageScale;
  const uiBoxTop = boxRect.y * stageScale;
  const uiBoxW = boxRect.w * stageScale;
  const uiBoxH = boxRect.h * stageScale;
  const allowManualBoxDrag = !isKineticScene && !(director.enabled && director.autoCameraShots);

  return (
    <div className="w-full flex flex-col items-center gap-2">
      <style>{`
        @keyframes meZoomSettle {
          0% { transform: scale(0.35); opacity: 0; }
          60% { transform: scale(1.22); opacity: 1; }
          82% { transform: scale(0.95); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes meSoftSettle {
          0% { transform: scale(0.65) translateY(24px); opacity: 0; }
          72% { transform: scale(1.04) translateY(-2px); opacity: 1; }
          100% { transform: scale(1) translateY(0); opacity: 1; }
        }
        @keyframes meEnterElastic {
          0% { transform: translateY(54px) scale(0.48); opacity: 0; }
          62% { transform: translateY(-8px) scale(1.14); opacity: 1; }
          82% { transform: translateY(2px) scale(0.96); opacity: 1; }
          100% { transform: translateY(0) scale(1); opacity: 1; }
        }
        @keyframes meEnterSlideUp {
          0% { transform: translateY(68px); opacity: 0; }
          100% { transform: translateY(0); opacity: 1; }
        }
        @keyframes meEnterSlideLeft {
          0% { transform: translateX(84px) scale(0.94); opacity: 0; }
          100% { transform: translateX(0) scale(1); opacity: 1; }
        }
        @keyframes meEnterDrawSweep {
          0% { clip-path: inset(0 100% 0 0); transform: translateX(-24px); opacity: 0; }
          20% { opacity: 1; }
          100% { clip-path: inset(0 0 0 0); transform: translateX(0); opacity: 1; }
        }
        @keyframes meEnterTypeReveal {
          0% { clip-path: inset(0 100% 0 0); opacity: 0; }
          10% { opacity: 1; }
          100% { clip-path: inset(0 0 0 0); opacity: 1; }
        }
        @keyframes meEnterZoomBlur {
          0% { transform: scale(1.58); opacity: 0; filter: blur(12px); }
          100% { transform: scale(1); opacity: 1; filter: blur(0px); }
        }
        @keyframes meEnterSplitUnfold {
          0% { clip-path: inset(0 50% 0 50%); opacity: 0; transform: perspective(600px) rotateY(-35deg) scale(0.78); }
          65% { clip-path: inset(0 0 0 0); opacity: 1; transform: perspective(600px) rotateY(4deg) scale(1.03); }
          100% { clip-path: inset(0 0 0 0); opacity: 1; transform: perspective(600px) rotateY(0deg) scale(1); }
        }
        @keyframes meIconPop {
          0% { transform: translateY(32px) scale(0.28) rotate(-10deg); opacity: 0; }
          62% { transform: translateY(-7px) scale(1.24) rotate(3deg); opacity: 1; }
          82% { transform: translateY(2px) scale(0.95); opacity: 1; }
          100% { transform: translateY(0) scale(1) rotate(0deg); opacity: 1; }
        }
        @keyframes meIconFloat {
          0%, 100% { transform: translateY(0) rotate(0deg); }
          50% { transform: translateY(-12px) rotate(3deg); }
        }
        @keyframes meIconPulse {
          0%, 100% { transform: scale(1); filter: drop-shadow(0 0 0px transparent); }
          50% { transform: scale(1.16); filter: drop-shadow(0 0 16px rgba(0, 245, 212, 0.7)); }
        }
        @keyframes meIconSlideIn {
          0% { transform: translateX(64px) scale(0.78); opacity: 0; }
          72% { transform: translateX(-6px) scale(1.05); opacity: 1; }
          100% { transform: translateX(0) scale(1); opacity: 1; }
        }
        @keyframes meIconSpinSettle {
          0% { transform: translateY(-24px) rotate(-140deg) scale(0.3); opacity: 0; }
          68% { transform: translateY(4px) rotate(14deg) scale(1.18); opacity: 1; }
          86% { transform: translateY(-1px) rotate(-4deg) scale(0.97); opacity: 1; }
          100% { transform: translateY(0) rotate(0deg) scale(1); opacity: 1; }
        }
        @keyframes meIconDrawWipe {
          0% { clip-path: inset(0 100% 0 0); transform: translateX(-32px); opacity: 0; }
          25% { opacity: 1; }
          100% { clip-path: inset(0 0 0 0); transform: translateX(0); opacity: 1; }
        }
        @keyframes mePresenterBreath {
          0%, 100% { transform: scale(1) translateY(0px); }
          50% { transform: scale(1.032) translateY(-3px); }
        }
        @keyframes meTransDissolve {
          0% { opacity: 0; transform: scale(0.97); }
          100% { opacity: 1; transform: scale(1); }
        }
        @keyframes meTransZoomThrough {
          0% { opacity: 0; transform: scale(1.45); filter: blur(8px); }
          100% { opacity: 1; transform: scale(1); filter: blur(0px); }
        }
        @keyframes meTransWhipPan {
          0% { opacity: 0; transform: translateX(120px) skewX(-12deg); }
          100% { opacity: 1; transform: translateX(0) skewX(0deg); }
        }
        @keyframes meTransFlashCut {
          0% { opacity: 0; filter: brightness(2.2); }
          50% { opacity: 1; filter: brightness(1.4); }
          100% { opacity: 1; filter: brightness(1); }
        }
        @keyframes meTransGlitch {
          0% { opacity: 0; transform: translateX(-10px); filter: hue-rotate(90deg); }
          30% { opacity: 0.7; transform: translateX(8px); }
          60% { opacity: 0.9; transform: translateX(-4px); }
          100% { opacity: 1; transform: translateX(0); filter: hue-rotate(0deg); }
        }
        @keyframes mePresFadeIn {
          0% { opacity: 0.12; transform: scale(0.98); }
          100% { opacity: 1; transform: scale(1); }
        }
        @keyframes mePresFadeOut {
          0%, 72% { opacity: 1; }
          100% { opacity: 0.14; }
        }
        @keyframes mePresFadeInOut {
          0% { opacity: 0.12; }
          16%, 78% { opacity: 1; }
          100% { opacity: 0.14; }
        }
        @keyframes mePresSlideLeft {
          0% { transform: translateX(36%); opacity: 0.25; }
          100% { transform: translateX(0); opacity: 1; }
        }
        @keyframes mePresSlideRight {
          0% { transform: translateX(-36%); opacity: 0.25; }
          100% { transform: translateX(0); opacity: 1; }
        }
        @keyframes mePresSlideUp {
          0% { transform: translateY(24%); opacity: 0.25; }
          100% { transform: translateY(0); opacity: 1; }
        }
        @keyframes mePresPopUp {
          0% { transform: translateY(12%) scale(0.66); opacity: 0.25; }
          100% { transform: translateY(0) scale(1); opacity: 1; }
        }
        @keyframes mePresElasticPop {
          0% { transform: translateY(14%) scale(0.60); opacity: 0.2; }
          62% { transform: translateY(-2%) scale(1.08); opacity: 1; }
          100% { transform: translateY(0) scale(1); opacity: 1; }
        }
        @keyframes mePresZoomIn {
          0% { transform: scale(1); }
          100% { transform: scale(1.16); }
        }
        @keyframes mePresZoomOut {
          0% { transform: scale(1.22); }
          100% { transform: scale(1); }
        }
        @keyframes mePresGsZoomOut {
          0% { transform: scale(1); }
          100% { transform: scale(0.84); }
        }
        @keyframes mePresBreathe {
          0%, 100% { transform: scale(1) translateY(0px); }
          50% { transform: scale(1.045) translateY(-5px); }
        }
        @keyframes mePresGsBreathe {
          0%, 100% { transform: scale(1) translateY(0px); }
          50% { transform: scale(0.975) translateY(-4px); }
        }
        @keyframes meCapOutFade {
          0% { opacity: 1; transform: scale(1); }
          100% { opacity: 0; transform: scale(0.95); }
        }
        @keyframes meCapOutZoom {
          0% { opacity: 1; transform: scale(1); }
          100% { opacity: 0; transform: scale(1.26); }
        }
        @keyframes meCapOutPop {
          0% { opacity: 1; transform: scale(1); }
          100% { opacity: 0; transform: scale(0.68); }
        }
        @keyframes meCapOutSlideDown {
          0% { opacity: 1; transform: translateY(0); }
          100% { opacity: 0; transform: translateY(28px); }
        }
        @keyframes meCapOutSlideUp {
          0% { opacity: 1; transform: translateY(0); }
          100% { opacity: 0; transform: translateY(-28px); }
        }
        @keyframes meCapOutSlideLeft {
          0% { opacity: 1; transform: translateX(0); }
          100% { opacity: 0; transform: translateX(-42px); }
        }
        @keyframes meCapOutSlideRight {
          0% { opacity: 1; transform: translateX(0); }
          100% { opacity: 0; transform: translateX(42px); }
        }
        @keyframes meCapOutBlur {
          0% { opacity: 1; filter: blur(0px); transform: scale(1); }
          100% { opacity: 0; filter: blur(6px); transform: scale(1.12); }
        }
      `}</style>
      <div
        ref={stageRef}
        onClick={() => onPausePreview?.()}
        onPointerDown={(e) => {
          onPausePreview?.();
          if (useGreenScreen && onPresenterOffsetChange) {
            startPointer(e, 'presenter');
          }
        }}
        onPointerMove={movePointer}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        className={`relative ${stageAspectClass} w-full mx-auto rounded-2xl bg-gradient-to-b from-[#0e1626] to-[#080d17] border border-[#00f5d4]/30 overflow-hidden shadow-2xl select-none ${
          useGreenScreen && onPresenterOffsetChange ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
        style={{ touchAction: useGreenScreen ? 'none' : undefined }}
      >
        {/* Dedicated Green Screen Background Layer (isolated so blur never touches speaker or cards) */}
        {useGreenScreen && (
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              zIndex: 0,
              ...bgStyle,
              ...(gsBgBlurPx > 0
                ? { filter: `blur(${gsBgBlurPx}px)`, transform: 'scale(1.06)' }
                : {}),
            }}
          />
        )}
        {/* Timestamp-triggered Green Screen Background Clip preview (Natural Aspect Ratio + Interactive Border/Resize/Move) */}
        {useGreenScreen && (
          <>
            <PreviewOverlayLayer
              overlays={bgOverlayItems}
              currentTime={currentTime}
              aspectType={aspectType}
              zIndexClass="z-[1]"
              variant="bg"
              renderMode="media"
            />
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
          </>
        )}

        {/* Full-Canvas Dynamic Backdrop when shotMode is fullscreen_graphics or presenter_pip (hidden in floating clear) */}
        {directorFrame.isFullCanvasBackdrop && !isTransparent && (
          <div
            className="pointer-events-none absolute inset-0 transition-colors duration-300"
            style={{
              zIndex: 8,
              background:
                useGreenScreen && activeBgClip
                  ? `linear-gradient(175deg, ${hexToRgbaCss(palette.bg1, 0.28, 'rgba(8, 14, 28, 0.28)')} 0%, ${hexToRgbaCss(palette.bg2, 0.4, 'rgba(16, 22, 36, 0.4)')} 100%)`
                  : `linear-gradient(175deg, ${hexToRgbaCss(palette.bg1, 0.72, 'rgba(8, 14, 28, 0.72)')} 0%, ${hexToRgbaCss(palette.bg2, 0.84, 'rgba(16, 22, 36, 0.84)')} 100%)`,
              backdropFilter: useGreenScreen && activeBgClip ? 'blur(4px)' : 'blur(20px)',
              WebkitBackdropFilter: useGreenScreen && activeBgClip ? 'blur(4px)' : 'blur(20px)',
            }}
          />
        )}

        {/* Normal Video Layer OR Green Screen Cutout Presenter Layer */}
        {renderNormalVideoLayer()}
        {renderPresenterLayer()}

        {/* Canonical Resolution Explainer OR Big Kinetic Caption Layer scaled uniformly 1:1 to preview stage (ONLY after user clicks Generate) */}
        {!isSampleMode && (
        <div
          className="pointer-events-none absolute top-0 left-0"
          style={{
            width: `${canonical.w}px`,
            height: `${canonical.h}px`,
            transform: `scale(${stageScale})`,
            transformOrigin: 'top left',
            zIndex: behindPresenter && useGreenScreen ? 10 : 18,
          }}
        >
          {isKineticScene && kineticLayout ? (
            (() => {
              const activeBeat =
                kineticLayout.beats.find(
                  (b) => currentTime >= b.start - 0.03 && currentTime <= b.end
                ) ||
                kineticLayout.beats.find(
                  (b) => currentTime < b.start
                ) ||
                kineticLayout.beats[kineticLayout.beats.length - 1] ||
                kineticLayout.beats[0];
              if (!activeBeat) return null;
              const isExiting = isPlaying && activeBeat.end - currentTime <= 0.08;
              const beatAnim = getKineticCaptionAnimCss(
                kineticLayout.inAnim,
                kineticLayout.outAnim,
                isExiting
              );
              const lines =
                activeBeat.fittedLines.length > 0
                  ? activeBeat.fittedLines
                  : [activeBeat.text];

              return (
                <div
                  key={`kcap-${activeScene.id}-${activeBeat.id}-${isExiting ? 'out' : 'in'}`}
                  style={{
                    position: 'absolute',
                    left: `${kineticLayout.x - kineticLayout.maxW / 2}px`,
                    top: `${kineticLayout.y}px`,
                    width: `${kineticLayout.maxW}px`,
                    transform: 'translateY(-50%)',
                    textAlign: 'center',
                    fontFamily: `"${sceneFont}", sans-serif`,
                    fontSize: `${activeBeat.fontSize}px`,
                    fontWeight: 900,
                    lineHeight: 1.15,
                    color: '#ffffff',
                    WebkitTextStroke: '3px #04070e',
                    paintOrder: 'stroke fill',
                    textShadow: `0 6px 24px rgba(0,0,0,0.92), 0 0 18px ${sceneAccent}99`,
                  }}
                >
                  <div style={{ animation: beatAnim, transformOrigin: 'center center' }}>
                    {lines.map((ln, lIdx) => {
                      const tokens = ln.split(/\s+/).filter(Boolean);
                      return (
                        <React.Fragment key={`kl-${lIdx}`}>
                          {lIdx > 0 && <br />}
                          {tokens.map((tok, tIdx) => {
                            const isImp =
                              tokenIsImportant(tok, activeBeat.importantWords) ||
                              (activeBeat.isImportant && tokens.length === 1);
                            return (
                              <React.Fragment key={`kt-${lIdx}-${tIdx}`}>
                                {tIdx > 0 && ' '}
                                {isImp ? (
                                  <span
                                    style={{
                                      fontSize: `${kineticLayout.importantScale}em`,
                                      fontWeight: 900,
                                      color: importantHighlightColor,
                                    }}
                                  >
                                    <DualScriptText
                                      text={tok}
                                      bengaliFont={sceneFont}
                                      englishFont={sceneEnglishFont}
                                    />
                                  </span>
                                ) : (
                                  <DualScriptText
                                    text={tok}
                                    bengaliFont={sceneFont}
                                    englishFont={sceneEnglishFont}
                                  />
                                )}
                              </React.Fragment>
                            );
                          })}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>
              );
            })()
          ) : activeScene.codedSceneHtml &&
            activeScene.codedSceneHtml.trim().length > 20 &&
            director.claudeCodedMotion !== false ? (
            <>
              <CodedSceneFrame
                key={`coded-frame-${activeScene.id}`}
                scene={activeScene}
                boxRect={boxRect}
                themeId={themeId}
                currentTime={currentTime}
                isPlaying={isPlaying}
              />

              {/* App-owned synced external Bengali caption bar (matches server ASS renderer) */}
              {!style.noCaptions &&
                (() => {
                  const sortedSlots = [...(activeScene.slots || [])]
                    .filter((sl) => (sl.label || '').trim().length > 0)
                    .sort(
                      (a, b) =>
                        (Number(a.revealAtSec) || activeScene.start) -
                        (Number(b.revealAtSec) || activeScene.start)
                    );
                  let activeCapText = (activeScene.title || '').trim();
                  let activeImpWords = activeScene.importantWords;
                  if (sortedSlots.length > 0) {
                    let chosen = sortedSlots[0];
                    for (let i = 0; i < sortedSlots.length; i++) {
                      const rev = Number(sortedSlots[i].revealAtSec) || activeScene.start;
                      if (currentTime >= rev - 0.03) chosen = sortedSlots[i];
                    }
                    activeCapText = chosen.label.trim();
                    activeImpWords = chosen.importantWords || activeScene.importantWords;
                  }
                  if (!activeCapText) return null;

                  const capFontSize = Math.max(
                    36,
                    Math.round(Math.min(canonical.w, canonical.h) * 0.044)
                  );
                  const capMaxW = Math.round(canonical.w * 0.88);
                  const spaceBelow = canonical.h - (boxRect.y + boxRect.h);
                  const capY =
                    spaceBelow >= 115
                      ? Math.round(boxRect.y + boxRect.h + Math.min(82, spaceBelow * 0.45))
                      : boxRect.y >= 150
                      ? Math.round(boxRect.y - 54)
                      : Math.round(canonical.h * 0.90);
                  const fitted = fitExplainerText(activeCapText, capMaxW, capFontSize, 2);
                  const capLines =
                    fitted.lines.length > 0 ? fitted.lines : [fitted.text || activeCapText];

                  return (
                    <div
                      style={{
                        position: 'absolute',
                        left: `${Math.round((canonical.w - capMaxW) / 2)}px`,
                        top: `${capY}px`,
                        width: `${capMaxW}px`,
                        transform: 'translateY(-50%)',
                        textAlign: 'center',
                        fontFamily: `"${sceneFont}", sans-serif`,
                        fontSize: `${capFontSize}px`,
                        fontWeight: 800,
                        lineHeight: 1.18,
                        color: '#ffffff',
                        WebkitTextStroke: '3px #05070d',
                        paintOrder: 'stroke fill',
                        textShadow:
                          palette.glowColor !== 'none' && palette.glowStrength > 0
                            ? `0 4px 16px rgba(0,0,0,0.85), 0 0 ${Math.round(palette.glowStrength * 1.3)}px ${palette.glowColor}99`
                            : '0 4px 16px rgba(0,0,0,0.85)',
                        pointerEvents: 'none',
                      }}
                    >
                      {capLines.map((ln, lIdx) => {
                        const toks = ln.split(/\s+/).filter(Boolean);
                        return (
                          <React.Fragment key={`cc-${lIdx}`}>
                            {lIdx > 0 && <br />}
                            {toks.map((tok, tIdx) => {
                              const isImp = tokenIsImportant(tok, activeImpWords);
                              return (
                                <React.Fragment key={`cct-${lIdx}-${tIdx}`}>
                                  {tIdx > 0 && ' '}
                                  {isImp ? (
                                    <span style={{ color: importantHighlightColor }}>
                                      <DualScriptText
                                        text={tok}
                                        bengaliFont={sceneFont}
                                        englishFont={sceneEnglishFont}
                                      />
                                    </span>
                                  ) : (
                                    <DualScriptText
                                      text={tok}
                                      bengaliFont={sceneFont}
                                      englishFont={sceneEnglishFont}
                                    />
                                  )}
                                </React.Fragment>
                              );
                            })}
                          </React.Fragment>
                        );
                      })}
                    </div>
                  );
                })()}

              {/* Compact non-intrusive quick photo upload chip when Claude requested custom photography */}
              {onUploadSlotImage &&
                (() => {
                  const missingSlotIdx = (activeScene.slots || []).findIndex(
                    (sl) => sl.needsCustomPng && !sl.customImageDataUrl
                  );
                  if (missingSlotIdx < 0) return null;
                  return (
                    <div
                      style={{
                        position: 'absolute',
                        right: `${Math.max(18, canonical.w - (boxRect.x + boxRect.w) + 12)}px`,
                        top: `${Math.max(24, boxRect.y + boxRect.h - 68)}px`,
                        zIndex: 28,
                        pointerEvents: 'auto',
                      }}
                    >
                      <label
                        onPointerDown={(e) => e.stopPropagation()}
                        style={{
                          background: 'rgba(9, 14, 26, 0.86)',
                          border: `2px solid ${sceneAccent}`,
                          color: '#ffffff',
                          borderRadius: '14px',
                          padding: '8px 14px',
                          fontSize: '20px',
                          fontWeight: 700,
                          fontFamily: `"${sceneFont}", sans-serif`,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                          cursor: 'pointer',
                          boxShadow: '0 8px 20px rgba(0,0,0,0.45)',
                        }}
                      >
                        <ImagePlus style={{ width: 22, height: 22, color: sceneAccent }} />
                        <span>Add Custom Photo #{missingSlotIdx + 1}</span>
                        <input
                          type="file"
                          accept="image/png,image/webp,image/jpeg"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              onUploadSlotImage(activeSceneIndex, missingSlotIdx, file);
                            }
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  );
                })()}
            </>
          ) : (
            <div
              key={`card-box-${activeScene.id}-${activeSceneIndex}`}
              style={{
                position: 'absolute',
                left: `${boxRect.x}px`,
                top: `${boxRect.y}px`,
                width: `${boxRect.w}px`,
                height: `${boxRect.h}px`,
                borderRadius: `${boxRect.r}px`,
                background: sceneCardBg,
                backdropFilter: isTransparent ? 'none' : 'blur(20px) saturate(150%)',
                WebkitBackdropFilter: isTransparent ? 'none' : 'blur(20px) saturate(150%)',
                border: isTransparent
                  ? 'none'
                  : `1.5px solid ${hexToRgbaCss(sceneBorder, is3dLayout ? 0.52 : 0.34, 'rgba(255, 255, 255, 0.20)')}`,
                boxShadow: isTransparent
                  ? 'none'
                  : is3dLayout
                  ? `4px 5px 0 ${outerDepthHex}, 0 22px 46px rgba(0, 0, 0, 0.48), inset 0 1.5px 0 rgba(255, 255, 255, 0.22)`
                  : `0 20px 48px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.08)`,
                animation: getSceneTransitionCss(activeScene.transition, isPlaying),
              }}
            >
            {/* Accent Top Bar (hidden in floating clear) */}
            {!isTransparent && (
              <div
                style={{
                  position: 'absolute',
                  left: `${layout.accentBarRect.x - boxRect.x}px`,
                  top: `${layout.accentBarRect.y - boxRect.y}px`,
                  width: `${layout.accentBarRect.w}px`,
                  height: '3px',
                  backgroundColor: sceneAccent,
                  borderRadius: '99px',
                  boxShadow: `0 0 10px ${sceneAccent}88`,
                  opacity: 0.85,
                }}
              />
            )}

            {/* Header Divider (hidden in floating clear) */}
            {!isTransparent && activeScene.template !== 'headline' && (
              <div
                style={{
                  position: 'absolute',
                  left: '6%',
                  width: '88%',
                  top: `${layout.dividerY - boxRect.y}px`,
                  height: '1px',
                  background: 'linear-gradient(90deg, transparent 0%, rgba(255, 255, 255, 0.18) 50%, transparent 100%)',
                }}
              />
            )}

            {/* Timeline Vertical Spine */}
            {layout.timelineSpine && (
              <div
                style={{
                  position: 'absolute',
                  left: `${
                    layout.timelineSpine.x1 - boxRect.x - layout.timelineSpine.thickness / 2
                  }px`,
                  top: `${layout.timelineSpine.y1 - boxRect.y}px`,
                  width: `${layout.timelineSpine.thickness}px`,
                  height: `${Math.max(8, layout.timelineSpine.y2 - layout.timelineSpine.y1)}px`,
                  backgroundColor: `${sceneAccent}99`,
                  borderRadius: '8px',
                }}
              />
            )}

            {/* Matrix 2x2 Quadrant Guides */}
            {layout.matrixGuides && (
              <>
                <div
                  style={{
                    position: 'absolute',
                    left: `${layout.matrixGuides.cx - boxRect.x - 1.5}px`,
                    top: `${layout.matrixGuides.y1 - boxRect.y}px`,
                    width: '3px',
                    height: `${Math.max(8, layout.matrixGuides.y2 - layout.matrixGuides.y1)}px`,
                    backgroundColor: `${sceneBorder}55`,
                  }}
                />
                {layout.matrixGuides.hasHorizontal && (
                  <div
                    style={{
                      position: 'absolute',
                      left: `${layout.matrixGuides.x1 - boxRect.x}px`,
                      top: `${layout.matrixGuides.cy - boxRect.y - 1.5}px`,
                      width: `${Math.max(8, layout.matrixGuides.x2 - layout.matrixGuides.x1)}px`,
                      height: '3px',
                      backgroundColor: `${sceneBorder}55`,
                    }}
                  />
                )}
              </>
            )}

            {/* Hub & Spoke Vector Connections & Central Hub Node */}
            {layout.hubSpokeMeta && (
              <svg
                width={boxRect.w}
                height={boxRect.h}
                style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}
              >
                {layout.hubSpokeMeta.spokes.map((sp, spIdx) => (
                  <line
                    key={`spoke-${spIdx}`}
                    x1={sp.x1 - boxRect.x}
                    y1={sp.y1 - boxRect.y}
                    x2={sp.x2 - boxRect.x}
                    y2={sp.y2 - boxRect.y}
                    stroke={sceneAccent}
                    strokeOpacity={0.7}
                    strokeWidth={4}
                    strokeLinecap="round"
                  />
                ))}
                {is3dLayout && (
                  <circle
                    cx={layout.hubSpokeMeta.centerX - boxRect.x + 4}
                    cy={layout.hubSpokeMeta.centerY - boxRect.y + 6}
                    r={layout.hubSpokeMeta.centerRadius}
                    fill={accentDepthHex}
                    opacity={0.9}
                  />
                )}
                <circle
                  cx={layout.hubSpokeMeta.centerX - boxRect.x}
                  cy={layout.hubSpokeMeta.centerY - boxRect.y}
                  r={layout.hubSpokeMeta.centerRadius}
                  fill={subCardCss}
                  stroke={sceneAccent}
                  strokeWidth={4}
                />
              </svg>
            )}

            {/* Header Question Icon for Q&A template */}
            {layout.headerIcon && (
              <img
                src={getExplainerIconUrl(layout.headerIcon.iconId)}
                alt="question"
                draggable={false}
                style={{
                  position: 'absolute',
                  left: `${layout.headerIcon.cx - boxRect.x - layout.headerIcon.sizePx / 2}px`,
                  top: `${layout.headerIcon.cy - boxRect.y - layout.headerIcon.sizePx / 2}px`,
                  width: `${layout.headerIcon.sizePx}px`,
                  height: `${layout.headerIcon.sizePx}px`,
                  objectFit: 'contain',
                  animation: getIconMotionCss(activeScene.iconMotion || 'pop_bounce', true),
                }}
              />
            )}

            {/* Scene Title with Director Enter Animation, Outline & Glow */}
            <div
              key={`title-${activeScene.id}`}
              style={{
                position: 'absolute',
                left:
                  layout.titleSpec.align === 'center'
                    ? `${layout.titleSpec.x - boxRect.x - layout.titleSpec.maxW / 2}px`
                    : `${layout.titleSpec.x - boxRect.x}px`,
                top: `${layout.titleSpec.y - boxRect.y}px`,
                width: `${layout.titleSpec.maxW}px`,
                transform: activeScene.topHeadline3d
                  ? 'translateY(-50%) perspective(460px) rotateX(6deg) rotateY(-2deg)'
                  : 'translateY(-50%)',
                fontSize: `${layout.titleSpec.fontSize}px`,
                fontFamily: `"${sceneFont}", sans-serif`,
                lineHeight: 1.18,
                fontWeight: 800,
                color: sceneTitleColor,
                textAlign: layout.titleSpec.align,
                textShadow: (() => {
                  const is3d = Boolean(activeScene.topHeadline3d);
                  if (!is3d) return combinedTextShadow;
                  const extrude3dLayers = [
                    `1px 1.2px 0 #334155`,
                    `2px 2.4px 0 #334155`,
                    `3px 3.6px 0 #0f172a`,
                    `4px 4.8px 0 #0f172a`,
                    `5px 6px 0 ${palette.outlineColor !== 'none' ? palette.outlineColor : '#05070d'}`,
                    `6px 7.5px 6px rgba(0,0,0,0.55)`,
                  ].join(', ');
                  return [extrude3dLayers, combinedTextShadow].filter(Boolean).join(', ');
                })(),
                ...textStrokeStyle,
              }}
            >
              <div
                style={{
                  transformOrigin:
                    layout.titleSpec.align === 'center' ? 'center center' : 'left center',
                  animation: getEnterAnimCss(
                    palette.enterAnim,
                    activeScene.template === 'headline' || titleRendered.hasImportant,
                    director.autoKineticZoom
                  ),
                }}
              >
                {titleRendered.node}
              </div>
            </div>

            {/* Scene Subtitle */}
            {layout.subtitleSpec && activeScene.subtitle && (
              <div
                style={{
                  position: 'absolute',
                  left:
                    layout.subtitleSpec.align === 'center'
                      ? `${layout.subtitleSpec.x - boxRect.x - layout.subtitleSpec.maxW / 2}px`
                      : `${layout.subtitleSpec.x - boxRect.x}px`,
                  top: `${layout.subtitleSpec.y - boxRect.y}px`,
                  width: `${layout.subtitleSpec.maxW}px`,
                  transform: 'translateY(-50%)',
                  fontSize: `${layout.subtitleSpec.fontSize}px`,
                  fontFamily: `"${sceneFont}", sans-serif`,
                  lineHeight: 1.18,
                  fontWeight: 500,
                  color: palette.subTextColor,
                  textAlign: layout.subtitleSpec.align,
                }}
              >
                <DualScriptText
                  text={layout.subtitleSpec.fittedText || activeScene.subtitle}
                  bengaliFont={sceneFont}
                  englishFont={sceneEnglishFont}
                />
              </div>
            )}

            {/* Donut Gauge Template SVG */}
            {layout.donutGauge &&
              (() => {
                const dg = layout.donutGauge;
                const visible = currentTime >= dg.revealAtSec - 0.03;
                const midR = Math.max(12, (dg.outerR + dg.innerR) / 2);
                const strokeW = Math.max(8, dg.outerR - dg.innerR);
                const circ = 2 * Math.PI * midR;
                const targetDash = circ * (Math.max(2, Math.min(100, dg.percent)) / 100);
                const svgSize = dg.outerR * 2 + strokeW;
                return (
                  <div>
                    {is3dLayout && (
                      <svg
                        width={svgSize}
                        height={svgSize}
                        style={{
                          position: 'absolute',
                          left: `${dg.cx - boxRect.x - svgSize / 2 + 3}px`,
                          top: `${dg.cy - boxRect.y - svgSize / 2 + 7}px`,
                          transform: 'rotate(-90deg)',
                          filter: 'drop-shadow(0 8px 12px rgba(0,0,0,0.45))',
                        }}
                      >
                        <circle
                          cx={svgSize / 2}
                          cy={svgSize / 2}
                          r={midR}
                          fill="none"
                          stroke={cardDepthHex}
                          strokeWidth={strokeW}
                        />
                        <circle
                          cx={svgSize / 2}
                          cy={svgSize / 2}
                          r={midR}
                          fill="none"
                          stroke={accentDepthHex}
                          strokeWidth={strokeW}
                          strokeLinecap="round"
                          strokeDasharray={`${visible ? targetDash : 8} ${circ}`}
                          style={{
                            transition: 'stroke-dasharray 85ms cubic-bezier(0.22, 1, 0.36, 1)',
                          }}
                        />
                      </svg>
                    )}
                    <svg
                      width={svgSize}
                      height={svgSize}
                      style={{
                        position: 'absolute',
                        left: `${dg.cx - boxRect.x - svgSize / 2}px`,
                        top: `${dg.cy - boxRect.y - svgSize / 2}px`,
                        transform: 'rotate(-90deg)',
                      }}
                    >
                      <circle
                        cx={svgSize / 2}
                        cy={svgSize / 2}
                        r={midR}
                        fill="none"
                        stroke={subCardCss}
                        strokeWidth={strokeW}
                      />
                      <circle
                        cx={svgSize / 2}
                        cy={svgSize / 2}
                        r={midR}
                        fill="none"
                        stroke={sceneAccent}
                        strokeWidth={strokeW}
                        strokeLinecap="round"
                        strokeDasharray={`${visible ? targetDash : 8} ${circ}`}
                        style={{
                          transition: 'stroke-dasharray 85ms cubic-bezier(0.22, 1, 0.36, 1)',
                        }}
                      />
                    </svg>
                    <div
                      key={`dg-pct-${activeScene.id}-${visible ? 'on' : 'off'}`}
                      style={{
                        position: 'absolute',
                        left: `${dg.percentPos.x - boxRect.x - dg.percentPos.maxW / 2}px`,
                        top: `${dg.percentPos.y - boxRect.y}px`,
                        width: `${dg.percentPos.maxW}px`,
                        transform: 'translateY(-50%)',
                        textAlign: 'center',
                        fontSize: `${dg.percentPos.fontSize}px`,
                        fontWeight: 900,
                        color: importantHighlightColor,
                        fontFamily: `"${sceneEnglishFont}", monospace`,
                        textShadow: combinedTextShadow,
                        ...textStrokeStyle,
                      }}
                    >
                      {dg.percent}%
                    </div>
                    {Boolean(dg.labelPos.fittedText || dg.labelText) && (
                      <div
                        style={{
                          position: 'absolute',
                          left: `${dg.labelPos.x - boxRect.x - dg.labelPos.maxW / 2}px`,
                          top: `${dg.labelPos.y - boxRect.y}px`,
                          width: `${dg.labelPos.maxW}px`,
                          transform: 'translateY(-50%)',
                          textAlign: 'center',
                          fontSize: `${dg.labelPos.fontSize}px`,
                          fontFamily: `"${sceneFont}", sans-serif`,
                          fontWeight: 700,
                          color: palette.titleColor,
                          lineHeight: 1.18,
                        }}
                      >
                        <DualScriptText
                          text={dg.labelPos.fittedText || dg.labelText}
                          bengaliFont={sceneFont}
                          englishFont={sceneEnglishFont}
                        />
                      </div>
                    )}
                  </div>
                );
              })()}

            {/* Stat Highlight Progress Bar */}
            {layout.statBar &&
              (() => {
                const sb = layout.statBar;
                const visible = currentTime >= sb.revealAtSec - 0.03;
                return (
                  <div>
                    {Boolean(sb.labelPos.fittedText || sb.labelText) && (
                      <div
                        style={{
                          position: 'absolute',
                          left: `${sb.labelPos.x - boxRect.x}px`,
                          top: `${sb.labelPos.y - boxRect.y}px`,
                          width: `${sb.labelPos.maxW}px`,
                          transform: 'translateY(-50%)',
                          fontSize: `${sb.labelPos.fontSize}px`,
                          fontFamily: `"${sceneFont}", sans-serif`,
                          fontWeight: 700,
                          color: palette.titleColor,
                          lineHeight: 1.16,
                        }}
                      >
                        <DualScriptText
                          text={sb.labelPos.fittedText || sb.labelText}
                          bengaliFont={sceneFont}
                          englishFont={sceneEnglishFont}
                        />
                      </div>
                    )}
                    <div
                      key={`pct-${activeScene.id}-${visible ? 'on' : 'off'}`}
                      style={{
                        position: 'absolute',
                        right: `${boxRect.x + boxRect.w - sb.percentPos.x}px`,
                        top: `${sb.percentPos.y - boxRect.y}px`,
                        transform: 'translateY(-50%)',
                        fontSize: `${sb.percentPos.fontSize}px`,
                        fontWeight: 900,
                        color: importantHighlightColor,
                        fontFamily: `"${sceneEnglishFont}", monospace`,
                      }}
                      className="tabular-nums"
                    >
                      <span
                        className="inline-block"
                        style={{
                          transformOrigin: 'right center',
                          animation:
                            visible && director.autoKineticZoom
                              ? 'meZoomSettle 65ms cubic-bezier(0.22, 1, 0.36, 1) forwards'
                              : undefined,
                        }}
                      >
                        {sb.percent}%
                      </span>
                    </div>
                    <div
                      style={{
                        position: 'absolute',
                        left: `${sb.x - boxRect.x}px`,
                        top: `${sb.y - boxRect.y}px`,
                        width: `${sb.w}px`,
                        height: `${sb.h}px`,
                        borderRadius: `${sb.r}px`,
                        backgroundColor: subCardCss,
                        border: `2px solid ${palette.border}66`,
                        boxShadow: is3dLayout
                          ? `0 5px 0 ${cardDepthHex}, 0 10px 18px rgba(0, 0, 0, 0.42), inset 0 1.5px 0 rgba(255, 255, 255, 0.22)`
                          : undefined,
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: visible ? `${sb.percent}%` : '8%',
                          height: '100%',
                          borderRadius: `${sb.r}px`,
                          background: is3dLayout
                            ? `linear-gradient(180deg, ${accentLightHex} 0%, ${palette.accentColor} 58%, ${accentDepthHex} 100%)`
                            : palette.accentColor,
                          boxShadow: is3dLayout
                            ? `inset 0 2px 0 rgba(255, 255, 255, 0.45), inset 0 -3px 0 ${accentDepthHex}`
                            : undefined,
                          transition: 'width 85ms cubic-bezier(0.22, 1, 0.36, 1)',
                        }}
                      />
                    </div>
                  </div>
                );
              })()}

            {/* Quote Card Decorative Giant Quotation Marks */}
            {layout.quoteMeta && (
              <>
                <div
                  style={{
                    position: 'absolute',
                    left: `${layout.quoteMeta.openQuote.x - boxRect.x}px`,
                    top: `${layout.quoteMeta.openQuote.y - boxRect.y}px`,
                    transform: 'translate(-50%, -50%)',
                    fontSize: `${layout.quoteMeta.openQuote.sizePx}px`,
                    fontFamily: `"${sceneEnglishFont}", serif`,
                    fontWeight: 900,
                    color: sceneAccent,
                    opacity: 0.38,
                    pointerEvents: 'none',
                    userSelect: 'none',
                    lineHeight: 1,
                  }}
                >
                  “
                </div>
                {layout.quoteMeta.closeQuote && (
                  <div
                    style={{
                      position: 'absolute',
                      left: `${layout.quoteMeta.closeQuote.x - boxRect.x}px`,
                      top: `${layout.quoteMeta.closeQuote.y - boxRect.y}px`,
                      transform: 'translate(-50%, -50%)',
                      fontSize: `${layout.quoteMeta.closeQuote.sizePx}px`,
                      fontFamily: `"${sceneEnglishFont}", serif`,
                      fontWeight: 900,
                      color: sceneAccent,
                      opacity: 0.38,
                      pointerEvents: 'none',
                      userSelect: 'none',
                      lineHeight: 1,
                    }}
                  >
                    ”
                  </div>
                )}
              </>
            )}

            {/* Progressive Stepper Vertical Track & Milestone Badges */}
            {layout.stepperMeta && (
              <div>
                <div
                  style={{
                    position: 'absolute',
                    left: `${layout.stepperMeta.trackX - boxRect.x - layout.stepperMeta.thickness / 2}px`,
                    top: `${layout.stepperMeta.trackY1 - boxRect.y}px`,
                    width: `${layout.stepperMeta.thickness}px`,
                    height: `${Math.max(8, layout.stepperMeta.trackY2 - layout.stepperMeta.trackY1)}px`,
                    backgroundColor: `${sceneAccent}99`,
                    borderRadius: '6px',
                  }}
                />
                {layout.stepperMeta.steps.map((st) => {
                  const stepSlot = layout.slots[st.slotIndex];
                  const revealed = stepSlot ? currentTime >= stepSlot.revealAtSec - 0.03 : true;
                  return (
                    <div
                      key={`step-${st.stepNumber}`}
                      style={{
                        position: 'absolute',
                        left: `${st.cx - boxRect.x - st.radius}px`,
                        top: `${st.cy - boxRect.y - st.radius}px`,
                        width: `${st.radius * 2}px`,
                        height: `${st.radius * 2}px`,
                        borderRadius: '50%',
                        backgroundColor: subCardCss,
                        border: `2px solid ${sceneAccent}`,
                        boxShadow: is3dLayout
                          ? `0 4px 0 ${accentDepthHex}, 0 6px 12px rgba(0,0,0,0.35)`
                          : `0 0 14px ${sceneAccent}40`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: `${Math.round(st.radius * 1.05)}px`,
                        fontWeight: 900,
                        color: importantHighlightColor,
                        fontFamily: `"${sceneEnglishFont}", monospace`,
                        opacity: revealed ? 1 : 0,
                        transform: revealed ? 'scale(1)' : 'scale(0.5)',
                        transition: 'transform 65ms cubic-bezier(0.22, 1, 0.36, 1), opacity 50ms ease',
                        pointerEvents: 'none',
                        zIndex: 3,
                      }}
                    >
                      {st.stepNumber}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Mind Map Central Node & Branch Connectors */}
            {layout.mindMapMeta && (
              <>
                <svg
                  width={boxRect.w}
                  height={boxRect.h}
                  style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none', zIndex: 1 }}
                >
                  {layout.mindMapMeta.branches.map((br, brIdx) => (
                    <line
                      key={`branch-${brIdx}`}
                      x1={br.x1 - boxRect.x}
                      y1={br.y1 - boxRect.y}
                      x2={br.x2 - boxRect.x}
                      y2={br.y2 - boxRect.y}
                      stroke={sceneAccent}
                      strokeOpacity={0.65}
                      strokeWidth={3}
                      strokeLinecap="round"
                    />
                  ))}
                </svg>
                <div
                  style={{
                    position: 'absolute',
                    left: `${layout.mindMapMeta.centerX - boxRect.x - layout.mindMapMeta.centerW / 2}px`,
                    top: `${layout.mindMapMeta.centerY - boxRect.y - layout.mindMapMeta.centerH / 2}px`,
                    width: `${layout.mindMapMeta.centerW}px`,
                    height: `${layout.mindMapMeta.centerH}px`,
                    borderRadius: `${Math.round(layout.mindMapMeta.centerH * 0.28)}px`,
                    backgroundColor: subCardCss,
                    border: `2px solid ${sceneAccent}`,
                    boxShadow: is3dLayout
                      ? `0 6px 0 ${cardDepthHex}, 0 10px 20px rgba(0,0,0,0.38)`
                      : `0 0 18px ${sceneAccent}35`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '8px 14px',
                    textAlign: 'center',
                    zIndex: 3,
                  }}
                >
                  <div
                    style={{
                      fontSize: `${layout.mindMapMeta.centerTitleSpec.fontSize}px`,
                      fontFamily: `"${sceneFont}", sans-serif`,
                      fontWeight: 800,
                      color: sceneTitleColor,
                      lineHeight: 1.18,
                    }}
                  >
                    <DualScriptText
                      text={layout.mindMapMeta.centerTitleSpec.fittedText || activeScene.title}
                      bengaliFont={sceneFont}
                      englishFont={sceneEnglishFont}
                    />
                  </div>
                </div>
              </>
            )}

            {/* Pyramid Hierarchy Level Badge Pills */}
            {layout.pyramidMeta && (
              <div>
                {layout.pyramidMeta.tiers.map((t) => {
                  const slotItem = layout.slots[t.slotIndex];
                  const revealed = slotItem ? currentTime >= slotItem.revealAtSec - 0.03 : true;
                  const bW = 30;
                  const bH = 18;
                  const bCx = t.x - boxRect.x + 19;
                  const bCy = t.y - boxRect.y + 13;
                  return (
                    <div
                      key={`pyr-tier-${t.tierIndex}`}
                      style={{
                        position: 'absolute',
                        left: `${bCx - bW / 2}px`,
                        top: `${bCy - bH / 2}px`,
                        width: `${bW}px`,
                        height: `${bH}px`,
                        borderRadius: '6px',
                        backgroundColor: `${sceneAccent}25`,
                        border: `1px solid ${sceneAccent}88`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '12px',
                        fontWeight: 800,
                        fontFamily: `"${sceneEnglishFont}", monospace`,
                        color: importantHighlightColor,
                        opacity: revealed ? 1 : 0,
                        transform: revealed ? 'scale(1)' : 'scale(0.6)',
                        transition: 'transform 65ms ease, opacity 50ms ease',
                        pointerEvents: 'none',
                        zIndex: 3,
                      }}
                    >
                      L{t.levelNum}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Cycle Loop Revolving Orbit Path & Directional Arrowheads */}
            {layout.cycleMeta && (
              <div>
                <div
                  style={{
                    position: 'absolute',
                    left: `${layout.cycleMeta.centerX - boxRect.x - layout.cycleMeta.radius}px`,
                    top: `${layout.cycleMeta.centerY - boxRect.y - layout.cycleMeta.radius}px`,
                    width: `${layout.cycleMeta.radius * 2}px`,
                    height: `${layout.cycleMeta.radius * 2}px`,
                    borderRadius: '50%',
                    border: `2px dashed ${sceneAccent}66`,
                    pointerEvents: 'none',
                  }}
                />
                {layout.cycleMeta.arrows.map((arr, arrIdx) => (
                  <div
                    key={`cycle-arr-${arrIdx}`}
                    style={{
                      position: 'absolute',
                      left: `${arr.arrowCx - boxRect.x}px`,
                      top: `${arr.arrowCy - boxRect.y}px`,
                      transform: `translate(-50%, -50%) rotate(${arr.angleDeg}deg)`,
                      fontSize: '20px',
                      color: importantHighlightColor,
                      pointerEvents: 'none',
                      userSelect: 'none',
                      lineHeight: 1,
                      zIndex: 2,
                    }}
                  >
                    ➔
                  </div>
                ))}
              </div>
            )}

            {/* Funnel Pipeline Stage Badges */}
            {layout.funnelMeta && (
              <div>
                {layout.funnelMeta.stages.map((st) => {
                  const slotItem = layout.slots[st.slotIndex];
                  const revealed = slotItem ? currentTime >= slotItem.revealAtSec - 0.03 : true;
                  const bW = 30;
                  const bH = 18;
                  const bCx = st.x - boxRect.x + 19;
                  const bCy = st.y - boxRect.y + 13;
                  const stNumStr = String(st.stageIndex + 1).padStart(2, '0');
                  return (
                    <div
                      key={`funnel-st-${st.stageIndex}`}
                      style={{
                        position: 'absolute',
                        left: `${bCx - bW / 2}px`,
                        top: `${bCy - bH / 2}px`,
                        width: `${bW}px`,
                        height: `${bH}px`,
                        borderRadius: '5px',
                        backgroundColor: `${sceneAccent}25`,
                        border: `1px solid ${sceneAccent}88`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '11px',
                        fontWeight: 800,
                        fontFamily: `"${sceneEnglishFont}", monospace`,
                        color: importantHighlightColor,
                        opacity: revealed ? 1 : 0,
                        transform: revealed ? 'scale(1)' : 'scale(0.6)',
                        transition: 'transform 65ms ease, opacity 50ms ease',
                        pointerEvents: 'none',
                        zIndex: 3,
                      }}
                    >
                      {stNumStr}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Versus Battle Central Glowing "VS" Badge & Divider */}
            {layout.versusMeta && (
              <div>
                {layout.versusMeta.dividerX !== undefined && (
                  <div
                    style={{
                      position: 'absolute',
                      left: `${layout.versusMeta.dividerX - boxRect.x - 1}px`,
                      top: `${layout.versusMeta.vsBadgeCy - boxRect.y - Math.round(boxRect.h * 0.38)}px`,
                      width: '2px',
                      height: `${Math.round(boxRect.h * 0.76)}px`,
                      background: 'linear-gradient(180deg, transparent 0%, rgba(255,255,255,0.25) 50%, transparent 100%)',
                      pointerEvents: 'none',
                    }}
                  />
                )}
                {layout.versusMeta.dividerY !== undefined && (
                  <div
                    style={{
                      position: 'absolute',
                      left: `${layout.versusMeta.vsBadgeCx - boxRect.x - Math.round(boxRect.w * 0.38)}px`,
                      top: `${layout.versusMeta.dividerY - boxRect.y - 1}px`,
                      width: `${Math.round(boxRect.w * 0.76)}px`,
                      height: '2px',
                      background: 'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.25) 50%, transparent 100%)',
                      pointerEvents: 'none',
                    }}
                  />
                )}
                <div
                  style={{
                    position: 'absolute',
                    left: `${layout.versusMeta.vsBadgeCx - boxRect.x - layout.versusMeta.badgeRadius}px`,
                    top: `${layout.versusMeta.vsBadgeCy - boxRect.y - layout.versusMeta.badgeRadius}px`,
                    width: `${layout.versusMeta.badgeRadius * 2}px`,
                    height: `${layout.versusMeta.badgeRadius * 2}px`,
                    borderRadius: '50%',
                    backgroundColor: subCardCss,
                    border: `3px solid ${importantHighlightColor}`,
                    boxShadow: is3dLayout
                      ? `0 5px 0 ${accentDepthHex}, 0 8px 18px rgba(0,0,0,0.5), 0 0 20px ${importantHighlightColor}40`
                      : `0 0 24px ${importantHighlightColor}55`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: `${Math.round(layout.versusMeta.badgeRadius * 0.95)}px`,
                    fontWeight: 900,
                    fontFamily: `"${sceneEnglishFont}", sans-serif`,
                    color: '#ffffff',
                    zIndex: 4,
                    pointerEvents: 'none',
                    textShadow: '0 2px 4px rgba(0,0,0,0.8)',
                  }}
                >
                  VS
                </div>
              </div>
            )}

            {/* Progress Meter Growth Bar */}
            {layout.progressMeter &&
              (() => {
                const pm = layout.progressMeter;
                const visible = currentTime >= pm.revealAtSec - 0.03;
                return (
                  <div>
                    {Boolean(pm.labelPos.fittedText || pm.labelText) && (
                      <div
                        style={{
                          position: 'absolute',
                          left: `${pm.labelPos.x - boxRect.x}px`,
                          top: `${pm.labelPos.y - boxRect.y}px`,
                          width: `${pm.labelPos.maxW}px`,
                          transform: 'translateY(-50%)',
                          fontSize: `${pm.labelPos.fontSize}px`,
                          fontFamily: `"${sceneFont}", sans-serif`,
                          fontWeight: 700,
                          color: palette.titleColor,
                          lineHeight: 1.16,
                        }}
                      >
                        <DualScriptText
                          text={pm.labelPos.fittedText || pm.labelText}
                          bengaliFont={sceneFont}
                          englishFont={sceneEnglishFont}
                        />
                      </div>
                    )}
                    <div
                      key={`pm-pct-${activeScene.id}-${visible ? 'on' : 'off'}`}
                      style={{
                        position: 'absolute',
                        right: `${boxRect.x + boxRect.w - pm.percentPos.x}px`,
                        top: `${pm.percentPos.y - boxRect.y}px`,
                        transform: 'translateY(-50%)',
                        fontSize: `${pm.percentPos.fontSize}px`,
                        fontWeight: 900,
                        color: importantHighlightColor,
                        fontFamily: `"${sceneEnglishFont}", monospace`,
                      }}
                      className="tabular-nums"
                    >
                      <span
                        className="inline-block"
                        style={{
                          transformOrigin: 'right center',
                          animation:
                            visible && director.autoKineticZoom
                              ? 'meZoomSettle 65ms cubic-bezier(0.22, 1, 0.36, 1) forwards'
                              : undefined,
                        }}
                      >
                        {pm.percent}%
                      </span>
                    </div>
                    <div
                      style={{
                        position: 'absolute',
                        left: `${pm.x - boxRect.x}px`,
                        top: `${pm.y - boxRect.y}px`,
                        width: `${pm.w}px`,
                        height: `${pm.h}px`,
                        borderRadius: `${pm.r}px`,
                        backgroundColor: subCardCss,
                        border: `2px solid ${palette.border}66`,
                        boxShadow: is3dLayout
                          ? `0 5px 0 ${cardDepthHex}, 0 10px 18px rgba(0, 0, 0, 0.42), inset 0 1.5px 0 rgba(255, 255, 255, 0.22)`
                          : undefined,
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: visible ? `${pm.percent}%` : '8%',
                          height: '100%',
                          borderRadius: `${pm.r}px`,
                          background: is3dLayout
                            ? `linear-gradient(180deg, ${accentLightHex} 0%, ${palette.accentColor} 58%, ${accentDepthHex} 100%)`
                            : palette.accentColor,
                          boxShadow: is3dLayout
                            ? `inset 0 2px 0 rgba(255, 255, 255, 0.45), inset 0 -3px 0 ${accentDepthHex}`
                            : undefined,
                          transition: 'width 85ms cubic-bezier(0.22, 1, 0.36, 1)',
                        }}
                      />
                    </div>
                  </div>
                );
              })()}

            {/* Animated Connectors (Arrows, VS, Math Operators) */}
            {layout.connectors.map((conn) => {
              const revealed = currentTime >= conn.revealAtSec - 0.03;
              return (
                <img
                  key={`${conn.id}-${revealed ? 'on' : 'off'}`}
                  src={getExplainerIconUrl(conn.iconId)}
                  alt={conn.iconId}
                  draggable={false}
                  style={{
                    position: 'absolute',
                    left: `${conn.cx - boxRect.x - conn.sizePx / 2}px`,
                    top: `${conn.cy - boxRect.y - conn.sizePx / 2}px`,
                    width: `${conn.sizePx}px`,
                    height: `${conn.sizePx}px`,
                    objectFit: 'contain',
                    opacity: revealed ? 1 : 0,
                    pointerEvents: 'none',
                    transform: revealed ? 'scale(1)' : 'scale(0.35)',
                    animation: revealed ? 'meIconPop 60ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards' : undefined,
                  }}
                />
              );
            })}

            {/* Visual Slots (Cards, SVG/PNG Icons, Dual-Script Labels with Instant Word-Synced Reveal & Hold) */}
            {layout.slots.map((item, sIdx) => {
              const revealed = currentTime >= item.revealAtSec - 0.03;
              const iconSrc = item.slot.customImageDataUrl || getExplainerIconUrl(item.iconId);
              const isShowcaseScene = activeScene.template === 'image_showcase';
              const showLabel =
                !(
                  activeScene.template === 'headline' &&
                  sIdx === 0 &&
                  (item.slot.label || '').trim() === (activeScene.title || '').trim()
                ) &&
                !(
                  isShowcaseScene &&
                  sIdx === 0 &&
                  (item.slot.label || '').trim() === (activeScene.title || '').trim()
                );
              const slotFont = item.slot.fontFamily || sceneFont;
              const slotEnglishFont = item.slot.englishFontFamily || sceneEnglishFont;
              const slotTextColor = item.slot.textColor || palette.bodyColor;
              const slotEnterAnim = item.slot.enterAnim || palette.enterAnim;
              const slotIconMotion = item.slot.iconMotion || palette.iconMotion;
              const hasCustomImg = Boolean(item.slot.customImageDataUrl);
              const mf = item.mediaFrame;
              const isPlaceholderFrame = Boolean(mf?.isPlaceholder);
              const mediaW = item.iconPos.widthPx || item.iconPos.sizePx;
              const mediaH = item.iconPos.heightPx || item.iconPos.sizePx;

              const labelRendered = renderExplainerLinesWithHighlights(
                item.labelPos,
                item.slot.label,
                slotFont,
                importantHighlightColor,
                item.slot.importantWords,
                slotEnglishFont
              );
              const isPunchSlot = Boolean(item.slot.isImportant) || labelRendered.hasImportant;

              const isDuelBattle = activeScene.template === 'versus_battle';
              const isStepperScene = activeScene.template === 'progressive_stepper';
              const latestRevealedIdx = layout.slots.reduce((latest, s, idx) => {
                return currentTime >= s.revealAtSec - 0.03 ? idx : latest;
              }, -1);
              const isStepSpotlight = isStepperScene && sIdx === latestRevealedIdx;
              const isStepDimmed = isStepperScene && latestRevealedIdx > -1 && sIdx < latestRevealedIdx;

              const slotCardBg = layout.isBeforeAfter
                ? sIdx === 0
                  ? 'rgba(244, 63, 94, 0.14)'
                  : 'rgba(45, 212, 191, 0.14)'
                : isDuelBattle
                ? sIdx === 0
                  ? 'rgba(6, 182, 212, 0.16)'
                  : 'rgba(244, 63, 94, 0.16)'
                : isPunchSlot || isStepSpotlight
                ? `linear-gradient(135deg, ${hexToRgbaCss(palette.subCardBg, 0.45, 'rgba(255,255,255,0.09)')} 0%, ${hexToRgbaCss(sceneAccent, 0.18, `${sceneAccent}2e`)} 100%)`
                : subCardCss;
              const slotCardBorder = layout.isBeforeAfter
                ? sIdx === 0
                  ? 'rgba(244, 63, 94, 0.42)'
                  : 'rgba(45, 212, 191, 0.42)'
                : isDuelBattle
                ? sIdx === 0
                  ? 'rgba(6, 182, 212, 0.52)'
                  : 'rgba(244, 63, 94, 0.52)'
                : isPunchSlot || isStepSpotlight
                ? hexToRgbaCss(sceneAccent, 0.58, `${sceneAccent}94`)
                : hexToRgbaCss(sceneBorder, 0.28, 'rgba(255, 255, 255, 0.18)');
              const showLeftStrip = false;
              const haloSize = Math.round(item.iconPos.sizePx + 20);
              const showCircularHalo = false;
              const cardEnterCss = revealed
                ? getEnterAnimCss(slotEnterAnim, isPunchSlot, director.autoKineticZoom) ||
                  'meSoftSettle 50ms ease-out forwards'
                : undefined;

              return (
                <div
                  key={item.slot.id || sIdx}
                  style={{
                    opacity: revealed ? (isStepDimmed ? 0.72 : 1) : 0,
                    visibility: revealed ? 'visible' : 'hidden',
                    pointerEvents: revealed ? 'auto' : 'none',
                    transition: isStepperScene ? 'opacity 300ms ease' : undefined,
                  }}
                >
                  {!isTransparent && !(isShowcaseScene && sIdx === 0) && (
                    <div
                      key={`card-${activeScene.id}-${item.slot.id || sIdx}-${revealed ? 'on' : 'off'}`}
                      style={{
                        position: 'absolute',
                        left: `${item.cardRect.x - boxRect.x}px`,
                        top: `${item.cardRect.y - boxRect.y}px`,
                        width: `${item.cardRect.w}px`,
                        height: `${item.cardRect.h}px`,
                        borderRadius: `${item.cardRect.r}px`,
                        background: slotCardBg,
                        backdropFilter: 'blur(14px)',
                        WebkitBackdropFilter: 'blur(14px)',
                        border: `1.5px solid ${slotCardBorder}`,
                        boxShadow: is3dLayout
                          ? `3px 4px 0 ${
                              layout.isBeforeAfter
                                ? sIdx === 0
                                  ? '#881337'
                                  : '#115e59'
                                : cardDepthHex
                            }, 5px 6px 0 rgba(2, 6, 23, 0.65), 0 12px 22px rgba(0, 0, 0, 0.38), inset 0 1.5px 0 rgba(255, 255, 255, 0.28)`
                          : isPunchSlot && !layout.isBeforeAfter
                          ? `0 8px 24px ${sceneAccent}24`
                          : '0 6px 18px rgba(0, 0, 0, 0.22)',
                        transform: is3dLayout ? 'perspective(760px) rotateX(2.5deg)' : undefined,
                        animation: cardEnterCss,
                      }}
                    >
                      {showLeftStrip && (
                        <div
                          style={{
                            position: 'absolute',
                            left: '10px',
                            top: '25%',
                            width: '4px',
                            height: '50%',
                            borderRadius: '99px',
                            backgroundColor: isPunchSlot ? sceneAccent : 'rgba(255, 255, 255, 0.35)',
                          }}
                        />
                      )}
                    </div>
                  )}

                  {/* Template Media Placeholder / Large Hero Showcase Frame */}
                  {mf && (isPlaceholderFrame || (isShowcaseScene && sIdx === 0 && mf.isLarge)) && (
                    <div
                      key={`mf-${activeScene.id}-${item.slot.id || sIdx}-${revealed ? 'on' : 'off'}`}
                      style={{
                        position: 'absolute',
                        left: `${mf.x - boxRect.x}px`,
                        top: `${mf.y - boxRect.y}px`,
                        width: `${mf.w}px`,
                        height: `${mf.h}px`,
                        borderRadius: `${mf.r}px`,
                        overflow: 'hidden',
                        background: isPlaceholderFrame
                          ? `${sceneAccent}14`
                          : hasCustomImg && mf.isLarge
                          ? `radial-gradient(circle at 50% 45%, ${hexToRgbaCss(sceneAccent, 0.16, `${sceneAccent}29`)} 0%, ${hexToRgbaCss(palette.cardBg, 0.72, 'rgba(10,16,28,0.72)')} 100%)`
                          : 'transparent',
                        border: isPlaceholderFrame
                          ? `${mf.isLarge ? '4px' : '3px'} dashed ${sceneAccent}d8`
                          : hasCustomImg && mf.isLarge
                          ? `2.5px solid ${hexToRgbaCss(sceneAccent, 0.65, sceneAccent)}`
                          : `1.5px solid ${hexToRgbaCss(sceneBorder, 0.32, `${sceneAccent}44`)}`,
                        boxShadow: is3dLayout
                          ? `4px 5px 0 ${
                              hasCustomImg && mf.isLarge ? accentDepthHex : cardDepthHex
                            }, 7px 9px 0 rgba(2, 6, 23, 0.72), 0 16px 32px rgba(0, 0, 0, 0.52), inset 0 1.5px 0 rgba(255, 255, 255, 0.34)`
                          : hasCustomImg && mf.isLarge
                          ? `0 18px 42px rgba(0,0,0,0.48), 0 0 24px ${hexToRgbaCss(sceneAccent, 0.18, `${sceneAccent}2e`)}`
                          : 'none',
                        transform: is3dLayout ? 'perspective(760px) rotateX(3deg) rotateY(-2deg)' : undefined,
                        animation: cardEnterCss,
                      }}
                    />
                  )}

                  {/* Circular Icon Halo Backdrop for standard built-in SVG/PNG icons */}
                  {showCircularHalo && (
                    <div
                      style={{
                        position: 'absolute',
                        left: `${item.iconPos.cx - boxRect.x - haloSize / 2}px`,
                        top: `${item.iconPos.cy - boxRect.y - haloSize / 2}px`,
                        width: `${haloSize}px`,
                        height: `${haloSize}px`,
                        borderRadius: '50%',
                        backgroundColor: isPunchSlot
                          ? `${sceneAccent}1c`
                          : hexToRgbaCss(palette.subCardBg, 0.45, 'rgba(255, 255, 255, 0.08)'),
                        border: `1.2px solid ${isPunchSlot ? sceneAccent + '55' : hexToRgbaCss(sceneBorder, 0.28, 'rgba(255, 255, 255, 0.18)')}`,
                        boxShadow: is3dLayout
                          ? `2px 3px 0 ${cardDepthHex}, 0 6px 12px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.28)`
                          : undefined,
                        backdropFilter: 'blur(8px)',
                        WebkitBackdropFilter: 'blur(8px)',
                      }}
                    />
                  )}

                  <img
                    key={`icon-${activeScene.id}-${item.slot.id || sIdx}-${revealed ? 'on' : 'off'}`}
                    src={iconSrc}
                    alt={item.slot.label}
                    draggable={false}
                    style={{
                      position: 'absolute',
                      left: hasCustomImg
                        ? `${item.cardRect.x - boxRect.x + 2}px`
                        : `${item.iconPos.cx - boxRect.x - item.iconPos.sizePx / 2}px`,
                      top: hasCustomImg
                        ? `${item.cardRect.y - boxRect.y + 2}px`
                        : `${item.iconPos.cy - boxRect.y - item.iconPos.sizePx / 2}px`,
                      width: `${hasCustomImg ? Math.max(24, item.cardRect.w - 4) : item.iconPos.sizePx}px`,
                      height: `${hasCustomImg ? Math.max(24, item.cardRect.h - 4) : item.iconPos.sizePx}px`,
                      objectFit: hasCustomImg ? 'cover' : 'contain',
                      borderRadius: hasCustomImg ? `${Math.max(4, item.cardRect.r - 2)}px` : undefined,
                      opacity: isPlaceholderFrame && mf?.isLarge ? 0.85 : 1,
                      animation: getIconMotionCss(slotIconMotion, revealed),
                    }}
                  />

                  {/* Large Placeholder Upload Guidance Note inside dashed template frame */}
                  {isPlaceholderFrame && mf && mf.isLarge && mf.w >= 240 && mf.h >= 190 && (
                    <div
                      style={{
                        position: 'absolute',
                        left: `${mf.x - boxRect.x + 14}px`,
                        top: `${mf.y - boxRect.y + mf.h - Math.min(110, Math.round(mf.h * 0.34))}px`,
                        width: `${Math.max(120, mf.w - 28)}px`,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        pointerEvents: onUploadSlotImage ? 'auto' : 'none',
                        zIndex: 28,
                      }}
                    >
                      <label
                        onPointerDown={(e) => e.stopPropagation()}
                        style={{
                          background: 'rgba(9, 14, 26, 0.88)',
                          border: `2px solid ${sceneAccent}`,
                          color: '#ffffff',
                          borderRadius: '14px',
                          padding: '8px 16px',
                          fontSize: `${Math.max(18, Math.round(mf.w * 0.032))}px`,
                          fontWeight: 700,
                          fontFamily: `"${slotFont}", sans-serif`,
                          textAlign: 'center',
                          lineHeight: 1.25,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                          cursor: onUploadSlotImage ? 'pointer' : 'default',
                          boxShadow: '0 8px 20px rgba(0,0,0,0.45)',
                        }}
                      >
                        <ImagePlus style={{ width: 22, height: 22, color: sceneAccent, flexShrink: 0 }} />
                        <span>{mf.mediaSpec?.specText || mf.hint || '800x800 px • Square shape • Aspect Ratio 1:1'}</span>
                        {onUploadSlotImage && (
                          <input
                            type="file"
                            accept="image/png,image/webp,image/jpeg"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                onUploadSlotImage(activeSceneIndex, sIdx, file);
                              }
                              e.target.value = '';
                            }}
                          />
                        )}
                      </label>
                    </div>
                  )}

                  {showLabel && item.slot.label && (
                    <div
                      key={`lbl-${activeScene.id}-${item.slot.id || sIdx}-${revealed ? 'on' : 'off'}`}
                      style={{
                        position: 'absolute',
                        left:
                          item.labelPos.align === 'center'
                            ? `${item.labelPos.x - boxRect.x - item.labelPos.maxW / 2}px`
                            : `${item.labelPos.x - boxRect.x}px`,
                        top: `${item.labelPos.y - boxRect.y}px`,
                        width: `${item.labelPos.maxW}px`,
                        transform: 'translateY(-50%)',
                        fontSize: `${item.labelPos.fontSize}px`,
                        fontFamily: `"${slotFont}", sans-serif`,
                        lineHeight: 1.18,
                        fontWeight: 700,
                        color: slotTextColor,
                        textAlign: item.labelPos.align,
                        textShadow: combinedTextShadow,
                        ...textStrokeStyle,
                      }}
                    >
                      <div
                        style={{
                          transformOrigin:
                            item.labelPos.align === 'center' ? 'center center' : 'left center',
                          animation: revealed
                            ? getEnterAnimCss(slotEnterAnim, isPunchSlot, director.autoKineticZoom) ||
                              'meSoftSettle 50ms ease-out forwards'
                            : undefined,
                        }}
                      >
                        {labelRendered.node}
                      </div>
                    </div>
                  )}

                  {item.sublabelPos && item.slot.sublabel && (
                    <div
                      key={`sublbl-${activeScene.id}-${item.slot.id || sIdx}-${revealed ? 'on' : 'off'}`}
                      style={{
                        position: 'absolute',
                        left:
                          item.sublabelPos.align === 'center'
                            ? `${item.sublabelPos.x - boxRect.x - item.sublabelPos.maxW / 2}px`
                            : `${item.sublabelPos.x - boxRect.x}px`,
                        top: `${item.sublabelPos.y - boxRect.y}px`,
                        width: `${item.sublabelPos.maxW}px`,
                        transform: 'translateY(-50%)',
                        fontSize: `${item.sublabelPos.fontSize}px`,
                        fontFamily: `"${slotFont}", sans-serif`,
                        lineHeight: 1.15,
                        color: palette.subTextColor,
                        textAlign: item.sublabelPos.align,
                        textShadow: combinedTextShadow,
                        ...textStrokeStyle,
                        animation: revealed ? 'meEnterSlideUp 55ms cubic-bezier(0.16, 1, 0.3, 1) forwards' : undefined,
                      }}
                    >
                      <DualScriptText
                        text={item.sublabelPos.fittedText || item.slot.sublabel}
                        bengaliFont={slotFont}
                        englishFont={slotEnglishFont}
                      />
                    </div>
                  )}
                </div>
              );
            })}
            </div>
          )}
        </div>
        )}

        {/* Pre-Generation Prompt Card when user has not clicked Generate AI Motion Graphics yet */}
        {isSampleMode && !isAnalyzing && !analyzeError && (
          <div
            style={{ zIndex: 25 }}
            className="absolute inset-x-3 bottom-3 p-3 rounded-xl bg-slate-950/88 backdrop-blur-md border border-[#00f5d4]/35 shadow-xl flex flex-col items-center text-center gap-2"
          >
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#00f5d4]">
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <span>AI Motion Graphics Not Generated Yet</span>
            </div>
            <p className="text-[10px] text-slate-300 leading-snug">
              Select your 3D, Smart Mix / Kinetic Text &amp; Green Screen options first, then click Generate.
            </p>
            {onToggleClaudeMode && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/90 px-2 py-1"
              >
                <label
                  className={`inline-flex items-center gap-1 cursor-pointer select-none px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors ${
                    !isClaudeMode
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/45'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={!isClaudeMode}
                    onChange={() => onToggleClaudeMode(false)}
                    className="w-3 h-3 rounded accent-emerald-400 cursor-pointer shrink-0"
                  />
                  <span>Explainer</span>
                </label>
                <label
                  className={`inline-flex items-center gap-1 cursor-pointer select-none px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors ${
                    isClaudeMode
                      ? 'bg-fuchsia-500/20 text-fuchsia-200 border border-fuchsia-400/45'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isClaudeMode}
                    onChange={() => onToggleClaudeMode(true)}
                    className="w-3 h-3 rounded accent-fuchsia-400 cursor-pointer shrink-0"
                  />
                  <span>Motion Graphics</span>
                </label>
              </div>
            )}
            {onGeneratePlan && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onGeneratePlan();
                }}
                className="w-full py-1.5 px-3 rounded-lg bg-[#00f5d4] hover:brightness-110 text-slate-950 text-[11px] font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 shadow-sm"
              >
                <RotateCw className="w-3 h-3" />
                <span>
                  {isClaudeMode
                    ? `Generate Motion Graphics (~${explainerRate.toFixed(2)} Credits)`
                    : `Generate Explainer (${explainerRate.toFixed(2)} Credits)`}
                </span>
              </button>
            )}
          </div>
        )}

        {/* Unscaled Interactive Drag & Resize Hitbox Overlay (shown when manual framing mode is active) */}
        {allowManualBoxDrag && (
          <div
            onPointerDown={(e) => startPointer(e, 'move')}
            onPointerMove={movePointer}
            onPointerUp={endPointer}
            onPointerCancel={endPointer}
            style={{
              position: 'absolute',
              left: `${uiBoxLeft}px`,
              top: `${uiBoxTop}px`,
              width: `${uiBoxW}px`,
              height: `${uiBoxH}px`,
              borderRadius: `${boxRect.r * stageScale}px`,
              zIndex: 24,
              touchAction: 'none',
            }}
            className="cursor-move group hover:ring-2 hover:ring-[#00f5d4]/60 transition-shadow"
          >

            <button
              type="button"
              title="Drag corner to resize Explainer Box"
              onPointerDown={(e) => startPointer(e, 'resize')}
              onPointerMove={movePointer}
              onPointerUp={endPointer}
              onPointerCancel={endPointer}
              style={{ touchAction: 'none' }}
              className="absolute -bottom-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#00f5d4] text-slate-950 border-2 border-slate-950 shadow-md flex items-center justify-center cursor-nwse-resize"
            >
              <span className="w-2 h-2 border-r-2 border-b-2 border-slate-950" />
            </button>
          </div>
        )}

        {/* Interactive Green Screen Presenter Corner-Resize Handles (works in both Auto-Director & Classic Manual) */}
        {useGreenScreen &&
          !directorFrame.hidePresenter &&
          directorFrame.shotMode !== 'presenter_pip' &&
          onPresenterScaleChange &&
          (() => {
            const fitRatio = rawFrameRef.current
              ? Math.min(stageSize.w / rawFrameRef.current.width, stageSize.h / rawFrameRef.current.height)
              : 1;
            const basePresW = rawFrameRef.current ? rawFrameRef.current.width * fitRatio : stageSize.w * 0.62;
            const basePresH = rawFrameRef.current ? rawFrameRef.current.height * fitRatio : stageSize.h * 0.72;
            const activePresScale = director.lockStaticPresenter
              ? fgScale
              : fgScale * Math.min(1, directorFrame.presenterZoom || 1);
            const curW = basePresW * activePresScale;
            const curH = basePresH * activePresScale;
            const anchorX = stageSize.w / 2 + fgOffX;
            const anchorY = stageSize.h + fgOffY;

            const visLeft = Math.max(6, Math.min(stageSize.w - 30, anchorX - curW / 2));
            const visRight = Math.min(stageSize.w - 6, Math.max(visLeft + 24, anchorX + curW / 2));
            const visTop = Math.max(6, Math.min(stageSize.h - 30, anchorY - curH));
            const visBottom = Math.min(stageSize.h - 6, Math.max(visTop + 24, anchorY));
            const boxW = Math.max(24, visRight - visLeft);
            const boxH = Math.max(24, visBottom - visTop);
            const isActive = presenterDragKind !== 'none';

            return (
              <div
                style={{
                  position: 'absolute',
                  left: `${visLeft}px`,
                  top: `${visTop}px`,
                  width: `${boxW}px`,
                  height: `${boxH}px`,
                  zIndex: 26,
                  pointerEvents: 'none',
                }}
                className={`rounded-lg border border-dashed transition-colors ${
                  isActive
                    ? 'border-amber-300/90'
                    : 'border-cyan-400/45 hover:border-cyan-300/80'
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
                    onPointerDown={(e) => startPointer(e, 'presenter_resize')}
                    onPointerMove={movePointer}
                    onPointerUp={endPointer}
                    onPointerCancel={endPointer}
                    style={{ touchAction: 'none', pointerEvents: 'auto' }}
                    className={`absolute ${c.pos} w-4 h-4 rounded-full bg-amber-300 hover:bg-amber-200 border-2 border-slate-950 shadow-md flex items-center justify-center transition-transform hover:scale-110`}
                  />
                ))}
              </div>
            );
          })()}

        {/* Loading Overlay while Generating Plan */}
        {isAnalyzing && (
          <div className="absolute inset-0 z-30 bg-slate-950/80 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-center p-4">
            <Loader2 className="w-6 h-6 text-[#00f5d4] animate-spin" />
            <span className="text-xs font-semibold text-white">
              Building Motion Graphics Explainer...
            </span>
            <span className="text-[10px] text-slate-400">
              Mapping transcript topics, visual diagrams &amp; icons
            </span>
          </div>
        )}

        {/* Error Overlay */}
        {!isAnalyzing && analyzeError && (
          <div className="absolute bottom-2 inset-x-2 z-30 p-2 rounded-lg bg-rose-950/90 border border-rose-500/40 text-[10px] text-rose-200 flex items-center justify-between gap-2">
            <span className="truncate">{analyzeError}</span>
            {onRetryAnalyze && (
              <button
                type="button"
                onClick={onRetryAnalyze}
                className="shrink-0 px-2 py-0.5 rounded bg-rose-500/30 hover:bg-rose-500/40 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCw className="w-2.5 h-2.5" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}

      </div>

      {/* Linear Duration Scrubber & Scene Switcher below Live Preview */}
      <div className={`w-full ${stageMaxWClass} mx-auto px-1 space-y-1.5`}>
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono text-slate-400 tabular-nums w-8">
            {currentTime.toFixed(1)}s
          </span>
          <input
            type="range"
            min={0}
            max={loopDuration}
            step={0.05}
            value={Math.min(loopDuration, currentTime)}
            onChange={(e) => {
              onPausePreview?.();
              setCurrentTime(Number(e.target.value));
            }}
            className="flex-1 h-1 accent-[#00f5d4] cursor-pointer"
          />
          <span className="text-[10px] font-mono text-slate-500 tabular-nums w-8 text-right">
            {loopDuration.toFixed(1)}s
          </span>
        </div>

        {!isSampleMode && effectivePlan.scenes.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {effectivePlan.scenes.map((sc, idx) => {
              const isCur = sc.id === activeScene.id;
              return (
                <button
                  key={sc.id || idx}
                  type="button"
                  onClick={() => {
                    const firstReveal = Number(sc.slots?.[0]?.revealAtSec ?? sc.start);
                    const targetT = Math.min(
                      Math.max(sc.start + 0.08, sc.end - 0.12),
                      Math.max(sc.start + 0.08, firstReveal + 0.06)
                    );
                    setCurrentTime(Math.min(loopDuration - 0.05, Math.max(0, targetT)));
                  }}
                  className={`shrink-0 px-2 py-0.5 rounded text-[9px] font-mono border transition-colors cursor-pointer ${
                    isCur
                      ? 'border-[#00f5d4] bg-[#00f5d4]/15 text-[#00f5d4]'
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  S{idx + 1} · {sc.template.replace('_', ' ')}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
