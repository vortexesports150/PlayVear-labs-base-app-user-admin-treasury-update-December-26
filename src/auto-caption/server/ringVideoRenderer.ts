import fs from 'fs';
import { WordItem, SubtitleStyle } from '../types';
import { hexToAssColor, formatAssTime } from './assGenerator';
import { formatAssWordWithEnglishFont } from '../utils/englishFontHelper';

// Wide Front-Facing Rotating Ring Band positioned in the lower third of 9:16 (1080x1920)
// Room for 3 simultaneous words: Upcoming (Left rising) + Current (Center big) + Previous (Right dipping & fading)
export const RING_SPRITE_W = 920;
export const RING_SPRITE_H = 210;
export const RING_OVERLAY_X = 80;   // (1080 - 920) / 2 -> horizontally dead center
export const RING_OVERLAY_Y = 1545; // Cleanly inside bottom third of 9:16 (1545..1755)

const CX = RING_SPRITE_W / 2; // 460
const CY = RING_SPRITE_H / 2; // 105
const BAND_HALF_W = 430;      // Visible front arc width (-430..+430 -> 860px wide)
const HALF_H_CENTER = 76;     // Wide middle height = 152px
const HALF_H_EDGE = 44;       // Narrower at curved left/right wrap edges = 88px

function parseHexRgb(hex: string): [number, number, number] {
  const clean = (hex || '#00f5d4').replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 245,
      parseInt(clean[2] + clean[2], 16) || 212,
    ];
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 0,
      parseInt(clean.slice(2, 4), 16) || 0,
      parseInt(clean.slice(4, 6), 16) || 0,
    ];
  }
  return [0, 245, 212];
}

