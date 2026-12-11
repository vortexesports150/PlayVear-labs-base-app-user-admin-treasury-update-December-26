import {
  MotionExplainerAutoDirectorConfig,
  MotionExplainerBox,
  MotionExplainerCaptionInAnim,
  MotionExplainerCaptionOutAnim,
  MotionExplainerEnterAnim,
  MotionExplainerIconMotion,
  MotionExplainerPipCorner,
  MotionExplainerPlan,
  MotionExplainerScene,
  MotionExplainerShotMode,
  MotionExplainerSlot,
  MotionExplainerTheme,
} from '../types';
import {
  DEFAULT_MOTION_EXPLAINER_DIRECTOR,
  getMotionExplainerPresetsForAspect,
  MOTION_EXPLAINER_DYNAMIC_PALETTES,
  MOTION_EXPLAINER_THEMES,
} from '../constants';
import { sanitizeExplainerIconId } from '../motionExplainerCatalog';

export type ExplainerAspectRatio = '9:16' | '16:9' | '1:1' | '4:5';

export interface BoxPixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
}

export interface LayoutTextSpec {
  x: number;
  y: number;
  maxW: number;
  fontSize: number;
  align: 'left' | 'center' | 'right';
  fittedText?: string;
  fittedLines?: string[];
}

export type ExplainerMediaShape =
  | 'Square shape'
  | 'Round shape'
  | 'Oval shape'
  | 'Triangle shape'
  | 'Rectangle shape';

export interface ExplainerMediaUploadSpec {
  widthPx: number;
  heightPx: number;
  shape: ExplainerMediaShape;
  aspectRatio: string;
  specText: string;
}

export interface LayoutSlotMediaFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  isPlaceholder: boolean;
  isLarge: boolean;
  hint?: string;
  mediaSpec?: ExplainerMediaUploadSpec;
}

export interface LayoutSlotItem {
  slotIndex: number;
  slot: MotionExplainerSlot;
  cardRect: { x: number; y: number; w: number; h: number; r: number };
  iconPos: { cx: number; cy: number; sizePx: number; widthPx?: number; heightPx?: number };
  iconId: string;
  mediaFrame?: LayoutSlotMediaFrame;
  labelPos: LayoutTextSpec;
  sublabelPos?: LayoutTextSpec;
  badgePos?: { x: number; y: number; fontSize: number };
  revealAtSec: number;
}

export interface LayoutConnectorIcon {
  id: string;
  iconId: string;
  cx: number;
  cy: number;
  sizePx: number;
  revealAtSec: number;
}

export interface LayoutStatBar {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  percent: number;
  labelText: string;
  labelPos: LayoutTextSpec;
  percentPos: LayoutTextSpec;
  revealAtSec: number;
}

export interface LayoutTimelineSpine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness: number;
}

export interface LayoutMatrixGuides {
  cx: number;
  cy: number;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  hasHorizontal: boolean;
}

export interface LayoutHubSpokeMeta {
  centerX: number;
  centerY: number;
  centerRadius: number;
  spokes: Array<{ x1: number; y1: number; x2: number; y2: number }>;
}

export interface LayoutDonutGauge {
  cx: number;
  cy: number;
  outerR: number;
  innerR: number;
  percent: number;
  labelText: string;
  labelPos: LayoutTextSpec;
  percentPos: LayoutTextSpec;
  revealAtSec: number;
}

export interface LayoutQuoteMeta {
  openQuote: { x: number; y: number; sizePx: number };
  closeQuote?: { x: number; y: number; sizePx: number };
}

export interface LayoutStepperMeta {
  trackX: number;
  trackY1: number;
  trackY2: number;
  thickness: number;
  steps: Array<{ stepNumber: number; cx: number; cy: number; radius: number; slotIndex: number }>;
}

export interface LayoutMindMapMeta {
  centerX: number;
  centerY: number;
  centerW: number;
  centerH: number;
  centerTitleSpec: LayoutTextSpec;
  branches: Array<{ x1: number; y1: number; x2: number; y2: number; slotIndex: number }>;
}

export interface LayoutPyramidMeta {
  tiers: Array<{ tierIndex: number; x: number; y: number; w: number; h: number; r: number; levelNum: number; slotIndex: number }>;
}

export interface LayoutCycleMeta {
  centerX: number;
  centerY: number;
  radius: number;
  arrows: Array<{ fromCx: number; fromCy: number; toCx: number; toCy: number; arrowCx: number; arrowCy: number; angleDeg: number }>;
}

export interface LayoutFunnelMeta {
  stages: Array<{ stageIndex: number; x: number; y: number; w: number; h: number; r: number; slotIndex: number }>;
}

export interface LayoutVersusMeta {
  vsBadgeCx: number;
  vsBadgeCy: number;
  badgeRadius: number;
  dividerX?: number;
  dividerY?: number;
}

export interface LayoutProgressMeter {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  percent: number;
  labelText: string;
  labelPos: LayoutTextSpec;
  percentPos: LayoutTextSpec;
  revealAtSec: number;
}

export interface ComputedSceneLayout {
  boxRect: BoxPixelRect;
  headerIcon?: { iconId: string; cx: number; cy: number; sizePx: number };
  titleSpec: LayoutTextSpec;
  subtitleSpec?: LayoutTextSpec;
  dividerY: number;
  accentBarRect: { x: number; y: number; w: number; h: number };
  slots: LayoutSlotItem[];
  connectors: LayoutConnectorIcon[];
  statBar?: LayoutStatBar;
  timelineSpine?: LayoutTimelineSpine;
  matrixGuides?: LayoutMatrixGuides;
  hubSpokeMeta?: LayoutHubSpokeMeta;
  donutGauge?: LayoutDonutGauge;
  quoteMeta?: LayoutQuoteMeta;
  stepperMeta?: LayoutStepperMeta;
  mindMapMeta?: LayoutMindMapMeta;
  pyramidMeta?: LayoutPyramidMeta;
  cycleMeta?: LayoutCycleMeta;
  funnelMeta?: LayoutFunnelMeta;
  versusMeta?: LayoutVersusMeta;
  progressMeter?: LayoutProgressMeter;
  isBeforeAfter?: boolean;
  qaDividerY?: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function getCanonicalCanvasSize(aspectRatio: ExplainerAspectRatio): {
  w: number;
  h: number;
} {
  if (aspectRatio === '16:9') return { w: 1920, h: 1080 };
  if (aspectRatio === '1:1') return { w: 1080, h: 1080 };
  if (aspectRatio === '4:5') return { w: 1080, h: 1350 };
  return { w: 1080, h: 1920 };
}

export function inferAspectRatioFromDimensions(
  w: number,
  h: number
): ExplainerAspectRatio {
  if (w > h * 1.15) return '16:9';
  if (Math.abs(w - h) <= Math.max(w, h) * 0.12) return '1:1';
  const ratio = w / Math.max(1, h);
  if (ratio >= 0.72 && ratio < 0.9) return '4:5';
  return '9:16';
}

export function getDefaultExplainerBoxForAspect(
  aspectRatio: ExplainerAspectRatio
): MotionExplainerBox {
  if (aspectRatio === '16:9') return { xPct: 4, yPct: 10, wPct: 56, hPct: 80 };
  if (aspectRatio === '1:1') return { xPct: 6, yPct: 10, wPct: 88, hPct: 58 };
  if (aspectRatio === '4:5') return { xPct: 6, yPct: 10, wPct: 88, hPct: 54 };
  return { xPct: 6, yPct: 12, wPct: 88, hPct: 54 };
}

export function estimateCharWidthUnits(text: string): number {
  let u = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 0x09cd || c === 0x200c || c === 0x200d) {
      u -= 0.08;
    } else if (
      c === 0x09be ||
      c === 0x09bf ||
      c === 0x09c0 ||
      c === 0x09c7 ||
      c === 0x09c8 ||
      c === 0x09c1 ||
      c === 0x09c2
    ) {
      u += 0.36;
    } else if (c === 0x20) {
      u += 0.34;
    } else if (c >= 0x41 && c <= 0x7a) {
      u += 0.64;
    } else if (c >= 0x30 && c <= 0x39) {
      u += 0.62;
    } else {
      u += 0.96;
    }
  }
  return Math.max(1, u);
}

/**
 * Shared text fitter used by BOTH Live Preview and Server ASS Renderer so line breaks,
 * overflow scaling, and exact typography match 1:1 across 9:16, 16:9, and 1:1.
 */
export function fitExplainerText(
  rawText: string,
  maxW: number,
  desiredFontSize: number,
  maxLines = 2,
  maxH?: number
): { text: string; lines: string[]; fontSize: number } {
  const clean = (rawText || '').replace(/\s+/g, ' ').trim();
  if (!clean) return { text: '', lines: [], fontSize: desiredFontSize };

  let fontSize = Math.max(20, Math.round(desiredFontSize));
  const minWidthFloor = Math.max(22, Math.round(desiredFontSize * 0.62));
  const minHeightFloor = Math.max(19, Math.round(desiredFontSize * 0.44));
  const estLineW = (str: string, fs: number) => estimateCharWidthUnits(str) * fs * 0.56;
  const clampHeight = (linesCount: number, fs: number) => {
    if (!maxH || maxH <= 0) return fs;
    const needed = linesCount * fs * 1.24;
    if (needed <= maxH) return fs;
    return Math.max(minHeightFloor, Math.floor(fs * (maxH / Math.max(1, needed))));
  };

  if (estLineW(clean, fontSize) <= maxW) {
    fontSize = clampHeight(1, fontSize);
    return { text: clean, lines: [clean], fontSize };
  }

  const words = clean.split(' ').filter(Boolean);
  if (maxLines >= 2 && words.length >= 2) {
    let bestSplit = Math.ceil(words.length / 2);
    let bestDiff = Infinity;
    for (let i = 1; i < words.length; i++) {
      const l1 = words.slice(0, i).join(' ');
      const l2 = words.slice(i).join(' ');
      const diff = Math.abs(estimateCharWidthUnits(l1) - estimateCharWidthUnits(l2));
      if (diff < bestDiff) {
        bestDiff = diff;
        bestSplit = i;
      }
    }
    const line1 = words.slice(0, bestSplit).join(' ');
    const line2 = words.slice(bestSplit).join(' ');
    const longest2 = Math.max(estLineW(line1, fontSize), estLineW(line2, fontSize));

    // Try 3 balanced lines if allowed and 2 lines would require shrinking too much
    if (maxLines >= 3 && words.length >= 5 && longest2 > maxW * 1.25) {
      const targetUnits = estimateCharWidthUnits(clean) / 3;
      const lines3: string[] = [];
      let cur: string[] = [];
      for (const w of words) {
        const candidate = [...cur, w].join(' ');
        if (
          cur.length > 0 &&
          lines3.length < 2 &&
          estimateCharWidthUnits(candidate) > targetUnits * 1.18
        ) {
          lines3.push(cur.join(' '));
          cur = [w];
        } else {
          cur.push(w);
        }
      }
      if (cur.length > 0) lines3.push(cur.join(' '));
      const longest3 = Math.max(...lines3.map((ln) => estLineW(ln, fontSize)));
      if (longest3 > maxW) {
        fontSize = Math.max(minWidthFloor, Math.floor(fontSize * (maxW / longest3)));
      }
      fontSize = clampHeight(lines3.length, fontSize);
      return { text: lines3.join('\n'), lines: lines3, fontSize };
    }

    if (longest2 > maxW) {
      fontSize = Math.max(minWidthFloor, Math.floor(fontSize * (maxW / longest2)));
    }
    fontSize = clampHeight(2, fontSize);
    return { text: `${line1}\n${line2}`, lines: [line1, line2], fontSize };
  }

  const ratio = maxW / Math.max(1, estLineW(clean, fontSize));
  fontSize = Math.max(minWidthFloor, Math.floor(fontSize * ratio));
  fontSize = clampHeight(1, fontSize);
  return { text: clean, lines: [clean], fontSize };
}

export function computeBoxRect(
  box: MotionExplainerBox | undefined,
  canvasW: number,
  canvasH: number
): BoxPixelRect {
  const safeW = Math.max(100, canvasW);
  const safeH = Math.max(100, canvasH);
  const inferredAspect = inferAspectRatioFromDimensions(safeW, safeH);
  const defBox = getDefaultExplainerBoxForAspect(inferredAspect);

  let xPct = typeof box?.xPct === 'number' && Number.isFinite(box.xPct) ? box.xPct : defBox.xPct;
  let yPct = typeof box?.yPct === 'number' && Number.isFinite(box.yPct) ? box.yPct : defBox.yPct;
  let wPct = typeof box?.wPct === 'number' && Number.isFinite(box.wPct) ? box.wPct : defBox.wPct;
  let hPct = typeof box?.hPct === 'number' && Number.isFinite(box.hPct) ? box.hPct : defBox.hPct;

  wPct = clamp(wPct, 28, 96);
  hPct = clamp(hPct, 20, 94);
  xPct = clamp(xPct, 2, 98 - wPct);
  yPct = clamp(yPct, 2, 98 - hPct);

  const x = Math.round((xPct / 100) * safeW);
  const y = Math.round((yPct / 100) * safeH);
  const w = Math.round((wPct / 100) * safeW);
  const h = Math.round((hPct / 100) * safeH);
  const minSide = Math.min(w, h);
  const r = clamp(Math.round(minSide * 0.05), 18, 44);

  return { x, y, w, h, r };
}

function resolveFormulaOpIcon(opRaw?: string, isLastConnector?: boolean): string {
  const op = String(opRaw || '').trim().toLowerCase();
  if (op === '=' || op === 'equals' || isLastConnector) return 'op_equals';
  if (op === '-' || op === 'minus') return 'op_minus';
  if (op === 'x' || op === '*' || op === '×' || op === 'multiply') return 'op_multiply';
  if (op === '/' || op === '÷' || op === 'divide') return 'op_divide';
  if (op === '%' || op === 'percent') return 'op_percent';
  if (op === '>' || op === 'greater') return 'op_greater';
  if (op === '<' || op === 'less') return 'op_less';
  return 'op_plus';
}

function finalizeTextSpec(
  spec: LayoutTextSpec,
  rawText: string,
  maxLines = 2,
  maxH?: number
): LayoutTextSpec {
  const fitted = fitExplainerText(rawText, spec.maxW, spec.fontSize, maxLines, maxH);
  return {
    ...spec,
    fontSize: fitted.fontSize,
    fittedText: fitted.text,
    fittedLines: fitted.lines,
  };
}

const STANDARD_AI_MEDIA_RATIOS: Array<{ rw: number; rh: number; bonus: number }> = [
  { rw: 1, rh: 1, bonus: 1.03 },
  { rw: 4, rh: 3, bonus: 1.03 },
  { rw: 3, rh: 4, bonus: 1.03 },
  { rw: 3, rh: 2, bonus: 1.03 },
  { rw: 2, rh: 3, bonus: 1.03 },
  { rw: 16, rh: 9, bonus: 1.02 },
  { rw: 9, rh: 16, bonus: 1.02 },
  { rw: 5, rh: 4, bonus: 1.0 },
  { rw: 4, rh: 5, bonus: 1.0 },
];

export function fitToStandardAiMediaSize(
  maxW: number,
  maxH: number,
  isLarge: boolean
): { w: number; h: number } {
  const safeW = Math.max(48, Math.floor(maxW / 2) * 2);
  const safeH = Math.max(48, Math.floor(maxH / 2) * 2);
  if (!isLarge) {
    const side = Math.max(48, Math.floor(Math.min(safeW, safeH) / 2) * 2);
    return { w: side, h: side };
  }

  let bestW = safeW;
  let bestH = safeH;
  let bestScore = -1;

  for (const cand of STANDARD_AI_MEDIA_RATIOS) {
    const sc = Math.min(safeW / cand.rw, safeH / cand.rh);
    const cw = Math.max(48, Math.floor((cand.rw * sc) / 2) * 2);
    const ch = Math.max(48, Math.floor((cand.rh * sc) / 2) * 2);
    if (cw > safeW || ch > safeH) continue;
    const score = cw * ch * cand.bonus;
    if (score > bestScore) {
      bestScore = score;
      bestW = cw;
      bestH = ch;
    }
  }

  return { w: bestW, h: bestH };
}

function applyCustomImageFitToLayout(
  layout: ComputedSceneLayout,
  _scene: MotionExplainerScene
): ComputedSceneLayout {
  let touched = false;
  const nextSlots = layout.slots.map((item) => {
    if (!item.slot.customImageDataUrl) {
      return item;
    }
    const cardW = Math.max(48, Math.round(item.cardRect.w));
    const cardH = Math.max(48, Math.round(item.cardRect.h));
    const cardCx = Math.round(item.cardRect.x + cardW / 2);
    const cardCy = Math.round(item.cardRect.y + cardH / 2);

    touched = true;
    const nextMediaFrame: LayoutSlotMediaFrame = {
      x: item.cardRect.x,
      y: item.cardRect.y,
      w: cardW,
      h: cardH,
      r: item.cardRect.r,
      isPlaceholder: false,
      isLarge: true,
      hint: item.mediaFrame?.hint,
      mediaSpec: item.mediaFrame?.mediaSpec,
    };

    return {
      ...item,
      iconPos: {
        ...item.iconPos,
        cx: cardCx,
        cy: cardCy,
        widthPx: cardW,
        heightPx: cardH,
      },
      mediaFrame: nextMediaFrame,
    };
  });

  return touched ? { ...layout, slots: nextSlots } : layout;
}

export function computeMotionExplainerSceneLayout(
  scene: MotionExplainerScene,
  boxRect: BoxPixelRect,
  aspectRatio?: ExplainerAspectRatio,
  options?: { ignoreCustomAspect?: boolean }
): ComputedSceneLayout {
  const layout = computeBaseMotionExplainerSceneLayout(scene, boxRect, aspectRatio, options);
  if (options?.ignoreCustomAspect) return layout;
  return applyCustomImageFitToLayout(layout, scene);
}

