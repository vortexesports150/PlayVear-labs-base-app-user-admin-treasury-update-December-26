import { Groq } from 'groq-sdk';
import {
  BengaliFontKey,
  EnglishFontKey,
  MotionExplainerAutoDirectorConfig,
  MotionExplainerBox,
  MotionExplainerCaptionInAnim,
  MotionExplainerCaptionOutAnim,
  MotionExplainerEnterAnim,
  MotionExplainerIconMotion,
  MotionExplainerPipCorner,
  MotionExplainerPlan,
  MotionExplainerPlanBilling,
  MotionExplainerPresenterAnim,
  MotionExplainerScene,
  MotionExplainerSceneKind,
  MotionExplainerShotMode,
  MotionExplainerSlot,
  MotionExplainerTemplate,
  MotionExplainerTheme,
  MotionExplainerTransition,
  PreviousExplainerPlanHint,
  WordItem,
} from '../types';
import { ENGLISH_FONT_KEYS, MOTION_EXPLAINER_DYNAMIC_PALETTES } from '../constants';
import {
  CLAUDE_SONNET_PROFIT_MARGIN,
  CREDITS_PER_USD,
  EXPLAINER_GEMINI_COST_CREDITS,
  EXPLAINER_GEMINI_CREDITS,
  inferContextualLayout3d,
  resolveExplainerDirectorConfig,
} from '../utils/motionExplainerLayout';
import {
  EXPLAINER_ICON_CATALOG,
  EXPLAINER_ICON_IDS,
  findFallbackIconId,
  sanitizeExplainerIconId,
} from '../motionExplainerCatalog';
import { sanitizeCodedSceneHtml } from '../utils/codedMotionSanitizer';
import { computeBoxRect, getCanonicalCanvasSize } from '../utils/motionExplainerLayout';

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

const ALLOWED_ENGLISH_FONTS: EnglishFontKey[] = [...ENGLISH_FONT_KEYS];

const ALLOWED_THEMES: MotionExplainerTheme[] = [
  'glass_dark',
  'claude_cream',
  'obsidian_neon',
  'transparent',
];

const ALLOWED_TEMPLATES: MotionExplainerTemplate[] = [
  'headline',
  'numbered_list',
  'flowchart',
  'comparison',
  'formula',
  'stat_highlight',
  'qa_callout',
  'timeline',
  'matrix_2x2',
  'hub_spoke',
  'before_after',
  'donut_gauge',
  'image_showcase',
  'quote_card',
  'progressive_stepper',
  'mind_map',
  'pyramid',
  'cycle_loop',
  'funnel',
  'versus_battle',
  'progress_meter',
];

const ALLOWED_ENTER_ANIMS: MotionExplainerEnterAnim[] = [
  'kinetic_pop',
  'elastic_bounce',
  'slide_up',
  'slide_left',
  'draw_sweep',
  'type_reveal',
  'zoom_blur',
  'split_unfold',
];

const ALLOWED_ICON_MOTIONS: MotionExplainerIconMotion[] = [
  'pop_bounce',
  'float_drift',
  'pulse_glow',
  'slide_in',
  'spin_settle',
  'draw_wipe',
];

const ALLOWED_PRESENTER_ANIMS: MotionExplainerPresenterAnim[] = [
  'zoom_in',
  'zoom_out',
  'fade_in',
  'fade_out',
  'fade_in_out',
  'slide_left',
  'slide_right',
  'slide_up',
  'pop_up',
  'elastic_pop',
  'breathe_float',
];

const GS_ALLOWED_PRESENTER_ANIMS: MotionExplainerPresenterAnim[] = [
  'zoom_out',
  'fade_in',
  'fade_out',
  'fade_in_out',
  'slide_left',
  'slide_right',
  'slide_up',
  'pop_up',
  'elastic_pop',
  'breathe_float',
];

const ALLOWED_CAPTION_IN_ANIMS: MotionExplainerCaptionInAnim[] = [
  'pop_bounce',
  'slide_up',
  'slide_left',
  'slide_right',
  'zoom_in',
  'elastic_drop',
  'blur_focus',
  'fade',
];

const ALLOWED_CAPTION_OUT_ANIMS: MotionExplainerCaptionOutAnim[] = [
  'fade',
  'slide_down',
  'slide_up',
  'slide_left',
  'slide_right',
  'zoom_out',
  'pop_out',
  'blur_out',
];

const ALLOWED_TRANSITIONS: MotionExplainerTransition[] = [
  'none',
  'cross_dissolve',
  'zoom_through',
  'whip_pan',
  'flash_cut',
  'glitch',
];

