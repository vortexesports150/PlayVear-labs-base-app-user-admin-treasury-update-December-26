import { AiCaptionBlock, AiCaptionPlan } from '../types';
import { formatAssTime, hexToAssColor } from './assGenerator';
import { formatAssWordWithEnglishFont } from '../utils/englishFontHelper';

function escapeAssText(text: string): string {
  return (text || '')
    .replace(/\uFFFD/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .trim();
}

function resolveBlockCoordinates(
  block: AiCaptionBlock,
  videoWidth: number,
  videoHeight: number
): { x: number; y: number; maxBoxWidth: number } {
  const isLandscape = videoWidth > videoHeight;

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

  // Center pivot (\an5): constrain maxBoxWidth to twice the distance to nearest side edge minus margin
  const nearestEdgeMargin = Math.max(17, Math.min(xPct, 100 - xPct) - 5);
  const maxBoxWidth = Math.min(
    Math.round(videoWidth * 0.88),
    Math.max(Math.round(videoWidth * 0.34), Math.round(videoWidth * ((nearestEdgeMargin * 2) / 100)))
  );

  return {
    x: Math.round(videoWidth * (xPct / 100)),
    y: Math.round(videoHeight * (yPct / 100)),
    maxBoxWidth,
  };
}

function darkenHex(hex: string, factor = 0.32): string {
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

function deriveContrastingGlowFallback(textHex: string | undefined): string {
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
  if (s < 0.16 && l >= 0.72) return '#00f5d4'; // White text -> Electric Cyan glow
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  if (h >= 38 && h <= 72) return '#ff2e74';   // Yellow -> Electric Rose
  if (h > 72 && h <= 168) return '#00c8ff';   // Green -> Electric Sky-Cyan
  if (h > 168 && h <= 255) return '#d946ef';  // Blue -> Electric Magenta-Violet
  if (h >= 295 && h <= 346) return '#00e5ff'; // Rose -> Electric Cyan
  if (h > 346 || h < 22) return '#00e5ff';    // Red -> Electric Cyan
  if (h >= 22 && h < 38) return '#00e5ff';    // Orange -> Electric Cyan
  return '#00f5d4';                            // Purple -> Electric Cyan
}

interface DisplayToken {
  id: string;
  word: string;
  start: number;
  end: number;
  isBadge?: boolean;
  wordIndexInBlock: number;
}

function buildBlockLayoutLines(
  block: AiCaptionBlock,
  isLarge: boolean,
  isMedium: boolean,
  forceSingleLine = false
): DisplayToken[][] {
  const displayTokens: DisplayToken[] = [];
  const rawSuffix = typeof block.suffix === 'string' ? block.suffix.trim() : '';
  const safeSuffix = /^[?!]$/.test(rawSuffix) ? rawSuffix : '';

  block.words.forEach((w, idx) => {
    const isLast = idx === block.words.length - 1;
    const text =
      isLast && safeSuffix && !/[?？!।]$/.test(w.word) ? `${w.word}${safeSuffix}` : w.word;
    displayTokens.push({
      id: w.id,
      word: text,
      start: w.start,
      end: w.end,
      wordIndexInBlock: idx,
    });
  });

  if (displayTokens.length <= 1 || forceSingleLine) {
    return displayTokens.length ? [displayTokens] : [];
  }

  const totalChars = displayTokens.map((t) => t.word).join(' ').length;
  const shouldTwoLines =
    block.layoutMode === 'multi_line' ||
    (isLarge && (displayTokens.length >= 3 || totalChars > 13)) ||
    (isMedium && (displayTokens.length >= 4 || totalChars > 18)) ||
    (!isLarge && !isMedium && (displayTokens.length >= 4 || totalChars > 21));

  if (!shouldTwoLines || (displayTokens.length === 2 && totalChars <= 10)) {
    return [displayTokens];
  }

  // Split cleanly into 2 balanced crisp lines (e.g., "সব কাজ" / "নিমেষেই!")
  let bestSplit = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < displayTokens.length; i++) {
    const l1 = displayTokens.slice(0, i).map((t) => t.word).join(' ').length;
    const l2 = displayTokens.slice(i).map((t) => t.word).join(' ').length;
    const diff = Math.abs(l1 - l2);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestSplit = i;
    }
  }
  return [
    displayTokens.slice(0, bestSplit),
    displayTokens.slice(bestSplit),
  ];
}

function estimateVisualCharUnits(text: string): number {
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    // Bengali halant (hasanta) joins consonants into a compact conjunct
    if (code === 0x09cd) {
      units -= 0.18;
      continue;
    }
    // Zero-width Bengali combining marks (chandrabindu, nukta, u/uu/ri kars, ZWJ/ZWNJ)
    if (
      code === 0x0981 ||
      code === 0x09bc ||
      (code >= 0x09c1 && code <= 0x09c4) ||
      code === 0x09e2 ||
      code === 0x09e3 ||
      code === 0x200c ||
      code === 0x200d
    ) {
      continue;
    }
    // Side-attaching narrow Bengali vowel signs (aa, i, ii, e, ai)
    if (
      code === 0x09be ||
      code === 0x09bf ||
      code === 0x09c0 ||
      code === 0x09c7 ||
      code === 0x09c8
    ) {
      units += 0.28;
      continue;
    }
    // Two-sided Bengali vowel signs (o, au) & anusvara/visarga
    if (code === 0x09cb || code === 0x09cc || code === 0x0982 || code === 0x0983) {
      units += 0.42;
      continue;
    }
    // Spaces and thin punctuation
    if (
      code === 0x20 ||
      code === 0x21 ||
      code === 0x2e ||
      code === 0x2c ||
      code === 0x3a ||
      code === 0x3b ||
      code === 0x27 ||
      code === 0x7c ||
      code === 0x0964
    ) {
      units += 0.3;
      continue;
    }
    // Narrow Latin characters
    if ('ilI1tfjr'.includes(text[i])) {
      units += 0.48;
      continue;
    }
    // Bengali or Latin base character
    units += 1.0;
  }
  return Math.max(1.2, units);
}

// All libass \p1 vector paths MUST use non-negative coordinates [0..w] x [0..h]
// so \an5\pos(x,y) centers the bounding box accurately at (x,y) and rotates/scales around center.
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

function buildEllipsePath(w: number, h: number): string {
  const width = Math.max(10, Math.round(w));
  const height = Math.max(10, Math.round(h));
  const rx = Math.round(width / 2);
  const ry = Math.round(height / 2);
  const kx = Math.max(1, Math.round(rx * 0.552));
  const ky = Math.max(1, Math.round(ry * 0.552));
  return (
    `m ${rx} 0 ` +
    `b ${rx + kx} 0 ${width} ${ry - ky} ${width} ${ry} ` +
    `b ${width} ${ry + ky} ${rx + kx} ${height} ${rx} ${height} ` +
    `b ${rx - kx} ${height} 0 ${ry + ky} 0 ${ry} ` +
    `b 0 ${ry - ky} ${rx - kx} 0 ${rx} 0`
  );
}