function computeBaseMotionExplainerSceneLayout(
  scene: MotionExplainerScene,
  boxRect: BoxPixelRect,
  aspectRatio?: ExplainerAspectRatio,
  _options?: { ignoreCustomAspect?: boolean }
): ComputedSceneLayout {
  const fitMediaForSlot = (
    _slot: MotionExplainerSlot | undefined,
    maxW: number,
    maxH: number,
    isLarge: boolean
  ): { w: number; h: number } => {
    const safeW = Math.max(48, Math.floor(maxW / 2) * 2);
    const safeH = Math.max(48, Math.floor(maxH / 2) * 2);
    if (isLarge) {
      return { w: safeW, h: safeH };
    }
    return fitToStandardAiMediaSize(maxW, maxH, isLarge);
  };
  const { x, y, w, h } = boxRect;
  const resolvedAspect: ExplainerAspectRatio =
    aspectRatio ||
    (w > h * 1.45
      ? '16:9'
      : Math.abs(w - h) < 180
      ? '1:1'
      : w / Math.max(1, h) >= 0.72 && w / Math.max(1, h) < 0.9
      ? '4:5'
      : '9:16');

  // Aspect-ratio & box-area responsive unit (calibrated on canonical 1080x1920 / 1080x1350 / 1920x1080 / 1080x1080)
  const geoSide = Math.sqrt(Math.max(1, w * h));
  const minBoxSide = Math.min(w, h);
  const aspectFactor =
    resolvedAspect === '16:9'
      ? 0.96
      : resolvedAspect === '1:1'
      ? 0.94
      : resolvedAspect === '4:5'
      ? 0.98
      : 1.05;
  const effectiveSide = (geoSide * 0.52 + minBoxSide * 0.48) * aspectFactor;
  const scaleUnit = clamp(effectiveSide / 315, 1.05, 3.65);

  const padX = Math.max(22, Math.round(w * 0.042));
  const padY = Math.max(18, Math.round(h * 0.036));
  const innerW = Math.max(160, w - padX * 2);
  const innerH = Math.max(140, h - padY * 2);
  const innerX = x + padX;
  const innerY = y + padY;

  const isCompactBox = h < w * 0.48 || h < 420;
  const isNarrowBox = w < h * 0.85;
  const titleScale = clamp(Number(scene.titleScale ?? 1.0) || 1.0, 0.84, 1.42);
  const bodyScale = clamp(Number(scene.bodyScale ?? 1.0) || 1.0, 0.8, 1.28);
  const slotScale = (slot?: MotionExplainerSlot) => {
    const explicit = Number(slot?.fontSizeScale);
    const sFactor = Number.isFinite(explicit) && explicit > 0
      ? clamp(explicit, 0.78, 1.38)
      : slot?.isImportant
      ? 1.12
      : 0.94;
    return bodyScale * sFactor;
  };

  const rawTitleSize = clamp(
    Math.round((scene.template === 'headline' ? 40 : 34) * scaleUnit * titleScale),
    42,
    138
  );
  const rawSubSize = clamp(Math.round(14.5 * scaleUnit * bodyScale), 20, 50);
  const hasSubtitle = Boolean(scene.subtitle && scene.subtitle.trim().length > 0);

  const maxLayoutSlots = scene.template === 'numbered_list' || scene.template === 'timeline' ? 6 : 4;
  const rawSlots = Array.isArray(scene.slots) ? scene.slots.slice(0, maxLayoutSlots) : [];
  const slotsCount = rawSlots.length;
  const sceneStart = Math.max(0, Number(scene.start) || 0);

  const accentBarRect = {
    x: x + Math.round(w * 0.08),
    y: y + 4,
    w: Math.round(w * 0.84),
    h: clamp(Math.round(3.2 * scaleUnit), 5, 12),
  };

  // QA Template uses top question icon + banner (ensure divider clears question icon cleanly)
  let headerLeftOffset = 0;
  let headerIcon: ComputedSceneLayout['headerIcon'] | undefined;
  let headerIconBottom = innerY;
  if (scene.template === 'qa_callout') {
    const qSize = clamp(Math.round(58 * scaleUnit), 64, Math.min(180, Math.round(innerH * 0.22)));
    const qCy = innerY + Math.round(qSize * 0.52);
    headerIcon = {
      iconId: 'question_mark',
      cx: innerX + Math.round(qSize * 0.54),
      cy: qCy,
      sizePx: qSize,
    };
    headerLeftOffset = qSize + Math.max(14, Math.round(10 * scaleUnit));
    headerIconBottom = qCy + Math.round(qSize * 0.5);
  }

  const titleX =
    scene.template === 'headline' || (scene.template !== 'qa_callout' && !isNarrowBox)
      ? Math.round(x + w / 2)
      : innerX + headerLeftOffset;
  const titleAlign: 'left' | 'center' =
    scene.template === 'headline' || (scene.template !== 'qa_callout' && !isNarrowBox)
      ? 'center'
      : 'left';

  const maxTitleH = Math.round(innerH * (hasSubtitle ? 0.22 : 0.26));
  const titleMaxW = Math.max(140, innerW - headerLeftOffset);
  const rawTitleSpec: LayoutTextSpec = {
    x: titleX,
    y: innerY + Math.round(rawTitleSize * 0.7),
    maxW: titleMaxW,
    fontSize: rawTitleSize,
    align: titleAlign,
  };
  const titleSpec = finalizeTextSpec(rawTitleSpec, scene.title, 2, maxTitleH);
  const titleLinesCount = titleSpec.fittedLines?.length || 1;
  const actualTitleH = Math.round(titleSpec.fontSize * 1.24 * titleLinesCount);
  titleSpec.y = innerY + Math.round(actualTitleH * 0.5);

  let headerUsedH = Math.max(
    actualTitleH + Math.max(8, Math.round(5 * scaleUnit)),
    headerIconBottom - innerY + 6
  );
  let subtitleSpec: LayoutTextSpec | undefined;
  if (hasSubtitle && scene.template !== 'headline') {
    const subFitted = fitExplainerText(
      scene.subtitle!,
      titleMaxW,
      rawSubSize,
      1,
      Math.round(innerH * 0.09)
    );
    const actualSubH = Math.round(subFitted.fontSize * 1.24);
    subtitleSpec = {
      x: titleX,
      y: innerY + headerUsedH + Math.round(actualSubH * 0.5),
      maxW: titleMaxW,
      fontSize: subFitted.fontSize,
      align: titleAlign,
      fittedText: subFitted.text,
      fittedLines: subFitted.lines,
    };
    headerUsedH += actualSubH + Math.max(6, Math.round(4 * scaleUnit));
  }

  const dividerY = innerY + headerUsedH + Math.max(6, Math.round(4 * scaleUnit));
  const bodyY = dividerY + Math.max(12, Math.round(7 * scaleUnit));
  const bodyH = Math.max(100, y + h - padY - bodyY);

  const computedSlots: LayoutSlotItem[] = [];
  const connectors: LayoutConnectorIcon[] = [];
  let statBar: LayoutStatBar | undefined;
  let timelineSpine: LayoutTimelineSpine | undefined;
  let matrixGuides: LayoutMatrixGuides | undefined;
  let hubSpokeMeta: LayoutHubSpokeMeta | undefined;
  let donutGauge: LayoutDonutGauge | undefined;
  let qaDividerY: number | undefined;

  const slotWantsLargeMedia = (slot?: MotionExplainerSlot) =>
    Boolean(
      slot &&
        (slot.recommendedMediaSize === 'large' ||
          Boolean(slot.customImageDataUrl))
    );

  const buildFullCardMediaFrame = (
    slot: MotionExplainerSlot,
    cardRect: { x: number; y: number; w: number; h: number; r: number },
    forceLarge = false
  ): LayoutSlotMediaFrame | undefined => {
    const hasCustom = Boolean(slot.customImageDataUrl);
    const wantsCustom = Boolean(slot.needsCustomPng) || slot.recommendedMediaSize === 'large' || forceLarge;
    if (!hasCustom && !wantsCustom) return undefined;
    const isLarge = forceLarge || slot.recommendedMediaSize === 'large' || hasCustom || wantsCustom;
    const mediaSpec = buildSlotMediaSpecFromDimensions({
      scene,
      slot,
      rawW: Math.max(48, cardRect.w),
      rawH: Math.max(48, cardRect.h),
      frameRadius: cardRect.r,
      isLarge: true,
    });
    return {
      x: Math.round(cardRect.x),
      y: Math.round(cardRect.y),
      w: Math.round(cardRect.w),
      h: Math.round(cardRect.h),
      r: cardRect.r,
      isPlaceholder: !hasCustom && wantsCustom,
      isLarge,
      hint: mediaSpec.specText,
      mediaSpec,
    };
  };

  const singleLargeHeroPromotion =
    slotsCount === 1 &&
    (rawSlots[0]?.recommendedMediaSize === 'large' || Boolean(rawSlots[0]?.customImageDataUrl)) &&
    scene.template !== 'headline' &&
    scene.template !== 'quote_card' &&
    scene.template !== 'progress_meter' &&
    scene.template !== 'stat_highlight' &&
    scene.template !== 'donut_gauge';

  // ---------------------------------------------------------------------------
  // 1B. IMAGE SHOWCASE TEMPLATE (Full-Bleed Hero Visual + Outside Caption)
  // ---------------------------------------------------------------------------
  if (scene.template === 'image_showcase' || singleLargeHeroPromotion) {
    const heroSlot = rawSlots[0] || {
      id: `${scene.id}_img0`,
      label: scene.title,
      iconId: 'svg_image_frame',
      needsCustomPng: true,
      recommendedMediaSize: 'large' as const,
      revealAtSec: sceneStart,
    };
    const subChipSlots = rawSlots.slice(1, 3);
    const hasCustom = Boolean(heroSlot.customImageDataUrl);
    const hasLabel = Boolean(
      heroSlot.label &&
        heroSlot.label.trim() &&
        heroSlot.label.trim() !== (scene.title || '').trim()
    );
    const hasExtraChips = subChipSlots.length > 0;
    const footerChipH = hasExtraChips ? clamp(Math.round(40 * scaleUnit), 54, Math.min(126, Math.round(bodyH * 0.26))) : 0;
    const captionH = hasLabel ? clamp(Math.round(36 * scaleUnit), 46, Math.min(110, Math.round(bodyH * 0.24))) : 0;
    const footerGap = hasExtraChips || hasLabel ? Math.max(10, Math.round(6 * scaleUnit)) : 0;
    const reservedBottomH =
      footerChipH +
      captionH +
      (hasExtraChips && hasLabel ? footerGap * 2 : footerGap);

    const frameMaxH = Math.max(100, bodyH - reservedBottomH);
    const frameW = Math.max(120, Math.round(innerW * (isNarrowBox ? 0.94 : 0.92)));
    const frameH = Math.max(110, frameMaxH);
    const frameX = Math.round(innerX + (innerW - frameW) / 2);
    const frameY = bodyY + Math.max(2, Math.round((frameMaxH - frameH) * 0.4));
    const frameCx = Math.round(frameX + frameW / 2);
    const frameCy = Math.round(frameY + frameH / 2);
    const squareFit = clamp(Math.round(Math.min(frameW, frameH) * 0.88), 96, 1020);
    const frameRadius = clamp(Math.round(Math.min(frameW, frameH) * 0.08), 18, 40);
    const heroCardRect = { x: frameX, y: frameY, w: frameW, h: frameH, r: frameRadius };
    const mediaFrame = buildFullCardMediaFrame(heroSlot, heroCardRect, true)!;
    mediaFrame.isPlaceholder = !hasCustom;

    const captionY = frameY + frameH + Math.round(footerGap * 0.6) + Math.round(captionH * 0.5);
    computedSlots.push({
      slotIndex: 0,
      slot: heroSlot,
      cardRect: heroCardRect,
      iconPos: {
        cx: frameCx,
        cy: frameCy,
        sizePx: squareFit,
        widthPx: hasCustom ? frameW : squareFit,
        heightPx: hasCustom ? frameH : squareFit,
      },
      iconId: sanitizeExplainerIconId(heroSlot.iconId || 'svg_sparkle_burst'),
      mediaFrame,
      labelPos: finalizeTextSpec(
        {
          x: frameCx,
          y: captionY,
          maxW: Math.round(innerW * 0.94),
          fontSize: clamp(Math.round(27 * scaleUnit * slotScale(heroSlot)), 28, 82),
          align: 'center',
        },
        heroSlot.label || scene.title,
        2,
        Math.max(32, captionH)
      ),
      revealAtSec: Number(heroSlot.revealAtSec ?? sceneStart),
    });

    if (hasExtraChips) {
      const chipY = y + h - padY - footerChipH;
      const chipGapW = Math.max(12, Math.round(6 * scaleUnit));
      const chipW = Math.floor((innerW - (subChipSlots.length - 1) * chipGapW) / subChipSlots.length);
      const rawChipFont = clamp(Math.round(Math.min(footerChipH * 0.40, 22 * scaleUnit)), 24, 60);

      subChipSlots.forEach((s, idx) => {
        const cxCard = innerX + idx * (chipW + chipGapW);
        const isChipLarge = slotWantsLargeMedia(s);
        const mediaBoxW = isChipLarge
          ? clamp(Math.round(footerChipH * 1.15), footerChipH, Math.round(chipW * 0.42))
          : Math.min(footerChipH, Math.round(chipW * 0.36));
        const chipCardRect = {
          x: cxCard,
          y: chipY,
          w: mediaBoxW,
          h: footerChipH,
          r: clamp(Math.round(Math.min(mediaBoxW, footerChipH) * 0.2), 12, 26),
        };
        const iconCx = Math.round(cxCard + mediaBoxW / 2);
        const cyChip = Math.round(chipY + footerChipH / 2);
        const chipIconSize = clamp(Math.round(Math.min(mediaBoxW, footerChipH) * 0.88), 38, 320);
        const textX = cxCard + mediaBoxW + Math.max(12, Math.round(7 * scaleUnit));
        computedSlots.push({
          slotIndex: idx + 1,
          slot: s,
          cardRect: chipCardRect,
          iconPos: {
            cx: iconCx,
            cy: cyChip,
            sizePx: chipIconSize,
            widthPx: isChipLarge ? mediaBoxW : chipIconSize,
            heightPx: isChipLarge ? footerChipH : chipIconSize,
          },
          iconId: sanitizeExplainerIconId(s.iconId),
          mediaFrame: buildFullCardMediaFrame(s, chipCardRect, isChipLarge),
          labelPos: finalizeTextSpec(
            {
              x: textX,
              y: cyChip,
              maxW: Math.max(80, cxCard + chipW - textX - 2),
              fontSize: rawChipFont,
              align: 'left',
            },
            s.label,
            2,
            Math.max(26, footerChipH)
          ),
          revealAtSec: Number(s.revealAtSec ?? sceneStart),
        });
      });
    }

    return {
      boxRect,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
    };
  }

  // ---------------------------------------------------------------------------
  // 1. HEADLINE TEMPLATE
  // ---------------------------------------------------------------------------
  if (scene.template === 'headline') {
    const heroSlot = rawSlots[0];
    const extraSlots = rawSlots.slice(1, 3);
    const hasChips = extraSlots.length > 0;
    const chipH = hasChips ? clamp(Math.round(46 * scaleUnit), 56, Math.min(148, Math.round(innerH * 0.24))) : 0;
    const chipGap = hasChips ? Math.max(12, Math.round(7 * scaleUnit)) : 0;
    const mainZoneH = Math.max(120, innerH - chipH - chipGap);

    const minTitleReserve = Math.max(64, Math.round(mainZoneH * 0.24));
    const minSubReserve = scene.subtitle ? Math.max(38, Math.round(mainZoneH * 0.12)) : 0;
    const heroAreaCap = Math.max(80, mainZoneH - minTitleReserve - minSubReserve - 14);

    const heroIsLarge = slotWantsLargeMedia(heroSlot);
    const frameW = heroSlot
      ? clamp(Math.round(innerW * (heroIsLarge ? 0.90 : 0.72)), 110, Math.round(innerW * 0.92))
      : 0;
    const frameH = heroSlot
      ? clamp(Math.round(Math.min(heroAreaCap, frameW * (isNarrowBox ? 1.0 : 0.68))), 100, heroAreaCap)
      : 0;
    const heroIconSize = clamp(Math.round(Math.min(frameW, frameH) * 0.88), 84, 760);

    const centerX = Math.round(x + w / 2);
    const heroIconCy = innerY + Math.round(frameH / 2) + 2;

    const headlineTitleAreaTop = heroSlot
      ? heroIconCy + Math.round(frameH / 2) + Math.max(14, Math.round(10 * scaleUnit))
      : innerY + Math.round(mainZoneH * 0.16);
    const subReservePx = scene.subtitle ? Math.max(40, Math.round(rawSubSize * 1.55)) : 10;
    const headlineTitleMaxH = Math.max(
      48,
      innerY + mainZoneH - headlineTitleAreaTop - subReservePx
    );

    const headlineTitleFitted = fitExplainerText(
      scene.title,
      innerW,
      clamp(Math.round(rawTitleSize * 1.10), 38, 128),
      2,
      headlineTitleMaxH
    );
    const titleBlockH = Math.round(
      headlineTitleFitted.fontSize * 1.22 * Math.max(1, headlineTitleFitted.lines.length)
    );
    const headlineTitleY = headlineTitleAreaTop + Math.round(titleBlockH * 0.5);

    const headlineTitleSpec: LayoutTextSpec = {
      x: centerX,
      y: headlineTitleY,
      maxW: innerW,
      fontSize: headlineTitleFitted.fontSize,
      align: 'center',
      fittedText: headlineTitleFitted.text,
      fittedLines: headlineTitleFitted.lines,
    };

    let headlineSubSpec: LayoutTextSpec | undefined;
    if (scene.subtitle) {
      const subSubTop = headlineTitleY + Math.round(titleBlockH * 0.5) + Math.max(8, Math.round(6 * scaleUnit));
      const subAvailH = Math.max(28, innerY + mainZoneH - subSubTop);
      const subFitted = fitExplainerText(
        scene.subtitle,
        innerW,
        clamp(Math.round(rawSubSize * 1.12), 24, 66),
        2,
        subAvailH
      );
      const subBlockH = Math.round(subFitted.fontSize * 1.22 * Math.max(1, subFitted.lines.length));
      headlineSubSpec = {
        x: centerX,
        y: subSubTop + Math.round(subBlockH * 0.5),
        maxW: innerW,
        fontSize: subFitted.fontSize,
        align: 'center',
        fittedText: subFitted.text,
        fittedLines: subFitted.lines,
      };
    }

    const chipY = hasChips ? y + h - padY - chipH : y + h - padY;
    const heroLabelTop = (headlineSubSpec ? headlineSubSpec.y + Math.round(headlineSubSpec.fontSize * 0.65) : headlineTitleY + Math.round(titleBlockH * 0.5)) + Math.max(6, Math.round(4 * scaleUnit));
    const heroLabelMaxH = Math.max(24, chipY - heroLabelTop - (hasChips ? chipGap : 4));

    if (heroSlot) {
      const heroCardRect = {
        x: centerX - Math.round(frameW / 2),
        y: heroIconCy - Math.round(frameH / 2),
        w: frameW,
        h: frameH,
        r: clamp(Math.round(Math.min(frameW, frameH) * 0.10), 16, 36),
      };
      computedSlots.push({
        slotIndex: 0,
        slot: heroSlot,
        cardRect: heroCardRect,
        iconPos: {
          cx: centerX,
          cy: heroIconCy,
          sizePx: heroIconSize,
          widthPx: heroIsLarge ? frameW : heroIconSize,
          heightPx: heroIsLarge ? frameH : heroIconSize,
        },
        iconId: sanitizeExplainerIconId(heroSlot.iconId),
        mediaFrame: buildFullCardMediaFrame(heroSlot, heroCardRect, heroIsLarge),
        labelPos: finalizeTextSpec(
          {
            x: centerX,
            y: Math.round(heroLabelTop + heroLabelMaxH * 0.5),
            maxW: Math.round(innerW * 0.92),
            fontSize: clamp(Math.round(25 * scaleUnit), 26, 68),
            align: 'center',
          },
          heroSlot.label || '',
          2,
          heroLabelMaxH
        ),
        revealAtSec: Number(heroSlot.revealAtSec ?? sceneStart),
      });
    }

    if (hasChips) {
      const chipGapW = Math.max(12, Math.round(6 * scaleUnit));
      const chipW = Math.round((innerW - (extraSlots.length - 1) * chipGapW) / extraSlots.length);
      const rawChipFont = clamp(Math.round(Math.min(chipH * 0.40, 22 * scaleUnit)), 24, 62);

      extraSlots.forEach((s, idx) => {
        const cxCard = innerX + idx * (chipW + chipGapW);
        const isChipLarge = slotWantsLargeMedia(s);
        const mediaBoxW = isChipLarge
          ? clamp(Math.round(chipH * 1.15), chipH, Math.round(chipW * 0.42))
          : Math.min(chipH, Math.round(chipW * 0.36));
        const chipCardRect = {
          x: cxCard,
          y: chipY,
          w: mediaBoxW,
          h: chipH,
          r: clamp(Math.round(Math.min(mediaBoxW, chipH) * 0.2), 12, 26),
        };
        const iconCx = Math.round(cxCard + mediaBoxW / 2);
        const cyChip = Math.round(chipY + chipH / 2);
        const chipIconSize = clamp(Math.round(Math.min(mediaBoxW, chipH) * 0.88), 38, 320);
        const textX = cxCard + mediaBoxW + Math.max(12, Math.round(7 * scaleUnit));
        const maxChipTextW = Math.max(80, cxCard + chipW - textX - 2);
        computedSlots.push({
          slotIndex: idx + 1,
          slot: s,
          cardRect: chipCardRect,
          iconPos: {
            cx: iconCx,
            cy: cyChip,
            sizePx: chipIconSize,
            widthPx: isChipLarge ? mediaBoxW : chipIconSize,
            heightPx: isChipLarge ? chipH : chipIconSize,
          },
          iconId: sanitizeExplainerIconId(s.iconId),
          mediaFrame: buildFullCardMediaFrame(s, chipCardRect, isChipLarge),
          labelPos: finalizeTextSpec(
            {
              x: textX,
              y: cyChip,
              maxW: maxChipTextW,
              fontSize: rawChipFont,
              align: 'left',
            },
            s.label,
            2,
            Math.max(26, chipH)
          ),
          revealAtSec: Number(s.revealAtSec ?? sceneStart),
        });
      });
    }

    return {
      boxRect,
      titleSpec: headlineTitleSpec,
      subtitleSpec: headlineSubSpec,
      dividerY: Math.max(innerY + 12, headlineTitleY - Math.round(titleBlockH * 0.6)),
      accentBarRect,
      slots: computedSlots,
      connectors,
    };
  }

  // ---------------------------------------------------------------------------
  // 2. NUMBERED LIST & 8. TIMELINE TEMPLATES (Full-Bleed Left Card + Big Outside Text)
  // ---------------------------------------------------------------------------
  if (scene.template === 'numbered_list' || scene.template === 'timeline') {
    const count = Math.max(1, slotsCount);
    const hasAnyLarge = rawSlots.some((s) => slotWantsLargeMedia(s));

    // When a 2-item list highlights LARGE photos/subjects, use 2 side-by-side full visual cards + large outside labels below
    if (scene.template === 'numbered_list' && count === 2 && hasAnyLarge && bodyH >= 240) {
      const gapW = Math.max(20, Math.round(11 * scaleUnit));
      const colW = Math.max(120, Math.floor((innerW - gapW) / 2));
      const hasAnySub = rawSlots.some((s) => Boolean(s.sublabel && s.sublabel.trim()));
      const textGap = Math.max(12, Math.round(7 * scaleUnit));
      const reserveTextH = hasAnySub ? Math.max(92, Math.round(bodyH * 0.34)) : Math.max(76, Math.round(bodyH * 0.28));
      const cardH = clamp(Math.round(Math.min(bodyH - textGap - reserveTextH, colW * 1.24)), 88, Math.round(bodyH * 0.68));
      const cardY = bodyY + Math.max(0, Math.round((bodyH - (cardH + textGap + reserveTextH)) * 0.35));
      const rawLabelFont = clamp(
        Math.round(Math.max(28, Math.min(colW * 0.22, 25 * scaleUnit, titleSpec.fontSize * 0.88))),
        28,
        82
      );
      const rawSubFont = clamp(Math.round(Math.max(20, Math.min(colW * 0.15, 16.5 * scaleUnit))), 20, 48);

      rawSlots.forEach((slot, idx) => {
        const cxCard = innerX + idx * (colW + gapW);
        const centerColX = Math.round(cxCard + colW / 2);
        const isLarge = slotWantsLargeMedia(slot);
        const hasSub = Boolean(slot.sublabel && slot.sublabel.trim());
        const cardRect = {
          x: cxCard,
          y: cardY,
          w: colW,
          h: cardH,
          r: clamp(Math.round(Math.min(colW, cardH) * 0.12), 16, 34),
        };
        const iconSize = clamp(Math.round(Math.min(colW, cardH) * 0.88), 54, 480);
        const iconCy = Math.round(cardY + cardH / 2);
        const textZoneTop = cardY + cardH + textGap;
        const textZoneH = Math.max(54, bodyY + bodyH - textZoneTop);
        const labelMaxH = hasSub ? Math.round(textZoneH * 0.64) : textZoneH;
        const labelCy = hasSub
          ? Math.round(textZoneTop + labelMaxH * 0.5)
          : Math.round(textZoneTop + Math.min(textZoneH * 0.48, rawLabelFont * 1.45));
        const subMaxH = hasSub ? Math.max(24, Math.round(textZoneH * 0.30)) : 0;
        const subCy = Math.round(textZoneTop + labelMaxH + subMaxH * 0.5);

        computedSlots.push({
          slotIndex: idx,
          slot,
          cardRect,
          iconPos: {
            cx: centerColX,
            cy: iconCy,
            sizePx: iconSize,
            widthPx: isLarge ? colW : iconSize,
            heightPx: isLarge ? cardH : iconSize,
          },
          iconId: sanitizeExplainerIconId(slot.iconId || `num_${Math.min(10, idx + 1)}`),
          mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
          labelPos: finalizeTextSpec(
            {
              x: centerColX,
              y: labelCy,
              maxW: Math.max(100, colW + Math.round(gapW * 0.36)),
              fontSize: clamp(Math.round(rawLabelFont * slotScale(slot)), 26, 86),
              align: 'center',
            },
            slot.label,
            hasSub ? 2 : 3,
            labelMaxH
          ),
          sublabelPos: hasSub
            ? finalizeTextSpec(
                {
                  x: centerColX,
                  y: subCy,
                  maxW: Math.max(100, colW + Math.round(gapW * 0.36)),
                  fontSize: rawSubFont,
                  align: 'center',
                },
                slot.sublabel!,
                1,
                subMaxH
              )
            : undefined,
          revealAtSec: Number(slot.revealAtSec ?? sceneStart),
        });
      });

      return {
        boxRect,
        titleSpec,
        subtitleSpec,
        dividerY,
        accentBarRect,
        slots: computedSlots,
        connectors,
      };
    }

    const gapY = Math.max(count >= 5 ? 10 : 14, Math.round((count >= 5 ? 5.5 : 8) * scaleUnit));
    const totalAvailH = Math.max(88, bodyH - gapY * (count - 1));
    const rowWeights = rawSlots.map((s) => (slotWantsLargeMedia(s) && hasAnyLarge ? 1.32 : 0.94));
    const totalWeight = rowWeights.reduce((acc, v) => acc + v, 0) || count;
    const avgRowH = Math.max(54, Math.floor(totalAvailH / count));

    const minLabelPx = Math.min(30, Math.max(22, Math.round(avgRowH * 0.38)));
    const rawLabelFont = clamp(
      Math.round(Math.max(24, Math.min(avgRowH * 0.42, 26 * scaleUnit, titleSpec.fontSize * 0.88))),
      minLabelPx,
      86
    );
    const rawSubFont = clamp(Math.round(Math.max(18, Math.min(avgRowH * 0.24, 16 * scaleUnit))), 18, 46);

    let cursorRowY = bodyY;
    const computedRowTops: number[] = [];
    const computedRowHeights: number[] = [];
    rawSlots.forEach((_, idx) => {
      const rh = hasAnyLarge
        ? Math.max(58, Math.floor((totalAvailH * rowWeights[idx]) / totalWeight))
        : avgRowH;
      computedRowTops.push(cursorRowY);
      computedRowHeights.push(rh);
      cursorRowY += rh + gapY;
    });

    const firstMediaW = hasAnyLarge
      ? clamp(Math.round(avgRowH * 1.15), avgRowH, Math.round(innerW * 0.38))
      : clamp(avgRowH, 48, Math.round(innerW * 0.34));
    const spineX = innerX + Math.round(firstMediaW / 2);

    if (scene.template === 'timeline' && count >= 2) {
      timelineSpine = {
        x1: spineX,
        y1: Math.round(computedRowTops[0] + computedRowHeights[0] / 2),
        x2: spineX,
        y2: Math.round(
          computedRowTops[count - 1] + computedRowHeights[count - 1] / 2
        ),
        thickness: clamp(Math.round(2.8 * scaleUnit), 4, 11),
      };
    }

    rawSlots.forEach((slot, idx) => {
      const rowY = computedRowTops[idx];
      const thisRowH = computedRowHeights[idx];
      const isTimeline = scene.template === 'timeline';
      const isLarge = slotWantsLargeMedia(slot);
      const mediaBoxH = Math.max(48, thisRowH);
      const mediaBoxW = isTimeline
        ? firstMediaW
        : isLarge
        ? clamp(Math.round(mediaBoxH * 1.18), mediaBoxH, Math.round(innerW * 0.40))
        : clamp(mediaBoxH, 48, Math.round(innerW * 0.36));

      const cardRect = {
        x: innerX,
        y: rowY,
        w: mediaBoxW,
        h: mediaBoxH,
        r: clamp(Math.round(Math.min(mediaBoxW, mediaBoxH) * 0.18), 14, 30),
      };
      const iconCx = Math.round(innerX + mediaBoxW / 2);
      const iconCy = Math.round(rowY + mediaBoxH / 2);
      const slotIconSz = clamp(Math.round(Math.min(mediaBoxW, mediaBoxH) * 0.88), 42, 440);
      const textX = innerX + mediaBoxW + Math.max(18, Math.round(11 * scaleUnit));
      const textMaxW = Math.max(110, innerX + innerW - textX - 2);
      const hasSub = Boolean(slot.sublabel && slot.sublabel.trim());

      const defaultNumIcon = `num_${Math.min(10, idx + 1)}`;
      const resolvedIcon = sanitizeExplainerIconId(
        slot.iconId || (isTimeline ? 'dot_node' : defaultNumIcon)
      );

      const labelPos = finalizeTextSpec(
        {
          x: textX,
          y: hasSub ? Math.round(rowY + mediaBoxH * 0.33) : iconCy,
          maxW: textMaxW,
          fontSize: clamp(Math.round(rawLabelFont * slotScale(slot)), minLabelPx, 96),
          align: 'left',
        },
        slot.label,
        2,
        Math.round(mediaBoxH * (hasSub ? 0.54 : 0.92))
      );

      const sublabelPos = hasSub
        ? finalizeTextSpec(
            {
              x: textX,
              y: Math.round(rowY + mediaBoxH * 0.77),
              maxW: textMaxW,
              fontSize: rawSubFont,
              align: 'left',
            },
            slot.sublabel!,
            1,
            Math.round(mediaBoxH * 0.30)
          )
        : undefined;

      computedSlots.push({
        slotIndex: idx,
        slot,
        cardRect,
        iconPos: {
          cx: iconCx,
          cy: iconCy,
          sizePx: slotIconSz,
          widthPx: isLarge ? mediaBoxW : slotIconSz,
          heightPx: isLarge ? mediaBoxH : slotIconSz,
        },
        iconId: resolvedIcon,
        mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
        labelPos,
        sublabelPos,
        revealAtSec: Number(slot.revealAtSec ?? sceneStart),
      });
    });

    return {
      boxRect,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
      timelineSpine,
    };
  }

  // ---------------------------------------------------------------------------
  // 3. FLOWCHART & 5. FORMULA TEMPLATES (Full-Bleed Card + Big Outside Text)
  // ---------------------------------------------------------------------------
  if (scene.template === 'flowchart' || scene.template === 'formula') {
    const count = Math.max(1, slotsCount);
    const connSize = clamp(Math.round(40 * scaleUnit), 48, 108);
    const prelimGapW = count > 1 ? Math.max(connSize + 14, Math.round(innerW * 0.085)) : 0;
    const prelimNodeW = Math.floor((innerW - prelimGapW * (count - 1)) / count);
    const useVertical = (prelimNodeW < 155 || (isNarrowBox && w < 620 && count >= 4)) && count >= 3;

    if (!useVertical) {
      const gapW = prelimGapW;
      const nodeW = Math.max(110, prelimNodeW);
      const hasAnySub = rawSlots.some((s) => Boolean(s.sublabel && s.sublabel.trim()));
      const textGap = Math.max(12, Math.round(7 * scaleUnit));
      const reserveTextH = hasAnySub ? Math.max(94, Math.round(bodyH * 0.35)) : Math.max(82, Math.round(bodyH * 0.32));
      const cardH = clamp(
        Math.round(Math.min(bodyH - textGap - reserveTextH, nodeW * 1.24)),
        90,
        Math.round(bodyH * 0.62)
      );
      const cardY = bodyY + Math.max(0, Math.round((bodyH - (cardH + textGap + reserveTextH)) * 0.35));

      const rawLabelFont = clamp(
        Math.round(Math.max(26, Math.min(nodeW * 0.21, 23 * scaleUnit, titleSpec.fontSize * 0.86))),
        26,
        72
      );
      const rawSubFont = clamp(
        Math.round(Math.max(19, Math.min(nodeW * 0.145, 15.5 * scaleUnit))),
        19,
        44
      );

      rawSlots.forEach((slot, idx) => {
        const nx = innerX + idx * (nodeW + gapW);
        const ncx = Math.round(nx + nodeW / 2);
        const hasSub = Boolean(slot.sublabel);
        const isLargeSlot = slotWantsLargeMedia(slot);
        const cardRect = {
          x: nx,
          y: cardY,
          w: nodeW,
          h: cardH,
          r: clamp(Math.round(Math.min(nodeW, cardH) * 0.12), 14, 32),
        };
        const iconSize = clamp(Math.round(Math.min(nodeW, cardH) * 0.88), 52, 460);
        const iconCy = Math.round(cardY + cardH / 2);
        const textZoneTop = cardY + cardH + textGap;
        const textZoneH = Math.max(52, bodyY + bodyH - textZoneTop);
        const labelMaxH = hasSub ? Math.round(textZoneH * 0.64) : textZoneH;
        const labelCy = hasSub
          ? Math.round(textZoneTop + labelMaxH * 0.5)
          : Math.round(textZoneTop + Math.min(textZoneH * 0.46, rawLabelFont * 1.5));
        const subMaxH = hasSub ? Math.max(24, Math.round(textZoneH * 0.30)) : 0;
        const subCy = Math.round(textZoneTop + labelMaxH + subMaxH * 0.5);
        const outsideTextW = Math.max(110, Math.round(nodeW + gapW * 0.56));

        const labelPos = finalizeTextSpec(
          {
            x: ncx,
            y: labelCy,
            maxW: outsideTextW,
            fontSize: clamp(Math.round(rawLabelFont * slotScale(slot)), 24, 78),
            align: 'center',
          },
          slot.label,
          hasSub ? 2 : 3,
          labelMaxH
        );

        const sublabelPos = hasSub
          ? finalizeTextSpec(
              {
                x: ncx,
                y: subCy,
                maxW: outsideTextW,
                fontSize: rawSubFont,
                align: 'center',
              },
              slot.sublabel!,
              1,
              subMaxH
            )
          : undefined;

        computedSlots.push({
          slotIndex: idx,
          slot,
          cardRect,
          iconPos: {
            cx: ncx,
            cy: iconCy,
            sizePx: iconSize,
            widthPx: isLargeSlot ? nodeW : iconSize,
            heightPx: isLargeSlot ? cardH : iconSize,
          },
          iconId: sanitizeExplainerIconId(slot.iconId),
          mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLargeSlot),
          labelPos,
          sublabelPos,
          revealAtSec: Number(slot.revealAtSec ?? sceneStart),
        });

        if (idx < count - 1) {
          const isLastConn = idx === count - 2;
          const connIcon =
            scene.template === 'formula'
              ? resolveFormulaOpIcon(slot.operatorAfter, isLastConn)
              : 'arrow_right';
          const nextReveal = Number(
            rawSlots[idx + 1]?.revealAtSec ?? sceneStart
          );
          connectors.push({
            id: `conn_${idx}`,
            iconId: connIcon,
            cx: Math.round(nx + nodeW + gapW / 2),
            cy: iconCy,
            sizePx: connSize,
            revealAtSec: Math.max(sceneStart, nextReveal - 0.03),
          });
        }
      });
    } else {
      const safeConnSize = clamp(Math.round(Math.min(connSize, bodyH / Math.max(3, count * 2.5))), 32, 120);
      const gapH = Math.max(safeConnSize + 10, Math.round(12 * scaleUnit));
      const nodeH = Math.max(58, Math.floor((bodyH - gapH * (count - 1)) / count));
      const rawLabelFont = clamp(
        Math.round(Math.max(24, Math.min(nodeH * 0.42, 25 * scaleUnit, titleSpec.fontSize * 0.86))),
        22,
        78
      );

      rawSlots.forEach((slot, idx) => {
        const ny = bodyY + idx * (nodeH + gapH);
        const isLarge = slotWantsLargeMedia(slot);
        const mediaBoxW = isLarge
          ? clamp(Math.round(nodeH * 1.18), nodeH, Math.round(innerW * 0.40))
          : clamp(nodeH, 48, Math.round(innerW * 0.36));
        const cardRect = {
          x: innerX,
          y: ny,
          w: mediaBoxW,
          h: nodeH,
          r: clamp(Math.round(Math.min(mediaBoxW, nodeH) * 0.18), 14, 30),
        };
        const iconCx = Math.round(innerX + mediaBoxW / 2);
        const iconCy = Math.round(ny + nodeH / 2);
        const iconSize = clamp(Math.round(Math.min(mediaBoxW, nodeH) * 0.88), 42, 420);
        const textX = innerX + mediaBoxW + Math.max(18, Math.round(11 * scaleUnit));
        const maxTxtW = Math.max(100, innerX + innerW - textX - 2);

        computedSlots.push({
          slotIndex: idx,
          slot,
          cardRect,
          iconPos: {
            cx: iconCx,
            cy: iconCy,
            sizePx: iconSize,
            widthPx: isLarge ? mediaBoxW : iconSize,
            heightPx: isLarge ? nodeH : iconSize,
          },
          iconId: sanitizeExplainerIconId(slot.iconId),
          mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
          labelPos: finalizeTextSpec(
            {
              x: textX,
              y: iconCy,
              maxW: maxTxtW,
              fontSize: clamp(Math.round(rawLabelFont * slotScale(slot)), 22, 82),
              align: 'left',
            },
            slot.label,
            2,
            Math.max(28, nodeH)
          ),
          revealAtSec: Number(slot.revealAtSec ?? sceneStart),
        });

        if (idx < count - 1) {
          const isLastConn = idx === count - 2;
          const connIcon =
            scene.template === 'formula'
              ? resolveFormulaOpIcon(slot.operatorAfter, isLastConn)
              : 'arrow_down';
          const nextReveal = Number(
            rawSlots[idx + 1]?.revealAtSec ?? sceneStart
          );
          connectors.push({
            id: `conn_${idx}`,
            iconId: connIcon,
            cx: iconCx,
            cy: Math.round(ny + nodeH + gapH / 2),
            sizePx: safeConnSize,
            revealAtSec: Math.max(sceneStart, nextReveal - 0.03),
          });
        }
      });
    }

    return {
      boxRect,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
    };
  }

  // ---------------------------------------------------------------------------
  // 4. COMPARISON TEMPLATE (Side-by-side VS: Full Visual Card + Big Outside Label)
  // ---------------------------------------------------------------------------
  if (scene.template === 'comparison') {
    const leftSlot = rawSlots[0];
    const rightSlot = rawSlots[1];
    const vsSize = clamp(Math.round(52 * scaleUnit), 56, 156);
    const gapW = Math.max(vsSize + 20, Math.round(innerW * 0.11));
    const colW = Math.max(120, Math.floor((innerW - gapW) / 2));
    const hasAnySub = [leftSlot, rightSlot].some((s) => Boolean(s?.sublabel?.trim()));
    const textGap = Math.max(12, Math.round(7 * scaleUnit));
    const reserveTextH = hasAnySub ? Math.max(92, Math.round(bodyH * 0.34)) : Math.max(76, Math.round(bodyH * 0.28));
    const cardH = clamp(
      Math.round(Math.min(bodyH - textGap - reserveTextH, colW * 1.24)),
      88,
      Math.round(bodyH * 0.66)
    );
    const cardY = bodyY + Math.max(0, Math.round((bodyH - (cardH + textGap + reserveTextH)) * 0.35));

    const rawLabelFont = clamp(
      Math.round(Math.max(26, Math.min(colW * 0.21, 24 * scaleUnit, titleSpec.fontSize * 0.86))),
      26,
      78
    );
    const rawSubFont = clamp(
      Math.round(Math.max(19, Math.min(colW * 0.145, 16 * scaleUnit))),
      19,
      46
    );

    [leftSlot, rightSlot].forEach((slot, idx) => {
      if (!slot) return;
      const cxCard = idx === 0 ? innerX : innerX + colW + gapW;
      const centerColX = Math.round(cxCard + colW / 2);
      const hasSub = Boolean(slot.sublabel);
      const isLarge = slotWantsLargeMedia(slot);
      const cardRect = {
        x: cxCard,
        y: cardY,
        w: colW,
        h: cardH,
        r: clamp(Math.round(Math.min(colW, cardH) * 0.12), 16, 34),
      };
      const iconSize = clamp(Math.round(Math.min(colW, cardH) * 0.88), 54, 480);
      const iconCy = Math.round(cardY + cardH / 2);
      const textZoneTop = cardY + cardH + textGap;
      const textZoneH = Math.max(54, bodyY + bodyH - textZoneTop);
      const labelMaxH = hasSub ? Math.round(textZoneH * 0.64) : textZoneH;
      const labelCy = hasSub
        ? Math.round(textZoneTop + labelMaxH * 0.5)
        : Math.round(textZoneTop + Math.min(textZoneH * 0.48, rawLabelFont * 1.45));
      const subMaxH = hasSub ? Math.max(24, Math.round(textZoneH * 0.30)) : 0;
      const subCy = Math.round(textZoneTop + labelMaxH + subMaxH * 0.5);
      const outsideW = Math.max(100, Math.round(colW + gapW * 0.38));

      const labelPos = finalizeTextSpec(
        {
          x: centerColX,
          y: labelCy,
          maxW: outsideW,
          fontSize: clamp(Math.round(rawLabelFont * slotScale(slot)), 24, 82),
          align: 'center',
        },
        slot.label,
        hasSub ? 2 : 3,
        labelMaxH
      );

      const sublabelPos = hasSub
        ? finalizeTextSpec(
            {
              x: centerColX,
              y: subCy,
              maxW: outsideW,
              fontSize: rawSubFont,
              align: 'center',
            },
            slot.sublabel!,
            1,
            subMaxH
          )
        : undefined;

      computedSlots.push({
        slotIndex: idx,
        slot,
        cardRect,
        iconPos: {
          cx: centerColX,
          cy: iconCy,
          sizePx: iconSize,
          widthPx: isLarge ? colW : iconSize,
          heightPx: isLarge ? cardH : iconSize,
        },
        iconId: sanitizeExplainerIconId(
          slot.iconId || (idx === 0 ? 'cross_red' : 'check_green')
        ),
        mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
        labelPos,
        sublabelPos,
        revealAtSec: Number(slot.revealAtSec ?? sceneStart),
      });
    });

    connectors.push({
      id: 'vs_center',
      iconId: 'vs_badge',
      cx: Math.round(innerX + colW + gapW / 2),
      cy: Math.round(cardY + cardH / 2),
      sizePx: vsSize,
      revealAtSec: sceneStart,
    });

    return {
      boxRect,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
    };
  }

  // ---------------------------------------------------------------------------
  // 4B. BEFORE / AFTER TEMPLATE (Split Transition with Full Cards + Outside Labels)
  // ---------------------------------------------------------------------------
  if (scene.template === 'before_after') {
    const leftSlot = rawSlots[0];
    const rightSlot = rawSlots[1];
    const arrowSize = clamp(Math.round(54 * scaleUnit), 58, 160);
    const gapW = Math.max(arrowSize + 20, Math.round(innerW * 0.11));
    const colW = Math.max(120, Math.floor((innerW - gapW) / 2));
    const hasAnySub = [leftSlot, rightSlot].some((s) => Boolean(s?.sublabel?.trim()));
    const textGap = Math.max(12, Math.round(7 * scaleUnit));
    const reserveTextH = hasAnySub ? Math.max(92, Math.round(bodyH * 0.34)) : Math.max(76, Math.round(bodyH * 0.28));
    const cardH = clamp(
      Math.round(Math.min(bodyH - textGap - reserveTextH, colW * 1.24)),
      88,
      Math.round(bodyH * 0.66)
    );
    const cardY = bodyY + Math.max(0, Math.round((bodyH - (cardH + textGap + reserveTextH)) * 0.35));

    const rawLabelFont = clamp(Math.round(Math.max(26, Math.min(colW * 0.21, 25 * scaleUnit))), 26, 80);
    const rawSubFont = clamp(Math.round(Math.max(19, Math.min(colW * 0.15, 16.5 * scaleUnit))), 19, 50);

    [leftSlot, rightSlot].forEach((slot, idx) => {
      if (!slot) return;
      const cxCard = idx === 0 ? innerX : innerX + colW + gapW;
      const centerColX = Math.round(cxCard + colW / 2);
      const hasSub = Boolean(slot.sublabel);
      const isLarge = slotWantsLargeMedia(slot);
      const cardRect = {
        x: cxCard,
        y: cardY,
        w: colW,
        h: cardH,
        r: clamp(Math.round(Math.min(colW, cardH) * 0.12), 16, 34),
      };
      const iconSize = clamp(Math.round(Math.min(colW, cardH) * 0.88), 54, 480);
      const iconCy = Math.round(cardY + cardH / 2);
      const textZoneTop = cardY + cardH + textGap;
      const textZoneH = Math.max(54, bodyY + bodyH - textZoneTop);
      const labelMaxH = hasSub ? Math.round(textZoneH * 0.64) : textZoneH;
      const labelCy = hasSub
        ? Math.round(textZoneTop + labelMaxH * 0.5)
        : Math.round(textZoneTop + Math.min(textZoneH * 0.48, rawLabelFont * 1.45));
      const subMaxH = hasSub ? Math.max(24, Math.round(textZoneH * 0.30)) : 0;
      const subCy = Math.round(textZoneTop + labelMaxH + subMaxH * 0.5);
      const outsideW = Math.max(100, Math.round(colW + gapW * 0.38));

      const labelPos = finalizeTextSpec(
        {
          x: centerColX,
          y: labelCy,
          maxW: outsideW,
          fontSize: clamp(Math.round(rawLabelFont * slotScale(slot)), 26, 86),
          align: 'center',
        },
        slot.label,
        hasSub ? 2 : 3,
        labelMaxH
      );

      const sublabelPos = hasSub
        ? finalizeTextSpec(
            {
              x: centerColX,
              y: subCy,
              maxW: outsideW,
              fontSize: rawSubFont,
              align: 'center',
            },
            slot.sublabel!,
            1,
            subMaxH
          )
        : undefined;

      computedSlots.push({
        slotIndex: idx,
        slot,
        cardRect,
        iconPos: {
          cx: centerColX,
          cy: iconCy,
          sizePx: iconSize,
          widthPx: isLarge ? colW : iconSize,
          heightPx: isLarge ? cardH : iconSize,
        },
        iconId: sanitizeExplainerIconId(
          slot.iconId || (idx === 0 ? 'svg_warning_stop' : 'svg_green_check_pro')
        ),
        mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
        labelPos,
        sublabelPos,
        revealAtSec: Number(slot.revealAtSec ?? sceneStart),
      });
    });

    connectors.push({
      id: 'ba_flow',
      iconId: 'svg_arrow_dashed_flow',
      cx: Math.round(innerX + colW + gapW / 2),
      cy: Math.round(cardY + cardH / 2),
      sizePx: arrowSize,
      revealAtSec: sceneStart,
    });

    return {
      boxRect,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
      isBeforeAfter: true,
    };
  }

  // ---------------------------------------------------------------------------
  // 4C. MATRIX 2x2 QUADRANT TEMPLATE (Full Visual Cards + Big Outside Labels)
  // ---------------------------------------------------------------------------
  if (scene.template === 'matrix_2x2') {
    const qSlots = rawSlots.slice(0, 4);
    const cols = 2;
    const rows = qSlots.length > 2 ? 2 : 1;
    const gapW = Math.max(18, Math.round(10 * scaleUnit));
    const gapH = Math.max(18, Math.round(10 * scaleUnit));
    const cellW = Math.max(110, Math.floor((innerW - gapW) / cols));
    const cellH = Math.max(76, Math.floor((bodyH - gapH * (rows - 1)) / rows));

    matrixGuides = {
      cx: Math.round(innerX + innerW / 2),
      cy: Math.round(bodyY + bodyH / 2),
      x1: innerX + 6,
      x2: innerX + innerW - 6,
      y1: bodyY + 6,
      y2: bodyY + bodyH - 6,
      hasHorizontal: rows === 2,
    };

    const isHorizontalCell = cellH < cellW * 0.56;
    const rawLabelFont = clamp(
      Math.round(Math.max(24, Math.min(cellW * 0.19, cellH * 0.28, 22 * scaleUnit))),
      24,
      70
    );

    qSlots.forEach((slot, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cxCard = innerX + col * (cellW + gapW);
      const cyCard = bodyY + row * (cellH + gapH);
      const isLarge = slotWantsLargeMedia(slot);

      if (isHorizontalCell) {
        const mediaH = Math.max(48, cellH);
        const mediaW = isLarge
          ? clamp(Math.round(mediaH * 1.18), mediaH, Math.round(cellW * 0.44))
          : clamp(mediaH, 48, Math.round(cellW * 0.40));
        const cardRect = {
          x: cxCard,
          y: cyCard,
          w: mediaW,
          h: mediaH,
          r: clamp(Math.round(Math.min(mediaW, mediaH) * 0.16), 14, 30),
        };
        const iconCx = Math.round(cxCard + mediaW / 2);
        const iconCy = Math.round(cyCard + mediaH / 2);
        const iconSize = clamp(Math.round(Math.min(mediaW, mediaH) * 0.88), 44, 420);
        const textX = cxCard + mediaW + Math.max(16, Math.round(9 * scaleUnit));
        const maxTxtW = Math.max(88, cxCard + cellW - textX - 2);

        computedSlots.push({
          slotIndex: idx,
          slot,
          cardRect,
          iconPos: {
            cx: iconCx,
            cy: iconCy,
            sizePx: iconSize,
            widthPx: isLarge ? mediaW : iconSize,
            heightPx: isLarge ? mediaH : iconSize,
          },
          iconId: sanitizeExplainerIconId(slot.iconId || 'svg_matrix_2x2'),
          mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
          labelPos: finalizeTextSpec(
            {
              x: textX,
              y: iconCy,
              maxW: maxTxtW,
              fontSize: clamp(Math.round(rawLabelFont * slotScale(slot)), 22, 74),
              align: 'left',
            },
            slot.label,
            2,
            Math.max(28, cellH)
          ),
          revealAtSec: Number(slot.revealAtSec ?? sceneStart),
        });
      } else {
        const textGap = Math.max(10, Math.round(5 * scaleUnit));
        const reserveTextH = Math.max(66, Math.round(cellH * 0.34));
        const cardH = clamp(
          Math.round(Math.min(cellH - textGap - reserveTextH, cellW * 1.05)),
          64,
          Math.round(cellH * 0.66)
        );
        const cardRect = {
          x: cxCard,
          y: cyCard,
          w: cellW,
          h: cardH,
          r: clamp(Math.round(Math.min(cellW, cardH) * 0.14), 14, 32),
        };
        const iconCx = Math.round(cxCard + cellW / 2);
        const iconCy = Math.round(cyCard + cardH / 2);
        const iconSize = clamp(Math.round(Math.min(cellW, cardH) * 0.88), 48, 440);
        const textZoneTop = cyCard + cardH + textGap;
        const textZoneH = Math.max(40, cyCard + cellH - textZoneTop);
        const labelCy = Math.round(textZoneTop + Math.min(textZoneH * 0.46, rawLabelFont * 1.4));

        computedSlots.push({
          slotIndex: idx,
          slot,
          cardRect,
          iconPos: {
            cx: iconCx,
            cy: iconCy,
            sizePx: iconSize,
            widthPx: isLarge ? cellW : iconSize,
            heightPx: isLarge ? cardH : iconSize,
          },
          iconId: sanitizeExplainerIconId(slot.iconId || 'svg_matrix_2x2'),
          mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
          labelPos: finalizeTextSpec(
            {
              x: iconCx,
              y: labelCy,
              maxW: Math.max(96, cellW + 14),
              fontSize: clamp(Math.round(rawLabelFont * slotScale(slot)), 24, 74),
              align: 'center',
            },
            slot.label,
            3,
            textZoneH
          ),
          revealAtSec: Number(slot.revealAtSec ?? sceneStart),
        });
      }
    });

    return {
      boxRect,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
      matrixGuides,
    };
  }

  // ---------------------------------------------------------------------------
  // 4D. HUB & SPOKE RADIAL MINDMAP TEMPLATE (Full-Bleed Spoke Cards + Outside Text)
  // ---------------------------------------------------------------------------
  if (scene.template === 'hub_spoke') {
    const hSlots = rawSlots.slice(0, 4);
    const centerX = Math.round(innerX + innerW / 2);
    const centerY = Math.round(bodyY + bodyH / 2);
    const centerR = clamp(
      Math.round(Math.min(innerW * (hSlots.length <= 2 ? 0.088 : 0.076), bodyH * 0.11)),
      30,
      78
    );
    const hubClearX = centerR + Math.max(14, Math.round(innerW * 0.02));
    const maxNonOverlapSpokeW = Math.max(104, Math.floor(innerW / 2 - hubClearX));
    const spokeW = Math.min(
      maxNonOverlapSpokeW,
      Math.max(110, Math.round(innerW * (hSlots.length <= 2 ? 0.39 : 0.41)))
    );
    const vertGap = Math.max(14, Math.round(bodyH * 0.055));
    const slotH =
      hSlots.length > 2
        ? Math.max(88, Math.floor((bodyH - vertGap - 8) / 2))
        : Math.max(110, Math.round(bodyH * 0.64));

    const positions =
      hSlots.length <= 2
        ? [
            { x: innerX, y: Math.round(centerY - slotH / 2) },
            { x: innerX + innerW - spokeW, y: Math.round(centerY - slotH / 2) },
          ]
        : [
            { x: innerX, y: bodyY + 4 },
            { x: innerX + innerW - spokeW, y: bodyY + 4 },
            { x: innerX, y: bodyY + bodyH - slotH - 4 },
            { x: innerX + innerW - spokeW, y: bodyY + bodyH - slotH - 4 },
          ];

    const spokes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const useVerticalCard = slotH >= spokeW * 0.72;

    if (useVerticalCard) {
      const textGap = Math.max(10, Math.round(5 * scaleUnit));
      const reserveTextH = Math.max(68, Math.round(slotH * 0.35));
      const cardH = clamp(
        Math.round(Math.min(slotH - textGap - reserveTextH, spokeW * 1.06)),
        74,
        Math.round(slotH * 0.66)
      );
      const rawLabelFont = clamp(
        Math.round(Math.max(26, Math.min(spokeW * 0.18, 22 * scaleUnit))),
        26,
        66
      );

      hSlots.forEach((slot, idx) => {
        const pos = positions[idx] || positions[0];
        const cardX = pos.x;
        const cardY = pos.y;
        const cardCx = Math.round(cardX + spokeW / 2);
        const cardCy = Math.round(cardY + cardH / 2);
        const edgeX = cardX < centerX ? cardX + spokeW : cardX;
        spokes.push({ x1: centerX, y1: centerY, x2: edgeX, y2: cardCy });

        const isLarge = slotWantsLargeMedia(slot);
        const cardRect = {
          x: cardX,
          y: cardY,
          w: spokeW,
          h: cardH,
          r: clamp(Math.round(Math.min(spokeW, cardH) * 0.14), 14, 30),
        };
        const iconSize = clamp(Math.round(Math.min(spokeW, cardH) * 0.88), 52, 420);
        const textZoneTop = cardY + cardH + textGap;
        const textZoneH = Math.max(44, pos.y + slotH - textZoneTop);
        const labelCy = Math.round(textZoneTop + Math.min(textZoneH * 0.46, rawLabelFont * 1.45));

        computedSlots.push({
          slotIndex: idx,
          slot,
          cardRect,
          iconPos: {
            cx: cardCx,
            cy: cardCy,
            sizePx: iconSize,
            widthPx: isLarge ? spokeW : iconSize,
            heightPx: isLarge ? cardH : iconSize,
          },
          iconId: sanitizeExplainerIconId(slot.iconId || 'svg_neural_net'),
          mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
          labelPos: finalizeTextSpec(
            {
              x: cardCx,
              y: labelCy,
              maxW: Math.max(100, spokeW + 24),
              fontSize: clamp(Math.round(rawLabelFont * slotScale(slot)), 26, 68),
              align: 'center',
            },
            slot.label,
            3,
            textZoneH
          ),
          revealAtSec: Number(slot.revealAtSec ?? sceneStart),
        });
      });
    } else {
      const rawLabelFont = clamp(
        Math.round(Math.max(24, Math.min(slotH * 0.34, 21.5 * scaleUnit))),
        24,
        66
      );

      hSlots.forEach((slot, idx) => {
        const pos = positions[idx] || positions[0];
        const isLeftColumn = pos.x < centerX;
        const isLarge = slotWantsLargeMedia(slot);
        const mediaH = Math.max(54, slotH);
        const mediaW = isLarge
          ? clamp(Math.round(mediaH * 1.15), mediaH, Math.round(spokeW * 0.44))
          : clamp(mediaH, 54, Math.round(spokeW * 0.40));
        const cardX = isLeftColumn ? pos.x + spokeW - mediaW : pos.x;
        const cardY = pos.y;
        const cardCx = Math.round(cardX + mediaW / 2);
        const cardCy = Math.round(cardY + mediaH / 2);
        const edgeX = isLeftColumn ? cardX + mediaW : cardX;
        spokes.push({ x1: centerX, y1: centerY, x2: edgeX, y2: cardCy });

        const cardRect = {
          x: cardX,
          y: cardY,
          w: mediaW,
          h: mediaH,
          r: clamp(Math.round(Math.min(mediaW, mediaH) * 0.16), 14, 30),
        };
        const iconSize = clamp(Math.round(Math.min(mediaW, mediaH) * 0.88), 46, 380);
        const textGap = Math.max(14, Math.round(8 * scaleUnit));
        const maxTxtW = Math.max(90, spokeW - mediaW - textGap);
        const textX = isLeftColumn ? cardX - textGap : cardX + mediaW + textGap;

        computedSlots.push({
          slotIndex: idx,
          slot,
          cardRect,
          iconPos: {
            cx: cardCx,
            cy: cardCy,
            sizePx: iconSize,
            widthPx: isLarge ? mediaW : iconSize,
            heightPx: isLarge ? mediaH : iconSize,
          },
          iconId: sanitizeExplainerIconId(slot.iconId || 'svg_neural_net'),
          mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
          labelPos: finalizeTextSpec(
            {
              x: textX,
              y: cardCy,
              maxW: maxTxtW,
              fontSize: clamp(Math.round(rawLabelFont * slotScale(slot)), 24, 68),
              align: isLeftColumn ? 'right' : 'left',
            },
            slot.label,
            2,
            Math.max(28, slotH)
          ),
          revealAtSec: Number(slot.revealAtSec ?? sceneStart),
        });
      });
    }

    connectors.push({
      id: 'hub_center',
      iconId: 'svg_hub_spoke',
      cx: centerX,
      cy: centerY,
      sizePx: Math.round(centerR * 1.78),
      revealAtSec: sceneStart,
    });

    hubSpokeMeta = { centerX, centerY, centerRadius: centerR, spokes };

    return {
      boxRect,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
      hubSpokeMeta,
    };
  }

  // ---------------------------------------------------------------------------
  // 4E. DONUT GAUGE TEMPLATE (Claude Radial Chart + Highlight Chips)
  // ---------------------------------------------------------------------------
  if (scene.template === 'donut_gauge') {
    const pct = clamp(Number(scene.statPercent ?? 82), 5, 100);
    const sideBySide = resolvedAspect === '16:9' || (!isNarrowBox && innerW > bodyH * 1.28);
    const subSlots = rawSlots.slice(0, 2);
    const showStackedChips = !sideBySide && subSlots.length > 0;
    const stackedRemH = showStackedChips
      ? clamp(Math.round(bodyH * 0.34), 76, 230)
      : 0;
    const stackedChipGap = showStackedChips ? Math.max(12, Math.round(7 * scaleUnit)) : 0;

    const lblFont = clamp(Math.round(18.5 * scaleUnit * bodyScale), 20, 56);
    const labelReserveH = Math.round(lblFont * 1.35) + 12;
    const maxVerticalOuterR = Math.max(44, Math.floor((bodyH - stackedRemH - stackedChipGap - labelReserveH - 12) / 2));

    const outerR = sideBySide
      ? clamp(
          Math.round(Math.min((bodyH - labelReserveH - 12) * 0.48, innerW * 0.2)),
          48,
          184
        )
      : clamp(
          Math.round(Math.min(innerW * 0.22, maxVerticalOuterR)),
          44,
          Math.max(44, maxVerticalOuterR)
        );
    const innerR = Math.round(outerR * 0.64);
    const gaugeCx = sideBySide
      ? innerX + outerR + Math.round(14 * scaleUnit)
      : Math.round(innerX + innerW / 2);
    const gaugeCy = sideBySide
      ? Math.round(bodyY + (bodyH - labelReserveH) * 0.5)
      : bodyY + outerR + 6;

    const metricLblText = scene.statLabel || '';
    const pctFont = clamp(Math.round(outerR * 0.46), 24, 90);

    donutGauge = {
      cx: gaugeCx,
      cy: gaugeCy,
      outerR,
      innerR,
      percent: pct,
      labelText: metricLblText,
      labelPos: finalizeTextSpec(
        {
          x: gaugeCx,
          y: gaugeCy + outerR + Math.round(lblFont * 0.8),
          maxW: sideBySide ? Math.round(outerR * 2.3) : Math.round(innerW * 0.86),
          fontSize: lblFont,
          align: 'center',
        },
        metricLblText,
        1,
        labelReserveH
      ),
      percentPos: {
        x: gaugeCx,
        y: gaugeCy,
        maxW: Math.round(innerR * 1.8),
        fontSize: pctFont,
        align: 'center',
        fittedText: `${pct}%`,
        fittedLines: [`${pct}%`],
      },
      revealAtSec: sceneStart,
    };

    if (subSlots.length > 0) {
      if (sideBySide) {
        const listX = gaugeCx + outerR + Math.round(28 * scaleUnit);
        const listW = Math.max(120, innerX + innerW - listX);
        const gapY = Math.max(12, Math.round(6 * scaleUnit));
        const rowH = Math.max(62, Math.floor((bodyH - gapY * (subSlots.length - 1)) / subSlots.length));
        const rawChipFont = clamp(Math.round(Math.max(24, Math.min(rowH * 0.40, 22 * scaleUnit))), 24, 70);

        subSlots.forEach((slot, idx) => {
          const ry = bodyY + idx * (rowH + gapY);
          const isLarge = slotWantsLargeMedia(slot);
          const mediaH = Math.max(50, rowH);
          const mediaW = isLarge
            ? clamp(Math.round(mediaH * 1.18), mediaH, Math.round(listW * 0.44))
            : clamp(mediaH, 50, Math.round(listW * 0.38));
          const cardRect = {
            x: listX,
            y: ry,
            w: mediaW,
            h: mediaH,
            r: clamp(Math.round(Math.min(mediaW, mediaH) * 0.18), 14, 30),
          };
          const iconCx = Math.round(listX + mediaW / 2);
          const cyCard = Math.round(ry + mediaH / 2);
          const chipIconSize = clamp(Math.round(Math.min(mediaW, mediaH) * 0.88), 44, 380);
          const textX = listX + mediaW + Math.max(16, Math.round(10 * scaleUnit));
          computedSlots.push({
            slotIndex: idx,
            slot,
            cardRect,
            iconPos: {
              cx: iconCx,
              cy: cyCard,
              sizePx: chipIconSize,
              widthPx: isLarge ? mediaW : chipIconSize,
              heightPx: isLarge ? mediaH : chipIconSize,
            },
            iconId: sanitizeExplainerIconId(slot.iconId),
            mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
            labelPos: finalizeTextSpec(
              {
                x: textX,
                y: cyCard,
                maxW: Math.max(96, listX + listW - textX - 2),
                fontSize: clamp(Math.round(rawChipFont * slotScale(slot)), 24, 72),
                align: 'left',
              },
              slot.label,
              2,
              Math.max(28, rowH)
            ),
            revealAtSec: Number(slot.revealAtSec ?? sceneStart),
          });
        });
      } else if (showStackedChips) {
        const remTop = donutGauge.labelPos.y + Math.round(lblFont * 0.72) + stackedChipGap;
        const availRemH = y + h - padY - remTop;
        const remH = Math.max(54, availRemH);
        const gapW = Math.max(14, Math.round(6 * scaleUnit));
        const chipW = Math.floor((innerW - gapW * (subSlots.length - 1)) / subSlots.length);
        const rawChipFont = clamp(Math.round(Math.max(22, Math.min(remH * 0.42, 21 * scaleUnit))), 22, 68);

        subSlots.forEach((slot, idx) => {
          const cxCard = innerX + idx * (chipW + gapW);
          const isLarge = slotWantsLargeMedia(slot);
          const mediaH = Math.max(48, remH);
          const mediaW = isLarge
            ? clamp(Math.round(mediaH * 1.15), mediaH, Math.round(chipW * 0.44))
            : clamp(mediaH, 48, Math.round(chipW * 0.40));
          const cardRect = {
            x: cxCard,
            y: remTop,
            w: mediaW,
            h: mediaH,
            r: clamp(Math.round(Math.min(mediaW, mediaH) * 0.18), 14, 30),
          };
          const iconCx = Math.round(cxCard + mediaW / 2);
          const cyCard = Math.round(remTop + mediaH / 2);
          const chipIconSize = clamp(Math.round(Math.min(mediaW, mediaH) * 0.88), 42, 360);
          const textX = cxCard + mediaW + Math.max(14, Math.round(8 * scaleUnit));
          computedSlots.push({
            slotIndex: idx,
            slot,
            cardRect,
            iconPos: {
              cx: iconCx,
              cy: cyCard,
              sizePx: chipIconSize,
              widthPx: isLarge ? mediaW : chipIconSize,
              heightPx: isLarge ? mediaH : chipIconSize,
            },
            iconId: sanitizeExplainerIconId(slot.iconId),
            mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
            labelPos: finalizeTextSpec(
              {
                x: textX,
                y: cyCard,
                maxW: Math.max(90, cxCard + chipW - textX - 2),
                fontSize: clamp(Math.round(rawChipFont * slotScale(slot)), 22, 70),
                align: 'left',
              },
              slot.label,
              2,
              Math.max(26, remH)
            ),
            revealAtSec: Number(slot.revealAtSec ?? sceneStart),
          });
        });
      }
    }

    return {
      boxRect,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
      donutGauge,
    };
  }

  // ---------------------------------------------------------------------------
  // 6. STAT HIGHLIGHT TEMPLATE (Metric Bar + Full-Bleed Supporting Chips)
  // ---------------------------------------------------------------------------
  if (scene.template === 'stat_highlight') {
    const pct = clamp(Number(scene.statPercent ?? 78), 8, 100);
    const barH = clamp(Math.round(19 * scaleUnit), 24, 62);
    const statHeaderH = clamp(Math.round(38 * scaleUnit), 50, 120);
    const barY = bodyY + statHeaderH;
    const pctFont = clamp(Math.round(36 * scaleUnit), 36, 120);
    const rawStatLabelFont = clamp(Math.round(23 * scaleUnit), 26, 76);

    const metricLblText = scene.statLabel || '';
    const statLabelPos = finalizeTextSpec(
      {
        x: innerX,
        y: bodyY + Math.round(statHeaderH * 0.54),
        maxW: Math.round(innerW * 0.66),
        fontSize: rawStatLabelFont,
        align: 'left',
      },
      metricLblText,
      1,
      statHeaderH
    );

    statBar = {
      x: innerX,
      y: barY,
      w: innerW,
      h: barH,
      r: Math.round(barH / 2),
      percent: pct,
      labelText: metricLblText,
      labelPos: statLabelPos,
      percentPos: {
        x: innerX + innerW,
        y: bodyY + Math.round(statHeaderH * 0.5),
        maxW: Math.round(innerW * 0.32),
        fontSize: pctFont,
        align: 'right',
        fittedText: `${pct}%`,
        fittedLines: [`${pct}%`],
      },
      revealAtSec: sceneStart,
    };

    const subSlots = rawSlots.slice(0, 2);
    const remTop = barY + barH + Math.max(16, Math.round(10 * scaleUnit));
    const availRemH = y + h - padY - remTop;
    if (subSlots.length > 0) {
      const remH = Math.max(54, availRemH);
      const gapW = Math.max(14, Math.round(6 * scaleUnit));
      const chipW = Math.floor((innerW - gapW * (subSlots.length - 1)) / subSlots.length);
      const rawChipFont = clamp(
        Math.round(Math.max(24, Math.min(remH * 0.42, 22 * scaleUnit))),
        24,
        70
      );

      subSlots.forEach((slot, idx) => {
        const cxCard = innerX + idx * (chipW + gapW);
        const isLarge = slotWantsLargeMedia(slot);
        const mediaH = Math.max(48, remH);
        const mediaW = isLarge
          ? clamp(Math.round(mediaH * 1.15), mediaH, Math.round(chipW * 0.44))
          : clamp(mediaH, 48, Math.round(chipW * 0.40));
        const cardRect = {
          x: cxCard,
          y: remTop,
          w: mediaW,
          h: mediaH,
          r: clamp(Math.round(Math.min(mediaW, mediaH) * 0.18), 14, 30),
        };
        const iconCx = Math.round(cxCard + mediaW / 2);
        const cyCard = Math.round(remTop + mediaH / 2);
        const chipIconSize = clamp(Math.round(Math.min(mediaW, mediaH) * 0.88), 44, 380);
        const textX = cxCard + mediaW + Math.max(14, Math.round(9 * scaleUnit));
        computedSlots.push({
          slotIndex: idx,
          slot,
          cardRect,
          iconPos: {
            cx: iconCx,
            cy: cyCard,
            sizePx: chipIconSize,
            widthPx: isLarge ? mediaW : chipIconSize,
            heightPx: isLarge ? mediaH : chipIconSize,
          },
          iconId: sanitizeExplainerIconId(slot.iconId),
          mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
          labelPos: finalizeTextSpec(
            {
              x: textX,
              y: cyCard,
              maxW: Math.max(96, cxCard + chipW - textX - 2),
              fontSize: clamp(Math.round(rawChipFont * slotScale(slot)), 24, 72),
              align: 'left',
            },
            slot.label,
            2,
            Math.max(26, remH)
          ),
          revealAtSec: Number(slot.revealAtSec ?? sceneStart),
        });
      });
    }

    return {
      boxRect,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
      statBar,
    };
  }

  // ---------------------------------------------------------------------------
  // 6B. QUOTE CARD TEMPLATE (Editorial Golden Quote with Quote Marks & Author Pill)
  // ---------------------------------------------------------------------------
  if (scene.template === 'quote_card') {
    const qMarkSize = clamp(Math.round(44 * scaleUnit), 46, 88);
    const quoteMeta: LayoutQuoteMeta = {
      openQuote: {
        x: innerX + Math.round(18 * scaleUnit),
        y: bodyY + Math.round(qMarkSize * 0.44),
        sizePx: qMarkSize,
      },
      closeQuote: {
        x: innerX + innerW - Math.round(18 * scaleUnit) - qMarkSize,
        y: y + h - padY - Math.round(qMarkSize * 0.6),
        sizePx: Math.round(qMarkSize * 0.8),
      },
    };

    const hasAuthorSlot = rawSlots.length > 0;
    const authorCardH = hasAuthorSlot ? clamp(Math.round(52 * scaleUnit), 64, Math.min(180, Math.round(bodyH * 0.28))) : 0;
    const authorCardW = hasAuthorSlot ? clamp(Math.round(innerW * 0.90), 200, 860) : 0;

    if (hasAuthorSlot) {
      const aSlot = rawSlots[0];
      const cxCard = innerX + Math.round((innerW - authorCardW) / 2);
      const ry = y + h - padY - authorCardH - Math.max(10, Math.round(6 * scaleUnit));
      const isLarge = slotWantsLargeMedia(aSlot);
      const mediaH = Math.max(48, authorCardH);
      const mediaW = isLarge
        ? clamp(Math.round(mediaH * 1.18), mediaH, Math.round(authorCardW * 0.36))
        : clamp(mediaH, 48, Math.round(authorCardW * 0.32));
      const cardRect = {
        x: cxCard,
        y: ry,
        w: mediaW,
        h: mediaH,
        r: clamp(Math.round(Math.min(mediaW, mediaH) * 0.22), 14, 30),
      };
      const iconCx = Math.round(cxCard + mediaW / 2);
      const iconCy = Math.round(ry + mediaH / 2);
      const iconSize = clamp(Math.round(Math.min(mediaW, mediaH) * 0.88), 44, 340);
      const textX = cxCard + mediaW + Math.max(16, Math.round(9 * scaleUnit));

      computedSlots.push({
        slotIndex: 0,
        slot: aSlot,
        cardRect,
        iconPos: {
          cx: iconCx,
          cy: iconCy,
          sizePx: iconSize,
          widthPx: isLarge ? mediaW : iconSize,
          heightPx: isLarge ? mediaH : iconSize,
        },
        iconId: sanitizeExplainerIconId(aSlot.iconId || 'sparkle_stars'),
        mediaFrame: buildFullCardMediaFrame(aSlot, cardRect, isLarge),
        labelPos: finalizeTextSpec(
          {
            x: textX,
            y: iconCy,
            maxW: Math.max(96, cxCard + authorCardW - textX - 4),
            fontSize: clamp(Math.round(Math.max(24, 23 * scaleUnit * slotScale(aSlot))), 24, 68),
            align: 'left',
          },
          aSlot.label,
          2,
          authorCardH
        ),
        revealAtSec: Number(aSlot.revealAtSec ?? sceneStart),
      });
    }

    return {
      boxRect,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
      quoteMeta,
    };
  }

  // ---------------------------------------------------------------------------
  // 6C. PROGRESSIVE STEPPER TEMPLATE (Full Media Cards + Big Outside Text)
  // ---------------------------------------------------------------------------
  if (scene.template === 'progressive_stepper') {
    const stepCount = clamp(rawSlots.length, 2, 6);
    const gapY = Math.max(12, Math.round(8 * scaleUnit));
    const stepH = Math.max(52, Math.floor((bodyH - gapY * (stepCount - 1)) / stepCount));
    const badgeR = clamp(Math.round(stepH * 0.28), 16, 28);
    const trackX = innerX + badgeR + Math.max(6, Math.round(4 * scaleUnit));
    const cardX = trackX + badgeR + Math.max(14, Math.round(8 * scaleUnit));
    const availW = Math.max(120, innerX + innerW - cardX);

    const stepperMeta: LayoutStepperMeta = {
      trackX,
      trackY1: bodyY + Math.round(stepH / 2),
      trackY2: bodyY + (stepCount - 1) * (stepH + gapY) + Math.round(stepH / 2),
      thickness: clamp(Math.round(3.5 * scaleUnit), 3, 6),
      steps: [],
    };

    rawSlots.slice(0, stepCount).forEach((slot, idx) => {
      const ry = bodyY + idx * (stepH + gapY);
      const cyCard = Math.round(ry + stepH / 2);
      const isLarge = slotWantsLargeMedia(slot);
      const mediaH = Math.max(50, stepH);
      const mediaW = isLarge
        ? clamp(Math.round(mediaH * 1.18), mediaH, Math.round(availW * 0.40))
        : clamp(mediaH, 50, Math.round(availW * 0.36));
      const cardRect = {
        x: cardX,
        y: ry,
        w: mediaW,
        h: mediaH,
        r: clamp(Math.round(Math.min(mediaW, mediaH) * 0.18), 14, 30),
      };
      const iconCx = Math.round(cardX + mediaW / 2);
      const iconSize = clamp(Math.round(Math.min(mediaW, mediaH) * 0.88), 44, 420);
      const textX = cardX + mediaW + Math.max(16, Math.round(10 * scaleUnit));
      const hasSub = Boolean(slot.sublabel && slot.sublabel.trim());

      stepperMeta.steps.push({
        stepNumber: idx + 1,
        cx: trackX,
        cy: cyCard,
        radius: badgeR,
        slotIndex: idx,
      });

      computedSlots.push({
        slotIndex: idx,
        slot,
        cardRect,
        iconPos: {
          cx: iconCx,
          cy: cyCard,
          sizePx: iconSize,
          widthPx: isLarge ? mediaW : iconSize,
          heightPx: isLarge ? mediaH : iconSize,
        },
        iconId: sanitizeExplainerIconId(slot.iconId || 'badge_check'),
        mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
        labelPos: finalizeTextSpec(
          {
            x: textX,
            y: hasSub ? Math.round(ry + stepH * 0.34) : cyCard,
            maxW: Math.max(96, cardX + availW - textX - 2),
            fontSize: clamp(Math.round(Math.max(24, Math.min(stepH * 0.42, 23 * scaleUnit)) * slotScale(slot)), 24, 74),
            align: 'left',
          },
          slot.label,
          hasSub ? 1 : 2,
          stepH
        ),
        sublabelPos: hasSub
          ? finalizeTextSpec(
              {
                x: textX,
                y: Math.round(ry + stepH * 0.75),
                maxW: Math.max(96, cardX + availW - textX - 2),
                fontSize: clamp(Math.round(Math.max(19, Math.min(stepH * 0.27, 15.5 * scaleUnit))), 19, 44),
                align: 'left',
              },
              slot.sublabel!,
              1,
              Math.round(stepH * 0.32)
            )
          : undefined,
        revealAtSec: Number(slot.revealAtSec ?? sceneStart),
      });
    });

    return {
      boxRect,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
      stepperMeta,
    };
  }

  // ---------------------------------------------------------------------------
  // 6D. MIND MAP TEMPLATE (Full-Bleed Branch Cards + Big Outside Labels)
  // ---------------------------------------------------------------------------
  if (scene.template === 'mind_map') {
    const branchCount = clamp(rawSlots.length, 2, 4);
    const centerX = Math.round(innerX + innerW / 2);
    const centerY = Math.round(bodyY + bodyH * 0.48);
    const centerW = clamp(Math.round(innerW * 0.34), 140, 400);
    const centerH = clamp(Math.round(bodyH * 0.21), 58, 150);

    const centerTitleSpec = finalizeTextSpec(
      {
        x: centerX,
        y: centerY,
        maxW: Math.round(centerW * 0.88),
        fontSize: clamp(Math.round(Math.min(centerH * 0.36, 22 * scaleUnit)), 20, 64),
        align: 'center',
      },
      scene.title,
      2,
      centerH - 10
    );

    const mindMapMeta: LayoutMindMapMeta = {
      centerX,
      centerY,
      centerW,
      centerH,
      centerTitleSpec,
      branches: [],
    };

    const nodeW = clamp(Math.round(innerW * 0.46), 150, 440);
    const nodeH = clamp(Math.round(bodyH * 0.32), 70, 260);

    const nodeCenters: Array<{ cx: number; cy: number }> = [];
    if (branchCount === 2) {
      nodeCenters.push(
        { cx: Math.round(innerX + nodeW / 2), cy: centerY },
        { cx: Math.round(innerX + innerW - nodeW / 2), cy: centerY }
      );
    } else if (branchCount === 3) {
      nodeCenters.push(
        { cx: centerX, cy: Math.round(bodyY + nodeH / 2 + 4) },
        { cx: Math.round(innerX + nodeW / 2), cy: Math.round(bodyY + bodyH - nodeH / 2 - 4) },
        { cx: Math.round(innerX + innerW - nodeW / 2), cy: Math.round(bodyY + bodyH - nodeH / 2 - 4) }
      );
    } else {
      nodeCenters.push(
        { cx: Math.round(innerX + nodeW / 2), cy: Math.round(bodyY + nodeH / 2 + 4) },
        { cx: Math.round(innerX + innerW - nodeW / 2), cy: Math.round(bodyY + nodeH / 2 + 4) },
        { cx: Math.round(innerX + nodeW / 2), cy: Math.round(bodyY + bodyH - nodeH / 2 - 4) },
        { cx: Math.round(innerX + innerW - nodeW / 2), cy: Math.round(bodyY + bodyH - nodeH / 2 - 4) }
      );
    }

    const useVerticalMindNode = nodeH >= nodeW * 0.72;
    const rawMindFont = clamp(Math.round(Math.max(24, Math.min(nodeW * 0.19, 21.5 * scaleUnit))), 24, 66);

    rawSlots.slice(0, branchCount).forEach((slot, idx) => {
      const { cx, cy } = nodeCenters[idx];
      const rx = Math.round(cx - nodeW / 2);
      const ry = Math.round(cy - nodeH / 2);
      const isLarge = slotWantsLargeMedia(slot);

      if (useVerticalMindNode) {
        const textGap = Math.max(8, Math.round(4 * scaleUnit));
        const reserveTextH = Math.max(58, Math.round(nodeH * 0.34));
        const cardH = clamp(Math.round(nodeH - textGap - reserveTextH), 60, Math.round(nodeH * 0.66));
        const cardRect = {
          x: rx,
          y: ry,
          w: nodeW,
          h: cardH,
          r: clamp(Math.round(Math.min(nodeW, cardH) * 0.14), 14, 28),
        };
        const iconCy = Math.round(ry + cardH / 2);
        const iconSize = clamp(Math.round(Math.min(nodeW, cardH) * 0.88), 46, 380);
        const textZoneTop = ry + cardH + textGap;
        const textZoneH = Math.max(36, ry + nodeH - textZoneTop);
        const labelCy = Math.round(textZoneTop + Math.min(textZoneH * 0.46, rawMindFont * 1.4));

        mindMapMeta.branches.push({
          x1: centerX,
          y1: centerY,
          x2: cx,
          y2: iconCy,
          slotIndex: idx,
        });

        computedSlots.push({
          slotIndex: idx,
          slot,
          cardRect,
          iconPos: {
            cx,
            cy: iconCy,
            sizePx: iconSize,
            widthPx: isLarge ? nodeW : iconSize,
            heightPx: isLarge ? cardH : iconSize,
          },
          iconId: sanitizeExplainerIconId(slot.iconId || 'svg_neural_net'),
          mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
          labelPos: finalizeTextSpec(
            {
              x: cx,
              y: labelCy,
              maxW: Math.max(90, nodeW + 16),
              fontSize: clamp(Math.round(rawMindFont * slotScale(slot)), 24, 68),
              align: 'center',
            },
            slot.label,
            2,
            textZoneH
          ),
          revealAtSec: Number(slot.revealAtSec ?? sceneStart),
        });
      } else {
        const mediaH = Math.max(50, nodeH);
        const mediaW = isLarge
          ? clamp(Math.round(mediaH * 1.15), mediaH, Math.round(nodeW * 0.44))
          : clamp(mediaH, 50, Math.round(nodeW * 0.40));
        const cardRect = {
          x: rx,
          y: ry,
          w: mediaW,
          h: mediaH,
          r: clamp(Math.round(Math.min(mediaW, mediaH) * 0.18), 14, 28),
        };
        const iconCx = Math.round(rx + mediaW / 2);
        const iconSize = clamp(Math.round(Math.min(mediaW, mediaH) * 0.88), 44, 360);
        const textX = rx + mediaW + Math.max(12, Math.round(7 * scaleUnit));

        mindMapMeta.branches.push({
          x1: centerX,
          y1: centerY,
          x2: iconCx,
          y2: cy,
          slotIndex: idx,
        });

        computedSlots.push({
          slotIndex: idx,
          slot,
          cardRect,
          iconPos: {
            cx: iconCx,
            cy,
            sizePx: iconSize,
            widthPx: isLarge ? mediaW : iconSize,
            heightPx: isLarge ? mediaH : iconSize,
          },
          iconId: sanitizeExplainerIconId(slot.iconId || 'svg_neural_net'),
          mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
          labelPos: finalizeTextSpec(
            {
              x: textX,
              y: cy,
              maxW: Math.max(80, rx + nodeW - textX - 2),
              fontSize: clamp(Math.round(rawMindFont * slotScale(slot)), 22, 66),
              align: 'left',
            },
            slot.label,
            2,
            nodeH
          ),
          revealAtSec: Number(slot.revealAtSec ?? sceneStart),
        });
      }
    });

    return {
      boxRect,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
      mindMapMeta,
    };
  }

  // ---------------------------------------------------------------------------
  // 6E. PYRAMID TEMPLATE (Full Media Cards + Big Outside Tier Labels)
  // ---------------------------------------------------------------------------
  if (scene.template === 'pyramid') {
    const tierCount = clamp(rawSlots.length, 2, 4);
    const gapY = Math.max(12, Math.round(8 * scaleUnit));
    const tierH = Math.max(54, Math.floor((bodyH - gapY * (tierCount - 1)) / tierCount));

    const widthFractions =
      tierCount === 2
        ? [0.74, 0.98]
        : tierCount === 3
        ? [0.64, 0.82, 0.98]
        : [0.58, 0.72, 0.86, 0.98];

    const pyramidMeta: LayoutPyramidMeta = { tiers: [] };

    rawSlots.slice(0, tierCount).forEach((slot, idx) => {
      const frac = widthFractions[idx];
      const tierW = Math.round(innerW * frac);
      const rx = innerX + Math.round((innerW - tierW) / 2);
      const ry = bodyY + idx * (tierH + gapY);
      const cyCard = Math.round(ry + tierH / 2);
      const levelNum = tierCount - idx;

      const isLarge = slotWantsLargeMedia(slot);
      const mediaH = Math.max(50, tierH);
      const mediaW = isLarge
        ? clamp(Math.round(mediaH * 1.15), mediaH, Math.round(tierW * 0.40))
        : clamp(mediaH, 50, Math.round(tierW * 0.36));
      const cardRect = {
        x: rx,
        y: ry,
        w: mediaW,
        h: mediaH,
        r: clamp(Math.round(Math.min(mediaW, mediaH) * 0.18), 14, 28),
      };
      const iconCx = Math.round(rx + mediaW / 2);
      const iconSize = clamp(Math.round(Math.min(mediaW, mediaH) * 0.88), 44, 400);
      const textX = rx + mediaW + Math.max(16, Math.round(10 * scaleUnit));
      const hasSub = Boolean(slot.sublabel && slot.sublabel.trim());

      pyramidMeta.tiers.push({
        tierIndex: idx,
        x: rx,
        y: ry,
        w: tierW,
        h: tierH,
        r: cardRect.r,
        levelNum,
        slotIndex: idx,
      });

      computedSlots.push({
        slotIndex: idx,
        slot,
        cardRect,
        iconPos: {
          cx: iconCx,
          cy: cyCard,
          sizePx: iconSize,
          widthPx: isLarge ? mediaW : iconSize,
          heightPx: isLarge ? mediaH : iconSize,
        },
        iconId: sanitizeExplainerIconId(slot.iconId || 'badge_crown'),
        mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
        labelPos: finalizeTextSpec(
          {
            x: textX,
            y: hasSub ? Math.round(ry + tierH * 0.34) : cyCard,
            maxW: Math.max(96, rx + tierW - textX - 2),
            fontSize: clamp(Math.round(Math.max(24, Math.min(tierH * 0.42, 23 * scaleUnit)) * slotScale(slot)), 24, 72),
            align: 'left',
          },
          slot.label,
          hasSub ? 1 : 2,
          tierH
        ),
        sublabelPos: hasSub
          ? finalizeTextSpec(
              {
                x: textX,
                y: Math.round(ry + tierH * 0.75),
                maxW: Math.max(96, rx + tierW - textX - 2),
                fontSize: clamp(Math.round(Math.max(19, Math.min(tierH * 0.27, 15.5 * scaleUnit))), 19, 44),
                align: 'left',
              },
              slot.sublabel!,
              1,
              Math.round(tierH * 0.32)
            )
          : undefined,
        revealAtSec: Number(slot.revealAtSec ?? sceneStart),
      });
    });

    return {
      boxRect,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
      pyramidMeta,
    };
  }

  // ---------------------------------------------------------------------------
  // 6F. CYCLE LOOP TEMPLATE (Full Orbit Media Cards + Big Outside Labels)
  // ---------------------------------------------------------------------------
  if (scene.template === 'cycle_loop') {
    const cycleCount = clamp(rawSlots.length, 3, 4);
    const centerX = Math.round(innerX + innerW / 2);
    const centerY = Math.round(bodyY + bodyH / 2);
    const orbitR = clamp(Math.round(Math.min(innerW, bodyH) * 0.33), 78, 340);
    const nodeW = clamp(Math.round(innerW * 0.44), 140, 420);
    const nodeH = clamp(Math.round(bodyH * 0.30), 68, 240);

    const anglesDeg =
      cycleCount === 3 ? [-90, 30, 150] : [-90, 0, 90, 180];

    const cycleMeta: LayoutCycleMeta = {
      centerX,
      centerY,
      radius: orbitR,
      arrows: [],
    };

    const nodePositions: Array<{ cx: number; cy: number }> = anglesDeg.map((deg) => {
      const rad = (deg * Math.PI) / 180;
      return {
        cx: Math.round(centerX + orbitR * Math.cos(rad)),
        cy: Math.round(centerY + orbitR * Math.sin(rad)),
      };
    });

    for (let i = 0; i < cycleCount; i++) {
      const nextIdx = (i + 1) % cycleCount;
      const from = nodePositions[i];
      const to = nodePositions[nextIdx];
      const midAngleDeg = (anglesDeg[i] + (anglesDeg[nextIdx] < anglesDeg[i] ? anglesDeg[nextIdx] + 360 : anglesDeg[nextIdx])) / 2;
      const midRad = (midAngleDeg * Math.PI) / 180;
      const arrowCx = Math.round(centerX + orbitR * Math.cos(midRad));
      const arrowCy = Math.round(centerY + orbitR * Math.sin(midRad));
      cycleMeta.arrows.push({
        fromCx: from.cx,
        fromCy: from.cy,
        toCx: to.cx,
        toCy: to.cy,
        arrowCx,
        arrowCy,
        angleDeg: midAngleDeg + 90,
      });
    }

    const useVerticalCycleNode = nodeH >= nodeW * 0.72;
    const rawCycleFont = clamp(Math.round(Math.max(24, Math.min(nodeW * 0.185, 21 * scaleUnit))), 24, 64);

    rawSlots.slice(0, cycleCount).forEach((slot, idx) => {
      const { cx, cy } = nodePositions[idx];
      const rx = clamp(Math.round(cx - nodeW / 2), innerX, innerX + innerW - nodeW);
      const ry = clamp(Math.round(cy - nodeH / 2), bodyY, bodyY + bodyH - nodeH);
      const isLarge = slotWantsLargeMedia(slot);

      if (useVerticalCycleNode) {
        const textGap = Math.max(8, Math.round(4 * scaleUnit));
        const reserveTextH = Math.max(56, Math.round(nodeH * 0.34));
        const cardH = clamp(Math.round(nodeH - textGap - reserveTextH), 60, Math.round(nodeH * 0.66));
        const cardRect = {
          x: rx,
          y: ry,
          w: nodeW,
          h: cardH,
          r: clamp(Math.round(Math.min(nodeW, cardH) * 0.14), 14, 28),
        };
        const iconCx = Math.round(rx + nodeW / 2);
        const iconCy = Math.round(ry + cardH / 2);
        const iconSize = clamp(Math.round(Math.min(nodeW, cardH) * 0.88), 46, 360);
        const textZoneTop = ry + cardH + textGap;
        const textZoneH = Math.max(36, ry + nodeH - textZoneTop);
        const labelCy = Math.round(textZoneTop + Math.min(textZoneH * 0.46, rawCycleFont * 1.4));

        computedSlots.push({
          slotIndex: idx,
          slot,
          cardRect,
          iconPos: {
            cx: iconCx,
            cy: iconCy,
            sizePx: iconSize,
            widthPx: isLarge ? nodeW : iconSize,
            heightPx: isLarge ? cardH : iconSize,
          },
          iconId: sanitizeExplainerIconId(slot.iconId || 'arrow_circle'),
          mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
          labelPos: finalizeTextSpec(
            {
              x: iconCx,
              y: labelCy,
              maxW: Math.max(90, nodeW + 16),
              fontSize: clamp(Math.round(rawCycleFont * slotScale(slot)), 24, 66),
              align: 'center',
            },
            slot.label,
            2,
            textZoneH
          ),
          revealAtSec: Number(slot.revealAtSec ?? sceneStart),
        });
      } else {
        const mediaH = Math.max(50, nodeH);
        const mediaW = isLarge
          ? clamp(Math.round(mediaH * 1.15), mediaH, Math.round(nodeW * 0.44))
          : clamp(mediaH, 50, Math.round(nodeW * 0.40));
        const cardRect = {
          x: rx,
          y: ry,
          w: mediaW,
          h: mediaH,
          r: clamp(Math.round(Math.min(mediaW, mediaH) * 0.18), 14, 28),
        };
        const iconCx = Math.round(rx + mediaW / 2);
        const iconCy = Math.round(ry + mediaH / 2);
        const iconSize = clamp(Math.round(Math.min(mediaW, mediaH) * 0.88), 44, 340);
        const textX = rx + mediaW + Math.max(12, Math.round(7 * scaleUnit));

        computedSlots.push({
          slotIndex: idx,
          slot,
          cardRect,
          iconPos: {
            cx: iconCx,
            cy: iconCy,
            sizePx: iconSize,
            widthPx: isLarge ? mediaW : iconSize,
            heightPx: isLarge ? mediaH : iconSize,
          },
          iconId: sanitizeExplainerIconId(slot.iconId || 'arrow_circle'),
          mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
          labelPos: finalizeTextSpec(
            {
              x: textX,
              y: iconCy,
              maxW: Math.max(80, rx + nodeW - textX - 2),
              fontSize: clamp(Math.round(rawCycleFont * slotScale(slot)), 22, 64),
              align: 'left',
            },
            slot.label,
            2,
            nodeH
          ),
          revealAtSec: Number(slot.revealAtSec ?? sceneStart),
        });
      }
    });

    return {
      boxRect,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
      cycleMeta,
    };
  }

  // ---------------------------------------------------------------------------
  // 6G. FUNNEL TEMPLATE (Full Media Cards + Big Outside Pipeline Labels)
  // ---------------------------------------------------------------------------
  if (scene.template === 'funnel') {
    const stageCount = clamp(rawSlots.length, 2, 4);
    const gapY = Math.max(12, Math.round(8 * scaleUnit));
    const stageH = Math.max(54, Math.floor((bodyH - gapY * (stageCount - 1)) / stageCount));

    const widthFractions =
      stageCount === 2
        ? [0.98, 0.74]
        : stageCount === 3
        ? [0.98, 0.82, 0.64]
        : [0.98, 0.86, 0.72, 0.58];

    const funnelMeta: LayoutFunnelMeta = { stages: [] };

    rawSlots.slice(0, stageCount).forEach((slot, idx) => {
      const frac = widthFractions[idx];
      const stageW = Math.round(innerW * frac);
      const rx = innerX + Math.round((innerW - stageW) / 2);
      const ry = bodyY + idx * (stageH + gapY);
      const cyCard = Math.round(ry + stageH / 2);

      const isLarge = slotWantsLargeMedia(slot);
      const mediaH = Math.max(50, stageH);
      const mediaW = isLarge
        ? clamp(Math.round(mediaH * 1.15), mediaH, Math.round(stageW * 0.40))
        : clamp(mediaH, 50, Math.round(stageW * 0.36));
      const cardRect = {
        x: rx,
        y: ry,
        w: mediaW,
        h: mediaH,
        r: clamp(Math.round(Math.min(mediaW, mediaH) * 0.18), 14, 28),
      };
      const iconCx = Math.round(rx + mediaW / 2);
      const iconSize = clamp(Math.round(Math.min(mediaW, mediaH) * 0.88), 44, 400);
      const textX = rx + mediaW + Math.max(16, Math.round(10 * scaleUnit));
      const hasSub = Boolean(slot.sublabel && slot.sublabel.trim());

      funnelMeta.stages.push({
        stageIndex: idx,
        x: rx,
        y: ry,
        w: stageW,
        h: stageH,
        r: cardRect.r,
        slotIndex: idx,
      });

      computedSlots.push({
        slotIndex: idx,
        slot,
        cardRect,
        iconPos: {
          cx: iconCx,
          cy: cyCard,
          sizePx: iconSize,
          widthPx: isLarge ? mediaW : iconSize,
          heightPx: isLarge ? mediaH : iconSize,
        },
        iconId: sanitizeExplainerIconId(slot.iconId || 'filter_funnel'),
        mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
        labelPos: finalizeTextSpec(
          {
            x: textX,
            y: hasSub ? Math.round(ry + stageH * 0.34) : cyCard,
            maxW: Math.max(96, rx + stageW - textX - 2),
            fontSize: clamp(Math.round(Math.max(24, Math.min(stageH * 0.42, 23 * scaleUnit)) * slotScale(slot)), 24, 72),
            align: 'left',
          },
          slot.label,
          hasSub ? 1 : 2,
          stageH
        ),
        sublabelPos: hasSub
          ? finalizeTextSpec(
              {
                x: textX,
                y: Math.round(ry + stageH * 0.75),
                maxW: Math.max(96, rx + stageW - textX - 2),
                fontSize: clamp(Math.round(Math.max(19, Math.min(stageH * 0.27, 15.5 * scaleUnit))), 19, 44),
                align: 'left',
              },
              slot.sublabel!,
              1,
              Math.round(stageH * 0.32)
            )
          : undefined,
        revealAtSec: Number(slot.revealAtSec ?? sceneStart),
      });
    });

    return {
      boxRect,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
      funnelMeta,
    };
  }

  // ---------------------------------------------------------------------------
  // 6H. VERSUS BATTLE TEMPLATE (Full Duel Cards + Big Outside Labels)
  // ---------------------------------------------------------------------------
  if (scene.template === 'versus_battle') {
    const vsSlots = rawSlots.slice(0, 2);
    const vsBadgeRadius = clamp(Math.round(25 * scaleUnit), 28, 54);
    const vsBadgeCx = Math.round(innerX + innerW / 2);
    const isStackedVs = isNarrowBox || innerW < 380;

    if (!isStackedVs) {
      const gapW = Math.max(32, Math.round(vsBadgeRadius * 2 + 16));
      const colW = Math.max(120, Math.floor((innerW - gapW) / 2));
      const textGap = Math.max(12, Math.round(7 * scaleUnit));
      const reserveTextH = Math.max(76, Math.round(bodyH * 0.28));
      const cardH = clamp(
        Math.round(Math.min(bodyH - textGap - reserveTextH, colW * 1.24)),
        88,
        Math.round(bodyH * 0.66)
      );
      const cardY = bodyY + Math.max(0, Math.round((bodyH - (cardH + textGap + reserveTextH)) * 0.35));
      const vsBadgeCy = Math.round(cardY + cardH / 2);
      const versusMeta: LayoutVersusMeta = {
        vsBadgeCx,
        vsBadgeCy,
        badgeRadius: vsBadgeRadius,
        dividerX: vsBadgeCx,
      };
      const rawLabelFont = clamp(
        Math.round(Math.max(26, Math.min(colW * 0.21, 24 * scaleUnit))),
        26,
        78
      );

      vsSlots.forEach((slot, idx) => {
        const cxCard = idx === 0 ? innerX : innerX + colW + gapW;
        const centerColX = Math.round(cxCard + colW / 2);
        const isLarge = slotWantsLargeMedia(slot);
        const cardRect = {
          x: cxCard,
          y: cardY,
          w: colW,
          h: cardH,
          r: clamp(Math.round(Math.min(colW, cardH) * 0.12), 16, 34),
        };
        const iconSize = clamp(Math.round(Math.min(colW, cardH) * 0.88), 54, 460);
        const textZoneTop = cardY + cardH + textGap;
        const textZoneH = Math.max(54, bodyY + bodyH - textZoneTop);
        const labelCy = Math.round(textZoneTop + Math.min(textZoneH * 0.48, rawLabelFont * 1.45));

        computedSlots.push({
          slotIndex: idx,
          slot,
          cardRect,
          iconPos: {
            cx: centerColX,
            cy: vsBadgeCy,
            sizePx: iconSize,
            widthPx: isLarge ? colW : iconSize,
            heightPx: isLarge ? cardH : iconSize,
          },
          iconId: sanitizeExplainerIconId(slot.iconId || (idx === 0 ? 'swords_crossed' : 'shield_glow')),
          mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
          labelPos: finalizeTextSpec(
            {
              x: centerColX,
              y: labelCy,
              maxW: Math.max(100, colW + gapW * 0.36),
              fontSize: clamp(Math.round(rawLabelFont * slotScale(slot)), 26, 80),
              align: 'center',
            },
            slot.label,
            3,
            textZoneH
          ),
          revealAtSec: Number(slot.revealAtSec ?? sceneStart),
        });
      });

      return {
        boxRect,
        titleSpec,
        subtitleSpec,
        dividerY,
        accentBarRect,
        slots: computedSlots,
        connectors,
        versusMeta,
      };
    } else {
      const gapY = Math.max(26, Math.round(vsBadgeRadius * 2 + 12));
      const rowH = Math.max(58, Math.floor((bodyH - gapY) / 2));
      const vsBadgeCy = Math.round(bodyY + bodyH / 2);
      const versusMeta: LayoutVersusMeta = {
        vsBadgeCx,
        vsBadgeCy,
        badgeRadius: vsBadgeRadius,
        dividerY: vsBadgeCy,
      };

      vsSlots.forEach((slot, idx) => {
        const ry = idx === 0 ? bodyY : bodyY + rowH + gapY;
        const cyCard = Math.round(ry + rowH / 2);
        const isLarge = slotWantsLargeMedia(slot);
        const mediaH = Math.max(54, rowH);
        const mediaW = isLarge
          ? clamp(Math.round(mediaH * 1.18), mediaH, Math.round(innerW * 0.42))
          : clamp(mediaH, 54, Math.round(innerW * 0.38));
        const cardRect = {
          x: innerX,
          y: ry,
          w: mediaW,
          h: mediaH,
          r: clamp(Math.round(Math.min(mediaW, mediaH) * 0.18), 14, 30),
        };
        const iconCx = Math.round(innerX + mediaW / 2);
        const iconSize = clamp(Math.round(Math.min(mediaW, mediaH) * 0.88), 46, 400);
        const textX = innerX + mediaW + Math.max(16, Math.round(10 * scaleUnit));

        computedSlots.push({
          slotIndex: idx,
          slot,
          cardRect,
          iconPos: {
            cx: iconCx,
            cy: cyCard,
            sizePx: iconSize,
            widthPx: isLarge ? mediaW : iconSize,
            heightPx: isLarge ? mediaH : iconSize,
          },
          iconId: sanitizeExplainerIconId(slot.iconId || (idx === 0 ? 'swords_crossed' : 'shield_glow')),
          mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
          labelPos: finalizeTextSpec(
            {
              x: textX,
              y: cyCard,
              maxW: Math.max(96, innerX + innerW - textX - 2),
              fontSize: clamp(Math.round(Math.max(24, Math.min(rowH * 0.42, 23 * scaleUnit)) * slotScale(slot)), 24, 74),
              align: 'left',
            },
            slot.label,
            2,
            rowH
          ),
          revealAtSec: Number(slot.revealAtSec ?? sceneStart),
        });
      });

      return {
        boxRect,
        titleSpec,
        subtitleSpec,
        dividerY,
        accentBarRect,
        slots: computedSlots,
        connectors,
        versusMeta,
      };
    }
  }

  // ---------------------------------------------------------------------------
  // 6I. PROGRESS METER TEMPLATE (Full Media Chips + Big Outside Labels)
  // ---------------------------------------------------------------------------
  if (scene.template === 'progress_meter') {
    const pct = clamp(Number(scene.statPercent ?? 82), 5, 100);
    const barH = clamp(Math.round(28 * scaleUnit), 32, 70);
    const statHeaderH = clamp(Math.round(42 * scaleUnit), 54, 126);
    const barY = bodyY + statHeaderH;
    const pctFont = clamp(Math.round(38 * scaleUnit), 38, 128);
    const rawStatLabelFont = clamp(Math.round(24 * scaleUnit), 26, 78);

    const metricLblText = scene.statLabel || '';
    const statLabelPos = finalizeTextSpec(
      {
        x: innerX,
        y: bodyY + Math.round(statHeaderH * 0.54),
        maxW: Math.round(innerW * 0.66),
        fontSize: rawStatLabelFont,
        align: 'left',
      },
      metricLblText,
      1,
      statHeaderH
    );

    const progressMeter: LayoutProgressMeter = {
      x: innerX,
      y: barY,
      w: innerW,
      h: barH,
      r: Math.round(barH / 2),
      percent: pct,
      labelText: metricLblText,
      labelPos: statLabelPos,
      percentPos: {
        x: innerX + innerW,
        y: bodyY + Math.round(statHeaderH * 0.5),
        maxW: Math.round(innerW * 0.32),
        fontSize: pctFont,
        align: 'right',
        fittedText: `${pct}%`,
        fittedLines: [`${pct}%`],
      },
      revealAtSec: sceneStart,
    };

    const subSlots = rawSlots.slice(0, 2);
    const remTop = barY + barH + Math.max(16, Math.round(10 * scaleUnit));
    const availRemH = y + h - padY - remTop;
    if (subSlots.length > 0) {
      const remH = Math.max(54, availRemH);
      const gapW = Math.max(14, Math.round(6 * scaleUnit));
      const chipW = Math.floor((innerW - gapW * (subSlots.length - 1)) / subSlots.length);
      const rawChipFont = clamp(
        Math.round(Math.max(24, Math.min(remH * 0.42, 22 * scaleUnit))),
        24,
        70
      );

      subSlots.forEach((slot, idx) => {
        const cxCard = innerX + idx * (chipW + gapW);
        const isLarge = slotWantsLargeMedia(slot);
        const mediaH = Math.max(48, remH);
        const mediaW = isLarge
          ? clamp(Math.round(mediaH * 1.15), mediaH, Math.round(chipW * 0.44))
          : clamp(mediaH, 48, Math.round(chipW * 0.40));
        const cardRect = {
          x: cxCard,
          y: remTop,
          w: mediaW,
          h: mediaH,
          r: clamp(Math.round(Math.min(mediaW, mediaH) * 0.18), 14, 30),
        };
        const iconCx = Math.round(cxCard + mediaW / 2);
        const cyCard = Math.round(remTop + mediaH / 2);
        const chipIconSize = clamp(Math.round(Math.min(mediaW, mediaH) * 0.88), 44, 380);
        const textX = cxCard + mediaW + Math.max(14, Math.round(9 * scaleUnit));
        computedSlots.push({
          slotIndex: idx,
          slot,
          cardRect,
          iconPos: {
            cx: iconCx,
            cy: cyCard,
            sizePx: chipIconSize,
            widthPx: isLarge ? mediaW : chipIconSize,
            heightPx: isLarge ? mediaH : chipIconSize,
          },
          iconId: sanitizeExplainerIconId(slot.iconId || 'chart_growth'),
          mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
          labelPos: finalizeTextSpec(
            {
              x: textX,
              y: cyCard,
              maxW: Math.max(96, cxCard + chipW - textX - 2),
              fontSize: clamp(Math.round(rawChipFont * slotScale(slot)), 24, 72),
              align: 'left',
            },
            slot.label,
            2,
            Math.max(26, remH)
          ),
          revealAtSec: Number(slot.revealAtSec ?? sceneStart),
        });
      });
    }

    return {
      boxRect,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
      progressMeter,
    };
  }

  // ---------------------------------------------------------------------------
  // 7. Q&A CALLOUT TEMPLATE (Full Visual Answer Cards + Big Outside Labels)
  // ---------------------------------------------------------------------------
  const qaHasLarge = rawSlots.slice(0, 2).some((s) => slotWantsLargeMedia(s));
  const ansCount = Math.max(1, Math.min(2, slotsCount));

  if (qaHasLarge && ansCount === 2 && bodyH >= 240) {
    qaDividerY = dividerY;
    const gapW = Math.max(18, Math.round(10 * scaleUnit));
    const colW = Math.max(120, Math.floor((innerW - gapW) / 2));
    const hasAnySub = rawSlots.slice(0, 2).some((s) => Boolean(s.sublabel && s.sublabel.trim()));
    const textGap = Math.max(12, Math.round(7 * scaleUnit));
    const reserveTextH = hasAnySub ? Math.max(92, Math.round(bodyH * 0.34)) : Math.max(78, Math.round(bodyH * 0.28));
    const cardH = clamp(
      Math.round(Math.min(bodyH - textGap - reserveTextH, colW * 1.24)),
      88,
      Math.round(bodyH * 0.66)
    );
    const cardY = bodyY + Math.max(0, Math.round((bodyH - (cardH + textGap + reserveTextH)) * 0.35));
    const rawAnsFont = clamp(Math.round(Math.max(26, Math.min(colW * 0.20, 23 * scaleUnit))), 26, 76);
    const rawAnsSubFont = clamp(Math.round(Math.max(19, Math.min(colW * 0.14, 15.5 * scaleUnit))), 19, 46);

    rawSlots.slice(0, 2).forEach((slot, idx) => {
      const cxCard = innerX + idx * (colW + gapW);
      const centerColX = Math.round(cxCard + colW / 2);
      const isLarge = slotWantsLargeMedia(slot);
      const hasSub = Boolean(slot.sublabel && slot.sublabel.trim());
      const cardRect = {
        x: cxCard,
        y: cardY,
        w: colW,
        h: cardH,
        r: clamp(Math.round(Math.min(colW, cardH) * 0.12), 16, 34),
      };
      const iconSize = clamp(Math.round(Math.min(colW, cardH) * 0.88), 54, 460);
      const iconCy = Math.round(cardY + cardH / 2);
      const textZoneTop = cardY + cardH + textGap;
      const textZoneH = Math.max(54, bodyY + bodyH - textZoneTop);
      const labelMaxH = hasSub ? Math.round(textZoneH * 0.64) : textZoneH;
      const labelCy = hasSub
        ? Math.round(textZoneTop + labelMaxH * 0.5)
        : Math.round(textZoneTop + Math.min(textZoneH * 0.48, rawAnsFont * 1.45));
      const subMaxH = hasSub ? Math.max(24, Math.round(textZoneH * 0.30)) : 0;
      const subCy = Math.round(textZoneTop + labelMaxH + subMaxH * 0.5);
      const outsideW = Math.max(100, Math.round(colW + gapW * 0.38));

      computedSlots.push({
        slotIndex: idx,
        slot,
        cardRect,
        iconPos: {
          cx: centerColX,
          cy: iconCy,
          sizePx: iconSize,
          widthPx: isLarge ? colW : iconSize,
          heightPx: isLarge ? cardH : iconSize,
        },
        iconId: sanitizeExplainerIconId(
          slot.iconId || (idx === 0 ? 'check_green' : 'lightbulb')
        ),
        mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
        labelPos: finalizeTextSpec(
          {
            x: centerColX,
            y: labelCy,
            maxW: outsideW,
            fontSize: clamp(Math.round(rawAnsFont * slotScale(slot)), 26, 80),
            align: 'center',
          },
          slot.label,
          hasSub ? 2 : 3,
          labelMaxH
        ),
        sublabelPos: hasSub
          ? finalizeTextSpec(
              {
                x: centerColX,
                y: subCy,
                maxW: outsideW,
                fontSize: rawAnsSubFont,
                align: 'center',
              },
              slot.sublabel!,
              1,
              subMaxH
            )
          : undefined,
        revealAtSec: Number(slot.revealAtSec ?? sceneStart),
      });
    });

    return {
      boxRect,
      headerIcon,
      titleSpec,
      subtitleSpec,
      dividerY,
      accentBarRect,
      slots: computedSlots,
      connectors,
      qaDividerY,
    };
  }

  const gapY = Math.max(14, Math.round(8 * scaleUnit));
  const ansH = Math.max(66, Math.floor((bodyH - gapY * (ansCount - 1)) / ansCount));
  const rawAnsFont = clamp(
    Math.round(Math.max(26, Math.min(ansH * 0.38, 24 * scaleUnit, titleSpec.fontSize * 0.86))),
    26,
    80
  );
  const rawAnsSubFont = clamp(
    Math.round(Math.max(19, Math.min(ansH * 0.25, 16 * scaleUnit))),
    19,
    46
  );

  qaDividerY = dividerY;
  rawSlots.slice(0, 2).forEach((slot, idx) => {
    const ry = bodyY + idx * (ansH + gapY);
    const isLarge = slotWantsLargeMedia(slot);
    const mediaH = Math.max(54, ansH);
    const mediaW = isLarge
      ? clamp(Math.round(mediaH * 1.18), mediaH, Math.round(innerW * 0.42))
      : clamp(mediaH, 54, Math.round(innerW * 0.38));
    const cardRect = {
      x: innerX,
      y: ry,
      w: mediaW,
      h: mediaH,
      r: clamp(Math.round(Math.min(mediaW, mediaH) * 0.18), 16, 34),
    };
    const iconCx = Math.round(innerX + mediaW / 2);
    const iconCy = Math.round(ry + mediaH / 2);
    const ansIconSize = clamp(Math.round(Math.min(mediaW, mediaH) * 0.88), 48, 440);
    const textX = innerX + mediaW + Math.max(18, Math.round(12 * scaleUnit));
    const textMaxW = Math.max(110, innerX + innerW - textX - 2);
    const hasSub = Boolean(slot.sublabel && slot.sublabel.trim());

    computedSlots.push({
      slotIndex: idx,
      slot,
      cardRect,
      iconPos: {
        cx: iconCx,
        cy: iconCy,
        sizePx: ansIconSize,
        widthPx: isLarge ? mediaW : ansIconSize,
        heightPx: isLarge ? mediaH : ansIconSize,
      },
      iconId: sanitizeExplainerIconId(
        slot.iconId || (idx === 0 ? 'check_green' : 'lightbulb')
      ),
      mediaFrame: buildFullCardMediaFrame(slot, cardRect, isLarge),
      labelPos: finalizeTextSpec(
        {
          x: textX,
          y: hasSub ? Math.round(ry + ansH * 0.34) : iconCy,
          maxW: textMaxW,
          fontSize: clamp(Math.round(rawAnsFont * slotScale(slot)), 24, 82),
          align: 'left',
        },
        slot.label,
        2,
        Math.round(ansH * (hasSub ? 0.56 : 0.92))
      ),
      sublabelPos: hasSub
        ? finalizeTextSpec(
            {
              x: textX,
              y: Math.round(ry + ansH * 0.77),
              maxW: textMaxW,
              fontSize: rawAnsSubFont,
              align: 'left',
            },
            slot.sublabel!,
            1,
            Math.round(ansH * 0.32)
          )
        : undefined,
      revealAtSec: Number(slot.revealAtSec ?? sceneStart),
    });
  });

  return {
    boxRect,
    headerIcon,
    titleSpec,
    subtitleSpec,
    dividerY,
    accentBarRect,
    slots: computedSlots,
    connectors,
    qaDividerY,
  };
}

