import React, { useEffect, useRef, useState, useMemo } from 'react';
import { WordItem, SubtitleStyle, NotePaperColor, PreviewOverlayThumbItem } from '../types';
import { RotateCcw } from 'lucide-react';
import {
  drawDualScriptCanvasText,
  measureDualScriptCanvasText,
} from '../utils/englishFontHelper';
import { PreviewOverlayLayer, OverlayTransformPatch } from './PreviewOverlayLayer';

interface NoteRollPreviewProps {
  words: WordItem[];
  style: SubtitleStyle;
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:5';
  videoThumbUrl?: string | null;
  overlays?: PreviewOverlayThumbItem[];
  onOverlayTransformChange?: (id: string, patch: OverlayTransformPatch) => void;
  isPlaying?: boolean;
  onPlayingChange?: (playing: boolean) => void;
}

interface NoteChunk {
  id: number;
  words: WordItem[];
  start: number;
  end: number;
  wordsEnd: number;
  flipStart: number;
  flipEnd: number;
}

export const NOTE_THEMES: Record<
  NotePaperColor,
  {
    name: string;
    bg: string;
    bgShade: string;
    coverBg: string;
    curlLight: string;
    curlMid: string;
    curlDark: string;
    under1: string;
    under2: string;
    border: string;
    line: string;
    text: string;
    tape: string;
    highlight: string;
  }
> = {
  wooden: {
    name: 'Wooden Kraft',
    bg: '#ead8b8',       // Warm natural kraft / parchment paper
    bgShade: '#dfc8a0',
    coverBg: '#e4cfa8',  // Slightly warmer unrolled paper face
    curlLight: '#f8efe0', // Backside paper cream highlight
    curlMid: '#d9bf94',
    curlDark: '#a68756',
    under1: '#d8be92',
    under2: '#c5a674',
    border: 'rgba(130, 96, 48, 0.55)',
    line: 'rgba(130, 96, 48, 0.14)',
    text: '#1f160c',     // Crisp dark walnut / espresso ink
    tape: 'rgba(160, 120, 62, 0.22)',
    highlight: '#00f5d4',
  },
  yellow: {
    name: 'Classic Yellow',
    bg: '#fef3a1',       // Authentic library sticky note yellow
    bgShade: '#fdec76',
    coverBg: '#fdf08a',
    curlLight: '#fffbe0',
    curlMid: '#f7e159',
    curlDark: '#c9a61a',
    under1: '#fae363',
    under2: '#eed03a',
    border: 'rgba(180, 130, 12, 0.45)',
    line: 'rgba(180, 130, 12, 0.14)',
    text: '#111827',     // Deep crisp charcoal ink
    tape: 'rgba(217, 169, 18, 0.18)',
    highlight: '#00f5d4',
  },
  pink: {
    name: 'Pastel Rose',
    bg: '#fce0ef',
    bgShade: '#f9c8e3',
    coverBg: '#fad2e7',
    curlLight: '#fff5fa',
    curlMid: '#f4a8d0',
    curlDark: '#be5b8f',
    under1: '#f5b8d9',
    under2: '#eb97c4',
    border: 'rgba(190, 60, 130, 0.4)',
    line: 'rgba(190, 60, 130, 0.13)',
    text: '#1f121a',
    tape: 'rgba(236, 72, 153, 0.16)',
    highlight: '#00f5d4',
  },
  green: {
    name: 'Mint Note',
    bg: '#d7f9e2',
    bgShade: '#bdf3cf',
    coverBg: '#c9f6d8',
    curlLight: '#f2fff6',
    curlMid: '#98e6b4',
    curlDark: '#3f9c64',
    under1: '#adeec2',
    under2: '#89dfaa',
    border: 'rgba(22, 140, 72, 0.4)',
    line: 'rgba(22, 140, 72, 0.13)',
    text: '#0f2217',
    tape: 'rgba(34, 197, 94, 0.16)',
    highlight: '#00f5d4',
  },
  blue: {
    name: 'Sky Blue',
    bg: '#d6effe',
    bgShade: '#bce3fd',
    coverBg: '#c8e9fe',
    curlLight: '#f3faff',
    curlMid: '#93d2fb',
    curlDark: '#2e84be',
    under1: '#aadcfe',
    under2: '#82c8f8',
    border: 'rgba(14, 116, 175, 0.42)',
    line: 'rgba(14, 116, 175, 0.13)',
    text: '#0d1b2a',
    tape: 'rgba(56, 189, 248, 0.18)',
    highlight: '#f72585',
  },
  dark: {
    name: 'Midnight',
    bg: '#162033',
    bgShade: '#101827',
    coverBg: '#1b263b',
    curlLight: '#334155',
    curlMid: '#1e293b',
    curlDark: '#090e1a',
    under1: '#111a2b',
    under2: '#0b111d',
    border: 'rgba(0, 245, 212, 0.45)',
    line: 'rgba(148, 163, 184, 0.10)',
    text: '#f8fafc',
    tape: 'rgba(0, 245, 212, 0.14)',
    highlight: '#00f5d4',
  },
};

