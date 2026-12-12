export interface WordItem {
  id: string;
  word: string;
  start: number; // in seconds
  end: number;   // in seconds
}

export type BengaliFontKey = 
  | 'Hind Siliguri' 
  | 'Noto Sans Bengali' 
  | 'Noto Serif Bengali'
  | 'Anek Bangla' 
  | 'Tiro Bangla' 
  | 'Galada'
  | 'Li Sweet Shreyam Unicode'
  | 'Li Alinur Subas Unicode'
  | 'Baloo Da 2'
  | 'Ador Noakhali'
  | 'Charukola Unicode'
  | 'Kalpurush'
  | 'Mina';

export type EnglishFontKey =
  | 'Poppins'
  | 'JetBrains Mono'
  | 'Noto Sans Display'
  | 'DejaVu Serif'
  | 'Liberation Sans';

export interface FontOption {
  key: BengaliFontKey;
  name: string;
  cssClass: string;
  description: string;
}

export type HighlightStyle = 'color' | 'pill' | 'pop';
export type GlowEffect = 'neon' | 'stroke' | 'shadow' | 'clean';
export type SubtitlePosition = 'bottom' | 'center' | 'top';

export type SubtitleAnimationMode = 'standard' | 'text_3d' | 'top_headline' | 'ring' | 'paragraph' | 'note' | 'ai_animated' | 'ecommerce' | 'podcast' | 'green_screen' | 'motion_explainer';
export type MotionExplainerTemplate =
  | 'headline'
  | 'numbered_list'
  | 'flowchart'
  | 'comparison'
  | 'formula'
  | 'stat_highlight'
  | 'qa_callout'
  | 'timeline'
  | 'matrix_2x2'
  | 'hub_spoke'
  | 'before_after'
  | 'donut_gauge'
  | 'image_showcase'
  | 'quote_card'
  | 'progressive_stepper'
  | 'mind_map'
  | 'pyramid'
  | 'cycle_loop'
  | 'funnel'
  | 'versus_battle'
  | 'progress_meter';
export type MotionExplainerTheme = 'glass_dark' | 'claude_cream' | 'obsidian_neon' | 'transparent';
export type MotionExplainerEnterAnim =
  | 'kinetic_pop'
  | 'elastic_bounce'
  | 'slide_up'
  | 'slide_left'
  | 'draw_sweep'
  | 'type_reveal'
  | 'zoom_blur'
  | 'split_unfold';
export type MotionExplainerIconMotion =
  | 'pop_bounce'
  | 'float_drift'
  | 'pulse_glow'
  | 'slide_in'
  | 'spin_settle'
  | 'draw_wipe';
export type MotionExplainerVideoPipeline = 'normal' | 'green_screen';
export type MotionExplainerShotMode =
  | 'presenter_full'
  | 'presenter_half'
  | 'presenter_closeup'
  | 'presenter_pip'
  | 'fullscreen_graphics';
export type MotionExplainerPipCorner =
  | 'top_center'
  | 'top_left'
  | 'top_right'
  | 'middle_left'
  | 'middle_right'
  | 'bottom_center'
  | 'bottom_left'
  | 'bottom_right';

export type MotionExplainerPresenterAnim =
  | 'none'
  | 'zoom_in'
  | 'zoom_out'
  | 'fade_in'
  | 'fade_out'
  | 'fade_in_out'
  | 'slide_left'
  | 'slide_right'
  | 'slide_up'
  | 'pop_up'
  | 'elastic_pop'
  | 'breathe_float';

export type MotionExplainerSceneKind = 'explainer' | 'kinetic_caption';

export type MotionExplainerCaptionInAnim =
  | 'pop_bounce'
  | 'fade'
  | 'slide_up'
  | 'slide_left'
  | 'slide_right'
  | 'zoom_in'
  | 'elastic_drop'
  | 'blur_focus';

export type MotionExplainerCaptionOutAnim =
  | 'fade'
  | 'slide_down'
  | 'slide_up'
  | 'slide_left'
  | 'slide_right'
  | 'zoom_out'
  | 'pop_out'
  | 'blur_out';

export type MotionExplainerTransition =
  | 'none'
  | 'cross_dissolve'
  | 'zoom_through'
  | 'whip_pan'
  | 'flash_cut'
  | 'glitch';

