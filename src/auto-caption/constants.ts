import {
  FontOption,
  MotionExplainerAutoDirectorConfig,
  MotionExplainerBox,
  MotionExplainerTheme,
  SubtitleStyle,
} from './types';

export const DEFAULT_MOTION_EXPLAINER_DIRECTOR: MotionExplainerAutoDirectorConfig = {
  enabled: true,
  videoPipeline: 'normal',
  autoCameraShots: true,
  autoFullScreenTakeover: true,
  autoPresenterPip: true,
  autoDynamicColors: true,
  autoKineticZoom: true,
  selectiveMixMode: false,
  use3dLayouts: false,
  lockStaticPresenter: false,
  claudeCodedMotion: true,
};

export const BENGALI_FONTS: FontOption[] = [
  {
    key: 'Hind Siliguri',
    name: 'Hind Siliguri',
    cssClass: 'font-hind',
    description: 'Clean, modern, and viral reels style',
  },
  {
    key: 'Noto Sans Bengali',
    name: 'Noto Sans Bengali',
    cssClass: 'font-noto',
    description: 'High legibility, crisp and geometric',
  },
  {
    key: 'Noto Serif Bengali',
    name: 'Noto Serif Bengali',
    cssClass: 'font-noto-serif',
    description: 'Editorial newspaper & documentary serif',
  },
  {
    key: 'Anek Bangla',
    name: 'Anek Bangla',
    cssClass: 'font-anek',
    description: 'Ultra bold, punchy Shorts typography',
  },
  {
    key: 'Tiro Bangla',
    name: 'Tiro Bangla',
    cssClass: 'font-tiro',
    description: 'Aesthetic, elegant serif character',
  },
  {
    key: 'Galada',
    name: 'Galada',
    cssClass: 'font-galada',
    description: 'Artistic cursive, stylish & expressive',
  },
  {
    key: 'Li Sweet Shreyam Unicode',
    name: 'Sweet Shreyam',
    cssClass: 'font-sweet-shreyam',
    description: 'Stylish Bengali display by Swarup Giri',
  },
  {
    key: 'Li Alinur Subas Unicode',
    name: 'Alinur Subash',
    cssClass: 'font-alinur-subas',
    description: 'Elegant Bengali typography by Md. Alinur Islam',
  },
  {
    key: 'Baloo Da 2',
    name: 'Baloo Da 2',
    cssClass: 'font-baloo',
    description: 'Round, bouncy & playful kinetic pop (Kurzgesagt style)',
  },
  {
    key: 'Ador Noakhali',
    name: 'Ador Noakhali',
    cssClass: 'font-ador-noakhali',
    description: 'Lipighor ultra-heavy display bold hook (Reels & Shorts)',
  },
  {
    key: 'Charukola Unicode',
    name: 'Charukola Unicode',
    cssClass: 'font-charukola',
    description: 'Artistic royal traditional & documentary aesthetic',
  },
  {
    key: 'Kalpurush',
    name: 'Kalpurush',
    cssClass: 'font-kalpurush',
    description: 'Classic high-legibility editorial serif & literature',
  },
  {
    key: 'Mina',
    name: 'Mina',
    cssClass: 'font-mina',
    description: 'Clean geometric minimalist tech & SaaS explainer',
  },
];

export const ENGLISH_FONT_KEYS = [
  'Poppins',
  'JetBrains Mono',
  'Noto Sans Display',
  'DejaVu Serif',
  'Liberation Sans',
] as const;

export const COLOR_PALETTE = [
  { name: 'Neon Cyan', hex: '#00f5d4' },
  { name: 'Neon Magenta', hex: '#f72585' },
  { name: 'Electric Yellow', hex: '#ffe600' },
  { name: 'Cyber Green', hex: '#39ff14' },
  { name: 'Pure White', hex: '#ffffff' },
  { name: 'Sky Cyan', hex: '#38bdf8' },
];

export const RING_COLOR_PALETTE = [
  { name: 'Neon Cyan', hex: '#00f5d4' },
  { name: 'Neon Magenta', hex: '#f72585' },
  { name: 'Electric Yellow', hex: '#ffe600' },
  { name: 'Cyber Green', hex: '#39ff14' },
  { name: 'Fiery Orange', hex: '#ff6b00' },
  { name: 'Royal Purple', hex: '#a855f7' },
  { name: 'Sky Blue', hex: '#38bdf8' },
  { name: 'Chrome White', hex: '#ffffff' },
];

