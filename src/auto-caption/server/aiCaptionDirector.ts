import { Groq } from 'groq-sdk';
import {
  AiCaption3dEffect,
  AiCaptionBlock,
  AiCaptionEntryMode,
  AiCaptionFormat,
  AiCaptionInAnim,
  AiCaptionLightingStyle,
  AiCaptionOutAnim,
  AiCaptionPlan,
  AiCaptionPopMode,
  AiCaptionRole,
  AiCaptionSfx,
  AiCaptionZone,
  BengaliFontKey,
  GlowEffect,
  WordItem,
} from '../types';

const ALLOWED_FONTS: BengaliFontKey[] = [
  'Hind Siliguri',
  'Noto Sans Bengali',
  'Noto Serif Bengali',
  'Anek Bangla',
  'Tiro Bangla',
  'Galada',
  'Li Sweet Shreyam Unicode',
  'Li Alinur Subas Unicode',
  'Baloo Da 2',
  'Ador Noakhali',
  'Charukola Unicode',
  'Kalpurush',
  'Mina',
];

const EXPLAINER_BOLD_FONTS: BengaliFontKey[] = [
  'Ador Noakhali',
  'Anek Bangla',
  'Baloo Da 2',
  'Hind Siliguri',
  'Mina',
  'Charukola Unicode',
  'Li Alinur Subas Unicode',
  'Noto Sans Bengali',
  'Li Sweet Shreyam Unicode',
  'Kalpurush',
];

const ALLOWED_ZONES: AiCaptionZone[] = [
  'top_safe',
  'upper_mid',
  'center',
  'lower_mid',
  'bottom_safe',
  'left_card',
  'right_card',
];

const ALLOWED_ROLES: AiCaptionRole[] = [
  'hook',
  'question',
  'answer',
  'mcq_question',
  'mcq_option',
  'statement',
  'emphasis',
  'proper_noun',
  'brand',
  'number',
];

const ALLOWED_IN_ANIMS: AiCaptionInAnim[] = [
  'pop_bounce',
  'fade',
  'slide_up',
  'slide_down',
  'slide_left',
  'slide_right',
  'zoom_in',
  'zoom_slam',
  'elastic_drop',
  'flip_in',
  'swing_in',
  'blur_focus',
  'glitch_in',
  'typewriter',
];

const ALLOWED_OUT_ANIMS: AiCaptionOutAnim[] = [
  'fade',
  'slide_down',
  'slide_up',
  'slide_left',
  'slide_right',
  'zoom_out',
  'zoom_burst',
  'pop_out',
  'blur_out',
  'flip_out',
  'rotate_out',
  'glitch_out',
];

const ALLOWED_GLOWS: GlowEffect[] = ['neon', 'stroke', 'shadow', 'clean'];

const ALLOWED_3D_EFFECTS: AiCaption3dEffect[] = [
  'none',
  'extrude',
  'perspective_tilt',
  'isometric_pop',
  'flip_3d',
];

const ALLOWED_SFX: AiCaptionSfx[] = [
  'pop',
  'click',
  'whoosh',
  'swish_fast',
  'impact',
  'sub_drop',
  'ding',
  'chime',
  'sparkle',
  'snap',
  'camera_shutter',
  'typewriter',
  'riser',
  'alert_ping',
  'glitch',
];

interface RawLlmBlock {
  startIdx: number;
  endIdx: number;
  holdUntilIdx?: number;
  role: string;
  layoutMode: string;
  entryMode?: string;
  badge?: string;
  suffix?: string;
  zone: string;
  xPercent?: number;
  yPercent?: number;
  rotateDeg?: number;
  effect3d?: string;
  tiltXDeg?: number;
  tiltYDeg?: number;
  align: string;
  fontFamily: string;
  fontSize: number;
  textColor: string;
  highlightColor: string;
  outlineColor?: string;
  outlineWidth?: number;
  glowColor?: string;
  lightingStyle?: string;
  lightingColor?: string;
  boxBgColor?: string;
  boxTextDark?: boolean;
  glowEffect: string;
  inAnimation: string;
  outAnimation: string;
  sfx?: string;
  emphasisIndices?: number[];
}

interface RawLlmPlan {
  themeName?: string;
  summary?: string;
  blocks: RawLlmBlock[];
}

function sanitizeHex(hex: string | undefined, fallback: string): string {
  if (!hex || typeof hex !== 'string') return fallback;
  const trimmed = hex.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return (
      '#' +
      trimmed[1] +
      trimmed[1] +
      trimmed[2] +
      trimmed[2] +
      trimmed[3] +
      trimmed[3]
    ).toLowerCase();
  }
  return fallback;
}

export function getGroqKeys(userKey?: string): string[] {
  const keys: string[] = [];
  const add = (k?: string) => {
    const t = (k || '').trim();
    if (t && !keys.includes(t)) keys.push(t);
  };
  add(userKey);
  add(process.env.GROQ_API_KEY);
  add(process.env.GROQ_API_KEY_2);
  add(process.env.GROQ_API_KEY_BACKUP);
  add(process.env.GROQ_KEY);
  if (keys.length === 0) {
    throw new Error('Groq API Key is missing. Please enter your API key in settings.');
  }
  return keys;
}

function clampFontSize(
  raw: number,
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:5',
  role: AiCaptionRole,
  wordCount: number,
  format: AiCaptionFormat = 'small'
): number {
  const isPunch =
    role === 'hook' ||
    role === 'emphasis' ||
    role === 'number' ||
    role === 'proper_noun' ||
    role === 'brand';

  if (format === 'large') {
    const base = Number.isFinite(raw) ? raw : wordCount === 1 ? 84 : 68;
    if (aspectRatio === '16:9') {
      const min = wordCount === 1 || isPunch ? 60 : 48;
      const max = wordCount === 1 ? 82 : wordCount <= 2 ? 70 : 62;
      return Math.round(Math.max(min, Math.min(max, base)));
    }
    if (aspectRatio === '1:1') {
      const min = wordCount === 1 || isPunch ? 66 : 52;
      const max = wordCount === 1 ? 88 : wordCount <= 2 ? 76 : 68;
      return Math.round(Math.max(min, Math.min(max, base)));
    }
    if (aspectRatio === '4:5') {
      const min = wordCount === 1 || isPunch ? 68 : 54;
      const max = wordCount === 1 ? 92 : wordCount <= 2 ? 80 : 72;
      return Math.round(Math.max(min, Math.min(max, base)));
    }
    // 9:16 Motion Graphics Explainer: bold razor-sharp hero display typography (e.g. "সব কাজ / নিমেষেই!", "AI ভিডিও / এডিটিং")
    const min = wordCount === 1 || isPunch ? 72 : 58;
    const max = wordCount === 1 ? 96 : wordCount <= 2 ? 84 : 76;
    return Math.round(Math.max(min, Math.min(max, base)));
  }

  if (format === 'medium') {
    const base = Number.isFinite(raw) ? raw : wordCount === 1 ? 68 : 50;
    if (aspectRatio === '16:9') {
      const min = isPunch ? 48 : 34;
      const max = wordCount === 1 ? 68 : wordCount <= 3 ? 54 : 46;
      return Math.round(Math.max(min, Math.min(max, base)));
    }
    if (aspectRatio === '1:1') {
      const min = isPunch ? 54 : 38;
      const max = wordCount === 1 ? 76 : wordCount <= 3 ? 60 : 50;
      return Math.round(Math.max(min, Math.min(max, base)));
    }
    if (aspectRatio === '4:5') {
      const min = isPunch ? 56 : 40;
      const max = wordCount === 1 ? 80 : wordCount <= 3 ? 62 : 52;
      return Math.round(Math.max(min, Math.min(max, base)));
    }
    // 9:16 Medium Bold Kinetic
    const min = isPunch ? 58 : 42;
    const max = wordCount === 1 ? 84 : wordCount <= 3 ? 64 : 54;
    return Math.round(Math.max(min, Math.min(max, base)));
  }

  // 'small' — exact original AI Animated Caption sizing
  const base = Number.isFinite(raw) ? raw : 42;
  if (aspectRatio === '16:9') {
    const min = isPunch ? 38 : 26;
    const max = wordCount === 1 ? 60 : wordCount <= 3 ? 46 : 38;
    return Math.round(Math.max(min, Math.min(max, base)));
  }
  if (aspectRatio === '1:1') {
    const min = isPunch ? 42 : 28;
    const max = wordCount === 1 ? 68 : wordCount <= 3 ? 52 : 42;
    return Math.round(Math.max(min, Math.min(max, base)));
  }
  if (aspectRatio === '4:5') {
    const min = isPunch ? 44 : 28;
    const max = wordCount === 1 ? 72 : wordCount <= 3 ? 54 : 43;
    return Math.round(Math.max(min, Math.min(max, base)));
  }
  // 9:16 Vertical — dramatic contrast between small lines (28..36) and big single punch words/numbers (56..76)
  const min = isPunch ? 48 : 28;
  const max = wordCount === 1 ? 76 : wordCount <= 3 ? 56 : 44;
  return Math.round(Math.max(min, Math.min(max, base)));
}

function isReddishHex(hex: string | undefined): boolean {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex.trim())) return false;
  const h = hex.trim().slice(1);
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return r >= 185 && g <= 115 && b <= 130;
}

function hexToRgbNorm(hex: string | undefined): { r: number; g: number; b: number } | null {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex.trim())) return null;
  const h = hex.trim().slice(1);
  return {
    r: parseInt(h.slice(0, 2), 16) / 255,
    g: parseInt(h.slice(2, 4), 16) / 255,
    b: parseInt(h.slice(4, 6), 16) / 255,
  };
}

function hexToHsl(hex: string | undefined): { h: number; s: number; l: number } {
  const rgb = hexToRgbNorm(hex);
  if (!rgb) return { h: 0, s: 0, l: 1 };
  const { r, g, b } = rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return { h, s, l };
}

function getHexLuminance(hex: string | undefined): number {
  const rgb = hexToRgbNorm(hex);
  if (!rgb) return 1;
  return 0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b;
}

// Distinguishes true Black/charcoal from saturated deep Blue (e.g. #0000ff has lum 0.072 but max channel 1.0!)
function isTrueBlackHex(hex: string | undefined): boolean {
  const rgb = hexToRgbNorm(hex);
  if (!rgb) return false;
  const maxCh = Math.max(rgb.r, rgb.g, rgb.b);
  const lum = 0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b;
  if (maxCh <= 0.22) return true;
  const { s } = hexToHsl(hex);
  return lum < 0.14 && s < 0.35;
}

function isWhiteHex(hex: string | undefined): boolean {
  if (!hex) return false;
  const { s, l } = hexToHsl(hex);
  return s < 0.16 && l >= 0.72;
}

function getCircularHueDiff(h1: number, h2: number): number {
  const raw = Math.abs(h1 - h2) % 360;
  return raw > 180 ? 360 - raw : raw;
}

// Guarantees glow/lighting color is NEVER the same color family as the text color!
function isGlowTooCloseToText(textHex: string, glowHex: string): boolean {
  if (isTrueBlackHex(glowHex)) return true;
  if (isTrueBlackHex(textHex)) return false;
  const tWhite = isWhiteHex(textHex);
  const gWhite = isWhiteHex(glowHex);
  if (tWhite && gWhite) return true;
  if (tWhite || gWhite) return false;
  const tHsl = hexToHsl(textHex);
  const gHsl = hexToHsl(glowHex);
  return getCircularHueDiff(tHsl.h, gHsl.h) < 46;
}

// Ensures every text color is 100% SOLID, high-contrast & crystal clear on any video background
function sharpenSolidTextColor(hex: string): string {
  if (isTrueBlackHex(hex)) return '#05070d';
  const { h, s, l } = hexToHsl(hex);
  // Crisp solid pure white
  if (s < 0.16 && l >= 0.72) return '#ffffff';
  // Mid-gray or washed-out light pastel (too faint to read) -> snap cleanly to crisp solid hue or pure white
  if (s < 0.20) return l >= 0.45 ? '#ffffff' : '#05070d';
  if (l < 0.44 || l > 0.78) {
    if (h >= 180 && h <= 255) return '#1da1ff'; // Solid Studio Blue
    if (h > 75 && h < 180) return '#00e65b';    // Solid Studio Green
    if (h >= 298 && h <= 346) return '#ff2e74'; // Solid Studio Rose
    if (h > 346 || h < 22) return '#ff2424';    // Solid Studio Red
    if (h >= 38 && h <= 75) return '#ffe600';   // Solid Studio Yellow
    if (h >= 22 && h < 38) return '#ff8c00';    // Solid Studio Orange
    return '#a855f7';                            // Solid Studio Purple
  }
  return hex;
}