export interface MotionExplainerAutoDirectorConfig {
  enabled: boolean;
  videoPipeline: MotionExplainerVideoPipeline;
  autoCameraShots: boolean;
  autoFullScreenTakeover: boolean;
  autoPresenterPip: boolean;
  autoDynamicColors: boolean;
  autoKineticZoom: boolean;
  selectiveMixMode?: boolean;
  use3dLayouts?: boolean;
  lockStaticPresenter?: boolean;
  audioOnly?: boolean;
  claudeCodedMotion?: boolean;
}

export interface MotionExplainerBox {
  xPct: number; // Left edge percentage (2..70)
  yPct: number; // Top edge percentage (4..75)
  wPct: number; // Width percentage (28..96)
  hPct: number; // Height percentage (22..90)
}

export interface MotionExplainerSlot {
  id: string;
  label: string;
  sublabel?: string;
  badgeText?: string;
  valueText?: string;
  operatorAfter?: string;
  iconId: string;
  customWord?: string;
  visualSubjectEn?: string;
  customImageDataUrl?: string;
  customImageWidth?: number;
  customImageHeight?: number;
  needsCustomPng?: boolean;
  recommendedMediaSize?: 'icon' | 'large';
  customPngHint?: string;
  accentColor?: string;
  fontFamily?: BengaliFontKey;
  englishFontFamily?: EnglishFontKey;
  textColor?: string;
  fontSizeScale?: number;
  enterAnim?: MotionExplainerEnterAnim;
  iconMotion?: MotionExplainerIconMotion;
  isImportant?: boolean;
  importantWords?: string[];
  revealAtSec: number;
}

export interface MotionExplainerScene {
  id: string;
  sceneKind?: MotionExplainerSceneKind;
  template: MotionExplainerTemplate;
  title: string;
  subtitle?: string;
  topHeadline3d?: boolean;
  layout3d?: boolean;
  statPercent?: number;
  statLabel?: string;
  importantWords?: string[];
  start: number;
  end: number;
  slots: MotionExplainerSlot[];
  accentColor?: string;
  fontFamily?: BengaliFontKey;
  englishFontFamily?: EnglishFontKey;
  titleScale?: number;
  bodyScale?: number;
  titleColor?: string;
  bodyColor?: string;
  importantColor?: string;
  outlineColor?: string; // Hex or 'none'
  outlineWidth?: number; // 0..6
  glowColor?: string; // Hex or 'none'
  glowStrength?: number; // 0..18
  enterAnim?: MotionExplainerEnterAnim;
  iconMotion?: MotionExplainerIconMotion;
  presenterAnim?: MotionExplainerPresenterAnim;
  captionLayout?: 'word_pop' | 'big_line';
  captionZone?: 'top_safe' | 'upper_mid' | 'center' | 'lower_mid' | 'bottom_safe';
  captionXPercent?: number;
  captionYPercent?: number;
  captionInAnim?: MotionExplainerCaptionInAnim;
  captionOutAnim?: MotionExplainerCaptionOutAnim;
  cardBgColor?: string;
  borderColor?: string;
  bgColor1?: string;
  bgColor2?: string;
  paletteId?: string;
  shotMode?: MotionExplainerShotMode;
  pipCorner?: MotionExplainerPipCorner;
  presenterZoom?: number;
  sceneBox?: MotionExplainerBox;
  transition?: MotionExplainerTransition;
  codedSceneHtml?: string;
  codedRenderMode?: 'html_svg' | 'template';
  claudeDesignNotes?: string;
}

export interface MotionExplainerPlanBilling {
  mode: 'explainer_gemini' | 'motion_graphics_claude' | 'fallback';
  apiCostUsd: number;
  apiCostCredits: number;
  chargeCredits: number;
  profitCredits: number;
}

export interface MotionExplainerPlan {
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:5';
  themeName: string;
  summary?: string;
  scenes: MotionExplainerScene[];
  recommendedFont?: BengaliFontKey;
  recommendedEnglishFont?: EnglishFontKey;
  recommendedTheme?: MotionExplainerTheme;
  generationSource?: 'llm' | 'fallback';
  modelUsed?: string;
  billing?: MotionExplainerPlanBilling;
  generatedAt: number;
}

export interface PreviousExplainerPlanHint {
  recommendedTheme?: MotionExplainerTheme;
  recommendedFont?: BengaliFontKey;
  scenes: Array<{
    title?: string;
    template?: MotionExplainerTemplate;
    paletteId?: string;
    shotMode?: MotionExplainerShotMode;
    fontFamily?: BengaliFontKey;
    enterAnim?: MotionExplainerEnterAnim;
    transition?: MotionExplainerTransition;
    layout3d?: boolean;
    slotIconIds?: string[];
  }>;
}