export const HEADLINE_TEXT_COLORS = [
  { name: 'Pure White', hex: '#ffffff' },
  { name: 'Black', hex: '#000000' },
  { name: 'Red', hex: '#ff1e1e' },
  { name: 'Green', hex: '#22c55e' },
  { name: 'Rose', hex: '#f43f5e' },
  { name: 'Blue', hex: '#3b82f6' },
  { name: 'Direct Blue', hex: '#0047ff' },
  { name: 'Electric Yellow', hex: '#ffe600' },
  { name: 'Neon Cyan', hex: '#00f5d4' },
  { name: 'Warm Gold', hex: '#ffb703' },
  { name: 'Hot Pink', hex: '#f72585' },
  { name: 'Cyber Green', hex: '#39ff14' },
  { name: 'Sky Blue', hex: '#38bdf8' },
];

export const HEADLINE_OUTLINE_COLORS = [
  { name: 'Black', hex: '#000000' },
  { name: 'Obsidian Black', hex: '#05070d' },
  { name: 'Red', hex: '#ff1e1e' },
  { name: 'Green', hex: '#22c55e' },
  { name: 'Rose', hex: '#f43f5e' },
  { name: 'Blue', hex: '#3b82f6' },
  { name: 'Direct Blue', hex: '#0047ff' },
  { name: 'Midnight Navy', hex: '#0f172a' },
  { name: 'Deep Crimson', hex: '#7f1d1d' },
  { name: 'Royal Indigo', hex: '#1e1b4b' },
  { name: 'Emerald Dark', hex: '#064e3b' },
  { name: 'Crisp White', hex: '#ffffff' },
];

export const HEADLINE_GLOW_COLORS = [
  { name: 'Black', hex: '#000000' },
  { name: 'Red', hex: '#ff1e1e' },
  { name: 'Green', hex: '#22c55e' },
  { name: 'Rose', hex: '#f43f5e' },
  { name: 'Blue', hex: '#3b82f6' },
  { name: 'Direct Blue', hex: '#0047ff' },
  { name: 'Neon Cyan', hex: '#00f5d4' },
  { name: 'Electric Yellow', hex: '#ffe600' },
  { name: 'Neon Magenta', hex: '#f72585' },
  { name: 'Cyber Green', hex: '#39ff14' },
  { name: 'Fiery Orange', hex: '#ff6b00' },
  { name: 'Royal Purple', hex: '#a855f7' },
  { name: 'Sky Blue', hex: '#38bdf8' },
];

export const DEFAULT_STYLE: SubtitleStyle = {
  fontFamily: 'Hind Siliguri',
  fontSize: 42,
  activeColor: '#00f5d4', // 80% dominant Neon Cyan
  baseColor: '#ffffff',
  outlineColor: '#05070d',
  outlineWidth: 5,
  glowColor: '#00f5d4',
  glowSize: 14,
  topHeadline3d: false,
  glowEffect: 'neon',
  highlightStyle: 'pop',
  position: 'bottom',
  wordsPerScreen: 3,
  animationMode: 'standard',
  ringColor: '#00f5d4',
  paragraphReveal: 'fade',
  paragraphAlign: 'center',
  paragraphBackdrop: false,
  resolution: '1080p',
  aiCaptionFormat: 'small',
  aiPopMode: 'auto',
  aiUseLighting: false,
  autoDynamicZoom: false,
  autoMixEnglish: false,
  autoEmojiPop: false,
  highlighterMarker: false,
  offerCardTheme: 'ruby',
  podcastSpeaker1Name: 'Host',
  podcastSpeaker2Name: 'Guest',
  podcastSpeaker1Color: '#00f5d4',
  podcastSpeaker2Color: '#f72585',
  useGreenScreen: false,
  greenScreenBgType: 'gradient',
  greenScreenBgColor: '#0f172a',
  greenScreenBgColor2: '#1e1b4b',
  greenScreenBgBlur: 0,
  greenScreenKeyColor: 'auto',
  greenScreenSimilarity: 0.08,
  greenScreenBlend: 0.08,
  greenScreenYPercent: 36,
  greenScreenTextXPercent: 50,
  greenScreenScale: 1.0,
  greenScreenOffsetX: 0,
  greenScreenOffsetY: 0,
  motionExplainerTheme: 'glass_dark',
  motionExplainerBox: { xPct: 6, yPct: 12, wPct: 88, hPct: 54 },
  motionExplainerBehindPresenter: false,
  motionExplainerDirector: { ...DEFAULT_MOTION_EXPLAINER_DIRECTOR },
};