function escapeAssText(text: string): string {
  return (text || '')
    .replace(/\uFFFD/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .trim();
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function bandHalfHeightAt(nx: number): number {
  const t = clamp(Math.abs(nx), 0, 1);
  return HALF_H_CENTER - (HALF_H_CENTER - HALF_H_EDGE) * Math.pow(t, 1.85);
}

function edgeAlphaAt(nx: number): number {
  const t = clamp(Math.abs(nx), 0, 1);
  if (t <= 0.74) return 1;
  return clamp(1 - (t - 0.74) / 0.26, 0, 1);
}

function blendPixel(
  buf: Buffer,
  idx: number,
  sr: number,
  sg: number,
  sb: number,
  sa: number
) {
  if (sa <= 0) return;
  const a = clamp(sa, 0, 1);
  const da = buf[idx + 3] / 255;
  const outA = a + da * (1 - a);
  if (outA <= 0.001) return;
  buf[idx] = Math.round((sr * a + buf[idx] * da * (1 - a)) / outA);
  buf[idx + 1] = Math.round((sg * a + buf[idx + 1] * da * (1 - a)) / outA);
  buf[idx + 2] = Math.round((sb * a + buf[idx + 2] * da * (1 - a)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function drawVerticalRib(
  buf: Buffer,
  w: number,
  h: number,
  xCenter: number,
  yTop: number,
  yBot: number,
  halfWidth: number,
  r: number,
  g: number,
  b: number,
  alpha: number
) {
  const minX = Math.max(0, Math.floor(xCenter - halfWidth - 2));
  const maxX = Math.min(w - 1, Math.ceil(xCenter + halfWidth + 2));
  const minY = Math.max(0, Math.floor(yTop));
  const maxY = Math.min(h - 1, Math.ceil(yBot));

  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      const dist = Math.abs(px - xCenter);
      if (dist <= halfWidth + 1.0) {
        const aa = clamp(halfWidth + 0.9 - dist, 0, 1);
        blendPixel(buf, (py * w + px) * 4, r, g, b, alpha * aa);
      }
    }
  }
}

/**
 * Generates a 1.0-second seamless 30-frame raw RGBA loop (920x210 @ 30fps)
 * for the front-facing 3-word Rotating Ring:
 * - Wide middle face (152px tall) curving into tapered left & right edges
 * - Rotates Left -> Right continuously so:
 *   Upcoming word rises on the Left -> Current word sits big in Center -> Previous word dips & fades on Right!
 */
export function generateTireRingSpriteLoop(
  outputRgbaPath: string,
  ringColorHex: string
): void {
  const [rr, rg, rb] = parseHexRgb(ringColorHex);
  const frameBytes = RING_SPRITE_W * RING_SPRITE_H * 4;
  const baseBuf = Buffer.alloc(frameBytes);

  for (let y = 0; y < RING_SPRITE_H; y++) {
    for (let x = 0; x < RING_SPRITE_W; x++) {
      const idx = (y * RING_SPRITE_W + x) * 4;
      const dx = x - CX;
      const nx = dx / BAND_HALF_W;
      if (Math.abs(nx) >= 1.02) continue;

      const fadeX = edgeAlphaAt(nx);
      if (fadeX <= 0.005) continue;

      const halfH = bandHalfHeightAt(nx);
      const dy = Math.abs(y - CY);

      if (dy > halfH && dy < halfH + 14) {
        const glow = Math.pow(1 - (dy - halfH) / 14, 2) * 0.32 * fadeX;
        blendPixel(baseBuf, idx, rr, rg, rb, glow);
      }

      if (dy <= halfH + 1.5) {
        const aaY = clamp((halfH + 1.5 - dy) / 2.0, 0, 1);
        const mask = aaY * fadeX;

        const cylLight = Math.cos(clamp(nx, -1, 1) * (Math.PI / 2));
        const vertShade = 1 - Math.pow(clamp(dy / halfH, 0, 1), 2) * 0.45;
        const baseShade = 10 + Math.round(cylLight * vertShade * 14);
        blendPixel(baseBuf, idx, baseShade, baseShade + 5, baseShade + 14, 0.93 * mask);

        const centerGlow = cylLight * vertShade;
        if (centerGlow > 0.15) {
          blendPixel(baseBuf, idx, rr, rg, rb, 0.1 * centerGlow * mask);
        }

        const dRail = Math.abs(dy - (halfH - 2.5));
        if (dRail < 6.5) {
          const core = clamp(1 - dRail / 2.4, 0, 1);
          const glow = Math.pow(clamp(1 - dRail / 6.5, 0, 1), 2);
          blendPixel(baseBuf, idx, rr, rg, rb, glow * 0.52 * fadeX);
          if (core > 0) {
            blendPixel(baseBuf, idx, rr, rg, rb, core * 0.96 * fadeX);
          }
        }

        const dGroove = Math.abs(dy - (halfH - 18));
        if (dGroove < 1.8) {
          const gAlpha = clamp(1 - dGroove / 1.8, 0, 1) * 0.34 * fadeX;
          blendPixel(baseBuf, idx, rr, rg, rb, gAlpha);
        }
      }
    }
  }

  // 2. Render 30 animated frames (24 cylindrical ring ribs @ 15 deg; +4 steps/sec = 60 deg/sec Left -> Right)
  const totalFrames = 30;
  const numTreads = 24;
  const stepAngle = (Math.PI * 2) / numTreads;
  const fd = fs.openSync(outputRgbaPath, 'w');
  try {
    for (let f = 0; f < totalFrames; f++) {
      const frame = Buffer.from(baseBuf);
      // Increasing theta moves ring surface Left (-1) -> Center (0) -> Right (+1)
      const phaseRad = (f / totalFrames) * (stepAngle * 4);

      for (let t = 0; t < numTreads; t++) {
        const theta = ((phaseRad + t * stepAngle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const signedTheta = theta > Math.PI ? theta - Math.PI * 2 : theta;
        if (Math.abs(signedTheta) >= Math.PI / 2 - 0.08) continue;

        const sinT = Math.sin(signedTheta);
        const cosT = Math.cos(signedTheta);
        const rx = CX + BAND_HALF_W * 0.96 * sinT;
        const nx = (rx - CX) / BAND_HALF_W;
        const fadeX = edgeAlphaAt(nx);
        if (fadeX <= 0.02) continue;

        const halfH = bandHalfHeightAt(nx);
        const ribHalfW = 1.4 + cosT * 1.8;
        const shoulderAlpha = (0.35 + 0.5 * cosT) * fadeX;

        drawVerticalRib(
          frame, RING_SPRITE_W, RING_SPRITE_H, rx,
          CY - halfH + 5, CY - halfH + 17,
          ribHalfW, rr, rg, rb, shoulderAlpha
        );
        drawVerticalRib(
          frame, RING_SPRITE_W, RING_SPRITE_H, rx,
          CY + halfH - 17, CY + halfH - 5,
          ribHalfW, rr, rg, rb, shoulderAlpha
        );
        drawVerticalRib(
          frame, RING_SPRITE_W, RING_SPRITE_H, rx,
          CY - halfH + 20, CY + halfH - 20,
          Math.max(1.0, ribHalfW * 0.7), rr, rg, rb, 0.1 * cosT * fadeX
        );
      }

      fs.writeSync(fd, frame);
    }
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Generates timestamp-synced ASS subtitle events for the 3-Word 3D Rotating Ring:
 * At any active timestamp, 3 words appear simultaneously on the ring:
 * - Layer 0 (Left rising): Upcoming/Next word rising up along the left curve
 * - Layer 1 (Center big): Current spoken word at full user-selected font size in dead center
 * - Layer 0 (Right dipping): Previous word curving down & fading out on the right side
 */
export function generateRingAssSubtitles(
  words: WordItem[],
  style: SubtitleStyle,
  videoWidth = 1080,
  videoHeight = 1920,
  videoDuration?: number
): string {
  const textBGR = hexToAssColor(style.activeColor || '#00f5d4');
  const sideTextBGR = hexToAssColor(style.baseColor || '#CBD5E1');
  const outlineBGR = '060A14';

  // Scale cleanly from slider (24..72px) so center word visibly grows up to full 152px ring height (~148 ASS units)
  const sliderSize = Math.min(76, Math.max(20, Number(style.fontSize) || 56));
  const fontSize = Math.max(40, Math.round((videoWidth / 1080) * sliderSize * 2.05));

  const deduplicated: WordItem[] = [];
  for (let i = 0; i < words.length; i++) {
    const cur = words[i];
    const cleanWord = (cur.word || '').replace(/\uFFFD/g, '').trim();
    if (!cleanWord) continue;
    const prev = deduplicated[deduplicated.length - 1];
    if (prev && prev.word.trim() === cleanWord && Math.abs(cur.start - prev.start) < 0.3) {
      prev.end = Math.max(prev.end, cur.end);
    } else {
      deduplicated.push({ ...cur, word: cleanWord });
    }
  }

  const maxDur = videoDuration && videoDuration > 0.5 ? videoDuration : 0;
  const normalizedWords = deduplicated
    .map((w) => {
      let s = Math.max(0, Number(w.start) || 0);
      let e = Math.max(s + 0.14, Number(w.end) || s + 0.38);
      if (maxDur > 0) {
        if (s >= maxDur - 0.08) s = Math.max(0, maxDur - 0.18);
        e = Math.min(maxDur, Math.max(s + 0.08, e));
      }
      return { ...w, start: s, end: e };
    })
    .sort((a, b) => a.start - b.start);

  for (let i = 0; i < normalizedWords.length - 1; i++) {
    if (normalizedWords[i].end > normalizedWords[i + 1].start) {
      normalizedWords[i].end = Math.max(
        normalizedWords[i].start + 0.06,
        normalizedWords[i + 1].start
      );
    }
  }

  const ringScale = videoWidth / 1080;
  const xCenter = Math.round(videoWidth / 2); // 540 at 1080p, 360 at 720p
  const yCenter = Math.round((RING_OVERLAY_Y + CY) * ringScale); // 1650 at 1080p, 1100 at 720p
  const wrapRadius = Math.round(ringScale * 355);

  const fitWordFactor = (txt: string, maxW: number) => {
    const estW = txt.length * fontSize * 0.54;
    return estW > maxW ? Math.max(0.52, maxW / estW) : 1;
  };

  let events = '';

  normalizedWords.forEach((curWord, idx) => {
    const prevWord = idx > 0 ? normalizedWords[idx - 1] : null;
    const nextWord = idx < normalizedWords.length - 1 ? normalizedWords[idx + 1] : null;

    const startSec = curWord.start;
    let endSec = nextWord
      ? Math.min(nextWord.start, curWord.end + 0.45)
      : curWord.end + 0.55;
    if (nextWord && nextWord.start > endSec && nextWord.start - endSec < 0.7) {
      endSec = nextWord.start;
    }
    if (maxDur > 0) {
      endSec = Math.min(maxDur, endSec);
    }
    if (endSec <= startSec) {
      endSec = maxDur > 0 ? Math.min(maxDur, startSec + 0.1) : startSec + 0.12;
    }
    if (endSec <= startSec) return;

    const start = formatAssTime(startSec);
    const end = formatAssTime(endSec);
    const durMs = Math.max(80, Math.round((endSec - startSec) * 1000));
    const settleMs = Math.min(130, Math.round(durMs * 0.35));

    // 1. CURRENT WORD (Center — Big at full user-chosen fontSize, arrives smoothly from left-center into dead center)
    const curRawText = escapeAssText(curWord.word);
    const curText = formatAssWordWithEnglishFont(curWord.word, style.fontFamily, escapeAssText);
    const curFit = fitWordFactor(curRawText, Math.round((videoWidth / 1080) * 390));
    const curScale = Math.round(100 * curFit);
    const curStartScale = Math.round(82 * curFit);
    const xCurStart = Math.round(xCenter - wrapRadius * Math.sin((18 * Math.PI) / 180));
    const yCurStart = yCenter + 4;
    events += `Dialogue: 1,${start},${end},RingActive,,0,0,0,,{\\an5\\fs${fontSize}\\move(${xCurStart},${yCurStart},${xCenter},${yCenter},0,${settleMs})\\1c&H${textBGR}&\\3c&H${outlineBGR}&\\bord3\\shad0\\blur0\\fry-18\\fscx${curStartScale}\\fscy${curStartScale}\\alpha&H25&\\t(0,${settleMs},\\fry0\\fscx${curScale}\\fscy${curScale}\\alpha&H00&)}${curText}\n`;

    // 2. UPCOMING / NEXT WORD (Left side rising up along curve with the spinning ring)
    if (nextWord) {
      const nextRawText = escapeAssText(nextWord.word);
      const nextText = formatAssWordWithEnglishFont(nextWord.word, style.fontFamily, escapeAssText);
      const nextFit = fitWordFactor(nextRawText, Math.round((videoWidth / 1080) * 290));
      const nx0 = Math.round(xCenter - wrapRadius * Math.sin((66 * Math.PI) / 180));
      const nx1 = Math.round(xCenter - wrapRadius * Math.sin((45 * Math.PI) / 180));
      const ny0 = yCenter + 14;
      const ny1 = yCenter + 2;
      const nsx0 = Math.round(54 * nextFit);
      const nsy0 = Math.round(50 * nextFit);
      const nsx1 = Math.round(72 * nextFit);
      const nsy1 = Math.round(68 * nextFit);
      events += `Dialogue: 0,${start},${end},RingActive,,0,0,0,,{\\an5\\fs${fontSize}\\move(${nx0},${ny0},${nx1},${ny1},0,${durMs})\\1c&H${sideTextBGR}&\\3c&H${outlineBGR}&\\bord2\\shad0\\blur0\\fry-62\\fscx${nsx0}\\fscy${nsy0}\\alpha&H98&\\t(0,${durMs},\\fry-42\\fscx${nsx1}\\fscy${nsy1}\\alpha&H22&)}${nextText}\n`;
    }

    // 3. PREVIOUS WORD (Right side sinking down & fading out where ring curves away)
    if (prevWord) {
      const prevRawText = escapeAssText(prevWord.word);
      const prevText = formatAssWordWithEnglishFont(prevWord.word, style.fontFamily, escapeAssText);
      const prevFit = fitWordFactor(prevRawText, Math.round((videoWidth / 1080) * 290));
      const px0 = Math.round(xCenter + wrapRadius * Math.sin((45 * Math.PI) / 180));
      const px1 = Math.round(xCenter + wrapRadius * Math.sin((68 * Math.PI) / 180));
      const py0 = yCenter + 2;
      const py1 = yCenter + 16;
      const psx0 = Math.round(72 * prevFit);
      const psy0 = Math.round(68 * prevFit);
      const psx1 = Math.round(52 * prevFit);
      const psy1 = Math.round(48 * prevFit);
      events += `Dialogue: 0,${start},${end},RingActive,,0,0,0,,{\\an5\\fs${fontSize}\\move(${px0},${py0},${px1},${py1},0,${durMs})\\1c&H${sideTextBGR}&\\3c&H${outlineBGR}&\\bord2\\shad0\\blur0\\fry42\\fscx${psx0}\\fscy${psy0}\\alpha&H22&\\t(0,${durMs},\\fry64\\fscx${psx1}\\fscy${psy1}\\alpha&HF2&)}${prevText}\n`;
    }
  });

  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${videoWidth}
PlayResY: ${videoHeight}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: RingActive,${style.fontFamily},${fontSize},&H00${textBGR},&H00${textBGR},&H00${outlineBGR},&H00000000,1,0,0,0,100,100,0,0,1,3,0,5,40,40,40,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events}`;
}