export interface ExplainerSavedSlotAsset {
  id: string;
  customImageDataUrl?: string;
  customImageWidth?: number;
  customImageHeight?: number;
  swappedIconId?: string;
  recommendedMediaSize?: 'icon' | 'large';
  slotLabel: string;
  slotSublabel?: string;
  customWord?: string;
  customPngHint?: string;
  sceneTitle?: string;
  revealAtSec: number;
  sceneStart: number;
  sceneEnd: number;
  anchorWordIds: string[];
  anchorWordTexts: string[];
  sceneWordTexts: string[];
  updatedAt: number;
}

export type GreenScreenBgType = 'solid' | 'gradient' | 'image';
export type GreenScreenKeyMode = 'auto' | 'green' | 'blue';
export type ParagraphRevealStyle = 'fade' | 'typewriter';
export type ParagraphAlign = 'left' | 'center';
export type NoteExitStyle = 'roll' | 'fly' | 'pageFlip';
export type NotePaperColor = 'wooden' | 'yellow' | 'pink' | 'green' | 'blue' | 'dark';
export type VideoResolution = '1080p' | '720p';
export type EcommerceCardTheme = 'ruby' | 'gold' | 'emerald';

export interface EmojiPopCue {
  wordId: string;
  code: string; // e.g. '1f525' -> /emojis/1f525.png
  emoji: string; // e.g. '🔥'
  start: number;
  end: number;
}

export interface OfferCardCue {
  id: string;
  tag: 'PRICE' | 'DISCOUNT' | 'OFFER' | 'ORDER' | 'BONUS';
  headline: string;
  subline?: string;
  start: number;
  end: number;
  wordIds: string[];
}

export interface PodcastTurn {
  id: string;
  speaker: 1 | 2;
  wordIds: string[];
  words: WordItem[];
  start: number;
  end: number;
}

export type AiCaptionRole =
  | 'hook'
  | 'question'
  | 'answer'
  | 'mcq_question'
  | 'mcq_option'
  | 'statement'
  | 'emphasis'
  | 'proper_noun'
  | 'brand'
  | 'number';

export type AiCaptionZone =
  | 'top_safe'
  | 'upper_mid'
  | 'center'
  | 'lower_mid'
  | 'bottom_safe'
  | 'left_card'
  | 'right_card';

export type AiCaptionInAnim =
  | 'pop_bounce'
  | 'fade'
  | 'slide_up'
  | 'slide_down'
  | 'slide_left'
  | 'slide_right'
  | 'zoom_in'
  | 'zoom_slam'
  | 'elastic_drop'
  | 'flip_in'
  | 'swing_in'
  | 'blur_focus'
  | 'glitch_in'
  | 'typewriter';

export type AiCaptionOutAnim =
  | 'fade'
  | 'slide_down'
  | 'slide_up'
  | 'slide_left'
  | 'slide_right'
  | 'zoom_out'
  | 'zoom_burst'
  | 'pop_out'
  | 'blur_out'
  | 'flip_out'
  | 'rotate_out'
  | 'glitch_out';

export type AiCaptionSfx =
  | 'pop'
  | 'click'
  | 'whoosh'
  | 'swish_fast'
  | 'impact'
  | 'sub_drop'
  | 'ding'
  | 'chime'
  | 'sparkle'
  | 'snap'
  | 'camera_shutter'
  | 'typewriter'
  | 'riser'
  | 'alert_ping'
  | 'glitch';

export type AiCaption3dEffect =
  | 'none'
  | 'extrude'
  | 'perspective_tilt'
  | 'isometric_pop'
  | 'flip_3d';

export type AiCaptionFormat = 'small' | 'medium' | 'large';

export type AiCaptionPopMode = 'auto' | 'single_line' | '1' | '2' | '3';

export type AiCaptionLightingStyle = 'none' | 'subtle_glow' | 'explainer_aura';

export type AiCaptionEntryMode = 'word_by_word' | 'full_line';