export function getMotionExplainerPresetsForAspect(
  aspectType: '9:16' | '16:9' | '1:1' | '4:5'
): Array<{
  id: string;
  label: string;
  box: MotionExplainerBox;
}> {
  if (aspectType === '16:9') {
    return [
      { id: 'left_split', label: 'Left Side (56%)', box: { xPct: 4, yPct: 10, wPct: 56, hPct: 80 } },
      { id: 'right_split', label: 'Right Side (56%)', box: { xPct: 40, yPct: 10, wPct: 56, hPct: 80 } },
      { id: 'center_card', label: 'Center Stage', box: { xPct: 14, yPct: 12, wPct: 72, hPct: 76 } },
      { id: 'top_card', label: 'Top Wide', box: { xPct: 8, yPct: 6, wPct: 84, hPct: 54 } },
      { id: 'bottom_card', label: 'Lower Third', box: { xPct: 8, yPct: 42, wPct: 84, hPct: 52 } },
      { id: 'fullscreen', label: 'Full Screen', box: { xPct: 3, yPct: 5, wPct: 94, hPct: 90 } },
    ];
  }
  if (aspectType === '1:1') {
    return [
      { id: 'top_card', label: 'Top Focus (88%)', box: { xPct: 6, yPct: 8, wPct: 88, hPct: 52 } },
      { id: 'center_card', label: 'Center Card', box: { xPct: 6, yPct: 18, wPct: 88, hPct: 62 } },
      { id: 'bottom_card', label: 'Bottom Card', box: { xPct: 6, yPct: 40, wPct: 88, hPct: 52 } },
      { id: 'left_split', label: 'Left Split (56%)', box: { xPct: 4, yPct: 10, wPct: 56, hPct: 80 } },
      { id: 'right_split', label: 'Right Split (56%)', box: { xPct: 40, yPct: 10, wPct: 56, hPct: 80 } },
      { id: 'fullscreen', label: 'Full Screen', box: { xPct: 3, yPct: 4, wPct: 94, hPct: 92 } },
    ];
  }
  if (aspectType === '4:5') {
    return [
      { id: 'top_card', label: 'Top Feed (88%)', box: { xPct: 6, yPct: 9, wPct: 88, hPct: 50 } },
      { id: 'center_card', label: 'Center Card', box: { xPct: 6, yPct: 18, wPct: 88, hPct: 58 } },
      { id: 'bottom_card', label: 'Bottom Card', box: { xPct: 6, yPct: 41, wPct: 88, hPct: 51 } },
      { id: 'left_split', label: 'Left Split (58%)', box: { xPct: 4, yPct: 10, wPct: 58, hPct: 80 } },
      { id: 'right_split', label: 'Right Split (58%)', box: { xPct: 38, yPct: 10, wPct: 58, hPct: 80 } },
      { id: 'fullscreen', label: 'Full Screen', box: { xPct: 3, yPct: 4, wPct: 94, hPct: 92 } },
    ];
  }
  return [
    { id: 'top_card', label: 'Top Stage (88%)', box: { xPct: 6, yPct: 10, wPct: 88, hPct: 48 } },
    { id: 'center_card', label: 'Center Big (88%)', box: { xPct: 6, yPct: 20, wPct: 88, hPct: 54 } },
    { id: 'bottom_card', label: 'Bottom Card', box: { xPct: 6, yPct: 44, wPct: 88, hPct: 48 } },
    { id: 'left_split', label: 'Side Card (62%)', box: { xPct: 4, yPct: 12, wPct: 62, hPct: 56 } },
    { id: 'square_card', label: 'Compact Focus', box: { xPct: 10, yPct: 18, wPct: 80, hPct: 46 } },
    { id: 'fullscreen', label: 'Full Screen', box: { xPct: 3, yPct: 4, wPct: 94, hPct: 92 } },
  ];
}