export function getSampleExplainerPlan(
  aspectRatio: ExplainerAspectRatio = '9:16',
  words: Array<{ word: string; start: number; end: number }> = []
): MotionExplainerPlan {
  const clean = words.filter((w) => (w.word || '').trim().length > 0);
  const baseDur = clean.length > 0 ? Math.max(3, clean[clean.length - 1].end) : 6;
  const s1End = Number(Math.min(baseDur, 4.5).toFixed(2));

  if (clean.length > 0) {
    const titleChunk = clean.slice(0, Math.min(4, clean.length));
    const title = titleChunk.map((w) => w.word).join(' ').trim();
    const rest = clean.slice(titleChunk.length);
    const subCount = Math.min(3, Math.max(1, Math.floor(rest.length / 3)));
    const perSlot = Math.max(1, Math.ceil(rest.length / Math.max(1, subCount)));
    const slots: MotionExplainerSlot[] = [];

    for (let s = 0; s < subCount; s++) {
      const part = rest.slice(s * perSlot, (s + 1) * perSlot);
      if (part.length === 0) continue;
      const label = part.map((w) => w.word).join(' ').trim();
      slots.push({
        id: `sample_s${s + 1}`,
        label,
        iconId: `num_${Math.min(10, s + 1)}`,
        revealAtSec: Number((part[0]?.start || s * 0.5).toFixed(2)),
      });
    }

    if (slots.length === 0) {
      slots.push({
        id: 'sample_s1',
        label: title,
        iconId: 'num_1',
        revealAtSec: 0.15,
      });
    }

    return {
      aspectRatio,
      themeName: 'Motion Explainer',
      summary: title,
      generatedAt: Date.now(),
      scenes: [
        {
          id: 'sample_scene_1',
          template: 'numbered_list',
          title,
          start: 0,
          end: s1End,
          shotMode: 'presenter_pip',
          pipCorner: aspectRatio === '16:9' ? 'bottom_right' : 'top_center',
          paletteId: 'cyber_teal',
          slots,
        },
      ],
    };
  }

  return {
    aspectRatio,
    themeName: 'Motion Explainer',
    summary: 'Script Visual Explainer',
    generatedAt: Date.now(),
    scenes: [
      {
        id: 'sample_scene_1',
        template: 'numbered_list',
        title: 'স্ক্রিপ্ট প্রিভিউ',
        start: 0,
        end: s1End,
        shotMode: 'presenter_pip',
        pipCorner: aspectRatio === '16:9' ? 'bottom_right' : 'top_center',
        paletteId: 'cyber_teal',
        slots: [
          {
            id: 'sample_s1',
            label: 'স্ক্রিপ্ট টেক্সট',
            iconId: 'num_1',
            revealAtSec: 0.15,
          },
        ],
      },
    ],
  };
}