function drawPaperSheetSurface(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  theme: (typeof NOTE_THEMES)[NotePaperColor],
  isDarkTheme: boolean,
  radius = 5
) {
  // Natural top-to-bottom subtle paper lighting gradient
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, theme.bg);
  grad.addColorStop(1, theme.bgShade);

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();

  // Crisp paper border
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Top adhesive strip (looks like genuine pad of note paper)
  ctx.save();
  const tapeH = Math.max(2, h * 0.1);
  ctx.beginPath();
  ctx.roundRect(x, y, w, tapeH, [radius, radius, 0, 0]);
  ctx.fillStyle = theme.tape;
  ctx.fill();

  // Thin notebook horizontal ruled lines for authentic paper look
  ctx.strokeStyle = theme.line;
  ctx.lineWidth = Math.max(0.5, w * 0.004);
  const linePad = Math.max(4, w * 0.03);
  const lineY1 = y + h * 0.34;
  const lineY2 = y + h * 0.72;
  ctx.beginPath();
  ctx.moveTo(x + linePad, lineY1);
  ctx.lineTo(x + w - linePad, lineY1);
  ctx.moveTo(x + linePad, lineY2);
  ctx.lineTo(x + w - linePad, lineY2);
  ctx.stroke();

  // Subtle top highlight bevel on paper edge
  ctx.strokeStyle = isDarkTheme ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(x + radius, y + 0.8);
  ctx.lineTo(x + w - radius, y + 0.8);
  ctx.stroke();
  ctx.restore();
}

interface Pt2D {
  x: number;
  y: number;
}

interface PageFlipGeom {
  p: number;
  peelE: number;
  flyE: number;
  rollWave: number;
  curW: number;
  baseX: number;
  baseY: number;
  leftLiftY: number;
  rightLiftY: number;
  archMidY: number;
  cutTopFrac: number;
  cutBotFrac: number;
  tl: Pt2D;
  tr: Pt2D;
  br: Pt2D;
  bl: Pt2D;
  topCp1: Pt2D;
  topCp2: Pt2D;
  creaseCp: Pt2D;
  botCp1: Pt2D;
  botCp2: Pt2D;
  flapTip: Pt2D;
  flapTopCp: Pt2D;
  flapBotCp: Pt2D;
  pt: (u: number, v: number) => Pt2D;
}

function computePageFlipGeom(
  noteX: number,
  noteY: number,
  noteW: number,
  noteH: number,
  pRaw: number
): PageFlipGeom {
  const p = Math.max(0, Math.min(1, pRaw));
  const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  // Stage 1: Left corner breaks/folds inward with gentle roll curl
  const peel = Math.min(1, p / 0.44);
  const peelE = ease(peel);

  // Stage 2: Rolled sheet lifts upward and flies off toward the RIGHT in the breeze
  const fly = Math.max(0, Math.min(1, (p - 0.18) / 0.82));
  const flyE = ease(fly);

  const driftX = flyE * (noteW * 0.58);
  const driftY = -Math.sin(fly * Math.PI * 0.52) * (noteH * 0.95) - flyE * (noteH * 1.15);
  const rollWave = Math.sin(Math.min(Math.PI, p * Math.PI * 1.1));

  const curW = noteW * (1 - flyE * 0.22);
  const baseX = noteX + driftX + (noteW - curW);
  const baseY = noteY + driftY;

  const leftLiftY = -rollWave * (noteH * 0.44) - flyE * (noteH * 0.16);
  const rightLiftY = -flyE * (noteH * 0.06);
  const archMidY = -rollWave * (noteH * 0.32);

  const cutBotFrac = peelE * 0.46;
  const cutTopFrac = Math.max(0, (peelE - 0.10) / 0.90) * 0.30;

  const pt = (u: number, v: number): Pt2D => ({
    x: baseX + u * curW + v * rollWave * (noteW * 0.025) * (1 - u),
    y:
      baseY +
      v * noteH +
      (leftLiftY * (1 - u) + rightLiftY * u) +
      archMidY * Math.sin(Math.PI * u),
  });

  const tl = pt(cutTopFrac, 0);
  const tr = pt(1, 0);
  const br = pt(1, 1);
  const bl = pt(cutBotFrac, 1);

  const topCp1 = pt(cutTopFrac + (1 - cutTopFrac) * 0.28, 0);
  const topCp2 = pt(cutTopFrac + (1 - cutTopFrac) * 0.65, 0);
  const botCp1 = pt(cutBotFrac + (1 - cutBotFrac) * 0.65, 1);
  const botCp2 = pt(cutBotFrac + (1 - cutBotFrac) * 0.28, 1);

  // Crease bows slightly rightward like a soft rolled fold
  const creaseMid = pt((cutTopFrac + cutBotFrac) * 0.5, 0.5);
  const creaseCp: Pt2D = {
    x: creaseMid.x + curW * 0.032 * peelE,
    y: creaseMid.y - noteH * 0.07 * peelE,
  };

  // Curled dog-ear flap (soft rounded paper roll curl bending upward-right across left crease)
  const flapU = Math.min(0.74, cutBotFrac + peelE * 0.24);
  const flapV = Math.max(-0.22, 1 - peelE * 1.15);
  const flapTip = pt(flapU, flapV);

  const flapTopCp: Pt2D = {
    x: (tl.x + flapTip.x) * 0.5 + curW * 0.02 * peelE,
    y: (tl.y + flapTip.y) * 0.5 - noteH * 0.22 * peelE,
  };
  const flapBotCp: Pt2D = {
    x: (bl.x + flapTip.x) * 0.5 + curW * 0.05 * peelE,
    y: (bl.y + flapTip.y) * 0.5 + noteH * 0.20 * peelE,
  };

  return {
    p,
    peelE,
    flyE,
    rollWave,
    curW,
    baseX,
    baseY,
    leftLiftY,
    rightLiftY,
    archMidY,
    cutTopFrac,
    cutBotFrac,
    tl,
    tr,
    br,
    bl,
    topCp1,
    topCp2,
    creaseCp,
    botCp1,
    botCp2,
    flapTip,
    flapTopCp,
    flapBotCp,
    pt,
  };
}