export const MOTION_EXPLAINER_BOX_PRESETS: Array<{
  id: string;
  label: string;
  box: MotionExplainerBox;
}> = getMotionExplainerPresetsForAspect('9:16');

export const MOTION_EXPLAINER_THEMES: Array<{
  id: MotionExplainerTheme;
  label: string;
  cardBg: string;
  border: string;
  titleColor: string;
  bodyColor: string;
  accentColor: string;
}> = [
  {
    id: 'glass_dark',
    label: 'Frosted Glass',
    cardBg: '#0b111e',
    border: '#38bdf8',
    titleColor: '#ffffff',
    bodyColor: '#e2e8f0',
    accentColor: '#38bdf8',
  },
  {
    id: 'claude_cream',
    label: 'Soft Light Frost',
    cardBg: '#111827',
    border: '#cbd5e1',
    titleColor: '#ffffff',
    bodyColor: '#f1f5f9',
    accentColor: '#38bdf8',
  },
  {
    id: 'obsidian_neon',
    label: 'Champagne Frost',
    cardBg: '#10141f',
    border: '#fbbf24',
    titleColor: '#ffffff',
    bodyColor: '#f8fafc',
    accentColor: '#fbbf24',
  },
  {
    id: 'transparent',
    label: 'Floating Clear',
    cardBg: 'transparent',
    border: 'transparent',
    titleColor: '#ffffff',
    bodyColor: '#f8fafc',
    accentColor: '#38bdf8',
  },
];

export interface MotionExplainerDynamicPalette {
  id: string;
  label: string;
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
  isLightPaper?: boolean;
}

export const MOTION_EXPLAINER_DYNAMIC_PALETTES: MotionExplainerDynamicPalette[] = [
  {
    id: 'cyber_teal',
    label: 'Cyber Teal Glass',
    bg1: '#07131f',
    bg2: '#0b1d2e',
    cardBg: '#0b111e',
    subCardBg: '#131b2e',
    border: '#00f5d4',
    titleColor: '#ffffff',
    bodyColor: '#e2e8f0',
    subTextColor: '#94a3b8',
    accentColor: '#00f5d4',
    importantColor: '#ffe600',
  },
  {
    id: 'claude_paper',
    label: 'Ice Crystal Frost',
    bg1: '#0b1220',
    bg2: '#101a2b',
    cardBg: '#0f172a',
    subCardBg: '#172236',
    border: '#38bdf8',
    titleColor: '#ffffff',
    bodyColor: '#e2e8f0',
    subTextColor: '#94a3b8',
    accentColor: '#38bdf8',
    importantColor: '#fde047',
    isLightPaper: false,
  },
  {
    id: 'obsidian_gold',
    label: 'Champagne Gold Glass',
    bg1: '#0d1017',
    bg2: '#161922',
    cardBg: '#10141f',
    subCardBg: '#181d2a',
    border: '#fbbf24',
    titleColor: '#ffffff',
    bodyColor: '#f8fafc',
    subTextColor: '#cbd5e1',
    accentColor: '#fbbf24',
    importantColor: '#38bdf8',
  },
  {
    id: 'electric_indigo',
    label: 'Crystal Cyan Glass',
    bg1: '#080c14',
    bg2: '#101624',
    cardBg: '#0d1322',
    subCardBg: '#151d30',
    border: '#38bdf8',
    titleColor: '#ffffff',
    bodyColor: '#e0e7ff',
    subTextColor: '#94a3b8',
    accentColor: '#38bdf8',
    importantColor: '#fde047',
  },
  {
    id: 'emerald_pro',
    label: 'Mint Frost Glass',
    bg1: '#080d14',
    bg2: '#0e1824',
    cardBg: '#0d1522',
    subCardBg: '#141e2e',
    border: '#2dd4bf',
    titleColor: '#ffffff',
    bodyColor: '#e6fffa',
    subTextColor: '#99f6e4',
    accentColor: '#2dd4bf',
    importantColor: '#fbbf24',
  },
  {
    id: 'crimson_impact',
    label: 'Rose Quartz Frost',
    bg1: '#090a12',
    bg2: '#121422',
    cardBg: '#0f121d',
    subCardBg: '#181b29',
    border: '#fb7185',
    titleColor: '#ffffff',
    bodyColor: '#fff1f2',
    subTextColor: '#fecdd3',
    accentColor: '#fb7185',
    importantColor: '#fde047',
  },
  {
    id: 'vox_amber',
    label: 'Amber Editorial Glass',
    bg1: '#0a0d14',
    bg2: '#131822',
    cardBg: '#0f131c',
    subCardBg: '#171c28',
    border: '#f59e0b',
    titleColor: '#fefce8',
    bodyColor: '#fde68a',
    subTextColor: '#fbbf24',
    accentColor: '#fbbf24',
    importantColor: '#38bdf8',
  },
  {
    id: 'midnight_violet',
    label: 'Amethyst Frost Glass',
    bg1: '#090b14',
    bg2: '#121524',
    cardBg: '#0f121e',
    subCardBg: '#171a2a',
    border: '#c084fc',
    titleColor: '#ffffff',
    bodyColor: '#ede9fe',
    subTextColor: '#c4b5fd',
    accentColor: '#c084fc',
    importantColor: '#00f5d4',
  },
];