export interface AiCaptionBlock {
  id: string;
  wordIds: string[];
  words: WordItem[];
  role: AiCaptionRole;
  layoutMode: 'single_word' | 'line' | 'multi_line' | 'card';
  entryMode?: AiCaptionEntryMode; // 'word_by_word' builds words on voice beat; 'full_line' enters the single line together
  badge?: string; // e.g. '1.', '2.', 'A)', 'B)'
  suffix?: string; // e.g. '?'
  start: number;
  end: number; // May extend past last word if pinned (e.g., question held during answer)
  zone: AiCaptionZone;
  xPercent: number; // Free 2D horizontal center coordinate (16..84, 50 = horizontal center)
  yPercent: number; // Free 2D vertical center coordinate (11..86, 50 = vertical center)
  rotateDeg?: number; // 2D Z-rotation angle in degrees (-25..+25)
  effect3d?: AiCaption3dEffect; // 3D depth / perspective mode
  tiltXDeg?: number; // 3D X-axis pitch angle in degrees (-24..+24)
  tiltYDeg?: number; // 3D Y-axis yaw angle in degrees (-28..+28)
  align: 'left' | 'center' | 'right';
  fontFamily: BengaliFontKey;
  fontSize: number; // Logical px (26..96 depending on Small / Medium / Large format)
  textColor: string;
  highlightColor: string;
  outlineColor?: string; // Optional crisp outline stroke color when needed for visibility/emphasis
  outlineWidth?: number; // Optional stroke thickness (2..8) when outlineColor is active
  glowColor?: string; // Optional outer glow color when needed for contrast/emphasis
  lightingStyle?: AiCaptionLightingStyle; // 'explainer_aura' adds crisp backlit lighting, sweep & perimeter sparkles
  lightingColor?: string; // Outer lighting & sparkle tint (e.g. '#00f5d4', '#ffe600', '#38bdf8')
  boxBgColor?: string;
  boxTextDark?: boolean;
  glowEffect: GlowEffect;
  inAnimation: AiCaptionInAnim;
  outAnimation: AiCaptionOutAnim;
  sfx?: AiCaptionSfx;
  emphasisWordIds?: string[];
}

export interface AiCaptionPlan {
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:5';
  format?: AiCaptionFormat;
  popMode?: AiCaptionPopMode;
  themeName: string;
  summary?: string;
  blocks: AiCaptionBlock[];
  generatedAt: number;
}

export interface SubtitleStyle {
  fontFamily: BengaliFontKey;
  fontSize: number; // px
  activeColor: string; // Hex e.g. #00f5d4 (Neon Cyan) or #f72585 (Neon Magenta)
  baseColor: string;   // Hex e.g. #ffffff
  outlineColor?: string; // Hex for custom outline stroke (Top Headline mode)
  outlineWidth?: number; // Outline thickness in px (0..16)
  glowColor?: string;    // Hex for custom outer glow (Top Headline mode)
  glowSize?: number;     // Glow blur/radius in px (0..32)
  topHeadline3d?: boolean; // PowerPoint-style 3D extruded font view for Top Headline
  glowEffect: GlowEffect;
  highlightStyle: HighlightStyle;
  position: SubtitlePosition;
  wordsPerScreen: number; // 1 (Single Word), 2, 3, 4, 5, 6
  animationMode?: SubtitleAnimationMode; // 'ring'/'note' 9:16 only; 'top_headline'/'paragraph'/'ai_animated'/'motion_explainer' work across 9:16, 4:5, 16:9, 1:1
  ringColor?: string; // Hex color for the 3D tire ring
  paragraphReveal?: ParagraphRevealStyle; // 'fade' or 'typewriter'
  paragraphAlign?: ParagraphAlign; // 'left' or 'center'
  paragraphBackdrop?: boolean; // Optional translucent dark backdrop in bottom 30% zone
  noteExitStyle?: NoteExitStyle; // 'roll' (rolls away to right) | 'fly' (flies up-right)
  notePaperColor?: NotePaperColor; // 'yellow' (default library note), 'pink', 'green', 'blue', 'dark'
  resolution?: VideoResolution; // '1080p' (default) or '720p'
  aiCaptionFormat?: AiCaptionFormat; // 'small' | 'medium' | 'large' font size tier
  aiPopMode?: AiCaptionPopMode; // 'auto' | '1' | '2' | '3' simultaneous screen pops
  aiUseLighting?: boolean; // Optional perimeter lighting aura, sweep & sparkles toggle across Small / Medium / Large
  aiCaptionPlan?: AiCaptionPlan | null;
  motionExplainerPlan?: MotionExplainerPlan | null;
  explainerSavedAssets?: ExplainerSavedSlotAsset[];
  motionExplainerBox?: MotionExplainerBox;
  motionExplainerTheme?: MotionExplainerTheme;
  motionExplainerBehindPresenter?: boolean;
  motionExplainerDirector?: MotionExplainerAutoDirectorConfig;
  useSoundEffects?: boolean;
  noCaptions?: boolean;
  autoDynamicZoom?: boolean;
  autoMixEnglish?: boolean;
  autoEmojiPop?: boolean;
  emojiCues?: EmojiPopCue[] | null;
  highlighterMarker?: boolean;
  offerCardTheme?: EcommerceCardTheme;
  offerCues?: OfferCardCue[] | null;
  podcastSpeaker1Name?: string;
  podcastSpeaker2Name?: string;
  podcastSpeaker1Color?: string;
  podcastSpeaker2Color?: string;
  podcastTurns?: PodcastTurn[] | null;
  useGreenScreen?: boolean;
  greenScreenBgType?: GreenScreenBgType;
  greenScreenBgColor?: string;
  greenScreenBgColor2?: string;
  greenScreenBgImage?: string;
  greenScreenBgBlur?: number;
  greenScreenKeyColor?: GreenScreenKeyMode;
  greenScreenSimilarity?: number;
  greenScreenBlend?: number;
  greenScreenYPercent?: number;
  greenScreenTextXPercent?: number;
  greenScreenScale?: number;
  greenScreenOffsetX?: number;
  greenScreenOffsetY?: number;
  isAudioSource?: boolean;
}