export function resolveExplainerDirectorConfig(
  cfg?: Partial<MotionExplainerAutoDirectorConfig> | null,
  useGreenScreen?: boolean
): MotionExplainerAutoDirectorConfig {
  const base = DEFAULT_MOTION_EXPLAINER_DIRECTOR;
  return {
    enabled: typeof cfg?.enabled === 'boolean' ? cfg.enabled : base.enabled,
    videoPipeline:
      cfg?.videoPipeline === 'green_screen' || cfg?.videoPipeline === 'normal'
        ? cfg.videoPipeline
        : useGreenScreen
        ? 'green_screen'
        : base.videoPipeline,
    autoCameraShots:
      typeof cfg?.autoCameraShots === 'boolean' ? cfg.autoCameraShots : base.autoCameraShots,
    autoFullScreenTakeover:
      typeof cfg?.autoFullScreenTakeover === 'boolean'
        ? cfg.autoFullScreenTakeover
        : base.autoFullScreenTakeover,
    autoPresenterPip:
      typeof cfg?.autoPresenterPip === 'boolean' ? cfg.autoPresenterPip : base.autoPresenterPip,
    autoDynamicColors:
      typeof cfg?.autoDynamicColors === 'boolean' ? cfg.autoDynamicColors : base.autoDynamicColors,
    autoKineticZoom:
      typeof cfg?.autoKineticZoom === 'boolean' ? cfg.autoKineticZoom : base.autoKineticZoom,
    selectiveMixMode:
      typeof cfg?.selectiveMixMode === 'boolean'
        ? cfg.selectiveMixMode
        : Boolean(base.selectiveMixMode),
    use3dLayouts:
      typeof cfg?.use3dLayouts === 'boolean'
        ? cfg.use3dLayouts
        : Boolean(base.use3dLayouts),
    audioOnly:
      typeof cfg?.audioOnly === 'boolean'
        ? cfg.audioOnly
        : Boolean(base.audioOnly),
    lockStaticPresenter:
      typeof cfg?.lockStaticPresenter === 'boolean'
        ? cfg.lockStaticPresenter
        : Boolean(base.lockStaticPresenter),
    claudeCodedMotion:
      typeof cfg?.claudeCodedMotion === 'boolean'
        ? cfg.claudeCodedMotion
        : Boolean(base.claudeCodedMotion ?? true),
  };
}