export const GREEN_SCREEN_BG_PRESETS = [
  { id: 'obsidian-indigo', name: 'Studio Indigo', type: 'gradient' as const, color1: '#0f172a', color2: '#312e81' },
  { id: 'midnight-cyan', name: 'Cyber Teal', type: 'gradient' as const, color1: '#042f2e', color2: '#0f172a' },
  { id: 'crimson-noir', name: 'Cinema Crimson', type: 'gradient' as const, color1: '#450a0a', color2: '#090d16' },
  { id: 'royal-violet', name: 'Neon Violet', type: 'gradient' as const, color1: '#2e1065', color2: '#090d16' },
  { id: 'emerald-stage', name: 'Emerald Stage', type: 'gradient' as const, color1: '#064e3b', color2: '#020617' },
  { id: 'gold-slate', name: 'Luxury Amber', type: 'gradient' as const, color1: '#451a03', color2: '#0f172a' },
  { id: 'pure-carbon', name: 'Carbon Black', type: 'solid' as const, color1: '#0b0f17', color2: '#0b0f17' },
  { id: 'deep-cobalt', name: 'Studio Cobalt', type: 'solid' as const, color1: '#0f294a', color2: '#0f294a' },
];

export const STYLE_PRESETS = [
  {
    id: 'playvear-cyan',
    name: 'PlayVear Labs Neon Cyan',
    description: 'Signature glowing cyan with bold pop',
    style: {
      fontFamily: 'Hind Siliguri' as const,
      fontSize: 44,
      activeColor: '#00f5d4',
      baseColor: '#ffffff',
      glowEffect: 'neon' as const,
      highlightStyle: 'pop' as const,
      position: 'bottom' as const,
      wordsPerScreen: 3,
    },
  },
  {
    id: 'cyber-magenta',
    name: 'Cyber Magenta',
    description: 'Punchy 20% accent magenta pill highlight',
    style: {
      fontFamily: 'Anek Bangla' as const,
      fontSize: 42,
      activeColor: '#f72585',
      baseColor: '#ffffff',
      glowEffect: 'neon' as const,
      highlightStyle: 'pill' as const,
      position: 'bottom' as const,
      wordsPerScreen: 3,
    },
  },
  {
    id: 'minimal-outline',
    name: 'Crisp Stroke',
    description: 'Heavy black outline for maximum readability',
    style: {
      fontFamily: 'Noto Sans Bengali' as const,
      fontSize: 40,
      activeColor: '#00f5d4',
      baseColor: '#ffffff',
      glowEffect: 'stroke' as const,
      highlightStyle: 'color' as const,
      position: 'bottom' as const,
      wordsPerScreen: 4,
    },
  },
  {
    id: 'editorial-tiro',
    name: 'Editorial Serif',
    description: 'Classy Tiro typography with warm glow',
    style: {
      fontFamily: 'Tiro Bangla' as const,
      fontSize: 42,
      activeColor: '#ffe600',
      baseColor: '#f1f5f9',
      glowEffect: 'shadow' as const,
      highlightStyle: 'pop' as const,
      position: 'center' as const,
      wordsPerScreen: 3,
    },
  },
];