function buildSparkleStarPath(rOuter: number, rInner: number): string {
  const rO = Math.max(6, Math.round(rOuter));
  const rI = Math.max(1, Math.round(rInner));
  const d = rO * 2;
  return (
    `m ${rO} 0 ` +
    `b ${rO + rI} ${rO - rI} ${rO + rI} ${rO - rI} ${d} ${rO} ` +
    `b ${rO + rI} ${rO + rI} ${rO + rI} ${rO + rI} ${rO} ${d} ` +
    `b ${rO - rI} ${rO + rI} ${rO - rI} ${rO + rI} 0 ${rO} ` +
    `b ${rO - rI} ${rO - rI} ${rO - rI} ${rO - rI} ${rO} 0`
  );
}

function buildBokehDotPath(radius: number): string {
  const r = Math.max(3, Math.round(radius));
  const k = Math.max(1, Math.round(r * 0.552));
  const d = r * 2;
  return (
    `m ${r} 0 ` +
    `b ${r + k} 0 ${d} ${r - k} ${d} ${r} ` +
    `b ${d} ${r + k} ${r + k} ${d} ${r} ${d} ` +
    `b ${r - k} ${d} 0 ${r + k} 0 ${r} ` +
    `b 0 ${r - k} ${r - k} 0 ${r} 0`
  );
}

function buildEnergySweepPath(w: number, h: number): string {
  const width = Math.max(54, Math.round(w));
  const height = Math.max(14, Math.round(h));
  const topC1x = Math.round(width * 0.36);
  const topC1y = Math.round(height * 0.42);
  const topC2x = Math.round(width * 0.68);
  const topC2y = Math.round(height * 0.16);
  const botC1x = Math.round(width * 0.64);
  const botC1y = Math.round(height * 0.58);
  const botC2x = Math.round(width * 0.34);
  const botC2y = Math.round(height * 0.80);
  return (
    `m 0 ${height} ` +
    `b ${topC1x} ${topC1y} ${topC2x} ${topC2y} ${width} 0 ` +
    `b ${botC1x} ${botC1y} ${botC2x} ${botC2y} 0 ${height}`
  );
}