const cleanSecretKey = (raw?: string): string =>
  (raw || '').trim().replace(/^["']|["']$/g, '').trim();

const isPlaceholderKey = (k: string): boolean =>
  !k || /^(MY_|YOUR_|REPLACE_|ENTER_|PLACEHOLDER)/i.test(k);

export function getOpenRouterKeyPool(): string[] {
  const clean = cleanSecretKey(process.env.OPENROUTER_API_KEY);
  if (isPlaceholderKey(clean)) return [];
  return [clean];
}

function getGroqKeyPool(userKey?: string, userKey2?: string): string[] {
  const candidates = [
    userKey,
    userKey2,
    process.env.GROQ_API_KEY,
    process.env.GROQ_API_KEY_2,
    process.env.GROQ_API_KEY_3,
    process.env.GROQ_API_KEY_4,
    process.env.GROQ_API_KEY_BACKUP,
    process.env.GROQ_KEY,
  ];
  const unique: string[] = [];
  for (const k of candidates) {
    const clean = cleanSecretKey(k);
    // Exclude Gemini / OpenRouter keys from the Groq SDK pool
    if (
      !isPlaceholderKey(clean) &&
      !clean.startsWith('AIza') &&
      !clean.startsWith('sk-or-') &&
      !unique.includes(clean)
    ) {
      unique.push(clean);
    }
  }
  return unique;
}

interface RawExplainerSlot {
  label?: string;
  sublabel?: string;
  operatorAfter?: string;
  iconId?: string;
  customWord?: string;
  visualSubjectEn?: string;
  needsCustomPng?: boolean;
  recommendedMediaSize?: 'icon' | 'large';
  customPngHint?: string;
  fontFamily?: string;
  englishFontFamily?: string;
  textColor?: string;
  accentColor?: string;
  fontSizeScale?: number;
  enterAnim?: string;
  iconMotion?: string;
  isImportant?: boolean;
  importantWords?: string[];
  revealAtSec?: number;
}

interface RawExplainerScene {
  sceneKind?: string;
  template?: string;
  title?: string;
  subtitle?: string;
  topHeadline3d?: boolean;
  layout3d?: boolean;
  statPercent?: number;
  statLabel?: string;
  importantWords?: string[];
  start?: number;
  end?: number;
  slots?: RawExplainerSlot[];
  accentColor?: string;
  fontFamily?: string;
  englishFontFamily?: string;
  titleScale?: number;
  bodyScale?: number;
  titleColor?: string;
  bodyColor?: string;
  importantColor?: string;
  outlineColor?: string;
  outlineWidth?: number;
  glowColor?: string;
  glowStrength?: number;
  enterAnim?: string;
  iconMotion?: string;
  presenterAnim?: string;
  captionLayout?: string;
  captionZone?: string;
  captionXPercent?: number;
  captionYPercent?: number;
  captionInAnim?: string;
  captionOutAnim?: string;
  cardBgColor?: string;
  borderColor?: string;
  bgColor1?: string;
  bgColor2?: string;
  paletteId?: string;
  shotMode?: string;
  pipCorner?: string;
  presenterZoom?: number;
  transition?: string;
  codedSceneHtml?: string;
  claudeDesignNotes?: string;
}

interface RawNamedEntity {
  entity?: string;
  type?: string;
  visualMode?: string;
  wordIndices?: number[];
}

interface RawDeepResearch {
  coreThesis?: string;
  explanationParts?: string[];
  namedEntities?: RawNamedEntity[];
}

interface RawExplainerPlan {
  deepResearch?: RawDeepResearch;
  themeName?: string;
  summary?: string;
  recommendedFont?: string;
  recommendedEnglishFont?: string;
  recommendedTheme?: string;
  scenes?: RawExplainerScene[];
}

const ALLOWED_SHOT_MODES: MotionExplainerShotMode[] = [
  'presenter_full',
  'presenter_half',
  'presenter_closeup',
  'presenter_pip',
  'fullscreen_graphics',
];

const ALLOWED_PIP_CORNERS: MotionExplainerPipCorner[] = [
  'top_center',
  'top_left',
  'top_right',
  'middle_left',
  'middle_right',
  'bottom_center',
  'bottom_left',
  'bottom_right',
];

const PALETTE_IDS = MOTION_EXPLAINER_DYNAMIC_PALETTES.map((p) => p.id);

function sanitizeHexOrNone(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw.trim();
  if (s.toLowerCase() === 'none') return 'none';
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s;
  return undefined;
}

const CONTRAST_FONT_CYCLE: BengaliFontKey[] = [
  'Ador Noakhali',
  'Baloo Da 2',
  'Anek Bangla',
  'Mina',
  'Charukola Unicode',
  'Kalpurush',
  'Hind Siliguri',
  'Noto Serif Bengali',
  'Galada',
  'Tiro Bangla',
  'Li Alinur Subas Unicode',
  'Li Sweet Shreyam Unicode',
  'Noto Sans Bengali',
];

function pickDiverseFont(
  raw: unknown,
  sceneIdx: number,
  prevFont: BengaliFontKey | null,
  recommended: BengaliFontKey,
  seedOffset = 0,
  disallowedFont?: BengaliFontKey | null
): BengaliFontKey {
  const isBlocked = (f?: BengaliFontKey | null) =>
    Boolean(f && (f === prevFont || (disallowedFont && f === disallowedFont)));
  const cand = String(raw || '').trim() as BengaliFontKey;
  if (ALLOWED_FONTS.includes(cand) && !isBlocked(cand)) return cand;
  const startIdx = (sceneIdx + seedOffset) % CONTRAST_FONT_CYCLE.length;
  let pick =
    sceneIdx === 0 && ALLOWED_FONTS.includes(recommended) && !isBlocked(recommended)
      ? recommended
      : CONTRAST_FONT_CYCLE[startIdx];
  for (let step = 0; step < CONTRAST_FONT_CYCLE.length && isBlocked(pick); step++) {
    pick = CONTRAST_FONT_CYCLE[(startIdx + step + 1) % CONTRAST_FONT_CYCLE.length];
  }
  return pick;
}

function pickContrastingSlotFont(sceneFont: BengaliFontKey, slotIdx: number): BengaliFontKey {
  if (
    sceneFont === 'Galada' ||
    sceneFont === 'Anek Bangla' ||
    sceneFont === 'Li Sweet Shreyam Unicode' ||
    sceneFont === 'Ador Noakhali'
  ) {
    return slotIdx % 2 === 0 ? 'Mina' : 'Kalpurush';
  }
  if (
    sceneFont === 'Noto Serif Bengali' ||
    sceneFont === 'Tiro Bangla' ||
    sceneFont === 'Charukola Unicode' ||
    sceneFont === 'Kalpurush'
  ) {
    return slotIdx % 2 === 0 ? 'Baloo Da 2' : 'Ador Noakhali';
  }
  if (sceneFont === 'Baloo Da 2') {
    return slotIdx % 2 === 0 ? 'Charukola Unicode' : 'Noto Sans Bengali';
  }
  if (sceneFont === 'Mina') {
    return slotIdx % 2 === 0 ? 'Ador Noakhali' : 'Kalpurush';
  }
  return slotIdx % 2 === 0 ? 'Noto Serif Bengali' : 'Anek Bangla';
}

function pickDiverseEnglishFont(
  raw: unknown,
  sceneIdx: number,
  prevFont: EnglishFontKey | null
): EnglishFontKey {
  const cand = String(raw || '').trim() as EnglishFontKey;
  if (ALLOWED_ENGLISH_FONTS.includes(cand) && cand !== prevFont) return cand;
  let pick = ALLOWED_ENGLISH_FONTS[sceneIdx % ALLOWED_ENGLISH_FONTS.length];
  if (pick === prevFont) {
    pick = ALLOWED_ENGLISH_FONTS[(sceneIdx + 1) % ALLOWED_ENGLISH_FONTS.length];
  }
  return pick;
}

function pickSmartShotMode(
  rawShot: unknown,
  template: MotionExplainerTemplate,
  slotCount: number,
  sceneIdx: number,
  prevShot: MotionExplainerShotMode | null,
  director: MotionExplainerAutoDirectorConfig,
  seedOffset = 0,
  hasLargeMedia = false
): MotionExplainerShotMode {
  if (!director.enabled) return 'presenter_full';

  const cand = String(rawShot || '').trim() as MotionExplainerShotMode;
  let chosen: MotionExplainerShotMode | null = ALLOWED_SHOT_MODES.includes(cand) ? cand : null;

  // Never crush a scene showcasing large photos/illustrations into presenter_closeup
  if (hasLargeMedia && chosen === 'presenter_closeup') {
    chosen = director.autoPresenterPip
      ? 'presenter_pip'
      : director.autoFullScreenTakeover
      ? 'fullscreen_graphics'
      : director.autoCameraShots
      ? 'presenter_half'
      : 'presenter_full';
  }

  if (!chosen) {
    const roll = (sceneIdx + seedOffset) % 5;
    if (hasLargeMedia || template === 'image_showcase') {
      chosen =
        roll % 2 === 0 && director.autoFullScreenTakeover
          ? 'fullscreen_graphics'
          : director.autoPresenterPip
          ? 'presenter_pip'
          : director.autoCameraShots
          ? 'presenter_half'
          : 'presenter_full';
    } else if (sceneIdx === 0) {
      chosen = director.autoCameraShots
        ? seedOffset % 2 === 0
          ? 'presenter_closeup'
          : 'presenter_half'
        : 'presenter_full';
    } else if (
      template === 'stat_highlight' ||
      template === 'donut_gauge' ||
      template === 'matrix_2x2' ||
      template === 'hub_spoke'
    ) {
      chosen =
        roll % 2 === 0 && director.autoFullScreenTakeover
          ? 'fullscreen_graphics'
          : director.autoPresenterPip
          ? 'presenter_pip'
          : 'presenter_half';
    } else if (template === 'comparison' || template === 'before_after') {
      chosen =
        roll === 1 && director.autoPresenterPip
          ? 'presenter_pip'
          : roll === 2 && director.autoFullScreenTakeover
          ? 'fullscreen_graphics'
          : director.autoCameraShots
          ? 'presenter_half'
          : 'presenter_full';
    } else if (
      slotCount >= 2 ||
      template === 'numbered_list' ||
      template === 'flowchart' ||
      template === 'timeline' ||
      template === 'formula'
    ) {
      chosen =
        roll === 0 && director.autoPresenterPip
          ? 'presenter_pip'
          : roll === 1 && director.autoCameraShots
          ? 'presenter_half'
          : roll === 2 && director.autoFullScreenTakeover
          ? 'fullscreen_graphics'
          : director.autoPresenterPip
          ? 'presenter_pip'
          : 'presenter_full';
    } else if (template === 'qa_callout') {
      chosen = director.autoCameraShots
        ? prevShot === 'presenter_closeup'
          ? 'presenter_half'
          : 'presenter_closeup'
        : 'presenter_full';
    } else {
      chosen =
        prevShot === 'presenter_full' && director.autoCameraShots
          ? 'presenter_half'
          : director.autoCameraShots
          ? 'presenter_closeup'
          : 'presenter_full';
    }
  }

  // Enforce user feature toggles
  if (chosen === 'fullscreen_graphics' && !director.autoFullScreenTakeover) {
    chosen = director.autoPresenterPip ? 'presenter_pip' : 'presenter_full';
  }
  if (chosen === 'presenter_pip' && !director.autoPresenterPip) {
    chosen = director.autoFullScreenTakeover ? 'fullscreen_graphics' : 'presenter_full';
  }
  if (chosen === 'presenter_closeup' && (!director.autoCameraShots || hasLargeMedia)) {
    chosen = director.autoPresenterPip ? 'presenter_pip' : 'presenter_full';
  }
  if (chosen === 'presenter_half' && !director.autoCameraShots) {
    chosen = 'presenter_full';
  }
  if (
    !director.autoCameraShots &&
    (chosen === 'presenter_closeup' || chosen === 'presenter_half' || chosen === 'presenter_full')
  ) {
    chosen = 'presenter_full';
  }

  return chosen;
}

function pickSmartPresenterAnim(
  rawAnim: unknown,
  shotMode: MotionExplainerShotMode,
  prevScene: MotionExplainerScene | null,
  sceneIdx: number,
  director: MotionExplainerAutoDirectorConfig,
  seedOffset = 0
): MotionExplainerPresenterAnim {
  const isGs = director.videoPipeline === 'green_screen';
  if (!director.enabled && !isGs) {
    return 'none';
  }
  const allowedList = isGs ? GS_ALLOWED_PRESENTER_ANIMS : ALLOWED_PRESENTER_ANIMS;
  const cand = String(rawAnim || '').trim() as MotionExplainerPresenterAnim;
  if (allowedList.includes(cand) && cand !== prevScene?.presenterAnim) {
    return cand;
  }

  // When presenter re-appears after hidden/PiP, favor dramatic reveal animations
  const wasHiddenOrPip =
    prevScene?.shotMode === 'fullscreen_graphics' || prevScene?.shotMode === 'presenter_pip';
  const pool: MotionExplainerPresenterAnim[] = isGs
    ? wasHiddenOrPip
      ? ['pop_up', 'slide_left', 'slide_right', 'elastic_pop', 'fade_in', 'slide_up']
      : [
          'pop_up',
          'slide_left',
          'slide_right',
          'fade_in',
          'slide_up',
          'elastic_pop',
          'zoom_out',
          'fade_in_out',
          'breathe_float',
        ]
    : wasHiddenOrPip
    ? ['pop_up', 'slide_left', 'slide_right', 'elastic_pop', 'fade_in', 'slide_up']
    : shotMode === 'presenter_closeup'
    ? ['zoom_in', 'pop_up', 'elastic_pop', 'fade_in', 'zoom_out']
    : shotMode === 'presenter_half'
    ? ['slide_right', 'slide_left', 'slide_up', 'fade_in_out', 'zoom_in']
    : [
        'pop_up',
        'fade_in',
        'slide_left',
        'zoom_in',
        'slide_right',
        'fade_in_out',
        'elastic_pop',
        'slide_up',
        'zoom_out',
        'breathe_float',
      ];

  let pick = pool[(sceneIdx + seedOffset) % pool.length];
  if (pick === prevScene?.presenterAnim) {
    pick = pool[(sceneIdx + seedOffset + 1) % pool.length];
  }
  return pick;
}

function pickScenePalette(
  rawPaletteId: unknown,
  sceneIdx: number,
  prevPaletteId: string | null,
  director: MotionExplainerAutoDirectorConfig,
  seedOffset = 0,
  disallowedPaletteId?: string | null
) {
  if (!director.enabled || !director.autoDynamicColors) return null;
  const cand = String(rawPaletteId || '').trim();
  const total = MOTION_EXPLAINER_DYNAMIC_PALETTES.length;
  let pal = MOTION_EXPLAINER_DYNAMIC_PALETTES.find((p) => p.id === cand);
  const isBlocked = (id?: string | null) =>
    Boolean(id && (id === prevPaletteId || (disallowedPaletteId && id === disallowedPaletteId)));

  if (!pal || isBlocked(pal.id)) {
    let idx = (sceneIdx + seedOffset + (prevPaletteId ? 1 : 0)) % total;
    for (let step = 0; step < total; step++) {
      const candidate = MOTION_EXPLAINER_DYNAMIC_PALETTES[(idx + step) % total];
      if (!isBlocked(candidate.id)) {
        pal = candidate;
        break;
      }
    }
    if (!pal) {
      pal = MOTION_EXPLAINER_DYNAMIC_PALETTES[idx % total];
    }
  }
  return pal;
}

const KNOWN_BRAND_OR_ITEM_REGEX =
  /\b(google|microsoft|apple|iphone|samsung|youtube|facebook|meta|instagram|tiktok|whatsapp|amazon|daraz|netflix|spotify|bkash|nagad|rocket|uber|pathao|foodpanda|toyota|honda|tesla|openai|chatgpt|claude|gemini|nvidia|sony|nike|adidas)\b|(?:গুগল|মাইক্রোসফট|অ্যাপল|আইফোন|স্যামসাং|ইউটিউব|ফেসবুক|ইনস্টাগ্রাম|টিকটক|হোয়াটসঅ্যাপ|দারাজ|বিকাশ|নগদ|পাঠাও|উবার|টয়োটা|টেসলা|চ্যাটজিপিটি|ক্লড|জেমিনি|শাড়ি|শাড়ি|পাঞ্জাবি)/i;

const LARGE_VISUAL_SUBJECT_REGEX =
  /\b(tiger|lion|elephant|deer|bear|wolf|fox|monkey|leopard|cheetah|crocodile|snake|eagle|bird|peacock|parrot|owl|fish|shark|whale|dolphin|dog|cat|cow|goat|horse|camel|zebra|giraffe|panda|kangaroo|butterfly|animal|wildlife|phone|smartphone|mobile|laptop|computer|pc|screen|dashboard|website|app|camera|car|bike|bicycle|bus|train|plane|ship|rocket|boat|truck|product|box|package|bottle|book|pen|course|office|house|building|room|school|hospital|shop|food|pizza|burger|coffee|tea|mango|apple|banana|fruit|flower|tree|forest|jungle|mountain|river|ocean|sun|moon|earth|planet|star|fire|water|rain|ice|watch|shoes|shirt|dress|glasses|person|man|woman|child|student|teacher|doctor|farmer|king|scientist|soldier|face|photo|image|chart|graph|interface|mockup|studio|mic|microphone|robot|brain|heart|dna|virus)\b|(?:বাঘ|সিংহ|হাতি|হরিণ|ভালুক|ভাল্লুক|নেকড়ে|নেকড়ে|শেয়াল|শিয়াল|বানর|চিতা|কুমির|সাপ|পাখি|ঈগল|ময়ূর|ময়ূর|টিয়া|টিয়া|কবুতর|মাছ|হাঙর|তিমি|ডলফিন|কুকুর|বিড়াল|বিড়াল|গরু|ছাগল|ঘোড়া|ঘোড়া|উট|জেব্রা|জিরাফ|পান্ডা|প্রজাপতি|প্রাণী|পশু|মোবাইল|ফোন|স্মার্টফোন|ল্যাপটপ|কম্পিউটার|ড্যাশবোর্ড|ওয়েবসাইট|ওয়েবসাইট|অ্যাপ|ক্যামেরা|গাড়ি|গাড়ি|বাইক|বাস|ট্রেন|বিমান|জাহাজ|রকেট|নৌকা|সাইকেল|বই|কলম|প্রোডাক্ট|পণ্য|বক্স|প্যাকেট|ছবি|দোকান|অফিস|বাড়ি|বাড়ি|ফ্ল্যাট|স্কুল|হাসপাতাল|খাবার|পিৎজা|বার্গার|কফি|চা|আম|আপেল|কলা|ফল|ফুল|গাছ|জঙ্গল|বন|সুন্দরবন|পাহাড়|পাহাড়|নদী|সাগর|সমুদ্র|সূর্য|চাঁদ|পৃথিবী|গ্রহ|আকাশ|আগুন|পানি|বৃষ্টি|বরফ|ঘড়ি|ঘড়ি|চশমা|জুতা|শার্ট|শাড়ি|শাড়ি|পাঞ্জাবি|স্ক্রিনশট|গ্রাফ|মাইক্রোফোন|স্টুডিও|রোবট|মানুষ|ছেলে|মেয়ে|মেয়ে|শিশু|ছাত্র|শিক্ষক|ডাক্তার|কৃষক|বিজ্ঞানী|রাজা|চেহারা|মস্তিষ্ক|হৃৎপিণ্ড)/i;

const LIST_SPLIT_CONNECTOR_REGEX = /^(?:ও|এবং|আর|আরো|তাছাড়া|তাছাড়া|যেমন|সাথে|with|and|or|plus|&)$/i;

function detectBrandOrProductWord(text: string): string | null {
  const match = (text || '').match(KNOWN_BRAND_OR_ITEM_REGEX);
  return match ? match[0].trim() : null;
}

function detectLargeVisualSubject(text: string): { word: string; isLarge: boolean; hint: string } | null {
  const clean = (text || '').trim();
  if (!clean) return null;
  const brand = detectBrandOrProductWord(clean);
  const visualMatch = clean.match(LARGE_VISUAL_SUBJECT_REGEX);
  const hit = visualMatch?.[0]?.trim() || brand;
  if (!hit) return null;
  const isLarge =
    Boolean(visualMatch) ||
    /iphone|samsung|tesla|toyota|honda|শাড়ি|শাড়ি|পাঞ্জাবি|আইফোন/i.test(hit);
  const hint = isLarge
    ? '800x800 px • Square shape • Aspect Ratio 1:1'
    : '100x100 px • Square shape • Aspect Ratio 1:1';
  return { word: hit, isLarge, hint };
}

const SYNC_STOPWORDS = new Set([
  'ও',
  'এবং',
  'আর',
  'আরো',
  'বা',
  'না',
  'হয়',
  'হয়',
  'হলো',
  'হল',
  'এই',
  'সেই',
  'একটা',
  'একটি',
  'যে',
  'কি',
  'কী',
  'যখন',
  'তখন',
  'the',
  'and',
  'or',
  'for',
  'with',
  'this',
  'that',
  'are',
  'was',
  'can',
]);

function normalizeSyncToken(raw: string): string {
  return (raw || '')
    .replace(/[।,!?'"()[\]{}:;.\-_]+/g, '')
    .trim()
    .toLowerCase();
}

function findWordTimestampInSlice(entityText: string, sceneWords: WordItem[], fallbackSec: number): number {
  const cleanTarget = normalizeSyncToken(entityText);
  if (!cleanTarget || sceneWords.length === 0) return fallbackSec;
  const firstTok = cleanTarget.split(/\s+/)[0] || cleanTarget;
  const found = sceneWords.find((w) => {
    const wt = normalizeSyncToken(w.word);
    return wt && (wt === firstTok || (firstTok.length >= 2 && (wt.includes(firstTok) || firstTok.includes(wt))));
  });
  return found && Number.isFinite(Number(found.start)) ? Number(found.start) : fallbackSec;
}

function tokensRootMatch(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1.0;
  const minLen = Math.min(a.length, b.length);
  if (minLen >= 3 && (a.includes(b) || b.includes(a))) {
    return 0.85;
  }
  if (minLen >= 3 && a.slice(0, 3) === b.slice(0, 3)) {
    return 0.65;
  }
  return 0;
}

function alignSlotRevealToSpokenWord(params: {
  label: string;
  customWord?: string;
  importantWords?: string[];
  rawReveal?: number;
  defaultReveal: number;
  sceneWords: WordItem[];
  allWords: WordItem[];
  sceneStart: number;
  sceneEnd: number;
  minStartSec?: number;
}): number {
  const {
    label,
    customWord,
    importantWords,
    rawReveal,
    defaultReveal,
    sceneWords,
    allWords,
    sceneStart,
    sceneEnd,
    minStartSec,
  } = params;

  const maxReveal = Math.max(sceneStart, sceneEnd - 0.08);
  const clampReveal = (val: number) =>
    Number(Math.max(sceneStart, Math.min(maxReveal, val)).toFixed(2));

  // Keep label tokens FIRST in natural spoken order so multi-word items trigger on their FIRST spoken word!
  const labelTokens: string[] = [];
  const pushOrdered = (dest: string[], text?: string) => {
    if (!text) return;
    for (const part of text.split(/\s+/)) {
      const tok = normalizeSyncToken(part);
      if (tok.length >= 1 && !SYNC_STOPWORDS.has(tok) && !dest.includes(tok)) {
        dest.push(tok);
      }
    }
  };
  pushOrdered(labelTokens, label);
  if (labelTokens.length === 0 && label) {
    for (const part of label.split(/\s+/)) {
      const tok = normalizeSyncToken(part);
      if (tok && !destIncludes(labelTokens, tok)) labelTokens.push(tok);
    }
  }

  function destIncludes(arr: string[], t: string) {
    return arr.includes(t);
  }

  const visualTokens: string[] = [];
  pushOrdered(visualTokens, customWord);
  if (Array.isArray(importantWords)) {
    for (const iw of importantWords) pushOrdered(visualTokens, iw);
  }

  const allTargets = Array.from(new Set([...labelTokens, ...visualTokens]));

  const nearbyWords = allWords.filter(
    (w) => (Number(w.end) || 0) >= sceneStart - 0.25 && (Number(w.start) || 0) <= sceneEnd + 0.15
  );
  const pool = nearbyWords.length > 0 ? nearbyWords : sceneWords;

  if (allTargets.length > 0 && pool.length > 0) {
    let bestStart: number | null = null;
    let bestScore = 0;
    const minGate = typeof minStartSec === 'number' && Number.isFinite(minStartSec) ? minStartSec : sceneStart;

    for (let idx = 0; idx < pool.length; idx++) {
      const wStart = Number(pool[idx].start);
      if (!Number.isFinite(wStart)) continue;
      const wTok = normalizeSyncToken(pool[idx].word);
      if (!wTok) continue;

      // Score a 1..3 word phrase window starting right at pool[idx]
      let windowScore = 0;
      let firstMatchedOffset = -1;
      const maxWin = Math.min(3, pool.length - idx);
      for (let off = 0; off < maxWin; off++) {
        const curTok = normalizeSyncToken(pool[idx + off].word);
        if (!curTok) continue;
        let tokBest = 0;
        if (off === 0 && labelTokens.length > 0) {
          tokBest = Math.max(tokBest, tokensRootMatch(curTok, labelTokens[0]) * 1.45);
        }
        for (const t of labelTokens) {
          tokBest = Math.max(tokBest, tokensRootMatch(curTok, t));
        }
        for (const v of visualTokens) {
          tokBest = Math.max(tokBest, tokensRootMatch(curTok, v) * 1.1);
        }
        if (tokBest > 0) {
          if (firstMatchedOffset < 0) firstMatchedOffset = off;
          windowScore += tokBest;
        }
      }

      if (windowScore <= 0) continue;

      if (wStart >= minGate - 0.04) {
        windowScore += 0.65;
      } else {
        windowScore -= 0.55;
      }

      if (windowScore > bestScore) {
        bestScore = windowScore;
        bestStart = Number(pool[idx + Math.max(0, firstMatchedOffset)].start);
      }
    }

    if (bestStart !== null && bestScore >= 0.55) {
      return clampReveal(bestStart);
    }
  }

  if (typeof rawReveal === 'number' && Number.isFinite(rawReveal)) {
    return clampReveal(rawReveal);
  }
  return clampReveal(defaultReveal);
}

function extractEnumeratedParts(rawText: string): string[] {
  const clean = (rawText || '').replace(/[\r\n।]+/g, ' ').trim();
  if (!clean) return [];
  // Split on commas or Bengali/English enumeration conjunctions
  const hasCommaOrConj =
    /,/.test(clean) ||
    /\s+(?:ও|এবং|আর|and|&)\s+/i.test(clean);
  if (!hasCommaOrConj) return [];

  const chunks = clean
    .split(/\s*,\s*|\s+(?:ও|এবং|আর|and|&)\s+/i)
    .map((part) =>
      part
        .trim()
        .replace(/^(?:যেমন|যেমনঃ|ধরো|ধরুন|তারপর|আবার|like|such as)\s+/i, '')
        .replace(/^(?:ও|এবং|আর|and|&)\s+/i, '')
        .replace(/\s+(?:ও|এবং|আর|আছে|হলো|হল|থাকে|দেখা যায়|দেখা যায়)$/i, '')
        .trim()
    )
    .filter((p) => p.length > 0 && !LIST_SPLIT_CONNECTOR_REGEX.test(p));

  // Only split when we get 2..6 crisp individual entity/point chunks (avg <= 3 words each)
  if (chunks.length >= 2 && chunks.length <= 6 && chunks.every((c) => c.split(/\s+/).length <= 4)) {
    return chunks;
  }
  return [];
}

const ASTONISHING_WORD_REGEX =
  /(?:\d|[০-৯]|[%×৳$])|\b(free|secret|best|top|must|warning|mistake|success|money|profit|growth|hack|bonus|offer|viral|master|ai|pro|vip|smart|double|triple|instant)\b|(?:ফ্রি|বিনামূল্যে|লাখ|কোটি|হাজার|সাবধান|ভুল|সঠিক|রহস্য|গোপন|জাদু|ম্যাজিক|শক্তিশালী|সেরা|টপ|প্রথম|জরুরি|অবিশ্বাস্য|আসল|নকল|লাভ|প্রফিট|গ্রোথ|সফল|হ্যাক|বোনাস|অফার|সীমিত|চমক|গ্যারান্টি|এআই|স্মার্ট|গুরুত্বপূর্ণ|সহজ|দ্রুত)/i;

function extractImportantWords(text: string, aiProvided?: unknown): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const add = (w: string) => {
    const clean = (w || '').replace(/[।,!?'"()[\]{}]+$/g, '').trim();
    if (!clean || clean.length < 2) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  };

  if (Array.isArray(aiProvided)) {
    for (const item of aiProvided) {
      if (typeof item === 'string') add(item);
    }
  }

  for (const token of (text || '').split(/\s+/)) {
    if (ASTONISHING_WORD_REGEX.test(token)) {
      add(token);
    }
  }

  return result.slice(0, 4);
}

const GENERIC_INVENTED_TEXT_REGEX =
  /^(?:মূল ধারণা ও বিশ্লেষণ|ভিজ্যুয়াল এক্সপ্লেনার|মূল বিষয়বস্তু|মূল ফলাফল|মূল গ্রোথ \/ প্রভাব|উন্নত সমাধান|গুরুত্বপূর্ণ পয়েন্ট|পয়েন্ট \d+|টিপস \d+|ধাপ \d+|step \d+|point \d+|tips? \d+|introduction|summary|overview|impact metric|key takeaway|before|after)$/i;

function normalizeScriptPhraseForMatch(raw: string): string {
  return (raw || '')
    .replace(/[।,!?'"()[\]{}:;–—•·\-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function extractSpokenPercentFromWords(sceneWords: WordItem[]): number | null {
  const joined = sceneWords.map((w) => w.word).join(' ');
  const ascii = joined.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
  const pctMatch = ascii.match(/\b(\d{1,3})\s*(?:%|percent|শতাংশ|পার্সেন্ট)\b/i);
  if (pctMatch) {
    const val = Number(pctMatch[1]);
    if (val >= 1 && val <= 100) return val;
  }
  return null;
}

function enforceStrictScriptText(params: {
  candidate?: string;
  sceneWords: WordItem[];
  allWords: WordItem[];
  isOptional?: boolean;
  maxChars?: number;
  maxFallbackWords?: number;
  avoidText?: string;
}): string {
  const {
    candidate,
    sceneWords,
    allWords,
    isOptional = false,
    maxChars = 160,
    maxFallbackWords = 4,
    avoidText = '',
  } = params;

  const cleanCand = String(candidate || '').replace(/[\r\n]+/g, ' ').trim().slice(0, maxChars);
  const avoidNorm = normalizeScriptPhraseForMatch(avoidText);
  const wordPool = sceneWords.length > 0 ? sceneWords : allWords;

  const buildFallbackSlice = (): string => {
    if (isOptional || wordPool.length === 0) return '';
    return wordPool
      .slice(0, maxFallbackWords)
      .map((w) => w.word)
      .join(' ')
      .trim()
      .slice(0, maxChars);
  };

  if (!cleanCand || GENERIC_INVENTED_TEXT_REGEX.test(cleanCand)) {
    return buildFallbackSlice();
  }

  const candNorm = normalizeScriptPhraseForMatch(cleanCand);
  if (!candNorm || (avoidNorm && candNorm === avoidNorm)) {
    return buildFallbackSlice();
  }

  const sceneNorm = normalizeScriptPhraseForMatch(sceneWords.map((w) => w.word).join(' '));
  const fullNorm = normalizeScriptPhraseForMatch(allWords.map((w) => w.word).join(' '));

  if (sceneNorm.includes(candNorm) || fullNorm.includes(candNorm)) {
    return cleanCand;
  }

  const candTokens = candNorm.split(/\s+/).filter(Boolean);
  if (candTokens.length === 0) return buildFallbackSlice();

  const poolTokens = allWords.map((w) => normalizeSyncToken(w.word)).filter(Boolean);
  const sceneTokens = sceneWords.map((w) => normalizeSyncToken(w.word)).filter(Boolean);

  const tokenMatchesPool = (tok: string): boolean => {
    if (!tok) return false;
    for (const st of sceneTokens) {
      if (st === tok || tokensRootMatch(tok, st) >= 0.85) return true;
    }
    for (const pt of poolTokens) {
      if (pt === tok || tokensRootMatch(tok, pt) >= 0.85) return true;
    }
    return false;
  };

  let matchedCount = 0;
  for (const t of candTokens) {
    if (tokenMatchesPool(t)) matchedCount++;
  }

  if (matchedCount === candTokens.length) {
    return cleanCand;
  }

  if (isOptional) {
    return '';
  }

  const matchedIndices: number[] = [];
  wordPool.forEach((w, idx) => {
    const wt = normalizeSyncToken(w.word);
    if (!wt) return;
    if (candTokens.some((ct) => wt === ct || tokensRootMatch(ct, wt) >= 0.85)) {
      matchedIndices.push(idx);
    }
  });

  if (matchedIndices.length > 0) {
    const startIdx = matchedIndices[0];
    const endIdx = Math.min(
      wordPool.length,
      Math.max(startIdx + 1, Math.min(startIdx + maxFallbackWords, matchedIndices[matchedIndices.length - 1] + 1))
    );
    const extracted = wordPool
      .slice(startIdx, endIdx)
      .map((w) => w.word)
      .join(' ')
      .trim()
      .slice(0, maxChars);
    if (extracted && (!avoidNorm || normalizeScriptPhraseForMatch(extracted) !== avoidNorm)) {
      return extracted;
    }
  }

  return buildFallbackSlice();
}

function getTemplateVisibleSlotBounds(tpl: MotionExplainerTemplate): { min: number; max: number } {
  switch (tpl) {
    case 'quote_card':
      return { min: 1, max: 1 };
    case 'comparison':
    case 'before_after':
    case 'versus_battle':
      return { min: 2, max: 2 };
    case 'qa_callout':
    case 'stat_highlight':
    case 'donut_gauge':
    case 'progress_meter':
      return { min: 1, max: 2 };
    case 'headline':
    case 'image_showcase':
      return { min: 0, max: 3 };
    case 'cycle_loop':
      return { min: 3, max: 4 };
    case 'mind_map':
    case 'pyramid':
    case 'funnel':
    case 'hub_spoke':
    case 'matrix_2x2':
    case 'flowchart':
    case 'formula':
      return { min: 2, max: 4 };
    case 'numbered_list':
    case 'timeline':
    case 'progressive_stepper':
    default:
      return { min: 1, max: 6 };
  }
}

function splitGroupIntoBeats(wordsSlice: WordItem[], groupSize = 3): WordItem[][] {
  if (wordsSlice.length === 0) return [];
  if (wordsSlice.length <= groupSize + 1) return [wordsSlice];
  const groups: WordItem[][] = [];
  for (let i = 0; i < wordsSlice.length; i += groupSize) {
    groups.push(wordsSlice.slice(i, i + groupSize));
  }
  // Avoid orphaned 1-word final beat by merging into previous beat
  if (groups.length >= 2 && groups[groups.length - 1].length === 1) {
    const tail = groups.pop()!;
    groups[groups.length - 1].push(...tail);
  }
  return groups;
}

function findTokenOverlapScore(slice: WordItem[], slot: MotionExplainerSlot): number {
  const slotTokens = `${slot.label || ''} ${slot.customWord || ''} ${(slot.importantWords || []).join(' ')}`
    .split(/\s+/)
    .map(normalizeSyncToken)
    .filter(Boolean);
  if (slotTokens.length === 0) return 0;
  let hits = 0;
  for (const w of slice) {
    const wt = normalizeSyncToken(w.word);
    if (!wt) continue;
    for (const st of slotTokens) {
      if (wt === st || tokensRootMatch(wt, st) >= 0.75) {
        hits++;
        break;
      }
    }
  }
  return hits;
}

function reconcilePlanScenesWithTranscript(
  inputScenes: MotionExplainerScene[],
  cleanWords: WordItem[],
  director: MotionExplainerAutoDirectorConfig,
  totalDur: number
): MotionExplainerScene[] {
  if (cleanWords.length === 0 || inputScenes.length === 0) return inputScenes;

  // 1. Ensure contiguous time boundaries spanning [0, totalDur]
  const working: MotionExplainerScene[] = inputScenes.map((sc) => ({
    ...sc,
    slots: Array.isArray(sc.slots) ? sc.slots.map((sl) => ({ ...sl })) : [],
  }));
  working[0].start = 0;
  for (let i = 0; i < working.length - 1; i++) {
    const minNext = working[i].start + 0.4;
    if (working[i + 1].start < minNext) {
      working[i + 1].start = Number(minNext.toFixed(2));
    }
    working[i].end = Number(working[i + 1].start.toFixed(2));
  }
  working[working.length - 1].end = Number(
    Math.max(working[working.length - 1].start + 0.45, totalDur).toFixed(2)
  );

  // 2. Assign every word to a single scene chronologically so ZERO words drop or duplicate
  const assignWordsToScenes = (scenesList: MotionExplainerScene[]): WordItem[][] => {
    const buckets: WordItem[][] = scenesList.map(() => []);
    let sIdx = 0;
    for (const w of cleanWords) {
      const wMid = ((Number(w.start) || 0) + (Number(w.end) || Number(w.start) || 0)) / 2;
      while (sIdx < scenesList.length - 1 && wMid >= scenesList[sIdx].end - 0.01) {
        sIdx++;
      }
      buckets[sIdx].push(w);
    }
    return buckets;
  };

  let buckets = assignWordsToScenes(working);

  // Split any overly dense scene (> 22 words on multi-slot or > 14 words on 2-slot) so all words fit clearly
  const expandedScenes: MotionExplainerScene[] = [];
  const multiCycle: MotionExplainerTemplate[] = [
    'progressive_stepper',
    'flowchart',
    'timeline',
    'mind_map',
    'matrix_2x2',
    'numbered_list',
  ];
  for (let i = 0; i < working.length; i++) {
    const sc = working[i];
    const scWords = buckets[i];
    if (scWords.length === 0) {
      // Absorb empty trailing/middle scene bounds into neighbor instead of rendering blank text
      if (expandedScenes.length > 0) {
        expandedScenes[expandedScenes.length - 1].end = sc.end;
      } else if (i + 1 < working.length) {
        working[i + 1].start = sc.start;
      }
      continue;
    }

    const bounds = getTemplateVisibleSlotBounds(sc.template);
    const hasCodedHtml = Boolean(sc.codedSceneHtml && sc.codedSceneHtml.trim().length > 20);
    const maxComfortWords =
      sc.sceneKind === 'kinetic_caption' ? 18 : hasCodedHtml ? 30 : bounds.max <= 2 ? 15 : 24;

    if (scWords.length > maxComfortWords) {
      const chunksCount = Math.ceil(scWords.length / (sc.sceneKind === 'kinetic_caption' ? 12 : 16));
      const perPart = Math.ceil(scWords.length / chunksCount);
      for (let p = 0; p < chunksCount; p++) {
        const partWords = scWords.slice(p * perPart, (p + 1) * perPart);
        if (partWords.length === 0) continue;
        const pStart = p === 0 ? sc.start : Number(partWords[0].start.toFixed(2));
        const pEnd =
          p === chunksCount - 1
            ? sc.end
            : Number(
                Math.max(
                  pStart + 0.6,
                  Number(scWords[(p + 1) * perPart]?.start ?? partWords[partWords.length - 1].end)
                ).toFixed(2)
              );
        const prevTpl = expandedScenes.length > 0 ? expandedScenes[expandedScenes.length - 1].template : sc.template;
        let nextTpl = sc.template;
        if (p > 0 && nextTpl === prevTpl) {
          nextTpl = multiCycle[(i + p) % multiCycle.length];
        }
        expandedScenes.push({
          ...sc,
          id: `${sc.id}_p${p + 1}`,
          template: nextTpl,
          start: pStart,
          end: pEnd,
          codedSceneHtml: p === 0 ? sc.codedSceneHtml : undefined,
          codedRenderMode: p === 0 && sc.codedSceneHtml ? 'html_svg' : 'template',
          slots: p === 0 ? sc.slots : sc.slots.map((sl) => ({ ...sl })),
        });
      }
    } else {
      expandedScenes.push(sc);
    }
  }

  if (expandedScenes.length === 0) return working;

  // Re-close seams cleanly after any split/merge
  expandedScenes[0].start = 0;
  for (let i = 0; i < expandedScenes.length - 1; i++) {
    expandedScenes[i + 1].start = Number(
      Math.max(expandedScenes[i].start + 0.4, expandedScenes[i + 1].start).toFixed(2)
    );
    expandedScenes[i].end = expandedScenes[i + 1].start;
  }
  expandedScenes[expandedScenes.length - 1].end = Number(
    Math.max(expandedScenes[expandedScenes.length - 1].start + 0.45, totalDur).toFixed(2)
  );

  buckets = assignWordsToScenes(expandedScenes);

  // 3. Reconcile every scene so 100% of its spoken words appear verbatim in exact spoken sequence
  for (let sIdx = 0; sIdx < expandedScenes.length; sIdx++) {
    const sc = expandedScenes[sIdx];
    const scWords = buckets[sIdx];
    if (!scWords || scWords.length === 0) continue;

    // Never keep invented or duplicated subtitle / statLabel
    sc.subtitle = undefined;
    sc.statLabel = undefined;

    if (sc.sceneKind === 'kinetic_caption') {
      const groups = splitGroupIntoBeats(scWords, 3);
      sc.title = scWords
        .slice(0, Math.min(4, scWords.length))
        .map((w) => w.word)
        .join(' ')
        .trim();
      sc.importantWords = extractImportantWords(scWords.map((w) => w.word).join(' '));
      sc.slots = groups.map((grp, gIdx) => {
        const lbl = grp.map((w) => w.word).join(' ').trim();
        const imp = extractImportantWords(lbl);
        return {
          id: `kbeat_${sIdx}_${gIdx}`,
          label: lbl,
          iconId: 'svg_sparkle_burst',
          importantWords: imp,
          isImportant: imp.length > 0 || gIdx === 0,
          revealAtSec: Number(Math.max(sc.start, Number(grp[0]?.start) || sc.start).toFixed(2)),
        };
      });
      continue;
    }

    // Explainer scene: ensure template bounds fit word count
    const oldSlots = sc.slots;
    if (
      (sc.template === 'stat_highlight' ||
        sc.template === 'donut_gauge' ||
        sc.template === 'progress_meter') &&
      extractSpokenPercentFromWords(scWords) === null
    ) {
      sc.template = scWords.length >= 6 ? 'numbered_list' : 'headline';
      sc.statPercent = undefined;
    }

    let bounds = getTemplateVisibleSlotBounds(sc.template);
    if (scWords.length <= 2) {
      sc.template = 'headline';
      bounds = getTemplateVisibleSlotBounds('headline');
    } else if (scWords.length - 1 < bounds.min) {
      sc.template = scWords.length >= 4 ? 'comparison' : 'headline';
      bounds = getTemplateVisibleSlotBounds(sc.template);
    }

    // Determine exact leading words for scene title
    const minRemainingForMinSlots = Math.min(scWords.length - 1, bounds.min);
    const maxTitleAllowed = Math.max(1, scWords.length - minRemainingForMinSlots);
    let desiredTitleCount = Math.min(4, Math.max(2, Math.round(scWords.length * 0.28)));
    if (sc.template === 'quote_card' || sc.template === 'headline') {
      desiredTitleCount = Math.min(6, Math.max(2, Math.ceil(scWords.length * 0.45)));
    }
    const existingTitleTokens = normalizeScriptPhraseForMatch(sc.title).split(/\s+/).filter(Boolean);
    if (existingTitleTokens.length >= 2 && existingTitleTokens.length <= 5) {
      // If existing title matches the opening tokens of scWords cleanly, honor its exact word count
      let prefixMatched = true;
      for (let t = 0; t < Math.min(existingTitleTokens.length, scWords.length); t++) {
        const wt = normalizeSyncToken(scWords[t].word);
        const ct = normalizeSyncToken(existingTitleTokens[t]);
        if (!wt || !ct || (wt !== ct && tokensRootMatch(wt, ct) < 0.85)) {
          prefixMatched = false;
          break;
        }
      }
      if (prefixMatched) {
        desiredTitleCount = existingTitleTokens.length;
      }
    }
    const titleCount = Math.max(1, Math.min(maxTitleAllowed, desiredTitleCount));
    const titleSlice = scWords.slice(0, titleCount);
    sc.title = titleSlice.map((w) => w.word).join(' ').trim();
    sc.importantWords = extractImportantWords(sc.title, sc.importantWords);

    const remWords = scWords.slice(titleCount);
    if (remWords.length === 0) {
      sc.slots = [];
      continue;
    }

    // Choose target visible slot count K within template bounds
    const desiredFromRem =
      oldSlots.length > 0
        ? oldSlots.length
        : Math.max(bounds.min, Math.ceil(remWords.length / 3));
    const targetK = Math.max(
      bounds.min,
      Math.min(bounds.max, remWords.length, desiredFromRem)
    );

    // Partition remWords sequentially into targetK non-empty chunks, honoring LLM anchors when aligned
    const boundaries: number[] = [0];
    for (let s = 1; s < targetK; s++) {
      const prevB = boundaries[s - 1];
      const minB = prevB + 1;
      const maxB = remWords.length - (targetK - s);
      const evenB = Math.round((s * remWords.length) / targetK);
      let chosenB = Math.max(minB, Math.min(maxB, evenB));

      const anchorSlot = oldSlots[s];
      if (anchorSlot?.label) {
        const leadTok = normalizeSyncToken(anchorSlot.label.split(/\s+/)[0] || '');
        if (leadTok) {
          let bestAnchorIdx = -1;
          let bestDist = Infinity;
          for (let wi = minB; wi <= maxB; wi++) {
            const wt = normalizeSyncToken(remWords[wi].word);
            if (wt && (wt === leadTok || tokensRootMatch(wt, leadTok) >= 0.85)) {
              const dist = Math.abs(wi - evenB);
              if (dist < bestDist) {
                bestDist = dist;
                bestAnchorIdx = wi;
              }
            }
          }
          if (bestAnchorIdx >= minB && bestAnchorIdx <= maxB) {
            chosenB = bestAnchorIdx;
          }
        }
      }
      boundaries.push(chosenB);
    }
    boundaries.push(remWords.length);

    const usedOldSlotIndices = new Set<number>();
    const newSlots: MotionExplainerSlot[] = [];

    for (let s = 0; s < targetK; s++) {
      const slice = remWords.slice(boundaries[s], boundaries[s + 1]);
      if (slice.length === 0) continue;
      const label = slice.map((w) => w.word).join(' ').trim();

      // Match best unused LLM slot so custom icons, visualSubjectEn & keywords follow their spoken words
      let bestOldIdx = -1;
      let bestOverlap = -1;
      for (let oi = 0; oi < oldSlots.length; oi++) {
        if (usedOldSlotIndices.has(oi)) continue;
        const scOv = findTokenOverlapScore(slice, oldSlots[oi]);
        if (scOv > bestOverlap) {
          bestOverlap = scOv;
          bestOldIdx = oi;
        }
      }
      if (bestOldIdx < 0 && s < oldSlots.length && !usedOldSlotIndices.has(s)) {
        bestOldIdx = s;
      }
      if (bestOldIdx >= 0) usedOldSlotIndices.add(bestOldIdx);
      const matchedOld = bestOldIdx >= 0 ? oldSlots[bestOldIdx] : undefined;

      const visualHit = detectLargeVisualSubject(label);
      const detectedSubject =
        visualHit?.word ||
        detectBrandOrProductWord(label) ||
        matchedOld?.customWord;
      const iconId = matchedOld?.iconId
        ? sanitizeExplainerIconId(matchedOld.iconId)
        : sanitizeExplainerIconId(
            sc.template === 'numbered_list'
              ? `svg_step_pill_${Math.min(20, s + 1)}`
              : findFallbackIconId(label, sIdx * 7 + s)
          );
      const isShowcasePrimary = sc.template === 'image_showcase' && s === 0;
      const needsCustomPng =
        Boolean(matchedOld?.needsCustomPng) || Boolean(detectedSubject) || isShowcasePrimary;
      const recommendedMediaSize: 'icon' | 'large' | undefined =
        matchedOld?.recommendedMediaSize === 'large' || isShowcasePrimary || visualHit?.isLarge
          ? 'large'
          : needsCustomPng
          ? 'icon'
          : undefined;
      const slotImp = extractImportantWords(label, matchedOld?.importantWords);

      // Exact spoken word start timestamp — zero stagger delay!
      const rawWordStart = Number(slice[0]?.start);
      const revealAtSec = Number(
        Math.max(
          sc.start,
          Math.min(sc.end - 0.08, Number.isFinite(rawWordStart) ? rawWordStart : sc.start)
        ).toFixed(2)
      );

      newSlots.push({
        id: matchedOld?.id || `exp_s${sIdx}_${s}`,
        label,
        sublabel: undefined,
        operatorAfter: matchedOld?.operatorAfter,
        iconId,
        needsCustomPng,
        recommendedMediaSize,
        customWord: needsCustomPng ? detectedSubject || label.split(' ')[0] : undefined,
        visualSubjectEn: matchedOld?.visualSubjectEn,
        customPngHint: needsCustomPng
          ? matchedOld?.customPngHint ||
            visualHit?.hint ||
            (recommendedMediaSize === 'large'
              ? '800x800 px • Square shape • Aspect Ratio 1:1'
              : '100x100 px • Square shape • Aspect Ratio 1:1')
          : undefined,
        fontFamily: matchedOld?.fontFamily || (slotImp.length > 0 || targetK >= 2 ? pickContrastingSlotFont(sc.fontFamily || 'Anek Bangla', s) : undefined),
        englishFontFamily: matchedOld?.englishFontFamily,
        textColor: matchedOld?.textColor,
        accentColor: matchedOld?.accentColor,
        fontSizeScale: matchedOld?.fontSizeScale ?? (slotImp.length > 0 ? 1.16 : s % 2 === 1 ? 0.94 : 1.02),
        enterAnim: matchedOld?.enterAnim,
        iconMotion: matchedOld?.iconMotion,
        importantWords: slotImp,
        isImportant: Boolean(matchedOld?.isImportant) || slotImp.length > 0,
        revealAtSec,
      });
    }

    sc.slots = newSlots;
    // Update layout3d cleanly for any adjusted template
    if (typeof sc.layout3d !== 'boolean') {
      sc.layout3d = inferContextualLayout3d({
        sceneKind: sc.sceneKind,
        template: sc.template,
        slots: newSlots,
      });
    }
    if (director.lockStaticPresenter) {
      sc.shotMode = 'presenter_full';
      sc.presenterAnim = 'none';
    }
  }

  return expandedScenes;
}

interface ExplainerPlanNormalizeOptions {
  isRegenerate?: boolean;
  variationSeed?: number;
  previousPlan?: PreviousExplainerPlanHint;
  generationSource?: 'llm' | 'fallback';
  modelUsed?: string;
}

const REGEN_THEME_ROTATION: MotionExplainerTheme[] = [
  'claude_cream',
  'obsidian_neon',
  'glass_dark',
  'transparent',
];

function pickRotatedTheme(
  rawTheme: unknown,
  seed: number,
  isRegenerate?: boolean,
  previousTheme?: MotionExplainerTheme
): MotionExplainerTheme {
  const cand = String(rawTheme || '').trim() as MotionExplainerTheme;
  if (ALLOWED_THEMES.includes(cand) && (!isRegenerate || !previousTheme || cand !== previousTheme)) {
    return cand;
  }
  if (!isRegenerate) {
    return ALLOWED_THEMES.includes(cand) ? cand : 'glass_dark';
  }
  const baseIdx = Math.abs(seed) % REGEN_THEME_ROTATION.length;
  for (let i = 0; i < REGEN_THEME_ROTATION.length; i++) {
    const pick = REGEN_THEME_ROTATION[(baseIdx + i) % REGEN_THEME_ROTATION.length];
    if (pick !== previousTheme) return pick;
  }
  return 'claude_cream';
}

function buildFallbackExplainerPlan(
  words: WordItem[],
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:5',
  totalDur: number,
  director: MotionExplainerAutoDirectorConfig,
  options?: ExplainerPlanNormalizeOptions
): MotionExplainerPlan {
  const cleanWords = words.filter((w) => (w.word || '').trim().length > 0);
  const regenSeed = Math.abs(
    Math.floor(typeof options?.variationSeed === 'number' ? options.variationSeed : Date.now())
  );
  const isRegen = Boolean(options?.isRegenerate);
  const prevPlan = options?.previousPlan;
  const fallbackTheme = pickRotatedTheme(undefined, regenSeed, isRegen, prevPlan?.recommendedTheme);
  let fallbackRecFont =
    CONTRAST_FONT_CYCLE[(isRegen ? (regenSeed % CONTRAST_FONT_CYCLE.length) : 2)];
  if (isRegen && prevPlan?.recommendedFont === fallbackRecFont) {
    fallbackRecFont =
      CONTRAST_FONT_CYCLE[(CONTRAST_FONT_CYCLE.indexOf(fallbackRecFont) + 1) % CONTRAST_FONT_CYCLE.length];
  }

  if (cleanWords.length === 0) {
    return {
      aspectRatio,
      themeName: 'Motion Explainer',
      summary: '',
      recommendedFont: fallbackRecFont,
      recommendedTheme: fallbackTheme,
      generationSource: 'fallback',
      modelUsed: options?.modelUsed,
      generatedAt: Date.now(),
      scenes: [],
    };
  }

  const scenes: MotionExplainerScene[] = [];
  const baseTarget = isRegen ? 2.8 + (regenSeed % 3) * 0.45 : 3.8;
  const targetSceneSec = Math.max(2.4, Math.min(4.8, totalDur / Math.max(1, Math.round(totalDur / baseTarget))));
  let cursor = 0;
  let sceneIdx = 0;

  while (cursor < cleanWords.length) {
    const sceneStart = Math.max(0, Number(cleanWords[cursor].start) || 0);
    let endCursor = cursor;
    while (
      endCursor + 1 < cleanWords.length &&
      (Number(cleanWords[endCursor].end) || sceneStart) - sceneStart < targetSceneSec &&
      endCursor - cursor < 16
    ) {
      endCursor++;
    }
    const chunk = cleanWords.slice(cursor, endCursor + 1);
    const sceneEnd = Math.min(
      totalDur,
      Math.max(sceneStart + 1.4, Number(chunk[chunk.length - 1]?.end) || sceneStart + 2.5)
    );
    const textChunk = chunk.map((w) => w.word).join(' ').trim();
    const isQuestion = /[?？]|কেন|কিভাবে|কীভাবে|কী/i.test(textChunk);
    const spokenPercent = extractSpokenPercentFromWords(chunk);
    const hasNumbers = spokenPercent !== null;

    const chunkVisualHit = detectLargeVisualSubject(textChunk);
    const enumeratedEntities = extractEnumeratedParts(textChunk);
    const multiSlotCycle: MotionExplainerTemplate[] = [
      'progressive_stepper',
      'mind_map',
      'pyramid',
      'cycle_loop',
      'funnel',
      'versus_battle',
      'hub_spoke',
      'matrix_2x2',
      'before_after',
      'timeline',
      'flowchart',
      'comparison',
      'numbered_list',
    ];
    const templateOffset = isRegen ? (regenSeed % multiSlotCycle.length) : 0;
    const prevSameTpl = prevPlan?.scenes?.[sceneIdx]?.template;
    let template: MotionExplainerTemplate =
      enumeratedEntities.length >= 2
        ? enumeratedEntities.length === 4
          ? (isRegen && prevSameTpl === 'matrix_2x2' ? 'timeline' : 'matrix_2x2')
          : (isRegen && prevSameTpl === 'numbered_list' ? 'hub_spoke' : 'numbered_list')
        : isQuestion
        ? (isRegen && prevSameTpl === 'qa_callout' ? 'before_after' : 'qa_callout')
        : chunkVisualHit?.isLarge && !hasNumbers
        ? (isRegen && prevSameTpl === 'image_showcase' ? 'qa_callout' : 'image_showcase')
        : sceneIdx === 0 && !isRegen
        ? 'headline'
        : hasNumbers && sceneIdx % 2 === 1
        ? sceneIdx % 4 === 1
          ? 'donut_gauge'
          : 'stat_highlight'
        : multiSlotCycle[(sceneIdx + templateOffset) % multiSlotCycle.length];
    if (isRegen && prevSameTpl && template === prevSameTpl) {
      template = multiSlotCycle[(multiSlotCycle.indexOf(template) + 1 + regenSeed) % multiSlotCycle.length];
    }

    // Title strictly takes the first 2-4 words directly from the speaker's chunk
    const titleLen = Math.min(4, Math.max(2, Math.floor(chunk.length / 3)));
    const titleWords = chunk.slice(0, titleLen);
    const titleText = titleWords.map((w) => w.word).join(' ').trim();
    const remainingWords = chunk.slice(titleLen);
    const slotPool = remainingWords.length > 0 ? remainingWords : chunk;

    const slots: MotionExplainerSlot[] = [];
    let prevFallbackRevealSec = sceneStart;
    if (enumeratedEntities.length >= 2) {
      enumeratedEntities.slice(0, 6).forEach((entityLabel, s) => {
        const visualHit = detectLargeVisualSubject(entityLabel);
        const fallbackIcon =
          template === 'numbered_list'
            ? `svg_step_pill_${Math.min(20, s + 1)}`
            : findFallbackIconId(entityLabel, sceneIdx + s);
        const revSec = alignSlotRevealToSpokenWord({
          label: entityLabel,
          customWord: visualHit?.word || entityLabel.split(' ')[0],
          importantWords: [entityLabel],
          defaultReveal:
            sceneStart + s * Math.min(0.45, (sceneEnd - sceneStart) / Math.max(2, enumeratedEntities.length)),
          sceneWords: chunk,
          allWords: cleanWords,
          sceneStart,
          sceneEnd,
          minStartSec: prevFallbackRevealSec,
        });
        prevFallbackRevealSec = Math.max(prevFallbackRevealSec, revSec + 0.05);
        slots.push({
          id: `exp_s${sceneIdx}_${s}`,
          label: entityLabel,
          iconId: sanitizeExplainerIconId(fallbackIcon),
          needsCustomPng: true,
          recommendedMediaSize: visualHit?.isLarge ? 'large' : 'icon',
          customWord: visualHit?.word || entityLabel.split(' ')[0],
          customPngHint: visualHit?.hint || '100x100 px • Square shape • Aspect Ratio 1:1',
          importantWords: [entityLabel],
          isImportant: true,
          revealAtSec: revSec,
        });
      });
    } else {
      const subCount =
        template === 'headline' || template === 'image_showcase'
          ? 1
          : template === 'before_after'
          ? 2
          : Math.min(4, Math.max(2, Math.floor(slotPool.length / 3)));
      const wordsPerSlot = Math.max(1, Math.ceil(slotPool.length / Math.max(1, subCount)));

      for (let s = 0; s < subCount; s++) {
        const part = slotPool.slice(s * wordsPerSlot, (s + 1) * wordsPerSlot);
        if (part.length === 0) continue;
        // Strictly actual words spoken in this part — no invented filler!
        const label = part.map((p) => p.word).join(' ').trim();
        if (!label) continue;
        const visualHit = detectLargeVisualSubject(`${label} ${template === 'image_showcase' ? textChunk : ''}`);
        const fallbackIcon =
          template === 'numbered_list'
            ? `svg_step_pill_${Math.min(20, s + 1)}`
            : findFallbackIconId(label, sceneIdx + s);

        const slotImp = extractImportantWords(label);
        const isLargeShowcase = template === 'image_showcase' || Boolean(visualHit?.isLarge);
        const needsCustom = Boolean(visualHit) || template === 'image_showcase';
        const customWord = visualHit?.word || (template === 'image_showcase' ? label.split(' ')[0] : undefined);
        const snappedReveal = alignSlotRevealToSpokenWord({
          label,
          customWord,
          importantWords: slotImp,
          rawReveal: Number(part[0]?.start),
          defaultReveal: Number(part[0]?.start ?? sceneStart),
          sceneWords: chunk,
          allWords: cleanWords,
          sceneStart,
          sceneEnd,
          minStartSec: prevFallbackRevealSec,
        });
        prevFallbackRevealSec = Math.max(prevFallbackRevealSec, snappedReveal + 0.02);
        slots.push({
          id: `exp_s${sceneIdx}_${s}`,
          label,
          iconId: sanitizeExplainerIconId(fallbackIcon),
          needsCustomPng: needsCustom,
          recommendedMediaSize: isLargeShowcase ? 'large' : needsCustom ? 'icon' : undefined,
          customWord,
          customPngHint:
            visualHit?.hint ||
            (template === 'image_showcase' || isLargeShowcase
              ? '800x800 px • Square shape • Aspect Ratio 1:1'
              : '100x100 px • Square shape • Aspect Ratio 1:1'),
          importantWords: slotImp,
          isImportant: slotImp.length > 0 || (subCount >= 2 && s === subCount - 1),
          revealAtSec: snappedReveal,
        });
      }
    }

    if (slots.length === 0) {
      slots.push({
        id: `exp_s${sceneIdx}_0`,
        label: titleText,
        iconId: sanitizeExplainerIconId(findFallbackIconId(titleText, sceneIdx)),
        importantWords: extractImportantWords(titleText),
        isImportant: true,
        revealAtSec: Number(sceneStart.toFixed(2)),
      });
    }

    const prevScene = scenes.length > 0 ? scenes[scenes.length - 1] : null;
    const prevGenScene = isRegen ? prevPlan?.scenes?.[sceneIdx] : undefined;
    const seedOffset = isRegen ? ((regenSeed + sceneIdx * 3) % 11) + 1 : sceneIdx % 3;
    const isSelectiveMix = Boolean(director.selectiveMixMode);
    const shouldBeKineticCaption =
      isSelectiveMix &&
      !isQuestion &&
      !hasNumbers &&
      (sceneIdx === 0 || sceneIdx % 2 === 0 || chunk.length <= 7);
    const sceneKind: MotionExplainerSceneKind = shouldBeKineticCaption
      ? 'kinetic_caption'
      : 'explainer';

    const fallbackHasLarge =
      template === 'image_showcase' ||
      slots.some((sl) => sl.recommendedMediaSize === 'large');
    let rawShot = director.lockStaticPresenter
      ? 'presenter_full'
      : pickSmartShotMode(
          undefined,
          template,
          slots.length,
          sceneIdx,
          prevScene?.shotMode || null,
          director,
          seedOffset,
          fallbackHasLarge
        );
    if (isRegen && !director.lockStaticPresenter && director.enabled && prevGenScene?.shotMode && rawShot === prevGenScene.shotMode) {
      rawShot = pickSmartShotMode(
        undefined,
        template,
        slots.length,
        sceneIdx + 2,
        rawShot,
        director,
        seedOffset + 2,
        fallbackHasLarge
      );
    }
    const shotMode: MotionExplainerShotMode = director.lockStaticPresenter
      ? 'presenter_full'
      : sceneKind === 'kinetic_caption' &&
        (rawShot === 'fullscreen_graphics' || rawShot === 'presenter_pip')
      ? director.autoCameraShots
        ? sceneIdx % 2 === 0
          ? 'presenter_closeup'
          : 'presenter_half'
        : 'presenter_full'
      : rawShot;
    const presenterAnim: MotionExplainerPresenterAnim = director.lockStaticPresenter
      ? 'none'
      : pickSmartPresenterAnim(
          undefined,
          shotMode,
          prevScene,
          sceneIdx,
          director,
          seedOffset
        );
    const pipCorner: MotionExplainerPipCorner =
      aspectRatio === '16:9'
        ? (sceneIdx + seedOffset) % 2 === 1
          ? 'bottom_left'
          : 'bottom_right'
        : (sceneIdx + seedOffset) % 3 === 1
        ? 'bottom_right'
        : 'top_center';
    const pal = pickScenePalette(
      undefined,
      sceneIdx,
      prevScene?.paletteId || null,
      director,
      seedOffset,
      isRegen ? prevGenScene?.paletteId : null
    );
    const sceneFont = pickDiverseFont(
      undefined,
      sceneIdx,
      prevScene?.fontFamily || null,
      fallbackRecFont,
      seedOffset,
      isRegen ? prevGenScene?.fontFamily || null : null
    );
    const sceneEnFont = pickDiverseEnglishFont(
      undefined,
      sceneIdx + seedOffset,
      prevScene?.englishFontFamily || null
    );
    let enterAnim = ALLOWED_ENTER_ANIMS[(sceneIdx + seedOffset) % ALLOWED_ENTER_ANIMS.length];
    if (isRegen && prevGenScene?.enterAnim === enterAnim) {
      enterAnim = ALLOWED_ENTER_ANIMS[(ALLOWED_ENTER_ANIMS.indexOf(enterAnim) + 1) % ALLOWED_ENTER_ANIMS.length];
    }
    const iconMotion = ALLOWED_ICON_MOTIONS[(sceneIdx + seedOffset) % ALLOWED_ICON_MOTIONS.length];

    // Give punch/important slots & primary items distinct typography contrast
    slots.forEach((sl, sIdx) => {
      if (!sl.fontSizeScale) {
        sl.fontSizeScale = sl.isImportant ? 1.18 : sIdx % 2 === 1 ? 0.9 : 1.0;
      }
      if (!sl.fontFamily && (sl.isImportant || slots.length >= 2)) {
        sl.fontFamily = pickContrastingSlotFont(sceneFont, sIdx);
      }
    });

    const captionInAnim = ALLOWED_CAPTION_IN_ANIMS[(sceneIdx + seedOffset) % ALLOWED_CAPTION_IN_ANIMS.length];
    const captionOutAnim = ALLOWED_CAPTION_OUT_ANIMS[(sceneIdx + seedOffset) % ALLOWED_CAPTION_OUT_ANIMS.length];
    const captionZones: Array<'center' | 'lower_mid' | 'upper_mid'> = ['center', 'lower_mid', 'center'];
    const captionZone = captionZones[sceneIdx % captionZones.length];

    scenes.push({
      id: `exp_scene_${sceneIdx + 1}`,
      sceneKind,
      template,
      title: sceneKind === 'kinetic_caption' ? textChunk.split(/\s+/).slice(0, 4).join(' ') : titleText,
      subtitle: undefined,
      topHeadline3d: template === 'headline' || sceneIdx % 2 === 0 || hasNumbers,
      layout3d: inferContextualLayout3d({ sceneKind, template, slots }),
      statPercent:
        (template === 'stat_highlight' || template === 'donut_gauge' || template === 'progress_meter') && spokenPercent !== null
          ? spokenPercent
          : undefined,
      statLabel: undefined,
      importantWords: extractImportantWords(textChunk),
      start: Number(sceneStart.toFixed(2)),
      end: Number(sceneEnd.toFixed(2)),
      slots:
        sceneKind === 'kinetic_caption'
          ? splitGroupIntoBeats(chunk, 3).map((grp, gIdx) => {
              const lbl = grp.map((w) => w.word).join(' ').trim();
              return {
                id: `kbeat_${sceneIdx}_${gIdx}`,
                label: lbl,
                iconId: 'svg_sparkle_burst',
                importantWords: extractImportantWords(lbl),
                isImportant: extractImportantWords(lbl).length > 0 || gIdx === 0,
                revealAtSec: Number((Number(grp[0]?.start) || sceneStart).toFixed(2)),
              };
            })
          : slots,
      shotMode,
      pipCorner,
      presenterAnim,
      captionLayout: chunk.length <= 4 ? 'word_pop' : 'big_line',
      captionZone,
      captionYPercent: captionZone === 'lower_mid' ? 66 : 51,
      captionXPercent: 50,
      captionInAnim,
      captionOutAnim,
      presenterZoom: director.lockStaticPresenter
        ? 1.0
        : shotMode === 'presenter_closeup'
        ? 1.28
        : shotMode === 'presenter_half'
        ? 1.2
        : shotMode === 'presenter_pip'
        ? 0.4
        : 1.0,
      fontFamily: sceneFont,
      englishFontFamily: sceneEnFont,
      titleScale: sceneIdx === 0 || template === 'headline' ? 1.26 : sceneIdx % 2 === 0 ? 1.16 : 1.08,
      bodyScale: sceneIdx % 2 === 1 ? 1.06 : 0.96,
      enterAnim,
      iconMotion,
      paletteId: pal?.id,
      bgColor1: pal?.bg1,
      bgColor2: pal?.bg2,
      cardBgColor: pal?.cardBg,
      borderColor: pal?.border,
      titleColor: pal?.titleColor,
      bodyColor: pal?.bodyColor,
      accentColor: pal?.accentColor,
      importantColor: pal?.importantColor,
      outlineColor: pal?.isLightPaper ? 'none' : '#05070d',
      outlineWidth: pal?.isLightPaper ? 0 : 1.8,
      glowColor: pal?.isLightPaper ? 'none' : pal?.accentColor,
      glowStrength: pal?.isLightPaper ? 0 : 8,
    });

    cursor = endCursor + 1;
    sceneIdx++;
  }

  // Ensure smooth contiguous coverage without tiny gaps
  for (let i = 0; i < scenes.length - 1; i++) {
    scenes[i].end = Math.max(scenes[i].start + 0.5, scenes[i + 1].start);
  }
  if (scenes.length > 0) {
    scenes[0].start = 0;
    scenes[scenes.length - 1].end = Math.max(scenes[scenes.length - 1].start + 0.6, totalDur);
  }

  const reconciledScenes = reconcilePlanScenesWithTranscript(scenes, cleanWords, director, totalDur);

  return {
    aspectRatio,
    themeName: 'Claude Editorial Motion Explainer',
    summary: cleanWords.slice(0, 8).map((w) => w.word).join(' '),
    recommendedFont: fallbackRecFont,
    recommendedEnglishFont: ALLOWED_ENGLISH_FONTS[regenSeed % ALLOWED_ENGLISH_FONTS.length],
    recommendedTheme: fallbackTheme,
    generationSource: 'fallback',
    modelUsed: options?.modelUsed,
    generatedAt: Date.now(),
    scenes: reconciledScenes,
  };
}

function normalizeExplainerPlan(
  raw: RawExplainerPlan,
  words: WordItem[],
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:5',
  totalDur: number,
  director: MotionExplainerAutoDirectorConfig,
  options?: ExplainerPlanNormalizeOptions
): MotionExplainerPlan {
  const isRegen = Boolean(options?.isRegenerate);
  const regenSeed = Math.abs(
    Math.floor(typeof options?.variationSeed === 'number' ? options.variationSeed : Date.now())
  );
  const prevPlan = options?.previousPlan;
  const rawScenes = Array.isArray(raw?.scenes) ? raw.scenes : [];
  if (rawScenes.length === 0) {
    return buildFallbackExplainerPlan(words, aspectRatio, totalDur, director, options);
  }

  const rawFont = String(raw?.recommendedFont || '').trim() as BengaliFontKey;
  let recommendedFont: BengaliFontKey = ALLOWED_FONTS.includes(rawFont)
    ? rawFont
    : CONTRAST_FONT_CYCLE[regenSeed % CONTRAST_FONT_CYCLE.length];
  if (isRegen && prevPlan?.recommendedFont === recommendedFont) {
    recommendedFont =
      CONTRAST_FONT_CYCLE[
        (CONTRAST_FONT_CYCLE.indexOf(recommendedFont) + 1 + (regenSeed % 3)) % CONTRAST_FONT_CYCLE.length
      ];
  }

  const rawEnFont = String(raw?.recommendedEnglishFont || '').trim() as EnglishFontKey;
  const recommendedEnglishFont: EnglishFontKey = ALLOWED_ENGLISH_FONTS.includes(rawEnFont)
    ? rawEnFont
    : ALLOWED_ENGLISH_FONTS[regenSeed % ALLOWED_ENGLISH_FONTS.length];

  const recommendedTheme = pickRotatedTheme(
    raw?.recommendedTheme,
    regenSeed,
    isRegen,
    prevPlan?.recommendedTheme
  );

  const normalized: MotionExplainerScene[] = [];
  const usedIconIds = new Set<string>();

  for (let i = 0; i < rawScenes.length; i++) {
    const r = rawScenes[i];
    if (!r) continue;
    const prevEnd = normalized.length > 0 ? normalized[normalized.length - 1].end : 0;
    const rawStart = Number(r.start);
    const start = Number.isFinite(rawStart)
      ? Math.max(prevEnd, Math.min(totalDur - 0.35, rawStart))
      : prevEnd;
    const rawEnd = Number(r.end);
    const minEnd = start + 0.5;
    const end = Number.isFinite(rawEnd)
      ? Math.max(minEnd, Math.min(totalDur, rawEnd))
      : Math.min(totalDur, start + Math.max(1.8, totalDur / Math.max(1, rawScenes.length)));
    if (start >= totalDur - 0.05) continue;

    const sceneWords = words.filter(
      (w) => (Number(w.end) || 0) >= start - 0.15 && (Number(w.start) || 0) <= end + 0.15
    );

    const title = enforceStrictScriptText({
      candidate: r.title,
      sceneWords,
      allWords: words,
      isOptional: false,
      maxChars: 120,
      maxFallbackWords: 5,
    });
    if (!title) continue;

    const rawSubtitle = enforceStrictScriptText({
      candidate: r.subtitle,
      sceneWords,
      allWords: words,
      isOptional: true,
      maxChars: 56,
      avoidText: title,
    });
    const subtitle = rawSubtitle || undefined;

    const rawTpl = String(r.template || 'numbered_list').trim() as MotionExplainerTemplate;
    let template: MotionExplainerTemplate = ALLOWED_TEMPLATES.includes(rawTpl)
      ? rawTpl
      : 'numbered_list';

    const rawSlotsInput = Array.isArray(r.slots) ? r.slots : [];
    // If LLM combined comma/conjunction-separated entities into a single slot label, split them automatically!
    const expandedRawSlots: RawExplainerSlot[] = [];
    for (const rs of rawSlotsInput) {
      if (!rs) continue;
      const splitEntities = extractEnumeratedParts(String(rs.label || ''));
      if (
        splitEntities.length >= 2 &&
        rawSlotsInput.length <= 2 &&
        expandedRawSlots.length + splitEntities.length <= 6
      ) {
        splitEntities.forEach((ent) => {
          const hit = detectLargeVisualSubject(ent);
          const revSec = findWordTimestampInSlice(
            ent,
            sceneWords,
            Number(rs.revealAtSec) || start
          );
          expandedRawSlots.push({
            ...rs,
            label: ent,
            sublabel: undefined,
            visualSubjectEn: undefined,
            needsCustomPng: true,
            customWord: hit?.word || ent.split(' ')[0],
            recommendedMediaSize: hit?.isLarge ? 'large' : rs.recommendedMediaSize || 'icon',
            customPngHint: hit?.hint || '100x100 px • Square shape • Aspect Ratio 1:1',
            importantWords: [ent],
            isImportant: true,
            revealAtSec: revSec,
          });
        });
      } else {
        expandedRawSlots.push(rs);
      }
    }

    const llmPickedExplicitCreative =
      Boolean(r.template && ALLOWED_TEMPLATES.includes(rawTpl)) &&
      rawTpl !== 'numbered_list';

    if (
      expandedRawSlots.length >= 2 &&
      (template === 'headline' || template === 'image_showcase')
    ) {
      template = expandedRawSlots.length === 2 ? 'comparison' : 'numbered_list';
    } else if (
      expandedRawSlots.length >= 3 &&
      template === 'quote_card'
    ) {
      template = 'progressive_stepper';
    } else if (
      expandedRawSlots.length === 1 &&
      !llmPickedExplicitCreative &&
      (expandedRawSlots[0]?.recommendedMediaSize === 'large' ||
        detectLargeVisualSubject(
          `${title} ${expandedRawSlots[0]?.label || ''} ${expandedRawSlots[0]?.customWord || ''}`
        )?.isLarge)
    ) {
      template = 'image_showcase';
    }

    if (
      (template === 'stat_highlight' || template === 'donut_gauge' || template === 'progress_meter') &&
      extractSpokenPercentFromWords(sceneWords) === null
    ) {
      template = expandedRawSlots.length >= 2 ? 'comparison' : 'headline';
    }

    const maxAllowedSlots =
      template === 'numbered_list' || template === 'timeline' || template === 'progressive_stepper'
        ? 6
        : template === 'pyramid' || template === 'funnel' || template === 'cycle_loop' || template === 'matrix_2x2' || template === 'mind_map'
        ? 4
        : template === 'versus_battle'
        ? 2
        : 4;
    const rawSlots = expandedRawSlots.slice(0, maxAllowedSlots);
    const slots: MotionExplainerSlot[] = [];
    let prevAlignedRevealSec = start;

    for (let s = 0; s < rawSlots.length; s++) {
      const rs = rawSlots[s];
      if (!rs) continue;
      const slotWordsNearReveal = sceneWords.filter(
        (w) => (Number(w.start) || 0) >= (Number(rs.revealAtSec) || start) - 0.2
      );
      const label = enforceStrictScriptText({
        candidate: rs.label,
        sceneWords: slotWordsNearReveal.length > 0 ? slotWordsNearReveal : sceneWords,
        allWords: words,
        isOptional: false,
        maxChars: 120,
        maxFallbackWords: 5,
      });
      if (!label) continue;

      const rawSublabel = enforceStrictScriptText({
        candidate: rs.sublabel,
        sceneWords,
        allWords: words,
        isOptional: true,
        maxChars: 46,
        avoidText: label,
      });
      const sublabel = rawSublabel || undefined;

      const iconCandidate = String(rs.iconId || '').trim();
      const isStepNumberIcon =
        iconCandidate.startsWith('svg_step_pill_') || iconCandidate.startsWith('num_');
      const prevSceneUsedIcon = Boolean(
        isRegen && prevPlan?.scenes?.[normalized.length]?.slotIconIds?.includes(iconCandidate)
      );
      let iconId: string;
      if (
        iconCandidate &&
        EXPLAINER_ICON_IDS.has(iconCandidate) &&
        !prevSceneUsedIcon &&
        (isStepNumberIcon || !usedIconIds.has(iconCandidate))
      ) {
        iconId = iconCandidate;
      } else {
        iconId =
          template === 'numbered_list'
            ? `svg_step_pill_${Math.min(20, s + 1)}`
            : sanitizeExplainerIconId(
                findFallbackIconId(`${label} ${sublabel || ''}`, i * 7 + s + regenSeed, usedIconIds)
              );
      }
      if (!isStepNumberIcon) {
        usedIconIds.add(iconId);
      }

      const visualHit = detectLargeVisualSubject(`${label} ${sublabel || ''}`);
      const detectedSubject = rs.customWord?.trim() || visualHit?.word || detectBrandOrProductWord(`${label} ${sublabel || ''}`);
      const isShowcasePrimary = template === 'image_showcase' && s === 0;
      const needsCustomPng =
        Boolean(rs.needsCustomPng) || Boolean(detectedSubject) || isShowcasePrimary;
      const recommendedMediaSize: 'icon' | 'large' | undefined =
        rs.recommendedMediaSize === 'large' || isShowcasePrimary || visualHit?.isLarge
          ? 'large'
          : needsCustomPng
          ? 'icon'
          : undefined;
      const defaultHint =
        visualHit?.hint ||
        (recommendedMediaSize === 'large'
          ? '800x800 px • Square shape • Aspect Ratio 1:1'
          : '100x100 px • Square shape • Aspect Ratio 1:1');

      const rawReveal = Number(rs.revealAtSec);
      const defaultReveal =
        start + s * Math.min(0.45, Math.max(0.18, (end - start) / Math.max(2, rawSlots.length)));
      const slotImp = extractImportantWords(label, rs.importantWords);
      const revealAtSec = alignSlotRevealToSpokenWord({
        label,
        customWord: detectedSubject || undefined,
        importantWords: slotImp,
        rawReveal: Number.isFinite(rawReveal) ? rawReveal : undefined,
        defaultReveal,
        sceneWords,
        allWords: words,
        sceneStart: start,
        sceneEnd: end,
        minStartSec: prevAlignedRevealSec,
      });
      prevAlignedRevealSec = Math.max(prevAlignedRevealSec, revealAtSec + 0.05);

      const slotFontCand = String(rs.fontFamily || '').trim() as BengaliFontKey;
      const slotEnFontCand = String(rs.englishFontFamily || '').trim() as EnglishFontKey;
      const slotEnterCand = String(rs.enterAnim || '').trim() as MotionExplainerEnterAnim;
      const slotIconMotCand = String(rs.iconMotion || '').trim() as MotionExplainerIconMotion;
      const rawSlotScale = Number(rs.fontSizeScale);

      slots.push({
        id: `exp_s${i}_${s}`,
        label,
        sublabel,
        operatorAfter: rs.operatorAfter ? String(rs.operatorAfter).trim().slice(0, 4) : undefined,
        iconId,
        needsCustomPng,
        recommendedMediaSize,
        customWord: needsCustomPng ? detectedSubject || label.split(' ')[0] : undefined,
        visualSubjectEn: rs.visualSubjectEn
          ? String(rs.visualSubjectEn).trim().slice(0, 500)
          : undefined,
        customPngHint: needsCustomPng
          ? String(rs.customPngHint || defaultHint || `${detectedSubject || label} PNG`).slice(0, 72)
          : undefined,
        fontFamily: ALLOWED_FONTS.includes(slotFontCand) ? slotFontCand : undefined,
        englishFontFamily: ALLOWED_ENGLISH_FONTS.includes(slotEnFontCand) ? slotEnFontCand : undefined,
        textColor: sanitizeHexOrNone(rs.textColor),
        accentColor: sanitizeHexOrNone(rs.accentColor),
        fontSizeScale: Number.isFinite(rawSlotScale)
          ? Math.max(0.84, Math.min(1.32, rawSlotScale))
          : undefined,
        enterAnim: ALLOWED_ENTER_ANIMS.includes(slotEnterCand) ? slotEnterCand : undefined,
        iconMotion: ALLOWED_ICON_MOTIONS.includes(slotIconMotCand) ? slotIconMotCand : undefined,
        importantWords: slotImp,
        isImportant: Boolean(rs.isImportant) || slotImp.length > 0,
        revealAtSec,
      });
    }

    if (slots.length === 0) {
      const fbIcon = sanitizeExplainerIconId(findFallbackIconId(title, i + regenSeed, usedIconIds));
      usedIconIds.add(fbIcon);
      slots.push({
        id: `exp_s${i}_0`,
        label: subtitle || title,
        iconId: fbIcon,
        importantWords: extractImportantWords(subtitle || title),
        isImportant: true,
        revealAtSec: Number(start.toFixed(2)),
      });
    }

    // Special guard: comparison & before_after always need 2 slots (strictly from transcript words)
    if ((template === 'comparison' || template === 'before_after') && slots.length === 1) {
      const secondHalf = sceneWords.slice(Math.floor(sceneWords.length / 2));
      const compLabel =
        secondHalf.length > 0
          ? secondHalf.slice(0, 3).map((w) => w.word).join(' ').trim()
          : (slots[0]?.label || title);
      slots.push({
        id: `exp_s${i}_1`,
        label: compLabel,
        iconId: 'svg_green_check_pro',
        importantWords: extractImportantWords(compLabel),
        isImportant: true,
        revealAtSec: Number(Math.min(end - 0.35, start + 0.7).toFixed(2)),
      });
    }

    const prevNorm = normalized.length > 0 ? normalized[normalized.length - 1] : null;
    const prevSameIdxScene = isRegen ? prevPlan?.scenes?.[normalized.length] : undefined;
    const normSeed = isRegen
      ? (regenSeed + normalized.length * 3 + 1) % 13
      : normalized.length % 5;

    // Guarantee visible template variety on BOTH initial generation (no back-to-back repeats) and Regenerate
    const hasSpokenPct = extractSpokenPercentFromWords(sceneWords) !== null;
    const sameAsPrevScene = Boolean(prevNorm?.template && template === prevNorm.template);
    const sameAsOldPlanScene = Boolean(
      isRegen && prevSameIdxScene?.template && template === prevSameIdxScene.template
    );
    if (sameAsPrevScene || sameAsOldPlanScene) {
      const isForbidden = (candTpl: MotionExplainerTemplate) =>
        candTpl === template ||
        (prevNorm?.template && candTpl === prevNorm.template) ||
        (isRegen && prevSameIdxScene?.template && candTpl === prevSameIdxScene.template);

      if (slots.length <= 1) {
        const singleOpts: MotionExplainerTemplate[] = [
          'qa_callout',
          'quote_card',
          'image_showcase',
          'headline',
          ...(hasSpokenPct ? (['donut_gauge', 'stat_highlight', 'progress_meter'] as MotionExplainerTemplate[]) : []),
        ];
        const startPos = (regenSeed + normalized.length) % singleOpts.length;
        for (let k = 0; k < singleOpts.length; k++) {
          const candTpl = singleOpts[(startPos + k) % singleOpts.length];
          if (!isForbidden(candTpl)) {
            template = candTpl;
            break;
          }
        }
      } else if (slots.length === 2) {
        const twoOpts: MotionExplainerTemplate[] = [
          'versus_battle',
          'before_after',
          'comparison',
          'flowchart',
          'hub_spoke',
          'timeline',
          'progressive_stepper',
          'formula',
        ];
        const startPos = (regenSeed + normalized.length) % twoOpts.length;
        for (let k = 0; k < twoOpts.length; k++) {
          const candTpl = twoOpts[(startPos + k) % twoOpts.length];
          if (!isForbidden(candTpl)) {
            template = candTpl;
            break;
          }
        }
      } else {
        const multiOpts: MotionExplainerTemplate[] = [
          'progressive_stepper',
          'mind_map',
          'pyramid',
          'cycle_loop',
          'funnel',
          'hub_spoke',
          'matrix_2x2',
          'flowchart',
          'timeline',
          'numbered_list',
        ];
        const startPos = (regenSeed + normalized.length) % multiOpts.length;
        for (let k = 0; k < multiOpts.length; k++) {
          const candTpl = multiOpts[(startPos + k) % multiOpts.length];
          if (!isForbidden(candTpl)) {
            template = candTpl;
            break;
          }
        }
      }
    }

    const fontFamily = pickDiverseFont(
      r.fontFamily,
      normalized.length,
      prevNorm?.fontFamily || null,
      recommendedFont,
      normSeed,
      isRegen ? prevSameIdxScene?.fontFamily || null : null
    );
    const englishFontFamily = pickDiverseEnglishFont(
      r.englishFontFamily,
      normalized.length + normSeed,
      prevNorm?.englishFontFamily || null
    );

    // Ensure distinct title vs card-slot typography & dynamic slot size hierarchy
    slots.forEach((sl, sIdx) => {
      if (!sl.fontSizeScale) {
        sl.fontSizeScale = sl.isImportant ? 1.18 : sIdx % 2 === 1 ? 0.9 : 1.02;
      }
      if (!sl.fontFamily && (sl.isImportant || slots.length >= 2)) {
        sl.fontFamily = pickContrastingSlotFont(fontFamily, sIdx);
      }
    });

    const sceneKind: MotionExplainerSceneKind =
      director.selectiveMixMode && String(r.sceneKind || '').trim() === 'kinetic_caption'
        ? 'kinetic_caption'
        : 'explainer';

    const sceneHasLargeMedia =
      template === 'image_showcase' ||
      slots.some((sl) => sl.recommendedMediaSize === 'large');

    let rawShotMode = pickSmartShotMode(
      r.shotMode,
      template,
      slots.length,
      normalized.length,
      prevNorm?.shotMode || null,
      director,
      normSeed,
      sceneHasLargeMedia
    );
    if (
      isRegen &&
      director.enabled &&
      !director.lockStaticPresenter &&
      prevSameIdxScene?.shotMode &&
      rawShotMode === prevSameIdxScene.shotMode
    ) {
      rawShotMode = pickSmartShotMode(
        undefined,
        template,
        slots.length,
        normalized.length + 1,
        rawShotMode,
        director,
        normSeed + 3,
        sceneHasLargeMedia
      );
    }
    const isGsPipeline = director.videoPipeline === 'green_screen';
    let shotMode: MotionExplainerShotMode = director.lockStaticPresenter
      ? 'presenter_full'
      : sceneKind === 'kinetic_caption' &&
        (rawShotMode === 'fullscreen_graphics' || rawShotMode === 'presenter_pip')
      ? director.autoCameraShots
        ? isGsPipeline
          ? 'presenter_half'
          : 'presenter_closeup'
        : 'presenter_full'
      : rawShotMode;
    if (!director.lockStaticPresenter && (isGsPipeline || sceneHasLargeMedia) && shotMode === 'presenter_closeup') {
      shotMode =
        director.autoPresenterPip && (sceneHasLargeMedia || normalized.length % 2 === 1)
          ? 'presenter_pip'
          : director.autoCameraShots
          ? 'presenter_half'
          : 'presenter_full';
    }
    const presenterAnim: MotionExplainerPresenterAnim = director.lockStaticPresenter
      ? 'none'
      : pickSmartPresenterAnim(
          r.presenterAnim,
          shotMode,
          prevNorm,
          normalized.length,
          director,
          normSeed
        );
    const cornerRotation: MotionExplainerPipCorner[] =
      aspectRatio === '16:9'
        ? ['bottom_right', 'bottom_left', 'middle_right', 'middle_left', 'top_right', 'top_left']
        : ['bottom_right', 'middle_left', 'top_center', 'bottom_left', 'middle_right', 'bottom_center', 'top_right', 'top_left'];
    const rawCorner = String(r.pipCorner || '').trim() as MotionExplainerPipCorner;
    const pipCorner: MotionExplainerPipCorner = ALLOWED_PIP_CORNERS.includes(rawCorner)
      ? rawCorner
      : cornerRotation[(normalized.length + normSeed) % cornerRotation.length];

    const pal = pickScenePalette(
      r.paletteId,
      normalized.length,
      prevNorm?.paletteId || null,
      director,
      normSeed,
      isRegen ? prevSameIdxScene?.paletteId : null
    );

    const accentColor = sanitizeHexOrNone(r.accentColor) || pal?.accentColor;
    const titleColor = sanitizeHexOrNone(r.titleColor) || pal?.titleColor;
    const bodyColor = sanitizeHexOrNone(r.bodyColor) || pal?.bodyColor;
    const importantColor = sanitizeHexOrNone(r.importantColor) || pal?.importantColor;
    const outlineColor = sanitizeHexOrNone(r.outlineColor) || (pal?.isLightPaper ? 'none' : '#05070d');
    const rawOutW = Number(r.outlineWidth);
    const outlineWidth = Number.isFinite(rawOutW)
      ? Math.max(0, Math.min(6, rawOutW))
      : outlineColor === 'none'
      ? 0
      : 1.8;
    const glowColor = sanitizeHexOrNone(r.glowColor) || (pal?.isLightPaper ? 'none' : accentColor);
    const rawGlowStr = Number(r.glowStrength);
    const glowStrength = Number.isFinite(rawGlowStr)
      ? Math.max(0, Math.min(18, rawGlowStr))
      : glowColor === 'none'
      ? 0
      : 8;

    const enterCand = String(r.enterAnim || '').trim() as MotionExplainerEnterAnim;
    let enterAnim: MotionExplainerEnterAnim = ALLOWED_ENTER_ANIMS.includes(enterCand)
      ? enterCand
      : ALLOWED_ENTER_ANIMS[(normalized.length + normSeed) % ALLOWED_ENTER_ANIMS.length];
    if (
      (prevNorm && enterAnim === prevNorm.enterAnim) ||
      (isRegen && prevSameIdxScene?.enterAnim && enterAnim === prevSameIdxScene.enterAnim)
    ) {
      enterAnim =
        ALLOWED_ENTER_ANIMS[(ALLOWED_ENTER_ANIMS.indexOf(enterAnim) + 1 + (isRegen ? 1 : 0)) % ALLOWED_ENTER_ANIMS.length];
    }

    const iconMotCand = String(r.iconMotion || '').trim() as MotionExplainerIconMotion;
    let iconMotion: MotionExplainerIconMotion = ALLOWED_ICON_MOTIONS.includes(iconMotCand)
      ? iconMotCand
      : ALLOWED_ICON_MOTIONS[(normalized.length + normSeed) % ALLOWED_ICON_MOTIONS.length];
    if (prevNorm && iconMotion === prevNorm.iconMotion) {
      iconMotion =
        ALLOWED_ICON_MOTIONS[(ALLOWED_ICON_MOTIONS.indexOf(iconMotion) + 1) % ALLOWED_ICON_MOTIONS.length];
    }

    const rawTitleScale = Number(r.titleScale);
    const titleScale = Number.isFinite(rawTitleScale)
      ? Math.max(0.92, Math.min(1.38, rawTitleScale))
      : normalized.length === 0 || template === 'headline'
      ? 1.24
      : normalized.length % 2 === 0
      ? 1.15
      : 1.08;
    const rawBodyScale = Number(r.bodyScale);
    const bodyScale = Number.isFinite(rawBodyScale)
      ? Math.max(0.84, Math.min(1.24, rawBodyScale))
      : normalized.length % 2 === 1
      ? 1.04
      : 0.96;

    const cardBgColor = pal?.cardBg || (r.cardBgColor ? String(r.cardBgColor).trim().slice(0, 36) : undefined);
    const borderColor = pal?.border || (r.borderColor ? String(r.borderColor).trim().slice(0, 36) : undefined);

    const rawZoom = Number(r.presenterZoom);
    const presenterZoom =
      isGsPipeline || director.lockStaticPresenter
        ? 1.0
        : shotMode === 'presenter_closeup'
        ? Number.isFinite(rawZoom)
          ? Math.max(1.15, Math.min(1.38, rawZoom))
          : 1.28
        : shotMode === 'presenter_half'
        ? Number.isFinite(rawZoom)
          ? Math.max(1.12, Math.min(1.28, rawZoom))
          : 1.2
        : shotMode === 'presenter_pip'
        ? 0.4
        : 1.0;

    const rawCapIn = String(r.captionInAnim || '').trim() as MotionExplainerCaptionInAnim;
    const captionInAnim: MotionExplainerCaptionInAnim = ALLOWED_CAPTION_IN_ANIMS.includes(rawCapIn)
      ? rawCapIn
      : ALLOWED_CAPTION_IN_ANIMS[normalized.length % ALLOWED_CAPTION_IN_ANIMS.length];
    const rawCapOut = String(r.captionOutAnim || '').trim() as MotionExplainerCaptionOutAnim;
    const captionOutAnim: MotionExplainerCaptionOutAnim = ALLOWED_CAPTION_OUT_ANIMS.includes(rawCapOut)
      ? rawCapOut
      : ALLOWED_CAPTION_OUT_ANIMS[normalized.length % ALLOWED_CAPTION_OUT_ANIMS.length];
    const rawCapZone = String(r.captionZone || '').trim();
    const captionZone: MotionExplainerScene['captionZone'] =
      rawCapZone === 'top_safe' ||
      rawCapZone === 'upper_mid' ||
      rawCapZone === 'center' ||
      rawCapZone === 'lower_mid' ||
      rawCapZone === 'bottom_safe'
        ? rawCapZone
        : normalized.length % 2 === 0
        ? 'center'
        : 'lower_mid';
    const rawCapY = Number(r.captionYPercent);
    const captionYPercent = Number.isFinite(rawCapY) && rawCapY >= 15 && rawCapY <= 85 ? rawCapY : undefined;
    const rawCapX = Number(r.captionXPercent);
    const captionXPercent = Number.isFinite(rawCapX) && rawCapX >= 20 && rawCapX <= 80 ? rawCapX : undefined;
    const captionLayout: 'word_pop' | 'big_line' =
      r.captionLayout === 'word_pop' ? 'word_pop' : 'big_line';

    const rawTransition = String(r.transition || '').trim().toLowerCase() as MotionExplainerTransition;
    const transition: MotionExplainerTransition = ALLOWED_TRANSITIONS.includes(rawTransition)
      ? rawTransition
      : 'none';

    const rawCodedHtml =
      director.claudeCodedMotion !== false &&
      sceneKind === 'explainer' &&
      typeof r.codedSceneHtml === 'string' &&
      r.codedSceneHtml.trim().length > 20
        ? sanitizeCodedSceneHtml(r.codedSceneHtml, [], '', { preserveSlotTokens: true })
        : '';
    const codedSceneHtml = rawCodedHtml.length > 20 ? rawCodedHtml : undefined;
    const codedRenderMode: MotionExplainerScene['codedRenderMode'] = codedSceneHtml
      ? 'html_svg'
      : 'template';
    const claudeDesignNotes =
      typeof r.claudeDesignNotes === 'string' && r.claudeDesignNotes.trim()
        ? r.claudeDesignNotes.trim().slice(0, 260)
        : undefined;

    normalized.push({
      id: `exp_scene_${normalized.length + 1}`,
      sceneKind,
      template,
      title,
      subtitle,
      topHeadline3d:
        typeof r.topHeadline3d === 'boolean'
          ? r.topHeadline3d
          : template === 'headline' || normalized.length % 2 === 0 || extractImportantWords(title).length > 0,
      layout3d:
        typeof r.layout3d === 'boolean'
          ? r.layout3d
          : inferContextualLayout3d({ sceneKind, template, slots }),
      statPercent: (() => {
        if (template !== 'stat_highlight' && template !== 'donut_gauge' && template !== 'progress_meter') return undefined;
        const spokenPct = extractSpokenPercentFromWords(sceneWords);
        if (spokenPct !== null) {
          const llmPct = Number(r.statPercent);
          return Number.isFinite(llmPct) && llmPct >= 1 && llmPct <= 100
            ? Math.round(llmPct)
            : spokenPct;
        }
        return undefined;
      })(),
      statLabel: (() => {
        if (template !== 'stat_highlight' && template !== 'donut_gauge' && template !== 'progress_meter') return undefined;
        const cleanStatLbl = enforceStrictScriptText({
          candidate: r.statLabel,
          sceneWords,
          allWords: words,
          isOptional: true,
          maxChars: 36,
          avoidText: title,
        });
        return cleanStatLbl || undefined;
      })(),
      importantWords: extractImportantWords(title, r.importantWords),
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      slots,
      accentColor,
      fontFamily,
      englishFontFamily,
      titleScale,
      bodyScale,
      titleColor,
      bodyColor,
      importantColor,
      outlineColor,
      outlineWidth,
      glowColor,
      glowStrength,
      enterAnim,
      iconMotion,
      presenterAnim,
      captionLayout,
      captionZone,
      captionXPercent,
      captionYPercent,
      captionInAnim,
      captionOutAnim,
      cardBgColor,
      borderColor,
      bgColor1: pal?.bg1 || (r.bgColor1 ? String(r.bgColor1).trim().slice(0, 24) : undefined),
      bgColor2: pal?.bg2 || (r.bgColor2 ? String(r.bgColor2).trim().slice(0, 24) : undefined),
      paletteId: pal?.id,
      shotMode,
      pipCorner,
      presenterZoom,
      transition,
      codedSceneHtml,
      codedRenderMode,
      claudeDesignNotes,
    });
  }

  if (normalized.length === 0) {
    return buildFallbackExplainerPlan(words, aspectRatio, totalDur, director, options);
  }

  // Eliminate dead gaps between consecutive scenes so canvas stays continuously animated
  normalized[0].start = 0;
  for (let i = 0; i < normalized.length - 1; i++) {
    const nextStart = normalized[i + 1].start;
    if (Math.abs(nextStart - normalized[i].end) > 0.02) {
      normalized[i].end = Number(Math.max(normalized[i].start + 0.6, nextStart).toFixed(2));
    }
  }
  normalized[normalized.length - 1].end = Number(
    Math.max(normalized[normalized.length - 1].start + 0.7, totalDur).toFixed(2)
  );

  const reconciledNormalized = reconcilePlanScenesWithTranscript(
    normalized,
    words,
    director,
    totalDur
  );

  // Re-clamp every slot revealAtSec inside final scene bounds so every visual gets >= 0.08s display hold
  for (const sc of reconciledNormalized) {
    const maxSlotStart = Math.max(sc.start, sc.end - 0.08);
    sc.slots.forEach((sl) => {
      const clamped = Math.max(sc.start, Math.min(maxSlotStart, Number(sl.revealAtSec) || sc.start));
      sl.revealAtSec = Number(clamped.toFixed(2));
    });
  }

  const resolvedSummary = String(raw?.summary || raw?.deepResearch?.coreThesis || '').trim().slice(0, 220) || undefined;

  return {
    aspectRatio,
    themeName: String(raw?.themeName || 'Claude Editorial Motion Explainer').trim().slice(0, 48),
    summary: resolvedSummary,
    recommendedFont,
    recommendedEnglishFont,
    recommendedTheme,
    scenes: reconciledNormalized,
    generationSource: options?.generationSource || 'llm',
    modelUsed: options?.modelUsed,
    generatedAt: Date.now(),
  };
}

export interface PreservedSlotHintInput {
  label: string;
  customWord?: string;
  sceneTitle?: string;
  revealAtSec: number;
  sceneStart: number;
  sceneEnd: number;
  isLargePhoto?: boolean;
  anchorWords?: string[];
}

interface ArtDirectionVariant {
  name: string;
  theme: MotionExplainerTheme;
  primaryFont: BengaliFontKey;
  englishFont: EnglishFontKey;
  leadPaletteId: string;
  leadEnterAnim: MotionExplainerEnterAnim;
  openingTemplates: MotionExplainerTemplate[];
  preferredTemplates: MotionExplainerTemplate[];
  brief: string;
}

const REGEN_ART_VARIANTS: ArtDirectionVariant[] = [
  {
    name: 'Editorial Light Frost & Serif',
    theme: 'claude_cream',
    primaryFont: 'Noto Serif Bengali',
    englishFont: 'DejaVu Serif',
    leadPaletteId: 'claude_paper',
    leadEnterAnim: 'split_unfold',
    openingTemplates: ['quote_card', 'qa_callout', 'before_after', 'timeline'],
    preferredTemplates: ['quote_card', 'progressive_stepper', 'qa_callout', 'timeline', 'matrix_2x2', 'before_after', 'stat_highlight'],
    brief: 'Light frosty paper journalism style with Serif typography, editorial quote cards, sequential steppers, crisp callouts, and before/after splits.',
  },
  {
    name: 'Obsidian Neon Cyber 3D',
    theme: 'obsidian_neon',
    primaryFont: 'Mina',
    englishFont: 'JetBrains Mono',
    leadPaletteId: 'obsidian_gold',
    leadEnterAnim: 'zoom_blur',
    openingTemplates: ['versus_battle', 'hub_spoke', 'flowchart', 'donut_gauge'],
    preferredTemplates: ['versus_battle', 'mind_map', 'pyramid', 'progress_meter', 'hub_spoke', 'flowchart', 'donut_gauge', 'matrix_2x2'],
    brief: 'High-contrast obsidian gold/neon 3D tech aesthetic with geometric Mina & JetBrains Mono fonts, duel battles, mind maps, pyramid tiers, and fullscreen graphics takeovers.',
  },
  {
    name: 'Floating Transparent Minimal',
    theme: 'transparent',
    primaryFont: 'Baloo Da 2',
    englishFont: 'Poppins',
    leadPaletteId: 'electric_indigo',
    leadEnterAnim: 'elastic_bounce',
    openingTemplates: ['cycle_loop', 'before_after', 'comparison', 'qa_callout'],
    preferredTemplates: ['cycle_loop', 'quote_card', 'before_after', 'comparison', 'qa_callout', 'image_showcase', 'formula'],
    brief: 'Borderless floating overlay typography over video with bouncy Baloo Da 2 font, revolving habit loops, quote insights, and sleek presenter PiP transitions.',
  },
  {
    name: 'Glass Dark Bold Bento',
    theme: 'glass_dark',
    primaryFont: 'Charukola Unicode',
    englishFont: 'Poppins',
    leadPaletteId: 'emerald_pro',
    leadEnterAnim: 'draw_sweep',
    openingTemplates: ['funnel', 'matrix_2x2', 'hub_spoke', 'comparison'],
    preferredTemplates: ['funnel', 'pyramid', 'progressive_stepper', 'matrix_2x2', 'hub_spoke', 'before_after', 'numbered_list'],
    brief: 'Deep translucent frosted bento grids with Charukola Unicode display lettering, pipeline funnels, pyramid hierarchies, stepper ladders, and kinetic reveal sweeps.',
  },
  {
    name: 'Vox Data & Analytics Impact',
    theme: 'obsidian_neon',
    primaryFont: 'Ador Noakhali',
    englishFont: 'JetBrains Mono',
    leadPaletteId: 'vox_amber',
    leadEnterAnim: 'slide_up',
    openingTemplates: ['progress_meter', 'stat_highlight', 'donut_gauge', 'flowchart'],
    preferredTemplates: ['progress_meter', 'funnel', 'versus_battle', 'donut_gauge', 'stat_highlight', 'formula', 'flowchart'],
    brief: 'Bold Vox documentary data-card direction with amber/crimson highlights, animated progress growth meters, stage funnels, vs battles, and dynamic split-screen framing.',
  },
  {
    name: 'Classic Editorial Storyboard',
    theme: 'claude_cream',
    primaryFont: 'Kalpurush',
    englishFont: 'DejaVu Serif',
    leadPaletteId: 'midnight_violet',
    leadEnterAnim: 'type_reveal',
    openingTemplates: ['quote_card', 'timeline', 'comparison', 'qa_callout'],
    preferredTemplates: ['quote_card', 'progressive_stepper', 'cycle_loop', 'timeline', 'comparison', 'qa_callout', 'image_showcase'],
    brief: 'Clean editorial documentary rhythm with Kalpurush font, quote insights, progressive step-by-step ladders, revolving loops, and smooth camera shifts.',
  },
];

const STATIC_FULL_ICON_CATALOG_GUIDE = (() => {
  const byCat = (label: string, cat: string) => {
    const ids = EXPLAINER_ICON_CATALOG.filter((item) => item.category === cat).map((item) => item.id);
    return `${label} (${ids.length}): ${ids.join(', ')}`;
  };

  return [
    byCat('CLAUDE_DIAGRAMS_SVG', 'claude_diagrams'),
    byCat('ARROWS_CONNECTORS_SVG', 'arrows_connectors'),
    byCat('AI_TECH_ALL', 'ai_tech'),
    byCat('BUSINESS_FINANCE_ALL', 'business'),
    byCat('MEDIA_SOCIAL_ALL', 'media'),
    byCat('LIFESTYLE_SCIENCE_EDU_ALL', 'lifestyle'),
    byCat('COMMERCE_INDUSTRY_ALL', 'commerce'),
    byCat('STATUS_BADGES_ALL', 'status'),
    byCat('NUMBERS_STEPS_ALL', 'numbers'),
    byCat('ARROWS_LEGACY', 'arrows'),
    byCat('MATH_OPERATORS', 'math'),
  ].join('\n');
})();

const STATIC_EXPLAINER_SYSTEM_PROMPT = `You are a Vox/Kurzgesagt Motion Graphics Storyboard Architect.
Break the user's spoken audio/video transcript into tight micro-beat visual scenes (1.5s-4.4s each) covering 0s to total duration cleanly with zero dead gaps.

=====================================================================
1. COMPLETE 21-TEMPLATE VISUAL PLAYBOOK (ACTIVELY ROTATE ALL 21!)
=====================================================================
MANDATORY VARIETY: NEVER repeat the same "template" in two consecutive scenes. Actively select specialized visual diagrams instead of defaulting to "numbered_list":
- HOOKS & INTROS (1-2 slots):
  * "headline": Bold 1-slot kinetic title punch + hero icon (best for strong opening thesis or big shift).
  * "qa_callout": 1-2 slot question/curiosity callout (when speaker asks why/how/what or poses a mystery).
  * "quote_card": 1-2 slot editorial insight card with stylized quotation marks (memorable principle, rule, or takeaway).
- SEQUENTIAL & PROCESSES (2-6 slots):
  * "progressive_stepper": 3-6 step spotlight ladder where each spoken step illuminates in sequence while prior steps dim.
  * "timeline": 2-6 chronological milestones, years, history stages, or before-during-after dates.
  * "flowchart": 2-4 cause->effect steps or connected workflow arrows showing how A leads to B leads to C.
  * "numbered_list": 2-6 enumerated points (use sparingly — max 1-2 per video; prefer progressive_stepper/timeline/flowchart/pyramid when narrative fits).
  * "formula": 2-3 part equation/secret recipe (set slot "operatorAfter" to "+", "x", or "=" between slots).
- HIERARCHY, SYSTEMS & CYCLES (3-4 slots):
  * "hub_spoke": 2-4 surrounding concepts connected to 1 central hub/system.
  * "mind_map": 3-4 branching ideas radiating from a core concept.
  * "matrix_2x2": 4 equal pillars, quadrants, categories, or types in a 2x2 bento grid.
  * "pyramid": 3-4 tiered levels from foundational base up to peak outcome/goal.
  * "cycle_loop": 3-4 recurring feedback phases or continuous habit loop.
  * "funnel": 3-4 narrowing/filtering/conversion stages from wide top to focused bottom.
- COMPARISONS & CONFLICTS (2 slots):
  * "versus_battle": 2 rival tools/methods/choices facing off with a central glowing VS badge.
  * "before_after": 2-state transformation (old mistake/problem -> new result/method).
  * "comparison": 2 balanced side-by-side concepts contrasted cleanly.
- DATA & METRICS (1 slot — ONLY when speaker literally speaks a 1-100% percentage in that scene):
  * "stat_highlight": Giant animated % counter + metric label.
  * "donut_gauge": Circular animated % ring gauge.
  * "progress_meter": Horizontal animated % growth bar.
- HERO REAL-WORLD MEDIA (1 slot):
  * "image_showcase": Dedicated showcase for a concrete animal, person, product, gadget, brand, or place (set needsCustomPng:true, recommendedMediaSize:"large").

=====================================================================
2. COMPLETE ${EXPLAINER_ICON_CATALOG.length}-ICON & VECTOR CATALOG (USE ALL SVGs — ZERO REPEATS!)
=====================================================================
MANDATORY ICON DIVERSITY: Choose the exact matching "iconId" from this complete catalog. Prefer "svg_*" vectors and NEVER repeat the same "iconId" across different slots/scenes in the same video:
${STATIC_FULL_ICON_CATALOG_GUIDE}

=====================================================================
3. TYPOGRAPHY, THEMES, PALETTES, SHOTS & ANIMATION OPTIONS
=====================================================================
- "recommendedTheme": [${ALLOWED_THEMES.join(', ')}]
- "paletteId" (rotate frosted palettes every scene, avoid consecutive repeats): [${PALETTE_IDS.join(', ')}]
- "fontFamily" (13 Bengali fonts — vary across scenes): [${ALLOWED_FONTS.join(', ')}]
  Guide: Ador Noakhali/Anek Bangla=bold hook; Baloo Da 2=playful; Mina=tech; Charukola Unicode=artistic; Kalpurush/Noto Serif Bengali=editorial; Hind Siliguri/Noto Sans Bengali=clean list; Galada=expressive.
- "englishFontFamily": [${ALLOWED_ENGLISH_FONTS.join(', ')}]
- "enterAnim" (vary every scene): [${ALLOWED_ENTER_ANIMS.join(', ')}]
- "iconMotion" (vary every scene): [${ALLOWED_ICON_MOTIONS.join(', ')}]
- "transition" (intelligent scene transition): [${ALLOWED_TRANSITIONS.join(', ')}]. Rule: By default set "none" (clean cut) to preserve natural narrative speed. Pick an expressive transition ("cross_dissolve", "zoom_through", "whip_pan", "flash_cut", "glitch") ONLY when there is a major topic transition, dramatic climax, sharp contrast, or high-energy beat. Never use on every scene.
- "shotMode": ["presenter_full", "presenter_half", "presenter_closeup", "presenter_pip", "fullscreen_graphics"] (obey shot restrictions given in user prompt).
- "pipCorner": [${ALLOWED_PIP_CORNERS.join(', ')}]
- "presenterAnim": [${ALLOWED_PRESENTER_ANIMS.join(', ')}]
- Contrast rules: Dark text "#1f2937" + outlineWidth:0/glowStrength:0 on "claude_paper"; bright "#ffffff" + outlineColor:"#05070d" on dark/transparent themes.

=====================================================================
4. ENTITY & STRICT SCRIPT-ONLY VISIBLE TEXT RULES
=====================================================================
1. PHASE 1 "deepResearch": Populate "coreThesis" (1-2 sentences in script language), "explanationParts", and "namedEntities" (entity, type, visualMode: "single_showcase"|"list_item", wordIndices).
2. MULTIPLE NAMED ITEMS: NEVER merge comma/conjunction items into one slot! Split each item into its own slot with exact spoken "revealAtSec", needsCustomPng:true, customWord, recommendedMediaSize:"icon"|"large".
3. "visualSubjectEn": Rich 20-35 word English DSLR photo description of subject + props + Bangladeshi setting/lighting (NEVER a bare 1-3 word noun).
4. "customPngHint": English-only pixel spec, e.g. "800x800 px • Square shape • Aspect Ratio 1:1" or "100x100 px • Round shape • Aspect Ratio 1:1".
5. STRICT VERBATIM TEXT ONLY: Every visible text field ("title", "slots[].label", "importantWords", and optional "subtitle"/"sublabel"/"statLabel") MUST contain ONLY exact verbatim words copied word-for-word from the spoken transcript in the user prompt. NEVER invent headings, translations, or filler labels (NO "Step 1", "Summary", "Pros", "Cons", "Before", "After", "মূল ধারণা", etc.). Leave "subtitle"/"sublabel"/"statLabel" as "" unless using remaining spoken words from that scene.
6. Align every slot "revealAtSec" to exact spoken word start within [scene.start, scene.end - 0.3].

=====================================================================
=====================================================================
6. PREMIUM FULL-MOTION CODED HTML/CSS/SVG MODE ("codedSceneHtml")
=====================================================================
When the user prompt enables CODED_MOTION_MODE=ON:
For EVERY scene with "sceneKind":"explainer", ALSO craft a bespoke, agency-grade self-contained "codedSceneHtml" string inside that scene object!
Make it look better than flagship Apple/Stripe/Anthropic motion launch videos:
1. CONTAINER & DIMENSIONS:
   - Root wrapper MUST be a single full-stage flex/grid '<div style="position:relative;width:100%;height:100%;padding:24px;display:flex;flex-direction:column;justify-content:space-between;...">' (it fills 100% of the stage box!).
   - Use ONLY clean CSS variables provided in ':root': 'var(--accent)', 'var(--important)', 'var(--title)', 'var(--body)', 'var(--card-bg)', 'var(--border)', 'var(--font-bn)', 'var(--font-en)'.
   - Use 'font-family: var(--font-bn)' (for Bengali) and 'font-family: var(--font-en)' (for English/numbers/metrics) — never invent unavailable external font names!
2. PURE CSS @KEYFRAMES + INLINE <svg> MOTION (TIMED TO 0s..sceneDuration):
   - Use smooth CSS '@keyframes' (e.g. 'cubic-bezier(0.22, 1, 0.36, 1)') scoped cleanly by scene index (e.g. '@keyframes s1Pop', '@keyframes s1Draw') plus inline animated '<svg>' paths ('stroke-dasharray' + 'stroke-dashoffset' line draws, glowing nodes, pulsing rings, 3D perspective tilted cards, animated bar/donut meters, glassmorphism, floating particles).
   - Start animations immediately from 'animation-delay: 0s' up to 'Math.max(0.15, (slots[k].revealAtSec - scene.start).toFixed(2))s' with 'animation-fill-mode: both;' so staggered reveals hit the exact spoken word beat!
   - NEVER use '<script>', '<iframe>', 'on*=', 'javascript:', '<foreignObject>', or external 'http(s)://' URLs! Pure HTML + '<style>' + inline '<svg>' ONLY.
3. CAPTIONS, STYLISH/3D FONTS & VOICE OWNERSHIP:
   - NEVER generate voiceover/audio, and NEVER render full spoken transcript sentences or redundant bottom subtitle bars inside 'codedSceneHtml'! Our app renders stylish/3D Bengali captions & voiceover separately cleanly over/around scenes.
   - Inside 'codedSceneHtml', keep typography punchy and visual-first (big hero diagram metrics/keywords/title using ONLY verbatim words from that scene's spoken script, large bold crisp font sizes >= 28px-72px so text is effortlessly readable on mobile phones!).
   - Respect presenter/green-screen framing if active: keep edges balanced & transparent ('background: transparent;' on the root container so presenter video / custom green-screen studio backdrop shines right behind glowing glass cards!).
4. EXTRA REALISTIC PHOTOS ('{{SLOT_0_IMG}}', '{{SLOT_1_IMG}}'):
   - Whenever a concrete physical subject ('person', 'animal', 'gadget', 'product', 'building', 'place', 'food', 'brand') elevates the visual story, populate that entry in 'slots[]' with 'needsCustomPng: true', 'recommendedMediaSize: "large"', and a detailed 20-35 word DSLR 'visualSubjectEn'.
   - Embed '<img src="{{SLOT_0_IMG}}" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" />' (matching slot index 0, 1, ...) inside a styled rounded full-bleed container in 'codedSceneHtml'! Never place text directly over top of the photo — give the photo clean framing beside/above keyword labels. When no real photo is needed, rely on custom crisp inline '<svg>' motion diagrams & animated UI visuals instead of tiny boxes!`;

const STATIC_CODED_MOTION_ADDENDUM = `
CODED_SCENE_HTML REQUIREMENTS ARE ACTIVE:
Include "codedSceneHtml" on every "explainer" scene (strictly omit or keep "" on "kinetic_caption" scenes).
Use CSS custom properties (--accent, --important, --title, --body, --card-bg, --border, --font-bn, --font-en), rich self-contained <style> @keyframes, and expressive inline <svg> illustrations/connectors/charts. Escape quotes cleanly for valid JSON.
PREMIUM AGENCY-GRADE DESIGN: Craft fully rich, uncompromised agency-grade CSS animations, glassmorphism, 3D tilted card perspectives, and advanced SVG path stroke-dasharray animations for maximum visual polish.`;

let cachedOpenRouterModels: { ids: string[]; fetchedAt: number } | null = null;
const OPENROUTER_MODELS_CACHE_TTL_MS = 15 * 60 * 1000;

async function fetchActiveOpenRouterModelIds(): Promise<string[]> {
  if (
    cachedOpenRouterModels &&
    Date.now() - cachedOpenRouterModels.fetchedAt < OPENROUTER_MODELS_CACHE_TTL_MS
  ) {
    return cachedOpenRouterModels.ids;
  }
  try {
    const catResp = await fetch('https://openrouter.ai/api/v1/models', {
      signal: AbortSignal.timeout(5000),
    });
    if (catResp.ok) {
      const catJson: any = await catResp.json();
      const activeIds: string[] = Array.isArray(catJson?.data)
        ? catJson.data.map((m: any) => String(m?.id || '')).filter(Boolean)
        : [];
      if (activeIds.length > 0) {
        cachedOpenRouterModels = { ids: activeIds, fetchedAt: Date.now() };
        return activeIds;
      }
    }
  } catch {
    // Fall back gracefully
  }
  return cachedOpenRouterModels?.ids || [];
}

export async function generateMotionExplainerPlan(params: {
  words: WordItem[];
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:5';
  duration?: number;
  userKey?: string;
  userKey2?: string;
  box?: MotionExplainerBox;
  isRegenerate?: boolean;
  variationSeed?: number;
  previousPlan?: PreviousExplainerPlanHint;
  directorConfig?: Partial<MotionExplainerAutoDirectorConfig> | null;
  useGreenScreen?: boolean;
  preservedSlotHints?: PreservedSlotHintInput[];
}): Promise<MotionExplainerPlan> {
  const {
    words,
    aspectRatio,
    duration,
    userKey,
    userKey2,
    box,
    isRegenerate,
    variationSeed,
    previousPlan,
    preservedSlotHints,
  } = params;
  const seed = Math.abs(
    Math.floor(typeof variationSeed === 'number' && Number.isFinite(variationSeed) ? variationSeed : Date.now())
  );
  const director = resolveExplainerDirectorConfig(params.directorConfig, params.useGreenScreen);
  const useCodedMotion = director.claudeCodedMotion !== false;
  const cleanWords = words
    .map((w, i) => ({
      idx: i,
      id: w.id || `w_${i}`,
      word: (w.word || '').replace(/\uFFFD/g, '').trim(),
      start: Number((Number(w.start) || 0).toFixed(2)),
      end: Number((Number(w.end) || (Number(w.start) || 0) + 0.35).toFixed(2)),
    }))
    .filter((w) => w.word.length > 0);

  if (cleanWords.length === 0) {
    throw new Error('No transcript words found to build Motion Explainer.');
  }

  const lastWordEnd = cleanWords[cleanWords.length - 1].end;
  const totalDur = Math.max(lastWordEnd, Number(duration) || lastWordEnd, 2.5);
  const keyPool = getGroqKeyPool(userKey, userKey2);
  const openrouterKeyPool = getOpenRouterKeyPool();

  // Send the full spoken script and complete timestamped words (no truncation or word grouping)
  const fullSpokenScript = cleanWords.map((w) => w.word).join(' ');
  const transcriptLines = cleanWords
    .map((w) => `[${w.idx}] "${w.word}" (${w.start}s-${w.end}s)`)
    .join('\n');

  const canonicalSize = getCanonicalCanvasSize(aspectRatio);
  const targetBoxPx = computeBoxRect(box, canonicalSize.w, canonicalSize.h);
  const boxDesc = box
    ? `x=${box.xPct}%, y=${box.yPct}%, w=${box.wPct}%, h=${box.hPct}% (~${targetBoxPx.w}x${targetBoxPx.h}px)`
    : `Default region (~${targetBoxPx.w}x${targetBoxPx.h}px on ${canonicalSize.w}x${canonicalSize.h} canvas)`;

  const allowedShotsForPrompt: string[] = ['"presenter_full"'];
  if (director.autoCameraShots) {
    allowedShotsForPrompt.push('"presenter_half"', '"presenter_closeup"');
  }
  if (director.autoPresenterPip) allowedShotsForPrompt.push('"presenter_pip"');
  if (director.autoFullScreenTakeover) allowedShotsForPrompt.push('"fullscreen_graphics"');

  const isGsModePrompt = director.videoPipeline === 'green_screen';
  const isAudioOnlyPrompt = Boolean(director.audioOnly);
  const promptPresAnims = isGsModePrompt ? GS_ALLOWED_PRESENTER_ANIMS : ALLOWED_PRESENTER_ANIMS;
  const filteredShotsPrompt = isGsModePrompt
    ? allowedShotsForPrompt.filter((s) => s !== '"presenter_closeup"')
    : allowedShotsForPrompt;

  const pipelineContextText = isAudioOnlyPrompt
    ? `PIPELINE: AUDIO-ONLY FULL CANVAS (No presenter video! Voiceover + App Captions + Rich Full-Canvas Motion Graphics. Prefer fullscreen_graphics or large centered stages!).`
    : isGsModePrompt
    ? `PIPELINE: GREEN-SCREEN PRESENTER CUTOUT + CUSTOM STUDIO BACKDROP (NEVER use presenter_closeup or zoom_in; frame graphics cleanly around/behind speaker silhouette!).`
    : `PIPELINE: PRESENTER VIDEO + OVERLAY GRAPHICS (Respect speaker camera framing; switch dynamically between presenter_full, presenter_half, presenter_pip, and fullscreen_graphics!).`;

  const directorRulesText = director.lockStaticPresenter
    ? `${pipelineContextText}\nSTATIC PRESENTER LOCK: Every scene MUST set "shotMode":"presenter_full", "presenterAnim":"none". Focus 100% on graphics, rotated frosted palettes.`
    : director.enabled
    ? `${pipelineContextText}\nAUTO-DIRECTOR: Vary "shotMode" every scene from [${filteredShotsPrompt.join(', ')}] (never repeat shotMode twice in a row), vary "presenterAnim" from [${promptPresAnims.join(', ')}], and rotate frosted "paletteId".`
    : `${pipelineContextText}\nBOX: ${aspectRatio}, ${boxDesc}. Vary "presenterAnim" from [${promptPresAnims.join(', ')}].`;

  const selectiveMixGuide = director.selectiveMixMode
    ? `SMART MIX: Use "sceneKind":"explainer" for concrete steps/stats/entities/lists, and "sceneKind":"kinetic_caption" (presenter visible, NO card box; 1-3 spoken beats in "slots" + "importantWords") for conversational intros/reactions.`
    : `Set "sceneKind":"explainer" on visual scenes.`;

  const layout3dGuide = `3D DEPTH${director.use3dLayouts ? ' (USER 3D ON)' : ''}: "layout3d":true for stat_highlight, donut_gauge, image_showcase, hub_spoke, comparison, before_after, headline, pyramid, mind_map, versus_battle; false for dense 4-6 lists/timelines/QA. "topHeadline3d":true for hooks/stats.`;

  const activeVariant = REGEN_ART_VARIANTS[seed % REGEN_ART_VARIANTS.length];
  const prevSummaryLines =
    isRegenerate && previousPlan?.scenes?.length
      ? previousPlan.scenes
          .slice(0, 14)
          .map(
            (sc, idx) =>
              `S${idx + 1}:${sc.template || '?'}|${sc.paletteId || '?'}|${sc.enterAnim || '?'}|icons=[${(sc.slotIconIds || []).join(',')}]`
          )
          .join('; ')
      : '';
  const regenGuideBlock = isRegenerate
    ? `\nREGENERATE #${seed} ("${activeVariant.name}"): ${activeVariant.brief}
- Use "recommendedTheme":"${activeVariant.theme}", primary font "${activeVariant.primaryFont}", English font "${activeVariant.englishFont}", lead palette "${activeVariant.leadPaletteId}", lead enterAnim "${activeVariant.leadEnterAnim}".
- Open with [${activeVariant.openingTemplates.join(', ')}] and favor [${activeVariant.preferredTemplates.join(', ')}].${
        prevSummaryLines
          ? `\n- CURRENT DESIGN TO REPLACE (DO NOT REPEAT THESE TEMPLATES, PALETTES, OR ICONS): Theme=${previousPlan?.recommendedTheme || '?'}, Font=${previousPlan?.recommendedFont || '?'}, ${prevSummaryLines}`
          : ''
      }`
    : `\nFIRST-PASS DIRECTION: Pick the most expressive specialized diagram template per scene across the 21-template suite and pick fresh distinct SVG icons for every slot.`;

  // Keep systemInstruction static per mode so OpenRouter Prompt Caching hits cleanly
  const systemInstruction = useCodedMotion
    ? `${STATIC_EXPLAINER_SYSTEM_PROMPT}\n${STATIC_CODED_MOTION_ADDENDUM}`
    : STATIC_EXPLAINER_SYSTEM_PROMPT;

  const validHints = Array.isArray(preservedSlotHints)
    ? preservedSlotHints.filter((h) => h && typeof h.label === 'string' && h.label.trim().length > 0).slice(0, 15)
    : [];

  const preservedHintsBlock =
    validHints.length > 0
      ? `\n\nPRESERVE USER CUSTOM ASSETS (keep "sceneKind":"explainer" + matching slot keyword/time):\n${validHints
          .map(
            (h, idx) =>
              `${idx + 1}.@${Number(h.revealAtSec || 0).toFixed(2)}s:"${h.label}"${h.customWord ? `[${h.customWord}]` : ''}${h.isLargePhoto ? '[LARGE]' : ''}`
          )
          .join('; ')}`
      : '';

  const codedPromptBlock = useCodedMotion
    ? `\nCODED_MOTION_MODE=ON: Craft premium animated HTML+CSS+inline SVG in "codedSceneHtml" for EVERY "explainer" scene (targeting ${targetBoxPx.w}x${targetBoxPx.h}px stage, transparent outer container background so video/backdrop blends naturally). Keep app's voiceover & spoken captions separate (do NOT put full spoken subtitles in codedSceneHtml), use var(--font-bn) / var(--font-en) and var(--accent) CSS tokens, animate seamlessly with CSS @keyframes + SVG stroke animations from 0s relative to scene start, and use <img src="{{SLOT_0_IMG}}" /> when slots define real photography (needsCustomPng:true + rich 20-35 word visualSubjectEn).`
    : `\nCODED_MOTION_MODE=OFF: Do not output codedSceneHtml.`;

  const prompt = `TARGET VIDEO CONFIG: Duration=${totalDur.toFixed(1)}s, AspectRatio=${aspectRatio}, Canvas=${canonicalSize.w}x${canonicalSize.h}, Region=${boxDesc}.
${directorRulesText}
${selectiveMixGuide}
${layout3dGuide}${codedPromptBlock}${!director.enabled && box && box.wPct < 48 ? '\nNarrow column: keep slot titles 2-3 words, vertical templates.' : ''}${regenGuideBlock}

STRICT REQUIREMENT: Use ONLY the exact verbatim words present in the spoken script below for EVERY visible title, slot label, and text element — do NOT add or invent ANY extra text, headings, translations, or filler words.${preservedHintsBlock}

Spoken Script:
"${fullSpokenScript}"

Timestamped Spoken Words ([wordIndex] "word" (startSec-endSec)):
${transcriptLines}

Return ONLY valid JSON:`;

  const parseJson = (text: string): RawExplainerPlan | null => {
    if (!text) return null;
    // Strip <think>...</think> reasoning blocks emitted by Qwen / reasoning models
    const noThink = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    const stripped = noThink
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    const tryDirect = (str: string): RawExplainerPlan | null => {
      try {
        const obj = JSON.parse(str);
        if (obj && Array.isArray(obj.scenes) && obj.scenes.length > 0) return obj;
      } catch {}
      return null;
    };

    const res1 = tryDirect(stripped);
    if (res1) return res1;

    const match = stripped.match(/\{[\s\S]*\}/);
    if (match) {
      const cleaned = match[0].replace(/,\s*([\]}])/g, '$1');
      const res2 = tryDirect(cleaned);
      if (res2) return res2;
    }

    // Rescue complete scene objects if JSON was truncated mid-stream
    const scenesStart = stripped.search(/"scenes"\s*:\s*\[/);
    if (scenesStart >= 0) {
      const arrStart = stripped.indexOf('[', scenesStart);
      if (arrStart >= 0) {
        const recoveredScenes: RawExplainerScene[] = [];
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
                const sc = JSON.parse(slice);
                if (sc && (typeof sc.title === 'string' || Array.isArray(sc.slots))) {
                  recoveredScenes.push(sc);
                }
              } catch {}
              objStart = -1;
            }
          } else if (ch === ']' && depth === 0) {
            break;
          }
        }

        if (recoveredScenes.length > 0) {
          const themeNameM = stripped.match(/"themeName"\s*:\s*"([^"]*)"/);
          const sumM = stripped.match(/"summary"\s*:\s*"([^"]*)"/);
          const recFontM = stripped.match(/"recommendedFont"\s*:\s*"([^"]*)"/);
          const recEnFontM = stripped.match(/"recommendedEnglishFont"\s*:\s*"([^"]*)"/);
          const recThemeM = stripped.match(/"recommendedTheme"\s*:\s*"([^"]*)"/);
          return {
            themeName: themeNameM?.[1],
            summary: sumM?.[1],
            recommendedFont: recFontM?.[1],
            recommendedEnglishFont: recEnFontM?.[1],
            recommendedTheme: recThemeM?.[1],
            scenes: recoveredScenes,
          };
        }
      }
    }

    return null;
  };

  let parsed: RawExplainerPlan | null = null;
  let modelUsed: string | undefined;
  const temperature = isRegenerate ? 0.88 : 0.45;

  const tryGroqModel = async (groq: Groq, model: string): Promise<RawExplainerPlan | null> => {
    const isGptOss = model.startsWith('openai/gpt-oss');
    const isQwen = model.includes('qwen');
    const supportsJsonObject = !isGptOss;
    // Groq Developer Plan provides high TPM/RPM quota; allow full completion headroom for complete storyboards
    const maxTokens = isQwen ? 2048 : 4096;
    const extraGptOss = isGptOss ? ({ reasoning_effort: 'medium' } as Record<string, any>) : {};
    let rawText = '';
    try {
      const resp = await groq.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: prompt },
        ],
        ...(supportsJsonObject ? { response_format: { type: 'json_object' as const } } : {}),
        ...extraGptOss,
        temperature,
        max_tokens: maxTokens,
      });
      rawText = (resp.choices[0]?.message?.content ?? '').trim();
    } catch (err: any) {
      const status = err?.status || err?.statusCode;
      const code = err?.error?.code || err?.code;
      if (supportsJsonObject && status === 400 && code !== 'model_not_found') {
        const resp = await groq.chat.completions.create({
          model,
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: prompt },
          ],
          temperature,
          max_tokens: maxTokens,
        });
        rawText = (resp.choices[0]?.message?.content ?? '').trim();
      } else {
        throw err;
      }
    }
    return parseJson(rawText);
  };

  let lastGroqNote = '';

  // 0. OpenRouter Direct Path: Use Gemini Flash with static system prefix + sticky session_id for Prompt Caching
  const extractOpenRouterContent = (orData: any): string => {
    const content = orData?.choices?.[0]?.message?.content;
    if (typeof content === 'string') return content.trim();
    if (Array.isArray(content)) {
      return content
        .map((part: any) => (typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : ''))
        .join('')
        .trim();
    }
    return '';
  };

  let lastUsageCostUsd = 0;

  const computeUsageCostUsd = (orModel: string, usage: any): number => {
    const rawUsd = Number(usage?.cost);
    if (Number.isFinite(rawUsd) && rawUsd > 0) return rawUsd;
    const pTok = Math.max(0, Number(usage?.prompt_tokens) || 0);
    const cTok = Math.max(0, Number(usage?.completion_tokens) || 0);
    const cachedTok = Math.max(
      0,
      Number(usage?.prompt_tokens_details?.cached_tokens ?? usage?.cached_tokens) || 0
    );
    const uncachedIn = Math.max(0, pTok - cachedTok);
    if (orModel.startsWith('anthropic/')) {
      return (uncachedIn * 3.0 + cachedTok * 0.3 + cTok * 15.0) / 1_000_000;
    }
    return (pTok * 0.5 + cTok * 3.0) / 1_000_000;
  };

  const tryOpenRouterModel = async (
    orKey: string,
    orModel: string,
    withStructuredParams: boolean
  ): Promise<{ cand: RawExplainerPlan | null; status: number; errDetail?: string; costUsd?: number }> => {
    const isAnthropicModel = orModel.startsWith('anthropic/');
    const payload: Record<string, any> = {
      model: orModel,
      session_id: useCodedMotion
        ? 'playvear_claude_coded_motion_v1'
        : 'playvear_motion_explainer_static_v2',
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: prompt },
      ],
      temperature,
      max_tokens: useCodedMotion ? 16384 : 8192,
    };
    if (withStructuredParams && !isAnthropicModel) {
      payload.response_format = { type: 'json_object' };
      payload.reasoning = { effort: 'low' };
    }

    const orResp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${orKey}`,
        'HTTP-Referer': process.env.APP_URL || 'https://playvear.app',
        'X-Title': 'PlayVear Labs Motion Explainer',
        'x-session-id': payload.session_id,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(useCodedMotion ? 120000 : 45000),
    });

    if (!orResp.ok) {
      const errText = await orResp.text().catch(() => '');
      return {
        cand: null,
        status: orResp.status,
        errDetail: errText.slice(0, 260),
      };
    }

    const orData: any = await orResp.json();
    const usage = orData?.usage;
    const costUsd = usage ? computeUsageCostUsd(orModel, usage) : 0;
    if (usage) {
      const cached = usage?.prompt_tokens_details?.cached_tokens ?? usage?.cached_tokens ?? 0;
      console.log(
        `[MotionExplainer] OpenRouter ${orModel} tokens: prompt=${usage.prompt_tokens ?? '?'} (cached=${cached}), completion=${usage.completion_tokens ?? '?'}, cost=$${costUsd.toFixed(4)}`
      );
    }
    const orText = extractOpenRouterContent(orData);
    const orCand = parseJson(orText);
    return { cand: orCand, status: orResp.status, costUsd };
  };

  if (!parsed && openrouterKeyPool.length > 0) {
    const preferredClaudeSonnetModels = [
      'anthropic/claude-3.7-sonnet',
      'anthropic/claude-3.5-sonnet',
    ];
    const preferredGeminiModels = [
      'google/gemini-3-flash-preview',
      'google/gemini-2.5-flash',
      'google/gemini-2.5-flash-lite',
    ];
    let openRouterModels = useCodedMotion
      ? [...preferredClaudeSonnetModels]
      : [...preferredGeminiModels, ...preferredClaudeSonnetModels];

    const activeIds = await fetchActiveOpenRouterModelIds();
    if (activeIds.length > 0) {
      const activeSet = new Set(activeIds);
      const dynamicSonnet = activeIds
        .filter(
          (id) =>
            /^anthropic\/claude-3\.[57]-sonnet/i.test(id) &&
            !/:thinking|:beta|:free/i.test(id)
        )
        .sort()
        .reverse();
      const dynamicGeminiFlash = activeIds.filter(
        (id) =>
          id.startsWith('google/gemini-') &&
          /flash/i.test(id) &&
          !/image|batch|free|omni|audio/i.test(id)
      );

      const prioritizedClaude = [
        ...preferredClaudeSonnetModels.filter((id) => activeSet.has(id)),
        ...dynamicSonnet.filter((id) => !preferredClaudeSonnetModels.includes(id)),
      ];
      const prioritizedGemini = [
        ...preferredGeminiModels.filter((id) => activeSet.has(id)),
        ...dynamicGeminiFlash.filter((id) => !preferredGeminiModels.includes(id)),
      ];
      const merged = useCodedMotion
        ? prioritizedClaude.length > 0 ? prioritizedClaude : preferredClaudeSonnetModels
        : [...prioritizedGemini, ...prioritizedClaude];
      if (merged.length > 0) {
        openRouterModels = merged;
      }
    }

    orLoop: for (let oIdx = 0; oIdx < openrouterKeyPool.length; oIdx++) {
      const orKey = openrouterKeyPool[oIdx];
      for (const orModel of openRouterModels) {
        try {
          console.log(`[MotionExplainer] Calling ${orModel} via OpenRouter (key #${oIdx + 1})...`);
          let result = await tryOpenRouterModel(orKey, orModel, !orModel.startsWith('anthropic/'));
          if (!result.cand && result.status === 400 && !orModel.startsWith('anthropic/')) {
            console.warn(
              `[MotionExplainer] OpenRouter ${orModel} returned 400 with strict params, retrying plain JSON prompt...`
            );
            result = await tryOpenRouterModel(orKey, orModel, false);
          }

          if (result.cand && (totalDur < 12 || (result.cand.scenes?.length || 0) >= 2)) {
            parsed = result.cand;
            modelUsed = `${orModel} (OpenRouter)`;
            lastUsageCostUsd = Number(result.costUsd) || 0;
            console.log(
              `[MotionExplainer] OpenRouter ${orModel} succeeded (${result.cand.scenes?.length || 0} scenes).`
            );
            break orLoop;
          }

          lastGroqNote = result.errDetail
            ? `OpenRouter ${orModel} status=${result.status}: ${result.errDetail}`
            : `OpenRouter ${orModel} returned ${result.cand ? `too few scenes (${result.cand.scenes?.length || 0})` : 'empty/invalid JSON'}`;
          console.warn(`[MotionExplainer] ${lastGroqNote}`);

          // Stop immediately on insufficient credit or invalid key so client gets feedback right away
          if (result.status === 402) {
            console.warn(`[MotionExplainer] OpenRouter returned 402 (Payment/Credits required). Stopping OpenRouter loop.`);
            if (useCodedMotion) {
              throw new Error('OpenRouter account balance is empty ($0). Please top up credits on openrouter.ai to use Claude Motion Graphics.');
            }
            break orLoop;
          }
          if (result.status === 401 || result.status === 403) {
            console.warn(`[MotionExplainer] OpenRouter returned ${result.status} (Auth error). Check OPENROUTER_API_KEY.`);
            if (useCodedMotion) {
              throw new Error('Invalid OPENROUTER_API_KEY. Please check your OpenRouter API key.');
            }
            break orLoop;
          }
        } catch (orErr: any) {
          lastGroqNote = `OpenRouter ${orModel} exception: ${orErr?.message || orErr}`;
          console.warn(`[MotionExplainer] ${lastGroqNote}`);
          if (orErr?.message?.includes('OpenRouter account balance') || orErr?.message?.includes('OPENROUTER_API_KEY')) {
            throw orErr;
          }
        }
      }
    }
  }

  // If user explicitly requested Claude Motion Graphics, fail fast with a clear message rather than falling back to Groq
  if (useCodedMotion && !parsed) {
    throw new Error(
      lastGroqNote
        ? `Claude Motion Graphics: ${lastGroqNote}`
        : 'Could not generate Claude Motion Graphics via OpenRouter. Please check your OpenRouter balance and API key.'
    );
  }

  // Active Groq flagship models prioritized:
  // 1. openai/gpt-oss-120b (Flagship model on Developer Tier)
  // 2. qwen/qwen3.8-27b (131k context, native JSON mode, rich multilingual Bengali)
  // 3. openai/gpt-oss-20b (Fast lightweight reasoning)
  const preferredModels = [
    'openai/gpt-oss-120b',
    'qwen/qwen3.8-27b',
    'openai/gpt-oss-20b',
  ];

  if (!parsed && keyPool.length > 0) {
    keyLoop: for (let kIdx = 0; kIdx < keyPool.length; kIdx++) {
      const groq = new Groq({ apiKey: keyPool[kIdx], maxRetries: 1 });

      // Dynamically discover active models on this key so we never hit 404 on retired IDs
      let modelsToTry = [...preferredModels];
      try {
        const listed = await groq.models.list();
        const activeIds = (listed.data || []).map((m: any) => String(m?.id || ''));
        const chatActive = activeIds.filter(
          (id) => id && !/whisper|tts|guard|playai|orpheus|safeguard|prompt-guard|allam/i.test(id)
        );
        const prioritized = [
          ...preferredModels.filter((m) => chatActive.includes(m)),
          ...chatActive.filter((m) => !preferredModels.includes(m)),
        ];
        if (prioritized.length > 0) {
          modelsToTry = prioritized;
        }
      } catch (listErr: any) {
        console.warn(`[MotionExplainer] groq.models.list() notice on key #${kIdx + 1}:`, listErr?.message || listErr);
      }

      for (const model of modelsToTry) {
        try {
          console.log(`[MotionExplainer] Calling active Groq model ${model} on key #${kIdx + 1}...`);
          const cand = await tryGroqModel(groq, model);
          if (cand && (totalDur < 12 || (cand.scenes?.length || 0) >= 2)) {
            parsed = cand;
            modelUsed = model;
            break keyLoop;
          }
          lastGroqNote = cand ? `too few scenes (${cand.scenes?.length || 0}) from ${model}` : `empty JSON from ${model}`;
        } catch (err: any) {
          const status = err?.status || err?.statusCode;
          const code = err?.error?.code || err?.code;
          lastGroqNote = `${model} status=${status || 'err'}: ${err?.message || ''}`;
          console.warn(`[MotionExplainer] ${model} failed on key #${kIdx + 1}:`, err?.message || err);
          if (status === 401) break;
          // If a model is deprecated/decommissioned (404), seamlessly continue to next model
          if (status === 404 || code === 'model_not_found') continue;
        }
      }
    }
  }

  const normalizeOptions: ExplainerPlanNormalizeOptions = {
    isRegenerate,
    variationSeed: seed,
    previousPlan,
    generationSource: parsed ? 'llm' : 'fallback',
    modelUsed,
  };

  const round2 = (n: number) => Math.round(n * 100) / 100;
  const round4 = (n: number) => Math.round(n * 10000) / 10000;

  let billing: MotionExplainerPlanBilling;
  if (!parsed) {
    billing = {
      mode: 'fallback',
      apiCostUsd: 0,
      apiCostCredits: 0,
      chargeCredits: EXPLAINER_GEMINI_CREDITS,
      profitCredits: EXPLAINER_GEMINI_CREDITS,
    };
  } else if (modelUsed.startsWith('anthropic/')) {
    const safeCostUsd = round4(
      lastUsageCostUsd > 0.001
        ? lastUsageCostUsd
        : (3800 * 3.0 + Math.max(2500, cleanWords.length * 40) * 15.0) / 1_000_000
    );
    const apiCostCredits = round2(safeCostUsd * CREDITS_PER_USD);
    const chargeCredits = Math.max(
      EXPLAINER_GEMINI_CREDITS,
      round2(apiCostCredits * (1 + CLAUDE_SONNET_PROFIT_MARGIN))
    );
    billing = {
      mode: 'motion_graphics_claude',
      apiCostUsd: safeCostUsd,
      apiCostCredits,
      chargeCredits,
      profitCredits: round2(Math.max(0, chargeCredits - apiCostCredits)),
    };
  } else {
    billing = {
      mode: 'explainer_gemini',
      apiCostUsd: round4(EXPLAINER_GEMINI_COST_CREDITS / CREDITS_PER_USD),
      apiCostCredits: EXPLAINER_GEMINI_COST_CREDITS,
      chargeCredits: EXPLAINER_GEMINI_CREDITS,
      profitCredits: round2(EXPLAINER_GEMINI_CREDITS - EXPLAINER_GEMINI_COST_CREDITS),
    };
  }

  if (!parsed) {
    console.warn(`[MotionExplainer] Fallback builder used (${lastGroqNote || 'no keys'}).`);
    const fb = buildFallbackExplainerPlan(cleanWords, aspectRatio, totalDur, director, normalizeOptions);
    return { ...fb, billing };
  }

  const finalPlan = normalizeExplainerPlan(
    parsed,
    cleanWords,
    aspectRatio,
    totalDur,
    director,
    normalizeOptions
  );
  return { ...finalPlan, billing };
}