export const EXPLAINER_GEMINI_CREDITS = 3.0;
export const EXPLAINER_GEMINI_COST_CREDITS = 0.5;
export const CREDITS_PER_USD = 122;
export const CLAUDE_SONNET_PROFIT_MARGIN = 0.30;

export function estimateMotionExplainerPlanRate(
  wordCount: number,
  isClaudeMotionGraphics: boolean
): number {
  if (!isClaudeMotionGraphics) return EXPLAINER_GEMINI_CREDITS;
  const safeWords = Math.max(10, Math.round(Number(wordCount) || 0));
  const estInTokens = 3800 + safeWords * 14;
  const estOutTokens = Math.min(14000, Math.max(3000, safeWords * 42));
  const estCostUsd = (estInTokens * 3.0 + estOutTokens * 15.0) / 1_000_000;
  const estCostCredits = estCostUsd * CREDITS_PER_USD;
  return Math.max(
    6.0,
    Math.round(estCostCredits * (1 + CLAUDE_SONNET_PROFIT_MARGIN) * 100) / 100
  );
}

export function getPipFrameSizeForCanvas(
  canvasW: number,
  canvasH: number,
  useGreenScreen = false
): { w: number; h: number; r: number } {
  const aspect = inferAspectRatioFromDimensions(canvasW, canvasH);
  if (useGreenScreen) {
    if (aspect === '16:9') {
      const w = Math.max(220, Math.round((canvasW * 0.28) / 2) * 2);
      const h = Math.max(200, Math.round((canvasH * 0.48) / 2) * 2);
      return { w, h, r: 0 };
    }
    if (aspect === '1:1') {
      const w = Math.max(180, Math.round((canvasW * 0.36) / 2) * 2);
      const h = Math.max(180, Math.round((canvasH * 0.38) / 2) * 2);
      return { w, h, r: 0 };
    }
    if (aspect === '4:5') {
      const w = Math.max(180, Math.round((canvasW * 0.36) / 2) * 2);
      const h = Math.max(190, Math.round((canvasH * 0.35) / 2) * 2);
      return { w, h, r: 0 };
    }
    const w = Math.max(180, Math.round((canvasW * 0.38) / 2) * 2);
    const h = Math.max(200, Math.round((canvasH * 0.32) / 2) * 2);
    return { w, h, r: 0 };
  }
  if (aspect === '16:9') {
    const w = Math.max(140, Math.round((canvasW * 0.21) / 2) * 2);
    const h = Math.max(140, Math.round((canvasW * 0.21) / 2) * 2);
    return { w, h, r: Math.round(Math.min(w, h) * 0.44) };
  }
  if (aspect === '1:1') {
    const w = Math.max(120, Math.round((canvasW * 0.24) / 2) * 2);
    const h = Math.max(120, Math.round((canvasW * 0.24) / 2) * 2);
    return { w, h, r: Math.round(Math.min(w, h) * 0.44) };
  }
  if (aspect === '4:5') {
    const w = Math.max(126, Math.round((canvasW * 0.25) / 2) * 2);
    const h = Math.max(126, Math.round((canvasW * 0.25) / 2) * 2);
    return { w, h, r: Math.round(Math.min(w, h) * 0.44) };
  }
  // 9:16 portrait — tight circular/squircle Headshot-only badge
  const w = Math.max(130, Math.round((canvasW * 0.28) / 2) * 2);
  const h = Math.max(130, Math.round((canvasW * 0.28) / 2) * 2);
  return { w, h, r: Math.round(Math.min(w, h) * 0.44) };
}