export type OverlayMediaType = 'image' | 'video';
export type OverlaySize = 'medium' | 'large' | 'fullscreen';
export type OverlayPosition = 'top' | 'center' | 'bottom';
export type OverlayAnimation =
  | 'none'
  | 'fade'
  | 'zoom'
  | 'slide_up'
  | 'slide_down'
  | 'slide_left'
  | 'slide_right';

export interface ImageOverlayItem {
  id: string;
  mediaType?: OverlayMediaType; // defaults to 'image'
  name: string;
  dataUrl: string; // Full-res WebP/PNG/JPG dataUrl (image) or tiny preview thumbnail (video)
  previewThumbUrl?: string; // Ultra-lightweight ~3-4 KB thumbnail strictly for Live Preview
  videoUrl?: string; // Local blob URL or stream endpoint for video preview playback
  overlayVideoId?: string; // Server temp ID for uploaded compressed video clip
  duration?: number; // Clip duration in seconds (for video overlays, <= 3.0s)
  fileHash: string;
  sizeBytes: number;
  width: number;
  height: number;
  wordIds: string[];
  size: OverlaySize;
  position: OverlayPosition;
  animation?: OverlayAnimation; // Combined In & Out animation style
  color: string;
  customX?: number; // Normalized center X (0..1) on preview/render canvas
  customY?: number; // Normalized center Y (0..1) on preview/render canvas
  customScale?: number; // Scale multiplier (0.15..2.5) preserving natural aspect ratio
  removeGreenScreen?: boolean; // Optional chroma-key green screen removal for video clips
  greenScreenSensitivity?: number; // Chroma-key similarity sensitivity (0.02..0.42, default 0.08 = 8%)
}

export interface PreviewOverlayThumbItem {
  id: string;
  mediaType: OverlayMediaType;
  thumbUrl: string;
  size: OverlaySize;
  position: OverlayPosition;
  animation: OverlayAnimation;
  start: number;
  end: number;
  width: number;
  height: number;
  customX?: number;
  customY?: number;
  customScale?: number;
  removeGreenScreen?: boolean;
  greenScreenSensitivity?: number;
}

export interface ResolvedOverlayPayload {
  id: string;
  mediaType: OverlayMediaType;
  dataUrl: string;
  overlayVideoId?: string;
  duration?: number;
  size: OverlaySize;
  position: OverlayPosition;
  animation?: OverlayAnimation;
  start: number;
  end: number;
  width: number;
  height: number;
  customX?: number;
  customY?: number;
  customScale?: number;
  removeGreenScreen?: boolean;
  greenScreenSensitivity?: number;
}

export interface ExplainerAssetGenerateRequest {
  key: string;
  sceneIdx: number;
  slotIdx: number;
  prompt: string;
  isLarge: boolean;
  widthPx: number;
  heightPx: number;
  aspectRatio: string;
  label: string;
}

export type AppStep = 
  | 'upload' 
  | 'transcribing' 
  | 'review_text' 
  | 'select_style' 
  | 'rendering' 
  | 'ready';