function traceFrontSheetPath(ctx: CanvasRenderingContext2D, g: PageFlipGeom) {
  ctx.beginPath();
  ctx.moveTo(g.tl.x, g.tl.y);
  ctx.bezierCurveTo(g.topCp1.x, g.topCp1.y, g.topCp2.x, g.topCp2.y, g.tr.x, g.tr.y);
  ctx.lineTo(g.br.x, g.br.y);
  ctx.bezierCurveTo(g.botCp1.x, g.botCp1.y, g.botCp2.x, g.botCp2.y, g.bl.x, g.bl.y);
  ctx.quadraticCurveTo(g.creaseCp.x, g.creaseCp.y, g.tl.x, g.tl.y);
  ctx.closePath();
}

function traceCornerFlapPath(ctx: CanvasRenderingContext2D, g: PageFlipGeom) {
  ctx.beginPath();
  ctx.moveTo(g.tl.x, g.tl.y);
  ctx.quadraticCurveTo(g.flapTopCp.x, g.flapTopCp.y, g.flapTip.x, g.flapTip.y);
  ctx.quadraticCurveTo(g.flapBotCp.x, g.flapBotCp.y, g.bl.x, g.bl.y);
  ctx.quadraticCurveTo(g.creaseCp.x, g.creaseCp.y, g.tl.x, g.tl.y);
  ctx.closePath();
}