export function computePipRectForCorner(
  corner: MotionExplainerPipCorner,
  canvasW: number,
  canvasH: number,
  useGreenScreen = false
): BoxPixelRect {
  const aspect = inferAspectRatioFromDimensions(canvasW, canvasH);
  const { w, h, r } = getPipFrameSizeForCanvas(canvasW, canvasH, useGreenScreen);
  const padX = Math.round(canvasW * (aspect === '16:9' ? 0.025 : 0.03));
  const padY = Math.round(canvasH * (useGreenScreen ? 0.02 : 0.04));

  let x = Math.round((canvasW - w) / 2);
  let y = padY;

  switch (corner) {
    case 'top_left':
      x = padX;
      y = padY;
      break;
    case 'top_right':
      x = canvasW - w - padX;
      y = padY;
      break;
    case 'middle_left':
      x = padX;
      y = Math.round((canvasH - h) / 2);
      break;
    case 'middle_right':
      x = canvasW - w - padX;
      y = Math.round((canvasH - h) / 2);
      break;
    case 'bottom_center':
      x = Math.round((canvasW - w) / 2);
      y = useGreenScreen ? canvasH - h : canvasH - h - padY;
      break;
    case 'bottom_left':
      x = padX;
      y = useGreenScreen ? canvasH - h : canvasH - h - padY;
      break;
    case 'bottom_right':
      x = canvasW - w - padX;
      y = useGreenScreen ? canvasH - h : canvasH - h - padY;
      break;
    case 'top_center':
    default:
      x = Math.round((canvasW - w) / 2);
      y = padY;
      break;
  }

  return { x, y, w, h, r };
}

function resolveNonOverlappingPipBox(
  pipRect: BoxPixelRect,
  pipCorner: MotionExplainerPipCorner,
  aspect: ExplainerAspectRatio,
  canvasW: number,
  canvasH: number
): MotionExplainerBox {
  const safeW = Math.max(100, canvasW);
  const safeH = Math.max(100, canvasH);
  const marginX = Math.round(safeW * 0.035);
  const marginY = Math.round(safeH * 0.045);
  const gapPx = Math.max(24, Math.round(Math.min(safeW, safeH) * 0.026));

  type Cand = { x: number; y: number; w: number; h: number };
  const candidates: Cand[] = [];

  // Below PiP
  const belowY = pipRect.y + pipRect.h + gapPx;
  if (safeH - marginY - belowY >= safeH * 0.36) {
    candidates.push({
      x: marginX,
      y: belowY,
      w: safeW - marginX * 2,
      h: safeH - marginY - belowY,
    });
  }

  // Above PiP
  const aboveH = pipRect.y - gapPx - marginY;
  if (aboveH >= safeH * 0.36) {
    candidates.push({
      x: marginX,
      y: marginY,
      w: safeW - marginX * 2,
      h: aboveH,
    });
  }

  // Right of PiP (when PiP is on left or middle_left)
  const rightX = pipRect.x + pipRect.w + gapPx;
  if (safeW - marginX - rightX >= safeW * 0.44) {
    candidates.push({
      x: rightX,
      y: marginY,
      w: safeW - marginX - rightX,
      h: safeH - marginY * 2,
    });
  }

  // Left of PiP (when PiP is on right or middle_right)
  const leftW = pipRect.x - gapPx - marginX;
  if (leftW >= safeW * 0.44) {
    candidates.push({
      x: marginX,
      y: marginY,
      w: leftW,
      h: safeH - marginY * 2,
    });
  }

  let best: Cand | undefined;
  if (aspect === '16:9' && pipCorner !== 'top_center' && pipCorner !== 'bottom_center') {
    // On landscape 16:9, side-by-side split gives tallest diagram space cleanly
    best =
      candidates.find((c) => c.w < safeW * 0.78) ||
      candidates[0];
  } else if (pipCorner === 'middle_left' || pipCorner === 'middle_right') {
    best =
      candidates.find((c) => c.w < safeW * 0.78) ||
      candidates[0];
  } else {
    // Pick candidate with maximum area that strictly clears PiP
    candidates.sort((a, b) => b.w * b.h - a.w * a.h);
    best = candidates[0];
  }

  if (!best) {
    best = {
      x: marginX,
      y: marginY,
      w: Math.round(safeW * 0.56),
      h: Math.round(safeH * 0.62),
    };
  }

  const xPct = clamp(Math.round((best.x / safeW) * 1000) / 10, 2, 70);
  const yPct = clamp(Math.round((best.y / safeH) * 1000) / 10, 2, 76);
  const wPct = clamp(Math.round((best.w / safeW) * 1000) / 10, 28, 98 - xPct);
  const hPct = clamp(Math.round((best.h / safeH) * 1000) / 10, 24, 98 - yPct);

  return { xPct, yPct, wPct, hPct };
}

export interface ResolvedSceneDirectorFrame {
  shotMode: MotionExplainerShotMode;
  pipCorner: MotionExplainerPipCorner;
  presenterZoom: number;
  box: MotionExplainerBox;
  pipRect: BoxPixelRect | null;
  hidePresenter: boolean;
  isFullCanvasBackdrop: boolean;
}

export function resolveSceneShotMode(
  scene: MotionExplainerScene,
  director: MotionExplainerAutoDirectorConfig
): MotionExplainerShotMode {
  if (!director.enabled || director.lockStaticPresenter) return 'presenter_full';

  const rawMode: MotionExplainerShotMode = scene.shotMode || 'presenter_full';
  if (rawMode === 'fullscreen_graphics') {
    if (director.autoFullScreenTakeover) return 'fullscreen_graphics';
    if (director.autoPresenterPip) return 'presenter_pip';
    return 'presenter_full';
  }
  if (rawMode === 'presenter_pip') {
    if (director.autoPresenterPip) return 'presenter_pip';
    if (director.autoFullScreenTakeover) return 'fullscreen_graphics';
    return 'presenter_full';
  }
  if (rawMode === 'presenter_closeup') {
    return director.autoCameraShots ? 'presenter_closeup' : 'presenter_full';
  }
  if (rawMode === 'presenter_half') {
    return director.autoCameraShots ? 'presenter_half' : 'presenter_full';
  }
  return 'presenter_full';
}

export function resolveSceneDirectorFrame(params: {
  scene: MotionExplainerScene;
  fallbackBox?: MotionExplainerBox;
  director?: Partial<MotionExplainerAutoDirectorConfig> | null;
  useGreenScreen?: boolean;
  behindPresenter?: boolean;
  canvasW: number;
  canvasH: number;
}): ResolvedSceneDirectorFrame {
  const { scene, fallbackBox, useGreenScreen, behindPresenter, canvasW, canvasH } = params;
  const director = resolveExplainerDirectorConfig(params.director, useGreenScreen);
  const aspect = inferAspectRatioFromDimensions(canvasW, canvasH);
  const defBox = fallbackBox || getDefaultExplainerBoxForAspect(aspect);

  if (director.audioOnly) {
    return {
      shotMode: 'fullscreen_graphics',
      pipCorner: aspect === '16:9' ? 'bottom_right' : 'top_center',
      presenterZoom: 1.0,
      box:
        aspect === '16:9'
          ? { xPct: 4, yPct: 5, wPct: 92, hPct: 90 }
          : { xPct: 4, yPct: 4, wPct: 92, hPct: 92 },
      pipRect: null,
      hidePresenter: true,
      isFullCanvasBackdrop: true,
    };
  }

  if (!director.enabled) {
    return {
      shotMode: 'presenter_full',
      pipCorner: aspect === '16:9' ? 'bottom_right' : 'top_center',
      presenterZoom: 1.0,
      box: defBox,
      pipRect: null,
      hidePresenter: false,
      isFullCanvasBackdrop: false,
    };
  }

  const sceneHasLargeMedia =
    scene.sceneKind !== 'kinetic_caption' &&
    (scene.template === 'image_showcase' ||
      (Array.isArray(scene.slots) &&
        scene.slots.some((s) => s.recommendedMediaSize === 'large')));

  const rawShotMode = resolveSceneShotMode(scene, director);
  let shotMode: MotionExplainerShotMode = director.lockStaticPresenter
    ? 'presenter_full'
    : scene.sceneKind === 'kinetic_caption' &&
      (rawShotMode === 'fullscreen_graphics' || rawShotMode === 'presenter_pip')
    ? director.autoCameraShots
      ? useGreenScreen
        ? 'presenter_half'
        : 'presenter_closeup'
      : 'presenter_full'
    : rawShotMode;
  if (!director.lockStaticPresenter && (useGreenScreen || sceneHasLargeMedia) && shotMode === 'presenter_closeup') {
    shotMode = director.autoPresenterPip
      ? 'presenter_pip'
      : director.autoCameraShots
      ? 'presenter_half'
      : 'presenter_full';
  }
  let pipCorner: MotionExplainerPipCorner =
    scene.pipCorner || (aspect === '16:9' ? 'bottom_right' : 'top_center');
  if (aspect === '16:9' && (pipCorner === 'top_center' || pipCorner === 'bottom_center') && !scene.pipCorner) {
    pipCorner = 'bottom_right';
  }

  if (shotMode === 'fullscreen_graphics') {
    return {
      shotMode,
      pipCorner,
      presenterZoom: 1.0,
      box:
        aspect === '16:9'
          ? { xPct: 4, yPct: 5, wPct: 92, hPct: 90 }
          : { xPct: 4, yPct: 4, wPct: 92, hPct: 92 },
      pipRect: null,
      hidePresenter: true,
      isFullCanvasBackdrop: true,
    };
  }

  if (shotMode === 'presenter_pip') {
    const pipRect = computePipRectForCorner(pipCorner, canvasW, canvasH, Boolean(useGreenScreen));
    const pipBox = resolveNonOverlappingPipBox(pipRect, pipCorner, aspect, canvasW, canvasH);

    return {
      shotMode,
      pipCorner,
      presenterZoom: useGreenScreen ? 1.0 : 0.4,
      box: pipBox,
      pipRect,
      hidePresenter: false,
      isFullCanvasBackdrop: true,
    };
  }

  if (shotMode === 'presenter_half') {
    // Strictly never zoom IN on Green Screen presenter (prevents cropping to chest only)
    const halfZoom = useGreenScreen
      ? 1.0
      : director.autoKineticZoom
      ? clamp(Number(scene.presenterZoom ?? 1.2), 1.12, 1.3)
      : 1.12;
    const halfBox: MotionExplainerBox =
      aspect === '16:9'
        ? { xPct: 4, yPct: 8, wPct: sceneHasLargeMedia ? 58 : 54, hPct: 84 }
        : aspect === '1:1'
        ? { xPct: 5, yPct: sceneHasLargeMedia ? 40 : 46, wPct: 90, hPct: sceneHasLargeMedia ? 55 : 49 }
        : aspect === '4:5'
        ? { xPct: 5, yPct: sceneHasLargeMedia ? 40 : 44, wPct: 90, hPct: sceneHasLargeMedia ? 55 : 51 }
        : { xPct: 5, yPct: sceneHasLargeMedia ? 40 : 46, wPct: 90, hPct: sceneHasLargeMedia ? 55 : 49 };

    return {
      shotMode,
      pipCorner,
      presenterZoom: halfZoom,
      box: director.autoCameraShots ? halfBox : defBox,
      pipRect: null,
      hidePresenter: false,
      isFullCanvasBackdrop: false,
    };
  }

  if (shotMode === 'presenter_closeup') {
    const zoomAmt = useGreenScreen
      ? 1.0
      : director.autoKineticZoom
      ? clamp(Number(scene.presenterZoom ?? 1.28), 1.15, 1.38)
      : 1.0;
    const closeBox: MotionExplainerBox =
      aspect === '16:9'
        ? { xPct: 4, yPct: 54, wPct: 52, hPct: 40 }
        : aspect === '1:1'
        ? { xPct: 6, yPct: 60, wPct: 88, hPct: 34 }
        : aspect === '4:5'
        ? { xPct: 6, yPct: 59, wPct: 88, hPct: 35 }
        : { xPct: 6, yPct: 60, wPct: 88, hPct: 34 };

    return {
      shotMode,
      pipCorner,
      presenterZoom: zoomAmt,
      box: director.autoCameraShots ? closeBox : defBox,
      pipRect: null,
      hidePresenter: false,
      isFullCanvasBackdrop: false,
    };
  }

  // presenter_full
  let fullBox = defBox;
  if (director.autoCameraShots) {
    if (behindPresenter && useGreenScreen) {
      fullBox =
        aspect === '16:9'
          ? { xPct: 4, yPct: 10, wPct: sceneHasLargeMedia ? 58 : 54, hPct: 82 }
          : aspect === '1:1'
          ? { xPct: 6, yPct: 8, wPct: 88, hPct: sceneHasLargeMedia ? 54 : 50 }
          : aspect === '4:5'
          ? { xPct: 6, yPct: 9, wPct: 88, hPct: sceneHasLargeMedia ? 53 : 49 }
          : { xPct: 6, yPct: 10, wPct: 88, hPct: sceneHasLargeMedia ? 52 : 48 };
    } else {
      fullBox =
        aspect === '16:9'
          ? { xPct: 4, yPct: 10, wPct: sceneHasLargeMedia ? 56 : 48, hPct: 80 }
          : aspect === '1:1'
          ? { xPct: 6, yPct: sceneHasLargeMedia ? 46 : 56, wPct: 88, hPct: sceneHasLargeMedia ? 48 : 38 }
          : aspect === '4:5'
          ? { xPct: 6, yPct: sceneHasLargeMedia ? 44 : 54, wPct: 88, hPct: sceneHasLargeMedia ? 50 : 40 }
          : { xPct: 6, yPct: sceneHasLargeMedia ? 46 : 56, wPct: 88, hPct: sceneHasLargeMedia ? 48 : 38 };
    }
  }

  return {
    shotMode: 'presenter_full',
    pipCorner,
    presenterZoom: 1.0,
    box: fullBox,
    pipRect: null,
    hidePresenter: false,
    isFullCanvasBackdrop: false,
  };
}

