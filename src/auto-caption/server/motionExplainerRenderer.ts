import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  BengaliFontKey,
  EnglishFontKey,
  MotionExplainerAutoDirectorConfig,
  MotionExplainerBox,
  MotionExplainerCaptionInAnim,
  MotionExplainerCaptionOutAnim,
  MotionExplainerEnterAnim,
  MotionExplainerIconMotion,
  MotionExplainerPlan,
  MotionExplainerTheme,
} from '../types';
import { EXPLAINER_ICON_MAP, sanitizeExplainerIconId } from '../motionExplainerCatalog';
import {
  blendExplainerHexColors,
  computeBoxRect,
  computeKineticCaptionLayout,
  computeMotionExplainerSceneLayout,
  fitExplainerText,
  getCanonicalCanvasSize,
  inferAspectRatioFromDimensions,
  resolveExplainerDirectorConfig,
  resolveSceneDirectorFrame,
  resolveSceneVisualPalette,
  shouldSceneUse3dLayout,
} from '../utils/motionExplainerLayout';
import { formatAssTime, hexToAssColor } from './assGenerator';
import { ENGLISH_CAPTION_FONT, formatAssWordWithEnglishFont } from '../utils/englishFontHelper';

const execFileAsync = promisify(execFile);

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function escapeAssText(text: string): string {
  return (text || '')
    .replace(/\uFFFD/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .trim();
}

function blendHexColors(hexA: string, hexB: string, ratio: number): string {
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

function buildRoundedBoxPath(w: number, h: number, r: number): string {
  const width = Math.max(8, Math.round(w));
  const height = Math.max(8, Math.round(h));
  const rad = Math.max(0, Math.min(Math.round(r), Math.floor(width / 3), Math.floor(height / 3)));
  return (
    `m ${rad} 0 ` +
    `l ${width - rad} 0 ` +
    `b ${width} 0 ${width} ${rad} ${width} ${rad} ` +
    `l ${width} ${height - rad} ` +
    `b ${width} ${height} ${width - rad} ${height} ${width - rad} ${height} ` +
    `l ${rad} ${height} ` +
    `b 0 ${height} 0 ${height - rad} 0 ${height - rad} ` +
    `l 0 ${rad} ` +
    `b 0 0 ${rad} 0 ${rad} 0`
  );
}

function buildRectPath(w: number, h: number): string {
  const width = Math.max(2, Math.round(w));
  const height = Math.max(2, Math.round(h));
  return `m 0 0 l ${width} 0 l ${width} ${height} l 0 ${height} l 0 0`;
}

/**
 * Generates a crisp thick line polygon path anchored top-left at (minX, minY)
 * relative to origin `(0,0)` centered at `((x1+x2)/2, (y1+y2)/2)` for \an5 ASS rendering.
 */
function buildCenteredLinePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness: number
): { cx: number; cy: number; path: string } {
  const cx = Math.round((x1 + x2) / 2);
  const cy = Math.round((y1 + y2) / 2);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.max(1, Math.hypot(dx, dy));
  const nx = (-dy / len) * (thickness / 2);
  const ny = (dx / len) * (thickness / 2);

  const pts: Array<[number, number]> = [
    [x1 + nx, y1 + ny],
    [x2 + nx, y2 + ny],
    [x2 - nx, y2 - ny],
    [x1 - nx, y1 - ny],
  ];
  const minX = Math.min(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1]));
  const rel = pts.map(([px, py]) => [Math.round(px - minX), Math.round(py - minY)]);
  const path =
    `m ${rel[0][0]} ${rel[0][1]} ` +
    `l ${rel[1][0]} ${rel[1][1]} ` +
    `l ${rel[2][0]} ${rel[2][1]} ` +
    `l ${rel[3][0]} ${rel[3][1]} ` +
    `l ${rel[0][0]} ${rel[0][1]}`;
  return { cx, cy, path };
}

/**
 * Generates an ASS donut sector vector path shifted so its bounding center aligns cleanly at \pos(cx,cy).
 */
function buildDonutArcAssPath(
  outerR: number,
  innerR: number,
  percent: number
): string {
  const clampedPct = Math.max(2, Math.min(100, percent));
  const sweepDeg = clampedPct >= 99.5 ? 360 : (clampedPct / 100) * 360;
  const startDeg = -90;
  const steps = Math.max(12, Math.ceil(sweepDeg / 8));
  const oPts: Array<[number, number]> = [];
  const iPts: Array<[number, number]> = [];

  for (let s = 0; s <= steps; s++) {
    const deg = startDeg + (sweepDeg * s) / steps;
    const rad = (deg * Math.PI) / 180;
    oPts.push([
      Math.round(outerR + Math.cos(rad) * outerR),
      Math.round(outerR + Math.sin(rad) * outerR),
    ]);
    iPts.push([
      Math.round(outerR + Math.cos(rad) * innerR),
      Math.round(outerR + Math.sin(rad) * innerR),
    ]);
  }

  // Note: to keep ASS \an5 bounding-box centered at (outerR, outerR), wrap full 2*outerR bbox cleanly
  const first = oPts[0];
  let d = `m ${first[0]} ${first[1]} `;
  for (let i = 1; i < oPts.length; i++) {
    d += `l ${oPts[i][0]} ${oPts[i][1]} `;
  }
  for (let i = iPts.length - 1; i >= 0; i--) {
    d += `l ${iPts[i][0]} ${iPts[i][1]} `;
  }
  d += `l ${first[0]} ${first[1]}`;
  return d;
}

const IMPORTANT_WORD_REGEX =
  /(?:\d|[০-৯]|[%×৳$])|\b(free|secret|best|top|must|warning|mistake|success|money|profit|growth|hack|bonus|offer|viral|master|ai|pro|vip|smart|double|triple|instant)\b|(?:ফ্রি|বিনামূল্যে|লাখ|কোটি|হাজার|সাবধান|ভুল|সঠিক|রহস্য|গোপন|জাদু|ম্যাজিক|শক্তিশালী|সেরা|টপ|প্রথম|জরুরি|অবিশ্বাস্য|আসল|নকল|লাভ|প্রফিট|গ্রোথ|সফল|হ্যাক|বোনাস|অফার|সীমিত|চমক|গ্যারান্টি|এআই|স্মার্ট|গুরুত্বপূর্ণ|সহজ|দ্রুত)/i;