export const NoteRollPreview: React.FC<NoteRollPreviewProps> = ({
  words,
  style,
  aspectRatio,
  videoThumbUrl,
  overlays,
  onOverlayTransformChange,
  isPlaying: externalIsPlaying,
  onPlayingChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [internalIsPlaying, setInternalIsPlaying] = useState(false);
  const isPlaying = externalIsPlaying ?? internalIsPlaying;
  const setIsPlaying = (next: boolean) => {
    setInternalIsPlaying(next);
    onPlayingChange?.(next);
  };
  const [currentTime, setCurrentTime] = useState(0);

  const themeKey = style.notePaperColor || 'wooden';
  const paperTheme = NOTE_THEMES[themeKey] || NOTE_THEMES.wooden;
  const isDarkTheme = themeKey === 'dark';
  const isFlyMode = style.noteExitStyle === 'fly';
  const isPageFlipMode = style.noteExitStyle === 'pageFlip';

  // Locked uniform font size math at 9:16 reference preview width (260px) so EVERY paper sheet keeps identical font size
  const lockedRefFontSize = useMemo(() => {
    const userFontSize = Number(style.fontSize) || 40;
    const targetAssFsAt1080 = Math.max(36, userFontSize * 2.25);
    return Math.max(10, targetAssFsAt1080 * (260 / 1080) * 0.776);
  }, [style.fontSize]);

  // Width-aware greedy chunking at locked fontSize: strictly max 2 words per paper strip
  const chunks: NoteChunk[] = useMemo(() => {
    if (!words || words.length === 0) return [];

    const maxWords = Math.min(2, Math.max(1, style.wordsPerScreen || 2));
    const fontName = style.fontFamily || 'Hind Siliguri';
    const refW = 260;
    const refNoteW = refW * 0.80;
    const refMaxInnerW = refNoteW * 0.88;
    const refWordGap = Math.max(5, refNoteW * 0.036);

    const measureCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    const mCtx = measureCanvas?.getContext('2d') || null;
    if (mCtx) {
      mCtx.font = `700 ${lockedRefFontSize}px "${fontName}", sans-serif`;
    }
    const measureWord = (text: string) =>
      mCtx ? mCtx.measureText(text).width : Math.max(lockedRefFontSize * 0.85, text.length * lockedRefFontSize * 0.45);

    const groups: WordItem[][] = [];
    let currentGroup: WordItem[] = [];
    let currentWidth = 0;

    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const wWidth = measureWord(w.word);
      const nextWidth = currentGroup.length === 0 ? wWidth : currentWidth + refWordGap + wWidth;

      if (currentGroup.length > 0 && (currentGroup.length >= maxWords || nextWidth > refMaxInnerW)) {
        groups.push(currentGroup);
        currentGroup = [w];
        currentWidth = wWidth;
      } else {
        currentGroup.push(w);
        currentWidth = nextWidth;
      }
    }
    if (currentGroup.length > 0) groups.push(currentGroup);

    const exitDur = isFlyMode ? 0.48 : 0.38;
    const built: NoteChunk[] = [];

    for (let idx = 0; idx < groups.length; idx++) {
      const group = groups[idx];
      const rawStart = group[0].start;
      const wordsEnd = group[group.length - 1].end;

      if (isPageFlipMode) {
        const flipStart = Math.max(rawStart + 0.1, wordsEnd - 0.04);
        const nextGroup = groups[idx + 1];
        let flipEnd = flipStart + 0.56;
        if (nextGroup) {
          const nextWordsEnd = nextGroup[nextGroup.length - 1].end;
          const maxFlipEnd = Math.max(flipStart + 0.22, nextWordsEnd - 0.05);
          flipEnd = Math.min(flipStart + 0.56, maxFlipEnd);
        } else {
          flipEnd = flipStart + 0.58;
        }
        const displayStart = idx === 0 ? rawStart : built[idx - 1].flipEnd;
        built.push({
          id: idx,
          words: group,
          start: displayStart,
          end: flipEnd,
          wordsEnd,
          flipStart,
          flipEnd,
        });
      } else {
        const nextStart = groups[idx + 1]?.[0]?.start;
        const end =
          nextStart !== undefined
            ? Math.min(wordsEnd + exitDur, Math.max(wordsEnd + 0.08, nextStart - 0.01))
            : wordsEnd + exitDur;
        built.push({
          id: idx,
          words: group,
          start: rawStart,
          end,
          wordsEnd,
          flipStart: wordsEnd,
          flipEnd: end,
        });
      }
    }

    return built;
  }, [words, style.wordsPerScreen, style.fontFamily, lockedRefFontSize, isFlyMode, isPageFlipMode]);

  const totalDuration = useMemo(() => {
    if (chunks.length === 0) return 6;
    return chunks[chunks.length - 1].end + 0.35;
  }, [chunks]);

  // Playback loop
  useEffect(() => {
    if (!isPlaying) return;

    let animId: number;
    let lastTs = performance.now();

    const loop = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;

      setCurrentTime((prev) => {
        const next = prev + dt;
        return next >= totalDuration ? 0 : next;
      });

      animId = requestAnimationFrame(loop);
    };

    animId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animId);
  }, [isPlaying, totalDuration]);

  const hasOverlayBackdrop = Boolean(overlays && overlays.length > 0);

  // Main Canvas Render (9:16 Single-Paper Mode, 1:1 locked font size with server FFmpeg/libass)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const W = rect.width;
    const H = rect.height;
    const shortSide = Math.min(W, H);
    const shortSideScale = shortSide / 1080;

    const hasBackdropLayer = Boolean(videoThumbUrl) || Boolean(overlays && overlays.length > 0);
    if (hasBackdropLayer) {
      ctx.clearRect(0, 0, W, H);
    } else {
      // Dark studio canvas backdrop when no video thumbnail is present
      const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      bgGrad.addColorStop(0, '#0e1626');
      bgGrad.addColorStop(1, '#080d17');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // Subtle background reference guidelines
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
      ctx.lineWidth = 1;
      const gridStep = Math.max(24, Math.round(shortSide * 0.13));
      for (let y = gridStep; y < H; y += gridStep) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
    }

    if (chunks.length === 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('No words available for preview', W / 2, H / 2);
      return;
    }

    let activeIdx = chunks.findIndex((c) => currentTime >= c.start && currentTime <= c.end);
    if (activeIdx === -1) {
      activeIdx = currentTime < chunks[0].start ? 0 : chunks.length - 1;
    }
    const activeChunk = chunks[activeIdx];
    const nextChunk = activeIdx + 1 < chunks.length ? chunks[activeIdx + 1] : null;

    // LOCKED 9:16 SINGLE-PAPER STRIP GEOMETRY (Font size NEVER varies between papers!)
    const userFontSize = Number(style.fontSize) || 40;
    const targetAssFsAt1080 = Math.max(36, userFontSize * 2.25);
    const fontSize = Math.max(10, targetAssFsAt1080 * shortSideScale * 0.776);

    const noteW = W * 0.80;
    const noteH = Math.max(shortSide * 0.088, targetAssFsAt1080 * shortSideScale * 1.15);
    const noteX = (W - noteW) / 2;
    const noteY = H * 0.875 - noteH / 2;
    const cornerR = Math.max(2.5, shortSide * 0.0085);

    const fontName = style.fontFamily || 'Hind Siliguri';
    ctx.font = `700 ${fontSize}px "${fontName}", sans-serif`;
    const wordGap = Math.max(4, noteW * 0.032);
    const textY = noteY + noteH / 2 + Math.max(0.5, noteH * 0.02);

    const drawCenteredDualWords = (
      targetWords: WordItem[],
      cx: number,
      cy: number
    ) => {
      const wWidths = targetWords.map((w) =>
        measureDualScriptCanvasText(ctx, w.word, '700', fontSize, fontName)
      );
      const totalW =
        wWidths.reduce((acc, v) => acc + v, 0) +
        Math.max(0, targetWords.length - 1) * wordGap;
      let cursor = cx - totalW / 2;
      for (let i = 0; i < targetWords.length; i++) {
        drawDualScriptCanvasText(
          ctx,
          targetWords[i].word,
          cursor,
          cy,
          '700',
          fontSize,
          fontName,
          false,
          true
        );
        cursor += wWidths[i] + wordGap;
      }
    };

    const computeWordBoxes = (chunkWords: WordItem[]) => {
      const widths = chunkWords.map((w) =>
        measureDualScriptCanvasText(ctx, w.word, '700', fontSize, fontName)
      );
      const totalTextW =
        widths.reduce((acc, val) => acc + val, 0) + Math.max(0, chunkWords.length - 1) * wordGap;
      const boxes: { word: WordItem; xStart: number; xCenter: number; xEnd: number; width: number }[] = [];
      let cursorX = noteX + (noteW - totalTextW) / 2;
      for (let i = 0; i < chunkWords.length; i++) {
        const w = widths[i];
        boxes.push({
          word: chunkWords[i],
          xStart: cursorX,
          xCenter: cursorX + w / 2,
          xEnd: cursorX + w,
          width: w,
        });
        cursorX += w + wordGap;
      }
      return boxes;
    };

    const groupWords = activeChunk.words;
    const chunkWordsEnd = activeChunk.wordsEnd;
    const wordBoxes = computeWordBoxes(groupWords);
    const noteCenterX = noteX + noteW / 2;

    if (isPageFlipMode) {
      // --- 3D BOOK-PAGE BREEZE FLIP MODE (Left -> Right) ---
      const isFlipping = currentTime > activeChunk.flipStart;
      const flipDur = Math.max(0.1, activeChunk.flipEnd - activeChunk.flipStart);
      const flipProgress = isFlipping
        ? Math.min(1, Math.max(0, (currentTime - activeChunk.flipStart) / flipDur))
        : 0;

      if (!isFlipping) {
        // Flat resting sheet
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
        ctx.shadowBlur = Math.max(4, shortSideScale * 20);
        ctx.shadowOffsetY = Math.max(2, shortSideScale * 8);
        ctx.fillStyle = paperTheme.bg;
        ctx.beginPath();
        ctx.roundRect(noteX, noteY, noteW, noteH, cornerR);
        ctx.fill();
        ctx.restore();

        drawPaperSheetSurface(ctx, noteX, noteY, noteW, noteH, paperTheme, isDarkTheme, cornerR);

        ctx.save();
        ctx.textBaseline = 'middle';
        ctx.fillStyle = paperTheme.text;
        drawCenteredDualWords(groupWords, noteCenterX, textY);
        ctx.restore();
      } else {
        const g = computePageFlipGeom(noteX, noteY, noteW, noteH, flipProgress);

        // 1. UNDERNEATH LAYER: Next chunk's sheet + centered pre-printed words already waiting flat at (noteX, noteY)
        if (nextChunk) {

          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
          ctx.shadowBlur = Math.max(4, shortSideScale * 20);
          ctx.shadowOffsetY = Math.max(2, shortSideScale * 8);
          ctx.fillStyle = paperTheme.bg;
          ctx.beginPath();
          ctx.roundRect(noteX, noteY, noteW, noteH, cornerR);
          ctx.fill();
          ctx.restore();

          drawPaperSheetSurface(ctx, noteX, noteY, noteW, noteH, paperTheme, isDarkTheme, cornerR);

          ctx.save();
          ctx.textBaseline = 'middle';
          ctx.fillStyle = paperTheme.text;
          drawCenteredDualWords(nextChunk.words, noteCenterX, textY);
          ctx.restore();

          // 2. DYNAMIC CAST SHADOW cast onto the revealed left side of the next page underneath
          const shadowEdgeX = Math.min(noteX + noteW, Math.max(g.tl.x, g.bl.x) + noteW * 0.05);
          const shadowSpan = Math.max(18, noteW * 0.28 * (1 - g.flyE * 0.4));
          const shadowAlpha = Math.max(0, 0.36 * (1 - g.p * 0.88));
          if (shadowAlpha > 0.01) {
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(noteX, noteY, noteW, noteH, cornerR);
            ctx.clip();

            const castGrad = ctx.createLinearGradient(shadowEdgeX, 0, shadowEdgeX - shadowSpan, 0);
            castGrad.addColorStop(0, `rgba(0, 0, 0, ${shadowAlpha})`);
            castGrad.addColorStop(0.55, `rgba(0, 0, 0, ${shadowAlpha * 0.32})`);
            castGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = castGrad;
            ctx.fillRect(shadowEdgeX - shadowSpan, noteY, shadowSpan, noteH);
            ctx.restore();
          }
        }

        // 3. TOP LAYER: 3D Corner-Break + Gentle Roll + Upper-Right Breeze Fly Sheet
        const pageOpacity = g.p > 0.64 ? Math.max(0, 1 - (g.p - 0.64) / 0.36) : 1;
        if (pageOpacity > 0.01) {
          ctx.save();
          ctx.globalAlpha = pageOpacity;

          // Elevated drop shadow under the lifting rolled sheet
          ctx.save();
          ctx.shadowColor = `rgba(0, 0, 0, ${0.42 * (1 - g.p * 0.55)})`;
          ctx.shadowBlur = Math.max(5, shortSideScale * 22);
          ctx.shadowOffsetX = -shortSideScale * (6 + g.flyE * 10);
          ctx.shadowOffsetY = Math.max(2, shortSideScale * (8 + g.rollWave * 10));
          traceFrontSheetPath(ctx, g);
          ctx.fillStyle = paperTheme.bg;
          ctx.fill();
          ctx.restore();

          // Clip inside curved & peeled front paper silhouette
          ctx.save();
          traceFrontSheetPath(ctx, g);
          ctx.clip();

          // Natural paper lighting + subtle roll crest highlight toward the left fold
          const frontGrad = ctx.createLinearGradient(g.tr.x, g.tr.y, g.tl.x, g.bl.y);
          frontGrad.addColorStop(0, paperTheme.bgShade);
          frontGrad.addColorStop(0.68, paperTheme.bg);
          frontGrad.addColorStop(0.92, paperTheme.curlLight);
          frontGrad.addColorStop(1, paperTheme.curlMid);
          ctx.fillStyle = frontGrad;
          ctx.fillRect(g.baseX - 30, g.baseY - noteH, noteW + 60, noteH * 3);

          // Top adhesive strip bending smoothly along top curve
          ctx.fillStyle = paperTheme.tape;
          ctx.beginPath();
          const tL0 = g.pt(g.cutTopFrac, 0);
          const tR0 = g.pt(1, 0);
          const tC1 = g.pt(g.cutTopFrac + (1 - g.cutTopFrac) * 0.28, 0);
          const tC2 = g.pt(g.cutTopFrac + (1 - g.cutTopFrac) * 0.65, 0);
          const tL1 = g.pt(g.cutTopFrac, 0.1);
          const tR1 = g.pt(1, 0.1);
          const tC2b = g.pt(g.cutTopFrac + (1 - g.cutTopFrac) * 0.65, 0.1);
          const tC1b = g.pt(g.cutTopFrac + (1 - g.cutTopFrac) * 0.28, 0.1);
          ctx.moveTo(tL0.x, tL0.y);
          ctx.bezierCurveTo(tC1.x, tC1.y, tC2.x, tC2.y, tR0.x, tR0.y);
          ctx.lineTo(tR1.x, tR1.y);
          ctx.bezierCurveTo(tC2b.x, tC2b.y, tC1b.x, tC1b.y, tL1.x, tL1.y);
          ctx.closePath();
          ctx.fill();

          // Curved notebook ruled lines bending with the 3D sheet roll
          ctx.strokeStyle = paperTheme.line;
          ctx.lineWidth = Math.max(0.5, noteW * 0.004);
          [0.34, 0.72].forEach((f) => {
            const p0 = g.pt(0.03, f);
            const p1 = g.pt(0.35, f);
            const p2 = g.pt(0.68, f);
            const p3 = g.pt(0.97, f);
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
            ctx.stroke();
          });

          // Centered curved phrase printed on the 3D sheet (clipped neatly at folded corner!)
          const fscx = Math.max(0.75, 1 - g.flyE * 0.22);
          ctx.save();
          ctx.font = `700 ${fontSize}px "${fontName}", sans-serif`;
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'center';
          ctx.fillStyle = paperTheme.text;

          const wp = g.pt(0.5, 0.52);
          const wpNext = g.pt(0.55, 0.52);
          const wpPrev = g.pt(0.45, 0.52);
          const slope = Math.atan2(wpNext.y - wpPrev.y, Math.max(2, wpNext.x - wpPrev.x));

          ctx.save();
          ctx.translate(wp.x, wp.y);
          ctx.rotate(slope);
          ctx.scale(fscx, 1);
          drawCenteredDualWords(groupWords, 0, 0);
          ctx.restore();
          ctx.restore();

          // Subtle crease shadow under the curled dog-ear flap on front face
          if (g.peelE > 0.02) {
            const creaseShadowGrad = ctx.createLinearGradient(
              g.flapTip.x,
              g.flapTip.y,
              g.bl.x,
              g.bl.y
            );
            creaseShadowGrad.addColorStop(0, `rgba(0,0,0,${0.18 * g.peelE})`);
            creaseShadowGrad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = creaseShadowGrad;
            ctx.fillRect(g.baseX - 20, g.baseY - noteH, noteW + 40, noteH * 2.5);
          }

          ctx.restore(); // end front sheet clip

          // Crisp border around front sheet
          ctx.strokeStyle = paperTheme.border;
          ctx.lineWidth = Math.max(0.85, shortSideScale * 2.1);
          traceFrontSheetPath(ctx, g);
          ctx.stroke();

          // 4. CURLED 3D DOG-EAR CORNER FLAP (Cream underside curling up & right!)
          if (g.peelE > 0.02) {
            ctx.save();
            ctx.shadowColor = `rgba(0, 0, 0, ${0.32 * g.peelE})`;
            ctx.shadowBlur = Math.max(3, shortSideScale * 12);
            ctx.shadowOffsetX = shortSideScale * 3;
            ctx.shadowOffsetY = shortSideScale * 4;

            const flapGrad = ctx.createLinearGradient(
              g.flapTip.x,
              g.flapTip.y,
              (g.tl.x + g.bl.x) * 0.5,
              (g.tl.y + g.bl.y) * 0.5
            );
            flapGrad.addColorStop(0, paperTheme.curlLight);
            flapGrad.addColorStop(0.6, paperTheme.curlMid);
            flapGrad.addColorStop(1, paperTheme.curlDark);

            ctx.fillStyle = flapGrad;
            traceCornerFlapPath(ctx, g);
            ctx.fill();
            ctx.restore();

            ctx.strokeStyle = paperTheme.border;
            ctx.lineWidth = Math.max(0.75, shortSideScale * 1.9);
            traceCornerFlapPath(ctx, g);
            ctx.stroke();
          }

          ctx.restore();
        }
      }
    } else {
      // Exact fixed pixel bounds for Roll / Fly modes
      // Check exit phase
      const isExiting = currentTime > chunkWordsEnd;
      const exitDur = Math.max(0.08, activeChunk.end - chunkWordsEnd);
      const exitFraction = isExiting
        ? Math.min(1, Math.max(0, (currentTime - chunkWordsEnd) / exitDur))
        : 0;

      // Synchronized Roll Position (rollX) synced directly to each word's exact pixel span
      let rollX = noteX + noteW;
      if (!isFlyMode) {
        const startEdge = Math.max(noteX + shortSide * 0.01, wordBoxes[0].xStart - shortSide * 0.01);
        const endEdge = noteX + noteW;

        if (currentTime <= groupWords[0].start) {
          rollX = startEdge;
        } else if (currentTime >= chunkWordsEnd) {
          rollX = endEdge;
        } else {
          rollX = startEdge;
          for (let i = 0; i < groupWords.length; i++) {
            const w = groupWords[i];
            const box = wordBoxes[i];
            const segStart = i === 0 ? startEdge : wordBoxes[i - 1].xEnd + wordGap * 0.45;
            const segEnd =
              i === groupWords.length - 1 ? endEdge : box.xEnd + wordGap * 0.45;

            if (currentTime < w.start) {
              rollX = segStart;
              break;
            } else if (currentTime <= w.end) {
              const dur = Math.max(0.06, w.end - w.start);
              const frac = Math.min(1, Math.max(0, (currentTime - w.start) / dur));
              rollX = segStart + (segEnd - segStart) * frac;
              break;
            } else {
              rollX = segEnd;
            }
          }
        }
      }

      // Render Single Clean Sheet (with Exit Animation when exiting)
      ctx.save();
      let topSheetOpacity = 1;

      if (isExiting) {
        if (isFlyMode) {
          const eased = 1 - Math.pow(1 - exitFraction, 2);
          const flyX = eased * shortSideScale * 260;
          const flyY = -eased * shortSideScale * 210;
          const flyAngle = (-15 * eased * Math.PI) / 180;
          topSheetOpacity = Math.max(0, 1 - exitFraction * 1.15);

          ctx.translate(noteX + noteW / 2 + flyX, noteY + noteH / 2 + flyY);
          ctx.rotate(flyAngle);
          ctx.transform(1, -0.08 * eased, 0.05 * eased, 1 - 0.06 * eased, 0, 0);
          ctx.translate(-(noteX + noteW / 2), -(noteY + noteH / 2));
        } else {
          const slideX = Math.pow(exitFraction, 1.3) * shortSideScale * 280;
          topSheetOpacity = Math.max(0, 1 - exitFraction * 1.15);
          ctx.translate(slideX, 0);
        }
      }

      ctx.globalAlpha = topSheetOpacity;

      // Clean elevated shadow under single paper strip
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
      ctx.shadowBlur = Math.max(4, shortSideScale * 20);
      ctx.shadowOffsetY = Math.max(2, shortSideScale * 8);
      ctx.fillStyle = paperTheme.bg;
      ctx.beginPath();
      ctx.roundRect(noteX, noteY, noteW, noteH, cornerR);
      ctx.fill();
      ctx.restore();

      if (isFlyMode) {
        drawPaperSheetSurface(ctx, noteX, noteY, noteW, noteH, paperTheme, isDarkTheme, cornerR);

        ctx.textBaseline = 'middle';
        ctx.fillStyle = paperTheme.text;
        drawCenteredDualWords(groupWords, noteCenterX, textY);

        if (isExiting) {
          const foldGrad = ctx.createLinearGradient(noteX, noteY, noteX + noteW, noteY + noteH);
          foldGrad.addColorStop(0, 'rgba(255,255,255,0)');
          foldGrad.addColorStop(0.55, `rgba(0,0,0,${0.12 * exitFraction})`);
          foldGrad.addColorStop(0.65, `rgba(255,255,255,${0.22 * exitFraction})`);
          foldGrad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = foldGrad;
          ctx.beginPath();
          ctx.roundRect(noteX, noteY, noteW, noteH, cornerR);
          ctx.fill();
        }
      } else {
        // --- PROGRESSIVE PAPER ROLL MODE ---
        // REVEALED LEFT PART
        const revealedW = Math.max(0, rollX - noteX);
        if (revealedW > 0.5) {
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(noteX, noteY, revealedW, noteH, [cornerR, 0, 0, cornerR]);
          ctx.clip();

          drawPaperSheetSurface(ctx, noteX, noteY, noteW, noteH, paperTheme, isDarkTheme, cornerR);

          ctx.textBaseline = 'middle';
          ctx.fillStyle = paperTheme.text;
          drawCenteredDualWords(groupWords, noteCenterX, textY);

          ctx.restore();
        }

        // UNROLLED RIGHT PART: Blank Cover Sheet
        const coverW = Math.max(0, noteX + noteW - rollX);
        if (coverW > 0.5) {
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(rollX, noteY, coverW, noteH, [0, cornerR, cornerR, 0]);
          ctx.clip();

          ctx.fillStyle = paperTheme.coverBg;
          ctx.fillRect(rollX, noteY, coverW, noteH);

          ctx.fillStyle = paperTheme.tape;
          ctx.fillRect(rollX, noteY, coverW, Math.max(2, noteH * 0.1));

          ctx.strokeStyle = paperTheme.line;
          ctx.lineWidth = Math.max(0.5, shortSideScale * 1.5);
          ctx.beginPath();
          ctx.moveTo(rollX, noteY + noteH * 0.34);
          ctx.lineTo(noteX + noteW - 4, noteY + noteH * 0.34);
          ctx.moveTo(rollX, noteY + noteH * 0.72);
          ctx.lineTo(noteX + noteW - 4, noteY + noteH * 0.72);
          ctx.stroke();

          ctx.strokeStyle = paperTheme.border;
          ctx.lineWidth = Math.max(0.75, shortSideScale * 2);
          ctx.strokeRect(rollX, noteY + 0.5, coverW - 0.5, noteH - 1);

          ctx.restore();
        }

        // REALISTIC 3D CURLED PAPER ROLL CYLINDER AT rollX
        if (rollX < noteX + noteW - 1) {
          const cylW = Math.max(5, shortSide * 0.02);
          const cylX = rollX - cylW * 0.28;
          const cylExtraH = Math.max(1.5, shortSide * 0.006);

          ctx.save();

          const shadowW = cylW * 0.85;
          const leftShadow = ctx.createLinearGradient(cylX - shadowW, 0, cylX + 1, 0);
          leftShadow.addColorStop(0, 'rgba(0, 0, 0, 0)');
          leftShadow.addColorStop(1, 'rgba(0, 0, 0, 0.34)');
          ctx.fillStyle = leftShadow;
          ctx.fillRect(cylX - shadowW, noteY, shadowW + 1, noteH);

          const cylGrad = ctx.createLinearGradient(cylX, 0, cylX + cylW, 0);
          cylGrad.addColorStop(0, paperTheme.curlDark);
          cylGrad.addColorStop(0.28, paperTheme.curlLight);
          cylGrad.addColorStop(0.7, paperTheme.curlMid);
          cylGrad.addColorStop(1, paperTheme.curlDark);

          ctx.fillStyle = cylGrad;
          ctx.beginPath();
          ctx.roundRect(cylX, noteY - cylExtraH / 2, cylW, noteH + cylExtraH, cylW * 0.38);
          ctx.fill();

          ctx.fillStyle = paperTheme.curlDark;
          ctx.beginPath();
          ctx.ellipse(cylX + cylW / 2, noteY, cylW * 0.32, cylExtraH * 0.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(cylX + cylW / 2, noteY + noteH, cylW * 0.32, cylExtraH * 0.5, 0, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = paperTheme.border;
          ctx.lineWidth = Math.max(0.75, shortSideScale * 1.8);
          ctx.beginPath();
          ctx.roundRect(cylX, noteY - cylExtraH / 2, cylW, noteH + cylExtraH, cylW * 0.38);
          ctx.stroke();

          ctx.restore();
        }
      }

      ctx.restore();
    }
  }, [chunks, currentTime, style, words, paperTheme, isDarkTheme, isFlyMode, isPageFlipMode, videoThumbUrl, hasOverlayBackdrop]);

  return (
    <div className="flex flex-col items-center w-full">
      <div
        onClick={() => setIsPlaying(false)}
        className="relative aspect-[9/16] max-w-[260px] w-full mx-auto rounded-2xl overflow-hidden border border-slate-800 bg-[#080d17] shadow-2xl glow-cyan-sm transition-all duration-300"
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
            <div className="pointer-events-none absolute inset-0 bg-black/15 z-[1]" />
          </>
        )}
        <PreviewOverlayLayer
          overlays={overlays}
          currentTime={currentTime}
          aspectType={aspectRatio}
          zIndexClass="z-[5]"
          renderMode="media"
        />
        <canvas ref={canvasRef} className="relative z-10 w-full h-full block pointer-events-none" />
        <PreviewOverlayLayer
          overlays={overlays}
          currentTime={currentTime}
          aspectType={aspectRatio}
          zIndexClass="z-[25]"
          renderMode="controls"
          onTransformChange={onOverlayTransformChange}
          onInteractionStart={() => setIsPlaying(false)}
        />
      </div>

      {/* Compact Playback Scrubber */}
      <div className="w-full max-w-[260px] mt-2.5 px-1 flex items-center gap-2">
        <span className="text-[10px] font-mono text-slate-400 tabular-nums w-8">
          {currentTime.toFixed(1)}s
        </span>
        <input
          type="range"
          min={0}
          max={Math.max(0.1, totalDuration)}
          step={0.05}
          value={currentTime}
          onChange={(e) => {
            setIsPlaying(false);
            setCurrentTime(parseFloat(e.target.value));
          }}
          className="flex-1 accent-[#00f5d4] cursor-pointer h-1 bg-slate-800 rounded-lg"
          aria-label="Preview timeline"
        />
        <button
          type="button"
          onClick={() => {
            setIsPlaying(false);
            setCurrentTime(0);
          }}
          title="Restart preview"
          className="p-1 rounded-lg text-slate-400 hover:text-white bg-slate-800/80 hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};