function toAssAlphaHex(alphaByte: number): string {
  const clamped = Math.max(0, Math.min(255, Math.round(alphaByte)));
  return clamped.toString(16).toUpperCase().padStart(2, '0');
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

/**
 * Generates an initial ASS override tag plus monotonically increasing \t(t1,t2,...) segments
 * forming a smooth triangle-wave pulse aligned to phaseOffsetMs so consecutive word slices
 * continue the exact same lighting wave seamlessly without jumping.
 */
function buildWavePulseTags(
  durationMs: number,
  halfPeriodMs: number,
  phaseOffsetMs: number,
  formatAtWave: (wave01: number) => string
): string {
  const hp = Math.max(120, Math.round(halfPeriodMs));
  const fullPeriod = hp * 2;
  const evalWave = (absMs: number): number => {
    const pos = ((absMs % fullPeriod) + fullPeriod) % fullPeriod;
    return pos <= hp ? pos / hp : 2 - pos / hp;
  };

  let tags = formatAtWave(evalWave(phaseOffsetMs));
  const dur = Math.max(60, Math.round(durationMs));
  let curRel = 0;

  while (curRel < dur) {
    const curAbs = phaseOffsetMs + curRel;
    const nextBoundaryAbs = (Math.floor(curAbs / hp) + 1) * hp;
    let nextRel = Math.min(dur, nextBoundaryAbs - phaseOffsetMs);
    if (nextRel <= curRel) {
      nextRel = Math.min(dur, curRel + hp);
    }
    const targetWave = evalWave(phaseOffsetMs + nextRel);
    tags += `\\t(${curRel},${nextRel},${formatAtWave(targetWave)})`;
    curRel = nextRel;
  }

  return tags;
}

interface BlockOrient {
  frx: number;
  fry: number;
  frz: number;
  isFlip3d: boolean;
}

function getBlockOrientation(block: AiCaptionBlock): BlockOrient {
  const frz = Number((-(Number(block.rotateDeg) || 0)).toFixed(1));
  const frx = Number((Number(block.tiltXDeg) || 0).toFixed(1));
  const fry = Number((Number(block.tiltYDeg) || 0).toFixed(1));
  return {
    frx,
    fry,
    frz,
    isFlip3d: block.effect3d === 'flip_3d',
  };
}

function buildStaticOrientTags(o: BlockOrient, skipZ = false, skipXY = false): string {
  let s = '';
  if (!skipXY) {
    if (o.frx !== 0) s += `\\frx${o.frx}`;
    if (o.fry !== 0) s += `\\fry${o.fry}`;
  }
  if (!skipZ && o.frz !== 0) {
    s += `\\frz${o.frz}`;
  }
  return s;
}

function buildInAnimTags(
  inAnim: AiCaptionBlock['inAnimation'],
  orient: BlockOrient,
  x: number,
  y: number,
  inMs: number,
  shiftDist: number
): { posOrMove?: string; anim: string; setsZ?: boolean; setsXY?: boolean } {
  const half = Math.max(45, Math.round(inMs * 0.55));
  const { frx, fry, frz, isFlip3d } = orient;

  if (isFlip3d && inAnim !== 'swing_in' && inAnim !== 'glitch_in') {
    const startFry = fry >= 0 ? fry - 64 : fry + 64;
    const overFry = fry >= 0 ? fry + 10 : fry - 10;
    return {
      setsXY: true,
      setsZ: true,
      anim: `\\frx${frx + 16}\\fry${startFry}\\frz${frz}\\fscx86\\fscy86\\t(0,${half},\\frx${frx - 4}\\fry${overFry}\\fscx105\\fscy105)\\t(${half},${inMs},\\frx${frx}\\fry${fry}\\fscx100\\fscy100)`,
    };
  }

  switch (inAnim) {
    case 'slide_up':
      return { posOrMove: `\\move(${x},${y + shiftDist},${x},${y},0,${inMs})`, anim: '' };
    case 'slide_down':
      return { posOrMove: `\\move(${x},${y - shiftDist},${x},${y},0,${inMs})`, anim: '' };
    case 'slide_left':
      return { posOrMove: `\\move(${x + shiftDist},${y},${x},${y},0,${inMs})`, anim: '' };
    case 'slide_right':
      return { posOrMove: `\\move(${x - shiftDist},${y},${x},${y},0,${inMs})`, anim: '' };
    case 'elastic_drop':
      return {
        posOrMove: `\\move(${x},${y - Math.round(shiftDist * 1.15)},${x},${y},0,${inMs})`,
        anim: `\\fscx108\\fscy86\\t(0,${half},\\fscx96\\fscy110)\\t(${half},${inMs},\\fscx100\\fscy100)`,
      };
    case 'pop_bounce':
      return {
        anim: `\\fscx55\\fscy55\\t(0,${half},\\fscx114\\fscy114)\\t(${half},${inMs},\\fscx100\\fscy100)`,
      };
    case 'zoom_in':
      return {
        anim: `\\fscx35\\fscy35\\t(0,${inMs},\\fscx104\\fscy104)`,
      };
    case 'zoom_slam':
      return {
        anim: `\\fscx175\\fscy175\\t(0,${half},\\fscx95\\fscy95)\\t(${half},${inMs},\\fscx100\\fscy100)`,
      };
    case 'flip_in':
      return {
        setsZ: true,
        setsXY: true,
        anim: `\\fscy18\\frx${frx + 36}\\fry${fry - 18}\\frz${frz - 6}\\t(0,${half},\\fscy108\\frx${frx - 4}\\fry${fry + 5}\\frz${frz + 1})\\t(${half},${inMs},\\fscy100\\frx${frx}\\fry${fry}\\frz${frz})`,
      };
    case 'swing_in':
      return {
        setsZ: true,
        anim: `\\frz${frz - 14}\\fscx78\\fscy78\\t(0,${half},\\frz${frz + 4}\\fscx104\\fscy104)\\t(${half},${inMs},\\frz${frz}\\fscx100\\fscy100)`,
      };
    case 'blur_focus':
      return {
        anim: `\\blur14\\fscx114\\fscy114\\t(0,${inMs},\\blur0\\fscx100\\fscy100)`,
      };
    case 'glitch_in':
      return {
        anim: `\\fax0.35\\fscx115\\fscy90\\t(0,${half},\\fax-0.18\\fscx96\\fscy106)\\t(${half},${inMs},\\fax0\\fscx100\\fscy100)`,
      };
    case 'fade':
    case 'typewriter':
    default:
      return { anim: '' };
  }
}

function buildOutAnimTags(
  outAnim: AiCaptionBlock['outAnimation'],
  orient: BlockOrient,
  x: number,
  y: number,
  outStart: number,
  durationMs: number,
  shiftDist: number
): { posOrMove?: string; anim: string } {
  const d = Math.round(shiftDist * 0.9);
  const { frx, fry, frz } = orient;
  switch (outAnim) {
    case 'slide_down':
      return { posOrMove: `\\move(${x},${y},${x},${y + d},${outStart},${durationMs})`, anim: '' };
    case 'slide_up':
      return { posOrMove: `\\move(${x},${y},${x},${y - d},${outStart},${durationMs})`, anim: '' };
    case 'slide_left':
      return { posOrMove: `\\move(${x},${y},${x - d},${y},${outStart},${durationMs})`, anim: '' };
    case 'slide_right':
      return { posOrMove: `\\move(${x},${y},${x + d},${y},${outStart},${durationMs})`, anim: '' };
    case 'zoom_out':
    case 'pop_out':
      return { anim: `\\t(${outStart},${durationMs},\\fscx42\\fscy42)` };
    case 'zoom_burst':
      return { anim: `\\t(${outStart},${durationMs},\\fscx145\\fscy145)` };
    case 'blur_out':
      return { anim: `\\t(${outStart},${durationMs},\\blur14\\fscx108\\fscy108)` };
    case 'flip_out':
      return { anim: `\\t(${outStart},${durationMs},\\fscy12\\frx${frx - 32}\\fry${fry + 18}\\frz${frz + 5})` };
    case 'rotate_out':
      return { anim: `\\t(${outStart},${durationMs},\\frz${frz + 12}\\fscx55\\fscy55)` };
    case 'glitch_out':
      return { anim: `\\t(${outStart},${durationMs},\\fax-0.35\\fscx118\\fscy80)` };
    case 'fade':
    default:
      return { anim: '' };
  }
}

function buildInOutMotionTag(
  block: AiCaptionBlock,
  x: number,
  y: number,
  durationMs: number,
  shiftDist: number,
  isFirstFrameOfBlock: boolean,
  isLastFrameOfBlock: boolean
): string {
  const inMs = Math.min(220, Math.max(90, Math.round(durationMs * 0.36)));
  const outMs = Math.min(200, Math.max(85, Math.round(durationMs * 0.34)));
  const outStart = Math.max(inMs, durationMs - outMs);
  const orient = getBlockOrientation(block);

  let posOrMove = `\\pos(${x},${y})`;
  let animTags = '';
  let fadeTag = '';
  let skipZ = false;
  let skipXY = false;

  if (isFirstFrameOfBlock && isLastFrameOfBlock) {
    fadeTag = `\\fad(${inMs},${outMs})`;
    const inRes = buildInAnimTags(block.inAnimation, orient, x, y, inMs, shiftDist);
    const outRes = buildOutAnimTags(block.outAnimation, orient, x, y, outStart, durationMs, shiftDist);
    if (inRes.posOrMove) posOrMove = inRes.posOrMove;
    else if (outRes.posOrMove) posOrMove = outRes.posOrMove;
    skipZ = Boolean(inRes.setsZ);
    skipXY = Boolean(inRes.setsXY);
    animTags = `${inRes.anim}${outRes.anim}`;
    return `${posOrMove}${fadeTag}${buildStaticOrientTags(orient, skipZ, skipXY)}${animTags}`;
  }

  if (isFirstFrameOfBlock) {
    fadeTag = `\\fad(${inMs},0)`;
    const inRes = buildInAnimTags(block.inAnimation, orient, x, y, inMs, shiftDist);
    if (inRes.posOrMove) posOrMove = inRes.posOrMove;
    skipZ = Boolean(inRes.setsZ);
    skipXY = Boolean(inRes.setsXY);
    animTags = inRes.anim;
  } else if (isLastFrameOfBlock) {
    fadeTag = `\\fad(0,${outMs})`;
    const stepOutStart = Math.max(0, durationMs - outMs);
    const outRes = buildOutAnimTags(block.outAnimation, orient, x, y, stepOutStart, durationMs, shiftDist);
    if (outRes.posOrMove) posOrMove = outRes.posOrMove;
    animTags = outRes.anim;
  }

  return `${posOrMove}${fadeTag}${buildStaticOrientTags(orient, skipZ, skipXY)}${animTags}`;
}

export function generateAiAnimatedAssSubtitles(
  plan: AiCaptionPlan,
  videoWidth = 1080,
  videoHeight = 1920,
  videoDuration?: number,
  useLighting = false
): string {
  const shortSideScale = Math.min(videoWidth, videoHeight) / 1080;
  const maxDur = videoDuration && videoDuration > 0.5 ? videoDuration : 0;
  const shiftDist = Math.round(75 * shortSideScale);

  let events = '';

  const planFormat = plan.format || 'small';
  const isLarge = planFormat === 'large';
  const isMedium = planFormat === 'medium';
  const isSingleLinePlan = plan.popMode === 'single_line';
  let blockIndex = 0;

  for (const block of plan.blocks) {
    if (!block.words || block.words.length === 0) continue;
    const currentBlockIdx = blockIndex++;

    let bStart = Math.max(0, block.start);
    let bEnd = Math.max(bStart + 0.12, block.end);
    if (maxDur > 0) {
      bStart = Math.min(maxDur - 0.1, bStart);
      bEnd = Math.min(maxDur, bEnd);
    }
    if (bEnd <= bStart) continue;

    // Perimeter lighting effect works identically across Small, Medium, and Large whenever user checks "Use Lighting Effect"
    const applyLighting = Boolean(useLighting) && !block.boxBgColor;

    let scaledFontSize = Math.max(
      26,
      Math.round((Number(block.fontSize) || (isLarge ? 72 : isMedium ? 52 : 40)) * shortSideScale * 2.2)
    );
    const coords = resolveBlockCoordinates(block, videoWidth, videoHeight);
    const { x, y, maxBoxWidth } = coords;
    const an = 5;

    // Flexible 1-line OR balanced 2-line layout (or strict 1 horizontal line in 'single_line' mode!)
    const layoutLines = buildBlockLayoutLines(block, isLarge, isMedium, isSingleLinePlan);
    if (layoutLines.length === 0) continue;
    const longestLineChars = Math.max(
      2,
      ...layoutLines.map((ln) => ln.map((t) => t.word).join(' ').length)
    );

    // Auto-fit longest line cleanly inside safe horizontal bounds across Small, Medium, and Large
    const charWidthFactor = isLarge ? 0.56 : isMedium ? 0.54 : 0.52;
    const safeLimitW = Math.round(maxBoxWidth * (isLarge ? 0.94 : 0.93));
    const estLineW = longestLineChars * scaledFontSize * charWidthFactor;
    if (estLineW > safeLimitW) {
      const minFloor = Math.round((isLarge ? 56 : isMedium ? 42 : 34) * shortSideScale);
      scaledFontSize = Math.max(
        minFloor,
        Math.floor(safeLimitW / Math.max(1, longestLineChars * charWidthFactor))
      );
    }

    const primaryBGR = hexToAssColor(block.textColor || '#FFFFFF');
    const highlightBGR = hexToAssColor(block.highlightColor || '#FFE600');
    const primaryIsDark = isDarkHex(block.textColor);
    const highlightIsDark = isDarkHex(block.highlightColor);
    const hasDarkTextNoBox = !block.boxBgColor && (primaryIsDark || highlightIsDark);
    const customOutlineHex = block.outlineColor?.trim();
    const resolvedOutlineHex = customOutlineHex
      ? customOutlineHex
      : hasDarkTextNoBox
      ? '#FFFFFF'
      : block.boxTextDark
      ? '#E2E8F0'
      : '#050B14';
    const outlineBGR = hexToAssColor(resolvedOutlineHex);

    // Always use contrasting matching lighting/glow color (never same color as text!)
    const lightingHex =
      block.lightingColor ||
      block.glowColor ||
      deriveContrastingGlowFallback(block.textColor);
    const lightingBGR = hexToAssColor(lightingHex);

    const extrudeDarkBGR = primaryIsDark
      ? hexToAssColor(darkenHex(resolvedOutlineHex || '#CBD5E1', 0.6))
      : hexToAssColor(darkenHex(block.textColor || '#FFFFFF', 0.28));
    const extrudeAccentBGR = highlightIsDark
      ? hexToAssColor(darkenHex(resolvedOutlineHex || '#CBD5E1', 0.6))
      : hexToAssColor(darkenHex(block.highlightColor || '#00F5D4', 0.28));
    const hasExtrude3d =
      !block.boxBgColor && (block.effect3d === 'extrude' || block.effect3d === 'isometric_pop');
    const emphasisSet = new Set(block.emphasisWordIds || []);

    const blockDurMs = Math.max(120, Math.round((bEnd - bStart) * 1000));
    const blockStartStr = formatAssTime(bStart);
    const blockEndStr = formatAssTime(bEnd);

    const longestVisualUnits = Math.max(
      1.6,
      ...layoutLines.map((ln) => estimateVisualCharUnits(ln.map((t) => t.word).join(' ')))
    );
    const visualUnitWidthFactor = isLarge ? 0.48 : isMedium ? 0.46 : 0.45;
    const estTextW = Math.min(
      Math.round(videoWidth * 0.88),
      Math.max(
        Math.round(145 * shortSideScale),
        Math.round(longestVisualUnits * scaledFontSize * visualUnitWidthFactor)
      )
    );
    const estTextH = Math.round(layoutLines.length * scaledFontSize * 1.12);

    // Proportional lighting scale so Small, Medium, and Large all get vibrant crisp animated lighting
    const lightingScale = Math.max(
      0.66,
      Math.min(1.18, scaledFontSize / Math.max(40, 126 * shortSideScale))
    );

    // Optional rounded card box behind the block (Layer 0)
    if (block.boxBgColor) {
      const boxBGR = hexToAssColor(block.boxBgColor);
      const estW = Math.min(
        maxBoxWidth + Math.round(36 * shortSideScale),
        Math.max(
          Math.round(170 * shortSideScale),
          Math.round(estTextW + 64 * shortSideScale)
        )
      );
      const estH = Math.round(layoutLines.length * scaledFontSize * 1.34 + 30 * shortSideScale);
      const radius = Math.round(22 * shortSideScale);
      const boxPath = buildRoundedBoxPath(estW, estH, radius);
      const boxTag = buildInOutMotionTag(block, x, y, blockDurMs, shiftDist, true, true);

      events += `Dialogue: 0,${blockStartStr},${blockEndStr},AiBox,,0,0,0,,{\\an5${boxTag}\\1c&H${boxBGR}&\\1a&H1A&\\3c&H${highlightBGR}&\\3a&H70&\\bord2\\shad4\\4a&H80&\\p1}${boxPath}{\\p0}\n`;
    }

    // Perimeter Lighting Effect (Layer 0 & 1):
    // Animated Dual-Core Breathing Radial Backlight Bloom + Sweeping Luminous Under-Beam
    // Strictly active ONLY when user checks "Use Lighting Effect" (works on Small, Medium, AND Large!)
    if (applyLighting) {
      const orient = getBlockOrientation(block);
      const orientTags = buildStaticOrientTags(orient);
      const inMs = Math.min(200, Math.max(80, Math.round(blockDurMs * 0.30)));
      const outMs = Math.min(180, Math.max(80, Math.round(blockDurMs * 0.28)));
      const bloomHalfPeriodMs = 360;

      // 1A) Outer Soft Radial Backlight Oval — rhythmic breathing opacity & scale
      const beamW = Math.min(Math.round(videoWidth * 0.92), Math.round(estTextW * 1.32 + 64 * shortSideScale));
      const beamH = Math.max(
        Math.round(72 * shortSideScale * lightingScale),
        Math.round(estTextH * (layoutLines.length > 1 ? 0.92 : 1.06))
      );
      const beamPath = buildEllipsePath(beamW, beamH);
      const beamBlur = Math.max(20, Math.round(34 * shortSideScale * lightingScale));
      const outerBloomPulse = buildWavePulseTags(
        blockDurMs,
        bloomHalfPeriodMs,
        0,
        (w) => {
          const a = toAssAlphaHex(lerpNum(0xC2, 0x74, w));
          const sx = Math.round(lerpNum(86, 118, w));
          const sy = Math.round(lerpNum(82, 120, w));
          return `\\1a&H${a}&\\fscx${sx}\\fscy${sy}`;
        }
      );
      events += `Dialogue: 0,${blockStartStr},${blockEndStr},AiBox,,0,0,0,,{\\an5\\pos(${x},${y})${orientTags}\\fad(${inMs},${outMs})\\1c&H${lightingBGR}&\\bord0\\shad0\\blur${beamBlur}${outerBloomPulse}\\p1}${beamPath}{\\p0}\n`;

      // 1B) Inner Radiant Core Bloom — brighter concentrated center pulsing in harmony
      const coreW = Math.min(Math.round(videoWidth * 0.80), Math.round(estTextW * 0.90 + 26 * shortSideScale));
      const coreH = Math.max(
        Math.round(42 * shortSideScale * lightingScale),
        Math.round(estTextH * (layoutLines.length > 1 ? 0.54 : 0.62))
      );
      const corePath = buildEllipsePath(coreW, coreH);
      const coreBlur = Math.max(14, Math.round(22 * shortSideScale * lightingScale));
      const coreBloomPulse = buildWavePulseTags(
        blockDurMs,
        bloomHalfPeriodMs,
        65,
        (w) => {
          const a = toAssAlphaHex(lerpNum(0xB4, 0x62, w));
          const sx = Math.round(lerpNum(88, 114, w));
          const sy = Math.round(lerpNum(84, 116, w));
          return `\\1a&H${a}&\\fscx${sx}\\fscy${sy}`;
        }
      );
      events += `Dialogue: 0,${blockStartStr},${blockEndStr},AiBox,,0,0,0,,{\\an5\\pos(${x},${y})${orientTags}\\fad(${inMs},${outMs})\\1c&H${lightingBGR}&\\bord0\\shad0\\blur${coreBlur}${coreBloomPulse}\\p1}${corePath}{\\p0}\n`;

      // 1C) Animated Energy Light Sweep Streak (Layer 1 behind text — matching preview z-2 behind z-10 typography!)
      const sweepDurSec = Math.min(0.62, Math.max(0.28, (bEnd - bStart) * 0.56));
      const sweepPasses: Array<{ startSec: number; durSec: number; reverse: boolean }> = [
        { startSec: bStart, durSec: sweepDurSec, reverse: false },
      ];
      if (bEnd - bStart >= 1.05) {
        const secondStart = bStart + (bEnd - bStart) * 0.48;
        const secondDur = Math.min(0.58, Math.max(0.26, bEnd - secondStart - 0.06));
        if (secondDur >= 0.24) {
          sweepPasses.push({ startSec: secondStart, durSec: secondDur, reverse: true });
        }
      }

      const sweepW = Math.min(Math.round(videoWidth * 0.70), Math.max(Math.round(150 * shortSideScale), Math.round(estTextW * 0.78)));
      const sweepH = Math.max(20, Math.round(34 * shortSideScale * lightingScale));
      const sweepPath = buildEnergySweepPath(sweepW, sweepH);
      const sweepDx = Math.round(estTextW * 0.48);
      const sweepDy = Math.round(estTextH * 0.18);
      const sweepBord = Math.max(5, Math.round(10 * shortSideScale * lightingScale));
      const sweepBlur = Math.max(5, Math.round(9 * shortSideScale * lightingScale));

      for (const pass of sweepPasses) {
        const sEnd = Math.min(bEnd, pass.startSec + pass.durSec);
        const sMs = Math.max(180, Math.round((sEnd - pass.startSec) * 1000));
        const sStartStr = formatAssTime(pass.startSec);
        const sEndStr = formatAssTime(sEnd);
        const fromX = pass.reverse ? x + sweepDx : x - sweepDx;
        const toX = pass.reverse ? x - sweepDx : x + sweepDx;
        const fromY = pass.reverse ? y - sweepDy : y + sweepDy;
        const toY = pass.reverse ? y + sweepDy : y - sweepDy;
        const midSweep = Math.round(sMs * 0.45);
        const fadeIn = Math.max(35, Math.round(sMs * 0.22));
        const fadeOut = Math.max(55, Math.round(sMs * 0.36));

        // Vivid luminous energy light streak behind text (Layer 1 — never cuts across letter strokes)
        events += `Dialogue: 1,${sStartStr},${sEndStr},AiBox,,0,0,0,,{\\an5\\move(${fromX},${fromY},${toX},${toY},0,${sMs})${orientTags}\\fad(${fadeIn},${fadeOut})\\1c&HFFFFFF&\\1a&H10&\\3c&H${lightingBGR}&\\3a&H14&\\bord${sweepBord}\\blur${sweepBlur}\\shad0\\fscx76\\fscy76\\t(0,${midSweep},\\fscx116\\fscy120)\\t(${midSweep},${sMs},\\fscx84\\fscy80)\\p1}${sweepPath}{\\p0}\n`;

        // Ultra-soft diffused ambient sheen gliding gently across the front (Layer 4 — pure soft light wave, zero harsh slash)
        const sheenW = Math.max(56, Math.round(estTextW * 0.34));
        const sheenH = Math.max(44, Math.round(estTextH * 0.92));
        const sheenPath = buildEllipsePath(sheenW, sheenH);
        const sheenBlur = Math.max(16, Math.round(24 * shortSideScale * lightingScale));
        events += `Dialogue: 4,${sStartStr},${sEndStr},AiBox,,0,0,0,,{\\an5\\move(${fromX},${y},${toX},${y},0,${sMs})${orientTags}\\fad(${fadeIn},${fadeOut})\\1c&HFFFFFF&\\1a&HCE&\\bord0\\blur${sheenBlur}\\shad0\\t(0,${midSweep},\\1a&HA6&)\\t(${midSweep},${sMs},\\1a&HD8&)\\p1}${sheenPath}{\\p0}\n`;
      }
    }

    const glowMode = block.glowEffect || 'shadow';
    const hasSubtleGlowWithoutLighting =
      !block.boxBgColor &&
      !applyLighting &&
      (glowMode === 'neon' || Boolean(block.glowColor));
    const customGlowBGR = hexToAssColor(block.glowColor || lightingHex);

    // ALWAYS crisp, high-contrast solid outline & drop shadow on every unboxed caption so text is unmistakably clear
    const baseOutlineW = block.outlineWidth || (hasDarkTextNoBox ? 6 : isLarge ? 5 : 4);
    const defaultBord = block.boxBgColor
      ? block.boxTextDark
        ? 0
        : 2
      : Math.max(
          hasDarkTextNoBox ? 5 : 4,
          Math.min(8, Math.round(baseOutlineW * Math.max(0.85, shortSideScale)))
        );
    const defaultShad = block.boxBgColor
      ? 0
      : Math.max(2, Math.round((isLarge ? 3.5 : 3) * Math.max(0.85, shortSideScale)));
    const solidShadowTag = block.boxBgColor ? '' : '\\4c&H000000&\\4a&H42&';

    const blockWords = block.words;
    const isWordByWord =
      (block.entryMode === 'word_by_word' || block.inAnimation === 'typewriter') &&
      blockWords.length > 1;
    const lastWordEnd = Math.min(bEnd, blockWords[blockWords.length - 1].end);
    const hasTailHold = bEnd - lastWordEnd > 0.10;
    const isSingleSlideBoth =
      !hasTailHold &&
      blockWords.length === 1 &&
      bEnd - bStart >= 0.28 &&
      (block.inAnimation.startsWith('slide_') || block.inAnimation === 'elastic_drop') &&
      block.outAnimation.startsWith('slide_');

    const stepCount = isSingleSlideBoth ? 2 : blockWords.length + (hasTailHold ? 1 : 0);

    for (let sIdx = 0; sIdx < stepCount; sIdx++) {
      const isTailHold = !isSingleSlideBoth && sIdx >= blockWords.length;
      const activeWord = isSingleSlideBoth ? blockWords[0] : !isTailHold ? blockWords[sIdx] : null;

      let stepStart: number;
      let stepEnd: number;

      if (isSingleSlideBoth) {
        const midTime = bStart + (bEnd - bStart) * 0.5;
        stepStart = sIdx === 0 ? bStart : midTime;
        stepEnd = sIdx === 0 ? midTime : bEnd;
      } else {
        stepStart = sIdx === 0 ? bStart : activeWord ? activeWord.start : lastWordEnd;
        if (sIdx < blockWords.length - 1) {
          stepEnd = Math.min(bEnd, Math.max(stepStart + 0.06, blockWords[sIdx + 1].start));
        } else if (!isTailHold && hasTailHold) {
          stepEnd = lastWordEnd;
        } else {
          stepEnd = bEnd;
        }
      }

      if (maxDur > 0) {
        stepStart = Math.min(maxDur - 0.05, Math.max(0, stepStart));
        stepEnd = Math.min(maxDur, stepEnd);
      }
      if (stepEnd <= stepStart) continue;

      const stepDurMs = Math.max(70, Math.round((stepEnd - stepStart) * 1000));
      const isInSlice = sIdx === 0;
      const isOutSlice = sIdx === stepCount - 1;
      const motionTag = buildInOutMotionTag(
        block,
        x,
        y,
        stepDurMs,
        shiftDist,
        isInSlice,
        isOutSlice
      );

      // Build visible 1-line or 2-line tokens for this slice (in word_by_word mode, words build cleanly line-by-line!)
      const visibleLines: DisplayToken[][] =
        isWordByWord && !isTailHold
          ? layoutLines
              .map((ln) => ln.filter((tok) => tok.isBadge || tok.wordIndexInBlock <= sIdx))
              .filter((ln) => ln.length > 0)
          : layoutLines;

      if (visibleLines.length === 0) continue;

      const hasBlockScaleOrBlur =
        block.effect3d === 'flip_3d' ||
        (isInSlice &&
          ['pop_bounce', 'zoom_in', 'zoom_slam', 'elastic_drop', 'flip_in', 'swing_in', 'blur_focus', 'glitch_in'].includes(
            block.inAnimation
          )) ||
        (isOutSlice &&
          ['zoom_out', 'zoom_burst', 'pop_out', 'blur_out', 'flip_out', 'rotate_out', 'glitch_out'].includes(
            block.outAnimation
          ));

      const startStr = formatAssTime(stepStart);
      const endStr = formatAssTime(stepEnd);

      // 3D Extruded Back-Depth Layers (Layer 1) when effect3d is 'extrude' or 'isometric_pop'
      if (hasExtrude3d) {
        const depthSteps = [4, 2];
        for (const dStep of depthSteps) {
          const dx = Math.round(dStep * 2.4 * shortSideScale);
          const dy = Math.round(dStep * 3.1 * shortSideScale);
          const extrudeMotionTag = buildInOutMotionTag(
            block,
            x + dx,
            y + dy,
            stepDurMs,
            shiftDist,
            isInSlice,
            isOutSlice
          );
          const depthText = visibleLines
            .map((ln) =>
              ln
                .map((tok) => {
                  const cleanTxt = formatAssWordWithEnglishFont(tok.word, block.fontFamily, escapeAssText);
                  const isActive = activeWord && tok.id === activeWord.id;
                  const isEmph = tok.isBadge || emphasisSet.has(tok.id);
                  const baseFontTag = `\\fn${block.fontFamily}\\fs${scaledFontSize}`;
                  const depthFillBGR =
                    dStep === 4
                      ? hasDarkTextNoBox
                        ? hexToAssColor(darkenHex(resolvedOutlineHex || '#94A3B8', 0.35))
                        : '060913'
                      : isActive || isEmph
                      ? extrudeAccentBGR
                      : extrudeDarkBGR;
                  const depthBordBGR = hasDarkTextNoBox ? outlineBGR : '04060D';
                  if (hasBlockScaleOrBlur) {
                    return `{${baseFontTag}\\1c&H${depthFillBGR}&\\3c&H${depthBordBGR}&\\bord3\\shad0}${cleanTxt}`;
                  }
                  const scaleVal = isActive ? 107 : isEmph ? 103 : 100;
                  return `{${baseFontTag}\\1c&H${depthFillBGR}&\\3c&H${depthBordBGR}&\\bord3\\shad0\\fscx${scaleVal}\\fscy${scaleVal}}${cleanTxt}{\\fscx100\\fscy100}`;
                })
                .join(' ')
            )
            .join('\\N');
          events += `Dialogue: 1,${startStr},${endStr},AiText,,0,0,0,,{\\an${an}\\q2${extrudeMotionTag}}${depthText}\n`;
        }
      }

      // Layer 2: Animated Pulsing Dual-Stage Perimeter Lighting Halo (when useLighting is ON) OR Light Subtle Contrasting Glow (when OFF & block requests neon/glowColor)
      if (applyLighting) {
        const wideBordMin = defaultBord + Math.max(7, Math.round(10 * shortSideScale * lightingScale));
        const wideBordMax = wideBordMin + Math.max(5, Math.round(8 * shortSideScale * lightingScale));
        const wideBlurMin = Math.max(9, Math.round(12 * shortSideScale * lightingScale));
        const wideBlurMax = wideBlurMin + Math.max(5, Math.round(8 * shortSideScale * lightingScale));
        const tightBordMin = defaultBord + Math.max(3, Math.round(5 * shortSideScale * lightingScale));
        const tightBordMax = tightBordMin + Math.max(2, Math.round(4 * shortSideScale * lightingScale));
        const tightBlurMin = Math.max(4, Math.round(5 * shortSideScale * lightingScale));
        const tightBlurMax = tightBlurMin + Math.max(2, Math.round(4 * shortSideScale * lightingScale));

        const slicePhaseMs = Math.max(0, Math.round((stepStart - bStart) * 1000));
        const hasBlurAnim =
          (isInSlice && block.inAnimation === 'blur_focus') ||
          (isOutSlice && block.outAnimation === 'blur_out');

        const widePulseTags = buildWavePulseTags(stepDurMs, 360, slicePhaseMs, (w) => {
          const a = toAssAlphaHex(lerpNum(0x98, 0x36, w));
          const b = Math.round(lerpNum(wideBordMin, wideBordMax, w));
          const bl = Math.round(lerpNum(wideBlurMin, wideBlurMax, w));
          return hasBlurAnim ? `\\3a&H${a}&\\bord${b}` : `\\3a&H${a}&\\bord${b}\\blur${bl}`;
        });
        const tightPulseTags = buildWavePulseTags(stepDurMs, 360, slicePhaseMs + 50, (w) => {
          const a = toAssAlphaHex(lerpNum(0x6A, 0x10, w));
          const b = Math.round(lerpNum(tightBordMin, tightBordMax, w));
          const bl = Math.round(lerpNum(tightBlurMin, tightBlurMax, w));
          return hasBlurAnim ? `\\3a&H${a}&\\bord${b}` : `\\3a&H${a}&\\bord${b}\\blur${bl}`;
        });

        const buildLightingGlowText = () =>
          visibleLines
            .map((ln) =>
              ln
                .map((tok) => {
                  const cleanTxt = formatAssWordWithEnglishFont(tok.word, block.fontFamily, escapeAssText);
                  const isActive = activeWord && tok.id === activeWord.id;
                  const isEmph = tok.isBadge || emphasisSet.has(tok.id);
                  const baseFontTag = `\\fn${block.fontFamily}\\fs${scaledFontSize}`;

                  if (hasBlockScaleOrBlur) {
                    return `{${baseFontTag}}${cleanTxt}`;
                  }
                  const isNewlyPoppedWord = isWordByWord && !isInSlice && isActive;
                  if (isNewlyPoppedWord) {
                    const popMs = Math.min(115, Math.max(55, Math.round(stepDurMs * 0.55)));
                    return `{${baseFontTag}\\fscx112\\fscy112\\t(0,${popMs},\\fscx105\\fscy105)}${cleanTxt}{\\fscx100\\fscy100}`;
                  }
                  const scaleVal = isActive ? 105 : isEmph ? 103 : 100;
                  return `{${baseFontTag}\\fscx${scaleVal}\\fscy${scaleVal}}${cleanTxt}{\\fscx100\\fscy100}`;
                })
                .join(' ')
            )
            .join('\\N');

        const glowBody = buildLightingGlowText();
        const wideLineHead = `\\an${an}\\q2${motionTag}\\1a&HFF&\\3c&H${lightingBGR}&\\4a&HFF&\\shad0${hasBlurAnim ? '' : `\\blur${wideBlurMin}`}${widePulseTags}`;
        const tightLineHead = `\\an${an}\\q2${motionTag}\\1a&HFF&\\3c&H${lightingBGR}&\\4a&HFF&\\shad0${hasBlurAnim ? '' : `\\blur${tightBlurMin}`}${tightPulseTags}`;

        events += `Dialogue: 2,${startStr},${endStr},AiText,,0,0,0,,{${wideLineHead}}${glowBody}\n`;
        events += `Dialogue: 2,${startStr},${endStr},AiText,,0,0,0,,{${tightLineHead}}${glowBody}\n`;
      } else if (hasSubtleGlowWithoutLighting) {
        const haloBord = defaultBord + Math.max(3, Math.round(4 * shortSideScale));
        const haloBlur = Math.max(5, Math.round(6 * shortSideScale));
        const glowText = visibleLines
          .map((ln) =>
            ln
              .map((tok) => {
                const cleanTxt = formatAssWordWithEnglishFont(tok.word, block.fontFamily, escapeAssText);
                const isActive = activeWord && tok.id === activeWord.id;
                const isEmph = tok.isBadge || emphasisSet.has(tok.id);
                const baseFontTag = `\\fn${block.fontFamily}\\fs${scaledFontSize}`;
                if (hasBlockScaleOrBlur) {
                  return `{${baseFontTag}\\1a&HFF&\\3c&H${customGlowBGR}&\\3a&H7A&\\4a&HFF&\\bord${haloBord}\\blur${haloBlur}\\shad0}${cleanTxt}`;
                }
                const scaleVal = isActive ? 106 : isEmph ? 103 : 100;
                return `{${baseFontTag}\\1a&HFF&\\3c&H${customGlowBGR}&\\3a&H7A&\\4a&HFF&\\bord${haloBord}\\blur${haloBlur}\\shad0\\fscx${scaleVal}\\fscy${scaleVal}}${cleanTxt}{\\fscx100\\fscy100}`;
              })
              .join(' ')
          )
          .join('\\N');
        events += `Dialogue: 2,${startStr},${endStr},AiText,,0,0,0,,{\\an${an}\\q2${motionTag}}${glowText}\n`;
      }

      // Layer 3: 100% SOLID, RAZOR-SHARP FOREGROUND TEXT (\1a&H00&\3a&H00&\blur0 — crystal clear legibility!)
      const activeScaleVal = isLarge ? 105 : 107;
      const dialogueText = visibleLines
        .map((ln) =>
          ln
            .map((tok) => {
              const cleanTxt = formatAssWordWithEnglishFont(tok.word, block.fontFamily, escapeAssText);
              const isActive = activeWord && tok.id === activeWord.id;
              const isEmph = tok.isBadge || emphasisSet.has(tok.id);
              const baseFontTag = `\\fn${block.fontFamily}\\fs${scaledFontSize}`;
              const isSingleWordBlock = blockWords.length === 1;
              const col = !isSingleWordBlock && (isActive || isEmph) ? highlightBGR : primaryBGR;

              if (hasBlockScaleOrBlur) {
                return `{${baseFontTag}\\1c&H${col}&\\1a&H00&\\3c&H${outlineBGR}&\\3a&H00&\\bord${defaultBord}\\shad${defaultShad}${solidShadowTag}}${cleanTxt}`;
              }

              const isNewlyPoppedWord = isWordByWord && !isInSlice && isActive;
              if (isNewlyPoppedWord) {
                const popMs = Math.min(115, Math.max(55, Math.round(stepDurMs * 0.55)));
                return `{${baseFontTag}\\1c&H${col}&\\1a&H00&\\3c&H${outlineBGR}&\\3a&H00&\\bord${defaultBord}\\shad${defaultShad}${solidShadowTag}\\blur0\\fscx114\\fscy114\\t(0,${popMs},\\fscx${activeScaleVal}\\fscy${activeScaleVal})}${cleanTxt}{\\fscx100\\fscy100}`;
              }

              if (isActive || isEmph) {
                const scaleVal = isActive ? activeScaleVal : 103;
                return `{${baseFontTag}\\1c&H${col}&\\1a&H00&\\3c&H${outlineBGR}&\\3a&H00&\\bord${defaultBord}\\shad${defaultShad}${solidShadowTag}\\blur0\\fscx${scaleVal}\\fscy${scaleVal}}${cleanTxt}{\\fscx100\\fscy100}`;
              }

              return `{${baseFontTag}\\1c&H${primaryBGR}&\\1a&H00&\\3c&H${outlineBGR}&\\3a&H00&\\bord${defaultBord}\\shad${defaultShad}${solidShadowTag}\\blur0\\fscx100\\fscy100}${cleanTxt}`;
            })
            .join(' ')
        )
        .join('\\N');

      events += `Dialogue: 3,${startStr},${endStr},AiText,,0,0,0,,{\\an${an}\\q2${motionTag}}${dialogueText}\n`;
    }

    // Layer 4: Animated Perimeter Starburst Sparkles & Bokeh Light Orbs
    // Tightly hugs actual caption bounding box with continuous twinkling, rotation & graceful outward drift
    if (applyLighting) {
      const halfW = Math.round(estTextW * 0.52);
      const halfH = Math.round(estTextH * 0.56);
      const padX = Math.round(32 * shortSideScale * lightingScale);
      const padY = Math.round(24 * shortSideScale * lightingScale);

      const sparkleSlots: Array<{
        nx: number;
        ny: number;
        kind: 'star' | 'dot';
        size: number;
        driftX: number;
        driftY: number;
        halfPeriodMs: number;
        phaseMs: number;
        spinDeg: number;
      }> = [
        { nx: -1.04, ny: -0.68, kind: 'dot', size: 10, driftX: -34, driftY: -26, halfPeriodMs: 280, phaseMs: 40, spinDeg: 0 },
        { nx: 1.05, ny: -0.64, kind: 'dot', size: 9.5, driftX: 34, driftY: -24, halfPeriodMs: 320, phaseMs: 190, spinDeg: 0 },
        { nx: -1.10, ny: 0.36, kind: 'dot', size: 8.5, driftX: -36, driftY: 22, halfPeriodMs: 260, phaseMs: 120, spinDeg: 0 },
        { nx: 1.10, ny: 0.42, kind: 'dot', size: 8.5, driftX: 36, driftY: 24, halfPeriodMs: 300, phaseMs: 260, spinDeg: 0 },
        { nx: -0.52, ny: -1.06, kind: 'dot', size: 7.5, driftX: -18, driftY: -30, halfPeriodMs: 290, phaseMs: 210, spinDeg: 0 },
        { nx: 0.56, ny: -1.04, kind: 'dot', size: 9, driftX: 22, driftY: -28, halfPeriodMs: 270, phaseMs: 90, spinDeg: 0 },
        { nx: -0.74, ny: 1.02, kind: 'dot', size: 8.5, driftX: -26, driftY: 28, halfPeriodMs: 340, phaseMs: 310, spinDeg: 0 },
        { nx: 0.78, ny: 1.00, kind: 'dot', size: 7.5, driftX: 26, driftY: 26, halfPeriodMs: 280, phaseMs: 150, spinDeg: 0 },
        { nx: -0.18, ny: -1.14, kind: 'dot', size: 8, driftX: -12, driftY: -28, halfPeriodMs: 250, phaseMs: 240, spinDeg: 0 },
        { nx: 0.16, ny: 1.10, kind: 'dot', size: 6.8, driftX: 14, driftY: 26, halfPeriodMs: 310, phaseMs: 70, spinDeg: 0 },
      ];

      const safeMinX = Math.round(videoWidth * 0.05);
      const safeMaxX = Math.round(videoWidth * 0.95);
      const safeMinY = Math.round(videoHeight * 0.05);
      const safeMaxY = Math.round(videoHeight * 0.95);

      sparkleSlots.forEach((slot, spIdx) => {
        const seedJitter = (((currentBlockIdx * 17 + spIdx * 31) % 11) - 5) * shortSideScale * 1.8;
        const sx0 = Math.max(
          safeMinX,
          Math.min(safeMaxX, Math.round(x + slot.nx * (halfW + padX) + seedJitter))
        );
        const sy0 = Math.max(
          safeMinY,
          Math.min(safeMaxY, Math.round(y + slot.ny * (halfH + padY) - seedJitter * 0.5))
        );
        const sx1 = Math.max(
          safeMinX,
          Math.min(safeMaxX, Math.round(sx0 + slot.driftX * shortSideScale * lightingScale))
        );
        const sy1 = Math.max(
          safeMinY,
          Math.min(safeMaxY, Math.round(sy0 + slot.driftY * shortSideScale * lightingScale))
        );

        const shapeSize = slot.size * shortSideScale * lightingScale;
        const shapePath =
          slot.kind === 'star'
            ? buildSparkleStarPath(shapeSize, shapeSize * 0.22)
            : buildBokehDotPath(shapeSize);

        const spBord = Math.max(3, Math.round((slot.kind === 'star' ? 5.2 : 6.2) * shortSideScale * lightingScale));
        const spBlur = Math.max(3, Math.round((slot.kind === 'star' ? 4.5 : 6.5) * shortSideScale * lightingScale));
        const spIn = Math.min(130, Math.max(45, Math.round(blockDurMs * 0.18)));
        const spOut = Math.min(140, Math.max(45, Math.round(blockDurMs * 0.22)));

        const twinkleTags = buildWavePulseTags(
          blockDurMs,
          slot.halfPeriodMs,
          slot.phaseMs,
          (w) => {
            const coreA = toAssAlphaHex(lerpNum(0xC8, 0x00, w));
            const glowA = toAssAlphaHex(lerpNum(0xD8, 0x0C, w));
            const sc = Math.round(lerpNum(44, 138, w));
            if (slot.kind === 'star') {
              const rot = Math.round(lerpNum(-slot.spinDeg * 0.45, slot.spinDeg * 0.55, w));
              return `\\1a&H${coreA}&\\3a&H${glowA}&\\fscx${sc}\\fscy${sc}\\frz${rot}`;
            }
            return `\\1a&H${coreA}&\\3a&H${glowA}&\\fscx${sc}\\fscy${sc}`;
          }
        );

        events += `Dialogue: 4,${blockStartStr},${blockEndStr},AiBox,,0,0,0,,{\\an5\\move(${sx0},${sy0},${sx1},${sy1},0,${blockDurMs})\\fad(${spIn},${spOut})\\1c&HFFFFFF&\\3c&H${lightingBGR}&\\bord${spBord}\\blur${spBlur}\\shad0${twinkleTags}\\p1}${shapePath}{\\p0}\n`;
      });
    }
  }

  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${videoWidth}
PlayResY: ${videoHeight}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: AiText,Hind Siliguri,48,&H00FFFFFF,&H0000F5D4,&H0005070D,&H90000000,1,0,0,0,100,100,0,0,1,4,2,5,40,40,40,1
Style: AiBox,Arial,20,&H00000000,&H00000000,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events}`;
}