export interface ResolvedSceneVisualColors {
  bg1: string;
  bg2: string;
  cardBg: string;
  subCardBg: string;
  border: string;
  titleColor: string;
  bodyColor: string;
  subTextColor: string;
  accentColor: string;
  importantColor: string;
  outlineColor: string;
  outlineWidth: number;
  glowColor: string;
  glowStrength: number;
  enterAnim: MotionExplainerEnterAnim;
  iconMotion: MotionExplainerIconMotion;
  isLightPaper: boolean;
  isTransparent: boolean;
}

function getRelativeLuminance(hex?: string): number | null {
  const clean = String(hex || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ensureReadableHexColor(
  cand: string | undefined,
  fallback: string,
  onLightSurface: boolean
): string {
  const clean = String(cand || '').trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  const lum = getRelativeLuminance(clean);
  if (lum === null) return fallback;
  // Never allow super-light text on paper cream OR super-dark text on dark glass
  if (onLightSurface && lum > 0.62) return fallback;
  if (!onLightSurface && lum < 0.28) return fallback;
  return clean;
}

const DEFAULT_ENTER_ANIMS: MotionExplainerEnterAnim[] = [
  'kinetic_pop',
  'slide_up',
  'draw_sweep',
  'elastic_bounce',
  'slide_left',
  'split_unfold',
  'zoom_blur',
  'type_reveal',
];

const DEFAULT_ICON_MOTIONS: MotionExplainerIconMotion[] = [
  'pop_bounce',
  'float_drift',
  'pulse_glow',
  'slide_in',
  'spin_settle',
  'draw_wipe',
];

export function resolveSceneVisualPalette(
  scene: MotionExplainerScene,
  sceneIdx: number,
  themeId: MotionExplainerTheme | undefined,
  director: MotionExplainerAutoDirectorConfig
): ResolvedSceneVisualColors {
  const theme =
    MOTION_EXPLAINER_THEMES.find((t) => t.id === (themeId || 'glass_dark')) ||
    MOTION_EXPLAINER_THEMES[0];

  const enterAnim =
    scene.enterAnim || DEFAULT_ENTER_ANIMS[sceneIdx % DEFAULT_ENTER_ANIMS.length];
  const iconMotion =
    scene.iconMotion || DEFAULT_ICON_MOTIONS[sceneIdx % DEFAULT_ICON_MOTIONS.length];

  const isTransparent = themeId === 'transparent' || theme.id === 'transparent';

  if (isTransparent) {
    const rawOutline = String(scene.outlineColor || '').trim();
    const outlineColor = /^#[0-9a-fA-F]{6}$/.test(rawOutline) ? rawOutline : '#05070d';
    const rawGlow = String(scene.glowColor || '').trim();
    const glowColor = /^#[0-9a-fA-F]{6}$/.test(rawGlow) ? rawGlow : theme.accentColor;

    return {
      bg1: 'transparent',
      bg2: 'transparent',
      cardBg: 'transparent',
      subCardBg: 'transparent',
      border: 'transparent',
      titleColor: ensureReadableHexColor(scene.titleColor, '#ffffff', false),
      bodyColor: ensureReadableHexColor(scene.bodyColor, '#f1f5f9', false),
      subTextColor: '#94a3b8',
      accentColor: scene.accentColor && /^#[0-9a-fA-F]{6}$/.test(scene.accentColor) ? scene.accentColor : theme.accentColor,
      importantColor: ensureReadableHexColor(scene.importantColor, '#ffe600', false),
      outlineColor,
      outlineWidth: clamp(Number(scene.outlineWidth ?? 2.4), 1.2, 5),
      glowColor,
      glowStrength: clamp(Number(scene.glowStrength ?? 10), 0, 18),
      enterAnim,
      iconMotion,
      isLightPaper: false,
      isTransparent: true,
    };
  }

  if (director.enabled && director.autoDynamicColors) {
    const pal =
      MOTION_EXPLAINER_DYNAMIC_PALETTES.find((p) => p.id === scene.paletteId) ||
      MOTION_EXPLAINER_DYNAMIC_PALETTES[sceneIdx % MOTION_EXPLAINER_DYNAMIC_PALETTES.length];
    const isLightPaper = Boolean(pal.isLightPaper);
    const accentColor = scene.accentColor && /^#[0-9a-fA-F]{6}$/.test(scene.accentColor)
      ? scene.accentColor
      : pal.accentColor;
    const rawOutline = String(scene.outlineColor || '').trim();
    const outlineDisabled = rawOutline.toLowerCase() === 'none' || scene.outlineWidth === 0 || isLightPaper;
    const outlineColor = outlineDisabled
      ? 'none'
      : /^#[0-9a-fA-F]{6}$/.test(rawOutline)
      ? rawOutline
      : '#05070d';
    const outlineWidth = outlineDisabled
      ? 0
      : clamp(Number(scene.outlineWidth ?? 1.8), 0, 6);

    const rawGlow = String(scene.glowColor || '').trim();
    const glowDisabled = rawGlow.toLowerCase() === 'none' || scene.glowStrength === 0 || isLightPaper;
    const glowColor = glowDisabled
      ? 'none'
      : /^#[0-9a-fA-F]{6}$/.test(rawGlow)
      ? rawGlow
      : accentColor;
    const glowStrength = glowDisabled
      ? 0
      : clamp(Number(scene.glowStrength ?? 8), 0, 18);

    return {
      bg1: scene.bgColor1 || pal.bg1,
      bg2: scene.bgColor2 || pal.bg2,
      cardBg: scene.cardBgColor || pal.cardBg,
      subCardBg: pal.subCardBg,
      border: scene.borderColor || pal.border,
      titleColor: ensureReadableHexColor(scene.titleColor, pal.titleColor, isLightPaper),
      bodyColor: ensureReadableHexColor(scene.bodyColor, pal.bodyColor, isLightPaper),
      subTextColor: pal.subTextColor,
      accentColor,
      importantColor: ensureReadableHexColor(scene.importantColor, pal.importantColor, isLightPaper),
      outlineColor,
      outlineWidth,
      glowColor,
      glowStrength,
      enterAnim,
      iconMotion,
      isLightPaper,
      isTransparent: false,
    };
  }

  const isLightPaper = theme.id === 'claude_cream';
  const accentColor = scene.accentColor && /^#[0-9a-fA-F]{6}$/.test(scene.accentColor)
    ? scene.accentColor
    : theme.accentColor;
  const rawOutline = String(scene.outlineColor || '').trim();
  const outlineDisabled = rawOutline.toLowerCase() === 'none' || scene.outlineWidth === 0;
  const outlineColor = outlineDisabled
    ? 'none'
    : /^#[0-9a-fA-F]{6}$/.test(rawOutline)
    ? rawOutline
    : '#05070d';
  const outlineWidth = outlineDisabled
    ? 0
    : clamp(Number(scene.outlineWidth ?? 1.8), 0, 6);

  const rawGlow = String(scene.glowColor || '').trim();
  const glowDisabled = rawGlow.toLowerCase() === 'none' || scene.glowStrength === 0;
  const glowColor = glowDisabled
    ? 'none'
    : /^#[0-9a-fA-F]{6}$/.test(rawGlow)
    ? rawGlow
    : accentColor;
  const glowStrength = glowDisabled
    ? 0
    : clamp(Number(scene.glowStrength ?? 6), 0, 18);

  return {
    bg1: '#080e1c',
    bg2: '#101626',
    cardBg: scene.cardBgColor || theme.cardBg,
    subCardBg: '#141d2e',
    border: scene.borderColor || theme.border,
    titleColor: ensureReadableHexColor(scene.titleColor, theme.titleColor, false),
    bodyColor: ensureReadableHexColor(scene.bodyColor, theme.bodyColor, false),
    subTextColor: '#94a3b8',
    accentColor,
    importantColor: ensureReadableHexColor(scene.importantColor, '#ffe600', false),
    outlineColor,
    outlineWidth,
    glowColor,
    glowStrength,
    enterAnim,
    iconMotion,
    isLightPaper: false,
    isTransparent: false,
  };
}

export interface KineticCaptionBeat {
  id: string;
  text: string;
  fittedText: string;
  fittedLines: string[];
  fontSize: number;
  importantWords?: string[];
  isImportant: boolean;
  start: number;
  end: number;
}

export interface ComputedKineticCaptionLayout {
  x: number;
  y: number;
  maxW: number;
  inAnim: MotionExplainerCaptionInAnim;
  outAnim: MotionExplainerCaptionOutAnim;
  importantScale: number;
  beats: KineticCaptionBeat[];
}

export function computeKineticCaptionLayout(
  scene: MotionExplainerScene,
  canvasW: number,
  canvasH: number
): ComputedKineticCaptionLayout {
  const aspect = inferAspectRatioFromDimensions(canvasW, canvasH);
  const zone = scene.captionZone || 'center';
  const defaultYPct =
    zone === 'top_safe'
      ? 22
      : zone === 'upper_mid'
      ? 36
      : zone === 'lower_mid'
      ? 67
      : zone === 'bottom_safe'
      ? 80
      : aspect === '16:9'
      ? 56
      : 51;
  const rawYPct = Number(scene.captionYPercent);
  const yPct = clamp(Number.isFinite(rawYPct) && rawYPct > 0 ? rawYPct : defaultYPct, 18, 84);
  const rawXPct = Number(scene.captionXPercent);
  const xPct = clamp(Number.isFinite(rawXPct) && rawXPct > 0 ? rawXPct : 50, 22, 78);

  const x = Math.round((xPct / 100) * canvasW);
  const y = Math.round((yPct / 100) * canvasH);
  const maxW = Math.round(canvasW * (aspect === '16:9' ? 0.72 : 0.86));

  const startSec = Math.max(0, Number(scene.start) || 0);
  const endSec = Math.max(startSec + 0.4, Number(scene.end) || startSec + 2.2);
  const slots = Array.isArray(scene.slots) ? scene.slots.filter((s) => (s.label || '').trim()) : [];

  const titleScale = clamp(Number(scene.titleScale ?? 1.05) || 1.05, 0.9, 1.35);
  const baseTargetFs = clamp(
    Math.round((aspect === '16:9' ? 68 : 74) * titleScale),
    54,
    108
  );

  const inAnim: MotionExplainerCaptionInAnim = scene.captionInAnim || 'pop_bounce';
  const outAnim: MotionExplainerCaptionOutAnim = scene.captionOutAnim || 'fade';

  const beats: KineticCaptionBeat[] = [];
  if (slots.length >= 2) {
    const sorted = [...slots].sort((a, b) => (a.revealAtSec || startSec) - (b.revealAtSec || startSec));
    for (let i = 0; i < sorted.length; i++) {
      const sl = sorted[i];
      const bStart = i === 0 ? startSec : Math.max(startSec + 0.15, Number(sl.revealAtSec) || startSec + i * 0.7);
      const bEnd = i < sorted.length - 1
        ? Math.max(bStart + 0.35, Number(sorted[i + 1].revealAtSec) || bStart + 0.8)
        : endSec;
      const clampedStart = Math.min(endSec - 0.25, bStart);
      const clampedEnd = Math.min(endSec, Math.max(clampedStart + 0.3, bEnd));
      const wordCount = sl.label.trim().split(/\s+/).length;
      const desiredFs = wordCount <= 2 ? Math.round(baseTargetFs * 1.12) : baseTargetFs;
      const fit = fitExplainerText(sl.label, maxW, desiredFs, 2);
      beats.push({
        id: sl.id || `kbeat_${i}`,
        text: sl.label,
        fittedText: fit.text,
        fittedLines: fit.lines,
        fontSize: fit.fontSize,
        importantWords: sl.importantWords || scene.importantWords,
        isImportant: Boolean(sl.isImportant),
        start: Number(clampedStart.toFixed(2)),
        end: Number(clampedEnd.toFixed(2)),
      });
    }
  } else {
    const phrase = (slots[0]?.label || scene.title || '').trim();
    const wordCount = phrase.split(/\s+/).filter(Boolean).length;
    const desiredFs = wordCount <= 2 ? Math.round(baseTargetFs * 1.16) : baseTargetFs;
    const fit = fitExplainerText(phrase, maxW, desiredFs, 2);
    beats.push({
      id: `${scene.id}_k0`,
      text: phrase,
      fittedText: fit.text,
      fittedLines: fit.lines,
      fontSize: fit.fontSize,
      importantWords: scene.importantWords || slots[0]?.importantWords,
      isImportant: true,
      start: Number(startSec.toFixed(2)),
      end: Number(endSec.toFixed(2)),
    });
  }

  return {
    x,
    y,
    maxW,
    inAnim,
    outAnim,
    importantScale: 1.52,
    beats,
  };
}

function gcdNum(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return Math.max(1, x);
}

export function formatMediaAspectRatio(w: number, h: number): string {
  const safeW = Math.max(1, w);
  const safeH = Math.max(1, h);
  const ratio = safeW / safeH;

  if (Math.abs(ratio - 1) <= 0.07) return '1:1';

  const presets: Array<[number, number]> = [
    [16, 9],
    [9, 16],
    [4, 3],
    [3, 4],
    [3, 2],
    [2, 3],
    [4, 5],
    [5, 4],
    [16, 10],
    [10, 16],
    [21, 9],
    [2, 1],
    [1, 2],
  ];

  let bestLabel: string | null = null;
  let bestErr = Infinity;
  for (const [pw, ph] of presets) {
    const target = pw / ph;
    const err = Math.abs(ratio - target) / target;
    if (err <= 0.055 && err < bestErr) {
      bestErr = err;
      bestLabel = `${pw}:${ph}`;
    }
  }
  if (bestLabel) return bestLabel;

  const rw = Math.max(1, Math.round(safeW / 10));
  const rh = Math.max(1, Math.round(safeH / 10));
  const g = gcdNum(rw, rh);
  const sw = Math.round(rw / g);
  const sh = Math.round(rh / g);
  if (sw <= 24 && sh <= 24) return `${sw}:${sh}`;
  return ratio >= 1 ? `${ratio.toFixed(1)}:1` : `1:${(1 / ratio).toFixed(1)}`;
}

export function buildSlotMediaSpecFromDimensions(params: {
  scene: MotionExplainerScene;
  slot: MotionExplainerSlot;
  rawW: number;
  rawH: number;
  frameRadius?: number;
  isLarge?: boolean;
}): ExplainerMediaUploadSpec {
  const { scene, slot, rawW, rawH, isLarge = false } = params;
  const metaStr = `${slot.customWord || ''} ${slot.label || ''} ${slot.customPngHint || ''}`;

  const snapped = fitToStandardAiMediaSize(rawW, rawH, isLarge);
  let widthPx = snapped.w;
  let heightPx = snapped.h;

  const isTriangle =
    /\b(triangle|triangular|pyramid|cone|funnel|delta)\b|(?:ত্রিভুজ|পিরামিড)/i.test(metaStr);

  const isOval =
    !isTriangle &&
    /\b(oval|ellipse|capsule|pill)\b|(?:ওভাল|ডিম্বাকৃতি)/i.test(metaStr);

  const isRound =
    !isTriangle &&
    !isOval &&
    ((!isLarge && (scene.template === 'timeline' || scene.template === 'hub_spoke')) ||
      /\b(round|circle|circular|avatar|headshot|profile|coin|medal|globe|wheel|ring)\b|(?:রাউন্ড|গোল|বৃত্ত)/i.test(
        metaStr
      ));

  const ratio = widthPx / Math.max(1, heightPx);
  let shape: ExplainerMediaShape;
  if (isTriangle) {
    shape = 'Triangle shape';
  } else if (isOval) {
    shape = 'Oval shape';
  } else if (isRound && Math.abs(ratio - 1) <= 0.16) {
    shape = 'Round shape';
  } else if (Math.abs(ratio - 1) <= 0.08) {
    shape = 'Square shape';
  } else {
    shape = 'Rectangle shape';
  }

  if (
    (shape === 'Square shape' || shape === 'Round shape' || shape === 'Triangle shape') &&
    Math.abs(ratio - 1) <= 0.12
  ) {
    const side = Math.max(48, Math.floor(((widthPx + heightPx) / 2) / 2) * 2);
    widthPx = side;
    heightPx = side;
  }

  const aspectRatio = formatMediaAspectRatio(widthPx, heightPx);
  return {
    widthPx,
    heightPx,
    shape,
    aspectRatio,
    specText: `${widthPx}x${heightPx} px • ${shape} • Aspect Ratio ${aspectRatio}`,
  };
}

export function computeExplainerSlotMediaSpec(params: {
  scene: MotionExplainerScene;
  slotIndex: number;
  aspectRatio: ExplainerAspectRatio;
  box?: MotionExplainerBox;
  director?: Partial<MotionExplainerAutoDirectorConfig> | null;
  useGreenScreen?: boolean;
  behindPresenter?: boolean;
}): ExplainerMediaUploadSpec {
  const { scene, slotIndex, aspectRatio, box, director, useGreenScreen, behindPresenter } = params;
  const slot = scene.slots[slotIndex];

  if (!slot) {
    return {
      widthPx: 800,
      heightPx: 800,
      shape: 'Square shape',
      aspectRatio: '1:1',
      specText: '800x800 px • Square shape • Aspect Ratio 1:1',
    };
  }

  const canonical = getCanonicalCanvasSize(aspectRatio);
  const effectiveScene: MotionExplainerScene =
    scene.sceneKind === 'kinetic_caption' ? { ...scene, sceneKind: 'explainer' } : scene;

  const frame = resolveSceneDirectorFrame({
    scene: effectiveScene,
    fallbackBox: box,
    director,
    useGreenScreen,
    behindPresenter,
    canvasW: canonical.w,
    canvasH: canonical.h,
  });
  const boxRect = computeBoxRect(frame.box, canonical.w, canonical.h);
  const layout = computeMotionExplainerSceneLayout(effectiveScene, boxRect, aspectRatio, {
    ignoreCustomAspect: true,
  });
  const layoutSlot = layout.slots.find((item) => item.slotIndex === slotIndex);

  if (!layoutSlot) {
    return buildSlotMediaSpecFromDimensions({
      scene: effectiveScene,
      slot,
      rawW: 800,
      rawH: 800,
      isLarge: true,
    });
  }

  if (layoutSlot.mediaFrame?.mediaSpec) {
    return layoutSlot.mediaFrame.mediaSpec;
  }

  return buildSlotMediaSpecFromDimensions({
    scene: effectiveScene,
    slot,
    rawW: Math.max(48, layoutSlot.cardRect.w),
    rawH: Math.max(48, layoutSlot.cardRect.h),
    frameRadius: layoutSlot.cardRect.r,
    isLarge: true,
  });
}

export function getCanvasMediaUploadSpec(
  aspectRatio: ExplainerAspectRatio
): ExplainerMediaUploadSpec {
  const { w, h } = getCanonicalCanvasSize(aspectRatio);
  const shape: ExplainerMediaShape = w === h ? 'Square shape' : 'Rectangle shape';
  return {
    widthPx: w,
    heightPx: h,
    shape,
    aspectRatio,
    specText: `${w}x${h} px • ${shape} • Aspect Ratio ${aspectRatio}`,
  };
}

interface RegionDetectionRule {
  pattern: RegExp;
  peopleLabel: string;
  countryLabel: string;
}

const SPECIFIC_COUNTRY_RULES: RegionDetectionRule[] = [
  {
    pattern: /(বাংলাদেশ|বাংলাদেশী|বাংলাদেশি|ঢাকা|চট্টগ্রাম|সিলেট|রাজশাহী|খুলনা|বরিশাল|রংপুর|\bbangladesh\b|\bbangladeshi\b|\bdhaka\b)/i,
    peopleLabel: 'Bangladeshi',
    countryLabel: 'Bangladesh',
  },
  {
    pattern: /(আমেরিকা|আমেরিকান|যুক্তরাষ্ট্র|মার্কিন|নিউইয়র্ক|নিউ ইয়র্ক|ওয়াশিংটন|\busa\b|\bunited states\b|\bamerica\b|\bamerican\b|\bnew york\b)/i,
    peopleLabel: 'American',
    countryLabel: 'the United States',
  },
  {
    pattern: /(ব্রিটেন|ব্রিটিশ|ইংল্যান্ড|যুক্তরাজ্য|লন্ডন|\buk\b|\bunited kingdom\b|\bbritain\b|\bbritish\b|\bengland\b|\blondon\b)/i,
    peopleLabel: 'British',
    countryLabel: 'the United Kingdom',
  },
  {
    pattern: /(সৌদি|আরব|দুবাই|কাতার|কুয়েত|ওমান|বাহরাইন|মক্কা|মদিনা|মধ্যপ্রাচ্য|\bsaudi\b|\barab\b|\barabia\b|\bdubai\b|\buae\b|\bqatar\b|\bmiddle east\b)/i,
    peopleLabel: 'Middle Eastern / Arab',
    countryLabel: 'the Middle East / Gulf region',
  },
  {
    pattern: /(ভারত|ভারতীয়|ইন্ডিয়া|দিল্লি|মুম্বাই|কলকাতা|\bindia\b|\bindian\b|\bdelhi\b|\bmumbai\b|\bkolkata\b)/i,
    peopleLabel: 'Indian',
    countryLabel: 'India',
  },
  {
    pattern: /(পাকিস্তান|পাকিস্তানি|করাচি|লাহোর|ইসলামাবাদ|\bpakistan\b|\bpakistani\b)/i,
    peopleLabel: 'Pakistani',
    countryLabel: 'Pakistan',
  },
  {
    pattern: /(চীন|চায়না|চীনা|বেইজিং|সাংহাই|\bchina\b|\bchinese\b|\bbeijing\b|\bshanghai\b)/i,
    peopleLabel: 'Chinese',
    countryLabel: 'China',
  },
  {
    pattern: /(জাপান|জাপানি|টোকিও|\bjapan\b|\bjapanese\b|\btokyo\b)/i,
    peopleLabel: 'Japanese',
    countryLabel: 'Japan',
  },
  {
    pattern: /(কোরিয়া|কোরিয়ান|সিউল|\bkorea\b|\bkorean\b|\bseoul\b)/i,
    peopleLabel: 'South Korean',
    countryLabel: 'South Korea',
  },
  {
    pattern: /(মালয়েশিয়া|কুয়ালালামপুর|\bmalaysia\b|\bmalaysian\b)/i,
    peopleLabel: 'Malaysian',
    countryLabel: 'Malaysia',
  },
  {
    pattern: /(ইন্দোনেশিয়া|জাকার্তা|\bindonesia\b|\bindonesian\b)/i,
    peopleLabel: 'Indonesian',
    countryLabel: 'Indonesia',
  },
  {
    pattern: /(তুরস্ক|তুর্কি|ইস্তাম্বুল|\bturkey\b|\bturkish\b|\bistanbul\b)/i,
    peopleLabel: 'Turkish',
    countryLabel: 'Turkey',
  },
  {
    pattern: /(ফিলিস্তিন|গাজা|\bpalestine\b|\bpalestinian\b|\bgaza\b)/i,
    peopleLabel: 'Palestinian',
    countryLabel: 'Palestine',
  },
  {
    pattern: /(মিশর|কায়রো|\begypt\b|\begyptian\b|\bcairo\b)/i,
    peopleLabel: 'Egyptian',
    countryLabel: 'Egypt',
  },
  {
    pattern: /(রাশিয়া|রুশ|মস্কো|\brussia\b|\brussian\b|\bmoscow\b)/i,
    peopleLabel: 'Russian',
    countryLabel: 'Russia',
  },
  {
    pattern: /(জার্মানি|জার্মান|বার্লিন|\bgermany\b|\bgerman\b|\bberlin\b)/i,
    peopleLabel: 'German',
    countryLabel: 'Germany',
  },
  {
    pattern: /(ফ্রান্স|ফরাসি|প্যারিস|\bfrance\b|\bfrench\b|\bparis\b)/i,
    peopleLabel: 'French',
    countryLabel: 'France',
  },
  {
    pattern: /(ইতালি|রোম|\bitaly\b|\bitalian\b|\brome\b)/i,
    peopleLabel: 'Italian',
    countryLabel: 'Italy',
  },
  {
    pattern: /(কানাডা|টরন্টো|\bcanada\b|\bcanadian\b)/i,
    peopleLabel: 'Canadian',
    countryLabel: 'Canada',
  },
  {
    pattern: /(অস্ট্রেলিয়া|সিডনি|\baustralia\b|\baustralian\b)/i,
    peopleLabel: 'Australian',
    countryLabel: 'Australia',
  },
  {
    pattern: /(ইউরোপ|ইউরোপীয়|\beurope\b|\beuropean\b)/i,
    peopleLabel: 'European',
    countryLabel: 'Europe',
  },
  {
    pattern: /(আফ্রিকা|আফ্রিকান|\bafrica\b|\bafrican\b)/i,
    peopleLabel: 'African',
    countryLabel: 'Africa',
  },
];

const NON_HUMAN_ENTITY_RE =
  /(বাঘ|সিংহ|হাতি|হরিণ|ঘোড়া|গরু|ছাগল|বিড়াল|কুকুর|পাখি|মাছ|সাপ|কুমির|বানর|ভালুক|\btiger\b|\blion\b|\belephant\b|\bdeer\b|\bhorse\b|\bcow\b|\bcat\b|\bdog\b|\bbird\b|\bfish\b|\bsnake\b|\biphone\b|\bsamsung\b|\bchatgpt\b|\bclaude\b|\bgemini\b|\byoutube\b|\bfacebook\b|\btiktok\b|\bwhatsapp\b|\bgoogle\b)/i;

const HUMAN_CONCEPT_RE =
  /(মানুষ|ব্যক্তি|লোক|জনগণ|ইউজার|গ্রাহক|কাস্টমার|ক্রেতা|বিক্রেতা|ব্যবসায়ী|উদ্যোক্তা|ফ্রিল্যান্সার|ক্রিয়েটর|ছাত্র|ছাত্রী|শিক্ষার্থী|শিক্ষক|ডাক্তার|চিকিৎসক|রোগী|কৃষক|শ্রমিক|কর্মী|চাকরিজীবী|পরিবার|বাবা|মা|শিশু|বাচ্চা|ছেলে|মেয়ে|নারী|পুরুষ|তরুণ|যুবক|নেতা|দর্শক|শ্রোতা|বক্তা|বন্ধু|টিম|দল|সফলতা|সাফল্য|পরিশ্রম|চিন্তা|মানসিক|স্বাস্থ্য|দক্ষতা|অভিজ্ঞতা|জীবন|\bperson\b|\bpeople\b|\bhuman\b|\bman\b|\bwoman\b|\bboy\b|\bgirl\b|\bchild\b|\bfamily\b|\buser\b|\bcustomer\b|\bclient\b|\bcreator\b|\bentrepreneur\b|\bfreelancer\b|\bstudent\b|\bteacher\b|\bdoctor\b|\bpatient\b|\bfarmer\b|\bworker\b|\bemployee\b|\bleader\b|\bspeaker\b|\baudience\b|\bteam\b|\bportrait\b)/i;

const HUMAN_ICON_ID_RE =
  /(person|people|user|team|audience|speaker|brain|mind|community|customer|creator|profile|avatar|leader|doctor|student|worker|hand)/i;

function detectSlotRegion(
  localText: string,
  planSummaryText: string,
  globalScriptText: string
): { peopleLabel: string; countryLabel: string } {
  for (const rule of SPECIFIC_COUNTRY_RULES) {
    if (rule.pattern.test(localText)) {
      return { peopleLabel: rule.peopleLabel, countryLabel: rule.countryLabel };
    }
  }
  for (const rule of SPECIFIC_COUNTRY_RULES) {
    if (rule.pattern.test(planSummaryText)) {
      return { peopleLabel: rule.peopleLabel, countryLabel: rule.countryLabel };
    }
  }
  const hasBengali =
    /[\u0980-\u09FF]/.test(localText) ||
    /[\u0980-\u09FF]/.test(planSummaryText) ||
    /[\u0980-\u09FF]/.test(globalScriptText);
  if (hasBengali) {
    return { peopleLabel: 'Bangladeshi', countryLabel: 'Bangladesh' };
  }
  for (const rule of SPECIFIC_COUNTRY_RULES) {
    if (rule.pattern.test(globalScriptText)) {
      return { peopleLabel: rule.peopleLabel, countryLabel: rule.countryLabel };
    }
  }
  return { peopleLabel: 'authentic real-world', countryLabel: 'the relevant local region' };
}

interface SceneDetailEnrichmentRule {
  pattern: RegExp;
  propsAndEnvironment: string;
  isFullEnvironment?: boolean;
}

const SCENE_DETAIL_ENRICHMENT_RULES: SceneDetailEnrichmentRule[] = [
  {
    pattern: /(কন্টেন্ট ক্রিয়েটর|ক্রিয়েটর|ইউটিউবার|ভ্লগার|ভিডিও এডিট|স্টুডিও|content creator|youtuber|vlogger|video editor|influencer|podcaster)/i,
    propsAndEnvironment:
      'seated at a clean modern wooden studio desk with an open sleek laptop displaying a video editing timeline, a studio condenser microphone on a boom arm, a DSLR camera on a small tripod, a soft glowing LED ring light, studio headphones, and a smartphone',
  },
  {
    pattern: /(নদী|পদ্মা|মেঘনা|যমুনা|বুড়িগঙ্গা|সুরমা|কর্ণফুলী|খাল|বিল|হাওর|নৌকা|river|stream|canal|boat|riverbank)/i,
    propsAndEnvironment:
      'featuring calm flowing shimmering river water with gentle ripples, lush green tropical trees, coconut palms, and wild river grass growing along the muddy riverbank, a traditional wooden country boat floating near the shore, and soft golden natural daylight reflecting across the water',
    isFullEnvironment: true,
  },
  {
    pattern: /(সুন্দরবন|বন|জঙ্গল|গাছ|বাগান|প্রকৃতি|গ্রাম|পাহাড়|সমুদ্র|সৈকত|সবুজ|মাঠ|sundarbans|forest|jungle|trees|nature|village|mountain|beach|ocean|sea|landscape)/i,
    propsAndEnvironment:
      'surrounded by lush green tropical trees, rich natural foliage, authentic terrain/water or rural pathway details, gentle natural sunlight filtering through leaves, and deep atmospheric depth',
    isFullEnvironment: true,
  },
  {
    pattern: /(ফ্রিল্যান্স|ফ্রিল্যান্সার|কোডিং|প্রোগ্রাম|সফটওয়্যার|ডেভেলপার|ওয়েব|ওয়েবসাইট|এআই|আর্টিফিশিয়াল|কম্পিউটার|ল্যাপটপ|টেক|freelanc|coding|programming|software|developer|website|ai\b|artificial intelligence|computer|laptop|tech)/i,
    propsAndEnvironment:
      'working at a tidy modern desk with an open laptop showing clean code or digital interface on screen, wireless mouse, smartphone, notebook with pen, coffee mug, and warm focused desk lighting',
  },
  {
    pattern: /(ব্যবসা|বিজনেস|ই-কমার্স|অনলাইন শপ|দোকান|উদ্যোক্তা|মার্কেটিং|অর্ডার|ডেলিভারি|বিক্রি|কাস্টমার|business|ecommerce|e-commerce|shop|store|entrepreneur|marketing|delivery|parcel|sales)/i,
    propsAndEnvironment:
      'at an organized workspace table with an open laptop showing an online storefront/sales chart, neatly stacked cardboard shipping boxes or product packages, smartphone, order notepad, and crisp commercial lighting',
  },
  {
    pattern: /(টাকা|ডলার|আয়|ইনকাম|লাভ|প্রফিট|ব্যাংক|সঞ্চয়|বিনিয়োগ|ফাইন্যান্স|বাজেট|হিসাব|money|income|profit|dollar|taka|finance|saving|investment|bank|budget|revenue)/i,
    propsAndEnvironment:
      'arranged cleanly on a wooden desk alongside crisp currency notes/coins, a modern calculator, a leather-bound ledger/notebook with pen, or a smartphone showing a clear upward financial growth chart under warm studio lighting',
  },
  {
    pattern: /(ছাত্র|ছাত্রী|শিক্ষার্থী|শিক্ষা|পড়াশোনা|স্কুল|কলেজ|বিশ্ববিদ্যালয়|বই|পরীক্ষা|শিক্ষক|ক্লাস|student|study|education|school|college|university|book|exam|teacher|learning)/i,
    propsAndEnvironment:
      'at a neat study table with open textbooks, handwritten study notebook, pen, a sleek laptop/tablet, neatly stacked reference books, and bright natural window daylight',
  },
  {
    pattern: /(কৃষক|কৃষি|ধান|ফসল|চাষ|জমি|খেত|সবজি|বাগান|farmer|agriculture|farming|crop|harvest|rice|paddy|field)/i,
    propsAndEnvironment:
      'in a lush green rural agricultural field filled with vibrant crops/paddy plants, traditional woven basket or farming tools in hand, open sky horizon, and warm natural morning sunlight',
    isFullEnvironment: true,
  },
  {
    pattern: /(ডাক্তার|চিকিৎসক|হাসপাতাল|স্বাস্থ্য|রোগী|ওষুধ|চিকিৎসা|ক্লিনিক|doctor|hospital|health|medical|clinic|patient|medicine)/i,
    propsAndEnvironment:
      'wearing a clean white coat with a stethoscope around the neck at a medical consultation desk with a digital tablet/clipboard, medical chart, and clean bright clinical lighting',
  },
  {
    pattern: /(খাবার|রান্না|রেস্টুরেন্ট|কিচেন|হোটেল|বিরিয়ানি|ভাত|চা|কফি|food|cooking|kitchen|restaurant|chef|meal|dish|tea|coffee)/i,
    propsAndEnvironment:
      'set on a warm wooden dining table or clean kitchen counter with freshly prepared authentic dishes in ceramic bowls/plates, fresh garnishes, serving utensils, and appetizing warm natural lighting',
  },
  {
    pattern: /(মোবাইল|স্মার্টফোন|ফোন|অ্যাপ|রিলস|ফেসবুক|টিকটক|ইউটিউব|সোশ্যাল মিডিয়া|ইনস্টাগ্রাম|phone|smartphone|mobile|app|social media|reels|facebook|tiktok|youtube|instagram)/i,
    propsAndEnvironment:
      'featuring a modern sleek smartphone held naturally in real human hands displaying a bright visual video/social app interface on screen, accompanied by wireless earbuds, compact tripod/desk props, and clean ambient lighting',
  },
  {
    pattern: /(শহর|ঢাকা|রাস্তা|অফিস|ভবন|বিল্ডিং|ট্রাফিক|মার্কেট|বাজার|city|dhaka|street|road|office|building|traffic|market)/i,
    propsAndEnvironment:
      'featuring realistic urban architectural buildings, active street/cityscape details, vehicles or pedestrian life, warm natural daylight, and rich environmental depth',
    isFullEnvironment: true,
  },
  {
    pattern: /(ক্যামেরা|ছবি|ফটোগ্রাফি|ভিডিও|শুটিং|মাইক্রোফোন|লাইট|camera|photography|photo|video|shooting|microphone|lighting)/i,
    propsAndEnvironment:
      'mounted on a sturdy tripod alongside studio softbox/LED lighting, lens gear, memory cards, and realistic studio or location surroundings',
  },
  {
    pattern: /(সময়|ঘড়ি|রুটিন|প্ল্যান|টার্গেট|লক্ষ্য|গোল|সফলতা|time|clock|routine|plan|schedule|goal|target|success)/i,
    propsAndEnvironment:
      'placed on a clean organized desk beside an open daily planner notebook, pen, sleek wristwatch or desk clock, and warm motivational workspace lighting',
  },
];

function inferRichSceneDetails(
  combinedText: string,
  visualSubjectEn: string,
  peopleLabel: string,
  countryLabel: string
): {
  enrichedDetail: string;
  isFullEnvironment: boolean;
} {
  let matchedRule: SceneDetailEnrichmentRule | null = null;
  for (const rule of SCENE_DETAIL_ENRICHMENT_RULES) {
    if (rule.pattern.test(combinedText)) {
      matchedRule = rule;
      break;
    }
  }

  const wordCount = visualSubjectEn ? visualSubjectEn.split(/\s+/).filter(Boolean).length : 0;
  const hasRichDetails = wordCount >= 14;
  const isEnvHint =
    Boolean(matchedRule?.isFullEnvironment) ||
    /\b(river|riverbank|forest|landscape|sky|trees|ocean|sea|mountain|village|city|street|field|outdoor|horizon|scenic|park|garden|beach)\b/i.test(
      `${combinedText} ${visualSubjectEn}`
    );

  if (matchedRule) {
    if (hasRichDetails) {
      return {
        enrichedDetail: `Include supporting visual details such as ${matchedRule.propsAndEnvironment}.`,
        isFullEnvironment: isEnvHint,
      };
    }
    return {
      enrichedDetail: `${matchedRule.propsAndEnvironment}, captured in a natural ${
        countryLabel === 'Bangladesh' ? 'Bangladeshi' : peopleLabel
      } real-world setting.`,
      isFullEnvironment: isEnvHint,
    };
  }

  return {
    enrichedDetail:
      'Include ALL natural supporting props, tools, furniture, foreground elements, and authentic real-world surroundings that visually define this exact concept (for example: workspace desk, laptop, tools, or accessories for professions/tasks; natural riverbank, trees, foliage, sky, or architecture for places/nature) — NEVER render a bare empty symbol or isolated head without context.',
    isFullEnvironment: isEnvHint,
  };
}

export function buildExplainerSlotAiPrompt(params: {
  scene: MotionExplainerScene;
  slot: MotionExplainerSlot;
  slotSpec: ExplainerMediaUploadSpec;
  sceneTranscript?: string;
  scriptText?: string;
  planSummary?: string;
}): string {
  const {
    scene,
    slot,
    slotSpec,
    sceneTranscript = '',
    scriptText = '',
    planSummary = '',
  } = params;
  // Every layout slot is a full-bleed framed visual card sized to exact slotSpec dimensions
  const isLarge = true;

  const labelText = (slot.label || '').trim();
  const sublabelText = (slot.sublabel || '').trim();
  const customWordText = (slot.customWord || '').trim();
  const visualSubjectEn = (slot.visualSubjectEn || '').trim();
  const sceneTitleText = (scene.title || '').trim();
  const sceneSubText = (scene.subtitle || '').trim();

  const slotAndSceneHeading = [
    labelText,
    sublabelText,
    customWordText,
    visualSubjectEn,
    sceneTitleText,
    sceneSubText,
  ]
    .filter(Boolean)
    .join(' ');
  const localCombined = [slotAndSceneHeading, sceneTranscript].filter(Boolean).join(' ');

  const region = detectSlotRegion(localCombined, planSummary, scriptText);
  const isPureNonHumanSubject =
    NON_HUMAN_ENTITY_RE.test(`${labelText} ${customWordText}`) &&
    !HUMAN_CONCEPT_RE.test(slotAndSceneHeading);
  const involvesHuman =
    !isPureNonHumanSubject &&
    (HUMAN_CONCEPT_RE.test(slotAndSceneHeading) ||
      HUMAN_ICON_ID_RE.test(slot.iconId || '') ||
      /\b(person|people|man|woman|boy|girl|child|worker|student|teacher|entrepreneur|freelancer|farmer|doctor|patient|creator|customer|client|family|leader|speaker|bangladeshi)\b/i.test(
        visualSubjectEn
      ));

  const sceneEnrichment = inferRichSceneDetails(
    localCombined,
    visualSubjectEn,
    region.peopleLabel,
    region.countryLabel
  );

  const subjectParts: string[] = [];
  if (visualSubjectEn) {
    subjectParts.push(visualSubjectEn);
  }
  if (labelText) subjectParts.push(`Topic/Label: "${labelText}"`);
  if (
    customWordText &&
    customWordText.toLowerCase() !== labelText.toLowerCase()
  ) {
    subjectParts.push(`Keyword: ${customWordText}`);
  }
  if (
    sublabelText &&
    sublabelText.toLowerCase() !== labelText.toLowerCase()
  ) {
    subjectParts.push(`Detail: "${sublabelText}"`);
  }
  const subjectDesc =
    subjectParts.length > 0 ? subjectParts.join(' | ') : 'Real-life photographic scene';

  const cleanTranscriptSnippet = sceneTranscript.replace(/\s+/g, ' ').trim().slice(0, 140);
  const contextDesc =
    cleanTranscriptSnippet && cleanTranscriptSnippet.toLowerCase() !== labelText.toLowerCase()
      ? ` (video narration context: "${cleanTranscriptSnippet}")`
      : sceneTitleText && sceneTitleText.toLowerCase() !== labelText.toLowerCase()
      ? ` for video scene "${sceneTitleText}"`
      : '';

  const shapeGuidanceMap: Record<ExplainerMediaShape, string> = {
    'Round shape':
      'Edge-to-edge composition centered cleanly so the primary subject & authentic background fill 100% of a circular frame without any empty borders.',
    'Oval shape':
      'Edge-to-edge composition filling 100% of the frame width and height cleanly.',
    'Triangle shape':
      'Edge-to-edge full-frame composition filling 100% of the frame cleanly.',
    'Square shape':
      'Full-bleed 1:1 square photograph where the subject and rich authentic environment fill 100% of the frame edge-to-edge with ZERO empty margins.',
    'Rectangle shape':
      `Full-bleed ${slotSpec.aspectRatio} photograph (${slotSpec.widthPx}x${slotSpec.heightPx} px proportions) where the subject and rich environment fill 100% of the frame edge-to-edge — NEVER shrink the subject inside empty margins.`,
  };

  const assetStyle = `Create an ultra-realistic, real-life DSLR photograph (shot on a full-frame 35mm/85mm f/1.8 camera lens, raw 8K photographic detail, natural micro-textures, and lifelike cinematic lighting) depicting a COMPLETE, richly detailed full-frame scene of ${subjectDesc}${contextDesc}. Fill 100% of the ${slotSpec.aspectRatio} layout card (${slotSpec.widthPx}x${slotSpec.heightPx} px proportions) edge-to-edge so the main subject is large, close-up, and fills the entire frame without tiny miniature sizing.`;

  const sceneCompositionLine = `Full-Card Scene Details, Supporting Props & Environment: ${sceneEnrichment.enrichedDetail} Compose foreground, close/mid-shot main subject, and rich real-world indoor/outdoor surroundings together across the full ${slotSpec.widthPx}x${slotSpec.heightPx} card with NO blank margins.`;

  const facialAppearance =
    region.countryLabel === 'Bangladesh'
      ? 'natural Bangladeshi (South Asian) facial features, realistic skin texture, genuine expression, and authentic Bangladeshi everyday/professional attire'
      : `natural ${region.peopleLabel} facial features, realistic skin texture, genuine expression, and authentic ${region.peopleLabel} attire (${region.countryLabel})`;

  const humanAndRegionLine = involvesHuman
    ? `Human & Regional Authenticity: Feature a real-life ${region.peopleLabel} person/people (${region.countryLabel}) with ${facialAppearance} fitting the topic — 100% real human photograph, NEVER a cartoon or CGI character.`
    : `Regional & Real-World Authenticity: Render with 100% real-world physical photography matching ${region.countryLabel} context where applicable; if any human or human hand appears in frame, depict real ${region.peopleLabel} people (${region.countryLabel}) — NEVER cartoon or illustrated hands/people.`;

  const wantsExplicitCutout = /\b(transparent background|cutout|sticker|isolated png)\b/i.test(
    `${labelText} ${customWordText} ${visualSubjectEn}`
  );
  const fileFormatLine =
    wantsExplicitCutout
      ? `File Format Requirement: Export as a PNG image (.png) where the cohesive subject + supporting props cluster fills 94–98% of the canvas cleanly — NO empty white padding borders, NO text/labels, and NO watermark.`
      : isLarge
      ? `File Format Requirement: Export as a high-resolution full-frame PNG photograph (.png) filling 100% of the ${slotSpec.aspectRatio} canvas (${slotSpec.widthPx}x${slotSpec.heightPx} px proportions) edge-to-edge with rich natural authentic scenery/environment — NO solid white/black padding borders, NO checkerboard pattern, NO blank background voids, NO collage split-frames, NO text/labels, and NO watermark.`
      : `File Format Requirement: Export as a full-frame PNG photograph (.png).`;

  return [
    assetStyle,
    sceneCompositionLine,
    humanAndRegionLine,
    `Strict Realism Rule (NO Cartoon): 100% real-world live-action camera photography ONLY — STRICTLY NO cartoon, NO 3D glossy icon, NO Pixar/Disney/clay render, NO vector/flat illustration, NO anime, NO plastic/CGI toy look, and NO digital painting.`,
    `Exact Layout Match — Aspect Ratio & Pixels: Generate specifically for layout card size ${slotSpec.widthPx}x${slotSpec.heightPx} px (Aspect Ratio ${slotSpec.aspectRatio}).`,
    `Full-Bleed Framing: ${slotSpec.shape} — ${shapeGuidanceMap[slotSpec.shape]}`,
    fileFormatLine,
  ].join('\n');
}

export function adaptExplainerBoxToAspectRatio(
  box: MotionExplainerBox | undefined,
  fromAspect: ExplainerAspectRatio,
  toAspect: ExplainerAspectRatio
): MotionExplainerBox {
  const targetDefault = getDefaultExplainerBoxForAspect(toAspect);
  if (!box) return targetDefault;

  // Detect if current box matches any aspect preset (including legacy 9:16 default)
  const allFromAspects: ExplainerAspectRatio[] = [fromAspect, '9:16', '16:9', '1:1', '4:5'];
  for (const asp of allFromAspects) {
    const presets = getMotionExplainerPresetsForAspect(asp);
    const matched = presets.find(
      (p) =>
        Math.abs(p.box.xPct - box.xPct) <= 1 &&
        Math.abs(p.box.yPct - box.yPct) <= 1 &&
        Math.abs(p.box.wPct - box.wPct) <= 1 &&
        Math.abs(p.box.hPct - box.hPct) <= 1
    );
    if (matched) {
      const targetPresets = getMotionExplainerPresetsForAspect(toAspect);
      const exactId = targetPresets.find((p) => p.id === matched.id);
      if (exactId) return { ...exactId.box };
      if (toAspect === '16:9') {
        return { ...(targetPresets.find((p) => p.id === 'left_split')?.box || targetDefault) };
      }
      return { ...(targetPresets.find((p) => p.id === 'top_card')?.box || targetDefault) };
    }
  }

  const isLegacyOrInitialDefault =
    (Math.abs(box.xPct - 7) <= 1 &&
      Math.abs(box.yPct - 14) <= 1 &&
      Math.abs(box.wPct - 86) <= 1 &&
      Math.abs(box.hPct - 50) <= 1) ||
    (Math.abs(box.xPct - 6) <= 1 &&
      Math.abs(box.yPct - 12) <= 1 &&
      Math.abs(box.wPct - 88) <= 1 &&
      Math.abs(box.hPct - 54) <= 1);

  if (isLegacyOrInitialDefault && (toAspect !== '9:16' || fromAspect !== toAspect)) {
    return targetDefault;
  }

  if (fromAspect === toAspect) {
    const wPct = clamp(Math.round(box.wPct), 28, 96);
    const hPct = clamp(Math.round(box.hPct), 22, 94);
    const xPct = clamp(Math.round(box.xPct), 2, 98 - wPct);
    const yPct = clamp(Math.round(box.yPct), 2, 98 - hPct);
    return { xPct, yPct, wPct, hPct };
  }

  // Orientation-aware proportional adaptation for custom-dragged boxes
  const fromIsWide = fromAspect === '16:9';
  const toIsWide = toAspect === '16:9';
  if (fromIsWide !== toIsWide) {
    return targetDefault;
  }

  const wPct = clamp(Math.round(box.wPct), 28, 96);
  const hPct = clamp(Math.round(box.hPct), 22, 94);
  const xPct = clamp(Math.round(box.xPct), 2, 98 - wPct);
  const yPct = clamp(Math.round(box.yPct), 2, 98 - hPct);
  return { xPct, yPct, wPct, hPct };
}

export function adaptExplainerPlanToAspectRatio(
  plan: MotionExplainerPlan | null | undefined,
  fromAspect: ExplainerAspectRatio,
  toAspect: ExplainerAspectRatio
): MotionExplainerPlan | undefined {
  if (!plan || !Array.isArray(plan.scenes)) return plan ?? undefined;
  const effectiveFrom = plan.aspectRatio || fromAspect;

  const adaptedScenes = plan.scenes.map((sc) => {
    let nextPipCorner: MotionExplainerPipCorner | undefined = sc.pipCorner;
    if (toAspect === '16:9') {
      if (!nextPipCorner || nextPipCorner === 'top_center' || nextPipCorner === 'bottom_center') {
        nextPipCorner = 'bottom_right';
      }
    } else if (effectiveFrom === '16:9') {
      if (!nextPipCorner || nextPipCorner === 'bottom_right' || nextPipCorner === 'top_right') {
        nextPipCorner = 'top_center';
      }
    } else if (!nextPipCorner) {
      nextPipCorner = 'top_center';
    }

    let nextCaptionY = sc.captionYPercent;
    if (typeof nextCaptionY === 'number' && Number.isFinite(nextCaptionY)) {
      nextCaptionY = toAspect === '16:9' ? clamp(nextCaptionY, 24, 80) : clamp(nextCaptionY, 20, 82);
    }

    return {
      ...sc,
      pipCorner: nextPipCorner,
      ...(typeof nextCaptionY === 'number' ? { captionYPercent: nextCaptionY } : {}),
    };
  });

  return {
    ...plan,
    aspectRatio: toAspect,
    scenes: adaptedScenes,
  };
}

export function blendExplainerHexColors(hexA: string, hexB: string, ratio: number): string {
  const parse = (hex: string): [number, number, number] => {
    const clean = (hex || '#111827').replace('#', '').trim();
    if (clean.length === 3) {
      return [
        parseInt(clean[0] + clean[0], 16) || 17,
        parseInt(clean[1] + clean[1], 16) || 24,
        parseInt(clean[2] + clean[2], 16) || 39,
      ];
    }
    return [
      parseInt(clean.slice(0, 2), 16) || 17,
      parseInt(clean.slice(2, 4), 16) || 24,
      parseInt(clean.slice(4, 6), 16) || 39,
    ];
  };
  const [r1, g1, b1] = parse(hexA);
  const [r2, g2, b2] = parse(hexB);
  const t = Math.max(0, Math.min(1, ratio));
  const r = Math.round(r1 + (r2 - r1) * t);
  const g = Math.round(g1 + (g2 - g1) * t);
  const b = Math.round(b1 + (b2 - b1) * t);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function inferContextualLayout3d(scene: {
  sceneKind?: MotionExplainerScene['sceneKind'];
  template?: MotionExplainerScene['template'];
  slots?: MotionExplainerScene['slots'];
  statPercent?: number;
}): boolean {
  if (scene.sceneKind === 'kinetic_caption') return false;
  const tpl = scene.template;
  if (
    tpl === 'stat_highlight' ||
    tpl === 'donut_gauge' ||
    tpl === 'progress_meter' ||
    tpl === 'versus_battle' ||
    tpl === 'pyramid' ||
    tpl === 'quote_card' ||
    tpl === 'image_showcase' ||
    tpl === 'hub_spoke' ||
    tpl === 'before_after' ||
    tpl === 'comparison' ||
    tpl === 'headline'
  ) {
    return true;
  }
  const slotCount = Array.isArray(scene.slots) ? scene.slots.length : 0;
  if (tpl === 'formula') return slotCount <= 3;
  if (tpl === 'progressive_stepper' || tpl === 'funnel' || tpl === 'cycle_loop') return slotCount <= 4;
  if (tpl === 'flowchart' || tpl === 'matrix_2x2' || tpl === 'mind_map') return slotCount <= 4;
  return slotCount <= 3 && Boolean(scene.slots?.some((s) => s.isImportant || s.recommendedMediaSize === 'large'));
}

export function shouldSceneUse3dLayout(
  scene: MotionExplainerScene,
  director: MotionExplainerAutoDirectorConfig
): boolean {
  if (!director.use3dLayouts) return false;
  if (scene.sceneKind === 'kinetic_caption') return false;
  if (typeof scene.layout3d === 'boolean') return scene.layout3d;
  return inferContextualLayout3d(scene);
}