// Derives crisp solid outlineColor, CONTRASTING MATCHING glow/lightingColor (NEVER same hue as text OR highlight!), and vivid non-white highlightColor
function deriveSolidPairingFromColor(
  textColor: string,
  format: AiCaptionFormat,
  variantIdx = 0
): { outlineColor: string; lightingColor: string; highlightColor: string; outlineWidth: number } {
  const stdBord = format === 'large' ? 5 : 4;
  if (isTrueBlackHex(textColor)) {
    return {
      outlineColor: '#ffffff',
      lightingColor: variantIdx % 2 === 0 ? '#00f5d4' : '#ffe600', // Black text -> Electric Cyan or Gold glow
      highlightColor: variantIdx % 2 === 0 ? '#ff2424' : '#ff2e74', // Crisp Red/Rose active word on white rim
      outlineWidth: 6,
    };
  }
  const { h, s, l } = hexToHsl(textColor);
  // Solid White -> Electric Cyan / Rose / Violet / Gold glow with contrasting vivid highlight (NEVER white glow!)
  if (s < 0.16 && l >= 0.72) {
    const whiteTriads = [
      { lightingColor: '#00f5d4', highlightColor: '#ffe600' },
      { lightingColor: '#ff2e74', highlightColor: '#00f5d4' },
      { lightingColor: '#a855f7', highlightColor: '#ffe600' },
      { lightingColor: '#ffb703', highlightColor: '#1da1ff' },
    ];
    const picked = whiteTriads[variantIdx % whiteTriads.length];
    return {
      outlineColor: '#043640',
      lightingColor: picked.lightingColor,
      highlightColor: picked.highlightColor,
      outlineWidth: stdBord,
    };
  }
  // Solid Yellow / Gold -> Electric Rose or Electric Violet glow + Aqua/Coral active highlight (NEVER yellow/gold glow & NEVER white highlight!)
  if (h >= 38 && h <= 72) {
    return {
      outlineColor: '#291400',
      lightingColor: variantIdx % 2 === 0 ? '#ff2e74' : '#a855f7',
      highlightColor: variantIdx % 2 === 0 ? '#00f5d4' : '#ff4d2e',
      outlineWidth: stdBord,
    };
  }
  // Solid Green -> Electric Cyan or Electric Rose glow + Yellow active highlight (all 3 hues clearly separated!)
  if (h > 72 && h <= 168) {
    return {
      outlineColor: '#03210e',
      lightingColor: variantIdx % 2 === 0 ? '#00c8ff' : '#ff2e74',
      highlightColor: '#ffe600',
      outlineWidth: stdBord,
    };
  }
  // Solid Blue -> Electric Magenta-Violet or Warm Gold glow + contrasting Yellow/Mint active highlight
  if (h > 168 && h <= 255) {
    return {
      outlineColor: '#04162e',
      lightingColor: variantIdx % 2 === 0 ? '#d946ef' : '#ffb703',
      highlightColor: variantIdx % 2 === 0 ? '#ffe600' : '#00f5d4',
      outlineWidth: stdBord,
    };
  }
  // Solid Rose / Pink -> Electric Cyan or Electric Violet glow + Yellow/Aqua active highlight
  if (h >= 295 && h <= 346) {
    return {
      outlineColor: '#2e0414',
      lightingColor: variantIdx % 2 === 0 ? '#00e5ff' : '#a855f7',
      highlightColor: variantIdx % 2 === 0 ? '#ffe600' : '#00f5d4',
      outlineWidth: stdBord,
    };
  }
  // Solid Red -> Electric Cyan or Electric Violet glow + Yellow active highlight (NEVER red/orange/gold clash!)
  if (h > 346 || h < 22) {
    return {
      outlineColor: '#260204',
      lightingColor: variantIdx % 2 === 0 ? '#00e5ff' : '#a855f7',
      highlightColor: '#ffe600',
      outlineWidth: stdBord,
    };
  }
  // Solid Orange -> Electric Cyan or Electric Violet glow + Yellow/Aqua active highlight
  if (h >= 22 && h < 38) {
    return {
      outlineColor: '#2b0d02',
      lightingColor: variantIdx % 2 === 0 ? '#00e5ff' : '#a855f7',
      highlightColor: variantIdx % 2 === 0 ? '#ffe600' : '#00f5d4',
      outlineWidth: stdBord,
    };
  }
  // Solid Purple / Violet -> Electric Cyan or Electric Rose glow + Yellow active highlight
  return {
    outlineColor: '#1e0842',
    lightingColor: variantIdx % 2 === 0 ? '#00f5d4' : '#ff2e74',
    highlightColor: '#ffe600',
    outlineWidth: stdBord,
  };
}

// Rich non-white studio color palette so captions NEVER become mostly white!
const VIBRANT_NON_WHITE_COLORS = [
  '#ffe600', // Solid Yellow
  '#1da1ff', // Solid Blue
  '#00e65b', // Solid Green
  '#ff2e74', // Solid Rose
  '#ff2424', // Solid Red
  '#05070d', // Solid Black (paired with thick #ffffff white outline + cyan glow)
];

function getSolidContextualTheme(
  role: AiCaptionRole,
  joinedText: string,
  idx: number,
  isDangerOrNeg: boolean,
  isDarkMood: boolean,
  format: AiCaptionFormat = 'small'
): { textColor: string; highlightColor: string; outlineColor: string; lightingColor: string } {
  const isTechOrInfo = /এআই|AI|ভিডিও|টেক|অ্যাপ|ফোন|ডিজিটাল|সিস্টেম|এডিট|ইন্টারনেট|কম্পিউটার/i.test(joinedText);
  const isPositiveOrGrowth = /লাভ|সহজ|দ্রুত|সফল|ফ্রি|সেরা|নিমেষেই|সঠিক|হ্যাঁ|ভালো|টাকা|আয়/i.test(joinedText);
  const isRoseMood = /ভালোবাসা|সুন্দর|দারুণ|অসাধারণ|স্বপ্ন|মন|লাইফ|স্টাইল|চমক|ম্যাজিক/i.test(joinedText);

  let textColor: string;
  if (role === 'question' || role === 'mcq_question' || isDangerOrNeg) {
    textColor = '#ff2424';
  } else if (isDarkMood) {
    textColor = '#05070d';
  } else if (role === 'number') {
    textColor = '#ffe600';
  } else if (role === 'answer' || isPositiveOrGrowth) {
    textColor = '#00e65b';
  } else if (isTechOrInfo) {
    textColor = '#1da1ff';
  } else if (isRoseMood) {
    textColor = '#ff2e74';
  } else if (idx % 6 === 5) {
    // Only ~1 in 6 fallback blocks uses White — keeps White selective & punchy!
    textColor = '#ffffff';
  } else {
    textColor = VIBRANT_NON_WHITE_COLORS[idx % VIBRANT_NON_WHITE_COLORS.length];
  }

  const pair = deriveSolidPairingFromColor(textColor, format, idx);
  return {
    textColor,
    highlightColor: pair.highlightColor,
    outlineColor: pair.outlineColor,
    lightingColor: pair.lightingColor,
  };
}

