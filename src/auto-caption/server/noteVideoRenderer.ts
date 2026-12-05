import { WordItem, SubtitleStyle, NotePaperColor } from '../types';
import { formatAssTime } from './assGenerator';
import { formatAssWordWithEnglishFont } from '../utils/englishFontHelper';

function escapeAssText(text: string): string {
  return (text || '')
    .replace(/\uFFFD/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .trim();
}

/**
 * Generate ASS vector box command for a rounded rectangle
 */
function makeAssRoundedBox(w: number, h: number, r: number): string {
  return `m ${r} 0 l ${w - r} 0 b ${w} 0 ${w} ${r} ${w} ${r} l ${w} ${h - r} b ${w} ${h} ${w - r} ${h} ${w - r} ${h} l ${r} ${h} b 0 ${h} 0 ${h - r} 0 ${h - r} l 0 ${r} b 0 0 ${r} 0 ${r} 0`;
}

function makeAssHLine(w: number): string {
  return `m 0 0 l ${w} 0 l ${w} 2 l 0 2`;
}

interface NoteChunk {
  words: WordItem[];
  start: number;
  end: number;
  wordsEnd: number;
  flipStart: number;
  flipEnd: number;
}

interface Pt2D {
  x: number;
  y: number;
}

interface ServerPageFlipGeom {
  p: number;
  peelE: number;
  flyE: number;
  rollWave: number;
  curW: number;
  baseX: number;
  baseY: number;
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

function computeServerPageFlipGeom(
  noteX: number,
  noteY: number,
  noteW: number,
  noteH: number,
  pRaw: number
): ServerPageFlipGeom {
  const p = Math.max(0, Math.min(1, pRaw));
  const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  const peel = Math.min(1, p / 0.44);
  const peelE = ease(peel);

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

  const creaseMid = pt((cutTopFrac + cutBotFrac) * 0.5, 0.5);
  const creaseCp: Pt2D = {
    x: creaseMid.x + curW * 0.032 * peelE,
    y: creaseMid.y - noteH * 0.07 * peelE,
  };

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

function quadToCubicAss(p0: Pt2D, q: Pt2D, p1: Pt2D): string {
  const r = (n: number) => Math.round(n);
  const c1x = p0.x + (2 / 3) * (q.x - p0.x);
  const c1y = p0.y + (2 / 3) * (q.y - p0.y);
  const c2x = p1.x + (2 / 3) * (q.x - p1.x);
  const c2y = p1.y + (2 / 3) * (q.y - p1.y);
  return `b ${r(c1x)} ${r(c1y)} ${r(c2x)} ${r(c2y)} ${r(p1.x)} ${r(p1.y)}`;
}

function makeAssFrontSheetBezier(g: ServerPageFlipGeom): string {
  const r = (n: number) => Math.round(n);
  return (
    `m ${r(g.tl.x)} ${r(g.tl.y)} ` +
    `b ${r(g.topCp1.x)} ${r(g.topCp1.y)} ${r(g.topCp2.x)} ${r(g.topCp2.y)} ${r(g.tr.x)} ${r(g.tr.y)} ` +
    `l ${r(g.br.x)} ${r(g.br.y)} ` +
    `b ${r(g.botCp1.x)} ${r(g.botCp1.y)} ${r(g.botCp2.x)} ${r(g.botCp2.y)} ${r(g.bl.x)} ${r(g.bl.y)} ` +
    `${quadToCubicAss(g.bl, g.creaseCp, g.tl)}`
  );
}

function makeAssCornerFlapBezier(g: ServerPageFlipGeom): string {
  const r = (n: number) => Math.round(n);
  return (
    `m ${r(g.tl.x)} ${r(g.tl.y)} ` +
    `${quadToCubicAss(g.tl, g.flapTopCp, g.flapTip)} ` +
    `${quadToCubicAss(g.flapTip, g.flapBotCp, g.bl)} ` +
    `${quadToCubicAss(g.bl, g.creaseCp, g.tl)}`
  );
}

const SERVER_NOTE_THEMES: Record<
  NotePaperColor,
  {
    bgBGR: string;
    coverBGR: string;
    curlLightBGR: string;
    curlDarkBGR: string;
    under1BGR: string;
    under2BGR: string;
    borderBGR: string;
    lineBGR: string;
    textBGR: string;
  }
> = {
  wooden: {
    bgBGR: 'B8D8EA',       // #ead8b8 (Warm natural kraft / parchment paper)
    coverBGR: 'A8CFE4',    // #e4cfa8 (Blank unrolled cover paper)
    curlLightBGR: 'E0EFF8', // #f8efe0 (Paper backside cream highlight)
    curlDarkBGR: '5687A6',  // #a68756
    under1BGR: '92BED8',   // #d8be92
    under2BGR: '74A6C5',   // #c5a674
    borderBGR: '306082',   // #826030
    lineBGR: '6B8AA3',     // Subtle ruled line
    textBGR: '0C161F',     // #1f160c (Crisp dark walnut ink)
  },
  yellow: {
    bgBGR: 'A1F3FE',       // #fef3a1 (Library sticky note yellow)
    coverBGR: '8AF0FD',    // #fdf08a
    curlLightBGR: 'E0FBFF',
    curlDarkBGR: '1AA6C9',
    under1BGR: '63E3FA',
    under2BGR: '3AD0EE',
    borderBGR: '0C82B4',
    lineBGR: '4CA8CE',
    textBGR: '271811',     // #111827
  },
  pink: {
    bgBGR: 'EFE0FC',       // #fce0ef
    coverBGR: 'E7D2FA',
    curlLightBGR: 'FAF5FF',
    curlDarkBGR: '8F5BBE',
    under1BGR: 'D9B8F5',
    under2BGR: 'C497EB',
    borderBGR: '823CBE',
    lineBGR: 'B07AC8',
    textBGR: '1A121F',
  },
  green: {
    bgBGR: 'E2F9D7',       // #d7f9e2
    coverBGR: 'D8F6C9',
    curlLightBGR: 'F6FFF2',
    curlDarkBGR: '649C3F',
    under1BGR: 'C2EEAD',
    under2BGR: 'AADF89',
    borderBGR: '488C16',
    lineBGR: '82BA68',
    textBGR: '17220F',
  },
  blue: {
    bgBGR: 'FEEFD6',       // #d6effe
    coverBGR: 'FEE9C8',
    curlLightBGR: 'FFFAF3',
    curlDarkBGR: 'BE842E',
    under1BGR: 'FEDCAA',
    under2BGR: 'F8C882',
    borderBGR: 'AF740E',
    lineBGR: 'CCA055',
    textBGR: '2A1B0D',
  },
  dark: {
    bgBGR: '332016',       // #162033
    coverBGR: '3B261B',
    curlLightBGR: '554133',
    curlDarkBGR: '1A0E09',
    under1BGR: '2B1A11',
    under2BGR: '1D110B',
    borderBGR: 'D4F500',   // #00f5d4
    lineBGR: '605040',
    textBGR: 'FCFAF8',     // #f8fafc
  },
};

export function generateNoteAssSubtitles(
  words: WordItem[],
  style: SubtitleStyle,
  videoWidth: number,
  videoHeight: number,
  videoDuration?: number
): string {
  const shortSide = Math.min(videoWidth, videoHeight);
  const shortSideScale = shortSide / 1080;

  // LOCKED 9:16 SINGLE-PAPER STRIP GEOMETRY & UNIFORM FONT SIZE (Never changes across sheets!)
  const userFontSize = Number(style.fontSize) || 40;
  const fontSize = Math.max(36, Math.round(userFontSize * shortSideScale * 2.25));

  const noteW = Math.round(videoWidth * 0.80);
  const noteH = Math.round(Math.max(shortSide * 0.088, fontSize * 1.15));
  const noteX = Math.round((videoWidth - noteW) / 2);
  const noteY = Math.round(videoHeight * 0.875 - noteH / 2);
  const cornerR = Math.max(6, Math.round(shortSide * 0.0085));

  const themeKey = style.notePaperColor || 'wooden';
  const theme = SERVER_NOTE_THEMES[themeKey] || SERVER_NOTE_THEMES.wooden;
  const isFlyMode = style.noteExitStyle === 'fly';
  const isPageFlipMode = style.noteExitStyle === 'pageFlip';

  const maxWordsPerStrip = Math.min(2, Math.max(1, style.wordsPerScreen || 2));
  const wordGap = Math.max(18, Math.round(noteW * 0.036));
  const maxInnerW = Math.round(noteW * 0.88);

  const estimateWordWidth = (text: string) => {
    const clean = escapeAssText(text);
    const marks = (clean.match(/[\u09BC\u09BE-\u09CD\u09D7\u09E2\u09E3]/g) || []).length;
    const bases = Math.max(0, clean.length - marks);
    return Math.max(fontSize * 0.85, bases * fontSize * 0.5 + marks * fontSize * 0.16);
  };

  // 1. Clean & normalize words
  const cleanWords: WordItem[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const clean = (w.word || '').replace(/\uFFFD/g, '').trim();
    if (!clean) continue;
    cleanWords.push({
      ...w,
      word: clean,
      start: Math.max(0, Number(w.start) || 0),
      end: Math.max(Number(w.end) || w.start + 0.3, w.start + 0.12),
    });
  }

  // Ensure monotonic non-overlapping times
  cleanWords.sort((a, b) => a.start - b.start);
  for (let i = 0; i < cleanWords.length - 1; i++) {
    if (cleanWords[i].end > cleanWords[i + 1].start) {
      cleanWords[i].end = Math.max(cleanWords[i].start + 0.08, cleanWords[i + 1].start);
    }
  }

  // 2. Width-aware greedy chunking at LOCKED fontSize: strictly max 2 words per paper strip
  const groups: WordItem[][] = [];
  let currentGroup: WordItem[] = [];
  let currentGroupW = 0;

  for (let i = 0; i < cleanWords.length; i++) {
    const w = cleanWords[i];
    const wWidth = estimateWordWidth(w.word);
    const nextW = currentGroup.length === 0 ? wWidth : currentGroupW + wordGap + wWidth;

    if (currentGroup.length > 0 && (currentGroup.length >= maxWordsPerStrip || nextW > maxInnerW)) {
      groups.push(currentGroup);
      currentGroup = [w];
      currentGroupW = wWidth;
    } else {
      currentGroup.push(w);
      currentGroupW = nextW;
    }
  }
  if (currentGroup.length > 0) groups.push(currentGroup);

  const exitDur = isFlyMode ? 0.48 : 0.38;
  const chunks: NoteChunk[] = [];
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
      const displayStart = idx === 0 ? rawStart : chunks[idx - 1].flipEnd;
      chunks.push({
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
      chunks.push({
        words: group,
        start: rawStart,
        end,
        wordsEnd,
        flipStart: wordsEnd,
        flipEnd: end,
      });
    }
  }

  const cylW = Math.max(14, Math.round(shortSide * 0.02));
  const cylExtraH = Math.max(4, Math.round(shortSide * 0.006));
  const cylOffsetX = Math.round(cylW * 0.28);
  const cylOffsetY = Math.round(cylExtraH / 2);

  const linePad = Math.max(8, Math.round(noteW * 0.03));

  const boxDrawing = makeAssRoundedBox(noteW, noteH, cornerR);
  const ruleLineDrawing = makeAssHLine(Math.max(20, noteW - linePad * 2));
  const cylinderDrawing = makeAssRoundedBox(cylW, noteH + cylExtraH, Math.max(4, Math.round(cylW * 0.38)));
  const fullCoverBox = makeAssRoundedBox(noteW, noteH, cornerR);

  const flyShiftX = Math.round(260 * shortSideScale);
  const flyShiftY = Math.round(210 * shortSideScale);
  const rollShiftX = Math.round(280 * shortSideScale);

  let events = '';

  const buildPlacedWords = (groupWords: WordItem[]) => {
    const estWidths = groupWords.map((w) => estimateWordWidth(w.word));
    const gapsW = Math.max(0, groupWords.length - 1) * wordGap;
    const totalTextW = estWidths.reduce((a, b) => a + b, 0) + gapsW;
    const leftStart = noteX + (noteW - totalTextW) / 2;

    const halfGap = Math.round(wordGap / 2);
    const splitX =
      groupWords.length === 2
        ? Math.round(leftStart + estWidths[0] + halfGap)
        : Math.round(noteX + noteW / 2);

    return groupWords.map((w, idx) => {
      if (groupWords.length === 1) {
        return {
          word: w,
          anchor: 5,
          anchorX: Math.round(noteX + noteW / 2),
          segStart: Math.max(
            noteX + Math.round(shortSide * 0.01),
            Math.round(leftStart - shortSide * 0.01)
          ),
          segEnd: noteX + noteW,
        };
      }
      if (idx === 0) {
        return {
          word: w,
          anchor: 6,
          anchorX: splitX - halfGap,
          segStart: Math.max(
            noteX + Math.round(shortSide * 0.01),
            Math.round(leftStart - shortSide * 0.01)
          ),
          segEnd: splitX,
        };
      }
      return {
        word: w,
        anchor: 4,
        anchorX: splitX + halfGap,
        segStart: splitX,
        segEnd: noteX + noteW,
      };
    });
  };

  const ruleY1 = Math.round(noteY + noteH * 0.34);
  const ruleY2 = Math.round(noteY + noteH * 0.72);
  const wordCenterY = Math.round(noteY + noteH / 2 + Math.max(2, noteH * 0.02));
  const noteCenterX = Math.round(noteX + noteW / 2);
  const joinAssWords = (chunkWords: WordItem[]) =>
    chunkWords.map((w) => formatAssWordWithEnglishFont(w.word, style.fontFamily, escapeAssText)).join('  ');

  chunks.forEach((chunk, chunkIdx) => {
    const cStartSec = chunk.start;
    const cWordsEndSec = chunk.wordsEnd;
    const cEndSec = videoDuration ? Math.min(videoDuration, chunk.end) : chunk.end;

    if (cEndSec <= cStartSec) return;

    const placedWords = buildPlacedWords(chunk.words);
    const fullLineText = joinAssWords(chunk.words);

    if (isPageFlipMode) {
      // --- 3D BOOK-PAGE BREEZE FLIP MODE (Left -> Right) ---
      const flipStartSec = Math.min(cEndSec, chunk.flipStart);
      const flipEndSec = cEndSec;

      // 1. Flat Resting Phase [cStartSec .. flipStartSec]
      if (flipStartSec > cStartSec + 0.005) {
        const flatStartStr = formatAssTime(cStartSec);
        const flatEndStr = formatAssTime(flipStartSec);

        events += `Dialogue: 1,${flatStartStr},${flatEndStr},NoteBackdrop,,0,0,0,,{\\pos(${noteX},${noteY})\\1c&H${theme.bgBGR}&\\3c&H${theme.borderBGR}&\\bord2\\shad6\\p1}${boxDrawing}{\\p0}\n`;
        events += `Dialogue: 1,${flatStartStr},${flatEndStr},NoteRule,,0,0,0,,{\\pos(${noteX + linePad},${ruleY1})\\1c&H${theme.lineBGR}&\\alpha&HC8&\\bord0\\p1}${ruleLineDrawing}{\\p0}\n`;
        events += `Dialogue: 1,${flatStartStr},${flatEndStr},NoteRule,,0,0,0,,{\\pos(${noteX + linePad},${ruleY2})\\1c&H${theme.lineBGR}&\\alpha&HC8&\\bord0\\p1}${ruleLineDrawing}{\\p0}\n`;
        events += `Dialogue: 2,${flatStartStr},${flatEndStr},NoteInkWord,,0,0,0,,{\\an5\\pos(${noteCenterX},${wordCenterY})\\fs${fontSize}\\1c&H${theme.textBGR}&\\3c&H${theme.bgBGR}&\\bord0\\shad0}${fullLineText}\n`;
      }

      // 2. 3D Book-Page Flip Phase [flipStartSec .. flipEndSec]
      const flipDur = flipEndSec - flipStartSec;
      if (flipDur > 0.015) {
        const flipStartStr = formatAssTime(flipStartSec);
        const flipEndStr = formatAssTime(flipEndSec);

        const nextChunk = chunkIdx + 1 < chunks.length ? chunks[chunkIdx + 1] : null;
        if (nextChunk) {
          // Underneath: Next chunk flat sheet + centered pre-printed words already waiting underneath!
          events += `Dialogue: 1,${flipStartStr},${flipEndStr},NoteBackdrop,,0,0,0,,{\\pos(${noteX},${noteY})\\1c&H${theme.bgBGR}&\\3c&H${theme.borderBGR}&\\bord2\\shad6\\p1}${boxDrawing}{\\p0}\n`;
          events += `Dialogue: 1,${flipStartStr},${flipEndStr},NoteRule,,0,0,0,,{\\pos(${noteX + linePad},${ruleY1})\\1c&H${theme.lineBGR}&\\alpha&HC8&\\bord0\\p1}${ruleLineDrawing}{\\p0}\n`;
          events += `Dialogue: 1,${flipStartStr},${flipEndStr},NoteRule,,0,0,0,,{\\pos(${noteX + linePad},${ruleY2})\\1c&H${theme.lineBGR}&\\alpha&HC8&\\bord0\\p1}${ruleLineDrawing}{\\p0}\n`;
          const nextFullText = joinAssWords(nextChunk.words);
          events += `Dialogue: 2,${flipStartStr},${flipEndStr},NoteInkWord,,0,0,0,,{\\an5\\pos(${noteCenterX},${wordCenterY})\\fs${fontSize}\\1c&H${theme.textBGR}&\\3c&H${theme.bgBGR}&\\bord0\\shad0}${nextFullText}\n`;
        }

        // Smooth 30fps vector slice animation of the 3D corner-break + rolled upper-right fly
        const numFrames = Math.max(12, Math.round(flipDur * 30));
        for (let f = 0; f < numFrames; f++) {
          const t0 = flipStartSec + (f / numFrames) * flipDur;
          const t1 = flipStartSec + ((f + 1) / numFrames) * flipDur;
          const s0 = formatAssTime(t0);
          const s1 = formatAssTime(t1);
          const p = (f + 0.5) / numFrames;

          const g = computeServerPageFlipGeom(noteX, noteY, noteW, noteH, p);

          // Feathered 3-band diagonal cast shadow falling leftward onto revealed left side of next page
          if (nextChunk && p < 0.88) {
            const topEdgeX = Math.min(noteX + noteW, Math.round(g.tl.x + noteW * 0.04));
            const botEdgeX = Math.min(noteX + noteW, Math.round(g.bl.x + noteW * 0.04));
            const maxShadowSpan = Math.max(
              32,
              Math.round(noteW * 0.26 * (1 - g.flyE * 0.4))
            );
            const fadeFactor = Math.max(0, 1 - p * 0.92);
            const bands = [
              { frac: 1.0, op: 0.08 * fadeFactor },
              { frac: 0.58, op: 0.11 * fadeFactor },
              { frac: 0.26, op: 0.15 * fadeFactor },
            ];
            bands.forEach((band) => {
              const span = Math.round(maxShadowSpan * band.frac);
              const lTop = Math.max(noteX, topEdgeX - span);
              const lBot = Math.max(noteX, botEdgeX - span);
              if (Math.max(topEdgeX - lTop, botEdgeX - lBot) > 2 && band.op > 0.015) {
                const alphaHex = Math.round((1 - band.op) * 255)
                  .toString(16)
                  .padStart(2, '0')
                  .toUpperCase();
                events += `Dialogue: 3,${s0},${s1},NoteRule,,0,0,0,,{\\pos(0,0)\\clip(${noteX},${noteY},${noteX + noteW},${noteY + noteH})\\1c&H000000&\\alpha&H${alphaHex}&\\bord0\\shad0\\p1}m ${lTop} ${noteY} l ${topEdgeX} ${noteY} l ${botEdgeX} ${noteY + noteH} l ${lBot} ${noteY + noteH}{\\p0}\n`;
              }
            });
          }

          // 3D Rolled & Peeled Front Sheet + Curled Dog-Ear Corner Flap
          const pageOpacity = g.p > 0.64 ? Math.max(0, 1 - (g.p - 0.64) / 0.36) : 1;
          if (pageOpacity > 0.01) {
            const pageAlphaHex = Math.round((1 - pageOpacity) * 255)
              .toString(16)
              .padStart(2, '0')
              .toUpperCase();
            const frontBezier = makeAssFrontSheetBezier(g);

            events += `Dialogue: 4,${s0},${s1},NoteBackdrop,,0,0,0,,{\\pos(0,0)\\1c&H${theme.bgBGR}&\\3c&H${theme.borderBGR}&\\alpha&H${pageAlphaHex}&\\bord2\\shad5\\p1}${frontBezier}{\\p0}\n`;

            // Centered curved phrase printed on the front face, clipped cleanly to frontBezier
            const fscx = Math.max(75, Math.round((1 - g.flyE * 0.22) * 100));
            const wp = g.pt(0.5, 0.52);
            const wpNext = g.pt(0.55, 0.52);
            const wpPrev = g.pt(0.45, 0.52);
            const slopeDeg = (
              (-Math.atan2(wpNext.y - wpPrev.y, Math.max(2, wpNext.x - wpPrev.x)) * 180) /
              Math.PI
            ).toFixed(1);

            events += `Dialogue: 5,${s0},${s1},NoteInkWord,,0,0,0,,{\\an5\\pos(${Math.round(wp.x)},${Math.round(wp.y)})\\clip(${frontBezier})\\fs${fontSize}\\fscx${fscx}\\frz${slopeDeg}\\alpha&H${pageAlphaHex}&\\1c&H${theme.textBGR}&\\3c&H${theme.bgBGR}&\\bord0\\shad0}${fullLineText}\n`;

            // Curled 3D Dog-Ear Corner Flap (cream underside curling up & right!)
            if (g.peelE > 0.02) {
              const flapBezier = makeAssCornerFlapBezier(g);
              events += `Dialogue: 6,${s0},${s1},NoteBackdrop,,0,0,0,,{\\pos(0,0)\\1c&H${theme.curlLightBGR}&\\3c&H${theme.borderBGR}&\\alpha&H${pageAlphaHex}&\\bord2\\shad4\\p1}${flapBezier}{\\p0}\n`;
            }
          }
        }
      }
      return;
    }

    const cStart = formatAssTime(cStartSec);
    const cEnd = formatAssTime(cEndSec);
    const wordsEndTime = formatAssTime(cWordsEndSec);

    // --- A. SINGLE CLEAN PAPER SHEET + RULED LINES (Roll / Fly Modes) ---
    if (isFlyMode) {
      const flyDurMs = Math.max(60, Math.round((cEndSec - cWordsEndSec) * 1000));
      events += `Dialogue: 1,${cStart},${wordsEndTime},NoteBackdrop,,0,0,0,,{\\pos(${noteX},${noteY})\\1c&H${theme.bgBGR}&\\3c&H${theme.borderBGR}&\\bord2\\shad6\\p1}${boxDrawing}{\\p0}\n`;
      events += `Dialogue: 1,${cStart},${wordsEndTime},NoteRule,,0,0,0,,{\\pos(${noteX + linePad},${ruleY1})\\1c&H${theme.lineBGR}&\\alpha&HC8&\\bord0\\p1}${ruleLineDrawing}{\\p0}\n`;
      events += `Dialogue: 1,${cStart},${wordsEndTime},NoteRule,,0,0,0,,{\\pos(${noteX + linePad},${ruleY2})\\1c&H${theme.lineBGR}&\\alpha&HC8&\\bord0\\p1}${ruleLineDrawing}{\\p0}\n`;

      if (cEndSec > cWordsEndSec + 0.02) {
        events += `Dialogue: 1,${wordsEndTime},${cEnd},NoteBackdrop,,0,0,0,,{\\move(${noteX},${noteY},${noteX + flyShiftX},${noteY - flyShiftY},0,${flyDurMs})\\1c&H${theme.bgBGR}&\\3c&H${theme.borderBGR}&\\bord2\\shad6\\t(0,${flyDurMs},\\frz-15\\alpha&HFF&)\\p1}${boxDrawing}{\\p0}\n`;
      }
    } else {
      const rollExitDurMs = Math.max(60, Math.round((cEndSec - cWordsEndSec) * 1000));
      events += `Dialogue: 1,${cStart},${wordsEndTime},NoteBackdrop,,0,0,0,,{\\pos(${noteX},${noteY})\\1c&H${theme.bgBGR}&\\3c&H${theme.borderBGR}&\\bord2\\shad6\\p1}${boxDrawing}{\\p0}\n`;
      events += `Dialogue: 1,${cStart},${wordsEndTime},NoteRule,,0,0,0,,{\\pos(${noteX + linePad},${ruleY1})\\1c&H${theme.lineBGR}&\\alpha&HC8&\\bord0\\p1}${ruleLineDrawing}{\\p0}\n`;
      events += `Dialogue: 1,${cStart},${wordsEndTime},NoteRule,,0,0,0,,{\\pos(${noteX + linePad},${ruleY2})\\1c&H${theme.lineBGR}&\\alpha&HC8&\\bord0\\p1}${ruleLineDrawing}{\\p0}\n`;

      if (cEndSec > cWordsEndSec + 0.02) {
        events += `Dialogue: 1,${wordsEndTime},${cEnd},NoteBackdrop,,0,0,0,,{\\move(${noteX},${noteY},${noteX + rollShiftX},${noteY},0,${rollExitDurMs})\\1c&H${theme.bgBGR}&\\3c&H${theme.borderBGR}&\\bord2\\shad6\\t(0,${rollExitDurMs},\\alpha&HFF&)\\p1}${boxDrawing}{\\p0}\n`;
      }
    }

    // --- B. FIXED CENTERED PRINTED TEXT ON SINGLE PAPER (100% Centered, Locked uniform fontSize) ---
    events += `Dialogue: 2,${cStart},${wordsEndTime},NoteInkWord,,0,0,0,,{\\an5\\pos(${noteCenterX},${wordCenterY})\\fs${fontSize}\\1c&H${theme.textBGR}&\\3c&H${theme.bgBGR}&\\bord0\\shad0}${fullLineText}\n`;

    if (cEndSec > cWordsEndSec + 0.02) {
      if (isFlyMode) {
        const flyDurMs = Math.max(60, Math.round((cEndSec - cWordsEndSec) * 1000));
        events += `Dialogue: 2,${wordsEndTime},${cEnd},NoteInkWord,,0,0,0,,{\\an5\\move(${noteCenterX},${wordCenterY},${noteCenterX + flyShiftX},${wordCenterY - flyShiftY},0,${flyDurMs})\\fs${fontSize}\\1c&H${theme.textBGR}&\\3c&H${theme.bgBGR}&\\bord0\\t(0,${flyDurMs},\\frz-15\\alpha&HFF&)}${fullLineText}\n`;
      } else {
        const rollDurMs = Math.max(60, Math.round((cEndSec - cWordsEndSec) * 1000));
        events += `Dialogue: 2,${wordsEndTime},${cEnd},NoteInkWord,,0,0,0,,{\\an5\\move(${noteCenterX},${wordCenterY},${noteCenterX + rollShiftX},${wordCenterY},0,${rollDurMs})\\fs${fontSize}\\1c&H${theme.textBGR}&\\3c&H${theme.bgBGR}&\\bord0\\t(0,${rollDurMs},\\alpha&HFF&)}${fullLineText}\n`;
      }
    }

    // --- C. PROGRESSIVE PAPER COVER & 3D CURLED ROLL CYLINDER (Roll Mode Only) ---
    if (!isFlyMode) {
      const endEdge = noteX + noteW;

      placedWords.forEach((pw, idx) => {
        const w = pw.word;
        const segStart = pw.segStart;
        const segEnd = pw.segEnd;

        const prevEndSec = idx === 0 ? cStartSec : placedWords[idx - 1].word.end;
        if (w.start > prevEndSec + 0.01) {
          const pStartStr = formatAssTime(prevEndSec);
          const pEndStr = formatAssTime(w.start);
          events += `Dialogue: 4,${pStartStr},${pEndStr},NoteCover,,0,0,0,,{\\pos(${noteX},${noteY})\\clip(${segStart},${noteY - 4},${endEdge + 4},${noteY + noteH + 4})\\1c&H${theme.coverBGR}&\\3c&H${theme.borderBGR}&\\bord2\\p1}${fullCoverBox}{\\p0}\n`;
          events += `Dialogue: 5,${pStartStr},${pEndStr},NoteRollCylinder,,0,0,0,,{\\pos(${segStart - cylOffsetX},${noteY - cylOffsetY})\\1c&H${theme.curlLightBGR}&\\3c&H${theme.curlDarkBGR}&\\bord2\\shad3\\p1}${cylinderDrawing}{\\p0}\n`;
        }

        const wStartStr = formatAssTime(w.start);
        const wEndStr = formatAssTime(w.end);
        const wDurMs = Math.max(60, Math.round((w.end - w.start) * 1000));

        events += `Dialogue: 4,${wStartStr},${wEndStr},NoteCover,,0,0,0,,{\\pos(${noteX},${noteY})\\clip(${segStart},${noteY - 4},${endEdge + 4},${noteY + noteH + 4})\\t(0,${wDurMs},\\clip(${segEnd},${noteY - 4},${endEdge + 4},${noteY + noteH + 4}))\\1c&H${theme.coverBGR}&\\3c&H${theme.borderBGR}&\\bord2\\p1}${fullCoverBox}{\\p0}\n`;
        events += `Dialogue: 5,${wStartStr},${wEndStr},NoteRollCylinder,,0,0,0,,{\\move(${segStart - cylOffsetX},${noteY - cylOffsetY},${segEnd - cylOffsetX},${noteY - cylOffsetY},0,${wDurMs})\\1c&H${theme.curlLightBGR}&\\3c&H${theme.curlDarkBGR}&\\bord2\\shad3\\p1}${cylinderDrawing}{\\p0}\n`;
      });
    }
  });

  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${videoWidth}
PlayResY: ${videoHeight}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: NoteBackdrop,${style.fontFamily},32,&H00${theme.bgBGR},&H00${theme.bgBGR},&H00${theme.borderBGR},&H00000000,0,0,0,0,100,100,0,0,1,2,4,7,0,0,0,1
Style: NoteRule,${style.fontFamily},32,&H00${theme.lineBGR},&H00${theme.lineBGR},&H00${theme.lineBGR},&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1
Style: NoteInkWord,${style.fontFamily},${fontSize},&H00${theme.textBGR},&H00${theme.textBGR},&H00${theme.bgBGR},&H00000000,1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1
Style: NoteCover,${style.fontFamily},32,&H00${theme.coverBGR},&H00${theme.coverBGR},&H00${theme.borderBGR},&H00000000,0,0,0,0,100,100,0,0,1,2,0,7,0,0,0,1
Style: NoteRollCylinder,${style.fontFamily},32,&H00${theme.curlLightBGR},&H00${theme.curlLightBGR},&H00${theme.curlDarkBGR},&H00000000,0,0,0,0,100,100,0,0,1,2,3,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events}`;
}