function isWordImportant(raw: string, importantWords?: string[]): boolean {
  const clean = (raw || '').replace(/[।,!?'"()[\]{}:;]+/g, '').trim().toLowerCase();
  if (!clean) return false;
  if (IMPORTANT_WORD_REGEX.test(raw)) return true;
  if (Array.isArray(importantWords)) {
    for (const kw of importantWords) {
      const kClean = (kw || '').replace(/[।,!?'"()[\]{}:;]+/g, '').trim().toLowerCase();
      if (kClean && (clean === kClean || clean.includes(kClean) || kClean.includes(clean))) {
        return true;
      }
    }
  }
  return false;
}

function formatAssMultilineExplainerText(
  text: string,
  bengaliFont: string,
  englishFont: string,
  baseFontSize: number,
  baseBGR: string,
  highlightBGR: string,
  importantWords?: string[],
  glowMode = false
): { assText: string; hasImportantMatch: boolean } {
  let hasImportantMatch = false;
  const boostFs = Math.max(baseFontSize + 10, Math.round(baseFontSize * 1.35));
  const formattedLines = text.split('\n').map((line) => {
    const tokens = line.split(' ').filter(Boolean);
    return tokens
      .map((tok, idx) => {
        const trailingSpace = idx < tokens.length - 1 ? ' ' : '';
        const wordFormatted = formatAssWordWithEnglishFont(
          tok,
          bengaliFont,
          escapeAssText,
          englishFont
        );
        if (isWordImportant(tok, importantWords)) {
          hasImportantMatch = true;
          const colorTag = glowMode ? '' : `\\1c&H${highlightBGR}&`;
          return (
            `{\\fs${boostFs}\\b1${colorTag}}` +
            wordFormatted +
            `{\\fs${baseFontSize}\\b1${glowMode ? '' : `\\1c&H${baseBGR}&`}}` +
            trailingSpace
          );
        }
        return wordFormatted + trailingSpace;
      })
      .join('');
  });
  return { assText: formattedLines.join('\\N'), hasImportantMatch };
}

function buildAssPlacementAndAnim(params: {
  x: number;
  y: number;
  align: 'left' | 'center' | 'right';
  maxW: number;
  fontSize: number;
  linesCount: number;
  enterAnim: MotionExplainerEnterAnim;
  kineticZoom: boolean;
  isPunch: boolean;
}): string {
  const { x, y, align, maxW, fontSize, linesCount, enterAnim, kineticZoom, isPunch } = params;
  if (!kineticZoom) {
    return `\\pos(${x},${y})\\fad(30,45)`;
  }

  const blockH = Math.max(fontSize * 1.4, fontSize * 1.3 * Math.max(1, linesCount) + 28);
  const cTop = Math.round(y - blockH * 0.65);
  const cBot = Math.round(y + blockH * 0.65);
  const cLeft = Math.round(
    align === 'center' ? x - maxW / 2 - 20 : align === 'right' ? x - maxW - 20 : x - 20
  );
  const cRight = Math.round(
    align === 'center' ? x + maxW / 2 + 20 : align === 'right' ? x + 20 : x + maxW + 20
  );

  switch (enterAnim) {
    case 'slide_up':
      return `\\move(${x},${y + 40},${x},${y},0,60)\\fad(30,45)`;
    case 'slide_left':
      return `\\move(${x + 45},${y},${x},${y},0,60)\\fad(30,45)`;
    case 'elastic_bounce':
      return `\\pos(${x},${y})\\fscx75\\fscy75\\fad(30,45)\\t(0,40,\\fscx108\\fscy108)\\t(40,70,\\fscx100\\fscy100)`;
    case 'draw_sweep':
      return `\\pos(${x},${y})\\clip(${cLeft},${cTop},${cLeft + 8},${cBot})\\t(0,65,\\clip(${cLeft},${cTop},${cRight},${cBot}))\\fad(30,45)`;
    case 'type_reveal':
      return `\\pos(${x},${y})\\clip(${cLeft},${cTop},${cLeft + 8},${cBot})\\t(0,70,\\clip(${cLeft},${cTop},${cRight},${cBot}))`;
    case 'zoom_blur':
      return `\\pos(${x},${y})\\fscx125\\fscy125\\blur6\\fad(30,45)\\t(0,60,\\fscx100\\fscy100\\blur0)`;
    case 'split_unfold':
      return `\\pos(${x},${y})\\fscx45\\fscy100\\fad(30,45)\\t(0,40,\\fscx106\\fscy100)\\t(40,65,\\fscx100\\fscy100)`;
    case 'kinetic_pop':
    default:
      return isPunch
        ? `\\pos(${x},${y})\\fscx60\\fscy60\\fad(30,45)\\t(0,40,\\fscx112\\fscy112)\\t(40,65,\\fscx100\\fscy100)`
        : `\\pos(${x},${y})\\fscx75\\fscy75\\fad(30,45)\\t(0,35,\\fscx106\\fscy106)\\t(35,55,\\fscx100\\fscy100)`;
  }
}

function buildAssCardTransform(
  cx: number,
  cy: number,
  cr: { x: number; y: number; w: number; h: number },
  enterAnim: MotionExplainerEnterAnim,
  isPunch: boolean,
  kineticZoom: boolean
): string {
  if (!kineticZoom) return `\\pos(${cx},${cy})\\fad(30,45)`;
  switch (enterAnim) {
    case 'slide_up':
      return `\\move(${cx},${cy + 36},${cx},${cy},0,55)\\fad(30,45)`;
    case 'slide_left':
      return `\\move(${cx + 40},${cy},${cx},${cy},0,55)\\fad(30,45)`;
    case 'elastic_bounce':
      return `\\pos(${cx},${cy})\\fscx75\\fscy75\\fad(30,45)\\t(0,40,\\fscx108\\fscy108)\\t(40,70,\\fscx100\\fscy100)`;
    case 'draw_sweep':
      return `\\pos(${cx},${cy})\\clip(${cr.x},${cr.y},${cr.x + 8},${cr.y + cr.h})\\t(0,65,\\clip(${cr.x},${cr.y},${cr.x + cr.w},${cr.y + cr.h}))\\fad(30,45)`;
    case 'type_reveal':
      return `\\pos(${cx},${cy})\\clip(${cr.x},${cr.y},${cr.x + 8},${cr.y + cr.h})\\t(0,70,\\clip(${cr.x},${cr.y},${cr.x + cr.w},${cr.y + cr.h}))`;
    case 'zoom_blur':
      return `\\pos(${cx},${cy})\\fscx120\\fscy120\\blur5\\fad(30,45)\\t(0,60,\\fscx100\\fscy100\\blur0)`;
    case 'split_unfold':
      return `\\pos(${cx},${cy})\\fscx45\\fscy100\\fad(30,45)\\t(0,40,\\fscx106\\fscy100)\\t(40,65,\\fscx100\\fscy100)`;
    case 'kinetic_pop':
    default:
      return isPunch
        ? `\\pos(${cx},${cy})\\fscx60\\fscy60\\fad(30,45)\\t(0,40,\\fscx110\\fscy110)\\t(40,65,\\fscx100\\fscy100)`
        : `\\pos(${cx},${cy})\\fscx75\\fscy75\\fad(30,45)\\t(0,35,\\fscx105\\fscy105)\\t(35,50,\\fscx100\\fscy100)`;
  }
}

function buildKineticCaptionAssAnimTags(params: {
  x: number;
  y: number;
  inAnim: MotionExplainerCaptionInAnim;
  outAnim: MotionExplainerCaptionOutAnim;
  durMs: number;
}): string {
  const { x, y, inAnim, outAnim, durMs } = params;
  const inEnd = Math.min(65, Math.max(35, Math.round(durMs * 0.15)));
  const outDur = Math.min(70, Math.max(40, Math.round(durMs * 0.15)));
  const outStart = Math.max(inEnd + 20, durMs - outDur);

  let inTag = `\\pos(${x},${y})\\fscx75\\fscy75\\t(0,${inEnd},\\fscx108\\fscy108)\\t(${inEnd},${inEnd + 35},\\fscx100\\fscy100)`;
  switch (inAnim) {
    case 'slide_up':
      inTag = `\\move(${x},${y + 40},${x},${y},0,${inEnd})`;
      break;
    case 'slide_left':
      inTag = `\\move(${x + 50},${y},${x},${y},0,${inEnd})`;
      break;
    case 'slide_right':
      inTag = `\\move(${x - 50},${y},${x},${y},0,${inEnd})`;
      break;
    case 'zoom_in':
      inTag = `\\pos(${x},${y})\\fscx135\\fscy135\\t(0,${inEnd},\\fscx100\\fscy100)`;
      break;
    case 'elastic_drop':
      inTag = `\\move(${x},${y - 36},${x},${y},0,${inEnd})\\fscx88\\fscy88\\t(0,${inEnd},\\fscx106\\fscy106)\\t(${inEnd},${inEnd + 35},\\fscx100\\fscy100)`;
      break;
    case 'blur_focus':
      inTag = `\\pos(${x},${y})\\blur6\\fscx115\\fscy115\\t(0,${inEnd},\\blur0\\fscx100\\fscy100)`;
      break;
    case 'fade':
      inTag = `\\pos(${x},${y})`;
      break;
    case 'pop_bounce':
    default:
      inTag = `\\pos(${x},${y})\\fscx65\\fscy65\\t(0,${inEnd},\\fscx110\\fscy110)\\t(${inEnd},${inEnd + 35},\\fscx100\\fscy100)`;
      break;
  }

  let outTag = `\\fad(30,${outDur})`;
  switch (outAnim) {
    case 'zoom_out':
      outTag = `\\fad(30,${outDur})\\t(${outStart},${durMs},\\fscx75\\fscy75\\alpha&HFF&)`;
      break;
    case 'pop_out':
      outTag = `\\fad(30,${outDur})\\t(${outStart},${durMs},\\fscx120\\fscy120\\alpha&HFF&)`;
      break;
    case 'blur_out':
      outTag = `\\fad(30,${outDur})\\t(${outStart},${durMs},\\blur6\\alpha&HFF&)`;
      break;
    case 'slide_down':
    case 'slide_up':
    case 'slide_left':
    case 'slide_right':
      outTag = `\\fad(30,${outDur})\\t(${outStart},${durMs},\\fscx90\\fscy90\\alpha&HFF&)`;
      break;
    case 'fade':
    default:
      outTag = `\\fad(30,${outDur})`;
      break;
  }

  return `${inTag}${outTag}`;
}

export function generateMotionExplainerAss(
  plan: MotionExplainerPlan,
  box: MotionExplainerBox | undefined,
  themeId: MotionExplainerTheme | undefined,
  fontFamily: BengaliFontKey,
  videoWidth = 1080,
  videoHeight = 1920,
  videoDuration?: number,
  directorConfig?: Partial<MotionExplainerAutoDirectorConfig> | null,
  useGreenScreen?: boolean,
  behindPresenter?: boolean,
  skipStructuredSceneIds?: Set<string>,
  noCaptions?: boolean
): string {
  const director = resolveExplainerDirectorConfig(directorConfig, useGreenScreen);
  const aspectRatio = inferAspectRatioFromDimensions(videoWidth, videoHeight);
  const canonical = getCanonicalCanvasSize(aspectRatio);
  const defaultEnFont: EnglishFontKey =
    (plan.recommendedEnglishFont as EnglishFontKey) || ENGLISH_CAPTION_FONT;

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${canonical.w}
PlayResY: ${canonical.h}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: ExplainerShape,${fontFamily},20,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1
Style: ExplainerTitle,${fontFamily},84,&H00FFFFFF,&H00FFFFFF,&H0005070D,&H60000000,1,0,0,0,100,100,0,0,1,1.8,0,5,10,10,10,1
Style: ExplainerBody,${fontFamily},68,&H00FFFFFF,&H00FFFFFF,&H0005070D,&H60000000,1,0,0,0,100,100,0,0,1,1.8,0,4,10,10,10,1
Style: ExplainerSub,${fontFamily},46,&H0094A3B8,&H0094A3B8,&H0005070D,&H50000000,0,0,0,0,100,100,0,0,1,0,0,4,10,10,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const maxDur =
    videoDuration && videoDuration > 0.5
      ? videoDuration
      : Math.max(3, ...plan.scenes.map((s) => Number(s.end) || 0));

  const lines: string[] = [];

  for (let sIdx = 0; sIdx < plan.scenes.length; sIdx++) {
    const scene = plan.scenes[sIdx];
    const startSec = Math.max(0, Math.min(maxDur - 0.15, Number(scene.start) || 0));
    const endSec = Math.min(maxDur, Math.max(startSec + 0.3, Number(scene.end) || startSec + 2.5));
    const startAss = formatAssTime(startSec);
    const endAss = formatAssTime(endSec);

    const frame = resolveSceneDirectorFrame({
      scene,
      fallbackBox: box,
      director,
      useGreenScreen,
      behindPresenter,
      canvasW: canonical.w,
      canvasH: canonical.h,
    });
    const palette = resolveSceneVisualPalette(scene, sIdx, themeId, director);

    const isTransparent = palette.isTransparent || themeId === 'transparent';
    const isLightPaper = palette.isLightPaper;
    const cardBgBGR = hexToAssColor(palette.cardBg);
    const subCardBGR = hexToAssColor(palette.subCardBg);
    const borderBGR = hexToAssColor(palette.border);
    const accentBGR = hexToAssColor(palette.accentColor);
    const titleBGR = hexToAssColor(palette.titleColor);
    const bodyBGR = hexToAssColor(palette.bodyColor);
    const importantBGR = hexToAssColor(palette.importantColor);
    const subTextBGR = hexToAssColor(palette.subTextColor);
    const bg1BGR = hexToAssColor(palette.bg1);
    const bg2BGR = hexToAssColor(palette.bg2);

    const hasOutline = palette.outlineColor !== 'none' && palette.outlineWidth > 0;
    const outlineBGR = hasOutline ? hexToAssColor(palette.outlineColor) : '05070D';
    const safeOutlinePrefix = hasOutline
      ? `\\bord${palette.outlineWidth.toFixed(1)}\\shad${isTransparent ? '2.5' : '0'}\\3c&H${outlineBGR}&`
      : isTransparent
      ? `\\bord2.2\\shad1.5\\3c&H05070D&`
      : `\\bord0\\shad0`;

    const hasGlow = palette.glowColor !== 'none' && palette.glowStrength > 0;
    const glowBGR = hasGlow ? hexToAssColor(palette.glowColor) : accentBGR;
    const glowBlur = Math.max(3, Math.round(palette.glowStrength * 0.85));

    const sceneFont = scene.fontFamily || plan.recommendedFont || fontFamily;
    const sceneEnFont = scene.englishFontFamily || defaultEnFont;

    // Smart Mix Mode: Non-diagram segments render ONLY large, high-impact Kinetic Word/Line Captions
    if (scene.sceneKind === 'kinetic_caption') {
      const kLayout = computeKineticCaptionLayout(scene, canonical.w, canonical.h);
      const capGlowBGR = glowBGR || accentBGR;
      for (const beat of kLayout.beats) {
        const bStart = Math.max(0, Math.min(maxDur - 0.15, beat.start));
        const bEnd = Math.min(maxDur, Math.max(bStart + 0.25, beat.end));
        const bStartAss = formatAssTime(bStart);
        const bEndAss = formatAssTime(bEnd);
        const durMs = Math.max(250, Math.round((bEnd - bStart) * 1000));
        const boostFs = Math.max(beat.fontSize + 18, Math.round(beat.fontSize * kLayout.importantScale));
        const formattedLines = (beat.fittedText || beat.text).split('\n').map((line) => {
          const tokens = line.split(' ').filter(Boolean);
          return tokens
            .map((tok, idx) => {
              const trailingSpace = idx < tokens.length - 1 ? ' ' : '';
              const wf = formatAssWordWithEnglishFont(tok, sceneFont, escapeAssText, sceneEnFont);
              if (isWordImportant(tok, beat.importantWords)) {
                return `{\\fs${boostFs}\\b1\\1c&H${importantBGR}&}${wf}{\\fs${beat.fontSize}\\b1\\1c&HFFFFFF&}${trailingSpace}`;
              }
              return wf + trailingSpace;
            })
            .join('');
        });
        const capAssText = formattedLines.join('\\N');
        const animTags = buildKineticCaptionAssAnimTags({
          x: kLayout.x,
          y: kLayout.y,
          inAnim: kLayout.inAnim,
          outAnim: kLayout.outAnim,
          durMs,
        });

        lines.push(
          `Dialogue: 3,${bStartAss},${bEndAss},ExplainerTitle,,0,0,0,,{\\an5${animTags}\\fn${sceneFont}\\fs${beat.fontSize}\\1c&H${capGlowBGR}&\\1a&HA0&\\bord5\\3c&H${capGlowBGR}&\\3a&HB5&\\blur10\\shad0}${capAssText}`
        );
        lines.push(
          `Dialogue: 4,${bStartAss},${bEndAss},ExplainerTitle,,0,0,0,,{\\an5${animTags}\\fn${sceneFont}\\fs${beat.fontSize}\\1c&HFFFFFF&\\bord3.4\\3c&H05070D&\\shad2}${capAssText}`
        );
      }
      continue;
    }

    const boxRect = computeBoxRect(frame.box, canonical.w, canonical.h);
    const layout = computeMotionExplainerSceneLayout(scene, boxRect, aspectRatio);
    const boxCx = Math.round(boxRect.x + boxRect.w / 2);
    const boxCy = Math.round(boxRect.y + boxRect.h / 2);
    const is3dLayout = shouldSceneUse3dLayout(scene, director);
    const outerDepthBGR = hexToAssColor(blendExplainerHexColors(palette.cardBg, '#020617', 0.68));
    const cardDepthBGR = hexToAssColor(blendExplainerHexColors(palette.subCardBg, '#020617', 0.66));
    const accentDepthBGR = hexToAssColor(blendExplainerHexColors(palette.accentColor, '#020617', 0.56));
    const accentLightBGR = hexToAssColor(blendExplainerHexColors(palette.accentColor, '#ffffff', 0.34));

    // Layer 0: Full-Screen Studio Canvas Backdrop when shotMode is fullscreen_graphics or presenter_pip (hidden in floating clear)
    if (frame.isFullCanvasBackdrop && !isTransparent) {
      const fullCx = Math.round(canonical.w / 2);
      const fullCy = Math.round(canonical.h / 2);
      lines.push(
        `Dialogue: 0,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${fullCx},${fullCy})\\p1\\bord0\\shad0\\1c&H${bg1BGR}&\\1a&HC0&\\fad(120,90)}${buildRectPath(canonical.w + 8, canonical.h + 8)}{\\p0}`
      );
      const bandH = Math.round(canonical.h * 0.48);
      const bandCy = canonical.h - Math.round(bandH / 2);
      lines.push(
        `Dialogue: 0,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${fullCx},${bandCy})\\p1\\bord0\\shad0\\1c&H${bg2BGR}&\\1a&HC8&\\fad(120,90)}${buildRectPath(canonical.w + 8, bandH)}{\\p0}`
      );
      if (frame.pipRect) {
        const pr = frame.pipRect;
        const pCx = Math.round(pr.x + pr.w / 2);
        const pCy = Math.round(pr.y + pr.h / 2);
        lines.push(
          `Dialogue: 0,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${pCx},${pCy})\\p1\\bord2\\shad0\\1c&H${bg2BGR}&\\1a&H30&\\3c&H${accentBGR}&\\3a&H30&\\fad(120,90)}${buildRoundedBoxPath(pr.w + 8, pr.h + 8, pr.r + 2)}{\\p0}`
        );
      }
    }

    // Chromium Coded HTML/CSS/SVG Scene: skip ASS template boxes/cards/diagrams and render crisp synced spoken Bengali captions outside boxRect
    if (skipStructuredSceneIds?.has(scene.id)) {
      if (!noCaptions) {
        const capFontSize = Math.max(36, Math.round(Math.min(canonical.w, canonical.h) * 0.044));
        const capMaxW = Math.round(canonical.w * 0.88);
        const capCx = Math.round(canonical.w / 2);
        const spaceBelow = canonical.h - (boxRect.y + boxRect.h);
        const capY =
          spaceBelow >= 115
            ? Math.round(boxRect.y + boxRect.h + Math.min(82, spaceBelow * 0.45))
            : boxRect.y >= 150
            ? Math.round(boxRect.y - 54)
            : Math.round(canonical.h * 0.90);

        const sortedSlots = [...(scene.slots || [])]
          .filter((sl) => (sl.label || '').trim().length > 0)
          .sort((a, b) => (Number(a.revealAtSec) || startSec) - (Number(b.revealAtSec) || startSec));

        const capChunks: Array<{ start: number; end: number; text: string; importantWords?: string[] }> =
          [];
        if (sortedSlots.length > 0) {
          for (let ci = 0; ci < sortedSlots.length; ci++) {
            const sl = sortedSlots[ci];
            const cStart = Math.max(
              startSec,
              Math.min(endSec - 0.12, ci === 0 ? startSec : Number(sl.revealAtSec) || startSec)
            );
            const nextStart =
              ci + 1 < sortedSlots.length
                ? Math.max(cStart + 0.15, Number(sortedSlots[ci + 1].revealAtSec) || endSec)
                : endSec;
            const cEnd = Math.min(endSec, Math.max(cStart + 0.2, nextStart));
            const txt = sl.label.trim();
            if (txt) {
              capChunks.push({
                start: cStart,
                end: cEnd,
                text: txt,
                importantWords: sl.importantWords || scene.importantWords,
              });
            }
          }
        } else if ((scene.title || '').trim()) {
          capChunks.push({
            start: startSec,
            end: endSec,
            text: scene.title.trim(),
            importantWords: scene.importantWords,
          });
        }

        for (const chunk of capChunks) {
          const cStartAss = formatAssTime(chunk.start);
          const cEndAss = formatAssTime(chunk.end);
          const fitted = fitExplainerText(chunk.text, capMaxW, capFontSize, 2);
          const capFmt = formatAssMultilineExplainerText(
            fitted.text,
            sceneFont,
            sceneEnFont,
            capFontSize,
            'FFFFFF',
            importantBGR,
            chunk.importantWords,
            false
          );
          const anim = `\\pos(${capCx},${capY})\\fscx92\\fscy92\\t(0,95,\\fscx100\\fscy100)\\fad(35,45)`;
          if (hasGlow) {
            lines.push(
              `Dialogue: 5,${cStartAss},${cEndAss},ExplainerTitle,,0,0,0,,{\\an5${anim}\\fn${sceneFont}\\fs${capFontSize}\\1c&H${glowBGR}&\\1a&HA5&\\bord5\\3c&H${glowBGR}&\\3a&HB5&\\blur8\\shad0}${capFmt.assText}`
            );
          }
          lines.push(
            `Dialogue: 6,${cStartAss},${cEndAss},ExplainerTitle,,0,0,0,,{\\an5${anim}\\fn${sceneFont}\\fs${capFontSize}\\1c&HFFFFFF&\\bord3.2\\3c&H05070D&\\shad1.6}${capFmt.assText}`
          );
        }
      }
      continue;
    }

    // Layer 1: Outer Explainer Container Backdrop + Border (only when NOT floating clear)
    if (!isTransparent) {
      const boxAlpha = 'BE';
      const framePath = buildRoundedBoxPath(boxRect.w, boxRect.h, boxRect.r);
      if (is3dLayout) {
        lines.push(
          `Dialogue: 0,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${boxCx + 5},${boxCy + 6})\\p1\\bord0\\shad0\\1c&H${outerDepthBGR}&\\1a&H55&\\fad(150,110)}${framePath}{\\p0}`
        );
      }
      lines.push(
        `Dialogue: 1,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${boxCx},${boxCy})\\p1\\bord1.5\\shad0\\1c&H${cardBgBGR}&\\1a&H${boxAlpha}&\\3c&H${borderBGR}&\\3a&H${is3dLayout ? '60' : '85'}&\\fad(150,110)}${framePath}{\\p0}`
      );

      // Accent Top Highlight Bar (sweep grow!) & Subtle Header Divider
      const barCx = Math.round(layout.accentBarRect.x + layout.accentBarRect.w / 2);
      const barCy = Math.round(layout.accentBarRect.y + layout.accentBarRect.h / 2);
      lines.push(
        `Dialogue: 1,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${barCx},${barCy})\\p1\\bord0\\1c&H${accentBGR}&\\1a&H20&\\fscx12\\t(0,320,\\fscx100)\\fad(120,100)}${buildRoundedBoxPath(layout.accentBarRect.w, 3, 1)}{\\p0}`
      );

      if (scene.template !== 'headline') {
        const divW = Math.round(boxRect.w * 0.88);
        const divCx = Math.round(boxRect.x + boxRect.w / 2);
        lines.push(
          `Dialogue: 1,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${divCx},${layout.dividerY})\\p1\\bord0\\1c&HFFFFFF&\\1a&HD5&\\fad(150,110)}${buildRectPath(divW, 1)}{\\p0}`
        );
      }
    }

    // Layer 2: Timeline Spine
    if (layout.timelineSpine) {
      const sp = layout.timelineSpine;
      const spineH = Math.max(8, Math.round(sp.y2 - sp.y1));
      const spineCy = Math.round(sp.y1 + spineH / 2);
      lines.push(
        `Dialogue: 2,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${sp.x1},${spineCy})\\p1\\bord0\\1c&H${accentBGR}&\\1a&H70&\\fscy15\\t(0,380,\\fscy100)\\fad(140,110)}${buildRectPath(sp.thickness, spineH)}{\\p0}`
      );
    }

    // Layer 2: Matrix 2x2 Crosshair Dividers
    if (layout.matrixGuides) {
      const mg = layout.matrixGuides;
      const vH = Math.max(20, mg.y2 - mg.y1);
      const vCy = Math.round(mg.y1 + vH / 2);
      lines.push(
        `Dialogue: 2,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${mg.cx},${vCy})\\p1\\bord0\\1c&H${borderBGR}&\\1a&H78&\\fad(160,110)}${buildRectPath(3, vH)}{\\p0}`
      );
      if (mg.hasHorizontal) {
        const hW = Math.max(20, mg.x2 - mg.x1);
        const hCx = Math.round(mg.x1 + hW / 2);
        lines.push(
          `Dialogue: 2,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${hCx},${mg.cy})\\p1\\bord0\\1c&H${borderBGR}&\\1a&H78&\\fad(160,110)}${buildRectPath(hW, 3)}{\\p0}`
        );
      }
    }

    // Layer 2: Hub & Spoke Radial Connector Lines + Central Hub Circle
    if (layout.hubSpokeMeta) {
      const hs = layout.hubSpokeMeta;
      for (const spk of hs.spokes) {
        const ln = buildCenteredLinePath(spk.x1, spk.y1, spk.x2, spk.y2, 4);
        lines.push(
          `Dialogue: 2,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${ln.cx},${ln.cy})\\p1\\bord0\\1c&H${accentBGR}&\\1a&H65&\\fad(180,100)}${ln.path}{\\p0}`
        );
      }
      const d = hs.centerRadius * 2;
      if (is3dLayout) {
        lines.push(
          `Dialogue: 2,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${hs.centerX + 4},${hs.centerY + 6})\\p1\\bord0\\1c&H${accentDepthBGR}&\\1a&H18&\\fad(140,100)}${buildRoundedBoxPath(d, d, hs.centerRadius)}{\\p0}`
        );
      }
      lines.push(
        `Dialogue: 2,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${hs.centerX},${hs.centerY})\\p1\\bord3\\1c&H${subCardBGR}&\\1a&H08&\\3c&H${accentBGR}&\\3a&H15&\\fad(140,100)}${buildRoundedBoxPath(d, d, hs.centerRadius)}{\\p0}`
      );
    }

    // Layer 4: Title (with full 8-animation repertoire & optional backlit glow layer) & Subtitle
    const titleFitText =
      layout.titleSpec.fittedText ??
      fitExplainerText(scene.title, layout.titleSpec.maxW, layout.titleSpec.fontSize, 2).text;
    const titleFitFont = layout.titleSpec.fontSize;
    const titleAn = layout.titleSpec.align === 'center' ? 5 : 4;
    const titleFmt = formatAssMultilineExplainerText(
      titleFitText,
      sceneFont,
      sceneEnFont,
      titleFitFont,
      titleBGR,
      importantBGR,
      scene.importantWords,
      false
    );
    const sceneEnterAnim = scene.enterAnim || palette.enterAnim;
    const titlePlacement = buildAssPlacementAndAnim({
      x: layout.titleSpec.x,
      y: layout.titleSpec.y,
      align: layout.titleSpec.align,
      maxW: layout.titleSpec.maxW,
      fontSize: titleFitFont,
      linesCount: layout.titleSpec.fittedLines?.length || 1,
      enterAnim: sceneEnterAnim,
      kineticZoom: director.autoKineticZoom,
      isPunch: scene.template === 'headline' || titleFmt.hasImportantMatch,
    });

    if (hasGlow) {
      const titleGlowFmt = formatAssMultilineExplainerText(
        titleFitText,
        sceneFont,
        sceneEnFont,
        titleFitFont,
        glowBGR,
        glowBGR,
        scene.importantWords,
        true
      );
      lines.push(
        `Dialogue: 3,${startAss},${endAss},ExplainerTitle,,0,0,0,,{\\an${titleAn}${titlePlacement}\\fn${sceneFont}\\fs${titleFitFont}\\1c&H${glowBGR}&\\1a&H96&\\bord${Math.max(2, Math.round(palette.glowStrength * 0.45))}\\3c&H${glowBGR}&\\3a&HAA&\\blur${glowBlur}\\shad0}${titleGlowFmt.assText}`
      );
    }

    if (scene.topHeadline3d) {
      const steps = [4, 3, 2, 1];
      for (const step of steps) {
        const dx = step * 1.8;
        const dy = step * 2.4;
        const extrudeColor = step >= 3 ? '1e293b' : '334155';
        const stepPlacement = buildAssPlacementAndAnim({
          x: Math.round(layout.titleSpec.x + dx),
          y: Math.round(layout.titleSpec.y + dy),
          align: layout.titleSpec.align,
          maxW: layout.titleSpec.maxW,
          fontSize: titleFitFont,
          linesCount: layout.titleSpec.fittedLines?.length || 1,
          enterAnim: sceneEnterAnim,
          kineticZoom: director.autoKineticZoom,
          isPunch: scene.template === 'headline' || titleFmt.hasImportantMatch,
        });
        lines.push(
          `Dialogue: 3,${startAss},${endAss},ExplainerTitle,,0,0,0,,{\\an${titleAn}${stepPlacement}\\fn${sceneFont}\\fs${titleFitFont}\\1c&H${extrudeColor}&\\3c&H05070D&\\bord2\\shad1}${titleFmt.assText}`
        );
      }
    }

    lines.push(
      `Dialogue: 4,${startAss},${endAss},ExplainerTitle,,0,0,0,,{\\an${titleAn}${titlePlacement}\\fn${sceneFont}\\fs${titleFitFont}\\1c&H${titleBGR}&${safeOutlinePrefix}}${titleFmt.assText}`
    );

    if (layout.subtitleSpec && scene.subtitle) {
      const subFitText =
        layout.subtitleSpec.fittedText ??
        fitExplainerText(scene.subtitle, layout.subtitleSpec.maxW, layout.subtitleSpec.fontSize, 1).text;
      const subFitFont = layout.subtitleSpec.fontSize;
      const subAn = layout.subtitleSpec.align === 'center' ? 5 : 4;
      const subFmt = formatAssMultilineExplainerText(
        subFitText,
        sceneFont,
        sceneEnFont,
        subFitFont,
        subTextBGR,
        importantBGR,
        scene.importantWords,
        false
      );
      lines.push(
        `Dialogue: 4,${startAss},${endAss},ExplainerSub,,0,0,0,,{\\an${subAn}\\move(${layout.subtitleSpec.x},${layout.subtitleSpec.y + 24},${layout.subtitleSpec.x},${layout.subtitleSpec.y},0,55)\\fn${sceneFont}\\fs${subFitFont}\\1c&H${subTextBGR}&\\fad(30,45)}${subFmt.assText}`
      );
    }

    // Layer 3b: Stat Highlight Animated Progress Bar
    if (layout.statBar) {
      const sb = layout.statBar;
      const sbReveal = Math.max(startSec, Math.min(endSec - 0.08, sb.revealAtSec - 0.03));
      const sbStartAss = formatAssTime(sbReveal);
      const trackCx = Math.round(sb.x + sb.w / 2);
      const trackCy = Math.round(sb.y + sb.h / 2);
      const fillW = Math.max(sb.h, Math.round(sb.w * (sb.percent / 100)));

      if (sb.labelText && sb.labelText.trim()) {
        const statFitText =
          sb.labelPos.fittedText ??
          fitExplainerText(sb.labelText, sb.labelPos.maxW, sb.labelPos.fontSize, 1).text;
        const statFmt = formatAssMultilineExplainerText(
          statFitText,
          sceneFont,
          sceneEnFont,
          sb.labelPos.fontSize,
          titleBGR,
          importantBGR,
          scene.importantWords
        );
        lines.push(
          `Dialogue: 4,${sbStartAss},${endAss},ExplainerBody,,0,0,0,,{\\an4\\pos(${sb.labelPos.x},${sb.labelPos.y})\\fn${sceneFont}\\fs${sb.labelPos.fontSize}\\1c&H${titleBGR}&${safeOutlinePrefix}\\fad(30,45)}${statFmt.assText}`
        );
      }
      const pctZoom = director.autoKineticZoom
        ? `\\fscx130\\fscy130\\fad(30,45)\\t(0,35,\\fscx95\\fscy95)\\t(35,65,\\fscx100\\fscy100)`
        : `\\fad(30,45)`;
      lines.push(
        `Dialogue: 4,${sbStartAss},${endAss},ExplainerTitle,,0,0,0,,{\\an6\\pos(${sb.percentPos.x},${sb.percentPos.y})\\fn${sceneEnFont}\\fs${sb.percentPos.fontSize}\\1c&H${importantBGR}&${safeOutlinePrefix}${pctZoom}}${sb.percent}%`
      );

      if (is3dLayout) {
        lines.push(
          `Dialogue: 1,${sbStartAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${trackCx},${trackCy + 5})\\p1\\bord0\\1c&H${cardDepthBGR}&\\1a&H28&\\fad(30,45)}${buildRoundedBoxPath(sb.w, sb.h, sb.r)}{\\p0}`
        );
      }
      lines.push(
        `Dialogue: 2,${sbStartAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${trackCx},${trackCy})\\p1\\bord1\\1c&H${subCardBGR}&\\1a&H28&\\3c&H${borderBGR}&\\3a&H80&\\fad(30,45)}${buildRoundedBoxPath(sb.w, sb.h, sb.r)}{\\p0}`
      );
      lines.push(
        `Dialogue: 3,${sbStartAss},${endAss},ExplainerShape,,0,0,0,,{\\an4\\pos(${sb.x},${trackCy})\\p1\\bord0\\1c&H${accentBGR}&\\1a&H08&\\fscx10\\t(0,85,\\fscx100)\\fad(30,45)}${buildRoundedBoxPath(fillW, sb.h, sb.r)}{\\p0}`
      );
      if (is3dLayout) {
        const bevelH = Math.max(3, Math.round(sb.h * 0.28));
        const bevelY = Math.round(trackCy - sb.h * 0.26);
        lines.push(
          `Dialogue: 3,${sbStartAss},${endAss},ExplainerShape,,0,0,0,,{\\an4\\pos(${sb.x},${bevelY})\\p1\\bord0\\1c&H${accentLightBGR}&\\1a&H65&\\fscx10\\t(0,85,\\fscx100)\\fad(30,45)}${buildRoundedBoxPath(fillW, bevelH, Math.max(1, Math.round(sb.r / 2)))}{\\p0}`
        );
      }
    }

    // Layer 3c: Donut Gauge Radial Ring Chart
    if (layout.donutGauge) {
      const dg = layout.donutGauge;
      const dgReveal = Math.max(startSec, Math.min(endSec - 0.08, dg.revealAtSec - 0.03));
      const dgStartAss = formatAssTime(dgReveal);
      const ringTrack = buildDonutArcAssPath(dg.outerR, dg.innerR, 100);
      const ringFill = buildDonutArcAssPath(dg.outerR, dg.innerR, dg.percent);

      if (is3dLayout) {
        lines.push(
          `Dialogue: 2,${dgStartAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${dg.cx + 3},${dg.cy + 7})\\p1\\bord0\\1c&H${cardDepthBGR}&\\1a&H28&\\fad(30,45)}${ringTrack}{\\p0}`
        );
        lines.push(
          `Dialogue: 2,${dgStartAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${dg.cx + 3},${dg.cy + 7})\\p1\\bord0\\1c&H${accentDepthBGR}&\\1a&H12&\\fscx75\\fscy75\\t(0,85,\\fscx100\\fscy100)\\fad(30,45)}${ringFill}{\\p0}`
        );
      }
      lines.push(
        `Dialogue: 2,${dgStartAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${dg.cx},${dg.cy})\\p1\\bord0\\1c&H${subCardBGR}&\\1a&H40&\\fad(30,45)}${ringTrack}{\\p0}`
      );
      lines.push(
        `Dialogue: 3,${dgStartAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${dg.cx},${dg.cy})\\p1\\bord0\\1c&H${accentBGR}&\\1a&H08&\\fscx75\\fscy75\\t(0,85,\\fscx100\\fscy100)\\fad(30,45)}${ringFill}{\\p0}`
      );
      const pctZoom = director.autoKineticZoom
        ? `\\fscx130\\fscy130\\fad(30,45)\\t(0,35,\\fscx95\\fscy95)\\t(35,65,\\fscx100\\fscy100)`
        : `\\fad(30,45)`;
      lines.push(
        `Dialogue: 4,${dgStartAss},${endAss},ExplainerTitle,,0,0,0,,{\\an5\\pos(${dg.percentPos.x},${dg.percentPos.y})\\fn${sceneEnFont}\\fs${dg.percentPos.fontSize}\\1c&H${importantBGR}&${safeOutlinePrefix}${pctZoom}}${dg.percent}%`
      );

      if (dg.labelText && dg.labelText.trim()) {
        const lblFit =
          dg.labelPos.fittedText ??
          fitExplainerText(dg.labelText, dg.labelPos.maxW, dg.labelPos.fontSize, 1).text;
        const lblFmt = formatAssMultilineExplainerText(
          lblFit,
          sceneFont,
          sceneEnFont,
          dg.labelPos.fontSize,
          titleBGR,
          importantBGR,
          scene.importantWords
        );
        lines.push(
          `Dialogue: 4,${dgStartAss},${endAss},ExplainerBody,,0,0,0,,{\\an5\\pos(${dg.labelPos.x},${dg.labelPos.y})\\fn${sceneFont}\\fs${dg.labelPos.fontSize}\\1c&H${titleBGR}&${safeOutlinePrefix}\\fad(30,45)}${lblFmt.assText}`
        );
      }
    }

    // Layer 2b: Quote Card Decorative Giant Quotation Marks
    if (layout.quoteMeta) {
      const qm = layout.quoteMeta;
      lines.push(
        `Dialogue: 4,${startAss},${endAss},ExplainerTitle,,0,0,0,,{\\an5\\pos(${qm.openQuote.x},${qm.openQuote.y})\\fn${sceneEnFont}\\fs${qm.openQuote.sizePx}\\1c&H${accentBGR}&\\1a&H50&\\fad(30,45)}“`
      );
      if (qm.closeQuote) {
        lines.push(
          `Dialogue: 4,${startAss},${endAss},ExplainerTitle,,0,0,0,,{\\an5\\pos(${qm.closeQuote.x},${qm.closeQuote.y})\\fn${sceneEnFont}\\fs${qm.closeQuote.sizePx}\\1c&H${accentBGR}&\\1a&H50&\\fad(30,45)}”`
        );
      }
    }

    // Layer 2c: Progressive Stepper Vertical Track & Milestone Badges
    if (layout.stepperMeta) {
      const st = layout.stepperMeta;
      const trackH = Math.max(8, st.trackY2 - st.trackY1);
      const trackCy = Math.round(st.trackY1 + trackH / 2);
      lines.push(
        `Dialogue: 2,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${st.trackX},${trackCy})\\p1\\bord0\\1c&H${accentBGR}&\\1a&H70&\\fscy10\\t(0,65,\\fscy100)\\fad(30,45)}${buildRectPath(st.thickness, trackH)}{\\p0}`
      );
      for (const step of st.steps) {
        const d = step.radius * 2;
        const stepSlot = layout.slots[step.slotIndex];
        const stepRev = stepSlot ? Math.max(startSec, Math.min(endSec - 0.08, stepSlot.revealAtSec - 0.03)) : startSec;
        const stepAss = formatAssTime(stepRev);
        lines.push(
          `Dialogue: 3,${stepAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${step.cx},${step.cy})\\p1\\bord2\\1c&H${subCardBGR}&\\1a&H10&\\3c&H${accentBGR}&\\3a&H20&\\fscx50\\fscy50\\t(0,60,\\fscx100\\fscy100)\\fad(30,45)}${buildRoundedBoxPath(d, d, step.radius)}{\\p0}`
        );
        lines.push(
          `Dialogue: 4,${stepAss},${endAss},ExplainerTitle,,0,0,0,,{\\an5\\pos(${step.cx},${step.cy})\\fn${sceneEnFont}\\fs${Math.round(step.radius * 1.05)}\\b1\\1c&H${importantBGR}&\\fad(30,45)}${step.stepNumber}`
        );
      }
    }

    // Layer 2d: Mind Map Radial Branch Connectors & Center Node
    if (layout.mindMapMeta) {
      const mm = layout.mindMapMeta;
      for (const br of mm.branches) {
        const ln = buildCenteredLinePath(br.x1, br.y1, br.x2, br.y2, 3);
        lines.push(
          `Dialogue: 2,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${ln.cx},${ln.cy})\\p1\\bord0\\1c&H${accentBGR}&\\1a&H65&\\fad(30,45)}${ln.path}{\\p0}`
        );
      }
      const cR = clamp(Math.round(mm.centerH * 0.28), 12, 28);
      lines.push(
        `Dialogue: 3,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${mm.centerX},${mm.centerY})\\p1\\bord2\\1c&H${subCardBGR}&\\1a&H10&\\3c&H${accentBGR}&\\3a&H15&\\fad(30,45)}${buildRoundedBoxPath(mm.centerW, mm.centerH, cR)}{\\p0}`
      );
      const ctFit = mm.centerTitleSpec.fittedText ?? fitExplainerText(scene.title, mm.centerTitleSpec.maxW, mm.centerTitleSpec.fontSize, 2).text;
      const ctFmt = formatAssMultilineExplainerText(ctFit, sceneFont, sceneEnFont, mm.centerTitleSpec.fontSize, titleBGR, importantBGR, scene.importantWords, false);
      lines.push(
        `Dialogue: 4,${startAss},${endAss},ExplainerTitle,,0,0,0,,{\\an5\\pos(${mm.centerX},${mm.centerY})\\fn${sceneFont}\\fs${mm.centerTitleSpec.fontSize}\\1c&H${titleBGR}&${safeOutlinePrefix}\\fad(30,45)}${ctFmt.assText}`
      );
    }

    // Layer 2e: Pyramid Hierarchy Decorative Tiers & Badges
    if (layout.pyramidMeta) {
      const pm = layout.pyramidMeta;
      for (const t of pm.tiers) {
        const slotItem = layout.slots[t.slotIndex];
        const tRev = slotItem ? Math.max(startSec, Math.min(endSec - 0.08, slotItem.revealAtSec - 0.03)) : startSec;
        const tAss = formatAssTime(tRev);
        const bW = 30;
        const bH = 18;
        const bCx = t.x + 19;
        const bCy = t.y + 13;
        lines.push(
          `Dialogue: 4,${tAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${bCx},${bCy})\\p1\\bord1\\1c&H${accentBGR}&\\1a&H20&\\3c&H${accentBGR}&\\3a&H60&\\fad(30,45)}${buildRoundedBoxPath(bW, bH, 6)}{\\p0}`
        );
        lines.push(
          `Dialogue: 4,${tAss},${endAss},ExplainerTitle,,0,0,0,,{\\an5\\pos(${bCx},${bCy})\\fn${sceneEnFont}\\fs12\\b1\\1c&H${importantBGR}&\\fad(30,45)}L${t.levelNum}`
        );
      }
    }

    // Layer 2f: Cycle Loop Revolving Orbit Path & Directional Connectors
    if (layout.cycleMeta) {
      const cm = layout.cycleMeta;
      const orbitD = cm.radius * 2;
      lines.push(
        `Dialogue: 2,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${cm.centerX},${cm.centerY})\\p1\\bord2\\1c&H000000&\\1a&HFF&\\3c&H${accentBGR}&\\3a&H75&\\fad(30,45)}${buildRoundedBoxPath(orbitD, orbitD, cm.radius)}{\\p0}`
      );
      for (const arr of cm.arrows) {
        lines.push(
          `Dialogue: 3,${startAss},${endAss},ExplainerTitle,,0,0,0,,{\\an5\\pos(${arr.arrowCx},${arr.arrowCy})\\fn${sceneEnFont}\\fs20\\frz${arr.angleDeg}\\1c&H${importantBGR}&\\fad(30,45)}➔`
        );
      }
    }

    // Layer 2g: Funnel Pipeline Stage Number Badges
    if (layout.funnelMeta) {
      const fm = layout.funnelMeta;
      for (const st of fm.stages) {
        const slotItem = layout.slots[st.slotIndex];
        const fRev = slotItem ? Math.max(startSec, Math.min(endSec - 0.08, slotItem.revealAtSec - 0.03)) : startSec;
        const fAss = formatAssTime(fRev);
        const bW = 30;
        const bH = 18;
        const bCx = st.x + 19;
        const bCy = st.y + 13;
        const stNumStr = String(st.stageIndex + 1).padStart(2, '0');
        lines.push(
          `Dialogue: 4,${fAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${bCx},${bCy})\\p1\\bord1\\1c&H${accentBGR}&\\1a&H20&\\3c&H${accentBGR}&\\3a&H60&\\fad(30,45)}${buildRoundedBoxPath(bW, bH, 5)}{\\p0}`
        );
        lines.push(
          `Dialogue: 4,${fAss},${endAss},ExplainerTitle,,0,0,0,,{\\an5\\pos(${bCx},${bCy})\\fn${sceneEnFont}\\fs12\\b1\\1c&H${importantBGR}&\\fad(30,45)}${stNumStr}`
        );
      }
    }

    // Layer 2h: Versus Battle Central Glowing "VS" Badge
    if (layout.versusMeta) {
      const vm = layout.versusMeta;
      const vsR = vm.badgeRadius;
      const vsD = vsR * 2;
      if (vm.dividerX !== undefined) {
        const divH = Math.round(boxRect.h * 0.76);
        lines.push(
          `Dialogue: 2,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${vm.dividerX},${vm.vsBadgeCy})\\p1\\bord0\\1c&HFFFFFF&\\1a&HD0&\\fad(30,45)}${buildRectPath(2, divH)}{\\p0}`
        );
      } else if (vm.dividerY !== undefined) {
        const divW = Math.round(boxRect.w * 0.76);
        lines.push(
          `Dialogue: 2,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${vm.vsBadgeCx},${vm.dividerY})\\p1\\bord0\\1c&HFFFFFF&\\1a&HD0&\\fad(30,45)}${buildRectPath(divW, 2)}{\\p0}`
        );
      }
      if (is3dLayout) {
        lines.push(
          `Dialogue: 3,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${vm.vsBadgeCx + 3},${vm.vsBadgeCy + 5})\\p1\\bord0\\1c&H${accentDepthBGR}&\\1a&H20&\\fad(30,45)}${buildRoundedBoxPath(vsD, vsD, vsR)}{\\p0}`
        );
      }
      lines.push(
        `Dialogue: 3,${startAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${vm.vsBadgeCx},${vm.vsBadgeCy})\\p1\\bord3\\1c&H${subCardBGR}&\\1a&H08&\\3c&H${importantBGR}&\\3a&H10&\\fscx40\\fscy40\\t(0,65,\\fscx100\\fscy100)\\fad(30,45)}${buildRoundedBoxPath(vsD, vsD, vsR)}{\\p0}`
      );
      lines.push(
        `Dialogue: 4,${startAss},${endAss},ExplainerTitle,,0,0,0,,{\\an5\\pos(${vm.vsBadgeCx},${vm.vsBadgeCy})\\fn${sceneEnFont}\\fs${Math.round(vsR * 0.95)}\\b1\\1c&HFFFFFF&\\fad(30,45)}VS`
      );
    }

    // Layer 2i: Progress Meter Animated Growth Bar
    if (layout.progressMeter) {
      const pm = layout.progressMeter;
      const pmReveal = Math.max(startSec, Math.min(endSec - 0.08, pm.revealAtSec - 0.03));
      const pmStartAss = formatAssTime(pmReveal);
      const trackCx = Math.round(pm.x + pm.w / 2);
      const trackCy = Math.round(pm.y + pm.h / 2);
      const fillW = Math.max(pm.h, Math.round(pm.w * (pm.percent / 100)));

      if (pm.labelText && pm.labelText.trim()) {
        const statFitText =
          pm.labelPos.fittedText ??
          fitExplainerText(pm.labelText, pm.labelPos.maxW, pm.labelPos.fontSize, 1).text;
        const statFmt = formatAssMultilineExplainerText(
          statFitText,
          sceneFont,
          sceneEnFont,
          pm.labelPos.fontSize,
          titleBGR,
          importantBGR,
          scene.importantWords
        );
        lines.push(
          `Dialogue: 4,${pmStartAss},${endAss},ExplainerBody,,0,0,0,,{\\an4\\pos(${pm.labelPos.x},${pm.labelPos.y})\\fn${sceneFont}\\fs${pm.labelPos.fontSize}\\1c&H${titleBGR}&${safeOutlinePrefix}\\fad(30,45)}${statFmt.assText}`
        );
      }
      const pctZoom = director.autoKineticZoom
        ? `\\fscx130\\fscy130\\fad(30,45)\\t(0,35,\\fscx95\\fscy95)\\t(35,65,\\fscx100\\fscy100)`
        : `\\fad(30,45)`;
      lines.push(
        `Dialogue: 4,${pmStartAss},${endAss},ExplainerTitle,,0,0,0,,{\\an6\\pos(${pm.percentPos.x},${pm.percentPos.y})\\fn${sceneEnFont}\\fs${pm.percentPos.fontSize}\\1c&H${importantBGR}&${safeOutlinePrefix}${pctZoom}}${pm.percent}%`
      );

      if (is3dLayout) {
        lines.push(
          `Dialogue: 1,${pmStartAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${trackCx},${trackCy + 5})\\p1\\bord0\\1c&H${cardDepthBGR}&\\1a&H28&\\fad(30,45)}${buildRoundedBoxPath(pm.w, pm.h, pm.r)}{\\p0}`
        );
      }
      lines.push(
        `Dialogue: 2,${pmStartAss},${endAss},ExplainerShape,,0,0,0,,{\\an5\\pos(${trackCx},${trackCy})\\p1\\bord1\\1c&H${subCardBGR}&\\1a&H28&\\3c&H${borderBGR}&\\3a&H80&\\fad(30,45)}${buildRoundedBoxPath(pm.w, pm.h, pm.r)}{\\p0}`
      );
      lines.push(
        `Dialogue: 3,${pmStartAss},${endAss},ExplainerShape,,0,0,0,,{\\an4\\pos(${pm.x},${trackCy})\\p1\\bord0\\1c&H${accentBGR}&\\1a&H08&\\fscx10\\t(0,85,\\fscx100)\\fad(30,45)}${buildRoundedBoxPath(fillW, pm.h, pm.r)}{\\p0}`
      );
    }

    // Layer 4: Visual Slot Cards & Labels
    for (let i = 0; i < layout.slots.length; i++) {
      const slotItem = layout.slots[i];
      const reveal = Math.max(startSec, Math.min(endSec - 0.08, slotItem.revealAtSec - 0.03));
      const slotStartAss = formatAssTime(reveal);
      const slotFont = slotItem.slot.fontFamily || sceneFont;
      const slotEnFont = slotItem.slot.englishFontFamily || sceneEnFont;
      const slotEnter = slotItem.slot.enterAnim || palette.enterAnim;
      const slotColorBGR = slotItem.slot.textColor
        ? hexToAssColor(slotItem.slot.textColor)
        : bodyBGR;

      const isShowcaseScene = scene.template === 'image_showcase';
      const shouldDrawLabel =
        !(
          scene.template === 'headline' &&
          i === 0 &&
          (slotItem.slot.label || '').trim() === (scene.title || '').trim()
        ) &&
        !(
          isShowcaseScene &&
          i === 0 &&
          (slotItem.slot.label || '').trim() === (scene.title || '').trim()
        );
      const hasCustomImg = Boolean(slotItem.slot.customImageDataUrl);
      const mf = slotItem.mediaFrame;
      const lp = slotItem.labelPos;
      const labelFitText =
        lp.fittedText ?? fitExplainerText(slotItem.slot.label, lp.maxW, lp.fontSize, 2).text;
      const labelFmt = formatAssMultilineExplainerText(
        labelFitText,
        slotFont,
        slotEnFont,
        lp.fontSize,
        slotColorBGR,
        importantBGR,
        slotItem.slot.importantWords
      );
      const isPunchSlot = Boolean(slotItem.slot.isImportant) || labelFmt.hasImportantMatch;

      if (!isTransparent && !(isShowcaseScene && i === 0)) {
        const cr = slotItem.cardRect;
        const scx = Math.round(cr.x + cr.w / 2);
        const scy = Math.round(cr.y + cr.h / 2);
        const subAlpha = layout.isBeforeAfter ? 'D8' : 'D0';
        const punchFillHex = blendHexColors(
          palette.subCardBg,
          palette.accentColor,
          0.14
        );
        const isDuelBattle = scene.template === 'versus_battle';
        const cardFillBGR = layout.isBeforeAfter
          ? i === 0
            ? hexToAssColor('#fb7185')
            : hexToAssColor('#2dd4bf')
          : isDuelBattle
          ? i === 0
            ? hexToAssColor('#06b6d4')
            : hexToAssColor('#f43f5e')
          : isPunchSlot
          ? hexToAssColor(punchFillHex)
          : subCardBGR;
        const cardBorderBGR = layout.isBeforeAfter
          ? i === 0
            ? hexToAssColor('#fb7185')
            : hexToAssColor('#2dd4bf')
          : isDuelBattle
          ? i === 0
            ? hexToAssColor('#06b6d4')
            : hexToAssColor('#f43f5e')
          : isPunchSlot
          ? accentBGR
          : borderBGR;
        const cardBorderWidth = isDuelBattle ? '1.8' : '1.2';
        const cardBorderAlpha = (isPunchSlot || isDuelBattle) && !layout.isBeforeAfter ? '50' : '85';

        const depthCardAnim = buildAssCardTransform(
          scx + 4,
          scy + 5,
          { x: cr.x + 4, y: cr.y + 5, w: cr.w, h: cr.h },
          slotEnter,
          isPunchSlot,
          director.autoKineticZoom
        );
        const mainCardAnim = buildAssCardTransform(
          scx,
          scy,
          cr,
          slotEnter,
          isPunchSlot,
          director.autoKineticZoom
        );

        if (is3dLayout) {
          const slotDepthBGR = layout.isBeforeAfter
            ? hexToAssColor(i === 0 ? '#881337' : '#115e59')
            : cardDepthBGR;
          lines.push(
            `Dialogue: 1,${slotStartAss},${endAss},ExplainerShape,,0,0,0,,{\\an5${depthCardAnim}\\p1\\bord0\\1c&H${slotDepthBGR}&\\1a&H38&}${buildRoundedBoxPath(cr.w, cr.h, cr.r)}{\\p0}`
          );
        }
        lines.push(
          `Dialogue: 2,${slotStartAss},${endAss},ExplainerShape,,0,0,0,,{\\an5${mainCardAnim}\\p1\\bord${cardBorderWidth}\\1c&H${cardFillBGR}&\\1a&H${subAlpha}&\\3c&H${cardBorderBGR}&\\3a&H${cardBorderAlpha}&}${buildRoundedBoxPath(cr.w, cr.h, cr.r)}{\\p0}`
        );
      }

      // Template Media Placeholder / Large Hero Showcase Border
      if (mf && (mf.isPlaceholder || (isShowcaseScene && i === 0 && mf.isLarge))) {
        const mfCx = Math.round(mf.x + mf.w / 2);
        const mfCy = Math.round(mf.y + mf.h / 2);
        const mfBord = mf.isPlaceholder ? (mf.isLarge ? '3.2' : '2.4') : mf.isLarge ? '2.8' : '1.5';
        const mfFillAlpha = mf.isPlaceholder ? 'EC' : mf.isLarge ? (isTransparent ? 'FF' : '58') : 'FF';
        const mfFillColor = mf.isPlaceholder ? accentBGR : cardBgBGR;
        const mfBordAlpha = mf.isPlaceholder ? '24' : mf.isLarge ? '30' : '55';
        const mfAnim = buildAssCardTransform(
          mfCx,
          mfCy,
          mf,
          slotEnter,
          isPunchSlot,
          director.autoKineticZoom
        );
        if (is3dLayout) {
          const mfDepthBGR = hasCustomImg && mf.isLarge ? accentDepthBGR : cardDepthBGR;
          const mfDepthAnim = buildAssCardTransform(
            mfCx + 5,
            mfCy + 6,
            { x: mf.x + 5, y: mf.y + 6, w: mf.w, h: mf.h },
            slotEnter,
            isPunchSlot,
            director.autoKineticZoom
          );
          lines.push(
            `Dialogue: 1,${slotStartAss},${endAss},ExplainerShape,,0,0,0,,{\\an5${mfDepthAnim}\\p1\\bord0\\1c&H${mfDepthBGR}&\\1a&H34&}${buildRoundedBoxPath(mf.w, mf.h, mf.r)}{\\p0}`
          );
        }
        lines.push(
          `Dialogue: 2,${slotStartAss},${endAss},ExplainerShape,,0,0,0,,{\\an5${mfAnim}\\p1\\bord${mfBord}\\1c&H${mfFillColor}&\\1a&H${mfFillAlpha}&\\3c&H${accentBGR}&\\3a&H${mfBordAlpha}&}${buildRoundedBoxPath(mf.w, mf.h, mf.r)}{\\p0}`
        );
      }

      if (shouldDrawLabel && slotItem.slot.label) {
        const alignNum = lp.align === 'center' ? 5 : lp.align === 'right' ? 6 : 4;
        const slotPlacement = buildAssPlacementAndAnim({
          x: lp.x,
          y: lp.y,
          align: lp.align,
          maxW: lp.maxW,
          fontSize: lp.fontSize,
          linesCount: lp.fittedLines?.length || 1,
          enterAnim: slotEnter,
          kineticZoom: director.autoKineticZoom,
          isPunch: isPunchSlot,
        });

        if (hasGlow && isPunchSlot) {
          const glowSlotFmt = formatAssMultilineExplainerText(
            labelFitText,
            slotFont,
            slotEnFont,
            lp.fontSize,
            glowBGR,
            glowBGR,
            slotItem.slot.importantWords,
            true
          );
          lines.push(
            `Dialogue: 3,${slotStartAss},${endAss},ExplainerBody,,0,0,0,,{\\an${alignNum}${slotPlacement}\\fn${slotFont}\\fs${lp.fontSize}\\1c&H${glowBGR}&\\1a&HA0&\\bord${Math.max(2, Math.round(palette.glowStrength * 0.4))}\\3c&H${glowBGR}&\\3a&HB0&\\blur${glowBlur}\\shad0}${glowSlotFmt.assText}`
          );
        }

        lines.push(
          `Dialogue: 4,${slotStartAss},${endAss},ExplainerBody,,0,0,0,,{\\an${alignNum}${slotPlacement}\\fn${slotFont}\\fs${lp.fontSize}\\1c&H${slotColorBGR}&${safeOutlinePrefix}}${labelFmt.assText}`
        );
      }

      if (slotItem.sublabelPos && slotItem.slot.sublabel) {
        const sp = slotItem.sublabelPos;
        const subFitText =
          sp.fittedText ?? fitExplainerText(slotItem.slot.sublabel, sp.maxW, sp.fontSize, 1).text;
        const alignNum = sp.align === 'center' ? 5 : sp.align === 'right' ? 6 : 4;
        const subFmt = formatAssMultilineExplainerText(
          subFitText,
          slotFont,
          slotEnFont,
          sp.fontSize,
          subTextBGR,
          importantBGR,
          slotItem.slot.importantWords
        );
        lines.push(
          `Dialogue: 4,${slotStartAss},${endAss},ExplainerSub,,0,0,0,,{\\an${alignNum}\\pos(${sp.x},${sp.y})\\fn${slotFont}\\fs${sp.fontSize}\\1c&H${subTextBGR}&${safeOutlinePrefix}\\fad(30,45)}${subFmt.assText}`
        );
      }
    }
  }

  return header + lines.join('\n') + '\n';
}

export interface PreparedExplainerIconOverlay {
  filePath: string;
  x: number;
  y: number;
  sizePx: number;
  widthPx?: number;
  heightPx?: number;
  coverFill?: boolean;
  start: number;
  end: number;
  priority: number; // higher = kept first when capping
  motion?: MotionExplainerIconMotion;
}

export async function collectMotionExplainerIconOverlays(
  plan: MotionExplainerPlan,
  box: MotionExplainerBox | undefined,
  videoWidth: number,
  videoHeight: number,
  videoDuration: number,
  tempPaths: string[],
  renderId: string,
  directorConfig?: Partial<MotionExplainerAutoDirectorConfig> | null,
  useGreenScreen?: boolean,
  behindPresenter?: boolean,
  skipStructuredSceneIds?: Set<string>
): Promise<PreparedExplainerIconOverlay[]> {
  const director = resolveExplainerDirectorConfig(directorConfig, useGreenScreen);
  const aspectRatio = inferAspectRatioFromDimensions(videoWidth, videoHeight);
  const canonical = getCanonicalCanvasSize(aspectRatio);
  const scaleX = videoWidth / canonical.w;
  const scaleY = videoHeight / canonical.h;
  const scaleUni = Math.min(scaleX, scaleY);
  const maxDur =
    videoDuration && videoDuration > 0.5
      ? videoDuration
      : Math.max(3, ...plan.scenes.map((s) => Number(s.end) || 0));

  const customCache = new Map<string, string>();
  const collected: PreparedExplainerIconOverlay[] = [];

  const resolveIconFile = async (
    iconId: string,
    customDataUrl: string | undefined,
    tagKey: string,
    targetRect?: { wPx: number; hPx: number; rPx: number }
  ): Promise<string | null> => {
    if (typeof customDataUrl === 'string' && customDataUrl.startsWith('data:image/')) {
      const boxW = targetRect ? Math.max(24, Math.round(targetRect.wPx / 2) * 2) : 800;
      const boxH = targetRect ? Math.max(24, Math.round(targetRect.hPx / 2) * 2) : 800;
      const boxR = targetRect
        ? clamp(targetRect.rPx, 4, Math.max(4, Math.floor(Math.min(boxW, boxH) / 2) - 1))
        : 16;
      const cacheKey = `${customDataUrl}::${boxW}x${boxH}_r${boxR}`;
      const existing = customCache.get(cacheKey);
      if (existing) return existing;
      const m = customDataUrl.match(/^data:image\/(png|webp|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/i);
      if (m) {
        const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
        const rawPath = path.join(os.tmpdir(), `exp_raw_${renderId}_${tagKey}.${ext}`);
        const maskPath = path.join(os.tmpdir(), `exp_mask_${renderId}_${tagKey}.pgm`);
        const cleanPng = path.join(os.tmpdir(), `exp_png_${renderId}_${tagKey}.png`);
        try {
          fs.writeFileSync(rawPath, Buffer.from(m[2].replace(/\s+/g, ''), 'base64'));
          tempPaths.push(rawPath);
          if (targetRect) {
            writeRoundedRectMaskPgm(maskPath, boxW, boxH, boxR);
            tempPaths.push(maskPath);
            await execFileAsync(
              'ffmpeg',
              [
                '-y',
                '-nostats',
                '-loglevel',
                'error',
                '-i',
                rawPath,
                '-i',
                maskPath,
                '-frames:v',
                '1',
                '-filter_complex',
                `[0:v]scale=${boxW}:${boxH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${boxW}:${boxH},format=rgba[img];[1:v]format=gray[msk];[img][msk]alphamerge`,
                '-c:v',
                'png',
                cleanPng,
              ],
              { timeout: 12000, maxBuffer: 8 * 1024 * 1024 }
            );
          } else {
            await execFileAsync(
              'ffmpeg',
              [
                '-y',
                '-nostats',
                '-loglevel',
                'error',
                '-i',
                rawPath,
                '-frames:v',
                '1',
                '-vf',
                'scale=800:800:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba',
                '-c:v',
                'png',
                cleanPng,
              ],
              { timeout: 12000, maxBuffer: 8 * 1024 * 1024 }
            );
          }
          if (fs.existsSync(cleanPng) && fs.statSync(cleanPng).size > 0) {
            tempPaths.push(cleanPng);
            customCache.set(cacheKey, cleanPng);
            return cleanPng;
          }
        } catch (err) {
          console.warn('[MotionExplainer] Custom PNG normalization failed, using built-in icon:', err);
        }
      }
    }

    const safeId = sanitizeExplainerIconId(iconId);
    const def = EXPLAINER_ICON_MAP.get(safeId);
    if (def?.format === 'svg' || safeId.startsWith('svg_')) {
      const svgPath = path.resolve(process.cwd(), 'public', 'explainer-svg', `${safeId}.svg`);
      if (fs.existsSync(svgPath)) return svgPath;
      const distSvgPath = path.resolve(process.cwd(), 'dist', 'explainer-svg', `${safeId}.svg`);
      if (fs.existsSync(distSvgPath)) return distSvgPath;
    }
    const pngPath = path.resolve(process.cwd(), 'public', 'explainer-icons', `${safeId}.png`);
    if (fs.existsSync(pngPath)) return pngPath;
    const distPngPath = path.resolve(process.cwd(), 'dist', 'explainer-icons', `${safeId}.png`);
    if (fs.existsSync(distPngPath)) return distPngPath;

    const fallbackSvg = path.resolve(process.cwd(), 'public', 'explainer-svg', 'svg_neural_net.svg');
    if (fs.existsSync(fallbackSvg)) return fallbackSvg;
    const fallbackPng = path.resolve(process.cwd(), 'public', 'explainer-icons', 'ai_badge.png');
    return fs.existsSync(fallbackPng) ? fallbackPng : null;
  };

  for (let sIdx = 0; sIdx < plan.scenes.length; sIdx++) {
    const scene = plan.scenes[sIdx];
    if (scene.sceneKind === 'kinetic_caption') continue;
    if (skipStructuredSceneIds?.has(scene.id)) continue;
    const startSec = Math.max(0, Math.min(maxDur - 0.15, Number(scene.start) || 0));
    const endSec = Math.min(maxDur, Math.max(startSec + 0.3, Number(scene.end) || startSec + 2.5));
    const frame = resolveSceneDirectorFrame({
      scene,
      fallbackBox: box,
      director,
      useGreenScreen,
      behindPresenter,
      canvasW: canonical.w,
      canvasH: canonical.h,
    });
    const boxRect = computeBoxRect(frame.box, canonical.w, canonical.h);
    const layout = computeMotionExplainerSceneLayout(scene, boxRect, aspectRatio);
    const sceneMotion: MotionExplainerIconMotion = scene.iconMotion || 'pop_bounce';

    if (layout.headerIcon) {
      const fp = await resolveIconFile(layout.headerIcon.iconId, undefined, `hdr_${sIdx}`);
      if (fp) {
        const sz = Math.max(18, Math.round((layout.headerIcon.sizePx * scaleUni) / 2) * 2);
        collected.push({
          filePath: fp,
          x: Math.round(layout.headerIcon.cx * scaleX - sz / 2),
          y: Math.round(layout.headerIcon.cy * scaleY - sz / 2),
          sizePx: sz,
          start: startSec,
          end: endSec,
          priority: 2,
          motion: sceneMotion,
        });
      }
    }

    for (let i = 0; i < layout.slots.length; i++) {
      const item = layout.slots[i];
      const hasCustom = Boolean(item.slot.customImageDataUrl);
      const cr = item.cardRect;
      const wPx = hasCustom
        ? Math.max(24, Math.round(((cr.w - 4) * scaleX) / 2) * 2)
        : Math.max(24, Math.round((item.iconPos.sizePx * scaleUni) / 2) * 2);
      const hPx = hasCustom
        ? Math.max(24, Math.round(((cr.h - 4) * scaleY) / 2) * 2)
        : wPx;
      const rPx = hasCustom
        ? clamp(Math.round((cr.r - 2) * scaleUni), 4, Math.max(4, Math.floor(Math.min(wPx, hPx) / 2) - 1))
        : 0;
      const fp = await resolveIconFile(
        item.iconId,
        item.slot.customImageDataUrl,
        `s${sIdx}_${i}`,
        hasCustom ? { wPx, hPx, rPx } : undefined
      );
      if (!fp) continue;
      const reveal = Math.max(startSec, Math.min(endSec - 0.08, item.revealAtSec - 0.03));
      const sz = Math.max(24, Math.round((item.iconPos.sizePx * scaleUni) / 2) * 2);
      collected.push({
        filePath: fp,
        x: hasCustom
          ? Math.round((cr.x + 2) * scaleX)
          : Math.round(item.iconPos.cx * scaleX - wPx / 2),
        y: hasCustom
          ? Math.round((cr.y + 2) * scaleY)
          : Math.round(item.iconPos.cy * scaleY - hPx / 2),
        sizePx: sz,
        widthPx: wPx,
        heightPx: hPx,
        coverFill: hasCustom,
        start: reveal,
        end: endSec,
        priority: hasCustom ? 4 : 3,
        motion: item.slot.iconMotion || sceneMotion,
      });
    }

    for (let c = 0; c < layout.connectors.length; c++) {
      const conn = layout.connectors[c];
      const fp = await resolveIconFile(conn.iconId, undefined, `c${sIdx}_${c}`);
      if (!fp) continue;
      const reveal = Math.max(startSec, Math.min(endSec - 0.08, conn.revealAtSec - 0.03));
      const sz = Math.max(18, Math.round((conn.sizePx * scaleUni) / 2) * 2);
      collected.push({
        filePath: fp,
        x: Math.round(conn.cx * scaleX - sz / 2),
        y: Math.round(conn.cy * scaleY - sz / 2),
        sizePx: sz,
        start: reveal,
        end: endSec,
        priority: 1,
        motion: sceneMotion === 'spin_settle' ? 'pop_bounce' : sceneMotion,
      });
    }
  }

  // Keep filtergraph lean on container while supporting rich progressive multi-entity lists (max 36 overlays)
  if (collected.length <= 36) {
    return collected;
  }

  const indexed = collected.map((item, idx) => ({ item, idx }));
  indexed.sort((a, b) => b.item.priority - a.item.priority || a.item.start - b.item.start);
  const keptIndices = new Set(indexed.slice(0, 36).map((x) => x.idx));
  return collected.filter((_, idx) => keptIndices.has(idx));
}

/**
 * Generates an anti-aliased PGM grayscale rounded-rectangle mask for fast FFmpeg PiP alpha masking.
 */
export function writeRoundedRectMaskPgm(
  filePath: string,
  w: number,
  h: number,
  radius: number
): void {
  const width = Math.max(16, Math.round(w));
  const height = Math.max(16, Math.round(h));
  const r = Math.max(4, Math.min(Math.round(radius), Math.floor(Math.min(width, height) / 2) - 1));
  const header = Buffer.from(`P5\n${width} ${height}\n255\n`, 'ascii');
  const data = Buffer.allocUnsafe(width * height);

  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      let dx = 0;
      let dy = 0;
      if (px < r) dx = r - px - 0.5;
      else if (px >= width - r) dx = px - (width - r) + 0.5;

      if (py < r) dy = r - py - 0.5;
      else if (py >= height - r) dy = py - (height - r) + 0.5;

      let alpha = 255;
      if (dx > 0 && dy > 0) {
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist >= r + 0.8) alpha = 0;
        else if (dist > r - 0.8) alpha = Math.round(((r + 0.8 - dist) / 1.6) * 255);
      }
      data[py * width + px] = alpha;
    }
  }

  fs.writeFileSync(filePath, Buffer.concat([header, data]));
}