// Splits word ranges cleanly at hard sentence endings (।?!.;…) and long speech pauses while allowing rich 1-line & 2-line blocks
function splitRangeAtBoundaries(
  startIdx: number,
  endIdx: number,
  cleanWords: WordItem[],
  maxWords: number,
  maxChars: number,
  meta?: RawLlmBlock
): Array<{ startIdx: number; endIdx: number; meta?: RawLlmBlock }> {
  const out: Array<{ startIdx: number; endIdx: number; meta?: RawLlmBlock }> = [];
  let segStart = startIdx;
  let segChars = 0;

  const isHardSentenceEnd = (word: string) => /[।?!.;…]+["'”’)\]]*$/.test(word.trim());
  const isClauseEnd = (word: string) => /[,—–-]+["'”’)\]]*$/.test(word.trim());

  for (let i = startIdx; i <= endIdx; i++) {
    const w = cleanWords[i];
    const wLen = w.word.length;
    const countIfAdded = i - segStart + 1;
    const charsIfAdded = segChars + (countIfAdded > 1 ? 1 : 0) + wLen;

    if (i > segStart && (countIfAdded > maxWords || charsIfAdded > maxChars)) {
      out.push({ startIdx: segStart, endIdx: i - 1, meta });
      segStart = i;
      segChars = wLen;
    } else {
      segChars = charsIfAdded;
    }

    const nextW = i < endIdx ? cleanWords[i + 1] : null;
    const hasLongSpeechPause = nextW ? nextW.start - w.end >= 0.48 : false;
    const hitsSentenceEnd = isHardSentenceEnd(w.word);
    const hitsClauseBreak = isClauseEnd(w.word) && (i - segStart + 1) >= 3;

    if (hitsSentenceEnd || hasLongSpeechPause || hitsClauseBreak || i === endIdx) {
      out.push({ startIdx: segStart, endIdx: i, meta });
      segStart = i + 1;
      segChars = 0;
    }
  }

  return out;
}

function getSafeXBounds(
  longestLineChars: number,
  fontSize: number,
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:5'
): { minX: number; maxX: number } {
  // Estimate half-width % from actual longest rendered line so captions move dynamically Left/Center/Right without edge clipping or over-shrinking!
  const widthFactor =
    aspectRatio === '16:9'
      ? 0.52
      : aspectRatio === '1:1'
      ? 0.85
      : aspectRatio === '4:5'
      ? 0.92
      : 1.0;
  const estHalfPct = Math.min(36, Math.max(12, longestLineChars * (fontSize / 46) * 1.72 * widthFactor));
  const minX = Math.round(Math.min(41, Math.max(21, estHalfPct + 5)));
  const maxX = 100 - minX;
  return { minX, maxX };
}

function estimateBlockLineCount(
  block: { words: WordItem[]; layoutMode: AiCaptionBlock['layoutMode'] },
  format: AiCaptionFormat,
  forceSingleLine = false
): number {
  if (forceSingleLine) return 1;
  const totalChars = block.words.map((w) => w.word).join(' ').length;
  if (block.words.length <= 1 || block.layoutMode === 'single_word') return 1;
  if (block.layoutMode === 'multi_line') return 2;
  if (format === 'large' && (block.words.length >= 3 || totalChars > 13)) return 2;
  if (format === 'medium' && (block.words.length >= 4 || totalChars > 18)) return 2;
  if (block.words.length >= 4 || totalChars > 21) return 2;
  return 1;
}

function zoneToDefaultXY(zone: AiCaptionZone, align: 'left' | 'center' | 'right'): { x: number; y: number } {
  const baseX = align === 'left' ? 30 : align === 'right' ? 70 : 50;
  switch (zone) {
    case 'top_safe':
      return { x: baseX, y: 16 };
    case 'upper_mid':
      return { x: baseX, y: 29 };
    case 'center':
      return { x: baseX, y: 50 };
    case 'lower_mid':
      return { x: baseX, y: 70 };
    case 'bottom_safe':
      return { x: baseX, y: 83 };
    case 'left_card':
      return { x: 27, y: 52 };
    case 'right_card':
      return { x: 73, y: 52 };
  }
}

function xyToZone(x: number, y: number): AiCaptionZone {
  if (x <= 32 && y >= 34 && y <= 68) return 'left_card';
  if (x >= 68 && y >= 34 && y <= 68) return 'right_card';
  if (y <= 21) return 'top_safe';
  if (y <= 39) return 'upper_mid';
  if (y <= 60) return 'center';
  if (y <= 76) return 'lower_mid';
  return 'bottom_safe';
}

const FREE_2D_CANVAS_SPOTS: Array<{ x: number; y: number }> = [
  { x: 50, y: 48 }, // Dead center punch
  { x: 29, y: 22 }, // Top-left
  { x: 71, y: 31 }, // Upper-right
  { x: 28, y: 66 }, // Lower-left
  { x: 72, y: 74 }, // Bottom-right
  { x: 50, y: 19 }, // Top-center
  { x: 74, y: 50 }, // Mid-right
  { x: 26, y: 44 }, // Mid-left
  { x: 50, y: 77 }, // Bottom-center
  { x: 70, y: 20 }, // Top-right
  { x: 30, y: 78 }, // Bottom-left
  { x: 48, y: 33 }, // Upper-mid
];

function blocksOverlap2D(a: AiCaptionBlock, b: AiCaptionBlock, format: AiCaptionFormat): boolean {
  const aLines = estimateBlockLineCount(a, format);
  const bLines = estimateBlockLineCount(b, format);
  const aChars = a.words.map((w) => w.word).join(' ').length / aLines;
  const bChars = b.words.map((w) => w.word).join(' ').length / bLines;
  const halfWA = Math.min(42, Math.max(15, aChars * (a.fontSize / 46) * 1.45));
  const halfWB = Math.min(42, Math.max(15, bChars * (b.fontSize / 46) * 1.45));
  const halfHA = Math.min(18, Math.max(6.5, aLines * (a.fontSize / 46) * 5.2));
  const halfHB = Math.min(18, Math.max(6.5, bLines * (b.fontSize / 46) * 5.2));

  const dx = Math.abs(a.xPercent - b.xPercent);
  const dy = Math.abs(a.yPercent - b.yPercent);

  const reqDx = Math.min(54, halfWA + halfWB + 4);
  const reqDy = Math.min(30, halfHA + halfHB + 5);

  return dx < reqDx && dy < reqDy;
}

function resolveSpatialCollisions(
  blocks: AiCaptionBlock[],
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:5',
  format: AiCaptionFormat,
  maxSimultaneous = 3
): AiCaptionBlock[] {
  const resolved: AiCaptionBlock[] = [];
  const cap = Math.max(1, Math.min(3, Math.floor(maxSimultaneous)));

  for (const block of blocks) {
    // Strictly enforce simultaneous pop cap (1, 2, or 3): trim ALL excess oldest active blocks cleanly before this block starts
    const activeAtStart = resolved
      .filter((prev) => prev.end > block.start + 0.01 && prev.start < block.end - 0.01)
      .sort((a, b) => a.start - b.start);

    while (activeAtStart.length >= cap) {
      const oldest = activeAtStart.shift()!;
      const cutTime = block.start - 0.01;
      oldest.end = Number(
        Math.max(oldest.start + 0.08, Math.min(oldest.end, cutTime >= oldest.start + 0.08 ? cutTime : block.start)).toFixed(3)
      );
      if (cap === 1 && oldest.end > block.start && oldest.end < block.end - 0.08) {
        block.start = Number(oldest.end.toFixed(3));
      }
    }

    if (cap === 1) {
      resolved.push(block);
      continue;
    }

    const currentActive = resolved.filter(
      (prev) => prev.end > block.start + 0.04 && prev.start < block.end - 0.04
    );

    if (currentActive.length === 0) {
      resolved.push(block);
      continue;
    }

    const collides = currentActive.some((prev) => blocksOverlap2D(prev, block, format));
    if (!collides) {
      resolved.push(block);
      continue;
    }

    // Try clean non-overlapping vertical & 2D spots without clipping horizontal bounds
    const lineCnt = estimateBlockLineCount(block, format);
    const longestLineLen = Math.ceil(block.words.map((w) => w.word).join(' ').length / lineCnt);
    const { minX, maxX } = getSafeXBounds(longestLineLen, block.fontSize, aspectRatio);
    const clampedX = Math.max(minX, Math.min(maxX, block.xPercent));
    const oppX = Math.max(minX, Math.min(maxX, 100 - block.xPercent));

    const candidateSpots: Array<{ x: number; y: number }> = [
      { x: clampedX, y: Math.min(82, block.yPercent + 24) },
      { x: oppX, y: Math.min(82, block.yPercent + 22) },
      { x: clampedX, y: Math.max(15, block.yPercent - 24) },
      { x: oppX, y: Math.max(15, block.yPercent - 22) },
      { x: oppX, y: block.yPercent },
      { x: 50, y: 20 },
      { x: 50, y: 50 },
      { x: 50, y: 79 },
      { x: minX, y: 24 },
      { x: maxX, y: 50 },
      { x: minX, y: 76 },
      { x: maxX, y: 24 },
      { x: minX, y: 50 },
      { x: maxX, y: 76 },
      ...FREE_2D_CANVAS_SPOTS.map((s) => ({
        x: Math.max(minX, Math.min(maxX, s.x)),
        y: s.y,
      })),
    ];

    const freeSpot = candidateSpots.find((spot) => {
      const probe = { ...block, xPercent: spot.x, yPercent: spot.y };
      return !currentActive.some((prev) => blocksOverlap2D(prev, probe, format));
    });

    if (freeSpot) {
      resolved.push({
        ...block,
        xPercent: freeSpot.x,
        yPercent: freeSpot.y,
        zone: xyToZone(freeSpot.x, freeSpot.y),
      });
    } else {
      // No non-overlapping spot available on screen: trim overlapping non-pinned blocks cleanly
      for (let i = resolved.length - 1; i >= 0; i--) {
        const isPinnedQ = resolved[i].role === 'question' || resolved[i].role === 'mcq_question';
        if (!isPinnedQ && resolved[i].end > block.start && blocksOverlap2D(resolved[i], block, format)) {
          resolved[i].end = Number(Math.max(resolved[i].start + 0.14, block.start).toFixed(3));
        }
      }
      resolved.push(block);
    }
  }

  return resolved;
}

export function normalizeAiBlocks(
  rawPlan: RawLlmPlan | null | undefined,
  words: WordItem[],
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:5',
  videoDuration?: number,
  overlays?: Array<{ start: number; end: number }>,
  format: AiCaptionFormat = 'small',
  popMode: AiCaptionPopMode = 'auto'
): AiCaptionPlan {
  const cleanWords = words
    .map((w, i) => ({
      id: w.id || `w_${i}`,
      word: (w.word || '').replace(/\uFFFD/g, '').trim(),
      start: Math.max(0, Number(w.start) || 0),
      end: Math.max((Number(w.start) || 0) + 0.12, Number(w.end) || (Number(w.start) || 0) + 0.35),
    }))
    .filter((w) => w.word.length > 0);

  if (cleanWords.length === 0) {
    return {
      aspectRatio,
      format,
      popMode,
      themeName:
        format === 'large'
          ? 'Motion Explainer Large'
          : format === 'medium'
          ? 'AI Kinetic Medium'
          : 'AI Dynamic Captions',
      blocks: [],
      generatedAt: Date.now(),
    };
  }

  const maxDur =
    videoDuration && videoDuration > 0.5
      ? videoDuration
      : cleanWords[cleanWords.length - 1].end + 0.4;

  const rawBlocks = Array.isArray(rawPlan?.blocks) ? rawPlan.blocks : [];
  const sortedRaw = [...rawBlocks]
    .filter(
      (b) =>
        b &&
        Number.isFinite(b.startIdx) &&
        Number.isFinite(b.endIdx) &&
        b.endIdx >= b.startIdx
    )
    .sort((a, b) => a.startIdx - b.startIdx);

  const normalizedRanges: Array<{ startIdx: number; endIdx: number; meta?: RawLlmBlock }> = [];
  let cursor = 0;

  // Flexible 1-word, 1-line, AND 2-line hero blocks (or compact strict 1-line chunks in 'single_line' mode) while keeping sentence endings strictly separated!
  const isSingleLineMode = popMode === 'single_line';
  const maxWordsPerBlock = isSingleLineMode
    ? format === 'large'
      ? 3
      : 4
    : format === 'large'
    ? 4
    : 5;
  const maxCharsPerBlock = isSingleLineMode
    ? aspectRatio === '16:9'
      ? format === 'large'
        ? 22
        : 30
      : format === 'large'
      ? 16
      : format === 'medium'
      ? 20
      : 22
    : aspectRatio === '16:9'
    ? format === 'large'
      ? 28
      : 36
    : format === 'large'
    ? 26
    : format === 'medium'
    ? 30
    : 32;

  for (const rb of sortedRaw) {
    const s = Math.max(cursor, Math.min(cleanWords.length - 1, Math.floor(rb.startIdx)));
    const e = Math.max(s, Math.min(cleanWords.length - 1, Math.floor(rb.endIdx)));
    if (s > cursor) {
      normalizedRanges.push(
        ...splitRangeAtBoundaries(cursor, s - 1, cleanWords, maxWordsPerBlock, maxCharsPerBlock)
      );
    }
    if (cursor < cleanWords.length) {
      normalizedRanges.push(
        ...splitRangeAtBoundaries(s, e, cleanWords, maxWordsPerBlock, maxCharsPerBlock, rb)
      );
      cursor = e + 1;
    }
    if (cursor >= cleanWords.length) break;
  }

  if (cursor < cleanWords.length) {
    normalizedRanges.push(
      ...splitRangeAtBoundaries(
        cursor,
        cleanWords.length - 1,
        cleanWords,
        maxWordsPerBlock,
        maxCharsPerBlock
      )
    );
  }

  const builtBlocks: AiCaptionBlock[] = normalizedRanges.map((entry, idx) => {
    const slice = cleanWords.slice(entry.startIdx, entry.endIdx + 1);
    const meta = entry.meta;
    const nextEntry = normalizedRanges[idx + 1];
    const nextStart = nextEntry ? cleanWords[nextEntry.startIdx].start : undefined;

    const joinedSliceText = slice.map((w) => w.word).join(' ');
    const containsDigits = /[0-9০-৯]/.test(joinedSliceText);

    let role: AiCaptionRole = ALLOWED_ROLES.includes(meta?.role as AiCaptionRole)
      ? (meta!.role as AiCaptionRole)
      : slice.length === 1 && containsDigits
      ? 'number'
      : slice.length === 1
      ? 'emphasis'
      : 'statement';

    // Standalone digit word is always promoted to 'number' unless explicitly question/mcq_option
    if (
      slice.length === 1 &&
      containsDigits &&
      role !== 'mcq_option' &&
      role !== 'question' &&
      role !== 'mcq_question'
    ) {
      role = 'number';
    }

    const fontPool = format === 'large' ? EXPLAINER_BOLD_FONTS : ALLOWED_FONTS;
    const fontFamily: BengaliFontKey = fontPool.includes(meta?.fontFamily as BengaliFontKey)
      ? (meta!.fontFamily as BengaliFontKey)
      : fontPool[idx % fontPool.length];

    // Flexible holdUntilIdx support tailored strictly to selected popMode ('auto' | 'single_line' | '1' | '2' | '3')
    const rawStart = slice[0].start;
    let rawEnd = slice[slice.length - 1].end + 0.22;
    if (popMode === '1' || popMode === 'single_line') {
      // STRICT SINGLE POP / SINGLE LINE MODE: never hold across next block; exit cleanly before the next pop enters
      if (nextStart !== undefined) {
        const cleanCut = nextStart - 0.01;
        rawEnd = Math.max(rawStart + 0.14, Math.min(rawEnd, cleanCut >= rawStart + 0.14 ? cleanCut : nextStart));
      }
    } else if (
      typeof meta?.holdUntilIdx === 'number' &&
      Number.isFinite(meta.holdUntilIdx) &&
      meta.holdUntilIdx > entry.endIdx
    ) {
      const maxHoldRangeIdx =
        popMode === '2'
          ? nextEntry
            ? nextEntry.endIdx
            : entry.endIdx
          : cleanWords.length - 1;
      const clampedHoldIdx = Math.min(maxHoldRangeIdx, Math.floor(meta.holdUntilIdx));
      if (clampedHoldIdx > entry.endIdx) {
        const holdTargetEnd = cleanWords[clampedHoldIdx].end + 0.22;
        if (holdTargetEnd - rawStart <= 5.8) {
          rawEnd = Math.max(rawEnd, holdTargetEnd);
        }
      }
    } else if (nextStart !== undefined && nextStart - slice[slice.length - 1].end < 0.22) {
      rawEnd = Math.max(rawStart + 0.15, Math.min(rawEnd, nextStart + 0.02));
    }

    const start = Math.max(0, Math.min(maxDur - 0.10, rawStart));
    const end = Math.max(start + 0.14, Math.min(maxDur, rawEnd));

    // Check if an overlay is active during this block
    const isOverlayActive = Boolean(
      overlays &&
      overlays.some((ov) => {
        const ovS = Math.max(0, Number(ov.start) || 0);
        const ovE = Math.max(ovS + 0.1, Number(ov.end) || 0);
        return Math.max(ovS, start) < Math.min(ovE, end);
      })
    );

    const resolvedAlign: 'left' | 'center' | 'right' =
      meta?.align === 'left' || meta?.align === 'right' ? meta.align : 'center';

    // Flexible Layout Mode: strictly single line in 'single_line' mode; otherwise mix single_word, 1-line, & 2-line!
    let layoutMode: AiCaptionBlock['layoutMode'];
    if (slice.length === 1) {
      layoutMode = 'single_word';
    } else if (isSingleLineMode || isOverlayActive) {
      layoutMode = 'line';
    } else if (meta?.layoutMode === 'multi_line' && slice.length >= 2) {
      layoutMode = 'multi_line';
    } else if (meta?.layoutMode === 'line' && slice.length <= 3 && joinedSliceText.length <= (format === 'large' ? 14 : 18)) {
      layoutMode = 'line';
    } else if (
      (format === 'large' && (slice.length >= 3 || joinedSliceText.length > 13)) ||
      (format !== 'large' && (slice.length >= 4 || joinedSliceText.length > 19))
    ) {
      layoutMode = 'multi_line';
    } else {
      layoutMode = 'line';
    }

    const defaultMetaFs =
      format === 'large'
        ? slice.length === 1
          ? 84
          : layoutMode === 'multi_line'
          ? 68
          : 74
        : format === 'medium'
        ? slice.length === 1
          ? 70
          : layoutMode === 'multi_line'
          ? 48
          : 52
        : slice.length === 1
        ? 58
        : layoutMode === 'multi_line'
        ? 38
        : 42;

    let tentativeFontSize = clampFontSize(
      meta?.fontSize ?? defaultMetaFs,
      aspectRatio,
      role,
      slice.length,
      format
    );
    if (format === 'small') {
      if (slice.length === 1 && (role === 'number' || role === 'hook' || role === 'proper_noun' || role === 'brand')) {
        tentativeFontSize = Math.max(tentativeFontSize, aspectRatio === '16:9' ? 46 : 56);
      } else if (slice.length >= 4) {
        tentativeFontSize = Math.round(tentativeFontSize * 0.9);
      }
    } else if (format === 'medium') {
      if (slice.length === 1 && (role === 'number' || role === 'hook' || role === 'proper_noun' || role === 'brand')) {
        tentativeFontSize = Math.max(tentativeFontSize, aspectRatio === '16:9' ? 54 : 66);
      } else if (slice.length >= 4) {
        tentativeFontSize = Math.round(tentativeFontSize * 0.92);
      }
    } else if (format === 'large') {
      if (slice.length === 1 && (role === 'number' || role === 'hook' || role === 'proper_noun' || role === 'brand')) {
        tentativeFontSize = Math.max(tentativeFontSize, aspectRatio === '16:9' ? 66 : 78);
      }
    }

    // Full-screen dynamic 2D placement across ALL 3 sizes (Small, Medium, AND Large!)
    // Use actual longest-line width so multi-line blocks and short punches move freely across the screen without edge clipping!
    const estLineCount = layoutMode === 'multi_line' ? 2 : 1;
    const estLongestLineLen = Math.ceil(joinedSliceText.length / estLineCount);
    const { minX, maxX } = getSafeXBounds(estLongestLineLen, tentativeFontSize, aspectRatio);

    let xPercent: number;
    let yPercent: number;
    if (isOverlayActive) {
      xPercent = 50;
      yPercent = 84;
    } else if (
      typeof meta?.xPercent === 'number' &&
      Number.isFinite(meta.xPercent) &&
      typeof meta?.yPercent === 'number' &&
      Number.isFinite(meta.yPercent)
    ) {
      xPercent = Math.round(Math.max(minX, Math.min(maxX, meta.xPercent)));
      yPercent = Math.round(Math.max(14, Math.min(84, meta.yPercent)));
    } else if (ALLOWED_ZONES.includes(meta?.zone as AiCaptionZone)) {
      const zXY = zoneToDefaultXY(meta!.zone as AiCaptionZone, resolvedAlign);
      const llmX = typeof meta?.xPercent === 'number' && Number.isFinite(meta.xPercent) ? meta.xPercent : zXY.x;
      const llmY = typeof meta?.yPercent === 'number' && Number.isFinite(meta.yPercent) ? meta.yPercent : zXY.y;
      xPercent = Math.round(Math.max(minX, Math.min(maxX, llmX)));
      yPercent = Math.round(Math.max(14, Math.min(84, llmY)));
    } else if (role === 'question' || role === 'mcq_question') {
      const spots = [
        { x: 50, y: 18 },
        { x: 32, y: 21 },
        { x: 68, y: 21 },
      ];
      const sp = spots[idx % spots.length];
      xPercent = Math.round(Math.max(minX, Math.min(maxX, sp.x)));
      yPercent = sp.y;
    } else {
      const sp = FREE_2D_CANVAS_SPOTS[idx % FREE_2D_CANVAS_SPOTS.length];
      xPercent = Math.round(Math.max(minX, Math.min(maxX, sp.x)));
      yPercent = sp.y;
    }

    const zone: AiCaptionZone = isOverlayActive
      ? 'bottom_safe'
      : ALLOWED_ZONES.includes(meta?.zone as AiCaptionZone)
      ? (meta!.zone as AiCaptionZone)
      : xyToZone(xPercent, yPercent);

    // Rich contextual IN/OUT animation choreography
    const isTechText = /এআই|AI|টেক|হ্যাক|ডিজিটাল|কোড|ফোন|অ্যাপ|সিস্টেম/i.test(joinedSliceText);
    const isWarningText = /সাবধান|ভুল|করবেন না|নিষেধ|সতর্ক|বিপদ|!/i.test(joinedSliceText);

    let inAnimation: AiCaptionInAnim = ALLOWED_IN_ANIMS.includes(meta?.inAnimation as AiCaptionInAnim)
      ? (meta!.inAnimation as AiCaptionInAnim)
      : role === 'number'
      ? 'zoom_in'
      : isTechText
      ? 'glitch_in'
      : isWarningText
      ? 'zoom_slam'
      : role === 'hook'
      ? (idx === 0 ? 'zoom_slam' : 'pop_bounce')
      : role === 'proper_noun' || role === 'brand'
      ? (idx % 2 === 0 ? 'swing_in' : 'zoom_slam')
      : role === 'question' || role === 'mcq_question'
      ? 'elastic_drop'
      : role === 'answer'
      ? 'flip_in'
      : role === 'mcq_option'
      ? 'slide_right'
      : idx % 5 === 0
      ? 'slide_left'
      : idx % 5 === 1
      ? 'blur_focus'
      : idx % 5 === 2
      ? 'slide_right'
      : idx % 5 === 3
      ? 'flip_in'
      : 'pop_bounce';

    let outAnimation: AiCaptionOutAnim = ALLOWED_OUT_ANIMS.includes(meta?.outAnimation as AiCaptionOutAnim)
      ? (meta!.outAnimation as AiCaptionOutAnim)
      : role === 'number'
      ? 'zoom_out'
      : isTechText
      ? 'glitch_out'
      : role === 'hook' || isWarningText
      ? 'zoom_burst'
      : role === 'proper_noun' || role === 'brand'
      ? (idx % 2 === 0 ? 'rotate_out' : 'pop_out')
      : role === 'answer'
      ? 'flip_out'
      : idx % 5 === 0
      ? 'slide_left'
      : idx % 5 === 1
      ? 'blur_out'
      : idx % 5 === 2
      ? 'slide_right'
      : idx % 5 === 3
      ? 'rotate_out'
      : 'fade';

    if (role === 'number') {
      inAnimation = 'zoom_in';
      outAnimation = 'zoom_out';
    }

    if (format === 'large') {
      if (inAnimation === 'fade' || inAnimation === 'typewriter') {
        const cleanIns: AiCaptionInAnim[] = ['pop_bounce', 'zoom_slam', 'slide_up', 'blur_focus', 'elastic_drop'];
        inAnimation = cleanIns[idx % cleanIns.length];
      }
      if (outAnimation === 'fade') {
        const cleanOuts: AiCaptionOutAnim[] = ['pop_out', 'zoom_out', 'blur_out', 'slide_down', 'zoom_burst'];
        outAnimation = cleanOuts[idx % cleanOuts.length];
      }
    }

    const boxBgColor = format === 'large' ? undefined : meta?.boxBgColor ? sanitizeHex(meta.boxBgColor, '') : undefined;

    let glowColor = meta?.glowColor ? sanitizeHex(meta.glowColor, '') || undefined : undefined;
    let outlineColor = meta?.outlineColor ? sanitizeHex(meta.outlineColor, '') || undefined : undefined;
    let outlineWidth =
      typeof meta?.outlineWidth === 'number' && Number.isFinite(meta.outlineWidth)
        ? Math.round(Math.max(2, Math.min(8, meta.outlineWidth)))
        : undefined;

    let glowEffect: GlowEffect =
      format === 'large'
        ? 'neon'
        : ALLOWED_GLOWS.includes(meta?.glowEffect as GlowEffect)
        ? (meta!.glowEffect as GlowEffect)
        : glowColor || role === 'question' || role === 'mcq_question' || role === 'hook' || role === 'number'
        ? 'neon'
        : 'shadow';

    // Dynamic Entry Mode: mix of speech-synced 'word_by_word' entry AND crisp 'full_line' entry
    const blockSpanSec = Math.max(0.14, end - start);
    let entryMode: AiCaptionEntryMode;
    if (slice.length <= 1) {
      entryMode = 'full_line';
    } else if (meta?.entryMode === 'word_by_word' || inAnimation === 'typewriter') {
      entryMode = 'word_by_word';
    } else if (meta?.entryMode === 'full_line') {
      entryMode = 'full_line';
    } else {
      entryMode = blockSpanSec >= 0.7 && idx % 2 === 0 ? 'word_by_word' : 'full_line';
    }

    if (inAnimation === 'typewriter') {
      inAnimation = 'pop_bounce';
    }

    const lastWordText = slice[slice.length - 1].word;
    const rawSuffix = typeof meta?.suffix === 'string' ? meta.suffix.trim() : '';
    let suffix =
      /^[?!]$/.test(rawSuffix) && !/[?？!।]$/.test(lastWordText) ? rawSuffix : '';
    if ((role === 'question' || role === 'mcq_question') && !/[?？]$/.test(lastWordText)) {
      suffix = '?';
    }

    // Never inject LLM-generated badges/tags/prefixes into rendered caption text
    const badge = undefined;

    const emphasisWordIds: string[] = [];
    if (Array.isArray(meta?.emphasisIndices)) {
      for (const emIdx of meta.emphasisIndices) {
        if (emIdx >= entry.startIdx && emIdx <= entry.endIdx) {
          emphasisWordIds.push(cleanWords[emIdx].id);
        }
      }
    }

    // Solid Contextual 7-Color Palette (Blue, Green, Red, Black, White, Rose, Yellow) + STRICT CONTRASTING GLOW COLOR
    const isDangerOrNegText = /ভুল|বিপদ|সাবধান|নিষেধ|ক্ষতি|রাগ|যুদ্ধ|রক্ত|হার|না|নয়|কখনোই/i.test(joinedSliceText);
    const isDarkMoodText = /কালো|অন্ধকার|গোপন|রাত|মৃত্যু|ছায়া|ভয়|রহস্য|নেই/i.test(joinedSliceText);

    const fallbackTheme = getSolidContextualTheme(
      role,
      joinedSliceText,
      idx,
      isDangerOrNegText,
      isDarkMoodText,
      format
    );

    let textColor = meta?.textColor
      ? sharpenSolidTextColor(sanitizeHex(meta.textColor, fallbackTheme.textColor))
      : boxBgColor && meta?.boxTextDark
      ? '#05070d'
      : fallbackTheme.textColor;

    if ((role === 'question' || role === 'mcq_question') && !meta?.textColor) {
      textColor = '#ff2424';
    }

    const pairing = deriveSolidPairingFromColor(textColor, format, idx);

    let highlightColor = meta?.highlightColor
      ? sharpenSolidTextColor(sanitizeHex(meta.highlightColor, pairing.highlightColor))
      : pairing.highlightColor;

    // Never allow highlightColor to turn spoken words white on colorful blocks or match textColor!
    if (!boxBgColor && (isWhiteHex(highlightColor) || isGlowTooCloseToText(textColor, highlightColor))) {
      highlightColor = pairing.highlightColor;
    }

    if ((role === 'question' || role === 'mcq_question') && !isReddishHex(highlightColor) && isWhiteHex(highlightColor)) {
      highlightColor = '#ffe600';
    }

    // Every unboxed block gets a crisp solid outline
    if (!boxBgColor) {
      outlineColor = outlineColor || pairing.outlineColor;
      outlineWidth = outlineWidth ?? pairing.outlineWidth;
    }

    // STRICT CONTRASTING GLOW / LIGHTING COLOR: NEVER allow glowColor or lightingColor to match textColor OR highlightColor!
    let lightingColor: string | undefined = meta?.lightingColor
      ? sanitizeHex(meta.lightingColor, '') || undefined
      : undefined;
    const rawGlowCandidate = glowColor || lightingColor;
    const isValidContrastGlow = (g: string | undefined): g is string =>
      Boolean(
        g &&
        !isGlowTooCloseToText(textColor, g) &&
        (slice.length === 1 || !isGlowTooCloseToText(highlightColor, g))
      );

    if (!isValidContrastGlow(lightingColor)) {
      lightingColor = isValidContrastGlow(rawGlowCandidate)
        ? rawGlowCandidate
        : pairing.lightingColor;
    }
    if (glowColor && !isValidContrastGlow(glowColor)) {
      glowColor = lightingColor;
    } else if (!glowColor && glowEffect === 'neon') {
      glowColor = lightingColor;
    }

    const lightingStyle: AiCaptionLightingStyle =
      format === 'large' ? 'explainer_aura' : format === 'medium' ? 'subtle_glow' : 'none';

    // Luminance contrast safety net: True Black/charcoal text ALWAYS gets thick pure white rim & bright contrasting cyan/gold glow
    const hasDarkTextNoBox =
      !boxBgColor && (isTrueBlackHex(textColor) || isTrueBlackHex(highlightColor));
    if (hasDarkTextNoBox) {
      if (!outlineColor || getHexLuminance(outlineColor) < 0.28) {
        outlineColor = '#ffffff';
      }
      outlineWidth = Math.max(5, outlineWidth ?? 6);
      if (!lightingColor || isTrueBlackHex(lightingColor)) {
        lightingColor = '#00f5d4';
      }
      if (glowColor && isTrueBlackHex(glowColor)) {
        glowColor = lightingColor;
      }
    } else if (outlineColor) {
      outlineWidth = Math.max(format === 'large' ? 5 : 4, outlineWidth ?? (format === 'large' ? 5 : 4));
    }

    const fontSize = tentativeFontSize;

    // Kinetic 2D rotation & True 3D depth/perspective (tailored per format)
    let rotateDeg = 0;
    if (!isOverlayActive) {
      if (format === 'large') {
        if (typeof meta?.rotateDeg === 'number' && Number.isFinite(meta.rotateDeg)) {
          rotateDeg = Math.round(Math.max(-8, Math.min(8, meta.rotateDeg)));
        } else if (role === 'number' || role === 'brand' || role === 'hook' || xPercent <= 38 || xPercent >= 62) {
          rotateDeg = xPercent < 46 ? -5 : xPercent > 54 ? 5 : idx % 2 === 0 ? -4 : 4;
        } else {
          rotateDeg = 0;
        }
      } else if (format === 'medium') {
        if (typeof meta?.rotateDeg === 'number' && Number.isFinite(meta.rotateDeg)) {
          rotateDeg = Math.round(Math.max(-12, Math.min(12, meta.rotateDeg)));
        } else if (role === 'emphasis' || role === 'proper_noun' || role === 'brand' || xPercent <= 36 || xPercent >= 64) {
          rotateDeg = xPercent < 46 ? -6 : xPercent > 54 ? 6 : idx % 2 === 0 ? -6 : 6;
        }
      } else {
        if (typeof meta?.rotateDeg === 'number' && Number.isFinite(meta.rotateDeg)) {
          rotateDeg = Math.round(Math.max(-22, Math.min(22, meta.rotateDeg)));
        } else if (
          role === 'emphasis' ||
          role === 'proper_noun' ||
          role === 'brand' ||
          (xPercent <= 34 || xPercent >= 66)
        ) {
          rotateDeg = xPercent < 45 ? -7 : xPercent > 55 ? 7 : idx % 2 === 0 ? -6 : 6;
        }
      }
    }

    let effect3d: AiCaption3dEffect =
      format === 'large'
        ? role === 'number' || (meta?.effect3d === 'extrude' && slice.length === 1)
          ? 'extrude'
          : 'none'
        : ALLOWED_3D_EFFECTS.includes(meta?.effect3d as AiCaption3dEffect)
        ? (meta!.effect3d as AiCaption3dEffect)
        : role === 'number' || role === 'hook'
        ? 'extrude'
        : role === 'proper_noun' || role === 'brand'
        ? 'isometric_pop'
        : inAnimation === 'flip_in'
        ? 'flip_3d'
        : xPercent <= 34 || xPercent >= 66
        ? 'perspective_tilt'
        : 'none';

    if (isOverlayActive) {
      effect3d = 'none';
    }

    let tiltXDeg = 0;
    let tiltYDeg = 0;
    if (effect3d !== 'none' && format !== 'large') {
      if (typeof meta?.tiltXDeg === 'number' && Number.isFinite(meta.tiltXDeg)) {
        tiltXDeg = Math.round(Math.max(-24, Math.min(24, meta.tiltXDeg)));
      } else if (effect3d === 'isometric_pop') {
        tiltXDeg = 12;
      } else if (effect3d === 'perspective_tilt') {
        tiltXDeg = yPercent < 40 ? -12 : yPercent > 60 ? 12 : 8;
      }

      if (typeof meta?.tiltYDeg === 'number' && Number.isFinite(meta.tiltYDeg)) {
        tiltYDeg = Math.round(Math.max(-28, Math.min(28, meta.tiltYDeg)));
      } else if (effect3d === 'isometric_pop') {
        tiltYDeg = xPercent <= 45 ? 16 : xPercent >= 55 ? -16 : idx % 2 === 0 ? -14 : 14;
      } else if (effect3d === 'perspective_tilt' || effect3d === 'flip_3d') {
        tiltYDeg = xPercent <= 45 ? 18 : xPercent >= 55 ? -18 : idx % 2 === 0 ? 14 : -14;
      }
    }

    let sfx: AiCaptionSfx = ALLOWED_SFX.includes(meta?.sfx as AiCaptionSfx)
      ? (meta!.sfx as AiCaptionSfx)
      : role === 'number'
      ? (idx % 2 === 0 ? 'sub_drop' : 'impact')
      : role === 'proper_noun' || role === 'brand'
      ? 'camera_shutter'
      : role === 'question' || role === 'mcq_question'
      ? (/[!]|সতর্ক|ভুল|করবেন না|সাবধান/.test(joinedSliceText) ? 'alert_ping' : 'chime')
      : role === 'answer'
      ? 'sparkle'
      : role === 'mcq_option'
      ? 'click'
      : role === 'hook'
      ? (idx === 0 ? 'riser' : 'impact')
      : meta?.inAnimation === 'typewriter'
      ? 'typewriter'
      : inAnimation === 'slide_left' || inAnimation === 'slide_right'
      ? (idx % 3 === 0 ? 'swish_fast' : 'snap')
      : inAnimation === 'zoom_in'
      ? 'impact'
      : role === 'emphasis'
      ? (/[!]|সতর্ক|বিপদ|ভুল|নিষেধ|এআই|AI|টেক|হ্যাক/i.test(joinedSliceText) ? 'glitch' : 'snap')
      : idx % 3 === 0
      ? 'pop'
      : idx % 3 === 1
      ? 'click'
      : 'ding';

    return {
      id: `ai_blk_${idx}`,
      wordIds: slice.map((w) => w.id),
      words: slice,
      role,
      layoutMode,
      entryMode,
      badge: badge || undefined,
      suffix: suffix || undefined,
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
      zone,
      xPercent,
      yPercent,
      rotateDeg,
      effect3d,
      tiltXDeg,
      tiltYDeg,
      align: resolvedAlign,
      fontFamily,
      fontSize,
      textColor,
      highlightColor,
      outlineColor,
      outlineWidth,
      glowColor,
      lightingStyle,
      lightingColor,
      boxBgColor: boxBgColor || undefined,
      boxTextDark: Boolean(meta?.boxTextDark),
      glowEffect,
      inAnimation,
      outAnimation,
      sfx,
      emphasisWordIds: emphasisWordIds.length > 0 ? emphasisWordIds : undefined,
    };
  });

  // 1) HARD ANTI-WHITE-FLOOD COLOR DIVERSITY PASS:
  // Ensure White text is NEVER the majority (capped at <=20% of blocks, never 2 consecutive whites!)
  // and guarantee every single block's glowColor & lightingColor contrast distinctly with its textColor!
  const maxAllowedWhites = Math.max(1, Math.floor(builtBlocks.length * 0.20));
  let whiteUsed = 0;
  let colorCycleIdx = 0;
  for (let i = 0; i < builtBlocks.length; i++) {
    const blk = builtBlocks[i];
    if (blk.boxBgColor) continue;
    const prevColor = i > 0 ? builtBlocks[i - 1].textColor : '';
    const isCurWhite = isWhiteHex(blk.textColor);
    const prevWasWhite = i > 0 && isWhiteHex(prevColor);

    if (isCurWhite && (whiteUsed >= maxAllowedWhites || prevWasWhite)) {
      const joined = blk.words.map((w) => w.word).join(' ');
      const isDanger = /ভুল|বিপদ|সাবধান|নিষেধ|ক্ষতি|রাগ|না|নয়/i.test(joined);
      const isDark = /কালো|অন্ধকার|গোপন|রাত|মৃত্যু|ছায়া|ভয়|রহস্য|নেই/i.test(joined);
      const sem = getSolidContextualTheme(blk.role, joined, colorCycleIdx, isDanger, isDark, format);
      let picked = isWhiteHex(sem.textColor)
        ? VIBRANT_NON_WHITE_COLORS[colorCycleIdx % VIBRANT_NON_WHITE_COLORS.length]
        : sem.textColor;
      if (picked === prevColor) {
        colorCycleIdx++;
        picked = VIBRANT_NON_WHITE_COLORS[colorCycleIdx % VIBRANT_NON_WHITE_COLORS.length];
      }
      colorCycleIdx++;
      const newPair = deriveSolidPairingFromColor(picked, format, i);
      blk.textColor = picked;
      blk.highlightColor = newPair.highlightColor;
      blk.outlineColor = newPair.outlineColor;
      blk.outlineWidth = newPair.outlineWidth;
      blk.lightingColor = newPair.lightingColor;
      if (blk.glowColor || blk.glowEffect === 'neon') {
        blk.glowColor = newPair.lightingColor;
      }
    } else if (isCurWhite) {
      whiteUsed++;
    }

    // Final hard guarantee on EVERY block:
    // - highlightColor never turns spoken words white or collides with glow
    // - glowColor & lightingColor NEVER match textColor OR highlightColor!
    const safePair = deriveSolidPairingFromColor(blk.textColor, format, i);
    if (isWhiteHex(blk.highlightColor) || isGlowTooCloseToText(blk.textColor, blk.highlightColor)) {
      blk.highlightColor = safePair.highlightColor;
    }
    const glowSafeForBlk = (g: string | undefined) =>
      Boolean(
        g &&
        !isGlowTooCloseToText(blk.textColor, g) &&
        (blk.words.length === 1 || !isGlowTooCloseToText(blk.highlightColor, g))
      );
    if (!glowSafeForBlk(blk.lightingColor)) {
      blk.lightingColor = safePair.lightingColor;
    }
    if (blk.glowColor && !glowSafeForBlk(blk.glowColor)) {
      blk.glowColor = blk.lightingColor;
    }
    if (isTrueBlackHex(blk.textColor)) {
      blk.outlineColor = '#ffffff';
      blk.outlineWidth = Math.max(5, blk.outlineWidth ?? 6);
    }
  }

  // 2) ANTI-CENTER-MONOTONY 2D PLACEMENT VARIETY PASS:
  // If the LLM got lazy and stacked >=65% of blocks around the exact same spot (e.g. x=50, y=50),
  // dynamically distribute alternating blocks across the full 2D screen within each block's safe X bounds!
  const freePlaceable = builtBlocks.filter((b) => b.zone !== 'bottom_safe' || !overlays?.length);
  if (freePlaceable.length >= 4) {
    const centerLockedCount = freePlaceable.filter(
      (b) => Math.abs(b.xPercent - 50) <= 7
    ).length;
    if (centerLockedCount / freePlaceable.length >= 0.72) {
      freePlaceable.forEach((blk, idx) => {
        if (idx % 3 === 0) return; // keep hero punches centered for contrast
        const lineCnt = estimateBlockLineCount(blk, format, isSingleLineMode);
        const longestLineLen = Math.ceil(blk.words.map((w) => w.word).join(' ').length / lineCnt);
        const { minX, maxX } = getSafeXBounds(longestLineLen, blk.fontSize, aspectRatio);
        const sp = FREE_2D_CANVAS_SPOTS[(idx + 1) % FREE_2D_CANVAS_SPOTS.length];
        blk.xPercent = Math.round(Math.max(minX, Math.min(maxX, sp.x)));
        blk.yPercent = sp.y;
        blk.zone = xyToZone(blk.xPercent, blk.yPercent);
      });
    }
  }

  // 3) MULTI-BLOCK LAYERED CHOREOGRAPHY — strictly tailored to user's selected popMode ('single_line' | '1' | '2' | '3' | 'auto')
  const placeSafeXY = (blk: AiCaptionBlock, targetX: number, targetY: number) => {
    const bnd = getSafeXBounds(
      Math.ceil(blk.words.map((w) => w.word).join(' ').length / estimateBlockLineCount(blk, format, isSingleLineMode)),
      blk.fontSize,
      aspectRatio
    );
    blk.xPercent = Math.round(Math.max(bnd.minX, Math.min(bnd.maxX, targetX)));
    blk.yPercent = Math.round(Math.max(15, Math.min(83, targetY)));
    blk.zone = xyToZone(blk.xPercent, blk.yPercent);
  };

  if (popMode === '1' || popMode === 'single_line') {
    // STRICT 1-POP MODE: Zero overlaps — each pop clears before the next pop appears anywhere on screen
    for (let i = 0; i < builtBlocks.length - 1; i++) {
      const cur = builtBlocks[i];
      const nxt = builtBlocks[i + 1];
      if (cur.end > nxt.start - 0.01) {
        const cleanCut = nxt.start - 0.01;
        cur.end = Number(
          Math.max(cur.start + 0.08, Math.min(cur.end, cleanCut >= cur.start + 0.08 ? cleanCut : nxt.start)).toFixed(3)
        );
      }
    }
  } else {
    // Always auto-pin Question -> Answer pairs cleanly in 2-Pop, 3-Pop, and Auto modes
    for (let i = 0; i < builtBlocks.length - 1; i++) {
      const cur = builtBlocks[i];
      const nxt = builtBlocks[i + 1];
      if (
        (cur.role === 'question' || cur.role === 'mcq_question') &&
        cur.zone !== 'bottom_safe' &&
        nxt.zone !== 'bottom_safe' &&
        cur.end <= nxt.start + 0.12 &&
        nxt.end - cur.start <= 5.5
      ) {
        cur.end = nxt.end;
      }
    }

    if (popMode === '2') {
      // 2-POP MODE: Clean 2-pop staggered pairs across separated screen spots (NEVER 3+ at once!)
      const pairedCount = builtBlocks.filter((b, idx) => {
        const nxt = builtBlocks[idx + 1];
        return nxt && b.end > nxt.start + 0.16;
      }).length;
      if (builtBlocks.length >= 2 && pairedCount < Math.max(1, Math.floor(builtBlocks.length / 3))) {
        let i = 0;
        let pairIdx = 0;
        while (i + 1 < builtBlocks.length) {
          const b1 = builtBlocks[i];
          const b2 = builtBlocks[i + 1];
          const alreadyPaired = b1.end > b2.start + 0.14;
          if (alreadyPaired) {
            i += 2;
            pairIdx++;
            continue;
          }
          if (b1.zone !== 'bottom_safe' && b2.zone !== 'bottom_safe' && b2.end - b1.start <= 5.0) {
            b1.end = b2.end;
            if (Math.abs(b1.yPercent - b2.yPercent) < 26) {
              const diag = pairIdx % 3;
              if (diag === 0) {
                placeSafeXY(b1, 34, 27);
                placeSafeXY(b2, 66, 66);
              } else if (diag === 1) {
                placeSafeXY(b1, 66, 26);
                placeSafeXY(b2, 34, 67);
              } else {
                placeSafeXY(b1, 50, 24);
                placeSafeXY(b2, 50, 70);
              }
            }
            i += 2;
            pairIdx++;
            continue;
          }
          i++;
        }
      }
    } else if (popMode === '3') {
      // 3-POP MODE: Rich 3-pop staggered triplets (1st -> 2nd -> 3rd on screen cleanly, then exit together; cap 3)
      let tripleClusters = 0;
      for (let idx = 0; idx < builtBlocks.length - 2; idx++) {
        const b1 = builtBlocks[idx];
        const b2 = builtBlocks[idx + 1];
        const b3 = builtBlocks[idx + 2];
        if (b1.end > b3.start + 0.12 && b2.end > b3.start + 0.12) {
          tripleClusters++;
        }
      }
      if (builtBlocks.length >= 3 && tripleClusters < Math.max(1, Math.floor(builtBlocks.length / 4))) {
        let i = 0;
        let triIdx = 0;
        while (i + 2 < builtBlocks.length) {
          const b1 = builtBlocks[i];
          const b2 = builtBlocks[i + 1];
          const b3 = builtBlocks[i + 2];
          if (
            b1.zone !== 'bottom_safe' &&
            b2.zone !== 'bottom_safe' &&
            b3.zone !== 'bottom_safe' &&
            b3.end - b1.start <= 6.0
          ) {
            b1.end = b3.end;
            b2.end = b3.end;
            if (triIdx % 2 === 0) {
              placeSafeXY(b1, 32, 20);
              placeSafeXY(b2, 68, 49);
              placeSafeXY(b3, 42, 78);
            } else {
              placeSafeXY(b1, 68, 20);
              placeSafeXY(b2, 32, 49);
              placeSafeXY(b3, 58, 78);
            }
            i += 3;
            triIdx++;
            continue;
          }
          i++;
        }
      }
    } else {
      // AUTO (CURRENT) MODE: Exact beloved dynamic rhythm (mixes solo, 2-pop, and 3-pop staggered beats!)
      const layeredCount = builtBlocks.filter((b, idx) => {
        const nxt = builtBlocks[idx + 1];
        return nxt && b.end > nxt.start + 0.18;
      }).length;
      const needsMoreLayering =
        builtBlocks.length >= 4 &&
        layeredCount < (builtBlocks.length >= 6 ? Math.max(2, Math.floor(builtBlocks.length / 3)) : 1);

      if (needsMoreLayering) {
        let i = 0;
        let groupToggle = 0;
        while (i < builtBlocks.length) {
          const cur = builtBlocks[i];
          const next = builtBlocks[i + 1];
          const alreadyLayered = Boolean(next && cur.end > next.start + 0.14);
          if (cur.zone === 'bottom_safe' || alreadyLayered) {
            i++;
            continue;
          }
          const pattern = groupToggle % 4;
          groupToggle++;
          if (pattern === 1 && i + 1 < builtBlocks.length) {
            const b1 = builtBlocks[i];
            const b2 = builtBlocks[i + 1];
            if (b2.zone !== 'bottom_safe' && b2.end - b1.start <= 4.6) {
              b1.end = b2.end;
              if (Math.abs(b1.yPercent - b2.yPercent) < 24) {
                placeSafeXY(b1, 34, 27);
                placeSafeXY(b2, 66, 66);
              }
              i += 2;
              continue;
            }
          } else if (pattern === 3 && i + 2 < builtBlocks.length) {
            const b1 = builtBlocks[i];
            const b2 = builtBlocks[i + 1];
            const b3 = builtBlocks[i + 2];
            if (b2.zone !== 'bottom_safe' && b3.zone !== 'bottom_safe' && b3.end - b1.start <= 5.4) {
              b1.end = b3.end;
              b2.end = b3.end;
              placeSafeXY(b1, 32, 21);
              placeSafeXY(b2, 68, 49);
              placeSafeXY(b3, 46, 77);
              i += 3;
              continue;
            }
          }
          i++;
        }
      }
    }
  }

  // 4) Resolve 2D spatial collisions AND strictly enforce max simultaneous pops (1, 2, or 3)!
  const maxSimultaneousCap =
    popMode === '1' || popMode === 'single_line' ? 1 : popMode === '2' ? 2 : 3;
  const spatiallySafeBlocks = resolveSpatialCollisions(
    builtBlocks,
    aspectRatio,
    format,
    maxSimultaneousCap
  );

  return {
    aspectRatio,
    format,
    popMode,
    themeName: (
      rawPlan?.themeName ||
      (format === 'large'
        ? 'Motion Explainer Large'
        : format === 'medium'
        ? 'AI Kinetic Medium'
        : 'AI Kinetic Director')
    )
      .trim()
      .slice(0, 48),
    summary: rawPlan?.summary ? String(rawPlan.summary).trim().slice(0, 140) : undefined,
    blocks: spatiallySafeBlocks,
    generatedAt: Date.now(),
  };
}

export async function generateAiCaptionPlan(params: {
  words: WordItem[];
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:5';
  duration?: number;
  userKey?: string;
  overlays?: Array<{ start: number; end: number }>;
  format?: AiCaptionFormat;
  popMode?: AiCaptionPopMode;
}): Promise<AiCaptionPlan> {
  const { words, aspectRatio, duration, userKey, overlays } = params;
  const format: AiCaptionFormat =
    params.format === 'medium' || params.format === 'large' ? params.format : 'small';
  const popMode: AiCaptionPopMode =
    params.popMode === 'single_line' ||
    params.popMode === '1' ||
    params.popMode === '2' ||
    params.popMode === '3'
      ? params.popMode
      : 'auto';
  const cleanWords = words
    .map((w, i) => ({
      idx: i,
      id: w.id || `w_${i}`,
      word: (w.word || '').replace(/\uFFFD/g, '').trim(),
      start: Number((Number(w.start) || 0).toFixed(2)),
      end: Number((Number(w.end) || (Number(w.start) || 0) + 0.3).toFixed(2)),
    }))
    .filter((w) => w.word.length > 0);

  if (cleanWords.length === 0) {
    throw new Error('No caption words available to analyze.');
  }

  const keyPool = getGroqKeys(userKey);

  const transcriptLines = cleanWords
    .map((w) => `[${w.idx}] "${w.word}" (${w.start}s-${w.end}s)`)
    .join('\n');

  const safeZoneNote =
    aspectRatio === '9:16'
      ? '9:16 Vertical Reels/TikTok (1080x1920). Keep text centered/balanced inside safe area away from right-edge buttons & very bottom edge.'
      : aspectRatio === '4:5'
      ? '4:5 Portrait Facebook/Instagram Feed (1080x1350). Balanced portrait feed safe zone for clear full-view playback.'
      : aspectRatio === '16:9'
      ? '16:9 Landscape YouTube (1920x1080). Use wider line groupings, scaled cleanly for widescreen.'
      : '1:1 Square Feed (1080x1080). Balanced vertical spacing.';

  const overlayNote = overlays && overlays.length > 0
    ? `\n11. OVERLAYS TIMELINE (${overlays.length} active): ${overlays.map((o) => `[${o.start.toFixed(1)}s - ${o.end.toFixed(1)}s]`).join(', ')}. ONLY during these exact overlay intervals, place the caption in zone='bottom_safe' as ONE LINE (2-4 words max). Everywhere else, follow the format choreography!`
    : '';

  const formatDirective =
    format === 'large'
      ? `\nSELECTED FORMAT: LARGE (BOLD HERO MOTION GRAPHICS MODE — 1-LINE, 2-LINE & STAGGERED LAYERED BUILDS!)
   - Think high-end Bengali Motion Graphics Reels ("সব কাজ / নিমেষেই!", "AI ভিডিও / এডিটিং", "৮০% - ৯০%"):
   - FLEXIBLE LINE COUNT: Use 1 huge single word (layoutMode='single_word', 76-94px) for punch words/numbers, 1 crisp line (layoutMode='line', 68-80px) for 2 short words, AND 2 balanced hero lines (layoutMode='multi_line', 58-72px) for 3-4 word phrases!
   - FONTS: Use thick razor-sharp display fonts ("Ador Noakhali", "Anek Bangla", "Baloo Da 2", "Mina", "Hind Siliguri", "Noto Sans Bengali", "Li Sweet Shreyam Unicode").
   - DYNAMIC 2D SCREEN PLACEMENT: Place blocks across DIFFERENT screen areas according to the script (Top-Left, Upper-Center, Top-Right, Mid-Left, Center, Mid-Right, Lower-Left, Lower-Center, Lower-Right) — do NOT lock every block to x=50!
   - MOTION: Every block gets snappy dynamic IN & OUT animations (pop_bounce, zoom_slam, slide_up, elastic_drop, zoom_in, blur_focus -> pop_out, zoom_out, blur_out, slide_down, zoom_burst).`
      : format === 'medium'
      ? `\nSELECTED FORMAT: MEDIUM (BOLD BALANCED KINETIC MODE — 1-LINE, 2-LINE & 2-3 LAYERED BUILDS)
   - Medium-bold sizing: 44-58px for crisp 1-line & 2-line phrases (2-4 words) and 62-80px for single punch words/numbers/brands.
   - Dynamically move across the entire 2D screen (Left, Center, Right × Top, Upper, Mid, Lower, Bottom) with rhythmic 2-block and 3-block staggered builds!`
      : `\nSELECTED FORMAT: SMALL (CLASSIC VIRAL FULL-SCREEN KINETIC MODE — 1-LINE, 2-LINE & 2-3 LAYERED BUILDS)
   - Compact dynamic kinetic typography: crisp 32-44px 1-line & 2-line phrases contrasted with punchy 54-74px single words, full 2D corner-to-corner placement, rotation, 3D pop, and layered 2-3 line builds!`;

  const popModeDirective =
    popMode === 'single_line'
      ? `\nSELECTED SCREEN POPS: SINGLE LINE (STRICTLY ONE SINGLE HORIZONTAL LINE POP AT A TIME — ZERO 2-LINE STACKS, ZERO OVERLAP!)
   - Show STRICTLY ONE SINGLE LINE on screen at any given moment!
   - NEVER use layoutMode="multi_line"! Every block MUST be either layoutMode="single_word" (1 punch word/number) or layoutMode="line" (2-3 short words fitting cleanly on ONE crisp horizontal line).
   - Keep chunks short & punchy (1-3 words max in Large, 1-4 short words in Small/Medium) so every pop stays on ONE crisp line.
   - NEVER set "holdUntilIdx" and NEVER overlap two blocks — each single line exits cleanly before the next single line pops at a fresh 2D screen spot!`
      : popMode === '1'
      ? `\nSELECTED SCREEN POPS: 1 POP (STRICT SINGLE SPOT AT A TIME — ZERO OVERLAP!)
   - Show STRICTLY ONE caption pop on screen at any given moment!
   - NEVER set "holdUntilIdx" and NEVER overlap two blocks in time! Each pop exits cleanly before the next pop enters at a fresh 2D screen spot.
   - Inside each single pop you should still dynamically vary between 1 punchy word (single_word), 1 crisp line (line), or 2 balanced lines (multi_line), moving across different spots on the 2D screen!`
      : popMode === '2'
      ? `\nSELECTED SCREEN POPS: 2 POPS (MAX 2 SIMULTANEOUS SPOTS ON SCREEN!)
   - Choreograph crisp 2-POP PAIRED BUILDS across the screen: Block 1 enters and holds via "holdUntilIdx" = Block 2's endIdx while Block 2 animates IN at a clearly separated 2D spot (e.g., Upper-Left + Lower-Right, or Top + Bottom), then BOTH exit cleanly together before the next pair enters!
   - NEVER allow 3 or more simultaneous blocks on screen at the same time!`
      : popMode === '3'
      ? `\nSELECTED SCREEN POPS: 3 POPS (RICH 3-SPOT LAYERED BUILDS — MAX 3 SIMULTANEOUS!)
   - Choreograph dramatic 3-POP STAGGERED BUILDS across the screen: Block 1 enters at Upper screen (holdUntilIdx = Block 3's endIdx), Block 2 enters at Mid opposite side (holdUntilIdx = Block 3's endIdx), and Block 3 enters at Lower screen — all 3 coexist cleanly without colliding, then all 3 exit together!
   - NEVER exceed 3 simultaneous blocks on screen!`
      : `\nSELECTED SCREEN POPS: AUTO DYNAMIC (1, 2 & 3 LAYERED BUILDS BY SCRIPT RHYTHM)
   - Dynamically mix solo 1-pop hero moments, 2-pop staggered builds (including Question pinned while Answer enters), and occasional 3-pop layered crescendos via "holdUntilIdx" — never exceeding 3 simultaneous pops!`;

  const systemInstruction = `You are an elite Viral Bengali TikTok / Reels / YouTube Shorts Kinetic Typography Director.
Analyze the entire Bengali script carefully and choreograph EVERY spoken word into an ultra-engaging, colorful, dynamically layered viral caption experience!${formatDirective}${popModeDirective}

CRITICAL RULES:
1. NEVER change, rewrite, translate, drop, or add any words. NEVER inject extra English or Bengali labels, prefixes, badges, or tags (no "HOOK", "TIP", "Q:", "A:", "FACT", etc.) — render ONLY the exact transcript words. Reference exact original word indices [startIdx..endIdx] contiguously from 0 to ${cleanWords.length - 1} with ZERO gaps and ZERO word overlaps.
2. DYNAMIC 1-LINE, 2-LINE & SCREEN POP CHOREOGRAPHY:
   - Respect sentence endings (।, ?, !, .) so you never merge the end of one sentence with the start of the next inside one block.
   - Mix block layouts dynamically to fit each spoken moment:
     * 1 single punch word / number / brand -> layoutMode="single_word" (1 word)
     * Short crisp phrase -> layoutMode="line" (2-3 short words on 1 line)
     ${popMode === 'single_line' ? '* NEVER use multi_line in SINGLE LINE mode — keep EVERY block strictly 1 single line!' : '* Expressive hero phrase / punchline -> layoutMode="multi_line" (3-4 words stacked cleanly on 2 balanced lines, like "সব কাজ / নিমেষেই!")'}
   - FOLLOW THE SELECTED SCREEN POPS RULE STRICTLY:
     ${
       popMode === 'single_line'
         ? '* STRICT SINGLE LINE ONLY: Every block MUST be 1 crisp horizontal line (single_word or line, NEVER multi_line) and Do NOT set holdUntilIdx on any block. Only 1 single line pops on screen at a time.'
         : popMode === '1'
         ? '* STRICT 1 POP ONLY: Do NOT set holdUntilIdx on any block. Only 1 pop may appear on screen at a time.'
         : popMode === '2'
         ? '* 2 POPS MODE: Frequently pair consecutive blocks (Block 1 sets holdUntilIdx = Block 2 endIdx) at clearly separated spots; NEVER exceed 2 simultaneous blocks.'
         : popMode === '3'
         ? '* 3 POPS MODE: Build 3-block staggered triplets (Block 1 & Block 2 set holdUntilIdx = Block 3 endIdx) across Upper / Mid / Lower opposite sides; NEVER exceed 3 simultaneous blocks.'
         : '* AUTO MODE: Mix solo hero pops with frequent 2-pop and occasional 3-pop staggered builds via holdUntilIdx (Questions always stay pinned until Answer finishes); NEVER exceed 3 simultaneous blocks.'
     }
3. TRUE FULL-SCREEN 2D PLACEMENT ACCORDING TO SCRIPT ANALYTICS:
   - Place EVERY block purposefully across the ENTIRE 2D screen (NOT just center!):
     * xPercent (20..80): 24..36 = LEFT side, 46..54 = CENTER, 64..76 = RIGHT side.
     * yPercent (15..83): 16..24 = Top, 26..38 = Upper, 45..55 = Center, 62..74 = Lower, 76..83 = Bottom.
   - Whenever 2 or 3 blocks coexist via holdUntilIdx, place them at clearly separated (xPercent, yPercent) coordinates (at least 24% apart vertically or opposite sides) so they NEVER collide!
4. DYNAMIC MIXED ENTRY MODE ("entryMode": "word_by_word" | "full_line"):
   - Alternate "word_by_word" (each word pops in synced to the voice!) and "full_line" (whole 1-line or 2-line block snaps in together) across blocks!
5. VIBRANT NON-WHITE COLOR VARIETY (MAX 15-20% WHITE!) + STRICT CONTRASTING GLOW / LIGHTING COLORS (NEVER SAME COLOR AS TEXT!):
   - DO NOT make most blocks White! At least 80% of blocks MUST be rich SOLID NON-WHITE colors chosen by Bengali meaning & emotion across Blue, Green, Red, Yellow, Rose, and Black! Use White on AT MOST 1 out of 5 blocks!
   - CRITICAL GLOW/LIGHTING RULE: "glowColor" and "lightingColor" MUST ALWAYS BE A DIFFERENT MATCHING CONTRASTING COLOR — NEVER the same color as "textColor" OR "highlightColor"! Use these exact 3-way studio complementary triads:
     * BLUE text ("#1da1ff", outline "#04162e") -> GLOW/LIGHTING: Electric Magenta-Violet ("#d946ef") or Warm Gold ("#ffb703"), highlight "#ffe600"/"#00f5d4"! (AI, tech, apps, editing, info)
     * GREEN text ("#00e65b", outline "#03210e") -> GLOW/LIGHTING: Electric Sky-Cyan ("#00c8ff") or Electric Rose ("#ff2e74"), highlight "#ffe600"! (answers, success, growth, profit, speed, easy wins)
     * RED text ("#ff2424", outline "#260204") -> GLOW/LIGHTING: Electric Cyan ("#00e5ff") or Electric Violet ("#a855f7"), highlight "#ffe600"! (questions, warnings, urgency, mistakes, negatives)
     * YELLOW text ("#ffe600", outline "#291400") -> GLOW/LIGHTING: Electric Rose ("#ff2e74") or Electric Violet ("#a855f7"), highlight "#00f5d4"! (numbers, money, percentages, hooks, key takeaways)
     * ROSE text ("#ff2e74", outline "#2e0414") -> GLOW/LIGHTING: Electric Cyan ("#00e5ff") or Electric Violet ("#a855f7"), highlight "#ffe600"! (passion, beauty, lifestyle, emotion, creative hooks)
     * BLACK text ("#05070d", outline "#ffffff", outlineWidth 6) -> GLOW/LIGHTING: Electric Cyan ("#00f5d4") or Gold ("#ffe600"), highlight "#ff2424"! (secrets, mystery, shadows, brutal truths)
     * WHITE text ("#ffffff", outline "#043640", USE SPARINGLY <=20%!) -> GLOW/LIGHTING: Electric Cyan ("#00f5d4") or Rose ("#ff2e74"), highlight "#ffe600"!
   - ALWAYS provide crisp contrasting "outlineColor" and "outlineWidth" (4..6) so every solid letter is 100% razor-clear!
6. ROTATION, 3D & RICH IN/OUT ANIMATIONS:
   - Use rotateDeg (-18..+18, subtler -6..+6 in Large) and effect3d ('none' | 'extrude' | 'perspective_tilt' | 'isometric_pop' | 'flip_3d') for dramatic visual punch.
   - Vary IN animations (pop_bounce, zoom_in, zoom_slam, elastic_drop, flip_in, swing_in, blur_focus, glitch_in, slide_left/right/up/down) and OUT animations (zoom_out, zoom_burst, pop_out, blur_out, flip_out, rotate_out, glitch_out, slide_left/right/up/down).
   - Numbers: isolate standalone numbers with role='number', zoom_in/zoom_out, Yellow text + Rose/Violet glow, effect3d='extrude'.
   - Questions: role='question', suffix='?', Red text + Electric Cyan glow, PINNED via holdUntilIdx until answer finishes!
   - Actively match fonts to the semantic tone & context of each phrase:
     * "Ador Noakhali" / "Anek Bangla": High-impact viral hooks, breaking announcements, punch titles.
     * "Baloo Da 2": Playful kinetic pop, fun/youthful topics, bouncy animated energy.
     * "Mina": Clean geometric minimalist tech/SaaS, AI apps, coding, stats.
     * "Charukola Unicode": Artistic, royal, traditional, historical, poetry or documentary aesthetic.
     * "Kalpurush" / "Noto Serif Bengali": Classic editorial serif, deep journalism, literature, thoughtful facts.
     * "Hind Siliguri" / "Noto Sans Bengali": Modern crisp high-legibility baseline.
     * "Galada" / "Li Sweet Shreyam Unicode" / "Li Alinur Subas Unicode": Expressive cursive & stylistic accents.
7. SMART 15-SFX SOUND DESIGN (sfx):
   Choose best SFX per block from: "pop", "click", "swish_fast", "whoosh", "impact", "sub_drop", "ding", "chime", "sparkle", "snap", "camera_shutter", "typewriter", "riser", "alert_ping", "glitch".
8. Aspect Ratio: ${safeZoneNote}${overlayNote}

IMPORTANT: Return ONLY valid raw JSON matching this schema:
{
  "themeName": "string",
  "summary": "string",
  "blocks": [
    {
      "startIdx": number,
      "endIdx": number,
      "holdUntilIdx": number,
      "role": "hook" | "question" | "answer" | "mcq_question" | "mcq_option" | "statement" | "emphasis" | "proper_noun" | "brand" | "number",
      "layoutMode": "single_word" | "line" | "multi_line",
      "entryMode": "word_by_word" | "full_line",
      "suffix": "" | "?" | "!",
      "zone": "top_safe" | "upper_mid" | "center" | "lower_mid" | "bottom_safe" | "left_card" | "right_card",
      "xPercent": number,
      "yPercent": number,
      "rotateDeg": number,
      "effect3d": "none" | "extrude" | "perspective_tilt" | "isometric_pop" | "flip_3d",
      "tiltXDeg": number,
      "tiltYDeg": number,
      "align": "left" | "center" | "right",
      "fontFamily": "Hind Siliguri" | "Noto Sans Bengali" | "Noto Serif Bengali" | "Anek Bangla" | "Tiro Bangla" | "Galada" | "Li Sweet Shreyam Unicode" | "Li Alinur Subas Unicode" | "Baloo Da 2" | "Ador Noakhali" | "Charukola Unicode" | "Kalpurush" | "Mina",
      "fontSize": number,
      "textColor": "string (100% solid vivid hex — AT LEAST 80% NON-WHITE across Blue/Green/Red/Yellow/Rose/Black!)",
      "highlightColor": "string (contrasting solid hex)",
      "outlineColor": "string (crisp contrasting solid outline hex — #ffffff for Black text)",
      "outlineWidth": "number (4..6)",
      "glowColor": "string (DIFFERENT contrasting matching glow hex — NEVER same hue as textColor!)",
      "lightingStyle": "none | subtle_glow | explainer_aura",
      "lightingColor": "string (DIFFERENT contrasting matching lighting hex — NEVER same hue as textColor!)",
      "boxBgColor": "string",
      "boxTextDark": boolean,
      "glowEffect": "neon" | "stroke" | "shadow" | "clean",
      "inAnimation": "pop_bounce" | "fade" | "slide_up" | "slide_down" | "slide_left" | "slide_right" | "zoom_in" | "zoom_slam" | "elastic_drop" | "flip_in" | "swing_in" | "blur_focus" | "glitch_in",
      "outAnimation": "fade" | "slide_down" | "slide_up" | "slide_left" | "slide_right" | "zoom_out" | "zoom_burst" | "pop_out" | "blur_out" | "flip_out" | "rotate_out" | "glitch_out",
      "sfx": "pop" | "click" | "whoosh" | "swish_fast" | "impact" | "sub_drop" | "ding" | "chime" | "sparkle" | "snap" | "camera_shutter" | "typewriter" | "riser" | "alert_ping" | "glitch",
      "emphasisIndices": [number]
    }
  ]
}`;

  const popHint =
    popMode === 'single_line'
      ? 'STRICT SINGLE LINE ONLY (1 horizontal line max per block, NEVER multi_line, zero holdUntilIdx, zero overlapping blocks)'
      : popMode === '1'
      ? 'STRICT 1 POP ON SCREEN AT A TIME (zero holdUntilIdx, zero overlapping blocks)'
      : popMode === '2'
      ? 'CLEAN 2-POP LAYERED PAIRS (max 2 simultaneous blocks on screen at clearly separated 2D spots)'
      : popMode === '3'
      ? 'RICH 3-POP STAGGERED TRIPLETS (up to 3 simultaneous blocks cleanly separated on screen)'
      : 'mix 1-line & 2-line blocks with dynamic 1–3 layered holdUntilIdx staggered builds';
  const formatUserHint = ` IMPORTANT: At least 80% of blocks must be NON-WHITE solid colors (Blue, Green, Red, Yellow, Rose, Black with #ffffff rim), glowColor/lightingColor MUST ALWAYS be a DIFFERENT contrasting matching color (never same color as textColor), ${popHint}, and place blocks dynamically across different spots of the 2D screen!`;
  const prompt = `Analyze these ${cleanWords.length} timestamped Bengali words (video duration ~${duration ? duration.toFixed(1) : cleanWords[cleanWords.length - 1].end.toFixed(1)}s, aspect ${aspectRatio}, format ${format.toUpperCase()}, screenPops ${popMode.toUpperCase()}).${formatUserHint} Return ONLY compact valid JSON covering word index 0 through ${cleanWords.length - 1}:\n\n${transcriptLines}`;

  const safeParseLlmJson = (text: string): RawLlmPlan | null => {
    if (!text) return null;
    const stripped = text
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    const tryDirect = (str: string): RawLlmPlan | null => {
      try {
        const obj = JSON.parse(str);
        if (obj && Array.isArray(obj.blocks) && obj.blocks.length > 0) {
          return obj as RawLlmPlan;
        }
      } catch {}
      return null;
    };

    // 1. Direct parse
    let res = tryDirect(stripped);
    if (res) return res;

    // 2. Clean trailing commas / extract outer braces
    const match = stripped.match(/\{[\s\S]*\}/);
    const body = (match ? match[0] : stripped).replace(/,\s*([\]}])/g, '$1');
    res = tryDirect(body);
    if (res) return res;

    // 3. Rescue complete block objects if JSON was truncated mid-array
    const blocksStart = stripped.search(/"blocks"\s*:\s*\[/);
    if (blocksStart >= 0) {
      const arrStart = stripped.indexOf('[', blocksStart);
      if (arrStart >= 0) {
        const recoveredBlocks: RawLlmBlock[] = [];
        let depth = 0;
        let inStr = false;
        let escape = false;
        let objStart = -1;

        for (let i = arrStart + 1; i < stripped.length; i++) {
          const ch = stripped[i];
          if (escape) {
            escape = false;
            continue;
          }
          if (ch === '\\' && inStr) {
            escape = true;
            continue;
          }
          if (ch === '"') {
            inStr = !inStr;
            continue;
          }
          if (inStr) continue;

          if (ch === '{') {
            if (depth === 0) objStart = i;
            depth++;
          } else if (ch === '}') {
            depth--;
            if (depth === 0 && objStart >= 0) {
              const slice = stripped.slice(objStart, i + 1).replace(/,\s*([\]}])/g, '$1');
              try {
                const blk = JSON.parse(slice);
                if (blk && typeof blk.startIdx === 'number' && typeof blk.endIdx === 'number') {
                  recoveredBlocks.push(blk);
                }
              } catch {}
              objStart = -1;
            }
          } else if (ch === ']' && depth === 0) {
            break;
          }
        }

        if (recoveredBlocks.length > 0) {
          const themeM = stripped.match(/"themeName"\s*:\s*"([^"]*)"/);
          const sumM = stripped.match(/"summary"\s*:\s*"([^"]*)"/);
          return {
            themeName: themeM?.[1] || 'AI Dynamic Captions',
            summary: sumM?.[1],
            blocks: recoveredBlocks,
          };
        }
      }
    }

    return null;
  };

  const modelsToTry = [
    'openai/gpt-oss-120b',
    'openai/gpt-oss-20b',
    'meta-llama/llama-4-scout-17b-16e-instruct',
  ];
  let parsed: RawLlmPlan | null = null;
  let lastErr: any = null;

  const tryChatCompletion = async (groq: Groq, modelName: string): Promise<RawLlmPlan | null> => {
    let rawText = '';
    try {
      const completion = await groq.chat.completions.create({
        model: modelName,
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: prompt },
        ],
        response_format: { type: 'json_object' },
        temperature: 0.2,
        max_tokens: 8192,
      });
      rawText = (completion.choices[0]?.message?.content ?? '').trim();
    } catch (err: any) {
      const status = err?.status || err?.statusCode;
      const code = err?.error?.code || err?.code;
      // If json_object mode or parameter fails (400), retry same model without response_format
      if (status === 400 && code !== 'model_not_found') {
        const fallbackCompletion = await groq.chat.completions.create({
          model: modelName,
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: prompt },
          ],
          temperature: 0.2,
          max_tokens: 8192,
        });
        rawText = (fallbackCompletion.choices[0]?.message?.content ?? '').trim();
      } else {
        throw err;
      }
    }
    return safeParseLlmJson(rawText);
  };

  keyLoop: for (const key of keyPool) {
    const groq = new Groq({ apiKey: key });
    for (const modelName of modelsToTry) {
      try {
        const resPlan = await tryChatCompletion(groq, modelName);
        if (resPlan) {
          parsed = resPlan;
          break keyLoop;
        }
      } catch (err: any) {
        lastErr = err;
        const status = err?.status || err?.statusCode;
        if (status === 429 || status === 401) {
          break; // try next API key
        }
      }
    }

    // Dynamic discovery fallback: if preset models fail, pick an active chat model from /models
    if (!parsed) {
      try {
        const listed = await groq.models.list();
        const available = (listed.data || [])
          .map((m: any) => String(m?.id || ''))
          .filter(
            (id) =>
              id &&
              !modelsToTry.includes(id) &&
              !/whisper|tts|guard|playai|orpheus|safeguard/i.test(id)
          )
          .slice(0, 3);
        for (const dynModel of available) {
          try {
            const resPlan = await tryChatCompletion(groq, dynModel);
            if (resPlan) {
              parsed = resPlan;
              break keyLoop;
            }
          } catch (dynErr: any) {
            lastErr = dynErr;
          }
        }
      } catch {}
    }
  }

  if (!parsed) {
    throw new Error(lastErr?.message || 'AI caption blueprint could not be parsed.');
  }

  return normalizeAiBlocks(parsed, words, aspectRatio, duration, overlays, format, popMode);
}
