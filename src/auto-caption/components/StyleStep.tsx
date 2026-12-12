import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  WordItem,
  SubtitleStyle,
  BengaliFontKey,
  NotePaperColor,
  ImageOverlayItem,
  OverlayPosition,
  OverlaySize,
  AiCaptionFormat,
  AiCaptionPopMode,
  EcommerceCardTheme,
  GreenScreenBgType,
  GreenScreenKeyMode,
  MotionExplainerBox,
  MotionExplainerTheme,
  MotionExplainerAutoDirectorConfig,
  MotionExplainerCaptionInAnim,
  MotionExplainerCaptionOutAnim,
  MotionExplainerPipCorner,
  MotionExplainerPresenterAnim,
  MotionExplainerScene,
  MotionExplainerSceneKind,
  MotionExplainerShotMode,
  MotionExplainerSlot,
  MotionExplainerTemplate,
  PreviewOverlayThumbItem,
  ExplainerAssetGenerateRequest,
} from '../types';
import {
  BENGALI_FONTS,
  COLOR_PALETTE,
  RING_COLOR_PALETTE,
  STYLE_PRESETS,
  HEADLINE_TEXT_COLORS,
  HEADLINE_OUTLINE_COLORS,
  HEADLINE_GLOW_COLORS,
  GREEN_SCREEN_BG_PRESETS,
  getMotionExplainerPresetsForAspect,
  MOTION_EXPLAINER_THEMES,
  DEFAULT_MOTION_EXPLAINER_DIRECTOR,
  MOTION_EXPLAINER_DYNAMIC_PALETTES,
} from '../constants';
import {
  adaptExplainerBoxToAspectRatio,
  adaptExplainerPlanToAspectRatio,
  buildExplainerSlotAiPrompt,
  computeExplainerSlotMediaSpec,
  getCanvasMediaUploadSpec,
  getDefaultExplainerBoxForAspect,
  resolveExplainerDirectorConfig,
  shouldSceneUse3dLayout,
} from '../utils/motionExplainerLayout';
import {
  removeExplainerSavedAssetForSlot,
  upsertExplainerSavedAsset,
} from '../utils/explainerAssetVault';
import {
  Play,
  Pause,
  Video,
  Check,
  Copy,
  Layers,
  Type,
  Palette,
  ArrowLeft,
  Lock,
  RotateCw,
  Loader2,
  Tag,
  Mic,
  Upload,
  ImagePlus,
  Trash2,
  X,
  Film,
  ChevronDown,
  AlertTriangle,
  LayoutGrid,
  Move,
  Search,
  Camera,
  Maximize2,
  ZoomIn,
  Box,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  compressImageToWebP,
  extractTinyVideoThumbnail,
  formatBytesCompact,
  generateTinyOverlayThumbnail,
  MAX_COMBINED_STORAGE_BYTES,
  MAX_OVERLAY_IMAGES,
  MAX_OVERLAY_VIDEOS,
  MAX_VIDEO_OVERLAY_BYTES,
  OVERLAY_ANIMATION_OPTIONS,
  OVERLAY_BADGE_COLORS,
  prepareAndUploadOverlayVideo,
  resolveOverlayIntervals,
} from '../utils/overlayHelper';
import { compressCustomSlotPng } from '../utils/slotImageOptimizer';
import { toUserError } from '../../utils/userError';
import { useBackButton } from '../../utils/backHandler';

import { VideoMetadata } from '../utils/videoAspectDetector';
import {
  splitWordsIntoLines,
  groupTopHeadlineWords,
  splitTopHeadlineIntoLines,
} from '../utils/wordSplitter';
import {
  EXPLAINER_ICON_CATALOG,
  ExplainerIconCategory,
  getExplainerIconUrl,
} from '../motionExplainerCatalog';
import { TireRingPreview } from './TireRingPreview';
import { ParagraphPreview } from './ParagraphPreview';
import { NoteRollPreview } from './NoteRollPreview';
import { AiAnimatedPreview } from './AiAnimatedPreview';
import { EcommercePreview } from './EcommercePreview';
import { PodcastPreview } from './PodcastPreview';
import { GreenScreenPreview, Text3dPreviewLayer } from './GreenScreenPreview';
import { MotionExplainerPreview } from './MotionExplainerPreview';
import { DualScriptText } from './DualScriptText';
import { PreviewOverlayLayer, OverlayTransformPatch } from './PreviewOverlayLayer';

const EMPTY_OVERLAYS: ImageOverlayItem[] = [];
const EMPTY_BG_CLIPS: ImageOverlayItem[] = [];
const EMPTY_EXPLAINER_PROGRESS = { done: 0, total: 0, activeKeys: [] as string[] };

function darkenHeadlineHex3d(hex: string, factor: number): string {
  const clean = (hex || '#ffffff').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0').slice(0, 6);
  const r = Math.max(0, Math.min(255, Math.round(parseInt(full.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(full.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(full.slice(4, 6), 16) * factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

interface StyleStepProps {
  words: WordItem[];
  overlays?: ImageOverlayItem[];
  onUpdateOverlays?: (updatedOverlays: ImageOverlayItem[]) => void;
  greenScreenBgClips?: ImageOverlayItem[];
  onUpdateGreenScreenBgClips?: (updatedClips: ImageOverlayItem[]) => void;
  videoFileSizeBytes?: number;
  overlayRate?: number;
  videoOverlayRate?: number;
  aiCaptionRate?: number;
  aiRegenRate?: number;
  aiAnalyzing?: boolean;
  aiAnalyzeError?: string | null;
  hasGeneratedAiPlan?: boolean;
  isCurrentAiSelectionCached?: boolean;
  isMixingEnglish?: boolean;
  onToggleMixEnglish?: (enabled: boolean) => void;
  isAnalyzingEmoji?: boolean;
  onToggleEmojiPop?: (enabled: boolean) => void;
  isAnalyzingOffers?: boolean;
  onGenerateOfferCards?: (force?: boolean) => void;
  isAnalyzingPodcast?: boolean;
  onSplitPodcast?: (force?: boolean) => void;
  onSelectAiFormat?: (format: AiCaptionFormat) => void;
  onSelectAiPopMode?: (popMode: AiCaptionPopMode) => void;
  onRequestAiPlan?: (force?: boolean, format?: AiCaptionFormat, popMode?: AiCaptionPopMode) => void;
  explainerAnalyzing?: boolean;
  explainerAnalyzeError?: string | null;
  explainerRegenRate?: number;
  onRequestExplainerPlan?: (force?: boolean) => void;
  explainerAssetRate?: number;
  explainerAssetGenerating?: boolean;
  explainerAssetProgress?: { done: number; total: number; activeKeys: string[] };
  explainerAssetError?: string | null;
  onGenerateExplainerAssets?: (
    requests: ExplainerAssetGenerateRequest[]
  ) => Promise<{ succeededKeys: string[]; failedKeys: string[] }>;
  currentStyle: SubtitleStyle;
  videoMetadata?: VideoMetadata | null;
  videoUrl?: string;
  onStyleChange: (newStyle: SubtitleStyle) => void;
  onAspectSelect?: (aspectType: '9:16' | '16:9' | '1:1' | '4:5') => void;
  onStartRender: () => void;
  onBackToEdit: () => void;
  freeRemaining?: number;
  ratePerSec?: number;
  userCredits?: number;
  onOpenAddCredits?: () => void;
  accessPassTierRank?: number;
  onOpenAccessPass?: () => void;
}

export const StyleStep: React.FC<StyleStepProps> = ({
  words,
  overlays = EMPTY_OVERLAYS,
  onUpdateOverlays,
  greenScreenBgClips = EMPTY_BG_CLIPS,
  onUpdateGreenScreenBgClips,
  videoFileSizeBytes = 0,
  overlayRate = 0,
  videoOverlayRate = 0,
  aiCaptionRate = 3.00,
  aiRegenRate = 2,
  explainerRegenRate = 3.00,
  aiAnalyzing = false,
  aiAnalyzeError = null,
  hasGeneratedAiPlan = false,
  isCurrentAiSelectionCached = false,
  isMixingEnglish = false,
  onToggleMixEnglish,
  isAnalyzingEmoji = false,
  onToggleEmojiPop,
  isAnalyzingOffers = false,
  onGenerateOfferCards,
  isAnalyzingPodcast = false,
  onSplitPodcast,
  onSelectAiFormat,
  onSelectAiPopMode,
  onRequestAiPlan,
  explainerAnalyzing = false,
  explainerAnalyzeError = null,
  onRequestExplainerPlan,
  explainerAssetRate = 1.0,
  explainerAssetGenerating = false,
  explainerAssetProgress = EMPTY_EXPLAINER_PROGRESS,
  explainerAssetError = null,
  onGenerateExplainerAssets,
  currentStyle,
  videoMetadata,
  videoUrl,
  onStyleChange,
  onAspectSelect,
  onStartRender,
  onBackToEdit,
  freeRemaining = 2,
  ratePerSec = 0.15,
  userCredits = 0,
  onOpenAddCredits,
  accessPassTierRank = 0,
  onOpenAccessPass,
}) => {
  const canUse1Month = accessPassTierRank >= 1;
  const canUse3Months = accessPassTierRank >= 2;
  const canUse6MonthsVip = accessPassTierRank >= 3;
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const pausePreview = useCallback(() => {
    setIsPlayingPreview((prev) => (prev ? false : prev));
  }, []);
  const [previewTime, setPreviewTime] = useState(0);
  const [mainVideoThumbUrl, setMainVideoThumbUrl] = useState<string | null>(null);
  const [overlayThumbMap, setOverlayThumbMap] = useState<Record<string, string>>({});
  const overlayThumbMapRef = useRef(overlayThumbMap);
  overlayThumbMapRef.current = overlayThumbMap;
  const replacingBgTargetIdRef = useRef<string | null>(null);
  const replacingOvTargetIdRef = useRef<string | null>(null);
  const [replacingBgId, setReplacingBgId] = useState<string | null>(null);
  const [replacingOvId, setReplacingOvId] = useState<string | null>(null);
  const [iconPickerTarget, setIconPickerTarget] = useState<{
    sceneIdx: number;
    slotIdx: number;
  } | null>(null);
  const [iconSearchQuery, setIconSearchQuery] = useState('');
  const [iconCategoryFilter, setIconCategoryFilter] = useState<'all' | ExplainerIconCategory>('all');
  const [copiedPromptKey, setCopiedPromptKey] = useState<string | null>(null);
  const [expandedPromptKey, setExpandedPromptKey] = useState<string | null>(null);
  const [selectedAutoGenKeys, setSelectedAutoGenKeys] = useState<Record<string, boolean>>({});
  const [recentlyGeneratedKeys, setRecentlyGeneratedKeys] = useState<Record<string, boolean>>({});

  const handleCopySlotPrompt = (promptKey: string, promptText: string) => {
    const markCopied = () => {
      setCopiedPromptKey(promptKey);
      setTimeout(() => {
        setCopiedPromptKey((cur) => (cur === promptKey ? null : cur));
      }, 2000);
    };

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard
        .writeText(promptText)
        .then(markCopied)
        .catch(() => {
          try {
            const ta = document.createElement('textarea');
            ta.value = promptText;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            markCopied();
          } catch (err) {
            console.error('Copy prompt failed:', err);
          }
        });
      return;
    }

    try {
      const ta = document.createElement('textarea');
      ta.value = promptText;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      markCopied();
    } catch (err) {
      console.error('Copy prompt failed:', err);
    }
  };

  // Green Screen Timestamp Background Clips (Images & 3s Videos)
  const bgImageInputRef = useRef<HTMLInputElement | null>(null);
  const bgVideoInputRef = useRef<HTMLInputElement | null>(null);
  const [isCompressingBgImage, setIsCompressingBgImage] = useState(false);
  const [isUploadingBgVideo, setIsUploadingBgVideo] = useState(false);
  const [draftBgClip, setDraftBgClip] = useState<ImageOverlayItem | null>(null);
  const [isEditingExistingBgClip, setIsEditingExistingBgClip] = useState(false);
  const [isBgAnimDropdownOpen, setIsBgAnimDropdownOpen] = useState(false);
  const [bgBanner, setBgBanner] = useState<{ type: 'info' | 'warning'; text: string } | null>(null);

  const showBgBanner = (text: string, type: 'info' | 'warning' = 'info') => {
    setBgBanner({ text, type });
    setTimeout(() => {
      setBgBanner((cur) => (cur?.text === text ? null : cur));
    }, 4500);
  };

  const areForegroundOverlaysBypassed =
    currentStyle.animationMode === 'motion_explainer' && !Boolean(currentStyle.noCaptions);

  const bgImageCount = useMemo(
    () => greenScreenBgClips.filter((bg) => bg.mediaType !== 'video').length,
    [greenScreenBgClips]
  );
  const bgVideoCount = useMemo(
    () => greenScreenBgClips.filter((bg) => bg.mediaType === 'video').length,
    [greenScreenBgClips]
  );
  const totalMediaBytes = useMemo(
    () =>
      (areForegroundOverlaysBypassed
        ? 0
        : overlays.reduce((acc, ov) => acc + (ov.sizeBytes || 0), 0)) +
      greenScreenBgClips.reduce((acc, bg) => acc + (bg.sizeBytes || 0), 0),
    [overlays, greenScreenBgClips, areForegroundOverlaysBypassed]
  );
  const usedCombinedBytes = Math.max(0, videoFileSizeBytes) + totalMediaBytes;
  const isBgStorageFull = usedCombinedBytes >= MAX_COMBINED_STORAGE_BYTES;
  const isMaxBgImagesReached = bgImageCount >= MAX_OVERLAY_IMAGES;
  const isMaxBgVideosReached = bgVideoCount >= MAX_OVERLAY_VIDEOS;

  // Shared cross-lock: any word booked by BG Image, BG Video, Overlay Image, or Overlay Video is locked here
  const lockedBgWordOwnerMap = useMemo(() => {
    const map = new Map<string, ImageOverlayItem>();
    for (const bg of greenScreenBgClips) {
      if (draftBgClip && bg.id === draftBgClip.id) continue;
      for (const wid of bg.wordIds) {
        map.set(wid, bg);
      }
    }
    for (const ov of overlays) {
      for (const wid of ov.wordIds) {
        if (!map.has(wid)) {
          map.set(wid, ov);
        }
      }
    }
    return map;
  }, [greenScreenBgClips, draftBgClip, overlays]);

  const overlayWordOwnerMap = useMemo(() => {
    const map = new Map<string, ImageOverlayItem>();
    for (const ov of overlays) {
      for (const wid of ov.wordIds) {
        map.set(wid, ov);
      }
    }
    return map;
  }, [overlays]);

  const bgWordIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    words.forEach((w, idx) => map.set(w.id, idx));
    return map;
  }, [words]);

  const draftBgSelectionBounds = useMemo(() => {
    if (!draftBgClip || draftBgClip.wordIds.length === 0) {
      return { minIdx: -1, maxIdx: -1, selectedSet: new Set<string>() };
    }
    const indices = draftBgClip.wordIds
      .map((id) => bgWordIndexMap.get(id))
      .filter((idx): idx is number => typeof idx === 'number')
      .sort((a, b) => a - b);

    if (indices.length === 0) {
      return { minIdx: -1, maxIdx: -1, selectedSet: new Set<string>() };
    }
    return {
      minIdx: indices[0],
      maxIdx: indices[indices.length - 1],
      selectedSet: new Set(draftBgClip.wordIds),
    };
  }, [draftBgClip, bgWordIndexMap]);

  const handleAddBgImageClick = () => {
    replacingBgTargetIdRef.current = null;
    if (draftBgClip) {
      showBgBanner('Finish or cancel the active background selection first.', 'warning');
      return;
    }
    if (isMaxBgImagesReached) {
      showBgBanner(
        `Maximum limit reached: Up to ${MAX_OVERLAY_IMAGES} background images allowed.`,
        'warning'
      );
      return;
    }
    if (isBgStorageFull) {
      showBgBanner('File size limit exceeded: Combined storage already reached 200.0 MB.', 'warning');
      return;
    }
    bgImageInputRef.current?.click();
  };

  const handleAddBgVideoClick = () => {
    replacingBgTargetIdRef.current = null;
    if (draftBgClip) {
      showBgBanner('Finish or cancel the active background selection first.', 'warning');
      return;
    }
    if (isMaxBgVideosReached) {
      showBgBanner(
        `Maximum limit reached: Up to ${MAX_OVERLAY_VIDEOS} background video clips allowed.`,
        'warning'
      );
      return;
    }
    if (isBgStorageFull) {
      showBgBanner('File size limit exceeded: Combined storage already reached 200.0 MB.', 'warning');
      return;
    }
    bgVideoInputRef.current?.click();
  };

  const handleReplaceBgClipClick = (bg: ImageOverlayItem) => {
    if (isCompressingBgImage || isUploadingBgVideo || replacingBgId) return;
    replacingBgTargetIdRef.current = bg.id;
    if (bg.mediaType === 'video') {
      bgVideoInputRef.current?.click();
    } else {
      bgImageInputRef.current?.click();
    }
  };

  const handleBgImageFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const replaceId = replacingBgTargetIdRef.current;
    replacingBgTargetIdRef.current = null;
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      showBgBanner('Please select a valid image file from your gallery.', 'warning');
      return;
    }
    if (!replaceId && isMaxBgImagesReached) {
      showBgBanner(
        `Maximum limit reached: Up to ${MAX_OVERLAY_IMAGES} background images allowed.`,
        'warning'
      );
      return;
    }

    setIsCompressingBgImage(true);
    if (replaceId) setReplacingBgId(replaceId);
    try {
      const compressed = await compressImageToWebP(file);
      if (
        greenScreenBgClips.some(
          (bg) => bg.id !== replaceId && bg.fileHash === compressed.fileHash
        )
      ) {
        showBgBanner('This background image has already been imported. Each file can only be used once.', 'warning');
        return;
      }
      const existingBg = replaceId
        ? greenScreenBgClips.find((bg) => bg.id === replaceId)
        : undefined;
      const netBytes =
        usedCombinedBytes - (existingBg?.sizeBytes || 0) + compressed.sizeBytes;
      if (netBytes > MAX_COMBINED_STORAGE_BYTES) {
        showBgBanner(
          `File size limit exceeded: Adding this image (${formatBytesCompact(compressed.sizeBytes)}) exceeds the 200.0 MB combined limit.`,
          'warning'
        );
        return;
      }

      if (replaceId && existingBg) {
        const replacedItem: ImageOverlayItem = {
          ...existingBg,
          mediaType: 'image',
          name: file.name.replace(/\.[^.]+$/, '') || existingBg.name,
          dataUrl: compressed.dataUrl,
          previewThumbUrl: compressed.previewThumbUrl,
          fileHash: compressed.fileHash,
          sizeBytes: compressed.sizeBytes,
          width: compressed.width,
          height: compressed.height,
        };
        if (compressed.previewThumbUrl) {
          overlayThumbMapRef.current = {
            ...overlayThumbMapRef.current,
            [replaceId]: compressed.previewThumbUrl,
          };
          setOverlayThumbMap((prev) => ({
            ...prev,
            [replaceId]: compressed.previewThumbUrl,
          }));
        }
        onUpdateGreenScreenBgClips?.(
          greenScreenBgClips.map((bg) => (bg.id === replaceId ? replacedItem : bg))
        );
        if (draftBgClip?.id === replaceId) {
          setDraftBgClip(replacedItem);
        }
        showBgBanner('Background image replaced!', 'info');
        return;
      }

      const usedColors = new Set(greenScreenBgClips.map((b) => b.color));
      const badgeColor =
        OVERLAY_BADGE_COLORS.find((c) => !usedColors.has(c)) ||
        OVERLAY_BADGE_COLORS[greenScreenBgClips.length % OVERLAY_BADGE_COLORS.length];

      const newDraft: ImageOverlayItem = {
        id: `gsbg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        mediaType: 'image',
        name: file.name.replace(/\.[^.]+$/, '') || `BG Image ${bgImageCount + 1}`,
        dataUrl: compressed.dataUrl,
        previewThumbUrl: compressed.previewThumbUrl,
        fileHash: compressed.fileHash,
        sizeBytes: compressed.sizeBytes,
        width: compressed.width,
        height: compressed.height,
        wordIds: [],
        size: 'fullscreen',
        position: 'center',
        animation: 'none',
        color: badgeColor,
      };

      setIsEditingExistingBgClip(false);
      setIsBgAnimDropdownOpen(false);
      setDraftBgClip(newDraft);
    } catch (err: any) {
      console.error('Background image processing error:', err);
      showBgBanner(
        toUserError(err?.message, [/size limit/i, /combined limit/i]),
        'warning'
      );
    } finally {
      setIsCompressingBgImage(false);
      setReplacingBgId(null);
    }
  };

  const handleBgVideoFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const replaceId = replacingBgTargetIdRef.current;
    replacingBgTargetIdRef.current = null;
    if (!file) return;

    if (!file.type.startsWith('video/')) {
      showBgBanner('Please select a valid video clip from your gallery.', 'warning');
      return;
    }
    if (!replaceId && isMaxBgVideosReached) {
      showBgBanner(
        `Maximum limit reached: Up to ${MAX_OVERLAY_VIDEOS} background video clips allowed.`,
        'warning'
      );
      return;
    }
    if (file.size > MAX_VIDEO_OVERLAY_BYTES) {
      const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
      showBgBanner(
        `File size limit exceeded: Video clip must be 4.0 MB or smaller (selected: ${sizeMB} MB).`,
        'warning'
      );
      return;
    }

    setIsUploadingBgVideo(true);
    if (replaceId) setReplacingBgId(replaceId);
    let localBlobUrl = '';
    try {
      localBlobUrl = URL.createObjectURL(file);
    } catch {}
    try {
      const uploaded = await prepareAndUploadOverlayVideo(file);
      if (
        greenScreenBgClips.some(
          (bg) => bg.id !== replaceId && bg.fileHash === uploaded.fileHash
        )
      ) {
        showBgBanner('This background video clip has already been imported. Each clip can only be used once.', 'warning');
        return;
      }
      const existingBg = replaceId
        ? greenScreenBgClips.find((bg) => bg.id === replaceId)
        : undefined;
      const netBytes =
        usedCombinedBytes - (existingBg?.sizeBytes || 0) + uploaded.compressedSizeBytes;
      if (netBytes > MAX_COMBINED_STORAGE_BYTES) {
        showBgBanner(
          `File size limit exceeded: Adding this clip (${formatBytesCompact(uploaded.compressedSizeBytes)}) exceeds the 200.0 MB combined limit.`,
          'warning'
        );
        return;
      }

      if (replaceId && existingBg) {
        const nextVideoUrl =
          localBlobUrl ||
          (uploaded.overlayVideoId ? `/api/overlay-video/${uploaded.overlayVideoId}` : undefined);
        const replacedItem: ImageOverlayItem = {
          ...existingBg,
          mediaType: 'video',
          name: file.name.replace(/\.[^.]+$/, '') || existingBg.name,
          dataUrl: uploaded.thumbnailDataUrl,
          previewThumbUrl: uploaded.thumbnailDataUrl,
          videoUrl: nextVideoUrl,
          overlayVideoId: uploaded.overlayVideoId,
          duration: uploaded.duration,
          fileHash: uploaded.fileHash,
          sizeBytes: uploaded.compressedSizeBytes,
          width: uploaded.width,
          height: uploaded.height,
        };
        if (uploaded.thumbnailDataUrl) {
          overlayThumbMapRef.current = {
            ...overlayThumbMapRef.current,
            [replaceId]: uploaded.thumbnailDataUrl,
          };
          setOverlayThumbMap((prev) => ({
            ...prev,
            [replaceId]: uploaded.thumbnailDataUrl,
          }));
        }
        onUpdateGreenScreenBgClips?.(
          greenScreenBgClips.map((bg) => (bg.id === replaceId ? replacedItem : bg))
        );
        if (draftBgClip?.id === replaceId) {
          setDraftBgClip(replacedItem);
        }
        showBgBanner('Background video clip replaced!', 'info');
        return;
      }

      const usedColors = new Set(greenScreenBgClips.map((b) => b.color));
      const badgeColor =
        OVERLAY_BADGE_COLORS.find((c) => !usedColors.has(c)) ||
        OVERLAY_BADGE_COLORS[greenScreenBgClips.length % OVERLAY_BADGE_COLORS.length];

      const newDraft: ImageOverlayItem = {
        id: `gsbg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        mediaType: 'video',
        name: file.name.replace(/\.[^.]+$/, '') || `BG Video ${bgVideoCount + 1}`,
        dataUrl: uploaded.thumbnailDataUrl,
        previewThumbUrl: uploaded.thumbnailDataUrl,
        videoUrl: localBlobUrl || (uploaded.overlayVideoId ? `/api/overlay-video/${uploaded.overlayVideoId}` : undefined),
        overlayVideoId: uploaded.overlayVideoId,
        duration: uploaded.duration,
        fileHash: uploaded.fileHash,
        sizeBytes: uploaded.compressedSizeBytes,
        width: uploaded.width,
        height: uploaded.height,
        wordIds: [],
        size: 'fullscreen',
        position: 'center',
        animation: 'none',
        color: badgeColor,
      };

      setIsEditingExistingBgClip(false);
      setIsBgAnimDropdownOpen(false);
      setDraftBgClip(newDraft);
    } catch (err: any) {
      console.error('Background video processing error:', err);
      showBgBanner(
        toUserError(err?.message, [/size limit/i, /duration limit/i, /combined limit/i, /4\.0 mb/i, /3 seconds/i]),
        'warning'
      );
    } finally {
      setIsUploadingBgVideo(false);
      setReplacingBgId(null);
    }
  };

  const handleToggleWordForBgDraft = (word: WordItem, idx: number) => {
    if (!draftBgClip) return;
    if (lockedBgWordOwnerMap.has(word.id)) return;

    const { minIdx, maxIdx, selectedSet } = draftBgSelectionBounds;
    if (selectedSet.size === 0) {
      setDraftBgClip({ ...draftBgClip, wordIds: [word.id] });
      return;
    }

    if (selectedSet.has(word.id)) {
      if (idx === minIdx || idx === maxIdx) {
        setDraftBgClip({
          ...draftBgClip,
          wordIds: draftBgClip.wordIds.filter((id) => id !== word.id),
        });
      } else {
        showBgBanner('Uncheck from the first or last selected word to keep the background clip continuous.', 'warning');
      }
      return;
    }

    if (idx === minIdx - 1 || idx === maxIdx + 1) {
      const nextSet = new Set(draftBgClip.wordIds);
      nextSet.add(word.id);
      const selectedList = words.filter((w) => nextSet.has(w.id));
      setDraftBgClip({ ...draftBgClip, wordIds: selectedList.map((w) => w.id) });
    }
  };

  const handleSaveDraftBgClip = () => {
    if (!draftBgClip || !onUpdateGreenScreenBgClips) return;
    if (draftBgClip.wordIds.length === 0) {
      showBgBanner('Please select at least one word for this background clip.', 'warning');
      return;
    }
    const wasVideo = draftBgClip.mediaType === 'video';
    if (isEditingExistingBgClip) {
      onUpdateGreenScreenBgClips(
        greenScreenBgClips.map((bg) => (bg.id === draftBgClip.id ? draftBgClip : bg))
      );
    } else {
      onUpdateGreenScreenBgClips([...greenScreenBgClips, draftBgClip]);
    }
    setDraftBgClip(null);
    setIsEditingExistingBgClip(false);
    setIsBgAnimDropdownOpen(false);
    showBgBanner(
      wasVideo
        ? 'Background video clip saved! Select more clips or render when ready.'
        : 'Background image saved! Select more clips or render when ready.',
      'info'
    );
  };

  const handleCancelDraftBgClip = () => {
    setDraftBgClip(null);
    setIsEditingExistingBgClip(false);
    setIsBgAnimDropdownOpen(false);
  };

  const handleEditBgClip = (clip: ImageOverlayItem) => {
    if (draftBgClip) {
      showBgBanner('Finish or cancel the active background selection first.', 'warning');
      return;
    }
    setIsEditingExistingBgClip(true);
    setIsBgAnimDropdownOpen(false);
    setDraftBgClip({ ...clip });
  };

  const handleDeleteBgClip = (clipId: string) => {
    if (draftBgClip?.id === clipId) {
      setDraftBgClip(null);
      setIsEditingExistingBgClip(false);
    }
    onUpdateGreenScreenBgClips?.(greenScreenBgClips.filter((bg) => bg.id !== clipId));
    showBgBanner('Background clip removed and assigned words are unlocked.', 'info');
  };

  const handleToggleBgClipGreenScreen = (clipId: string) => {
    const next = greenScreenBgClips.map((bg) =>
      bg.id === clipId
        ? {
            ...bg,
            removeGreenScreen: !bg.removeGreenScreen,
            greenScreenSensitivity: bg.greenScreenSensitivity ?? 0.08,
          }
        : bg
    );
    onUpdateGreenScreenBgClips?.(next);
    if (draftBgClip?.id === clipId) {
      setDraftBgClip((prev) =>
        prev
          ? {
              ...prev,
              removeGreenScreen: !prev.removeGreenScreen,
              greenScreenSensitivity: prev.greenScreenSensitivity ?? 0.08,
            }
          : prev
      );
    }
  };

  const handleBgClipGreenScreenSensitivityChange = (clipId: string, val: number) => {
    const safeVal = Math.max(0.02, Math.min(0.42, Number(val.toFixed(2))));
    const next = greenScreenBgClips.map((bg) =>
      bg.id === clipId ? { ...bg, greenScreenSensitivity: safeVal } : bg
    );
    onUpdateGreenScreenBgClips?.(next);
    if (draftBgClip?.id === clipId) {
      setDraftBgClip((prev) => (prev ? { ...prev, greenScreenSensitivity: safeVal } : prev));
    }
  };

  // Shifted from Edit Words -> Advanced Features: Image & Video Overlays (unchanged behavior)
  const canUseImageOverlays = true;
  const canUseVideoOverlays = true;
  const [showAdvancedFeatures, setShowAdvancedFeatures] = useState<boolean>(
    () => overlays.length > 0
  );
  const overlayFileInputRef = useRef<HTMLInputElement | null>(null);
  const overlayVideoFileInputRef = useRef<HTMLInputElement | null>(null);
  const [isCompressingOverlay, setIsCompressingOverlay] = useState(false);
  const [isUploadingVideoOverlay, setIsUploadingVideoOverlay] = useState(false);
  const [draftOverlay, setDraftOverlay] = useState<ImageOverlayItem | null>(null);
  const [isEditingExistingOverlay, setIsEditingExistingOverlay] = useState(false);
  const [isOvAnimDropdownOpen, setIsOvAnimDropdownOpen] = useState(false);
  const [ovStatusBanner, setOvStatusBanner] = useState<{
    type: 'info' | 'warning';
    text: string;
  } | null>(null);

  useBackButton(isOvAnimDropdownOpen, () => setIsOvAnimDropdownOpen(false), 30);
  useBackButton(
    Boolean(draftOverlay) || isCompressingOverlay || isUploadingVideoOverlay,
    () => {
      if (!isCompressingOverlay && !isUploadingVideoOverlay) {
        setDraftOverlay(null);
        setIsEditingExistingOverlay(false);
      }
    },
    15
  );

  const showOvBanner = (text: string, type: 'info' | 'warning' = 'info') => {
    setOvStatusBanner({ text, type });
    setTimeout(() => {
      setOvStatusBanner((cur) => (cur?.text === text ? null : cur));
    }, 4500);
  };

  const isGreenScreenActive =
    currentStyle.animationMode === 'green_screen' ||
    (currentStyle.animationMode === 'motion_explainer' && Boolean(currentStyle.useGreenScreen));

  const allOvBytes = useMemo(
    () =>
      overlays.reduce((acc, ov) => acc + (ov.sizeBytes || 0), 0) +
      (isGreenScreenActive
        ? greenScreenBgClips.reduce((acc, bg) => acc + (bg.sizeBytes || 0), 0)
        : 0),
    [overlays, greenScreenBgClips, isGreenScreenActive]
  );
  const allImageOverlayCount = useMemo(
    () => overlays.filter((ov) => ov.mediaType !== 'video').length,
    [overlays]
  );
  const allVideoOverlayCount = useMemo(
    () => overlays.filter((ov) => ov.mediaType === 'video').length,
    [overlays]
  );
  const totalOverlayCredits = useMemo(
    () =>
      Math.round(
        (allImageOverlayCount * overlayRate + allVideoOverlayCount * videoOverlayRate) * 100
      ) / 100,
    [allImageOverlayCount, allVideoOverlayCount, overlayRate, videoOverlayRate]
  );
  const usedOvCombinedBytes = Math.max(0, videoFileSizeBytes) + allOvBytes;
  const remainingOvBytes = Math.max(0, MAX_COMBINED_STORAGE_BYTES - usedOvCombinedBytes);
  const ovStoragePercent = Math.min(
    100,
    Math.round((usedOvCombinedBytes / MAX_COMBINED_STORAGE_BYTES) * 100)
  );
  const isOvStorageFull = usedOvCombinedBytes >= MAX_COMBINED_STORAGE_BYTES;
  const isOvMaxImagesReached = allImageOverlayCount >= MAX_OVERLAY_IMAGES;
  const isOvMaxVideosReached = allVideoOverlayCount >= MAX_OVERLAY_VIDEOS;

  // Shared cross-lock: any word booked by Overlay Image, Overlay Video, or (when Green Screen is active) BG Image/BG Video is locked here
  const lockedOvWordOwnerMap = useMemo(() => {
    const map = new Map<string, ImageOverlayItem>();
    for (const ov of overlays) {
      if (draftOverlay && ov.id === draftOverlay.id) continue;
      for (const wid of ov.wordIds) {
        map.set(wid, ov);
      }
    }
    if (isGreenScreenActive) {
      for (const bg of greenScreenBgClips) {
        for (const wid of bg.wordIds) {
          if (!map.has(wid)) {
            map.set(wid, bg);
          }
        }
      }
      if (draftBgClip) {
        for (const wid of draftBgClip.wordIds) {
          if (!map.has(wid)) {
            map.set(wid, draftBgClip);
          }
        }
      }
    }
    return map;
  }, [overlays, draftOverlay, greenScreenBgClips, draftBgClip, isGreenScreenActive]);

  const bgClipWordOwnerMap = useMemo(() => {
    const map = new Map<string, ImageOverlayItem>();
    if (!isGreenScreenActive) return map;
    for (const bg of greenScreenBgClips) {
      for (const wid of bg.wordIds) {
        map.set(wid, bg);
      }
    }
    return map;
  }, [greenScreenBgClips, isGreenScreenActive]);

  const draftOvSelectionBounds = useMemo(() => {
    if (!draftOverlay || draftOverlay.wordIds.length === 0) {
      return { minIdx: -1, maxIdx: -1, selectedSet: new Set<string>() };
    }
    const indices = draftOverlay.wordIds
      .map((id) => bgWordIndexMap.get(id))
      .filter((idx): idx is number => typeof idx === 'number')
      .sort((a, b) => a - b);

    if (indices.length === 0) {
      return { minIdx: -1, maxIdx: -1, selectedSet: new Set<string>() };
    }
    return {
      minIdx: indices[0],
      maxIdx: indices[indices.length - 1],
      selectedSet: new Set(draftOverlay.wordIds),
    };
  }, [draftOverlay, bgWordIndexMap]);

  const handleAddOverlayClick = () => {
    replacingOvTargetIdRef.current = null;
    if (!canUseImageOverlays) {
      showOvBanner('Image Overlays unlock with the 1 Month Access Pass or higher.', 'warning');
      onOpenAccessPass?.();
      return;
    }
    if (draftOverlay) {
      showOvBanner('Finish or cancel the current overlay before adding another item.', 'warning');
      return;
    }
    if (isOvMaxImagesReached) {
      showOvBanner(`Maximum limit reached: You can add up to ${MAX_OVERLAY_IMAGES} image overlays per video.`, 'warning');
      return;
    }
    if (isOvStorageFull) {
      showOvBanner('File size limit exceeded: Combined storage already reached 200.0 MB.', 'warning');
      return;
    }
    overlayFileInputRef.current?.click();
  };

  const handleAddVideoOverlayClick = () => {
    replacingOvTargetIdRef.current = null;
    if (!canUseVideoOverlays) {
      showOvBanner('Video Overlays unlock with the 3 Months Access Pass or 6 Months VIP.', 'warning');
      onOpenAccessPass?.();
      return;
    }
    if (draftOverlay) {
      showOvBanner('Finish or cancel the current overlay before adding another item.', 'warning');
      return;
    }
    if (isOvMaxVideosReached) {
      showOvBanner(`Maximum limit reached: You can upload up to ${MAX_OVERLAY_VIDEOS} video clips as overlays.`, 'warning');
      return;
    }
    if (isOvStorageFull) {
      showOvBanner('File size limit exceeded: Combined storage already reached 200.0 MB.', 'warning');
      return;
    }
    overlayVideoFileInputRef.current?.click();
  };

  const handleReplaceOverlayClick = (ov: ImageOverlayItem) => {
    if (isCompressingOverlay || isUploadingVideoOverlay || replacingOvId) return;
    replacingOvTargetIdRef.current = ov.id;
    if (ov.mediaType === 'video') {
      overlayVideoFileInputRef.current?.click();
    } else {
      overlayFileInputRef.current?.click();
    }
  };

  const handleOverlayFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const replaceId = replacingOvTargetIdRef.current;
    replacingOvTargetIdRef.current = null;
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      showOvBanner('Please select a valid image file from your gallery.', 'warning');
      return;
    }

    if (!replaceId && allImageOverlayCount >= MAX_OVERLAY_IMAGES) {
      showOvBanner(`Maximum limit reached: You can add up to ${MAX_OVERLAY_IMAGES} image overlays per video.`, 'warning');
      return;
    }

    setIsCompressingOverlay(true);
    if (replaceId) setReplacingOvId(replaceId);
    try {
      const compressed = await compressImageToWebP(file);

      if (
        overlays.some(
          (ov) =>
            ov.id !== replaceId &&
            (ov.fileHash === compressed.fileHash || ov.id === compressed.fileHash)
        )
      ) {
        showOvBanner('This image has already been added. Each image must be unique.', 'warning');
        return;
      }

      const existingOv = replaceId
        ? overlays.find((ov) => ov.id === replaceId)
        : undefined;
      const projectedTotal =
        usedOvCombinedBytes - (existingOv?.sizeBytes || 0) + compressed.sizeBytes;
      if (projectedTotal > MAX_COMBINED_STORAGE_BYTES) {
        showOvBanner(
          `File size limit exceeded: Adding this image (${formatBytesCompact(compressed.sizeBytes)}) exceeds the 200.0 MB combined limit.`,
          'warning'
        );
        return;
      }

      if (replaceId && existingOv) {
        const replacedItem: ImageOverlayItem = {
          ...existingOv,
          mediaType: 'image',
          name: file.name.replace(/\.[^.]+$/, '') || existingOv.name,
          dataUrl: compressed.dataUrl,
          previewThumbUrl: compressed.previewThumbUrl,
          fileHash: compressed.fileHash,
          sizeBytes: compressed.sizeBytes,
          width: compressed.width,
          height: compressed.height,
        };
        if (compressed.previewThumbUrl) {
          overlayThumbMapRef.current = {
            ...overlayThumbMapRef.current,
            [replaceId]: compressed.previewThumbUrl,
          };
          setOverlayThumbMap((prev) => ({
            ...prev,
            [replaceId]: compressed.previewThumbUrl,
          }));
        }
        onUpdateOverlays?.(
          overlays.map((ov) => (ov.id === replaceId ? replacedItem : ov))
        );
        if (draftOverlay?.id === replaceId) {
          setDraftOverlay(replacedItem);
        }
        showOvBanner('Overlay image replaced!', 'info');
        return;
      }

      const usedColors = new Set(overlays.map((o) => o.color));
      const badgeColor =
        OVERLAY_BADGE_COLORS.find((c) => !usedColors.has(c)) ||
        OVERLAY_BADGE_COLORS[overlays.length % OVERLAY_BADGE_COLORS.length];

      const newDraft: ImageOverlayItem = {
        id: `ov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        mediaType: 'image',
        name: file.name.replace(/\.[^.]+$/, '') || `Image ${allImageOverlayCount + 1}`,
        dataUrl: compressed.dataUrl,
        previewThumbUrl: compressed.previewThumbUrl,
        fileHash: compressed.fileHash,
        sizeBytes: compressed.sizeBytes,
        width: compressed.width,
        height: compressed.height,
        wordIds: [],
        size: 'fullscreen',
        position: 'center',
        animation: 'none',
        color: badgeColor,
      };

      setIsEditingExistingOverlay(false);
      setIsOvAnimDropdownOpen(false);
      setDraftOverlay(newDraft);
    } catch (err: any) {
      console.error('Image overlay processing error:', err);
      showOvBanner(
        toUserError(err?.message, [/size limit/i, /combined limit/i]),
        'warning'
      );
    } finally {
      setIsCompressingOverlay(false);
      setReplacingOvId(null);
    }
  };

  const handleVideoOverlayFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const replaceId = replacingOvTargetIdRef.current;
    replacingOvTargetIdRef.current = null;
    if (!file) return;

    if (!file.type.startsWith('video/')) {
      showOvBanner('Please select a valid video clip from your gallery.', 'warning');
      return;
    }

    if (!replaceId && allVideoOverlayCount >= MAX_OVERLAY_VIDEOS) {
      showOvBanner(`Maximum limit reached: You can upload up to ${MAX_OVERLAY_VIDEOS} video clips as overlays.`, 'warning');
      return;
    }

    if (file.size > MAX_VIDEO_OVERLAY_BYTES) {
      const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
      showOvBanner(
        `File size limit exceeded: Video clip must be 4.0 MB or smaller (selected: ${sizeMB} MB).`,
        'warning'
      );
      return;
    }

    setIsUploadingVideoOverlay(true);
    if (replaceId) setReplacingOvId(replaceId);
    try {
      const uploaded = await prepareAndUploadOverlayVideo(file);

      if (overlays.some((ov) => ov.id !== replaceId && ov.fileHash === uploaded.fileHash)) {
        showOvBanner('This video clip has already been imported. Each clip can only be used once.', 'warning');
        return;
      }

      const existingOv = replaceId
        ? overlays.find((ov) => ov.id === replaceId)
        : undefined;
      const projectedTotal =
        usedOvCombinedBytes - (existingOv?.sizeBytes || 0) + uploaded.compressedSizeBytes;
      if (projectedTotal > MAX_COMBINED_STORAGE_BYTES) {
        showOvBanner(
          `File size limit exceeded: Adding this clip (${formatBytesCompact(uploaded.compressedSizeBytes)}) exceeds the 200.0 MB combined limit.`,
          'warning'
        );
        return;
      }

      if (replaceId && existingOv) {
        const replacedItem: ImageOverlayItem = {
          ...existingOv,
          mediaType: 'video',
          name: file.name.replace(/\.[^.]+$/, '') || existingOv.name,
          dataUrl: uploaded.thumbnailDataUrl,
          previewThumbUrl: uploaded.thumbnailDataUrl,
          overlayVideoId: uploaded.overlayVideoId,
          duration: uploaded.duration,
          fileHash: uploaded.fileHash,
          sizeBytes: uploaded.compressedSizeBytes,
          width: uploaded.width,
          height: uploaded.height,
        };
        if (uploaded.thumbnailDataUrl) {
          overlayThumbMapRef.current = {
            ...overlayThumbMapRef.current,
            [replaceId]: uploaded.thumbnailDataUrl,
          };
          setOverlayThumbMap((prev) => ({
            ...prev,
            [replaceId]: uploaded.thumbnailDataUrl,
          }));
        }
        onUpdateOverlays?.(
          overlays.map((ov) => (ov.id === replaceId ? replacedItem : ov))
        );
        if (draftOverlay?.id === replaceId) {
          setDraftOverlay(replacedItem);
        }
        showOvBanner('Video overlay replaced!', 'info');
        return;
      }

      const usedColors = new Set(overlays.map((o) => o.color));
      const badgeColor =
        OVERLAY_BADGE_COLORS.find((c) => !usedColors.has(c)) ||
        OVERLAY_BADGE_COLORS[overlays.length % OVERLAY_BADGE_COLORS.length];

      const newDraft: ImageOverlayItem = {
        id: `ov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        mediaType: 'video',
        name: file.name.replace(/\.[^.]+$/, '') || `Video Clip ${allVideoOverlayCount + 1}`,
        dataUrl: uploaded.thumbnailDataUrl,
        previewThumbUrl: uploaded.thumbnailDataUrl,
        overlayVideoId: uploaded.overlayVideoId,
        duration: uploaded.duration,
        fileHash: uploaded.fileHash,
        sizeBytes: uploaded.compressedSizeBytes,
        width: uploaded.width,
        height: uploaded.height,
        wordIds: [],
        size: 'fullscreen',
        position: 'center',
        animation: 'none',
        color: badgeColor,
      };

      setIsEditingExistingOverlay(false);
      setIsOvAnimDropdownOpen(false);
      setDraftOverlay(newDraft);
    } catch (err: any) {
      console.error('Video overlay processing error:', err);
      showOvBanner(
        toUserError(err?.message, [/size limit/i, /duration limit/i, /combined limit/i, /4\.0 mb/i, /3 seconds/i]),
        'warning'
      );
    } finally {
      setIsUploadingVideoOverlay(false);
      setReplacingOvId(null);
    }
  };

  const handleToggleWordForOvDraft = (word: WordItem, idx: number) => {
    if (!draftOverlay) return;
    if (lockedOvWordOwnerMap.has(word.id)) {
      return;
    }

    const { minIdx, maxIdx, selectedSet } = draftOvSelectionBounds;

    if (selectedSet.size === 0) {
      setDraftOverlay({
        ...draftOverlay,
        wordIds: [word.id],
      });
      return;
    }

    if (selectedSet.has(word.id)) {
      if (idx === minIdx || idx === maxIdx) {
        const nextIds = draftOverlay.wordIds.filter((id) => id !== word.id);
        setDraftOverlay({
          ...draftOverlay,
          wordIds: nextIds,
        });
      } else {
        showOvBanner('Uncheck from the first or last selected word to keep the overlay continuous.', 'warning');
      }
      return;
    }

    if (idx === minIdx - 1 || idx === maxIdx + 1) {
      const nextSet = new Set(draftOverlay.wordIds);
      nextSet.add(word.id);
      const selectedList = words.filter((w) => nextSet.has(w.id));

      setDraftOverlay({
        ...draftOverlay,
        wordIds: selectedList.map((w) => w.id),
      });
    }
  };

  const handleSaveDraftOverlay = () => {
    if (!draftOverlay || !onUpdateOverlays) return;
    if (draftOverlay.wordIds.length === 0) {
      showOvBanner('Please check at least one word for this overlay.', 'warning');
      return;
    }

    const wasVideo = draftOverlay.mediaType === 'video';
    if (isEditingExistingOverlay) {
      onUpdateOverlays(
        overlays.map((ov) => (ov.id === draftOverlay.id ? draftOverlay : ov))
      );
    } else {
      onUpdateOverlays([...overlays, draftOverlay]);
    }
    setDraftOverlay(null);
    setIsEditingExistingOverlay(false);
    setIsOvAnimDropdownOpen(false);
    showOvBanner(
      wasVideo
        ? 'Video overlay saved! You can add more overlays or generate your video.'
        : 'Image overlay saved! You can add another image or generate your video.',
      'info'
    );
  };

  const handleCancelDraftOverlay = () => {
    setDraftOverlay(null);
    setIsEditingExistingOverlay(false);
    setIsOvAnimDropdownOpen(false);
  };

  const handleEditOverlay = (ov: ImageOverlayItem) => {
    if (draftOverlay) {
      showOvBanner('Finish or cancel the active overlay selection first.', 'warning');
      return;
    }
    setIsEditingExistingOverlay(true);
    setIsOvAnimDropdownOpen(false);
    setDraftOverlay({ ...ov });
  };

  const handleDeleteOverlay = (overlayId: string) => {
    if (draftOverlay?.id === overlayId) {
      setDraftOverlay(null);
      setIsEditingExistingOverlay(false);
    }
    onUpdateOverlays?.(overlays.filter((ov) => ov.id !== overlayId));
    showOvBanner('Overlay removed and assigned words are now unlocked.', 'info');
  };

  const handleToggleOverlayGreenScreen = (overlayId: string) => {
    const next = overlays.map((ov) =>
      ov.id === overlayId
        ? {
            ...ov,
            removeGreenScreen: !ov.removeGreenScreen,
            greenScreenSensitivity: ov.greenScreenSensitivity ?? 0.08,
          }
        : ov
    );
    onUpdateOverlays?.(next);
    if (draftOverlay?.id === overlayId) {
      setDraftOverlay((prev) =>
        prev
          ? {
              ...prev,
              removeGreenScreen: !prev.removeGreenScreen,
              greenScreenSensitivity: prev.greenScreenSensitivity ?? 0.08,
            }
          : prev
      );
    }
  };

  const handleOverlayGreenScreenSensitivityChange = (overlayId: string, val: number) => {
    const safeVal = Math.max(0.02, Math.min(0.42, Number(val.toFixed(2))));
    const next = overlays.map((ov) =>
      ov.id === overlayId ? { ...ov, greenScreenSensitivity: safeVal } : ov
    );
    onUpdateOverlays?.(next);
    if (draftOverlay?.id === overlayId) {
      setDraftOverlay((prev) => (prev ? { ...prev, greenScreenSensitivity: safeVal } : prev));
    }
  };

  // Keep a live ref so sequential drag/resize updates don't clobber each other within one render tick
  const latestStyleRef = useRef<SubtitleStyle>(currentStyle);
  latestStyleRef.current = currentStyle;
  const applyStylePatch = (patch: Partial<SubtitleStyle>) => {
    const cur = latestStyleRef.current;
    let changed = false;
    for (const key of Object.keys(patch) as Array<keyof SubtitleStyle>) {
      if (cur[key] !== patch[key]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    const next = { ...cur, ...patch };
    latestStyleRef.current = next;
    onStyleChange(next);
  };

  // Is video landscape (16:9), square (1:1), 4:5 portrait feed, or vertical (9:16)?
  const isLandscape = videoMetadata ? videoMetadata.aspectRatio > 1.2 : false;
  const isSquare = videoMetadata ? (videoMetadata.aspectRatio >= 0.9 && videoMetadata.aspectRatio <= 1.2) : false;
  const isFeed45 = videoMetadata
    ? videoMetadata.aspectRatioType === '4:5' ||
      (videoMetadata.aspectRatio >= 0.72 && videoMetadata.aspectRatio < 0.9)
    : false;
  const isVertical916 = !isLandscape && !isSquare && !isFeed45;
  const isAiAnimatedMode = currentStyle.animationMode === 'ai_animated';
  const isMotionExplainerMode = currentStyle.animationMode === 'motion_explainer';
  const isEcommerceMode = currentStyle.animationMode === 'ecommerce';
  const isPodcastMode = currentStyle.animationMode === 'podcast';
  const isGreenScreenMode = currentStyle.animationMode === 'green_screen';
  const isText3dMode = currentStyle.animationMode === 'text_3d';

  const explainerDirector = resolveExplainerDirectorConfig(
    currentStyle.motionExplainerDirector,
    Boolean(currentStyle.useGreenScreen)
  );

  const explainerFullScriptText = useMemo(
    () => words.map((w) => w.word).join(' '),
    [words]
  );

  const updateExplainerDirector = (patch: Partial<MotionExplainerAutoDirectorConfig>) => {
    const nextDir: MotionExplainerAutoDirectorConfig = {
      ...explainerDirector,
      ...patch,
    };
    const nextGs =
      patch.videoPipeline === 'green_screen'
        ? true
        : patch.videoPipeline === 'normal'
        ? false
        : Boolean(currentStyle.useGreenScreen);

    onStyleChange({
      ...currentStyle,
      useGreenScreen: nextGs,
      motionExplainerDirector: nextDir,
      ...(nextGs
        ? {
            greenScreenBgType: currentStyle.greenScreenBgType || 'gradient',
            greenScreenBgColor: currentStyle.greenScreenBgColor || '#0f172a',
            greenScreenBgColor2: currentStyle.greenScreenBgColor2 || '#1e1b4b',
            greenScreenKeyColor: currentStyle.greenScreenKeyColor || 'auto',
            greenScreenSimilarity: currentStyle.greenScreenSimilarity ?? 0.08,
            greenScreenBlend: currentStyle.greenScreenBlend ?? 0.08,
            greenScreenScale: currentStyle.greenScreenScale ?? 1.0,
            greenScreenOffsetX: currentStyle.greenScreenOffsetX ?? 0,
            greenScreenOffsetY: currentStyle.greenScreenOffsetY ?? 0,
          }
        : {}),
    });
  };

  const isClaudeMotionEngine = explainerDirector.claudeCodedMotion !== false;
  const explainerBtnCreditText = isClaudeMotionEngine
    ? `~${(explainerRegenRate || 3).toFixed(2)} Credits`
    : `${(explainerRegenRate || 3).toFixed(2)} Credits`;
  const renderEngineCheckboxes = (compact = false) => (
    <div
      className={`inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-950/90 px-1.5 ${
        compact ? 'py-0.5' : 'py-1'
      }`}
      title="Explainer = Gemini Flash (3.00 Credits) · Motion Graphics = Claude Sonnet (API Cost + 30% Margin)"
    >
      <label
        className={`inline-flex items-center gap-1 cursor-pointer select-none px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors ${
          !isClaudeMotionEngine
            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/45'
            : 'text-slate-400 hover:text-slate-200'
        }`}
      >
        <input
          type="checkbox"
          checked={!isClaudeMotionEngine}
          onChange={() => updateExplainerDirector({ claudeCodedMotion: false })}
          className="w-3 h-3 rounded accent-emerald-400 cursor-pointer shrink-0"
        />
        <span>Explainer</span>
      </label>
      <label
        className={`inline-flex items-center gap-1 cursor-pointer select-none px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors ${
          isClaudeMotionEngine
            ? 'bg-fuchsia-500/20 text-fuchsia-200 border border-fuchsia-400/45'
            : 'text-slate-400 hover:text-slate-200'
        }`}
      >
        <input
          type="checkbox"
          checked={isClaudeMotionEngine}
          onChange={() => updateExplainerDirector({ claudeCodedMotion: true })}
          className="w-3 h-3 rounded accent-fuchsia-400 cursor-pointer shrink-0"
        />
        <span>Motion Graphics</span>
      </label>
    </div>
  );

  const updateExplainerScene = (sceneIdx: number, patch: Partial<MotionExplainerScene>) => {
    const plan = currentStyle.motionExplainerPlan;
    if (!plan) return;
    const nextScenes = plan.scenes.map((sc, si) => (si === sceneIdx ? { ...sc, ...patch } : sc));
    onStyleChange({
      ...currentStyle,
      motionExplainerPlan: { ...plan, scenes: nextScenes },
    });
  };

  const updateExplainerSlot = (
    sceneIdx: number,
    slotIdx: number,
    patch: Partial<MotionExplainerSlot>
  ) => {
    const plan = currentStyle.motionExplainerPlan;
    if (!plan) return;
    const targetScene = plan.scenes[sceneIdx];
    const targetSlot = targetScene?.slots?.[slotIdx];
    const nextScenes = plan.scenes.map((sc, si) => {
      if (si !== sceneIdx) return sc;
      const nextSlots = sc.slots.map((sl, sli) =>
        sli !== slotIdx ? sl : { ...sl, ...patch }
      );
      let nextTemplate = sc.template;
      let nextShotMode = sc.shotMode;

      if ('recommendedMediaSize' in patch) {
        if (patch.recommendedMediaSize === 'large') {
          if (
            nextSlots.length === 1 &&
            nextTemplate !== 'stat_highlight' &&
            nextTemplate !== 'donut_gauge' &&
            nextTemplate !== 'quote_card' &&
            nextTemplate !== 'progress_meter'
          ) {
            nextTemplate = 'image_showcase';
          }
          if (nextShotMode === 'presenter_closeup') {
            nextShotMode = currentStyle.motionExplainerDirector?.autoPresenterPip
              ? 'presenter_pip'
              : 'presenter_half';
          }
        } else if (
          patch.recommendedMediaSize === 'icon' &&
          nextSlots.length === 1 &&
          nextTemplate === 'image_showcase'
        ) {
          nextTemplate = 'headline';
        }
      }

      return {
        ...sc,
        template: nextTemplate,
        shotMode: nextShotMode,
        slots: nextSlots,
      };
    });

    let nextSavedAssets = currentStyle.explainerSavedAssets;
    if (targetScene && targetSlot) {
      const mergedSlot = { ...targetSlot, ...patch };
      if ('customImageDataUrl' in patch && patch.customImageDataUrl) {
        nextSavedAssets = upsertExplainerSavedAsset(nextSavedAssets, {
          scene: targetScene,
          slotIdx,
          words,
          customImageDataUrl: patch.customImageDataUrl,
          customImageWidth: mergedSlot.customImageWidth,
          customImageHeight: mergedSlot.customImageHeight,
          recommendedMediaSize: mergedSlot.recommendedMediaSize,
        });
      } else if (
        'customImageDataUrl' in patch &&
        patch.customImageDataUrl === undefined &&
        !patch.iconId
      ) {
        nextSavedAssets = removeExplainerSavedAssetForSlot(
          nextSavedAssets,
          targetScene,
          slotIdx,
          words
        );
      } else if ('iconId' in patch && patch.iconId && !patch.customImageDataUrl) {
        nextSavedAssets = upsertExplainerSavedAsset(nextSavedAssets, {
          scene: targetScene,
          slotIdx,
          words,
          swappedIconId: patch.iconId,
          recommendedMediaSize: mergedSlot.recommendedMediaSize,
        });
      } else if (
        'recommendedMediaSize' in patch &&
        targetSlot.customImageDataUrl
      ) {
        nextSavedAssets = upsertExplainerSavedAsset(nextSavedAssets, {
          scene: targetScene,
          slotIdx,
          words,
          customImageDataUrl: targetSlot.customImageDataUrl,
          customImageWidth: targetSlot.customImageWidth,
          customImageHeight: targetSlot.customImageHeight,
          recommendedMediaSize: patch.recommendedMediaSize,
        });
      }
    }

    onStyleChange({
      ...currentStyle,
      motionExplainerPlan: { ...plan, scenes: nextScenes },
      explainerSavedAssets: nextSavedAssets,
    });
  };

  const filteredExplainerIcons = useMemo(() => {
    const q = iconSearchQuery.trim().toLowerCase();
    return EXPLAINER_ICON_CATALOG.filter((item) => {
      if (iconCategoryFilter !== 'all' && item.category !== iconCategoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        item.keywords.some((kw) => kw.toLowerCase().includes(q))
      );
    });
  }, [iconSearchQuery, iconCategoryFilter]);
  const selectedAiFormat: AiCaptionFormat = currentStyle.aiCaptionFormat || 'small';
  const selectedAiPopMode: AiCaptionPopMode = currentStyle.aiPopMode || 'auto';
  const activePlanFormat: AiCaptionFormat | null = currentStyle.aiCaptionPlan
    ? currentStyle.aiCaptionPlan.format || 'small'
    : null;
  const activePlanPopMode: AiCaptionPopMode | null = currentStyle.aiCaptionPlan
    ? currentStyle.aiCaptionPlan.popMode || 'auto'
    : null;
  const isSelectedFormatDisplayed = Boolean(
    currentStyle.aiCaptionPlan &&
      activePlanFormat === selectedAiFormat &&
      activePlanPopMode === selectedAiPopMode
  );
  const isSelectedFormatCached = isCurrentAiSelectionCached;
  const selectedPopModeLabel =
    selectedAiPopMode === 'single_line'
      ? 'Single Line'
      : selectedAiPopMode === '1'
      ? '1 Pop'
      : selectedAiPopMode === '2'
      ? '2 Pops'
      : selectedAiPopMode === '3'
      ? '3 Pops'
      : 'Auto Pops';
  const formattedRegenCr = Number.isInteger(aiRegenRate)
    ? String(aiRegenRate)
    : aiRegenRate.toFixed(2);
  const isRingMode = isVertical916 && currentStyle.animationMode === 'ring';
  const isTopHeadlineMode = currentStyle.animationMode === 'top_headline';
  const isParagraphMode = currentStyle.animationMode === 'paragraph';
  const isNoteMode = isVertical916 && currentStyle.animationMode === 'note';
  const aspectType: '9:16' | '16:9' | '1:1' | '4:5' = isLandscape
    ? '16:9'
    : isSquare
    ? '1:1'
    : isFeed45
    ? '4:5'
    : '9:16';
  const canvasBgSpec = getCanvasMediaUploadSpec(aspectType);

  const allExplainerSlotsMeta = useMemo(() => {
    const plan = currentStyle.motionExplainerPlan;
    if (!plan || !Array.isArray(plan.scenes)) return [];
    const items: Array<{
      key: string;
      hasCustom: boolean;
      slotSpec: ReturnType<typeof computeExplainerSlotMediaSpec>;
      aiPromptText: string;
      request: ExplainerAssetGenerateRequest;
    }> = [];

    plan.scenes.forEach((scene, sIdx) => {
      if (!Array.isArray(scene.slots) || scene.slots.length === 0) return;
      const sceneTranscriptText = words
        .filter(
          (w) =>
            w.end > (scene.start ?? 0) - 0.15 &&
            w.start < (scene.end ?? 0) + 0.15
        )
        .map((w) => w.word)
        .join(' ');

      scene.slots.forEach((slot, slIdx) => {
        const promptKey = `${scene.id || sIdx}_${slot.id || slIdx}`;
        const hasCustom = Boolean(slot.customImageDataUrl);
        const isLargeShowcase =
          slot.recommendedMediaSize === 'large' || scene.template === 'image_showcase';
        const slotSpec = computeExplainerSlotMediaSpec({
          scene,
          slotIndex: slIdx,
          aspectRatio: aspectType,
          box: currentStyle.motionExplainerBox,
          director: currentStyle.motionExplainerDirector,
          useGreenScreen: Boolean(currentStyle.useGreenScreen),
          behindPresenter: Boolean(currentStyle.motionExplainerBehindPresenter),
        });
        const aiPromptText = buildExplainerSlotAiPrompt({
          scene,
          slot,
          slotSpec,
          sceneTranscript: sceneTranscriptText,
          scriptText: explainerFullScriptText,
          planSummary: plan.summary,
        });
        items.push({
          key: promptKey,
          hasCustom,
          slotSpec,
          aiPromptText,
          request: {
            key: promptKey,
            sceneIdx: sIdx,
            slotIdx: slIdx,
            prompt: aiPromptText,
            isLarge: true,
            widthPx: slotSpec.widthPx,
            heightPx: slotSpec.heightPx,
            aspectRatio: slotSpec.aspectRatio || aspectType,
            label: slot.label || `Scene ${sIdx + 1} Slot ${slIdx + 1}`,
          },
        });
      });
    });

    return items;
  }, [
    currentStyle.motionExplainerPlan,
    currentStyle.motionExplainerBox,
    currentStyle.motionExplainerDirector,
    currentStyle.useGreenScreen,
    currentStyle.motionExplainerBehindPresenter,
    words,
    aspectType,
    explainerFullScriptText,
  ]);

  const explainerSlotMetaMap = useMemo(
    () => new Map(allExplainerSlotsMeta.map((m) => [m.key, m])),
    [allExplainerSlotsMeta]
  );

  const explainerSlotKeysSig = useMemo(
    () => allExplainerSlotsMeta.map((m) => m.key).join('|'),
    [allExplainerSlotsMeta]
  );

  useEffect(() => {
    const validKeys = new Set(explainerSlotKeysSig ? explainerSlotKeysSig.split('|') : []);
    setSelectedAutoGenKeys((prev) => {
      const prevKeys = Object.keys(prev);
      if (prevKeys.length === 0) return prev;
      const next: Record<string, boolean> = {};
      let changed = false;
      for (const k of prevKeys) {
        if (prev[k] && validKeys.has(k)) {
          next[k] = true;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [explainerSlotKeysSig]);

  const missingExplainerSlotKeys = useMemo(
    () => allExplainerSlotsMeta.filter((m) => !m.hasCustom).map((m) => m.key),
    [allExplainerSlotsMeta]
  );

  const selectedAutoGenRequests = useMemo(
    () =>
      allExplainerSlotsMeta
        .filter((m) => Boolean(selectedAutoGenKeys[m.key]))
        .map((m) => m.request),
    [allExplainerSlotsMeta, selectedAutoGenKeys]
  );

  const selectedAutoGenCost = Number(
    (selectedAutoGenRequests.length * explainerAssetRate).toFixed(2)
  );

  const handleTriggerBatchAutoGenerate = async () => {
    if (!onGenerateExplainerAssets || selectedAutoGenRequests.length === 0 || explainerAssetGenerating) {
      return;
    }
    const result = await onGenerateExplainerAssets(selectedAutoGenRequests);
    if (result.succeededKeys.length > 0) {
      const succeededSet = new Set<string>(result.succeededKeys);
      setSelectedAutoGenKeys((prev) => {
        const next = { ...prev };
        for (const k of result.succeededKeys) {
          delete next[k];
        }
        return next;
      });
      setRecentlyGeneratedKeys((prev) => {
        const next = { ...prev };
        for (const k of succeededSet) {
          next[k] = true;
        }
        return next;
      });
    }
  };

  // Dynamic preview aspect ratio class
  const previewAspectClass = isLandscape
    ? 'aspect-[16/9] max-w-[360px]'
    : isSquare
    ? 'aspect-[1/1] max-w-[300px]'
    : isFeed45
    ? 'aspect-[4/5] max-w-[270px]'
    : 'aspect-[9/16] max-w-[260px]';
  const previewMaxWClass = isLandscape
    ? 'max-w-[360px]'
    : isSquare
    ? 'max-w-[300px]'
    : isFeed45
    ? 'max-w-[270px]'
    : 'max-w-[260px]';

  // Full spoken words list so every caption & timestamped overlay across the video previews accurately
  const sampleWords = useMemo(
    () =>
      words.length > 0
        ? words
        : [
            { id: '1', word: 'Sample', start: 0, end: 0.5 },
            { id: '2', word: 'caption', start: 0.5, end: 1.0 },
            { id: '3', word: 'preview', start: 1.0, end: 1.5 },
            { id: '4', word: 'style', start: 1.5, end: 2.0 },
            { id: '5', word: 'motion', start: 2.0, end: 2.5 },
            { id: '6', word: 'text', start: 2.5, end: 3.0 },
          ],
    [words]
  );

  const savedActiveOverlays = useMemo(
    () => overlays.filter((ov) => ov.wordIds.length > 0),
    [overlays]
  );
  const activeOverlays = useMemo(
    () => (areForegroundOverlaysBypassed ? [] : savedActiveOverlays),
    [areForegroundOverlaysBypassed, savedActiveOverlays]
  );

  // Extract single ~6-7 KB static main video thumbnail once per videoUrl (no <video> playback!)
  useEffect(() => {
    let cancelled = false;
    if (!videoUrl || currentStyle.isAudioSource) {
      setMainVideoThumbUrl((prev) => (prev === null ? prev : null));
      return;
    }
    extractTinyVideoThumbnail(videoUrl).then((thumb) => {
      if (!cancelled) {
        setMainVideoThumbUrl((prev) => (prev === thumb ? prev : thumb));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [videoUrl, currentStyle.isAudioSource]);

  const latestOverlaysRef = useRef<ImageOverlayItem[]>(overlays);
  latestOverlaysRef.current = overlays;
  const latestBgClipsRef = useRef<ImageOverlayItem[]>(greenScreenBgClips);
  latestBgClipsRef.current = greenScreenBgClips;
  const latestDraftOverlayRef = useRef<ImageOverlayItem | null>(draftOverlay);
  latestDraftOverlayRef.current = draftOverlay;
  const latestDraftBgClipRef = useRef<ImageOverlayItem | null>(draftBgClip);
  latestDraftBgClipRef.current = draftBgClip;

  // Primitive signature so pure move/resize updates never re-trigger thumbnail generation
  const mediaThumbSig = useMemo(() => {
    const parts: string[] = [];
    for (const ov of overlays) {
      parts.push(`o:${ov.id}:${ov.fileHash || ov.sizeBytes || 0}:${ov.previewThumbUrl ? 1 : 0}`);
    }
    for (const bg of greenScreenBgClips) {
      parts.push(`b:${bg.id}:${bg.fileHash || bg.sizeBytes || 0}:${bg.previewThumbUrl ? 1 : 0}`);
    }
    if (draftOverlay) {
      parts.push(`do:${draftOverlay.id}:${draftOverlay.fileHash || draftOverlay.sizeBytes || 0}`);
    }
    if (draftBgClip) {
      parts.push(`db:${draftBgClip.id}:${draftBgClip.fileHash || draftBgClip.sizeBytes || 0}`);
    }
    return parts.join('|');
  }, [overlays, greenScreenBgClips, draftOverlay, draftBgClip]);

  // Ensure every overlay & BG clip has a strictly ~5-6 KB static thumbnail for UI lists & Live Preview
  // (full-resolution `dataUrl` is never rendered in list thumbnails and is only sent for video rendering)
  useEffect(() => {
    const allMediaItems: ImageOverlayItem[] = [
      ...latestOverlaysRef.current,
      ...latestBgClipsRef.current,
      ...(latestDraftOverlayRef.current ? [latestDraftOverlayRef.current] : []),
      ...(latestDraftBgClipRef.current ? [latestDraftBgClipRef.current] : []),
    ];
    if (allMediaItems.length === 0) return;
    let cancelled = false;

    const buildMissingThumbs = async () => {
      const updates: Record<string, string> = {};
      for (const ov of allMediaItems) {
        if (cancelled) return;
        if (overlayThumbMapRef.current[ov.id]) continue;
        if (ov.previewThumbUrl && ov.previewThumbUrl.length <= 9200) {
          updates[ov.id] = ov.previewThumbUrl;
          continue;
        }
        const sourceForThumb = ov.previewThumbUrl || ov.dataUrl;
        if (sourceForThumb) {
          const tiny = await generateTinyOverlayThumbnail(
            sourceForThumb,
            `${ov.id}:${ov.fileHash || ov.sizeBytes}`
          );
          if (tiny) {
            updates[ov.id] = tiny;
          }
        }
      }
      if (!cancelled && Object.keys(updates).length > 0) {
        overlayThumbMapRef.current = { ...overlayThumbMapRef.current, ...updates };
        setOverlayThumbMap((prev) => {
          let changed = false;
          for (const k of Object.keys(updates)) {
            if (prev[k] !== updates[k]) {
              changed = true;
              break;
            }
          }
          return changed ? { ...prev, ...updates } : prev;
        });
      }
    };

    void buildMissingThumbs();
    return () => {
      cancelled = true;
    };
  }, [mediaThumbSig]);

  const previewOverlayItems: PreviewOverlayThumbItem[] = useMemo(() => {
    if (activeOverlays.length === 0 || sampleWords.length === 0) return [];
    const resolved = resolveOverlayIntervals(activeOverlays, sampleWords) as any[];
    const byId = new Map<string, ImageOverlayItem>(activeOverlays.map((o) => [o.id, o]));
    return resolved
      .map((r) => {
        const src = byId.get(String(r.id));
        const thumbUrl =
          overlayThumbMap[r.id as string] ||
          (src?.previewThumbUrl && src.previewThumbUrl.length <= 9200 ? src.previewThumbUrl : '');
        return {
          id: r.id,
          mediaType: r.mediaType,
          thumbUrl,
          size: r.size,
          position: r.position,
          animation: r.animation || 'none',
          start: r.start,
          end: r.end,
          width: r.width,
          height: r.height,
          customX: src?.customX,
          customY: src?.customY,
          customScale: src?.customScale,
          removeGreenScreen: r.mediaType === 'video' ? Boolean(src?.removeGreenScreen) : false,
          greenScreenSensitivity:
            r.mediaType === 'video' ? src?.greenScreenSensitivity ?? 0.08 : undefined,
        };
      })
      .filter((item) => Boolean(item.thumbUrl));
  }, [activeOverlays, sampleWords, overlayThumbMap]);

  // Lightweight ~5-6 KB thumbnail-only BG clips for Live Preview (full-size dataUrl stays untouched for video render)
  const previewGreenScreenBgClips: ImageOverlayItem[] = useMemo(
    () =>
      greenScreenBgClips.map((bg) => {
        const tinyThumb =
          overlayThumbMap[bg.id] ||
          (bg.previewThumbUrl && bg.previewThumbUrl.length <= 9200 ? bg.previewThumbUrl : '');
        return {
          ...bg,
          previewThumbUrl: tinyThumb,
        };
      }),
    [greenScreenBgClips, overlayThumbMap]
  );

  // Resolved interactive BG clip thumbnails for Live Preview (natural aspect ratio + drag/resize)
  const previewBgThumbItems: PreviewOverlayThumbItem[] = useMemo(() => {
    if (!isGreenScreenActive || previewGreenScreenBgClips.length === 0 || sampleWords.length === 0) {
      return [];
    }
    const resolved = resolveOverlayIntervals(previewGreenScreenBgClips, sampleWords, true);
    const byId = new Map<string, ImageOverlayItem>(
      previewGreenScreenBgClips.map((b) => [b.id, b])
    );
    return resolved
      .map((r) => {
        const src = byId.get(String(r.id));
        const thumbUrl = src?.previewThumbUrl || '';
        return {
          id: r.id,
          mediaType: r.mediaType,
          thumbUrl,
          size: 'fullscreen' as OverlaySize,
          position: 'center' as OverlayPosition,
          animation: r.animation || 'none',
          start: r.start,
          end: r.end,
          width: r.width,
          height: r.height,
          customX: src?.customX,
          customY: src?.customY,
          customScale: src?.customScale,
          removeGreenScreen: r.mediaType === 'video' ? Boolean(src?.removeGreenScreen) : false,
          greenScreenSensitivity:
            r.mediaType === 'video' ? src?.greenScreenSensitivity ?? 0.08 : undefined,
        };
      })
      .filter((item) => Boolean(item.thumbUrl));
  }, [isGreenScreenActive, previewGreenScreenBgClips, sampleWords]);

  const onUpdateOverlaysRef = useRef(onUpdateOverlays);
  onUpdateOverlaysRef.current = onUpdateOverlays;
  const onUpdateBgClipsRef = useRef(onUpdateGreenScreenBgClips);
  onUpdateBgClipsRef.current = onUpdateGreenScreenBgClips;

  const handleOverlayTransformChange = useCallback((id: string, patch: OverlayTransformPatch) => {
    if (!onUpdateOverlaysRef.current) return;
    const current = latestOverlaysRef.current;
    const target = current.find((ov) => ov.id === id);
    if (!target) return;
    if (
      target.customX === patch.customX &&
      target.customY === patch.customY &&
      target.customScale === patch.customScale
    ) {
      return;
    }
    const next = current.map((ov) => (ov.id === id ? { ...ov, ...patch } : ov));
    latestOverlaysRef.current = next;
    onUpdateOverlaysRef.current(next);
  }, []);

  const handleBgClipTransformChange = useCallback((id: string, patch: OverlayTransformPatch) => {
    if (!onUpdateBgClipsRef.current) return;
    const current = latestBgClipsRef.current;
    const target = current.find((bg) => bg.id === id);
    if (!target) return;
    if (
      target.customX === patch.customX &&
      target.customY === patch.customY &&
      target.customScale === patch.customScale
    ) {
      return;
    }
    const next = current.map((bg) => (bg.id === id ? { ...bg, ...patch } : bg));
    latestBgClipsRef.current = next;
    onUpdateBgClipsRef.current(next);
  }, []);

  const previewTotalDuration = useMemo(() => {
    const lastWordEnd =
      sampleWords.length > 0 ? Number(sampleWords[sampleWords.length - 1].end) || 0 : 0;
    const lastOvEnd =
      previewOverlayItems.length > 0
        ? Math.max(...previewOverlayItems.map((o) => o.end))
        : 0;
    return Math.max(3, Number(videoMetadata?.duration) || 0, lastWordEnd, lastOvEnd);
  }, [videoMetadata?.duration, sampleWords, previewOverlayItems]);

  const usesExternalPreviewClock =
    !currentStyle.noCaptions && (isMotionExplainerMode || isAiAnimatedMode || isNoteMode);

  // Lightweight 12.5fps clock for non-explainer Live Previews (zero video decoding, smooth & hang-free)
  useEffect(() => {
    if (!isPlayingPreview || usesExternalPreviewClock) return;
    let lastTs = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const dt = Math.min(0.25, Math.max(0.02, (now - lastTs) / 1000));
      lastTs = now;
      setPreviewTime((prev) => {
        const next = prev + dt;
        return next >= previewTotalDuration ? 0 : next;
      });
    }, 80);
    return () => clearInterval(timer);
  }, [isPlayingPreview, usesExternalPreviewClock, previewTotalDuration]);

  // Derive activeWordIndex directly from previewTime so captions & overlays stay locked without passive-effect setState cascades
  const activeWordIndex = useMemo(() => {
    if (usesExternalPreviewClock || sampleWords.length === 0) return 0;
    let idx = sampleWords.findIndex(
      (w) => previewTime >= w.start - 0.03 && previewTime <= w.end + 0.05
    );
    if (idx === -1) {
      for (let i = sampleWords.length - 1; i >= 0; i--) {
        if (previewTime >= sampleWords[i].start) {
          idx = i;
          break;
        }
      }
    }
    return idx === -1 ? 0 : idx;
  }, [previewTime, sampleWords, usesExternalPreviewClock]);

  // Current screen words
  const wordsPerScreen = isTopHeadlineMode
    ? Math.max(3, Math.min(6, currentStyle.wordsPerScreen || 3))
    : currentStyle.wordsPerScreen || 3;
  const topHeadlinePreviewGroups = isTopHeadlineMode
    ? groupTopHeadlineWords(sampleWords, wordsPerScreen)
    : [];
  const activeWordId = sampleWords[activeWordIndex]?.id;
  const activeTopHeadlineGroup = isTopHeadlineMode
    ? topHeadlinePreviewGroups.find((g: any) => g.some((w: any) => w.id === activeWordId)) ||
      topHeadlinePreviewGroups[0] ||
      sampleWords.slice(0, 3)
    : [];
  const currentChunkIndex = Math.floor(activeWordIndex / wordsPerScreen);
  const currentScreenWords = isTopHeadlineMode
    ? activeTopHeadlineGroup
    : sampleWords.slice(
        currentChunkIndex * wordsPerScreen,
        currentChunkIndex * wordsPerScreen + wordsPerScreen
      );

  const previewLines = isTopHeadlineMode
    ? splitTopHeadlineIntoLines(currentScreenWords)
    : splitWordsIntoLines(currentScreenWords);

  const [activeMediaTab, setActiveMediaTab] = useState<
    | 'bg_image'
    | 'bg_video'
    | 'overlay_image'
    | 'overlay_video'
    | 'animation_mode'
    | 'advanced_features'
    | null
  >(null);

  useEffect(() => {
    if (draftBgClip) {
      setActiveMediaTab(draftBgClip.mediaType === 'video' ? 'bg_video' : 'bg_image');
    }
  }, [draftBgClip]);

  useEffect(() => {
    if (draftOverlay) {
      setShowAdvancedFeatures(true);
      setActiveMediaTab(draftOverlay.mediaType === 'video' ? 'overlay_video' : 'overlay_image');
    }
  }, [draftOverlay]);

  const renderBgDraftEditor = () =>
    !draftBgClip ? null : (
      <div className="p-3.5 rounded-xl bg-[#0d1524] border border-emerald-400/50 shadow-lg space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className="w-12 h-12 rounded-lg overflow-hidden border-2 shrink-0 bg-slate-950 flex items-center justify-center"
              style={{ borderColor: draftBgClip.color }}
            >
              {(overlayThumbMap[draftBgClip.id] ||
                (draftBgClip.previewThumbUrl && draftBgClip.previewThumbUrl.length <= 9200
                  ? draftBgClip.previewThumbUrl
                  : '')) ? (
                <img
                  src={overlayThumbMap[draftBgClip.id] || draftBgClip.previewThumbUrl}
                  alt={draftBgClip.name}
                  width={48}
                  height={48}
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              ) : draftBgClip.mediaType === 'video' ? (
                <Video className="w-4 h-4 text-[#ff79ba]" />
              ) : (
                <ImagePlus className="w-4 h-4 text-[#00f5d4]" />
              )}
            </div>
            <div className="min-w-0">
              <span className="text-xs font-bold text-white block truncate max-w-[180px]">
                {draftBgClip.name}
              </span>
              <span className="text-[10px] font-mono text-slate-400">
                {draftBgClip.mediaType === 'video'
                  ? (() => {
                      const clipDur = draftBgClip.duration || 0;
                      const matchedDraft = words.filter((w) =>
                        draftBgClip.wordIds.includes(w.id)
                      );
                      if (clipDur > 0 && matchedDraft.length > 0) {
                        const dStart = Math.min(...matchedDraft.map((m) => Number(m.start) || 0));
                        const dEnd = Math.max(...matchedDraft.map((m) => Number(m.end) || 0));
                        const targetDur = Math.max(0.12, dEnd - dStart);
                        if (targetDur < clipDur - 0.01) {
                          return `${clipDur.toFixed(1)}s Clip • ${(clipDur / targetDur).toFixed(2)}x Speed`;
                        }
                        return `${clipDur.toFixed(1)}s Clip • 1x Loop`;
                      }
                      return clipDur
                        ? `${clipDur.toFixed(1)}s Video • Select words below`
                        : 'Select words below';
                    })()
                  : 'Background Image • Select words below'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsBgAnimDropdownOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                  (draftBgClip.animation || 'none') !== 'none'
                    ? 'bg-[#00f5d4]/15 border-[#00f5d4]/50 text-[#00f5d4]'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                <Film className="w-3 h-3 shrink-0 opacity-80" />
                <span>
                  {OVERLAY_ANIMATION_OPTIONS.find(
                    (a) => a.id === (draftBgClip.animation || 'none')
                  )?.shortLabel || 'Transition'}
                </span>
                <ChevronDown
                  className={`w-3 h-3 transition-transform ${
                    isBgAnimDropdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isBgAnimDropdownOpen && (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setIsBgAnimDropdownOpen(false)}
                  />
                  <div className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 w-44 rounded-xl bg-slate-950 border border-[#00f5d4]/40 shadow-2xl p-1 z-30">
                    <div className="px-2 py-1 text-[9px] font-semibold uppercase tracking-wider text-slate-400 border-b border-slate-800/80 mb-0.5">
                      In &amp; Out Transition
                    </div>
                    {OVERLAY_ANIMATION_OPTIONS.map((opt) => {
                      const isSel = (draftBgClip.animation || 'none') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setDraftBgClip({ ...draftBgClip, animation: opt.id });
                            setIsBgAnimDropdownOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                            isSel
                              ? 'bg-[#00f5d4]/20 text-[#00f5d4]'
                              : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                          }`}
                        >
                          <span>{opt.label}</span>
                          {isSel && <Check className="w-3 h-3 text-[#00f5d4]" />}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={handleCancelDraftBgClip}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveDraftBgClip}
              disabled={draftBgClip.wordIds.length === 0}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                draftBgClip.wordIds.length === 0
                  ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  : 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 cursor-pointer'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
              <span>Done ({draftBgClip.wordIds.length}w)</span>
            </button>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-800/80">
          <div className="flex items-center justify-between text-[11px] text-slate-400 mb-2">
            <span>Select continuous words where this background plays:</span>
            {draftBgClip.wordIds.length > 0 && (
              <span className="font-mono text-emerald-300">
                {(() => {
                  const m = words.filter((w) => draftBgClip.wordIds.includes(w.id));
                  return m.length > 0
                    ? `${Math.min(...m.map((x) => x.start)).toFixed(1)}s – ${Math.max(
                        ...m.map((x) => x.end)
                      ).toFixed(1)}s`
                    : '';
                })()}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-44 overflow-y-auto pr-1">
            {words.map((item, idx) => {
              const ownerItem = lockedBgWordOwnerMap.get(item.id);
              const isLocked = Boolean(ownerItem);
              const isBookedByOverlay = overlayWordOwnerMap.has(item.id);
              const { minIdx, maxIdx, selectedSet } = draftBgSelectionBounds;
              const isSelected = selectedSet.has(item.id);
              const isAdjacent =
                !isLocked &&
                !isSelected &&
                (selectedSet.size === 0 || idx === minIdx - 1 || idx === maxIdx + 1);
              const isClickable = !isLocked && (isSelected || isAdjacent);

              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!isClickable}
                  onClick={() => handleToggleWordForBgDraft(item, idx)}
                  title={
                    isLocked && ownerItem
                      ? isBookedByOverlay
                        ? `Already booked by ${ownerItem.mediaType === 'video' ? 'Video Overlay' : 'Image Overlay'}: ${ownerItem.name}`
                        : `Already booked by ${ownerItem.mediaType === 'video' ? 'BG Video' : 'BG Image'}: ${ownerItem.name}`
                      : undefined
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                    isLocked
                      ? 'bg-slate-950/50 border-slate-800/60 text-slate-600 opacity-35 cursor-not-allowed select-none'
                      : isSelected
                      ? 'bg-emerald-500/20 border-emerald-400 text-white cursor-pointer'
                      : isAdjacent
                      ? 'bg-slate-800/90 hover:bg-slate-750 border-slate-600 hover:border-emerald-400/70 text-slate-100 cursor-pointer'
                      : 'bg-slate-900/30 border-slate-800/50 opacity-35 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  {isLocked && ownerItem ? (
                    <Lock className="w-2.5 h-2.5 shrink-0" style={{ color: ownerItem.color }} />
                  ) : (
                    <span
                      className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 ${
                        isSelected
                          ? 'bg-emerald-400 border-emerald-400 text-slate-950'
                          : isAdjacent
                          ? 'bg-slate-950 border-slate-500'
                          : 'bg-slate-950/60 border-slate-800'
                      }`}
                    >
                      {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </span>
                  )}
                  <span
                    className={`font-hind ${
                      isLocked ? 'text-slate-500 line-through decoration-slate-600/70' : ''
                    }`}
                  >
                    {item.word}
                  </span>
                  <span className="text-[9px] font-mono text-slate-500">{item.start}s</span>
                  {isLocked && isBookedByOverlay && (
                    <span className="px-1 py-0.5 rounded text-[8px] font-bold bg-slate-800 text-slate-400 border border-slate-700">
                      OV
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );

  const renderBgClipsTabContent = (tabMediaType: 'image' | 'video') => {
    if (!isGreenScreenActive) {
      return (
        <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/80 space-y-2 text-xs">
          <p className="text-slate-300 font-medium">
            {tabMediaType === 'video'
              ? 'BG Video clips play behind the presenter when Green Screen or Studio Background is enabled.'
              : 'BG Images appear behind the presenter when Green Screen or Studio Background is enabled.'}
          </p>
          <p className="text-[11px] text-slate-400">
            Turn on{' '}
            <span className="text-emerald-300 font-semibold">
              {currentStyle.isAudioSource ? 'Use Studio Background' : 'Use Green Screen Video'}
            </span>{' '}
            to add timestamp {tabMediaType === 'video' ? 'BG videos' : 'BG images'}.
          </p>
        </div>
      );
    }

    const sortedBgEntries = greenScreenBgClips
      .map((bg) => {
        const matched = words.filter((w) => bg.wordIds.includes(w.id));
        const start =
          matched.length > 0
            ? Math.min(...matched.map((m) => Number(m.start) || 0))
            : Number.POSITIVE_INFINITY;
        const end =
          matched.length > 0 ? Math.max(...matched.map((m) => Number(m.end) || 0)) : 0;
        const hasFullscreenOvConflict =
          !areForegroundOverlaysBypassed &&
          bg.wordIds.some((wid) => overlayWordOwnerMap.get(wid)?.size === 'fullscreen');
        return { bg, matched, start, end, hasFullscreenOvConflict };
      })
      .sort((a, b) => a.start - b.start);

    const activeEntryIndex = sortedBgEntries.findIndex((entry, i) => {
      if (entry.matched.length === 0 || !Number.isFinite(entry.start)) return false;
      const nextEntry = sortedBgEntries[i + 1];
      const effectiveEnd =
        nextEntry && Number.isFinite(nextEntry.start)
          ? Math.min(entry.end, nextEntry.start)
          : entry.end;
      const isLast = i === sortedBgEntries.length - 1;
      return (
        previewTime >= entry.start &&
        (isLast ? previewTime <= effectiveEnd : previewTime < effectiveEnd)
      );
    });

    const filteredBgEntries = sortedBgEntries.filter(({ bg }) =>
      tabMediaType === 'video' ? bg.mediaType === 'video' : bg.mediaType !== 'video'
    );
    const anyFullscreenOvConflict = filteredBgEntries.some(
      (entry) => entry.hasFullscreenOvConflict
    );
    const playheadPct =
      previewTotalDuration > 0
        ? Math.max(0, Math.min(100, (previewTime / previewTotalDuration) * 100))
        : 0;
    const isDraftMatchingTab =
      Boolean(draftBgClip) &&
      (tabMediaType === 'video'
        ? draftBgClip?.mediaType === 'video'
        : draftBgClip?.mediaType !== 'video');

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-xs font-semibold text-slate-200 block">
              {tabMediaType === 'video'
                ? 'Timestamp BG Video Clips (Max 3s)'
                : 'Timestamp BG Images'}
            </span>
            <span className="text-[11px] text-slate-400">
              {tabMediaType === 'video'
                ? 'Import 3s video clips and assign them to spoken word timestamps behind graphics & speaker'
                : 'Import background images and assign them to spoken word timestamps behind graphics & speaker'}
            </span>
            <span className="text-[10px] font-mono text-cyan-300 block mt-0.5">
              {canvasBgSpec.specText}
            </span>
          </div>
          {tabMediaType === 'image' ? (
            <button
              type="button"
              onClick={handleAddBgImageClick}
              disabled={
                isCompressingBgImage ||
                isUploadingBgVideo ||
                Boolean(draftBgClip) ||
                isMaxBgImagesReached ||
                isBgStorageFull
              }
              className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors shrink-0 ${
                isCompressingBgImage ||
                isUploadingBgVideo ||
                Boolean(draftBgClip) ||
                isMaxBgImagesReached ||
                isBgStorageFull
                  ? 'bg-slate-950 border-slate-800 text-slate-600 cursor-not-allowed'
                  : 'bg-[#00f5d4]/15 hover:bg-[#00f5d4]/25 text-[#00f5d4] border-[#00f5d4]/50 cursor-pointer'
              }`}
              title="Add a background image for selected timestamps"
            >
              {isCompressingBgImage ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ImagePlus className="w-3.5 h-3.5" />
              )}
              <span>{isCompressingBgImage ? 'Processing...' : '+ Add BG Image'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleAddBgVideoClick}
              disabled={
                isCompressingBgImage ||
                isUploadingBgVideo ||
                Boolean(draftBgClip) ||
                isMaxBgVideosReached ||
                isBgStorageFull
              }
              className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors shrink-0 ${
                isCompressingBgImage ||
                isUploadingBgVideo ||
                Boolean(draftBgClip) ||
                isMaxBgVideosReached ||
                isBgStorageFull
                  ? 'bg-slate-950 border-slate-800 text-slate-600 cursor-not-allowed'
                  : 'bg-[#f72585]/15 hover:bg-[#f72585]/25 text-[#ff6eb4] border-[#f72585]/50 cursor-pointer'
              }`}
              title="Add a muted background video clip (max 3s, 4 MB) for selected timestamps"
            >
              {isUploadingBgVideo ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Video className="w-3.5 h-3.5" />
              )}
              <span>{isUploadingBgVideo ? 'Processing Clip...' : '+ Add BG Video (3s)'}</span>
            </button>
          )}
        </div>

        {/* Independent BG Clips Quota Counter Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-950/75 border border-slate-800/80 text-[11px] font-mono">
          <div className="flex flex-wrap items-center gap-2 text-slate-300">
            {tabMediaType === 'image' ? (
              <span>
                BG Images:{' '}
                <strong className={isMaxBgImagesReached ? 'text-amber-300' : 'text-[#00f5d4]'}>
                  {bgImageCount}/{MAX_OVERLAY_IMAGES}
                </strong>
              </span>
            ) : (
              <span>
                BG Videos:{' '}
                <strong className={isMaxBgVideosReached ? 'text-amber-300' : 'text-[#ff79ba]'}>
                  {bgVideoCount}/{MAX_OVERLAY_VIDEOS}
                </strong>
              </span>
            )}
          </div>
          <span className={isBgStorageFull ? 'text-rose-400 font-semibold' : 'text-slate-400'}>
            {(usedCombinedBytes / (1024 * 1024)).toFixed(2)} / 200.0 MB
          </span>
        </div>

        {bgBanner && (
          <div
            className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
              bgBanner.type === 'warning'
                ? 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                : 'bg-[#00f5d4]/10 border-[#00f5d4]/30 text-[#00f5d4]'
            }`}
          >
            <div className="flex items-center gap-2">
              {bgBanner.type === 'warning' && (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
              )}
              <span>{bgBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setBgBanner(null)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {isDraftMatchingTab && renderBgDraftEditor()}

        {sortedBgEntries.length > 0 && previewTotalDuration > 0 && (
          <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800/90 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-400 font-mono">
              <span className="font-semibold text-slate-300">Background Timeline Coverage</span>
              <span className="text-cyan-300">{previewTotalDuration.toFixed(1)}s Total · Click to jump</span>
            </div>
            <div className="relative h-6 w-full rounded-md bg-slate-900 overflow-hidden border border-slate-800">
              {sortedBgEntries.map(({ bg, matched, start, end }, idx) => {
                if (matched.length === 0 || !Number.isFinite(start)) return null;
                const leftPct = Math.max(0, Math.min(100, (start / previewTotalDuration) * 100));
                const rawWidthPct = Math.max(0, ((end - start) / previewTotalDuration) * 100);
                const widthPct = Math.min(100 - leftPct, rawWidthPct);
                const isActiveSeg = idx === activeEntryIndex;
                return (
                  <button
                    key={bg.id}
                    type="button"
                    onClick={() => setPreviewTime(start)}
                    className={`absolute top-0 bottom-0 border-r border-slate-950/90 transition-all flex items-center justify-center text-[9px] font-bold text-slate-950 overflow-hidden cursor-pointer hover:brightness-110 ${
                      isActiveSeg
                        ? 'opacity-100 ring-1 ring-inset ring-white/95 z-[5] brightness-110'
                        : 'opacity-85'
                    }`}
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      minWidth: '3px',
                      backgroundColor: bg.color,
                    }}
                    title={`#${idx + 1} ${bg.name} (${start.toFixed(1)}s – ${end.toFixed(1)}s) — Click to preview`}
                  >
                    {widthPct >= 5 && (
                      <span className="truncate px-0.5 leading-none">
                        #{idx + 1}
                      </span>
                    )}
                  </button>
                );
              })}
              <div
                className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_6px_rgba(255,255,255,0.95)] z-10"
                style={{ left: `${playheadPct}%` }}
              />
            </div>
          </div>
        )}

        {anyFullscreenOvConflict && (
          <div className="px-2.5 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
            <span>
              Note: A Fullscreen Foreground Overlay overlaps a background clip timestamp and will appear above the background.
            </span>
          </div>
        )}

        {filteredBgEntries.length === 0 ? (
          !isDraftMatchingTab && (
            <div className="text-[11px] text-slate-400 text-center py-3 rounded-xl bg-slate-950/50 border border-slate-800/70">
              {tabMediaType === 'video' ? 'No BG videos added yet.' : 'No BG images added yet.'}
            </div>
          )
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 px-0.5">
              <span className="font-semibold text-slate-200">
                {tabMediaType === 'video'
                  ? `Added BG Videos (${filteredBgEntries.length})`
                  : `Added BG Images (${filteredBgEntries.length})`}
              </span>
              <span className="font-mono text-[10px] text-emerald-300">
                Chronological · Behind presenter
              </span>
            </div>
            <div className="flex flex-col gap-3">
              {filteredBgEntries.map(({ bg, matched, start, end, hasFullscreenOvConflict }, idx) => {
                const timeLabel =
                  matched.length > 0 && Number.isFinite(start)
                    ? `${start.toFixed(1)}s – ${end.toFixed(1)}s`
                    : 'No words';
                const isVideo = bg.mediaType === 'video';
                const animOpt = OVERLAY_ANIMATION_OPTIONS.find(
                  (a) => a.id === (bg.animation || 'none')
                );
                const animLabel = animOpt && animOpt.id !== 'none' ? animOpt.shortLabel : 'Cut';
                const thumbSrc =
                  overlayThumbMap[bg.id] ||
                  (bg.previewThumbUrl && bg.previewThumbUrl.length <= 9200
                    ? bg.previewThumbUrl
                    : '');
                const globalIdx = sortedBgEntries.findIndex((e) => e.bg.id === bg.id);
                const isActiveCard = globalIdx >= 0 && globalIdx === activeEntryIndex;
                return (
                  <div
                    key={bg.id}
                    className={`w-full shrink-0 min-h-[68px] flex flex-wrap items-center justify-between gap-2.5 px-3 py-3 rounded-xl border transition-colors min-w-0 ${
                      isActiveCard
                        ? 'bg-emerald-950 border-emerald-400/70'
                        : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (Number.isFinite(start)) {
                          setPreviewTime(start);
                        }
                      }}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer group"
                      title={
                        Number.isFinite(start)
                          ? `Jump preview to ${start.toFixed(1)}s`
                          : bg.name
                      }
                    >
                      <span
                        className="w-6 h-6 rounded-md text-[10px] font-bold font-mono flex items-center justify-center shrink-0 text-slate-950"
                        style={{ backgroundColor: bg.color }}
                      >
                        #{idx + 1}
                      </span>
                      <div
                        className="relative w-10 h-10 rounded-lg overflow-hidden border-2 shrink-0 bg-slate-950 flex items-center justify-center"
                        style={{ borderColor: bg.color }}
                      >
                        {thumbSrc ? (
                          <img
                            src={thumbSrc}
                            alt={bg.name}
                            width={40}
                            height={40}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        ) : isVideo ? (
                          <Video className="w-4 h-4 text-[#ff79ba]" />
                        ) : (
                          <ImagePlus className="w-4 h-4 text-[#00f5d4]" />
                        )}
                        <span
                          className={`absolute bottom-0 inset-x-0 bg-black/75 text-[7px] font-bold text-center py-0.5 leading-none ${
                            isVideo ? 'text-[#ff79ba]' : 'text-[#00f5d4]'
                          }`}
                        >
                          {isVideo ? 'VID' : 'IMG'}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1 flex flex-col gap-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-semibold text-white group-hover:text-[#00f5d4] transition-colors truncate">
                            {isVideo ? `BG Video #${idx + 1}` : `BG Image #${idx + 1}`}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            ({formatBytesCompact(bg.sizeBytes)})
                          </span>
                          {hasFullscreenOvConflict && (
                            <span
                              className="px-1 py-0.5 rounded text-[8px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 shrink-0"
                              title="Covered by a Fullscreen Foreground Overlay on overlapping words"
                            >
                              OV
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono truncate">
                          {timeLabel} • {bg.wordIds.length}{' '}
                          {bg.wordIds.length === 1 ? 'word' : 'words'} • {animLabel}
                        </div>
                      </div>
                    </button>
                    <div className="flex flex-wrap items-center justify-end gap-2 shrink-0 ml-auto">
                      {isVideo && (
                        <label
                          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] font-medium select-none cursor-pointer transition-colors ${
                            bg.removeGreenScreen
                              ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-300'
                              : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                          }`}
                          title="Remove green screen from this video if present"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(bg.removeGreenScreen)}
                            onChange={() => handleToggleBgClipGreenScreen(bg.id)}
                            className="w-3.5 h-3.5 rounded accent-emerald-400 cursor-pointer"
                          />
                          <span className="whitespace-nowrap">Green Screen</span>
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={() => handleReplaceBgClipClick(bg)}
                        disabled={Boolean(
                          replacingBgId || isCompressingBgImage || isUploadingBgVideo
                        )}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-amber-300 hover:bg-amber-500/10 border border-slate-800 hover:border-amber-400/40 cursor-pointer disabled:text-slate-600 disabled:border-slate-900 disabled:hover:bg-transparent disabled:cursor-not-allowed"
                        title={
                          isVideo
                            ? 'Replace this background video'
                            : 'Replace this background image'
                        }
                      >
                        {replacingBgId === bg.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <RotateCw className="w-3 h-3" />
                        )}
                        <span>{replacingBgId === bg.id ? 'Replacing...' : 'Replace'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditBgClip(bg)}
                        disabled={Boolean(draftBgClip)}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#00f5d4] hover:bg-[#00f5d4]/10 border border-slate-800 hover:border-[#00f5d4]/40 cursor-pointer disabled:text-slate-600 disabled:border-slate-900 disabled:hover:bg-transparent disabled:cursor-not-allowed"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteBgClip(bg.id)}
                        className="p-1.5 rounded-lg text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 border border-slate-800 hover:border-rose-500/30 cursor-pointer"
                        title="Delete background clip and unlock its words"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {isVideo && bg.removeGreenScreen && (
                      <div className="w-full pt-2 mt-0.5 border-t border-slate-800/80 flex flex-col gap-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>Green Screen Sensitivity</span>
                          <span className="font-mono text-emerald-300 tabular-nums">
                            {Math.round((bg.greenScreenSensitivity ?? 0.08) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.02}
                          max={0.42}
                          step={0.01}
                          value={bg.greenScreenSensitivity ?? 0.08}
                          onChange={(e) =>
                            handleBgClipGreenScreenSensitivityChange(
                              bg.id,
                              Number(e.target.value)
                            )
                          }
                          className="w-full h-1.5 accent-emerald-400 cursor-pointer"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderOverlayTabContent = (tabMediaType: 'image' | 'video') => {
    const filteredOverlays = overlays.filter((ov) =>
      tabMediaType === 'video' ? ov.mediaType === 'video' : ov.mediaType !== 'video'
    );
    const isDraftMatchingTab =
      Boolean(draftOverlay) &&
      (tabMediaType === 'video'
        ? draftOverlay?.mediaType === 'video'
        : draftOverlay?.mediaType !== 'video');

    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-xs font-semibold text-white flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#00f5d4] shrink-0" />
              <span>
                {tabMediaType === 'video' ? 'Overlay Videos (Max 3s)' : 'Overlay Images'}
              </span>
            </span>
            <span className="text-[11px] text-slate-400 block">
              {tabMediaType === 'video'
                ? `Add up to ${MAX_OVERLAY_VIDEOS} muted 3s video clips (max 4 MB) on selected words.`
                : `Add up to ${MAX_OVERLAY_IMAGES} image overlays on top of selected spoken words.`}
            </span>
          </div>

          {tabMediaType === 'image' ? (
            <button
              type="button"
              onClick={handleAddOverlayClick}
              disabled={
                canUseImageOverlays &&
                (isCompressingOverlay ||
                  isUploadingVideoOverlay ||
                  Boolean(draftOverlay) ||
                  isOvMaxImagesReached ||
                  isOvStorageFull)
              }
              className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors shrink-0 ${
                !canUseImageOverlays
                  ? 'bg-slate-950 border-cyan-500/30 text-slate-300 hover:border-cyan-400/60 hover:text-cyan-200 cursor-pointer'
                  : isCompressingOverlay ||
                    isUploadingVideoOverlay ||
                    Boolean(draftOverlay) ||
                    isOvMaxImagesReached ||
                    isOvStorageFull
                  ? 'bg-slate-950 border-slate-800 text-slate-600 cursor-not-allowed'
                  : 'bg-[#00f5d4]/15 hover:bg-[#00f5d4]/25 text-[#00f5d4] border-[#00f5d4]/50 cursor-pointer'
              }`}
              title={
                !canUseImageOverlays
                  ? 'Requires 1 Month Access Pass or higher'
                  : overlayRate <= 0
                  ? 'Import an image overlay (Free)'
                  : `Import an image overlay (${overlayRate.toFixed(2)} Credits per image)`
              }
            >
              {!canUseImageOverlays ? (
                <Lock className="w-3 h-3 text-cyan-400 shrink-0" />
              ) : isCompressingOverlay ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <ImagePlus className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{isCompressingOverlay ? 'Compressing...' : '+ Add Overlay'}</span>
              {!canUseImageOverlays && (
                <span className="text-[9px] font-mono text-cyan-300 ml-0.5">1M+</span>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleAddVideoOverlayClick}
              disabled={
                canUseVideoOverlays &&
                (isCompressingOverlay ||
                  isUploadingVideoOverlay ||
                  Boolean(draftOverlay) ||
                  isOvMaxVideosReached ||
                  isOvStorageFull)
              }
              className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors shrink-0 ${
                !canUseVideoOverlays
                  ? 'bg-slate-950 border-fuchsia-500/30 text-slate-300 hover:border-fuchsia-400/60 hover:text-fuchsia-200 cursor-pointer'
                  : isCompressingOverlay ||
                    isUploadingVideoOverlay ||
                    Boolean(draftOverlay) ||
                    isOvMaxVideosReached ||
                    isOvStorageFull
                  ? 'bg-slate-950 border-slate-800 text-slate-600 cursor-not-allowed'
                  : 'bg-[#f72585]/15 hover:bg-[#f72585]/25 text-[#ff6eb4] border-[#f72585]/50 cursor-pointer'
              }`}
              title={
                !canUseVideoOverlays
                  ? 'Requires 3 Months Access Pass or VIP'
                  : videoOverlayRate <= 0
                  ? 'Upload a 3-second video overlay clip up to 4 MB (Free)'
                  : `Upload a 3-second video overlay clip up to 4 MB (${videoOverlayRate.toFixed(2)} Credits per clip)`
              }
            >
              {!canUseVideoOverlays ? (
                <Lock className="w-3 h-3 text-fuchsia-400 shrink-0" />
              ) : isUploadingVideoOverlay ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Video className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{isUploadingVideoOverlay ? 'Compressing Video...' : '+ Add Video (3s)'}</span>
              {!canUseVideoOverlays && (
                <span className="text-[9px] font-mono text-fuchsia-300 ml-0.5">3M+</span>
              )}
            </button>
          )}
        </div>

        {/* Combined Storage & Overlay Quota Bar */}
        <div
          className={`p-3 rounded-xl border text-xs flex flex-col gap-2.5 ${
            isOvStorageFull ? 'bg-rose-950 border-rose-500/40' : 'bg-slate-950 border-slate-800'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-300">
                {tabMediaType === 'image' ? (
                  <>
                    Images: <strong className="text-[#00f5d4]">{allImageOverlayCount}/{MAX_OVERLAY_IMAGES}</strong>
                  </>
                ) : (
                  <>
                    Videos: <strong className="text-[#ff79ba]">{allVideoOverlayCount}/{MAX_OVERLAY_VIDEOS}</strong>
                  </>
                )}
              </span>
              <span className="text-slate-600">•</span>
              <span className="text-slate-300">
                <strong className={isOvStorageFull ? 'text-rose-400' : 'text-white'}>
                  {(usedOvCombinedBytes / (1024 * 1024)).toFixed(2)}
                </strong>{' '}
                / 200.0 MB
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-400">
                {tabMediaType === 'image' ? (
                  overlayRate <= 0 ? (
                    <span className="text-emerald-400 font-bold">FREE</span>
                  ) : (
                    `${overlayRate.toFixed(2)} Credits/Image`
                  )
                ) : videoOverlayRate <= 0 ? (
                  <span className="text-emerald-400 font-bold">FREE</span>
                ) : (
                  `${videoOverlayRate.toFixed(2)} Credits/Video`
                )}
              </span>
              {overlays.length > 0 &&
                (totalOverlayCredits <= 0 ? (
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold">
                    FREE
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-[#00f5d4]/15 border border-[#00f5d4]/30 text-[#00f5d4] font-semibold">
                    +{totalOverlayCredits.toFixed(2)} Credits
                  </span>
                ))}
            </div>
          </div>
          <div className="w-full h-1.5 rounded-full bg-slate-900 overflow-hidden border border-slate-800">
            <div
              className={`h-full ${
                ovStoragePercent >= 95
                  ? 'bg-rose-500'
                  : ovStoragePercent >= 80
                  ? 'bg-amber-400'
                  : 'bg-[#00f5d4]'
              }`}
              style={{ width: `${Math.max(2, ovStoragePercent)}%` }}
            />
          </div>
          {isOvStorageFull && (
            <div className="flex items-center gap-2 text-[11px] text-rose-300">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
              <span>
                200.0 MB limit reached ({formatBytesCompact(remainingOvBytes)} free). Further overlay uploads are disabled for this video.
              </span>
            </div>
          )}
        </div>

        {/* Status / Warning Banner */}
        {ovStatusBanner && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
              ovStatusBanner.type === 'warning'
                ? 'bg-amber-950 border-amber-500/40 text-amber-200'
                : 'bg-slate-950 border-[#00f5d4]/35 text-[#00f5d4]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {ovStatusBanner.type === 'warning' && (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
              )}
              <span>{ovStatusBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setOvStatusBanner(null)}
              className="text-slate-400 hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Active Overlay Configuration & Word Selection Panel */}
        {isDraftMatchingTab && draftOverlay && (
          <div className="p-4 rounded-2xl bg-[#0d1524] border border-[#00f5d4]/50 flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-14 h-14 rounded-xl overflow-hidden border-2 shrink-0 bg-slate-950 flex items-center justify-center"
                  style={{ borderColor: draftOverlay.color }}
                >
                  {(overlayThumbMap[draftOverlay.id] ||
                    (draftOverlay.previewThumbUrl && draftOverlay.previewThumbUrl.length <= 9200
                      ? draftOverlay.previewThumbUrl
                      : '')) ? (
                    <img
                      src={overlayThumbMap[draftOverlay.id] || draftOverlay.previewThumbUrl}
                      alt={draftOverlay.name}
                      width={56}
                      height={56}
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  ) : draftOverlay.mediaType === 'video' ? (
                    <Video className="w-5 h-5 text-[#ff79ba]" />
                  ) : (
                    <ImagePlus className="w-5 h-5 text-[#00f5d4]" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-white truncate max-w-[160px]">
                      {draftOverlay.name}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {/* Compact In & Out Animation Dropdown */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsOvAnimDropdownOpen((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                      (draftOverlay.animation || 'none') !== 'none'
                        ? 'bg-[#00f5d4]/15 border-[#00f5d4]/50 text-[#00f5d4]'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white hover:border-slate-600'
                    }`}
                    title="Select In & Out animation for this overlay"
                  >
                    <Film className="w-3 h-3 shrink-0 opacity-80" />
                    <span>
                      {OVERLAY_ANIMATION_OPTIONS.find(
                        (a) => a.id === (draftOverlay.animation || 'none')
                      )?.shortLabel || 'Animation'}
                    </span>
                    <ChevronDown
                      className={`w-3 h-3 transition-transform ${
                        isOvAnimDropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {isOvAnimDropdownOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-20"
                        onClick={() => setIsOvAnimDropdownOpen(false)}
                      />
                      <div className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 w-44 rounded-xl bg-slate-950 border border-[#00f5d4]/40 shadow-2xl p-1 z-30">
                        <div className="px-2 py-1 text-[9px] font-semibold uppercase tracking-wider text-slate-400 border-b border-slate-800/80 mb-0.5">
                          In &amp; Out Animation
                        </div>
                        {OVERLAY_ANIMATION_OPTIONS.map((opt) => {
                          const isSelected = (draftOverlay.animation || 'none') === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setDraftOverlay({ ...draftOverlay, animation: opt.id });
                                setIsOvAnimDropdownOpen(false);
                              }}
                              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#00f5d4]/20 text-[#00f5d4]'
                                  : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                              }`}
                            >
                              <span>{opt.label}</span>
                              {isSelected && <Check className="w-3 h-3 text-[#00f5d4]" />}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleCancelDraftOverlay}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-700 cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveDraftOverlay}
                  disabled={draftOverlay.wordIds.length === 0}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    draftOverlay.wordIds.length === 0
                      ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      : 'bg-[#00f5d4] hover:bg-[#00e5ff] text-slate-950 cursor-pointer'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Done</span>
                </button>
              </div>
            </div>

            {/* Placement Controls: Video (Top / Bottom / Full Screen) vs Image (Size + Position) */}
            {draftOverlay.mediaType === 'video' ? (
              <div className="pt-3 border-t border-slate-800 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-400">
                    Video Overlay Placement (Muted • Max 3s)
                  </span>
                  <span className="text-[10px] font-mono text-[#ff79ba]">
                    {(() => {
                      const clipDur = draftOverlay.duration || 0;
                      const matchedDraft = words.filter((w) =>
                        draftOverlay.wordIds.includes(w.id)
                      );
                      if (clipDur > 0 && matchedDraft.length > 0) {
                        const dStart = Math.min(...matchedDraft.map((m) => Number(m.start) || 0));
                        const dEnd = Math.max(...matchedDraft.map((m) => Number(m.end) || 0));
                        const targetDur = Math.max(0.12, dEnd - dStart);
                        if (targetDur < clipDur - 0.01) {
                          const spd = clipDur / targetDur;
                          return `${clipDur.toFixed(1)}s Clip • ${spd.toFixed(2)}x Speed`;
                        }
                        return `${clipDur.toFixed(1)}s Clip • 1x Loop`;
                      }
                      return clipDur ? `${clipDur.toFixed(1)}s Clip` : 'Video Clip';
                    })()}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'top', label: 'Top', size: 'large' as OverlaySize, position: 'top' as OverlayPosition },
                    { id: 'bottom', label: 'Bottom', size: 'large' as OverlaySize, position: 'bottom' as OverlayPosition },
                    { id: 'fullscreen', label: 'Full Screen', size: 'fullscreen' as OverlaySize, position: 'center' as OverlayPosition },
                  ].map((opt) => {
                    const isActive =
                      opt.size === 'fullscreen'
                        ? draftOverlay.size === 'fullscreen'
                        : draftOverlay.size !== 'fullscreen' && draftOverlay.position === opt.position;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setDraftOverlay({
                            ...draftOverlay,
                            size: opt.size,
                            position: opt.position,
                          })
                        }
                        className={`py-2 px-2 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                          isActive
                            ? 'border-[#f72585] bg-[#f72585]/20 text-[#ff79ba]'
                            : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-800">
                <div className="flex flex-col gap-2">
                  <span className="text-[11px] font-medium text-slate-400 block">
                    Overlay Size
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'medium', label: 'Medium' },
                        { id: 'large', label: 'Large' },
                        { id: 'fullscreen', label: 'Full Screen' },
                      ] as { id: OverlaySize; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setDraftOverlay({ ...draftOverlay, size: opt.id })
                        }
                        className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                          draftOverlay.size === opt.id
                            ? 'border-[#00f5d4] bg-[#00f5d4]/20 text-[#00f5d4]'
                            : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  className={`flex flex-col gap-2 ${
                    draftOverlay.size === 'fullscreen'
                      ? 'opacity-40 pointer-events-none select-none'
                      : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-400">
                      Overlay Position
                    </span>
                    {draftOverlay.size === 'fullscreen' && (
                      <span className="text-[10px] font-mono text-[#00f5d4]">
                        Covers Full Frame
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'top', label: 'Top' },
                        { id: 'center', label: 'Center' },
                        { id: 'bottom', label: 'Bottom' },
                      ] as { id: OverlayPosition; label: string }[]
                    ).map((pos) => (
                      <button
                        key={pos.id}
                        type="button"
                        disabled={draftOverlay.size === 'fullscreen'}
                        onClick={() =>
                          setDraftOverlay({ ...draftOverlay, position: pos.id })
                        }
                        className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                          draftOverlay.position === pos.id
                            ? 'border-[#f72585] bg-[#f72585]/20 text-[#ff79ba]'
                            : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {pos.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Contiguous Spoken Word Selector for Active Overlay */}
            <div className="pt-3 border-t border-slate-800 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span className="text-[#00f5d4] font-medium">
                  Overlay Selection Mode Active — Select continuous words:
                </span>
                {draftOverlay.wordIds.length > 0 && (
                  <span className="font-mono text-[#00f5d4]">
                    {(() => {
                      const m = words.filter((w) => draftOverlay.wordIds.includes(w.id));
                      return m.length > 0
                        ? `${Math.min(...m.map((x) => x.start)).toFixed(1)}s – ${Math.max(
                            ...m.map((x) => x.end)
                          ).toFixed(1)}s`
                        : '';
                    })()}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto pr-1">
                {words.map((item, idx) => {
                  const ownerOverlay = lockedOvWordOwnerMap.get(item.id);
                  const isLockedByOther = Boolean(ownerOverlay);
                  const isBookedByBg = bgClipWordOwnerMap.has(item.id);
                  const { minIdx, maxIdx, selectedSet } = draftOvSelectionBounds;
                  const isSelectedForDraft = selectedSet.has(item.id);
                  const isBoundarySelected =
                    isSelectedForDraft && (idx === minIdx || idx === maxIdx);
                  const isInnerSelected =
                    isSelectedForDraft && idx > minIdx && idx < maxIdx;
                  const isAdjacentAvailable =
                    !isLockedByOther &&
                    !isSelectedForDraft &&
                    (selectedSet.size === 0 || idx === minIdx - 1 || idx === maxIdx + 1);
                  const isClickable =
                    !isLockedByOther &&
                    (isSelectedForDraft || isAdjacentAvailable);

                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={!isClickable}
                      onClick={() => handleToggleWordForOvDraft(item, idx)}
                      title={
                        isLockedByOther && ownerOverlay
                          ? isBookedByBg
                            ? `Already booked by ${ownerOverlay.mediaType === 'video' ? 'BG Video' : 'BG Image'}: ${ownerOverlay.name}`
                            : `Already booked by ${ownerOverlay.mediaType === 'video' ? 'Video Overlay' : 'Image Overlay'}: ${ownerOverlay.name}`
                          : undefined
                      }
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-colors text-left ${
                        isLockedByOther
                          ? 'bg-slate-950/50 border-slate-800/60 text-slate-600 opacity-35 cursor-not-allowed select-none'
                          : isSelectedForDraft
                          ? 'bg-[#00f5d4]/15 border-[#00f5d4] text-white cursor-pointer'
                          : isAdjacentAvailable
                          ? 'bg-slate-800 hover:bg-slate-750 border-slate-600 hover:border-[#00f5d4]/70 cursor-pointer'
                          : 'bg-slate-900/30 border-slate-800/50 opacity-35 cursor-not-allowed'
                      }`}
                    >
                      {isLockedByOther && ownerOverlay ? (
                        <span
                          className="w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0"
                          style={{
                            borderColor: ownerOverlay.color,
                            backgroundColor: `${ownerOverlay.color}22`,
                          }}
                        >
                          <Lock className="w-2.5 h-2.5" style={{ color: ownerOverlay.color }} />
                        </span>
                      ) : (
                        <span
                          className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 transition-colors ${
                            isSelectedForDraft
                              ? 'bg-[#00f5d4] border-[#00f5d4] text-slate-950'
                              : isAdjacentAvailable
                              ? 'bg-slate-950 border-slate-500'
                              : 'bg-slate-950/60 border-slate-800'
                          }`}
                        >
                          {isSelectedForDraft && (
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          )}
                        </span>
                      )}

                      <span
                        className={`font-hind ${
                          isSelectedForDraft
                            ? 'text-[#00f5d4] font-semibold'
                            : isLockedByOther
                            ? 'text-slate-500 line-through decoration-slate-600/70'
                            : 'text-slate-100'
                        }`}
                      >
                        {item.word}
                      </span>

                      <span className="text-[9px] font-mono text-slate-500">
                        {item.start}s
                      </span>

                      {isLockedByOther && isBookedByBg && (
                        <span
                          className="px-1 py-0.5 rounded text-[8px] font-bold bg-slate-800 text-slate-400 border border-slate-700 font-mono"
                          title="Already booked by Green Screen BG Image/Video"
                        >
                          BG
                        </span>
                      )}

                      {isBoundarySelected && (
                        <span className="text-[9px] font-mono text-[#00f5d4] opacity-80">
                          edge
                        </span>
                      )}
                      {isInnerSelected && (
                        <span className="text-[9px] font-mono text-slate-400">
                          in
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Saved Filtered Overlays Strip */}
        {filteredOverlays.length === 0 ? (
          !isDraftMatchingTab && (
            <div className="text-[11px] text-slate-400 text-center py-3 rounded-xl bg-slate-950/50 border border-slate-800/70">
              {tabMediaType === 'video' ? 'No video overlays added yet.' : 'No image overlays added yet.'}
            </div>
          )
        ) : (
          <div className="pt-3 border-t border-slate-800 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 px-0.5">
              <span className="font-semibold uppercase tracking-wider text-slate-300">
                {tabMediaType === 'video'
                  ? `Added Overlay Videos (${filteredOverlays.length})`
                  : `Added Overlay Images (${filteredOverlays.length})`}
              </span>
              <span className="font-mono text-[#00f5d4]">
                Subtitles always stay on top layer
              </span>
            </div>
            <div className="flex flex-col gap-3">
              {filteredOverlays.map((ov, idx) => {
                const matched = words.filter((w) => ov.wordIds.includes(w.id));
                const timeLabel =
                  matched.length > 0
                    ? `${Math.min(...matched.map((m) => m.start)).toFixed(1)}s–${Math.max(
                        ...matched.map((m) => m.end)
                      ).toFixed(1)}s`
                    : 'No words';
                const isVideo = ov.mediaType === 'video';
                const spanStart =
                  matched.length > 0 ? Math.min(...matched.map((m) => Number(m.start) || 0)) : 0;
                const spanEnd =
                  matched.length > 0 ? Math.max(...matched.map((m) => Number(m.end) || 0)) : 0;
                const targetDur = Math.max(0.12, spanEnd - spanStart);
                const clipDur = ov.duration || 0;
                const videoModeBadge =
                  isVideo && matched.length > 0 && clipDur > 0
                    ? targetDur < clipDur - 0.01
                      ? ` • ${(clipDur / targetDur).toFixed(2)}x`
                      : ' • 1x Loop'
                    : '';
                const animOpt = OVERLAY_ANIMATION_OPTIONS.find(
                  (a) => a.id === (ov.animation || 'none')
                );
                const animBadge =
                  animOpt && animOpt.id !== 'none' ? ` • ${animOpt.shortLabel}` : '';
                const placementLabel =
                  ov.size === 'fullscreen'
                    ? 'Full Screen'
                    : isVideo
                    ? ov.position === 'top'
                      ? 'Top'
                      : 'Bottom'
                    : `${ov.size} • ${ov.position}`;
                const thumbSrc =
                  overlayThumbMap[ov.id] ||
                  (ov.previewThumbUrl && ov.previewThumbUrl.length <= 9200 ? ov.previewThumbUrl : '');
                return (
                  <div
                    key={ov.id}
                    className="w-full shrink-0 min-h-[68px] flex flex-wrap items-center justify-between gap-2.5 px-3 py-3 rounded-xl bg-slate-950 border border-slate-800 min-w-0"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div
                        className="relative w-10 h-10 rounded-lg overflow-hidden border-2 shrink-0 bg-slate-950 flex items-center justify-center"
                        style={{ borderColor: ov.color }}
                      >
                        {thumbSrc ? (
                          <img
                            src={thumbSrc}
                            alt={ov.name}
                            width={40}
                            height={40}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        ) : isVideo ? (
                          <Video className="w-4 h-4 text-[#ff79ba]" />
                        ) : (
                          <ImagePlus className="w-4 h-4 text-[#00f5d4]" />
                        )}
                        {isVideo && (
                          <span className="absolute bottom-0 inset-x-0 bg-black/75 text-[7px] font-bold text-center text-[#ff79ba] py-0.5 leading-none">
                            VID
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 flex flex-col gap-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: ov.color }}
                          />
                          <span className="text-xs font-semibold text-white truncate">
                            {isVideo ? `Video #${idx + 1}` : `Image #${idx + 1}`}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            ({formatBytesCompact(ov.sizeBytes)})
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono truncate">
                          {placementLabel}{animBadge} • {ov.wordIds.length}w ({timeLabel}){videoModeBadge}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2 shrink-0 ml-auto">
                      {isVideo && (
                        <label
                          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] font-medium select-none cursor-pointer transition-colors ${
                            ov.removeGreenScreen
                              ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-300'
                              : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                          }`}
                          title="Remove green screen from this video if present"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(ov.removeGreenScreen)}
                            onChange={() => handleToggleOverlayGreenScreen(ov.id)}
                            className="w-3.5 h-3.5 rounded accent-emerald-400 cursor-pointer"
                          />
                          <span className="whitespace-nowrap">Green Screen</span>
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={() => handleReplaceOverlayClick(ov)}
                        disabled={Boolean(replacingOvId || isCompressingOverlay || isUploadingVideoOverlay)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-amber-300 hover:bg-amber-500/10 border border-slate-800 hover:border-amber-400/40 cursor-pointer disabled:text-slate-600 disabled:border-slate-900 disabled:hover:bg-transparent disabled:cursor-not-allowed"
                        title={isVideo ? 'Replace this overlay video' : 'Replace this overlay image'}
                      >
                        {replacingOvId === ov.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <RotateCw className="w-3 h-3" />
                        )}
                        <span>{replacingOvId === ov.id ? 'Replacing...' : 'Replace'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditOverlay(ov)}
                        disabled={Boolean(draftOverlay)}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-[#00f5d4] hover:bg-[#00f5d4]/10 border border-slate-800 hover:border-[#00f5d4]/40 cursor-pointer disabled:text-slate-600 disabled:border-slate-900 disabled:hover:bg-transparent disabled:cursor-not-allowed"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteOverlay(ov.id)}
                        className="p-1.5 rounded-lg text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 border border-slate-800 hover:border-rose-500/30 cursor-pointer"
                        title="Delete overlay and unlock its words"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {isVideo && ov.removeGreenScreen && (
                      <div className="w-full pt-2 mt-0.5 border-t border-slate-800/80 flex flex-col gap-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>Green Screen Sensitivity</span>
                          <span className="font-mono text-emerald-300 tabular-nums">
                            {Math.round((ov.greenScreenSensitivity ?? 0.08) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.02}
                          max={0.42}
                          step={0.01}
                          value={ov.greenScreenSensitivity ?? 0.08}
                          onChange={(e) =>
                            handleOverlayGreenScreenSensitivityChange(ov.id, Number(e.target.value))
                          }
                          className="w-full h-1.5 accent-emerald-400 cursor-pointer"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderAdvancedFeaturesTabContent = () => (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-indigo-300 flex items-center gap-1.5">
          <span>Advanced Video Features</span>
        </span>
        <span className="text-[9.5px] font-mono text-slate-400">Optional Add-ons</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2 pt-0.5">
        <label
          onClick={(e) => {
            if (!canUse3Months) {
              e.preventDefault();
              onOpenAccessPass?.();
            }
          }}
          className="flex items-center justify-between gap-1.5 p-2 rounded-lg bg-slate-950/80 border border-slate-800 hover:border-indigo-500/40 cursor-pointer select-none transition-all"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {!canUse3Months ? (
              <Lock className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
            ) : (
              <input
                type="checkbox"
                checked={Boolean(currentStyle.useSoundEffects)}
                onChange={(e) => {
                  if (!canUse3Months) {
                    onOpenAccessPass?.();
                    return;
                  }
                  onStyleChange({
                    ...currentStyle,
                    useSoundEffects: e.target.checked,
                  });
                }}
                className="w-3.5 h-3.5 accent-[#00f5d4] rounded cursor-pointer shrink-0"
              />
            )}
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-white leading-tight truncate">
                Use Sound Effects (SFX)
              </span>
              <span className="text-[9px] text-slate-400 leading-tight truncate">
                Whoosh &amp; pop sync audio
              </span>
            </div>
          </div>
          {!canUse3Months ? (
            <span className="px-1.5 py-0.5 rounded bg-fuchsia-500/15 text-fuchsia-300 font-mono text-[9px] font-bold border border-fuchsia-500/35 shrink-0">
              3M+
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-mono text-[9px] font-bold border border-amber-500/30 shrink-0">
              +2 Cr
            </span>
          )}
        </label>

        <label
          onClick={(e) => {
            if (!canUse1Month) {
              e.preventDefault();
              onOpenAccessPass?.();
            }
          }}
          className="flex items-center justify-between gap-1.5 p-2 rounded-lg bg-slate-950/80 border border-slate-800 hover:border-indigo-500/40 cursor-pointer select-none transition-all"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {!canUse1Month ? (
              <Lock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            ) : (
              <input
                type="checkbox"
                checked={Boolean(currentStyle.noCaptions)}
                onChange={(e) => {
                  if (!canUse1Month) {
                    onOpenAccessPass?.();
                    return;
                  }
                  onStyleChange({
                    ...currentStyle,
                    noCaptions: e.target.checked,
                  });
                }}
                className="w-3.5 h-3.5 accent-[#00f5d4] rounded cursor-pointer shrink-0"
              />
            )}
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-white leading-tight truncate">
                No Need Caption
              </span>
              <span className="text-[9px] text-slate-400 leading-tight truncate">
                Overlays &amp; SFX only
              </span>
            </div>
          </div>
          {!canUse1Month ? (
            <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-mono text-[9px] font-bold border border-cyan-500/35 shrink-0">
              1M+
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[9px] font-semibold border border-slate-700 shrink-0">
              NO TXT
            </span>
          )}
        </label>

        <label
          onClick={(e) => {
            if (!canUse6MonthsVip) {
              e.preventDefault();
              onOpenAccessPass?.();
            }
          }}
          className="flex items-center justify-between gap-1.5 p-2 rounded-lg bg-slate-950/80 border border-slate-800 hover:border-[#00f5d4]/40 cursor-pointer select-none transition-all"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {!canUse6MonthsVip ? (
              <Lock className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
            ) : (
              <input
                type="checkbox"
                checked={Boolean(currentStyle.autoDynamicZoom)}
                onChange={(e) => {
                  if (!canUse6MonthsVip) {
                    onOpenAccessPass?.();
                    return;
                  }
                  onStyleChange({
                    ...currentStyle,
                    autoDynamicZoom: e.target.checked,
                  });
                }}
                className="w-3.5 h-3.5 accent-[#00f5d4] rounded cursor-pointer shrink-0"
              />
            )}
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-white leading-tight truncate">
                Auto Dynamic Zoom (AI)
              </span>
              <span className="text-[9px] text-slate-400 leading-tight truncate">
                AI picks hooks &amp; key moments
              </span>
            </div>
          </div>
          {!canUse6MonthsVip ? (
            <span className="px-1.5 py-0.5 rounded bg-fuchsia-500/15 text-fuchsia-300 font-mono text-[9px] font-bold border border-fuchsia-500/35 shrink-0">
              VIP
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[9px] font-bold border border-emerald-500/30 shrink-0">
              INCL
            </span>
          )}
        </label>

        <label
          onClick={(e) => {
            if (!canUse1Month) {
              e.preventDefault();
              onOpenAccessPass?.();
            }
          }}
          className={`flex items-center justify-between gap-1.5 p-2 rounded-lg bg-slate-950/80 border border-slate-800 hover:border-[#00f5d4]/40 select-none transition-all ${isMixingEnglish ? 'opacity-80 cursor-wait' : 'cursor-pointer'}`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {!canUse1Month ? (
              <Lock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            ) : isMixingEnglish ? (
              <Loader2 className="w-3.5 h-3.5 text-[#00f5d4] animate-spin shrink-0" />
            ) : (
              <input
                type="checkbox"
                disabled={isMixingEnglish}
                checked={Boolean(currentStyle.autoMixEnglish)}
                onChange={(e) => {
                  if (!canUse1Month) {
                    onOpenAccessPass?.();
                    return;
                  }
                  if (onToggleMixEnglish) {
                    onToggleMixEnglish(e.target.checked);
                  } else {
                    onStyleChange({
                      ...currentStyle,
                      autoMixEnglish: e.target.checked,
                    });
                  }
                }}
                className="w-3.5 h-3.5 accent-[#00f5d4] rounded cursor-pointer shrink-0"
              />
            )}
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-white leading-tight truncate">
                Mix English Words
              </span>
              <span className="text-[9px] text-slate-400 leading-tight truncate">
                {isMixingEnglish
                  ? 'Converting English words...'
                  : 'Bilingual EN + BN fonts'}
              </span>
            </div>
          </div>
          {!canUse1Month ? (
            <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-mono text-[9px] font-bold border border-cyan-500/35 shrink-0">
              1M+
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[9px] font-bold border border-emerald-500/30 shrink-0">
              INCL
            </span>
          )}
        </label>

        <label
          onClick={(e) => {
            if (!canUse3Months) {
              e.preventDefault();
              onOpenAccessPass?.();
            }
          }}
          className={`flex items-center justify-between gap-1.5 p-2 rounded-lg bg-slate-950/80 border border-slate-800 hover:border-[#00f5d4]/40 select-none transition-all ${isAnalyzingEmoji ? 'opacity-80 cursor-wait' : 'cursor-pointer'}`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {!canUse3Months ? (
              <Lock className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
            ) : isAnalyzingEmoji ? (
              <Loader2 className="w-3.5 h-3.5 text-[#00f5d4] animate-spin shrink-0" />
            ) : (
              <input
                type="checkbox"
                disabled={isAnalyzingEmoji}
                checked={Boolean(currentStyle.autoEmojiPop)}
                onChange={(e) => {
                  if (!canUse3Months) {
                    onOpenAccessPass?.();
                    return;
                  }
                  if (onToggleEmojiPop) {
                    onToggleEmojiPop(e.target.checked);
                  } else {
                    onStyleChange({
                      ...currentStyle,
                      autoEmojiPop: e.target.checked,
                    });
                  }
                }}
                className="w-3.5 h-3.5 accent-[#00f5d4] rounded cursor-pointer shrink-0"
              />
            )}
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-white leading-tight truncate">
                Auto Emoji Pop (AI)
              </span>
              <span className="text-[9px] text-slate-400 leading-tight truncate">
                {isAnalyzingEmoji
                  ? 'Picking reaction emojis...'
                  : 'AI pops reaction emojis'}
              </span>
            </div>
          </div>
          {!canUse3Months ? (
            <span className="px-1.5 py-0.5 rounded bg-fuchsia-500/15 text-fuchsia-300 font-mono text-[9px] font-bold border border-fuchsia-500/35 shrink-0">
              3M+
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[9px] font-bold border border-emerald-500/30 shrink-0">
              INCL
            </span>
          )}
        </label>

        <label
          onClick={(e) => {
            if (!canUse1Month) {
              e.preventDefault();
              onOpenAccessPass?.();
            }
          }}
          className="flex items-center justify-between gap-1.5 p-2 rounded-lg bg-slate-950/80 border border-slate-800 hover:border-[#00f5d4]/40 cursor-pointer select-none transition-all"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {!canUse1Month ? (
              <Lock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            ) : (
              <input
                type="checkbox"
                checked={Boolean(currentStyle.highlighterMarker)}
                onChange={(e) => {
                  if (!canUse1Month) {
                    onOpenAccessPass?.();
                    return;
                  }
                  onStyleChange({
                    ...currentStyle,
                    highlighterMarker: e.target.checked,
                  });
                }}
                className="w-3.5 h-3.5 accent-[#00f5d4] rounded cursor-pointer shrink-0"
              />
            )}
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-white leading-tight truncate">
                Highlighter Marker
              </span>
              <span className="text-[9px] text-slate-400 leading-tight truncate">
                Brush wipe on active word
              </span>
            </div>
          </div>
          {!canUse1Month ? (
            <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-mono text-[9px] font-bold border border-cyan-500/35 shrink-0">
              1M+
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[9px] font-bold border border-emerald-500/30 shrink-0">
              INCL
            </span>
          )}
        </label>
      </div>
    </div>
  );

  const renderAnimationModeTabContent = () => {
    if (currentStyle.noCaptions) {
      return (
        <div className="p-3 rounded-xl border border-slate-800 bg-slate-950/70 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <Lock className="w-3.5 h-3.5 text-[#00f5d4] shrink-0" />
            <span>Captions Disabled (No Need Caption)</span>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Uncheck &ldquo;No Need Caption&rdquo; in Advanced Video Features to select an Animation Mode.
          </p>
        </div>
      );
    }

    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <label className="text-xs font-semibold text-white tracking-wide flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#00f5d4]" />
            <span>Animation Mode</span>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() =>
              onStyleChange({
                ...currentStyle,
                useGreenScreen: false,
                animationMode: 'standard',
              })
            }
            className={`py-2 px-2 rounded-lg border text-center transition-all cursor-pointer truncate ${
              !isRingMode && !isTopHeadlineMode && !isParagraphMode && !isNoteMode && !isAiAnimatedMode && !isMotionExplainerMode && !isEcommerceMode && !isPodcastMode && !isGreenScreenMode && !isText3dMode
                ? 'border-[#00f5d4] bg-[#00f5d4]/20 text-[#00f5d4] font-semibold glow-cyan-sm'
                : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
          >
            <span className="text-[11.5px] truncate">Standard Captions</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onStyleChange({
                ...currentStyle,
                useGreenScreen: false,
                noCaptions: false,
                animationMode: 'text_3d',
                fontFamily: currentStyle.fontFamily || 'Anek Bangla',
                fontSize: Math.max(80, currentStyle.fontSize >= 80 ? currentStyle.fontSize : 88),
                baseColor: currentStyle.baseColor || '#ffffff',
                activeColor: currentStyle.activeColor || '#ffe600',
                outlineColor: currentStyle.outlineColor || '#05070d',
                outlineWidth: Math.max(4, currentStyle.outlineWidth ?? 6),
                glowColor: currentStyle.glowColor || '#00f5d4',
                glowSize: Math.max(12, currentStyle.glowSize ?? 18),
                greenScreenYPercent:
                  currentStyle.animationMode === 'text_3d'
                    ? currentStyle.greenScreenYPercent ?? 68
                    : currentStyle.greenScreenYPercent === undefined || currentStyle.greenScreenYPercent === 36
                    ? 68
                    : currentStyle.greenScreenYPercent,
                greenScreenTextXPercent: currentStyle.greenScreenTextXPercent ?? 50,
              })
            }
            className={`py-2 px-2 rounded-lg border text-center transition-all cursor-pointer truncate flex items-center justify-center gap-1 ${
              isText3dMode
                ? 'border-[#00f5d4] bg-[#00f5d4]/20 text-[#00f5d4] font-semibold glow-cyan-sm'
                : 'border-slate-800 bg-slate-950 text-cyan-300/80 hover:text-cyan-200 hover:border-cyan-500/40'
            }`}
          >
            <Box className="w-3 h-3 shrink-0" />
            <span className="text-[11.5px] truncate">3D Text</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onStyleChange({
                ...currentStyle,
                useGreenScreen: true,
                animationMode: 'green_screen',
                fontFamily: currentStyle.fontFamily || 'Anek Bangla',
                fontSize: Math.max(80, currentStyle.fontSize >= 80 ? currentStyle.fontSize : 88),
                baseColor: currentStyle.baseColor || '#ffffff',
                activeColor: currentStyle.activeColor || '#ffe600',
                outlineColor: currentStyle.outlineColor || '#05070d',
                outlineWidth: Math.max(4, currentStyle.outlineWidth ?? 6),
                glowColor: currentStyle.glowColor || '#00f5d4',
                glowSize: Math.max(12, currentStyle.glowSize ?? 18),
                greenScreenBgType: currentStyle.greenScreenBgType || 'gradient',
                greenScreenBgColor: currentStyle.greenScreenBgColor || '#0f172a',
                greenScreenBgColor2: currentStyle.greenScreenBgColor2 || '#1e1b4b',
                greenScreenKeyColor: currentStyle.greenScreenKeyColor || 'auto',
                greenScreenSimilarity: currentStyle.greenScreenSimilarity ?? 0.08,
                greenScreenBlend: currentStyle.greenScreenBlend ?? 0.08,
                greenScreenYPercent:
                  currentStyle.animationMode === 'text_3d' && currentStyle.greenScreenYPercent === 68
                    ? 36
                    : currentStyle.greenScreenYPercent ?? 36,
                greenScreenTextXPercent: currentStyle.greenScreenTextXPercent ?? 50,
                greenScreenScale: currentStyle.greenScreenScale ?? 1.0,
                greenScreenOffsetX: currentStyle.greenScreenOffsetX ?? 0,
                greenScreenOffsetY: currentStyle.greenScreenOffsetY ?? 0,
              })
            }
            className={`py-2 px-2 rounded-lg border text-center transition-all cursor-pointer truncate flex items-center justify-center gap-1 ${
              isGreenScreenMode
                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300 font-semibold'
                : 'border-slate-800 bg-slate-950 text-emerald-300/80 hover:text-emerald-200 hover:border-emerald-500/40'
            }`}
          >
            <span className="text-[11.5px] truncate">
              {currentStyle.isAudioSource ? 'Studio BG 3D' : 'Green Screen 3D'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!canUse1Month) {
                onOpenAccessPass?.();
                return;
              }
              onStyleChange({
                ...currentStyle,
                animationMode: 'top_headline',
                position: 'top',
                fontSize: isTopHeadlineMode ? currentStyle.fontSize : 60,
                topHeadline3d: currentStyle.topHeadline3d ?? false,
                wordsPerScreen: Math.max(3, Math.min(6, currentStyle.wordsPerScreen || 3)),
                baseColor: currentStyle.baseColor || '#ffffff',
                outlineColor: currentStyle.outlineColor || '#05070d',
                outlineWidth: currentStyle.outlineWidth ?? 5,
                glowColor: currentStyle.glowColor || '#00f5d4',
                glowSize: currentStyle.glowSize ?? 14,
              });
            }}
            className={`py-2 px-2 rounded-lg border text-center transition-all cursor-pointer truncate flex items-center justify-center gap-1 ${
              isTopHeadlineMode
                ? 'border-[#00f5d4] bg-[#00f5d4]/20 text-[#00f5d4] font-semibold glow-cyan-sm'
                : !canUse1Month
                ? 'border-slate-800 bg-slate-950/80 text-slate-400 hover:border-cyan-500/40 hover:text-slate-200'
                : 'border-slate-800 bg-slate-950 text-slate-300 hover:text-white hover:border-slate-700'
            }`}
          >
            {!canUse1Month && <Lock className="w-3 h-3 text-cyan-400 shrink-0" />}
            <span className="text-[11.5px] truncate">Top Headline</span>
            {!canUse1Month && (
              <span className="text-[9px] font-mono text-cyan-300 shrink-0">1M+</span>
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              onStyleChange({
                ...currentStyle,
                animationMode: 'paragraph',
                position: 'bottom',
                paragraphReveal: currentStyle.paragraphReveal || 'fade',
                paragraphAlign: currentStyle.paragraphAlign || 'center',
                paragraphBackdrop: currentStyle.paragraphBackdrop ?? false,
              })
            }
            className={`py-2 px-2 rounded-lg border text-center transition-all cursor-pointer truncate ${
              isParagraphMode
                ? 'border-[#00f5d4] bg-[#00f5d4]/20 text-[#00f5d4] font-semibold glow-cyan-sm'
                : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
          >
            <span className="text-[11.5px] truncate">Paragraph Flow</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!canUse3Months) {
                onOpenAccessPass?.();
                return;
              }
              onStyleChange({
                ...currentStyle,
                animationMode: 'ecommerce',
                offerCardTheme: currentStyle.offerCardTheme || 'ruby',
                position: 'bottom',
              });
              if (!currentStyle.offerCues || currentStyle.offerCues.length === 0) {
                onGenerateOfferCards?.();
              }
            }}
            className={`py-2 px-2 rounded-lg border text-center transition-all cursor-pointer truncate flex items-center justify-center gap-1 ${
              isEcommerceMode
                ? 'border-[#00f5d4] bg-[#00f5d4]/20 text-[#00f5d4] font-semibold glow-cyan-sm'
                : !canUse3Months
                ? 'border-slate-800 bg-slate-950/80 text-slate-400 hover:border-fuchsia-500/40 hover:text-slate-200'
                : 'border-slate-800 bg-slate-950 text-slate-300 hover:text-white hover:border-slate-700'
            }`}
          >
            {!canUse3Months ? (
              <Lock className="w-3 h-3 text-fuchsia-400 shrink-0" />
            ) : (
              <Tag className="w-3 h-3 shrink-0" />
            )}
            <span className="text-[11.5px] truncate">Offer Card</span>
            {!canUse3Months && (
              <span className="text-[9px] font-mono text-fuchsia-300 shrink-0">3M+</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (!canUse3Months) {
                onOpenAccessPass?.();
                return;
              }
              onStyleChange({
                ...currentStyle,
                animationMode: 'podcast',
                podcastSpeaker1Name: currentStyle.podcastSpeaker1Name || 'Host',
                podcastSpeaker2Name: currentStyle.podcastSpeaker2Name || 'Guest',
                podcastSpeaker1Color: currentStyle.podcastSpeaker1Color || '#00f5d4',
                podcastSpeaker2Color: currentStyle.podcastSpeaker2Color || '#f72585',
                position: 'bottom',
              });
              if (!currentStyle.podcastTurns || currentStyle.podcastTurns.length === 0) {
                onSplitPodcast?.();
              }
            }}
            className={`py-2 px-2 rounded-lg border text-center transition-all cursor-pointer truncate flex items-center justify-center gap-1 ${
              isPodcastMode
                ? 'border-[#00f5d4] bg-[#00f5d4]/20 text-[#00f5d4] font-semibold glow-cyan-sm'
                : !canUse3Months
                ? 'border-slate-800 bg-slate-950/80 text-slate-400 hover:border-fuchsia-500/40 hover:text-slate-200'
                : 'border-slate-800 bg-slate-950 text-slate-300 hover:text-white hover:border-slate-700'
            }`}
          >
            {!canUse3Months ? (
              <Lock className="w-3 h-3 text-fuchsia-400 shrink-0" />
            ) : (
              <Mic className="w-3 h-3 shrink-0" />
            )}
            <span className="text-[11.5px] truncate">Podcast</span>
            {!canUse3Months && (
              <span className="text-[9px] font-mono text-fuchsia-300 shrink-0">3M+</span>
            )}
          </button>

          {isVertical916 && (
            <button
              type="button"
              onClick={() => {
                if (!canUse3Months) {
                  onOpenAccessPass?.();
                  return;
                }
                onStyleChange({
                  ...currentStyle,
                  animationMode: 'ring',
                  position: 'bottom',
                  ringColor: currentStyle.ringColor || '#00f5d4',
                  fontSize: Math.max(currentStyle.fontSize || 56, 56),
                });
              }}
              className={`py-2 px-2 rounded-lg border text-center transition-all cursor-pointer truncate flex items-center justify-center gap-1 ${
                isRingMode
                  ? 'border-[#00f5d4] bg-[#00f5d4]/20 text-[#00f5d4] font-semibold glow-cyan-sm'
                  : !canUse3Months
                  ? 'border-slate-800 bg-slate-950/80 text-slate-400 hover:border-fuchsia-500/40 hover:text-slate-200'
                  : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200 hover:border-slate-700'
              }`}
            >
              {!canUse3Months && <Lock className="w-3 h-3 text-fuchsia-400 shrink-0" />}
              <span className="text-[11.5px] truncate">Rotating Ring</span>
              {!canUse3Months && (
                <span className="text-[9px] font-mono text-fuchsia-300 shrink-0">3M+</span>
              )}
            </button>
          )}

          {isVertical916 && (
            <button
              type="button"
              onClick={() => {
                if (!canUse3Months) {
                  onOpenAccessPass?.();
                  return;
                }
                onStyleChange({
                  ...currentStyle,
                  animationMode: 'note',
                  position: 'bottom',
                  wordsPerScreen: Math.min(2, currentStyle.wordsPerScreen || 2),
                  noteExitStyle: currentStyle.noteExitStyle || 'roll',
                  notePaperColor: currentStyle.notePaperColor || 'wooden',
                });
              }}
              className={`py-2 px-2 rounded-lg border text-center transition-all cursor-pointer truncate flex items-center justify-center gap-1 ${
                isNoteMode
                  ? 'border-[#00f5d4] bg-[#00f5d4]/20 text-[#00f5d4] font-semibold glow-cyan-sm'
                  : !canUse3Months
                  ? 'border-slate-800 bg-slate-950/80 text-slate-400 hover:border-fuchsia-500/40 hover:text-slate-200'
                  : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200 hover:border-slate-700'
              }`}
            >
              {!canUse3Months && <Lock className="w-3 h-3 text-fuchsia-400 shrink-0" />}
              <span className="text-[11.5px] truncate">Note Roll</span>
              {!canUse3Months && (
                <span className="text-[9px] font-mono text-fuchsia-300 shrink-0">3M+</span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (!canUse6MonthsVip) {
                onOpenAccessPass?.();
                return;
              }
              onStyleChange({
                ...currentStyle,
                animationMode: 'ai_animated',
                aiCaptionFormat: currentStyle.aiCaptionFormat || 'small',
                aiPopMode: currentStyle.aiPopMode || 'auto',
              });
            }}
            className={`py-2 px-2 rounded-lg border text-center transition-all cursor-pointer truncate flex items-center justify-center gap-1 ${
              isAiAnimatedMode
                ? 'border-amber-400 bg-amber-500/20 text-amber-300 font-semibold shadow-sm'
                : !canUse6MonthsVip
                ? 'border-slate-800 bg-slate-950/80 text-slate-400 hover:border-fuchsia-500/40 hover:text-amber-200'
                : 'border-slate-800 bg-slate-950 text-amber-300/80 hover:text-amber-200 hover:border-amber-500/40'
            }`}
          >
            {!canUse6MonthsVip && (
              <Lock className="w-3 h-3 text-fuchsia-400 shrink-0" />
            )}
            <span className="text-[11.5px] truncate">AI Animated</span>
            {!canUse6MonthsVip && (
              <span className="text-[9px] font-mono text-fuchsia-300 shrink-0">VIP</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (!canUse6MonthsVip) {
                onOpenAccessPass?.();
                return;
              }
              const fromAspect = currentStyle.motionExplainerPlan?.aspectRatio || aspectType;
              const adaptedBox: MotionExplainerBox = adaptExplainerBoxToAspectRatio(
                currentStyle.motionExplainerBox,
                fromAspect,
                aspectType
              );
              const adaptedPlan = adaptExplainerPlanToAspectRatio(
                currentStyle.motionExplainerPlan,
                fromAspect,
                aspectType
              );
              onStyleChange({
                ...currentStyle,
                animationMode: 'motion_explainer',
                noCaptions: false,
                motionExplainerTheme: currentStyle.motionExplainerTheme || 'glass_dark',
                motionExplainerBox: adaptedBox,
                motionExplainerPlan: adaptedPlan,
                motionExplainerBehindPresenter:
                  currentStyle.motionExplainerBehindPresenter ?? false,
                motionExplainerDirector: currentStyle.motionExplainerDirector || {
                  ...DEFAULT_MOTION_EXPLAINER_DIRECTOR,
                  videoPipeline: currentStyle.useGreenScreen ? 'green_screen' : 'normal',
                },
              });
            }}
            className={`col-span-2 py-2 px-2 rounded-lg border text-center transition-all cursor-pointer truncate flex items-center justify-center gap-1 ${
              isMotionExplainerMode
                ? 'border-[#00f5d4] bg-[#00f5d4]/20 text-[#00f5d4] font-semibold glow-cyan-sm'
                : !canUse6MonthsVip
                ? 'border-slate-800 bg-slate-950/80 text-slate-400 hover:border-fuchsia-500/40 hover:text-cyan-200'
                : 'border-slate-800 bg-slate-950 text-cyan-300/85 hover:text-[#00f5d4] hover:border-[#00f5d4]/50'
            }`}
          >
            {!canUse6MonthsVip ? (
              <Lock className="w-3 h-3 text-fuchsia-400 shrink-0" />
            ) : (
              <LayoutGrid className="w-3 h-3 shrink-0" />
            )}
            <span className="text-[11.5px] truncate">AI Motion Explainer</span>
            {!canUse6MonthsVip && (
              <span className="text-[9px] font-mono text-fuchsia-300 shrink-0">VIP</span>
            )}
          </button>
        </div>

        {/* Offer Card Settings Panel */}
        {isEcommerceMode && (
          <div className="pt-2.5 border-t border-slate-800/80 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-medium text-slate-400 mr-1">Card Theme:</span>
                {([
                  { id: 'ruby' as EcommerceCardTheme, label: 'Ruby Offer', dot: '#f4243f' },
                  { id: 'gold' as EcommerceCardTheme, label: 'Royal Gold', dot: '#ffd700' },
                  { id: 'emerald' as EcommerceCardTheme, label: 'Emerald Sale', dot: '#10b981' },
                ]).map((t) => {
                  const sel = (currentStyle.offerCardTheme || 'ruby') === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onStyleChange({ ...currentStyle, offerCardTheme: t.id })}
                      className={`py-1 px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-all ${
                        sel
                          ? 'border-[#00f5d4] bg-[#00f5d4]/15 text-white'
                          : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: t.dot }} />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={isAnalyzingOffers}
                onClick={() => onGenerateOfferCards?.(true)}
                className="py-1.5 px-3 rounded-lg bg-[#00f5d4] hover:brightness-110 disabled:opacity-50 text-slate-950 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                {isAnalyzingOffers ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Detecting...</span>
                  </>
                ) : (
                  <>
                    <RotateCw className="w-3 h-3" />
                    <span>Detect Offers (AI)</span>
                  </>
                )}
              </button>
            </div>

            {Array.isArray(currentStyle.offerCues) && currentStyle.offerCues.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {currentStyle.offerCues.map((cue) => (
                  <span
                    key={cue.id}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-950 border border-slate-800 text-[10px] text-slate-200"
                  >
                    <span className="font-bold text-[#00f5d4]">{cue.tag}:</span>
                    <span>{cue.headline}</span>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[10px] text-slate-400">
                {isAnalyzingOffers
                  ? 'Scanning transcript for spoken prices, discounts & delivery offers...'
                  : 'AI will automatically detect prices, discounts & order calls when rendering.'}
              </p>
            )}
          </div>
        )}

        {/* Podcast Dual-Speaker Settings Panel */}
        {isPodcastMode && (
          <div className="pt-2.5 border-t border-slate-800/80 space-y-2.5">
            <div className="grid grid-cols-1 gap-2">
              <div className="p-2 rounded-lg bg-slate-950/90 border border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-1 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: currentStyle.podcastSpeaker1Color || '#00f5d4' }}
                  />
                  <span className="text-[10px] text-slate-400 shrink-0">Left:</span>
                  <input
                    type="text"
                    value={currentStyle.podcastSpeaker1Name ?? 'Host'}
                    onChange={(e) =>
                      onStyleChange({ ...currentStyle, podcastSpeaker1Name: e.target.value })
                    }
                    placeholder="Host"
                    maxLength={14}
                    className="bg-transparent text-xs font-semibold text-white outline-none border-b border-slate-700 focus:border-[#00f5d4] px-1 py-0.5 w-full min-w-0"
                  />
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {['#00f5d4', '#ffe600', '#38bdf8', '#34d399'].map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => onStyleChange({ ...currentStyle, podcastSpeaker1Color: hex })}
                      className={`w-3.5 h-3.5 rounded-full border cursor-pointer ${
                        (currentStyle.podcastSpeaker1Color || '#00f5d4') === hex
                          ? 'border-white scale-110'
                          : 'border-slate-700 opacity-70 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>

              <div className="p-2 rounded-lg bg-slate-950/90 border border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-1 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: currentStyle.podcastSpeaker2Color || '#f72585' }}
                  />
                  <span className="text-[10px] text-slate-400 shrink-0">Right:</span>
                  <input
                    type="text"
                    value={currentStyle.podcastSpeaker2Name ?? 'Guest'}
                    onChange={(e) =>
                      onStyleChange({ ...currentStyle, podcastSpeaker2Name: e.target.value })
                    }
                    placeholder="Guest"
                    maxLength={14}
                    className="bg-transparent text-xs font-semibold text-white outline-none border-b border-slate-700 focus:border-[#f72585] px-1 py-0.5 w-full min-w-0"
                  />
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {['#f72585', '#ff9f1c', '#a855f7', '#fb7185'].map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => onStyleChange({ ...currentStyle, podcastSpeaker2Color: hex })}
                      className={`w-3.5 h-3.5 rounded-full border cursor-pointer ${
                        (currentStyle.podcastSpeaker2Color || '#f72585') === hex
                          ? 'border-white scale-110'
                          : 'border-slate-700 opacity-70 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] text-slate-400">
                Click any turn chip below to swap Host ↔ Guest:
              </span>
              <button
                type="button"
                disabled={isAnalyzingPodcast}
                onClick={() => onSplitPodcast?.(true)}
                className="py-1 px-2.5 rounded-lg bg-[#00f5d4] hover:brightness-110 disabled:opacity-50 text-slate-950 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                {isAnalyzingPodcast ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Splitting...</span>
                  </>
                ) : (
                  <>
                    <RotateCw className="w-3 h-3" />
                    <span>Auto Split Turns (Llama AI)</span>
                  </>
                )}
              </button>
            </div>

            {Array.isArray(currentStyle.podcastTurns) && currentStyle.podcastTurns.length > 0 && (
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-1">
                {currentStyle.podcastTurns.map((turn, idx) => {
                  const isSp1 = turn.speaker === 1;
                  const spColor = isSp1
                    ? currentStyle.podcastSpeaker1Color || '#00f5d4'
                    : currentStyle.podcastSpeaker2Color || '#f72585';
                  const spLabel = isSp1
                    ? currentStyle.podcastSpeaker1Name || 'Host'
                    : currentStyle.podcastSpeaker2Name || 'Guest';
                  const previewWords = turn.words
                    .slice(0, 3)
                    .map((w) => w.word)
                    .join(' ');
                  return (
                    <button
                      key={turn.id || idx}
                      type="button"
                      onClick={() => {
                        const updatedTurns = (currentStyle.podcastTurns || []).map((t, tIdx) =>
                          tIdx === idx
                            ? { ...t, speaker: (t.speaker === 1 ? 2 : 1) as 1 | 2 }
                            : t
                        );
                        onStyleChange({ ...currentStyle, podcastTurns: updatedTurns });
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-950 border border-slate-800 hover:border-slate-600 text-[10px] text-slate-200 cursor-pointer transition-all"
                      title="Click to switch speaker"
                    >
                      <span className="font-bold" style={{ color: spColor }}>
                        {spLabel}:
                      </span>
                      <span className="truncate max-w-[110px]">{previewWords}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Inline Compact Format & Screen Pops Rows directly beneath Animation Mode when AI Animated is selected */}
        {isAiAnimatedMode && (
          <div className="pt-2 border-t border-slate-800/80 space-y-2">
            {/* Row 1: Font Size Tier + Use Lighting Effect + Generate */}
            <div className="flex flex-wrap items-center gap-1.5">
              {([
                { id: 'small' as AiCaptionFormat, label: 'Small' },
                { id: 'medium' as AiCaptionFormat, label: 'Medium' },
                { id: 'large' as AiCaptionFormat, label: 'Large' },
              ]).map((fmt) => {
                const isSelected = selectedAiFormat === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    disabled={aiAnalyzing}
                    onClick={() => {
                      if (onSelectAiFormat) {
                        onSelectAiFormat(fmt.id);
                      } else {
                        onStyleChange({ ...currentStyle, aiCaptionFormat: fmt.id });
                      }
                    }}
                    className={`flex-1 min-w-[60px] py-1.5 px-2 rounded-lg border text-xs transition-all cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-50 ${
                      isSelected
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200 font-semibold'
                        : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    {isSelected && <Check className="w-3 h-3 text-amber-300 shrink-0" />}
                    <span>{fmt.label}</span>
                  </button>
                );
              })}

              <label
                className={`shrink-0 py-1.5 px-2.5 rounded-lg border text-xs transition-all cursor-pointer select-none flex items-center gap-1.5 whitespace-nowrap ${
                  currentStyle.aiUseLighting
                    ? 'border-[#00f5d4] bg-[#00f5d4]/15 text-[#00f5d4] font-semibold'
                    : 'border-slate-800 bg-slate-950 text-slate-300 hover:text-white hover:border-slate-700'
                }`}
              >
                <input
                  type="checkbox"
                  checked={Boolean(currentStyle.aiUseLighting)}
                  onChange={(e) =>
                    onStyleChange({
                      ...currentStyle,
                      aiUseLighting: e.target.checked,
                    })
                  }
                  className="w-3.5 h-3.5 accent-[#00f5d4] rounded cursor-pointer"
                />
                <span>Use Lighting Effect</span>
              </label>

              <button
                type="button"
                disabled={aiAnalyzing}
                onClick={() =>
                  onRequestAiPlan?.(isSelectedFormatDisplayed, selectedAiFormat, selectedAiPopMode)
                }
                className="shrink-0 py-1.5 px-3 rounded-lg bg-[#00f5d4] hover:brightness-110 disabled:opacity-50 text-slate-950 text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap"
              >
                {aiAnalyzing ? (
                  <>
                    <RotateCw className="w-3 h-3 animate-spin shrink-0" />
                    <span>Generating...</span>
                  </>
                ) : (
                  <>
                    <span>
                      {isSelectedFormatDisplayed
                        ? aiRegenRate > 0
                          ? `Regen (${formattedRegenCr} Credits)`
                          : 'Regenerate'
                        : hasGeneratedAiPlan && !isSelectedFormatCached && aiRegenRate > 0
                        ? `Generate (${formattedRegenCr} Credits)`
                        : 'Generate'}
                    </span>
                  </>
                )}
              </button>
            </div>

            {/* Row 2: Simultaneous Screen Pops Selector (Single Line / 1 Pop / 2 Pops / 3 Pops / Auto) */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-400 flex items-center gap-1 shrink-0 mr-0.5">
                <Layers className="w-3 h-3 text-amber-300/80 shrink-0" />
                <span>Screen Pops:</span>
              </span>
              {([
                { id: 'single_line' as AiCaptionPopMode, label: 'Single Line' },
                { id: '1' as AiCaptionPopMode, label: '1 Pop' },
                { id: '2' as AiCaptionPopMode, label: '2 Pops' },
                { id: '3' as AiCaptionPopMode, label: '3 Pops' },
                { id: 'auto' as AiCaptionPopMode, label: 'Auto' },
              ]).map((pm) => {
                const isSelected = selectedAiPopMode === pm.id;
                return (
                  <button
                    key={pm.id}
                    type="button"
                    disabled={aiAnalyzing}
                    onClick={() => {
                      if (onSelectAiPopMode) {
                        onSelectAiPopMode(pm.id);
                      } else {
                        onStyleChange({ ...currentStyle, aiPopMode: pm.id });
                      }
                    }}
                    className={`flex-1 min-w-[56px] py-1 px-2 rounded-lg border text-[11px] transition-all cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-50 ${
                      isSelected
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200 font-semibold'
                        : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    {isSelected && <Check className="w-3 h-3 text-amber-300 shrink-0" />}
                    <span>{pm.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Inline Compact Strip directly beneath Animation Mode when AI Motion Explainer is selected */}
        {isMotionExplainerMode && (
          <div className="pt-2 border-t border-slate-800/80 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-400 mr-0.5">Theme:</span>
              {MOTION_EXPLAINER_THEMES.map((t) => {
                const active = (currentStyle.motionExplainerTheme || 'glass_dark') === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      onStyleChange({
                        ...currentStyle,
                        motionExplainerTheme: t.id,
                      })
                    }
                    className={`py-1 px-2 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-all ${
                      active
                        ? 'border-[#00f5d4] bg-[#00f5d4]/15 text-white'
                        : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white/25 shrink-0"
                      style={{
                        backgroundColor:
                          t.cardBg === 'transparent' ? t.accentColor : t.cardBg,
                      }}
                    />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {renderEngineCheckboxes(true)}
              <button
                type="button"
                disabled={explainerAnalyzing}
                onClick={() => onRequestExplainerPlan?.(true)}
                className="shrink-0 py-1.5 px-3 rounded-lg bg-[#00f5d4] hover:brightness-110 disabled:opacity-50 text-slate-950 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5"
              >
                <RotateCw className={`w-3 h-3 ${explainerAnalyzing ? 'animate-spin' : ''}`} />
                <span>
                  {explainerAnalyzing
                    ? 'Building Scenes...'
                    : currentStyle.motionExplainerPlan?.scenes?.length
                    ? `Regenerate ${isClaudeMotionEngine ? 'Motion Graphics' : 'Explainer'} (${explainerBtnCreditText})`
                    : `Generate ${isClaudeMotionEngine ? 'Motion Graphics' : 'Explainer'} (${explainerBtnCreditText})`}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderMediaTabsUnderPreview = () => {
    const mediaTabs: Array<{
      id:
        | 'animation_mode'
        | 'advanced_features'
        | 'bg_image'
        | 'bg_video'
        | 'overlay_image'
        | 'overlay_video';
      label: string;
      count?: number;
      activeClass: string;
    }> = [
      {
        id: 'animation_mode',
        label: 'Animation Mode',
        activeClass: 'bg-[#00f5d4]/15 text-[#00f5d4] border-[#00f5d4]/50',
      },
      {
        id: 'advanced_features',
        label: 'Advanced Video Features',
        activeClass: 'bg-indigo-500/20 text-indigo-300 border-indigo-400/50',
      },
      {
        id: 'bg_image',
        label: 'BG Image',
        count: isGreenScreenActive ? bgImageCount : 0,
        activeClass: 'bg-[#00f5d4]/15 text-[#00f5d4] border-[#00f5d4]/50',
      },
      {
        id: 'bg_video',
        label: 'BG Video',
        count: isGreenScreenActive ? bgVideoCount : 0,
        activeClass: 'bg-[#f72585]/15 text-[#ff6eb4] border-[#f72585]/50',
      },
      {
        id: 'overlay_image',
        label: 'Overlay Image',
        count: allImageOverlayCount,
        activeClass: 'bg-[#00f5d4]/15 text-[#00f5d4] border-[#00f5d4]/50',
      },
      {
        id: 'overlay_video',
        label: 'Overlay Video',
        count: allVideoOverlayCount,
        activeClass: 'bg-[#f72585]/15 text-[#ff6eb4] border-[#f72585]/50',
      },
    ];

    return (
      <div className="w-full mt-4 space-y-3">
        {/* Horizontal Tab Bar directly below Live Preview */}
        <div className="w-full flex items-center gap-1 overflow-x-auto p-1 rounded-xl bg-slate-900/95 border border-slate-800">
          {mediaTabs.map((tab) => {
            const isActive = activeMediaTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() =>
                  setActiveMediaTab((prev) => (prev === tab.id ? null : tab.id))
                }
                className={`py-2 px-2.5 rounded-lg border text-[10.5px] sm:text-[11px] font-semibold transition-all cursor-pointer flex items-center justify-center gap-1 shrink-0 whitespace-nowrap ${
                  isActive
                    ? tab.activeClass
                    : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span className="text-[9px] font-mono opacity-80 shrink-0">
                    ({tab.count})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Active Tab Options, Settings & Filtered List */}
        {activeMediaTab && (
          <div className="p-3.5 rounded-2xl border border-slate-800 bg-slate-900/95 shadow-xl">
            {activeMediaTab === 'animation_mode' && renderAnimationModeTabContent()}
            {activeMediaTab === 'advanced_features' && renderAdvancedFeaturesTabContent()}
            {activeMediaTab === 'bg_image' && renderBgClipsTabContent('image')}
            {activeMediaTab === 'bg_video' && renderBgClipsTabContent('video')}
            {activeMediaTab === 'overlay_image' && renderOverlayTabContent('image')}
            {activeMediaTab === 'overlay_video' && renderOverlayTabContent('video')}
          </div>
        )}
      </div>
    );
  };

  const [activeStepTab, setActiveStepTab] = useState<'quick' | 'customize' | 'pro'>('quick');

  return (
    <div className="w-full max-w-4xl mx-auto py-6 px-4 pb-28">
      {/* Hidden gallery image & video inputs for BG Clips and Foreground Overlays */}
      <input
        ref={bgImageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handleBgImageFileSelected}
      />
      <input
        ref={bgVideoInputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/*"
        className="hidden"
        onChange={handleBgVideoFileSelected}
      />
      <input
        ref={overlayFileInputRef}
        type="file"
        accept="image/*"
        onChange={handleOverlayFileSelected}
        className="hidden"
      />
      <input
        ref={overlayVideoFileInputRef}
        type="file"
        accept="video/*"
        onChange={handleVideoOverlayFileSelected}
        className="hidden"
      />

      {/* Tiny top-left Back button to return to words editing */}
      <div className="flex items-center justify-between mb-4">
        <button
          type="button"
          onClick={onBackToEdit}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900/80 hover:bg-slate-800 border border-slate-800 hover:border-[#00f5d4]/40 text-xs font-medium text-slate-400 hover:text-[#00f5d4] transition-colors cursor-pointer"
          title="Back to Edit Words"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Edit Words</span>
        </button>

      </div>



      {/* Dedicated Green Screen Mode Toggle */}
      <label
        className={`mb-6 flex items-center justify-between gap-3 p-3.5 rounded-xl border transition-colors cursor-pointer select-none ${
          isGreenScreenMode || (isMotionExplainerMode && currentStyle.useGreenScreen)
            ? 'border-emerald-500/70 bg-emerald-500/10'
            : 'border-slate-800 bg-slate-900/80 hover:border-slate-700'
        }`}
      >
        <div className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={
              isGreenScreenMode ||
              Boolean(isMotionExplainerMode && currentStyle.useGreenScreen)
            }
            onChange={(e) => {
              const checked = e.target.checked;
              if (isMotionExplainerMode) {
                onStyleChange({
                  ...currentStyle,
                  useGreenScreen: checked,
                  motionExplainerDirector: {
                    ...explainerDirector,
                    videoPipeline: checked ? 'green_screen' : 'normal',
                  },
                  greenScreenBgType: currentStyle.greenScreenBgType || 'gradient',
                  greenScreenBgColor: currentStyle.greenScreenBgColor || '#0f172a',
                  greenScreenBgColor2: currentStyle.greenScreenBgColor2 || '#1e1b4b',
                  greenScreenKeyColor: currentStyle.greenScreenKeyColor || 'auto',
                  greenScreenSimilarity: currentStyle.greenScreenSimilarity ?? 0.08,
                  greenScreenBlend: currentStyle.greenScreenBlend ?? 0.08,
                  greenScreenScale: currentStyle.greenScreenScale ?? 1.0,
                  greenScreenOffsetX: currentStyle.greenScreenOffsetX ?? 0,
                  greenScreenOffsetY: currentStyle.greenScreenOffsetY ?? 0,
                });
                return;
              }
              if (checked) {
                onStyleChange({
                  ...currentStyle,
                  useGreenScreen: true,
                  noCaptions: false,
                  animationMode: 'green_screen',
                  fontFamily: currentStyle.fontFamily || 'Anek Bangla',
                  fontSize: Math.max(80, currentStyle.fontSize >= 80 ? currentStyle.fontSize : 88),
                  baseColor: currentStyle.baseColor || '#ffffff',
                  activeColor: currentStyle.activeColor || '#ffe600',
                  outlineColor: currentStyle.outlineColor || '#05070d',
                  outlineWidth: Math.max(4, currentStyle.outlineWidth ?? 6),
                  glowColor: currentStyle.glowColor || '#00f5d4',
                  glowSize: Math.max(12, currentStyle.glowSize ?? 18),
                  greenScreenBgType: currentStyle.greenScreenBgType || 'gradient',
                  greenScreenBgColor: currentStyle.greenScreenBgColor || '#0f172a',
                  greenScreenBgColor2: currentStyle.greenScreenBgColor2 || '#1e1b4b',
                  greenScreenKeyColor: currentStyle.greenScreenKeyColor || 'auto',
                  greenScreenSimilarity: currentStyle.greenScreenSimilarity ?? 0.08,
                  greenScreenBlend: currentStyle.greenScreenBlend ?? 0.08,
                  greenScreenYPercent: currentStyle.greenScreenYPercent ?? 36,
                  greenScreenTextXPercent: currentStyle.greenScreenTextXPercent ?? 50,
                  greenScreenScale: currentStyle.greenScreenScale ?? 1.0,
                  greenScreenOffsetX: currentStyle.greenScreenOffsetX ?? 0,
                  greenScreenOffsetY: currentStyle.greenScreenOffsetY ?? 0,
                });
              } else {
                onStyleChange({
                  ...currentStyle,
                  useGreenScreen: false,
                  animationMode: 'standard',
                  fontSize: currentStyle.fontSize >= 80 ? 42 : currentStyle.fontSize,
                });
              }
            }}
            className="w-4 h-4 accent-emerald-400 rounded cursor-pointer shrink-0"
          />
          <div>
            <span className="text-xs font-semibold text-white flex items-center gap-1.5">
              <span>
                {currentStyle.isAudioSource
                  ? 'Use Studio Background'
                  : 'Use Green Screen Video'}
              </span>
            </span>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {currentStyle.isAudioSource
                ? 'Applies Studio Gradient, Solid Color, Custom Image, or Background Clips behind your audio captions and graphics'
                : isMotionExplainerMode
                ? 'Chroma-keys green backdrop at $0 cost and composites your AI Motion Explainer canvas behind or in front of you'
                : 'Chroma-keys green backdrop at $0 cost, swaps custom background, and renders 80px+ 3D animated-lighting text behind you'}
            </p>
          </div>
        </div>
        <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono text-[10px] font-semibold border border-emerald-500/30 shrink-0">
          {currentStyle.isAudioSource
            ? 'Studio BG · $0'
            : isMotionExplainerMode
            ? 'BG Key · $0'
            : '2–3 Words · 3D'}
        </span>
      </label>


      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Subtitle Template Preview (Dark Mockup Frame - Sticky on desktop) */}
        <div className="lg:col-span-5 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto flex flex-col items-center">
          <div className="w-full flex items-center justify-between text-xs text-slate-400 mb-2">
            <span className="font-medium text-slate-200 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#00f5d4]" />
              Template Preview ({aspectType})
            </span>
          </div>

          {/* Live Preview Stage (Static ~6-7 KB Video Thumbnail + ~3-4 KB Overlay Thumbnails — Zero Video Playback) */}
          {currentStyle.noCaptions ? (
            <div className="w-full flex flex-col items-center">
              <div
                onClick={pausePreview}
                className={`relative ${previewAspectClass} w-full mx-auto rounded-2xl bg-gradient-to-b from-[#0e1626] to-[#080d17] border border-slate-800 overflow-hidden shadow-2xl flex flex-col justify-center p-3.5`}
              >
                {mainVideoThumbUrl && (
                  <>
                    <img
                      src={mainVideoThumbUrl}
                      alt=""
                      decoding="async"
                      draggable={false}
                      className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover z-0"
                    />
                    <div className="pointer-events-none absolute inset-0 bg-black/15 z-[1]" />
                  </>
                )}
                <PreviewOverlayLayer
                  overlays={previewOverlayItems}
                  currentTime={previewTime}
                  aspectType={aspectType}
                  zIndexClass="z-[15]"
                  renderMode="full"
                  onTransformChange={handleOverlayTransformChange}
                  onInteractionStart={pausePreview}
                />
                {!mainVideoThumbUrl && previewOverlayItems.length === 0 && (
                  <div className="relative z-10 flex flex-col items-center justify-center text-center px-4 gap-2">
                    <span className="text-xs font-semibold text-slate-300">Captions Hidden (No Need Caption)</span>
                    <span className="text-[10px] text-slate-500">Video will render with overlays &amp; SFX only</span>
                  </div>
                )}
              </div>

              <div className={`w-full ${previewMaxWClass} mx-auto mt-2.5 px-1 flex items-center gap-2`}>
                <span className="text-[10px] font-mono text-slate-400 tabular-nums w-8">
                  {previewTime.toFixed(1)}s
                </span>
                <input
                  type="range"
                  min={0}
                  max={previewTotalDuration}
                  step={0.05}
                  value={Math.min(previewTotalDuration, previewTime)}
                  onChange={(e) => {
                    pausePreview();
                    setPreviewTime(Number(e.target.value));
                  }}
                  className="flex-1 h-1 accent-[#00f5d4] cursor-pointer"
                  aria-label="Preview timeline"
                />
                <span className="text-[10px] font-mono text-slate-500 tabular-nums w-8 text-right">
                  {previewTotalDuration.toFixed(1)}s
                </span>
              </div>
            </div>
          ) : isNoteMode ? (
            <div className="relative w-full flex flex-col items-center">
              <NoteRollPreview
                words={sampleWords}
                style={currentStyle}
                aspectRatio={aspectType}
                videoThumbUrl={mainVideoThumbUrl}
                overlays={previewOverlayItems}
                onOverlayTransformChange={handleOverlayTransformChange}
                isPlaying={isPlayingPreview}
                onPlayingChange={setIsPlayingPreview}
              />
            </div>
          ) : isMotionExplainerMode ? (
            <div className="relative w-full flex flex-col items-center">
              <MotionExplainerPreview
                plan={currentStyle.motionExplainerPlan}
                words={words}
                box={currentStyle.motionExplainerBox}
                themeId={currentStyle.motionExplainerTheme || 'glass_dark'}
                useGreenScreen={Boolean(currentStyle.useGreenScreen)}
                behindPresenter={Boolean(currentStyle.motionExplainerBehindPresenter)}
                style={currentStyle}
                aspectType={aspectType}
                duration={videoMetadata?.duration || 15}
                videoUrl={currentStyle.useGreenScreen ? videoUrl : undefined}
                videoThumbUrl={mainVideoThumbUrl}
                greenScreenBgClips={previewGreenScreenBgClips}
                bgOverlayItems={previewBgThumbItems}
                onBgTransformChange={handleBgClipTransformChange}
                isPlaying={isPlayingPreview}
                onPausePreview={pausePreview}
                isAnalyzing={explainerAnalyzing}
                analyzeError={explainerAnalyzeError}
                onBoxChange={(nextBox) =>
                  applyStylePatch({ motionExplainerBox: nextBox })
                }
                onPresenterOffsetChange={(ox, oy) =>
                  applyStylePatch({
                    greenScreenOffsetX: ox,
                    greenScreenOffsetY: oy,
                  })
                }
                onPresenterScaleChange={(sc) =>
                  applyStylePatch({ greenScreenScale: sc })
                }
                onRetryAnalyze={() => onRequestExplainerPlan?.(true)}
                onGeneratePlan={() => onRequestExplainerPlan?.(true)}
                explainerRate={explainerRegenRate || 3}
                isClaudeMode={isClaudeMotionEngine}
                onToggleClaudeMode={(enabled) => updateExplainerDirector({ claudeCodedMotion: enabled })}
                onUploadSlotImage={async (scIdx, slIdx, file) => {
                  try {
                    const compressed = await compressCustomSlotPng(file, 1280);
                    updateExplainerSlot(scIdx, slIdx, {
                      customImageDataUrl: compressed.dataUrl,
                      customImageWidth: compressed.width,
                      customImageHeight: compressed.height,
                      needsCustomPng: true,
                      recommendedMediaSize: 'large',
                    });
                  } catch (err: any) {
                    console.error('Preview direct slot upload failed:', err);
                    showBgBanner(
                      err?.message || 'Could not load image. Please select a valid PNG, JPG, or WebP.',
                      'warning'
                    );
                  }
                }}
              />
            </div>
          ) : isAiAnimatedMode ? (
            <div className="relative w-full flex flex-col items-center">
              <AiAnimatedPreview
                plan={currentStyle.aiCaptionPlan}
                aspectType={aspectType}
                duration={videoMetadata?.duration || 15}
                videoThumbUrl={mainVideoThumbUrl}
                overlays={previewOverlayItems}
                onOverlayTransformChange={handleOverlayTransformChange}
                isPlaying={isPlayingPreview}
                isAnalyzing={aiAnalyzing}
                useLighting={Boolean(currentStyle.aiUseLighting)}
                analyzeError={aiAnalyzeError}
                emojiOverlay={
                  currentStyle.autoEmojiPop && (() => {
                    const activeW = sampleWords[activeWordIndex];
                    const cues = Array.isArray(currentStyle.emojiCues) ? currentStyle.emojiCues : [];
                    const matchedCue = activeW
                      ? cues.find(
                          (c) =>
                            c.wordId === activeW.id ||
                            (activeW.start >= c.start - 0.1 && activeW.start <= c.end + 0.1)
                        )
                      : null;
                    const fallbackShow = !matchedCue && cues.length > 0 && activeWordIndex % 4 === 1
                      ? cues[Math.floor(activeWordIndex / 4) % cues.length]
                      : !matchedCue && cues.length === 0 && activeWordIndex % 4 === 1
                      ? { code: '1f525', wordId: activeW?.id || 'demo' }
                      : null;
                    const displayCue = matchedCue || fallbackShow;
                    if (!displayCue) return null;
                    return (
                      <div
                        key={`${displayCue.code}-${activeWordIndex}`}
                        className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-20 animate-in zoom-in-75 fade-in duration-200 ${
                          currentStyle.position === 'top'
                            ? 'top-16'
                            : currentStyle.position === 'center'
                            ? 'top-12'
                            : 'bottom-20'
                        }`}
                      >
                        <img
                          src={`/emojis/${displayCue.code}.png`}
                          alt="emoji pop"
                          className="w-9 h-9 object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.8)]"
                        />
                      </div>
                    );
                  })()
                }
                onRetryAnalyze={() =>
                  onRequestAiPlan?.(false, selectedAiFormat, selectedAiPopMode)
                }
                onOpenAddCredits={onOpenAddCredits}
                onPausePreview={pausePreview}
              />
            </div>
          ) : (
            <div className="w-full flex flex-col items-center">
              <div
                onClick={pausePreview}
                className={`relative ${previewAspectClass} w-full mx-auto rounded-2xl bg-gradient-to-b from-[#0e1626] to-[#080d17] border border-[#00f5d4]/30 overflow-hidden shadow-2xl flex flex-col justify-between ${isGreenScreenMode ? 'p-0' : 'p-3.5'}`}
              >
                {/* Static ~6-7 KB Main Video Thumbnail Backdrop (non-Green Screen modes) */}
                {!isGreenScreenMode && mainVideoThumbUrl && (
                  <>
                    <img
                      src={mainVideoThumbUrl}
                      alt=""
                      decoding="async"
                      draggable={false}
                      className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover z-0"
                    />
                    <div className="pointer-events-none absolute inset-0 bg-black/20 z-[1]" />
                  </>
                )}

                {/* Static ~5-6 KB Overlay Thumbnails Layer (Natural Aspect Ratio + Interactive Border/Resize/Move) */}
                {!isGreenScreenMode && (
                  <>
                    <PreviewOverlayLayer
                      overlays={previewOverlayItems}
                      currentTime={previewTime}
                      aspectType={aspectType}
                      zIndexClass="z-[5]"
                      renderMode="media"
                    />
                    <PreviewOverlayLayer
                      overlays={previewOverlayItems}
                      currentTime={previewTime}
                      aspectType={aspectType}
                      zIndexClass="z-[25]"
                      renderMode="controls"
                      onTransformChange={handleOverlayTransformChange}
                      onInteractionStart={pausePreview}
                    />
                  </>
                )}

                {/* Floating Auto Emoji Pop Preview Layer */}
                {currentStyle.autoEmojiPop && (() => {
                  const activeW = sampleWords[activeWordIndex];
                  const cues = Array.isArray(currentStyle.emojiCues) ? currentStyle.emojiCues : [];
                  const matchedCue = activeW
                    ? cues.find(
                        (c) =>
                          c.wordId === activeW.id ||
                          (activeW.start >= c.start - 0.1 && activeW.start <= c.end + 0.1)
                      )
                    : null;
                  const fallbackShow = !matchedCue && cues.length > 0 && activeWordIndex % 4 === 1
                    ? cues[Math.floor(activeWordIndex / 4) % cues.length]
                    : !matchedCue && cues.length === 0 && activeWordIndex % 4 === 1
                    ? { code: '1f525', wordId: activeW?.id || 'demo' }
                    : null;
                  const displayCue = matchedCue || fallbackShow;
                  if (!displayCue) return null;
                  return (
                    <div
                      key={`${displayCue.code}-${activeWordIndex}`}
                      className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-20 animate-in zoom-in-75 fade-in duration-200 ${
                        currentStyle.position === 'top'
                          ? 'top-16'
                          : currentStyle.position === 'center'
                          ? 'top-12'
                          : 'bottom-20'
                      }`}
                    >
                      <img
                        src={`/emojis/${displayCue.code}.png`}
                        alt="emoji pop"
                        className="w-9 h-9 object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.8)]"
                      />
                    </div>
                  );
                })()}

                {/* Subtitle Preview Body: Ring, Paragraph Flow, Offer Card, Podcast, Green Screen, or Standard Mockup */}
                <div className="relative z-10 flex-1 flex flex-col justify-stretch h-full min-h-0">
                  {isGreenScreenMode ? (
                    <GreenScreenPreview
                      sampleWords={sampleWords}
                      activeWordIndex={activeWordIndex}
                      style={currentStyle}
                      aspectType={aspectType}
                      videoUrl={videoUrl}
                      greenScreenBgClips={previewGreenScreenBgClips}
                      bgOverlayItems={previewBgThumbItems}
                      foregroundOverlays={previewOverlayItems}
                      onBgTransformChange={handleBgClipTransformChange}
                      onOverlayTransformChange={handleOverlayTransformChange}
                      currentTime={previewTime}
                      isPlaying={isPlayingPreview}
                      onStyleChange={onStyleChange}
                      onPausePreview={pausePreview}
                    />
                ) : isText3dMode ? (
                  <Text3dPreviewLayer
                    sampleWords={sampleWords}
                    activeWordIndex={activeWordIndex}
                    style={currentStyle}
                    aspectType={aspectType}
                    isPlaying={isPlayingPreview}
                    zIndexClass="z-10"
                  />
                ) : isRingMode ? (
                  <TireRingPreview
                    sampleWords={sampleWords}
                    activeWordIndex={activeWordIndex}
                    style={currentStyle}
                    isPlaying={isPlayingPreview}
                  />
                ) : isParagraphMode ? (
                  <ParagraphPreview
                    sampleWords={sampleWords}
                    activeWordIndex={activeWordIndex}
                    style={currentStyle}
                    aspectType={aspectType}
                    isPlaying={isPlayingPreview}
                  />
                ) : isEcommerceMode ? (
                  <EcommercePreview
                    sampleWords={sampleWords}
                    activeWordIndex={activeWordIndex}
                    style={currentStyle}
                    aspectType={aspectType}
                    isAnalyzing={isAnalyzingOffers}
                  />
                ) : isPodcastMode ? (
                  <PodcastPreview
                    sampleWords={sampleWords}
                    activeWordIndex={activeWordIndex}
                    style={currentStyle}
                    aspectType={aspectType}
                    isAnalyzing={isAnalyzingPodcast}
                  />
                ) : isTopHeadlineMode ? (
                  <div className="w-full text-center transition-all duration-200 px-1.5 mt-1 mb-auto">
                    <div
                      className="flex flex-col items-center justify-center gap-1 w-full"
                      style={{
                        fontFamily: `"${currentStyle.fontFamily}", sans-serif`,
                        transformStyle: currentStyle.topHeadline3d ? 'preserve-3d' : undefined,
                      }}
                    >
                      {previewLines.map((lineWords, lineIdx) => {
                        const textHex = currentStyle.baseColor || '#ffffff';
                        const outlineHex = currentStyle.outlineColor || '#05070d';
                        const glowHex = currentStyle.glowColor || '#00f5d4';
                        const outlinePx = Math.max(0, Math.min(20, Number(currentStyle.outlineWidth ?? 5)));
                        const glowPx = Math.max(0, Math.min(40, Number(currentStyle.glowSize ?? 14)));
                        const is3d = Boolean(currentStyle.topHeadline3d);
                        const previewFontSize = isLandscape
                          ? Math.round((currentStyle.fontSize || 60) * 0.52)
                          : Math.round((currentStyle.fontSize || 60) * 0.58);
                        const previewStrokePx = outlinePx === 0 ? 0 : Math.max(0.5, Number((outlinePx * 0.5).toFixed(2)));
                        const previewGlowBlur1 = Math.round(glowPx * 0.75);
                        const previewGlowBlur2 = Math.round(glowPx * 1.45);
                        const cleanHex = (textHex.replace('#', '') + '000000').slice(0, 6);
                        const isDarkText =
                          parseInt(cleanHex.slice(0, 2), 16) < 40 &&
                          parseInt(cleanHex.slice(2, 4), 16) < 40 &&
                          parseInt(cleanHex.slice(4, 6), 16) < 40;
                        const extrudeMid = isDarkText ? '#475569' : darkenHeadlineHex3d(textHex, 0.52);
                        const extrudeDeep = isDarkText ? '#1e293b' : darkenHeadlineHex3d(textHex, 0.28);
                        return (
                          <div
                            key={lineIdx}
                            className="flex flex-nowrap items-center justify-center gap-1.5 max-w-full overflow-visible"
                            style={{
                              transform: is3d ? 'perspective(460px) rotateX(10deg) rotateY(-4deg)' : undefined,
                            }}
                          >
                            {lineWords.map((item: any) => {
                              const sampleIdx = sampleWords.findIndex((w) => w.id === item.id);
                              const isActive = sampleIdx === activeWordIndex;
                              const extrude3dLayers = is3d
                                ? [
                                    `1px 1.2px 0 ${extrudeMid}`,
                                    `2px 2.4px 0 ${extrudeMid}`,
                                    `3px 3.6px 0 ${extrudeDeep}`,
                                    `4px 4.8px 0 ${extrudeDeep}`,
                                    `5px 6px 0 ${outlineHex}`,
                                    `6px 7.5px 6px rgba(0,0,0,0.55)`,
                                  ].join(', ')
                                : '';
                              const baseShadow = outlinePx > 0 ? `0 2px 3px ${outlineHex}` : '';
                              const glowPart =
                                glowPx === 0
                                  ? ''
                                  : isActive
                                  ? `0 0 ${previewGlowBlur1}px ${glowHex}, 0 0 ${previewGlowBlur2}px ${glowHex}`
                                  : `0 0 ${Math.max(2, Math.round(glowPx * 0.55))}px ${glowHex}`;
                              const combinedShadow = [extrude3dLayers, glowPart, !is3d ? baseShadow : '']
                                .filter(Boolean)
                                .join(', ') || 'none';
                              return (
                                <span
                                  key={item.id}
                                  className="inline-block transition-transform duration-150 font-extrabold whitespace-nowrap"
                                  style={{
                                    fontSize: `${previewFontSize}px`,
                                    lineHeight: 1.18,
                                    color: textHex,
                                    WebkitTextStroke: previewStrokePx > 0 ? `${previewStrokePx}px ${outlineHex}` : '0px transparent',
                                    paintOrder: 'stroke fill',
                                    textShadow: combinedShadow,
                                    transform: isActive ? 'scale(1.06)' : 'scale(1)',
                                    padding: '0 2px',
                                  }}
                                >
                                  <DualScriptText text={item.word} bengaliFont={currentStyle.fontFamily} />
                                </span>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div
                    className={`w-full text-center transition-all duration-200 px-2 ${
                      currentStyle.position === 'top'
                        ? 'mt-2 mb-auto'
                        : currentStyle.position === 'center'
                        ? 'my-auto'
                        : 'mt-auto mb-3'
                    }`}
                  >
                    <div
                      className="flex flex-col items-center justify-center gap-1.5 w-full"
                      style={{
                        fontFamily: `"${currentStyle.fontFamily}", sans-serif`,
                      }}
                    >
                      {previewLines.map((lineWords: any, lineIdx) => (
                        <div key={lineIdx} className="flex flex-wrap items-center justify-center gap-1.5">
                          {lineWords.map((item) => {
                            const sampleIdx = sampleWords.findIndex((w) => w.id === item.id);
                            const isActive = sampleIdx === activeWordIndex;
                            const useMarker = Boolean(currentStyle.highlighterMarker);
                            const markerBg =
                              (currentStyle.activeColor || '#00f5d4').toLowerCase() === '#ffe600'
                                ? 'rgba(255, 230, 0, 0.28)'
                                : 'rgba(0, 245, 212, 0.26)';

                            // Preview scale adjustment
                            const previewFontSize = isLandscape
                              ? Math.round(currentStyle.fontSize * 0.55)
                              : Math.round(currentStyle.fontSize * 0.62);

                            return (
                              <span
                                key={item.id}
                                className="inline-block transition-all duration-150 font-bold"
                                style={{
                                  fontSize: `${previewFontSize}px`,
                                  color: isActive ? currentStyle.activeColor : currentStyle.baseColor,
                                  textShadow:
                                    isActive && useMarker
                                      ? '0 2px 6px rgba(0,0,0,0.9)'
                                      : isActive && currentStyle.glowEffect === 'neon'
                                      ? `0 0 16px ${currentStyle.activeColor}, 0 2px 4px rgba(0,0,0,0.8)`
                                      : currentStyle.glowEffect === 'stroke'
                                      ? '0 0 2px #000, 0 0 2px #000, 0 0 2px #000'
                                      : '0 2px 8px rgba(0,0,0,0.8)',
                                  transform:
                                    isActive && (currentStyle.highlightStyle === 'pop' || useMarker)
                                      ? 'scale(1.12)'
                                      : 'scale(1)',
                                  backgroundColor:
                                    isActive && useMarker
                                      ? markerBg
                                      : isActive && currentStyle.highlightStyle === 'pill'
                                      ? `${currentStyle.activeColor}33`
                                      : 'transparent',
                                  padding:
                                    isActive && (currentStyle.highlightStyle === 'pill' || useMarker)
                                      ? '2px 8px'
                                      : '0px 2px',
                                  borderRadius: '6px',
                                  borderTop:
                                    isActive && currentStyle.highlightStyle === 'pill' && !useMarker
                                      ? `1px solid ${currentStyle.activeColor}`
                                      : 'none',
                                  borderRight:
                                    isActive && currentStyle.highlightStyle === 'pill' && !useMarker
                                      ? `1px solid ${currentStyle.activeColor}`
                                      : 'none',
                                  borderLeft:
                                    isActive && currentStyle.highlightStyle === 'pill' && !useMarker
                                      ? `1px solid ${currentStyle.activeColor}`
                                      : 'none',
                                  borderBottom:
                                    isActive && useMarker
                                      ? `2px solid ${currentStyle.activeColor}`
                                      : isActive && currentStyle.highlightStyle === 'pill'
                                      ? `1px solid ${currentStyle.activeColor}`
                                      : 'none',
                                }}
                              >
                                <DualScriptText text={item.word} bengaliFont={currentStyle.fontFamily} />
                              </span>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              </div>

              {/* Clean Linear Duration Scrubber below Live Preview */}
              <div className={`w-full ${previewMaxWClass} mx-auto mt-2.5 px-1 flex items-center gap-2`}>
                <span className="text-[10px] font-mono text-slate-400 tabular-nums w-8">
                  {previewTime.toFixed(1)}s
                </span>
                <input
                  type="range"
                  min={0}
                  max={previewTotalDuration}
                  step={0.05}
                  value={Math.min(previewTotalDuration, previewTime)}
                  onChange={(e) => {
                    pausePreview();
                    setPreviewTime(Number(e.target.value));
                  }}
                  className="flex-1 h-1 accent-[#00f5d4] cursor-pointer"
                  aria-label="Preview timeline"
                />
                <span className="text-[10px] font-mono text-slate-500 tabular-nums w-8 text-right">
                  {previewTotalDuration.toFixed(1)}s
                </span>
              </div>
            </div>
          )}

          {/* Circular Play / Pause Button outside below Live Preview */}
          <div className="mt-3 flex items-center justify-center">
            <button
              type="button"
              onClick={() => setIsPlayingPreview((prev) => !prev)}
              aria-label={isPlayingPreview ? 'Pause live preview' : 'Play live preview'}
              title={isPlayingPreview ? 'Pause Preview' : 'Play Preview'}
              className={`w-11 h-11 rounded-full flex items-center justify-center border-2 transition-all active:scale-95 cursor-pointer shadow-lg ${
                isPlayingPreview
                  ? 'bg-[#00f5d4]/15 border-[#00f5d4] text-[#00f5d4] shadow-[0_0_16px_rgba(0,245,212,0.3)] hover:bg-[#00f5d4]/25'
                  : 'bg-white border-white text-slate-950 shadow-[0_0_18px_rgba(255,255,255,0.28)] hover:bg-slate-100'
              }`}
            >
              {isPlayingPreview ? (
                <Pause className="w-5 h-5 fill-current" />
              ) : (
                <Play className="w-5 h-5 fill-current ml-0.5" />
              )}
            </button>
          </div>

          {/* Horizontal Media Tabs (BG Image, BG Video, Overlay Image, Overlay Video) directly below Live Preview */}
          {renderMediaTabsUnderPreview()}
        </div>

        {/* RIGHT COLUMN: Controls (Fonts, Colors, Presets, Highlights) */}
        <div className="lg:col-span-7 space-y-6">
          <div className="space-y-6">

          {/* DEDICATED MODE CONTROLS (Mutually exclusive so layouts never conflict) */}
          {currentStyle.noCaptions ? (
            <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/90 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Lock className="w-3.5 h-3.5 text-[#00f5d4] shrink-0" />
                <span>Captions Disabled (No Need Caption)</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Caption styles and presets are hidden. Your video will render cleanly with any selected overlays, dynamic zoom, and sound effects.
              </p>
            </div>
          ) : isNoteMode ? (
            <div className="space-y-6">
              {/* 1. Note Paper Style & Theme */}
              <div className="p-4 rounded-xl border border-[#00f5d4]/40 bg-slate-900/90 shadow-md space-y-4">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-white tracking-wide flex items-center gap-1.5">
                    <Palette className="w-3.5 h-3.5 text-[#00f5d4]" />
                    <span>Note Paper & Wood Finish</span>
                  </label>
                  <span className="text-[10px] font-mono text-[#00f5d4]">
                    {(currentStyle.notePaperColor || 'wooden') === 'wooden'
                      ? 'Wooden Kraft'
                      : (currentStyle.notePaperColor || 'wooden') === 'yellow'
                      ? 'Classic Yellow'
                      : (currentStyle.notePaperColor || 'wooden') === 'pink'
                      ? 'Pastel Rose'
                      : (currentStyle.notePaperColor || 'wooden') === 'green'
                      ? 'Mint Green'
                      : (currentStyle.notePaperColor || 'wooden') === 'blue'
                      ? 'Sky Blue'
                      : 'Midnight Dark'}
                  </span>
                </div>

                {/* 6 Authentic Note Paper Finishes */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[
                    { id: 'wooden' as NotePaperColor, name: 'Wooden Kraft', bg: '#ead8b8', border: '#826030' },
                    { id: 'yellow' as NotePaperColor, name: 'Classic Yellow', bg: '#fef3a1', border: '#b4820c' },
                    { id: 'pink' as NotePaperColor, name: 'Rose Pink', bg: '#fce0ef', border: '#be3c82' },
                    { id: 'green' as NotePaperColor, name: 'Mint Green', bg: '#d7f9e2', border: '#168c48' },
                    { id: 'blue' as NotePaperColor, name: 'Sky Blue', bg: '#d6effe', border: '#0e74af' },
                    { id: 'dark' as NotePaperColor, name: 'Midnight', bg: '#162033', border: '#00f5d4' },
                  ].map((item) => {
                    const isSelected = (currentStyle.notePaperColor || 'wooden') === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onStyleChange({ ...currentStyle, notePaperColor: item.id })}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                          isSelected
                            ? 'border-[#00f5d4] ring-2 ring-[#00f5d4]/40 scale-[1.02] shadow-md bg-slate-800'
                            : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                        }`}
                      >
                        <span
                          className="w-5 h-5 rounded-full border shrink-0 shadow-sm"
                          style={{ backgroundColor: item.bg, borderColor: item.border }}
                        />
                        <span className="text-xs font-semibold text-white truncate">
                          {item.name}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Animation Style: Slim Roll vs Paper Fly vs 3D Book Page Flip */}
                <div className="pt-2 border-t border-slate-800/80">
                  <span className="text-xs text-slate-300 font-medium block mb-2">
                    Animation Style
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => onStyleChange({ ...currentStyle, noteExitStyle: 'roll' })}
                      className={`py-2 px-2.5 rounded-lg border text-xs font-medium transition-all cursor-pointer text-center ${
                        (currentStyle.noteExitStyle || 'roll') === 'roll'
                          ? 'border-[#00f5d4] bg-[#00f5d4]/20 text-[#00f5d4] font-semibold glow-cyan-sm'
                          : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Slim Roll
                    </button>
                    <button
                      type="button"
                      onClick={() => onStyleChange({ ...currentStyle, noteExitStyle: 'fly' })}
                      className={`py-2 px-2.5 rounded-lg border text-xs font-medium transition-all cursor-pointer text-center ${
                        currentStyle.noteExitStyle === 'fly'
                          ? 'border-[#00f5d4] bg-[#00f5d4]/20 text-[#00f5d4] font-semibold glow-cyan-sm'
                          : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Paper Fly
                    </button>
                    <button
                      type="button"
                      onClick={() => onStyleChange({ ...currentStyle, noteExitStyle: 'pageFlip' })}
                      className={`py-2 px-2.5 rounded-lg border text-xs font-medium transition-all cursor-pointer text-center ${
                        currentStyle.noteExitStyle === 'pageFlip'
                          ? 'border-[#00f5d4] bg-[#00f5d4]/20 text-[#00f5d4] font-semibold glow-cyan-sm'
                          : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      3D Page Flip
                    </button>
                  </div>
                </div>

                {/* Words Per Note Strip (Strictly Max 2 Words) */}
                <div className="pt-2 border-t border-slate-800/80">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-slate-300 font-medium">
                      Words per Note Strip (Max 2)
                    </span>
                    <span className="text-xs font-mono text-[#00f5d4]">
                      {Math.min(2, currentStyle.wordsPerScreen || 2)} {Math.min(2, currentStyle.wordsPerScreen || 2) === 1 ? 'Word' : 'Words'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {[1, 2].map((cnt) => {
                      const activeCnt = Math.min(2, currentStyle.wordsPerScreen || 2);
                      const isSelected = activeCnt === cnt;
                      return (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => onStyleChange({ ...currentStyle, wordsPerScreen: cnt })}
                          className={`py-1.5 px-3 rounded-lg border text-xs font-medium transition-all cursor-pointer text-center ${
                            isSelected
                              ? 'border-[#00f5d4] bg-[#00f5d4]/20 text-[#00f5d4] font-semibold'
                              : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {cnt === 1 ? '1 Word' : '2 Words (Recommended)'}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Note Font Size (1:1 locked across all papers in 9:16) */}
                <div className="pt-2 border-t border-slate-800/80">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-slate-300 font-medium">
                      Note Text Font Size (Uniform Lock)
                    </span>
                    <span className="text-xs font-mono text-[#00f5d4]">
                      {currentStyle.fontSize}px (9:16 Locked)
                    </span>
                  </div>
                  <input
                    type="range"
                    min="24"
                    max="72"
                    step="2"
                    value={currentStyle.fontSize}
                    onChange={(e) =>
                      onStyleChange({
                        ...currentStyle,
                        fontSize: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[#00f5d4] cursor-pointer"
                  />
                </div>
              </div>

              {/* 2. Stylish Bengali Fonts for Note */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Type className="w-3.5 h-3.5 text-[#00f5d4]" />
                    <span>Bengali Note Typography</span>
                  </label>
                  <span className="text-[11px] font-mono text-[#00f5d4]">
                    {currentStyle.fontFamily}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {BENGALI_FONTS.map((font) => {
                    const isSelected = currentStyle.fontFamily === font.key;
                    return (
                      <button
                        key={font.key}
                        onClick={() =>
                          onStyleChange({ ...currentStyle, fontFamily: font.key })
                        }
                        className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                          isSelected
                            ? 'border-[#00f5d4] bg-[#00f5d4]/10 text-white'
                            : 'border-slate-800 bg-slate-900/40 hover:border-slate-700 text-slate-300'
                        }`}
                      >
                        <div>
                          <span className="text-xs font-semibold block">{font.name}</span>
                        </div>
                        {isSelected && (
                          <span className="w-2 h-2 rounded-full bg-[#00f5d4]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : isAiAnimatedMode ? (
            /* AI Animated Mode: dedicated AI Director card only — manual presets/fonts omitted cleanly */
            <div className="p-4 rounded-xl border border-amber-400/40 bg-slate-900/95 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                    <span>
                      AI Animated ·{' '}
                      {selectedAiFormat === 'large'
                        ? 'Large Explainer'
                        : selectedAiFormat === 'medium'
                        ? 'Medium Bold'
                        : 'Small Kinetic'}{' '}
                      · {selectedPopModeLabel} (+{aiCaptionRate.toFixed(2)} Credits)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {selectedAiPopMode === 'single_line'
                      ? 'Single Line mode: strictly 1 crisp horizontal line pops on screen at a time (never 2-line stacks, never overlapping), moving across the 2D screen with vibrant solid colors, contrasting glow, and optional Lighting Effect.'
                      : selectedAiPopMode === '1'
                      ? 'Single-spot mode: strictly 1 caption pop on screen at any moment (1 word, 1 line, or 2 balanced lines), moving dynamically across the 2D screen with vibrant solid colors and contrasting glow.'
                      : selectedAiPopMode === '2'
                      ? '2-Pop paired mode: up to 2 simultaneous caption pops at separated screen spots with solid non-white color variety, contrasting glow/outlines, and optional Lighting Effect.'
                      : selectedAiPopMode === '3'
                      ? '3-Pop layered mode: up to 3 staggered simultaneous caption pops across Upper, Mid & Lower screen spots with solid colors, contrasting glow/outlines, and optional Lighting Effect.'
                      : selectedAiFormat === 'large'
                      ? 'Bold hero captions mixing 1-line, 2-line, and layered 1–3 pop builds across the full 2D screen with vibrant solid colors, contrasting matching glow/lighting, crisp outlines, and optional Lighting Effect.'
                      : selectedAiFormat === 'medium'
                      ? 'Balanced medium captions with 1-line, 2-line, and staggered 1–3 pop layering across the screen, solid non-white color variety, contrasting glow, and optional Lighting Effect.'
                      : 'Dynamic compact kinetic captions across the full 2D screen with 1–3 layered pops, rotation, 3D pop, solid colorful typography, contrasting glow/outlines, and optional Lighting Effect.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={aiAnalyzing}
                  onClick={() =>
                    onRequestAiPlan?.(isSelectedFormatDisplayed, selectedAiFormat, selectedAiPopMode)
                  }
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 disabled:opacity-50 text-amber-200 text-xs font-semibold border border-amber-400/40 transition-colors cursor-pointer"
                >
                  <RotateCw className={`w-3.5 h-3.5 ${aiAnalyzing ? 'animate-spin' : ''}`} />
                  <span>
                    {aiAnalyzing
                      ? 'Analyzing...'
                      : isSelectedFormatDisplayed
                      ? aiRegenRate > 0
                        ? `Regenerate (${aiRegenRate.toFixed(2)} Credits)`
                        : 'Regenerate'
                      : hasGeneratedAiPlan && !isSelectedFormatCached && aiRegenRate > 0
                      ? `Generate (${aiRegenRate.toFixed(2)} Credits)`
                      : 'Generate'}
                  </span>
                </button>
              </div>
              {currentStyle.aiCaptionPlan?.summary && !aiAnalyzing && (
                <p className="text-[11px] font-mono text-[#00f5d4] pt-2 border-t border-slate-800">
                  Direction: {currentStyle.aiCaptionPlan.summary} ({currentStyle.aiCaptionPlan.blocks.length} timed blocks)
                </p>
              )}
              {aiAnalyzeError && !aiAnalyzing && (
                <div className="p-2 rounded-lg bg-rose-500/15 border border-rose-500/35 flex items-center justify-between gap-2 text-[11px] text-rose-200">
                  <span>{aiAnalyzeError}</span>
                  {!/refund/i.test(aiAnalyzeError) && /credit/i.test(aiAnalyzeError) && onOpenAddCredits && (
                    <button
                      type="button"
                      onClick={onOpenAddCredits}
                      className="shrink-0 px-2 py-1 rounded bg-[#00f5d4]/20 hover:bg-[#00f5d4]/30 text-[#00f5d4] font-semibold border border-[#00f5d4]/40 cursor-pointer"
                    >
                      Add Credits
                    </button>
                  )}
                </div>
              )}
              <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>Fonts, colors, screen zones &amp; animations are automated by AI Director.</span>
              </div>
            </div>
          ) : isMotionExplainerMode ? (
            /* DEDICATED AI MOTION GRAPHICS EXPLAINER STUDIO */
            <div className="space-y-5">
              {/* 1. AI Explainer Storyboard Header */}
              <div className="p-4 rounded-xl border border-[#00f5d4]/40 bg-slate-900/90 space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[#00f5d4] flex items-center gap-1.5">
                        <LayoutGrid className="w-3.5 h-3.5" />
                        <span>AI Motion Graphics Explainer</span>
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/35 text-[10px] font-mono font-bold text-emerald-300">
                        6M VIP · {explainerBtnCreditText} / Generate
                      </span>
                    </div>
                    {!currentStyle.motionExplainerPlan?.scenes?.length && !explainerAnalyzing && (
                      <p className="text-[11px] text-slate-400 leading-snug">
                        Choose Explainer (Gemini Flash) or Motion Graphics (Claude Sonnet) beside Generate, then click Generate.
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    {renderEngineCheckboxes()}
                    <button
                      type="button"
                      disabled={explainerAnalyzing}
                      onClick={() => onRequestExplainerPlan?.(true)}
                      className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00f5d4] hover:brightness-110 disabled:opacity-50 text-slate-950 text-xs font-bold transition-all cursor-pointer"
                    >
                      <RotateCw className={`w-3.5 h-3.5 ${explainerAnalyzing ? 'animate-spin' : ''}`} />
                      <span>
                        {explainerAnalyzing
                          ? 'Building...'
                          : currentStyle.motionExplainerPlan?.scenes?.length
                          ? `Regenerate (${explainerBtnCreditText})`
                          : `Generate ${isClaudeMotionEngine ? 'Motion Graphics' : 'Explainer'} (${explainerBtnCreditText})`}
                      </span>
                    </button>
                  </div>
                </div>

                {currentStyle.motionExplainerPlan?.summary && !explainerAnalyzing && (
                  <p className="text-[11px] font-mono text-[#00f5d4] pt-2 border-t border-slate-800/80">
                    Storyboard: {currentStyle.motionExplainerPlan.summary} ({currentStyle.motionExplainerPlan.scenes.length} visual scenes)
                  </p>
                )}

                {explainerAnalyzeError && !explainerAnalyzing && (
                  <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/35 flex items-center justify-between gap-2 text-[11px] text-rose-200">
                    <span className="leading-snug">{explainerAnalyzeError}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {/credits/i.test(explainerAnalyzeError) && onOpenAddCredits && (
                        <button
                          type="button"
                          onClick={onOpenAddCredits}
                          className="px-2 py-1 rounded bg-amber-500/25 hover:bg-amber-500/35 text-amber-200 font-bold cursor-pointer text-[10px]"
                        >
                          Add Credits
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onRequestExplainerPlan?.(true)}
                        className="px-2 py-1 rounded bg-rose-500/25 hover:bg-rose-500/35 text-white font-semibold cursor-pointer text-[10px]"
                      >
                        Retry
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 1B. Explainer Studio Mode (3 Separate Options) */}
              <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/85 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-1.5">
                    <Video className="w-3.5 h-3.5 text-[#00f5d4]" />
                    <span>Explainer Studio Mode (3 Options)</span>
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">
                    Manual Box or AI Auto-Director
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  {/* Option 1: Classic Manual Studio (Custom Box & Presenter) */}
                  <button
                    type="button"
                    onClick={() => updateExplainerDirector({ enabled: false })}
                    className={`p-3 rounded-xl border text-left flex items-start gap-2.5 transition-all cursor-pointer ${
                      !explainerDirector.enabled
                        ? 'border-amber-400 bg-amber-500/12 text-white ring-1 ring-amber-400/40'
                        : 'border-slate-800 bg-slate-950/75 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded-full flex items-center justify-center border shrink-0 ${
                        !explainerDirector.enabled
                          ? 'bg-amber-400 border-amber-400 text-slate-950'
                          : 'bg-slate-900 border-slate-600'
                      }`}
                    >
                      {!explainerDirector.enabled && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </span>
                    <div className="min-w-0">
                      <span className="text-xs font-bold block">
                        1. Classic Manual Studio
                      </span>
                      <span className="text-[10px] text-slate-400 block mt-0.5 leading-snug">
                        Drag custom explainer box anywhere, place &amp; scale green-screen presenter freely
                      </span>
                    </div>
                  </button>

                  {/* Option 2: AI Auto-Director · Normal Video */}
                  <button
                    type="button"
                    onClick={() =>
                      updateExplainerDirector({ enabled: true, videoPipeline: 'normal' })
                    }
                    className={`p-3 rounded-xl border text-left flex items-start gap-2.5 transition-all cursor-pointer ${
                      explainerDirector.enabled && !currentStyle.useGreenScreen
                        ? 'border-[#00f5d4] bg-[#00f5d4]/12 text-white ring-1 ring-[#00f5d4]/40'
                        : 'border-slate-800 bg-slate-950/75 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded-full flex items-center justify-center border shrink-0 ${
                        explainerDirector.enabled && !currentStyle.useGreenScreen
                          ? 'bg-[#00f5d4] border-[#00f5d4] text-slate-950'
                          : 'bg-slate-900 border-slate-600'
                      }`}
                    >
                      {explainerDirector.enabled && !currentStyle.useGreenScreen && (
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <span className="text-xs font-bold block">
                        2. Auto-Director · Normal
                      </span>
                      <span className="text-[10px] text-slate-400 block mt-0.5 leading-snug">
                        No green screen — auto close zoom, headshot PiP, full-screen visuals &amp; dynamic colors
                      </span>
                    </div>
                  </button>

                  {/* Option 3: AI Auto-Director · Green Screen Studio */}
                  <button
                    type="button"
                    onClick={() =>
                      updateExplainerDirector({ enabled: true, videoPipeline: 'green_screen' })
                    }
                    className={`p-3 rounded-xl border text-left flex items-start gap-2.5 transition-all cursor-pointer ${
                      explainerDirector.enabled && Boolean(currentStyle.useGreenScreen)
                        ? 'border-emerald-400 bg-emerald-500/12 text-white ring-1 ring-emerald-400/40'
                        : 'border-slate-800 bg-slate-950/75 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded-full flex items-center justify-center border shrink-0 ${
                        explainerDirector.enabled && Boolean(currentStyle.useGreenScreen)
                          ? 'bg-emerald-400 border-emerald-400 text-slate-950'
                          : 'bg-slate-900 border-slate-600'
                      }`}
                    >
                      {explainerDirector.enabled && Boolean(currentStyle.useGreenScreen) && (
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <span className="text-xs font-bold block">
                        3. Auto-Director · Green Screen
                      </span>
                      <span className="text-[10px] text-slate-400 block mt-0.5 leading-snug">
                        Chroma-key (8% default) + foreground/background + auto shots, PiP &amp; dynamic themes
                      </span>
                    </div>
                  </button>
                </div>

                {/* Dedicated Checkmark Option: Smart Mix Mode (Solo Presenter + Big Kinetic Captions + Selective Explainer) */}
                <label
                  className={`mt-2.5 p-3 rounded-xl border flex items-start gap-2.5 cursor-pointer transition-all ${
                    explainerDirector.selectiveMixMode
                      ? 'border-fuchsia-400/70 bg-fuchsia-500/12 text-white ring-1 ring-fuchsia-400/35'
                      : 'border-slate-800 bg-slate-950/75 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(explainerDirector.selectiveMixMode)}
                    onChange={(e) =>
                      updateExplainerDirector({ selectiveMixMode: e.target.checked })
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-900 text-fuchsia-400 focus:ring-fuchsia-400 accent-fuchsia-400 shrink-0 cursor-pointer"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-bold flex items-center gap-1.5">
                        <span>
                          Smart Mix Mode · Selective Explainer + Big Kinetic Captions
                        </span>
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase ${
                          explainerDirector.selectiveMixMode
                            ? 'bg-fuchsia-400/20 text-fuchsia-200 border border-fuchsia-400/40'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {explainerDirector.selectiveMixMode ? 'MIX ACTIVE' : 'ALL EXPLAINER'}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-400 block mt-0.5 leading-snug">
                      Only explains key stats, steps &amp; comparisons with diagrams — normal lines show animated solo presenter + giant word/line captions (center or AI position) with In &amp; Out motion.
                    </span>
                  </div>
                </label>

                {/* Dedicated Checkmark Option: Use 3D (Context-Aware 3D Charts, Frames & Layouts) */}
                <label
                  className={`mt-2.5 p-3 rounded-xl border flex items-start gap-2.5 cursor-pointer transition-all ${
                    explainerDirector.use3dLayouts
                      ? 'border-cyan-400/70 bg-cyan-500/12 text-white ring-1 ring-cyan-400/35'
                      : 'border-slate-800 bg-slate-950/75 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(explainerDirector.use3dLayouts)}
                    onChange={(e) =>
                      updateExplainerDirector({ use3dLayouts: e.target.checked })
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-900 text-cyan-400 focus:ring-cyan-400 accent-cyan-400 shrink-0 cursor-pointer"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-bold flex items-center gap-1.5">
                        <Box className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                        <span>
                          Use 3D · Context-Aware 3D Charts, Frames &amp; Text
                        </span>
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase ${
                          explainerDirector.use3dLayouts
                            ? 'bg-cyan-400/20 text-cyan-200 border border-cyan-400/40'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {explainerDirector.use3dLayouts ? '3D ACTIVE' : 'FLAT 2D'}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-400 block mt-0.5 leading-snug">
                      Lightweight zero-lag 3D depth for donut gauges, stat bars, visual frames, hub nodes &amp; headlines — automatically applied where the spoken script meaning calls for dimensional emphasis.
                    </span>
                  </div>
                </label>

                {/* Dedicated Checkmark Option: Static Presenter Lock (No Animation, Zoom, or Repositioning) */}
                <label
                  className={`mt-2.5 p-3 rounded-xl border flex items-start gap-2.5 cursor-pointer transition-all ${
                    explainerDirector.lockStaticPresenter
                      ? 'border-amber-400/70 bg-amber-500/12 text-white ring-1 ring-amber-400/35'
                      : 'border-slate-800 bg-slate-950/75 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(explainerDirector.lockStaticPresenter)}
                    onChange={(e) =>
                      updateExplainerDirector({ lockStaticPresenter: e.target.checked })
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-900 text-amber-400 focus:ring-amber-400 accent-amber-400 shrink-0 cursor-pointer"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-bold flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        <span>
                          Static Presenter Lock · Keep Presenter Still (No Zoom, Move or Animation)
                        </span>
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase ${
                          explainerDirector.lockStaticPresenter
                            ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {explainerDirector.lockStaticPresenter ? 'STATIC LOCKED' : 'AI ANIMATED'}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-400 block mt-0.5 leading-snug">
                      Keeps the presenter completely still at your exact size &amp; position — LLM stops directing presenter zoom-in/out, slide/pop motion, PiP moves, or hiding.
                    </span>
                  </div>
                </label>

                {/* Dedicated Checkmark Option: Claude Sonnet Coded Motion (Rich HTML/CSS/SVG Engine) */}
                <label
                  className={`mt-2.5 p-3 rounded-xl border flex items-start gap-2.5 cursor-pointer transition-all ${
                    explainerDirector.claudeCodedMotion !== false
                      ? 'border-fuchsia-400/70 bg-fuchsia-500/12 text-white ring-1 ring-fuchsia-400/35'
                      : 'border-slate-800 bg-slate-950/75 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={explainerDirector.claudeCodedMotion !== false}
                    onChange={(e) =>
                      updateExplainerDirector({ claudeCodedMotion: e.target.checked })
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-900 text-fuchsia-400 focus:ring-fuchsia-400 accent-fuchsia-400 shrink-0 cursor-pointer"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-bold flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-fuchsia-300 shrink-0" />
                        <span>
                          Claude Sonnet Coded Motion · Rich HTML/CSS/SVG Engine
                        </span>
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase ${
                          explainerDirector.claudeCodedMotion !== false
                            ? 'bg-fuchsia-400/20 text-fuchsia-200 border border-fuchsia-400/40'
                            : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                        }`}
                      >
                        {explainerDirector.claudeCodedMotion !== false
                          ? 'CLAUDE SONNET (+30% MARGIN)'
                          : 'GEMINI FLASH (3.00 CREDITS)'}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-400 block mt-0.5 leading-snug">
                      Checked = Motion Graphics with Claude Sonnet (API cost + 30% profit margin, HTML/CSS/SVG). Unchecked = Explainer with Gemini Flash (3.00 Credits).
                    </span>
                  </div>
                </label>
              </div>

              {/* 1C. Mode-Specific Controls: Auto-Director Toggles OR Classic Manual Summary */}
              {explainerDirector.enabled ? (
                <div className="p-4 rounded-xl border border-cyan-500/35 bg-slate-900/85 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <span className="text-xs font-bold text-white flex items-center gap-1.5">
                        <span>AI Auto-Director Features (Toggle Individually)</span>
                      </span>
                      <span className="text-[10px] text-slate-400 block mt-0.5">
                        Customize presenter zoom, headshot PiP cutout, full-screen visuals &amp; per-scene colors
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold border bg-[#00f5d4]/15 text-[#00f5d4] border-[#00f5d4]/35">
                      {currentStyle.useGreenScreen ? 'AUTO · GREEN SCREEN' : 'AUTO · NORMAL'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-800/80">
                    {(
                      [
                        {
                          key: 'autoCameraShots',
                          label: 'Auto Close Shot & Full Shot',
                          desc: 'Zooms in on presenter face during hooks/emphasis & holds full framing for short points',
                          icon: <Camera className="w-3.5 h-3.5 text-[#00f5d4] shrink-0" />,
                        },
                        {
                          key: 'autoPresenterPip',
                          label: 'Auto Headshot / Half-Body PiP',
                          desc: 'Zooms speaker into a clean head & upper-chest PiP cutout when diagrams/text are dense',
                          icon: <Layers className="w-3.5 h-3.5 text-cyan-300 shrink-0" />,
                        },
                        {
                          key: 'autoFullScreenTakeover',
                          label: 'Auto Full-Screen Graphics',
                          desc: 'Hides speaker completely on peak charts, comparisons & flowcharts for full-screen visuals',
                          icon: <Maximize2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />,
                        },
                        {
                          key: 'autoDynamicColors',
                          label: 'Auto Dynamic Colors & Card Styles',
                          desc: 'Switches curated dark/paper themes, borders & backgrounds beat-by-beat across scenes',
                          icon: <Palette className="w-3.5 h-3.5 text-amber-300 shrink-0" />,
                        },
                        {
                          key: 'autoKineticZoom',
                          label: 'Auto Kinetic Zoom & Beat Sync',
                          desc: 'Applies smooth camera push-in & punchy zoom-settle animations on key words & stats',
                          icon: <ZoomIn className="w-3.5 h-3.5 text-fuchsia-300 shrink-0" />,
                        },
                      ] as const
                    ).map((opt) => {
                      const checked = explainerDirector[opt.key];
                      return (
                        <label
                          key={opt.key}
                          className={`p-2.5 rounded-lg border flex items-start gap-2.5 cursor-pointer select-none transition-colors ${
                            checked
                              ? 'border-[#00f5d4]/45 bg-[#00f5d4]/8 text-white'
                              : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              updateExplainerDirector({ [opt.key]: e.target.checked })
                            }
                            className="mt-0.5 w-3.5 h-3.5 accent-[#00f5d4] rounded cursor-pointer shrink-0"
                          />
                          <div className="min-w-0">
                            <span className="text-[11px] font-semibold flex items-center gap-1.5">
                              {opt.icon}
                              <span>{opt.label}</span>
                            </span>
                            <span className="text-[10px] text-slate-400 block mt-0.5 leading-snug">
                              {opt.desc}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl border border-amber-500/35 bg-amber-500/8 flex items-center justify-between gap-2 flex-wrap">
                  <div className="space-y-0.5">
                    <span className="text-xs font-bold text-amber-200 flex items-center gap-1.5">
                      <Move className="w-3.5 h-3.5 text-amber-300" />
                      <span>Classic Manual Studio Active</span>
                    </span>
                    <p className="text-[10px] text-slate-300">
                      Drag the cyan box in the preview to choose exact explainer placement, pick your Canvas Theme below, and toggle Green Screen (Section 4) to move/scale the presenter in foreground or background.
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold border bg-amber-500/15 text-amber-200 border-amber-400/35 shrink-0">
                    {currentStyle.useGreenScreen ? 'MANUAL · GREEN SCREEN' : 'MANUAL BOX'}
                  </span>
                </div>
              )}

              {/* 2. Explainer Box Size & Placement Presets */}
              <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/75 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-1.5">
                    <Move className="w-3.5 h-3.5 text-[#00f5d4]" />
                    <span>Explainer Box Size &amp; Position</span>
                  </span>
                  <span className="text-[10px] font-mono text-[#00f5d4] tabular-nums">
                    {explainerDirector.enabled && explainerDirector.autoCameraShots
                      ? 'Auto-Adapted Per Shot'
                      : `X ${currentStyle.motionExplainerBox?.xPct ?? 7}% • Y ${currentStyle.motionExplainerBox?.yPct ?? 14}% • ${currentStyle.motionExplainerBox?.wPct ?? 86}%×${currentStyle.motionExplainerBox?.hPct ?? 50}%`}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {getMotionExplainerPresetsForAspect(aspectType).map((preset) => {
                    const curBox = currentStyle.motionExplainerBox;
                    const isSel =
                      curBox &&
                      curBox.xPct === preset.box.xPct &&
                      curBox.yPct === preset.box.yPct &&
                      curBox.wPct === preset.box.wPct &&
                      curBox.hPct === preset.box.hPct;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          applyStylePatch({
                            motionExplainerBox: { ...preset.box },
                          })
                        }
                        className={`py-2 px-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                          isSel
                            ? 'border-[#00f5d4] bg-[#00f5d4]/15 text-[#00f5d4] font-semibold'
                            : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-400">
                  Text &amp; icons automatically resize to fit your selected screen ({aspectType}) and box size. Drag box or cyan handle to customize.
                </p>
              </div>

              {/* 3. Visual Theme & Bengali Typography */}
              <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/75 space-y-4">
                <div>
                  <span className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-1.5 mb-2.5">
                    <Palette className="w-3.5 h-3.5 text-[#00f5d4]" />
                    <span>Canvas Theme</span>
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {MOTION_EXPLAINER_THEMES.map((t) => {
                      const sel = (currentStyle.motionExplainerTheme || 'glass_dark') === t.id;
                      return (
                        <button
                          key={`me-theme-${t.id}`}
                          type="button"
                          onClick={() =>
                            onStyleChange({ ...currentStyle, motionExplainerTheme: t.id as MotionExplainerTheme })
                          }
                          className={`p-2 rounded-lg border text-left flex items-center gap-2 transition-colors cursor-pointer ${
                            sel
                              ? 'border-[#00f5d4] bg-[#00f5d4]/10 text-white'
                              : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          <span
                            className="w-4 h-4 rounded shrink-0 border"
                            style={{
                              backgroundColor: t.cardBg === 'transparent' ? 'transparent' : t.cardBg,
                              borderColor: t.border,
                            }}
                          />
                          <span className="text-[11px] font-semibold truncate">{t.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-800/80">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Type className="w-3.5 h-3.5 text-[#00f5d4]" />
                      <span>Explainer Typography</span>
                    </span>
                    <span className="text-[11px] font-mono text-[#00f5d4]">
                      {currentStyle.fontFamily}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {BENGALI_FONTS.map((font) => {
                      const isSel = currentStyle.fontFamily === font.key;
                      return (
                        <button
                          key={`me-font-${font.key}`}
                          type="button"
                          onClick={() =>
                            onStyleChange({ ...currentStyle, fontFamily: font.key })
                          }
                          className={`p-2 rounded-lg border text-left flex items-center justify-between transition-all cursor-pointer ${
                            isSel
                              ? 'border-[#00f5d4] bg-[#00f5d4]/10 text-white'
                              : 'border-slate-800 bg-slate-950/60 hover:border-slate-700 text-slate-300'
                          }`}
                        >
                          <span className="text-xs font-semibold truncate">{font.name}</span>
                          {isSel && <Check className="w-3 h-3 text-[#00f5d4] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 4. Green Screen Compatibility & Layer Depth */}
              <div className="p-4 rounded-xl border border-emerald-500/35 bg-slate-900/75 space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={Boolean(currentStyle.useGreenScreen)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        onStyleChange({
                          ...currentStyle,
                          useGreenScreen: checked,
                          motionExplainerDirector: {
                            ...explainerDirector,
                            videoPipeline: checked ? 'green_screen' : 'normal',
                          },
                          greenScreenBgType: currentStyle.greenScreenBgType || 'gradient',
                          greenScreenBgColor: currentStyle.greenScreenBgColor || '#0f172a',
                          greenScreenBgColor2: currentStyle.greenScreenBgColor2 || '#1e1b4b',
                          greenScreenKeyColor: currentStyle.greenScreenKeyColor || 'auto',
                          greenScreenSimilarity: currentStyle.greenScreenSimilarity ?? 0.08,
                          greenScreenBlend: currentStyle.greenScreenBlend ?? 0.08,
                          greenScreenScale: currentStyle.greenScreenScale ?? 1.0,
                          greenScreenOffsetX: currentStyle.greenScreenOffsetX ?? 0,
                          greenScreenOffsetY: currentStyle.greenScreenOffsetY ?? 0,
                        });
                      }}
                      className="w-4 h-4 accent-emerald-400 rounded cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-white">
                      {currentStyle.isAudioSource
                        ? 'Enable Studio Background ($0)'
                        : 'Enable Green Screen Chroma-Key Backdrop ($0)'}
                    </span>
                  </label>
                  <span className="text-[10px] font-mono text-emerald-300">
                    {currentStyle.isAudioSource ? '$0 Studio BG' : '$0 Chroma Key'}
                  </span>
                </div>

                {currentStyle.useGreenScreen && (
                  <div className="pt-3 border-t border-slate-800/80 space-y-4">
                    {/* Explicit Check-Marked Layer Placement Selector: Foreground vs Background */}
                    {!currentStyle.isAudioSource && (
                    <div className="space-y-2">
                      <span className="text-xs font-semibold text-slate-200 block">
                        Explainer Layer Placement (Green Screen Presenter)
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            onStyleChange({
                              ...currentStyle,
                              motionExplainerBehindPresenter: false,
                            })
                          }
                          className={`p-3 rounded-xl border text-left flex items-start gap-2.5 transition-all cursor-pointer ${
                            !currentStyle.motionExplainerBehindPresenter
                              ? 'border-[#00f5d4] bg-[#00f5d4]/15 text-white ring-1 ring-[#00f5d4]/40'
                              : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                          }`}
                        >
                          <span
                            className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                              !currentStyle.motionExplainerBehindPresenter
                                ? 'bg-[#00f5d4] border-[#00f5d4] text-slate-950'
                                : 'bg-slate-900 border-slate-600'
                            }`}
                          >
                            {!currentStyle.motionExplainerBehindPresenter && (
                              <Check className="w-3 h-3 stroke-[3]" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <span className="text-xs font-bold block">
                              Foreground (In Front of Presenter)
                            </span>
                            <span className="text-[10px] text-slate-300 block mt-0.5">
                              Motion graphics appear clearly in front of the speaker
                            </span>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onStyleChange({
                              ...currentStyle,
                              motionExplainerBehindPresenter: true,
                            })
                          }
                          className={`p-3 rounded-xl border text-left flex items-start gap-2.5 transition-all cursor-pointer ${
                            Boolean(currentStyle.motionExplainerBehindPresenter)
                              ? 'border-emerald-400 bg-emerald-500/15 text-white ring-1 ring-emerald-400/40'
                              : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                          }`}
                        >
                          <span
                            className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                              Boolean(currentStyle.motionExplainerBehindPresenter)
                                ? 'bg-emerald-400 border-emerald-400 text-slate-950'
                                : 'bg-slate-900 border-slate-600'
                            }`}
                          >
                            {Boolean(currentStyle.motionExplainerBehindPresenter) && (
                              <Check className="w-3 h-3 stroke-[3]" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <span className="text-xs font-bold block">
                              Background (Behind Presenter)
                            </span>
                            <span className="text-[10px] text-slate-300 block mt-0.5">
                              Presenter stands cleanly in front of the graphics canvas
                            </span>
                          </div>
                        </button>
                      </div>
                    </div>
                    )}

                    {/* Studio Background Mode & All 8 Presets */}
                    <div className="pt-3 border-t border-slate-800/80 space-y-3">
                      <span className="text-xs font-semibold text-slate-200 block">
                        Studio Background Replacement
                      </span>
                      <div className="grid grid-cols-3 gap-2">
                        {([
                          { id: 'gradient' as GreenScreenBgType, label: 'Studio Gradient' },
                          { id: 'solid' as GreenScreenBgType, label: 'Solid Color' },
                          { id: 'image' as GreenScreenBgType, label: 'Custom Image' },
                        ]).map((bgOpt) => {
                          const active = (currentStyle.greenScreenBgType || 'gradient') === bgOpt.id;
                          return (
                            <button
                              key={`me-bg-${bgOpt.id}`}
                              type="button"
                              onClick={() =>
                                onStyleChange({ ...currentStyle, greenScreenBgType: bgOpt.id })
                              }
                              className={`py-1.5 px-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                                active
                                  ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                                  : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {bgOpt.label}
                            </button>
                          );
                        })}
                      </div>

                      {(currentStyle.greenScreenBgType || 'gradient') !== 'image' ? (
                        <>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {GREEN_SCREEN_BG_PRESETS.map((preset) => {
                              const isSel =
                                (currentStyle.greenScreenBgType || 'gradient') === preset.type &&
                                (currentStyle.greenScreenBgColor || '#0f172a').toLowerCase() ===
                                  preset.color1.toLowerCase() &&
                                (currentStyle.greenScreenBgColor2 || '#1e1b4b').toLowerCase() ===
                                  preset.color2.toLowerCase();
                              return (
                                <button
                                  key={`me-preset-${preset.id}`}
                                  type="button"
                                  onClick={() =>
                                    onStyleChange({
                                      ...currentStyle,
                                      greenScreenBgType: preset.type,
                                      greenScreenBgColor: preset.color1,
                                      greenScreenBgColor2: preset.color2,
                                    })
                                  }
                                  className={`p-2 rounded-lg border text-left flex items-center gap-2 transition-colors cursor-pointer ${
                                    isSel
                                      ? 'border-emerald-400 bg-emerald-500/10 text-white'
                                      : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
                                  }`}
                                >
                                  <span
                                    className="w-3.5 h-3.5 rounded shrink-0 border border-white/20"
                                    style={{
                                      background:
                                        preset.type === 'solid'
                                          ? preset.color1
                                          : `radial-gradient(circle, ${preset.color2}, ${preset.color1})`,
                                    }}
                                  />
                                  <span className="text-[11px] font-medium truncate">{preset.name}</span>
                                </button>
                              );
                            })}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                            <label className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-800 bg-slate-950 text-xs text-slate-300 cursor-pointer">
                              <span>Outer / Base Color</span>
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                                  {(currentStyle.greenScreenBgColor || '#0f172a').toUpperCase()}
                                </span>
                                <input
                                  type="color"
                                  value={currentStyle.greenScreenBgColor || '#0f172a'}
                                  onChange={(e) =>
                                    onStyleChange({ ...currentStyle, greenScreenBgColor: e.target.value })
                                  }
                                  className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer p-0"
                                />
                              </div>
                            </label>

                            {(currentStyle.greenScreenBgType || 'gradient') === 'gradient' && (
                              <label className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-800 bg-slate-950 text-xs text-slate-300 cursor-pointer">
                                <span>Center Spotlight</span>
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                                    {(currentStyle.greenScreenBgColor2 || '#1e1b4b').toUpperCase()}
                                  </span>
                                  <input
                                    type="color"
                                    value={currentStyle.greenScreenBgColor2 || '#1e1b4b'}
                                    onChange={(e) =>
                                      onStyleChange({
                                        ...currentStyle,
                                        greenScreenBgColor2: e.target.value,
                                      })
                                    }
                                    className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer p-0"
                                  />
                                </div>
                              </label>
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="p-3 rounded-lg border border-slate-800 bg-slate-950/80 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              {currentStyle.greenScreenBgImage ? (
                                <div className="w-12 h-12 rounded-lg overflow-hidden border border-slate-700 shrink-0 bg-slate-900">
                                  <img
                                    src={currentStyle.greenScreenBgImage}
                                    alt="Custom studio backdrop"
                                    className="w-full h-full object-cover"
                                    style={{
                                      filter:
                                        (currentStyle.greenScreenBgBlur ?? 0) > 0
                                          ? `blur(${Math.max(0.5, ((currentStyle.greenScreenBgBlur ?? 0) / 100) * 6).toFixed(1)}px)`
                                          : undefined,
                                      transform:
                                        (currentStyle.greenScreenBgBlur ?? 0) > 0 ? 'scale(1.08)' : undefined,
                                    }}
                                  />
                                </div>
                              ) : (
                                <div className="w-12 h-12 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-500 shrink-0">
                                  <Upload className="w-4 h-4" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-white truncate">
                                  {currentStyle.greenScreenBgImage ? 'Custom Background Ready' : 'Upload Studio Image'}
                                </p>
                                <p className="text-[11px] font-mono text-cyan-300">
                                  {canvasBgSpec.specText}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <label className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer inline-flex items-center gap-1 shrink-0">
                                <Upload className="w-3.5 h-3.5" />
                                <span>{currentStyle.greenScreenBgImage ? 'Change' : 'Upload Image'}</span>
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  className="hidden"
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (!file) return;
                                    const reader = new FileReader();
                                    reader.onload = () => {
                                      if (typeof reader.result !== 'string') return;
                                      const rawResult = reader.result;
                                      const isStandard =
                                        /^image\/(png|jpeg|jpg|webp)$/i.test(file.type || '') ||
                                        /\.(png|jpe?g|webp)$/i.test(file.name || '');
                                      if (isStandard) {
                                        onStyleChange({
                                          ...currentStyle,
                                          greenScreenBgType: 'image',
                                          greenScreenBgImage: rawResult,
                                        });
                                        return;
                                      }
                                      const img = new Image();
                                      img.onload = () => {
                                        const c = document.createElement('canvas');
                                        c.width = img.width;
                                        c.height = img.height;
                                        const ctx = c.getContext('2d');
                                        if (!ctx) return;
                                        ctx.drawImage(img, 0, 0, img.width, img.height);
                                        const dataUrl = c.toDataURL('image/png');
                                        c.width = 1;
                                        c.height = 1;
                                        onStyleChange({
                                          ...currentStyle,
                                          greenScreenBgType: 'image',
                                          greenScreenBgImage: dataUrl,
                                        });
                                      };
                                      img.src = rawResult;
                                    };
                                    reader.readAsDataURL(file);
                                    e.target.value = '';
                                  }}
                                />
                              </label>
                              {currentStyle.greenScreenBgImage && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onStyleChange({
                                      ...currentStyle,
                                      greenScreenBgImage: undefined,
                                      greenScreenBgType: 'gradient',
                                      greenScreenBgBlur: 0,
                                    })
                                  }
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                          </div>

                          {currentStyle.greenScreenBgImage && (
                            <div className="pt-2.5 border-t border-slate-800/80 space-y-1.5">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="text-slate-300 font-medium">
                                  Background Blur
                                </span>
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-emerald-300 tabular-nums font-semibold">
                                    {Math.max(0, Math.min(100, Math.round(currentStyle.greenScreenBgBlur ?? 0)))}%
                                  </span>
                                  {(currentStyle.greenScreenBgBlur ?? 0) > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onStyleChange({
                                          ...currentStyle,
                                          greenScreenBgBlur: 0,
                                        })
                                      }
                                      className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 cursor-pointer"
                                    >
                                      Reset
                                    </button>
                                  )}
                                </div>
                              </div>
                              <input
                                type="range"
                                min={0}
                                max={100}
                                step={1}
                                value={Math.max(0, Math.min(100, Math.round(currentStyle.greenScreenBgBlur ?? 0)))}
                                onChange={(e) =>
                                  onStyleChange({
                                    ...currentStyle,
                                    greenScreenBgBlur: Number(e.target.value),
                                  })
                                }
                                style={{
                                  background: `linear-gradient(to right, #10b981 0%, #06b6d4 ${Math.max(0, Math.min(100, Math.round(currentStyle.greenScreenBgBlur ?? 0)))}%, #1e293b ${Math.max(0, Math.min(100, Math.round(currentStyle.greenScreenBgBlur ?? 0)))}%, #1e293b 100%)`,
                                }}
                                className="w-full h-2 rounded-full appearance-none accent-emerald-400 cursor-pointer"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>



                    {/* Chroma Key Precision */}
                    <div className="pt-3 border-t border-slate-800/80 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-300">Chroma Key Color</span>
                        <div className="flex items-center gap-1.5">
                          {([
                            { id: 'auto' as GreenScreenKeyMode, label: 'Auto Green' },
                            { id: 'green' as GreenScreenKeyMode, label: 'Pure #00FF00' },
                            { id: 'blue' as GreenScreenKeyMode, label: 'Blue Screen' },
                          ]).map((km) => (
                            <button
                              key={`me-km-${km.id}`}
                              type="button"
                              onClick={() =>
                                onStyleChange({ ...currentStyle, greenScreenKeyColor: km.id })
                              }
                              className={`px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                                (currentStyle.greenScreenKeyColor || 'auto') === km.id
                                  ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                                  : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {km.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                            <span>Key Sensitivity</span>
                            <span className="font-mono text-emerald-300 tabular-nums">
                              {Math.round((currentStyle.greenScreenSimilarity ?? 0.08) * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.02}
                            max={0.42}
                            step={0.01}
                            value={currentStyle.greenScreenSimilarity ?? 0.08}
                            onChange={(e) =>
                              onStyleChange({
                                ...currentStyle,
                                greenScreenSimilarity: Number(e.target.value),
                              })
                            }
                            className="w-full accent-emerald-400 cursor-pointer"
                          />
                        </div>
                        <div>
                          <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                            <span>Edge Smoothness</span>
                            <span className="font-mono text-emerald-300 tabular-nums">
                              {Math.round((currentStyle.greenScreenBlend ?? 0.08) * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.02}
                            max={0.20}
                            step={0.01}
                            value={currentStyle.greenScreenBlend ?? 0.08}
                            onChange={(e) =>
                              onStyleChange({
                                ...currentStyle,
                                greenScreenBlend: Number(e.target.value),
                              })
                            }
                            className="w-full accent-emerald-400 cursor-pointer"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Foreground Presenter Resize, Move Left/Right, Move Up/Down & Reset */}
                    <div className="pt-3 border-t border-slate-800/80 space-y-3">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div>
                          <span className="text-xs font-semibold text-slate-200 block">
                            Presenter Video Position &amp; Resize
                          </span>
                          <span className="text-[11px] text-slate-400">
                            Drag backdrop or adjust Presenter size, left/right, and up/down placement
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onStyleChange({
                              ...currentStyle,
                              greenScreenSimilarity: 0.08,
                              greenScreenBlend: 0.08,
                              greenScreenScale: 1.0,
                              greenScreenOffsetX: 0,
                              greenScreenOffsetY: 0,
                              greenScreenKeyColor: 'auto',
                            })
                          }
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[11px] font-semibold cursor-pointer transition-colors"
                          title="Reset presenter position and size"
                        >
                          Reset All Defaults
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="bg-slate-950/40 p-2.5 rounded-lg border border-slate-800/60">
                          <div className="flex justify-between items-center text-[11px] text-slate-300 mb-1.5">
                            <span className="font-medium">Presenter Size</span>
                            <span className="font-mono text-cyan-300 tabular-nums font-semibold">
                              {Math.round((currentStyle.greenScreenScale ?? 1.0) * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.35}
                            max={2.2}
                            step={0.02}
                            value={currentStyle.greenScreenScale ?? 1.0}
                            onChange={(e) =>
                              applyStylePatch({
                                greenScreenScale: Number(e.target.value),
                              })
                            }
                            className="w-full accent-cyan-400 cursor-pointer"
                          />
                          <div className="flex justify-between items-center mt-1 text-[10px] text-slate-500">
                            <button
                              type="button"
                              onClick={() =>
                                applyStylePatch({
                                  greenScreenScale: Math.max(
                                    0.35,
                                    Number(((currentStyle.greenScreenScale ?? 1.0) - 0.1).toFixed(2))
                                  ),
                                })
                              }
                              className="hover:text-slate-300 px-1 py-0.5 cursor-pointer"
                            >
                              -10%
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                applyStylePatch({ greenScreenScale: 1.0 })
                              }
                              className="hover:text-cyan-400 font-mono cursor-pointer"
                            >
                              100%
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                applyStylePatch({
                                  greenScreenScale: Math.min(
                                    2.2,
                                    Number(((currentStyle.greenScreenScale ?? 1.0) + 0.1).toFixed(2))
                                  ),
                                })
                              }
                              className="hover:text-slate-300 px-1 py-0.5 cursor-pointer"
                            >
                              +10%
                            </button>
                          </div>
                        </div>

                        <div className="bg-slate-950/40 p-2.5 rounded-lg border border-slate-800/60">
                          <div className="flex justify-between items-center text-[11px] text-slate-300 mb-1.5">
                            <span className="font-medium">Move Left / Right</span>
                            <span className="font-mono text-cyan-300 tabular-nums font-semibold">
                              {Math.round(currentStyle.greenScreenOffsetX ?? 0)}px
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-800}
                            max={800}
                            step={5}
                            value={currentStyle.greenScreenOffsetX ?? 0}
                            onChange={(e) =>
                              applyStylePatch({
                                greenScreenOffsetX: Number(e.target.value),
                              })
                            }
                            className="w-full accent-cyan-400 cursor-pointer"
                          />
                          <div className="flex justify-between items-center mt-1 text-[10px] text-slate-500">
                            <button
                              type="button"
                              onClick={() =>
                                applyStylePatch({
                                  greenScreenOffsetX: Math.max(
                                    -800,
                                    (currentStyle.greenScreenOffsetX ?? 0) - 40
                                  ),
                                })
                              }
                              className="hover:text-slate-300 px-1 py-0.5 cursor-pointer"
                            >
                              ◀ Left
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                applyStylePatch({ greenScreenOffsetX: 0 })
                              }
                              className="hover:text-cyan-400 font-mono cursor-pointer"
                            >
                              Center
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                applyStylePatch({
                                  greenScreenOffsetX: Math.min(
                                    800,
                                    (currentStyle.greenScreenOffsetX ?? 0) + 40
                                  ),
                                })
                              }
                              className="hover:text-slate-300 px-1 py-0.5 cursor-pointer"
                            >
                              Right ▶
                            </button>
                          </div>
                        </div>

                        <div className="bg-slate-950/40 p-2.5 rounded-lg border border-slate-800/60">
                          <div className="flex justify-between items-center text-[11px] text-slate-300 mb-1.5">
                            <span className="font-medium">Move Up / Down</span>
                            <span className="font-mono text-cyan-300 tabular-nums font-semibold">
                              {Math.round(currentStyle.greenScreenOffsetY ?? 0)}px
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-600}
                            max={600}
                            step={5}
                            value={currentStyle.greenScreenOffsetY ?? 0}
                            onChange={(e) =>
                              applyStylePatch({
                                greenScreenOffsetY: Number(e.target.value),
                              })
                            }
                            className="w-full accent-cyan-400 cursor-pointer"
                          />
                          <div className="flex justify-between items-center mt-1 text-[10px] text-slate-500">
                            <button
                              type="button"
                              onClick={() =>
                                applyStylePatch({
                                  greenScreenOffsetY: Math.max(
                                    -600,
                                    (currentStyle.greenScreenOffsetY ?? 0) - 30
                                  ),
                                })
                              }
                              className="hover:text-slate-300 px-1 py-0.5 cursor-pointer"
                            >
                              ▲ Up
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                applyStylePatch({ greenScreenOffsetY: 0 })
                              }
                              className="hover:text-cyan-400 font-mono cursor-pointer"
                            >
                              Bottom
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                applyStylePatch({
                                  greenScreenOffsetY: Math.min(
                                    600,
                                    (currentStyle.greenScreenOffsetY ?? 0) + 30
                                  ),
                                })
                              }
                              className="hover:text-slate-300 px-1 py-0.5 cursor-pointer"
                            >
                              Down ▼
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>



              {/* 5. Visual Scenes, Brand Custom PNG Uploads & 96-Icon Swapper */}
              <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/75 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[#00f5d4]" />
                    <span>
                      Visual Scenes &amp; Icon Slots ({EXPLAINER_ICON_CATALOG.length} Built-in SVG &amp; PNG Icons)
                    </span>
                  </span>
                  <span className="text-[10px] text-slate-400">
                    Upload custom PNG logos or swap any SVG/PNG icon
                  </span>
                </div>

                {!currentStyle.motionExplainerPlan ||
                currentStyle.motionExplainerPlan.scenes.length === 0 ? (
                  <div className="p-4 rounded-lg bg-slate-950/70 border border-slate-800 text-center space-y-2.5">
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Configure your desired options above, pick <strong>Explainer</strong> (Gemini · 3.00 Credits) or <strong>Motion Graphics</strong> (Claude · Cost + 30%), then click Generate.
                    </p>
                    <div className="inline-flex items-center justify-center gap-2 flex-wrap">
                      {renderEngineCheckboxes()}
                      <button
                        type="button"
                        disabled={explainerAnalyzing}
                        onClick={() => onRequestExplainerPlan?.(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#00f5d4] hover:brightness-110 disabled:opacity-50 text-slate-950 text-xs font-bold transition-all cursor-pointer"
                      >
                        <RotateCw className={`w-3.5 h-3.5 ${explainerAnalyzing ? 'animate-spin' : ''}`} />
                        <span>
                          {explainerAnalyzing
                            ? 'Building...'
                            : `Generate ${isClaudeMotionEngine ? 'Motion Graphics' : 'Explainer'} (${explainerBtnCreditText})`}
                        </span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {allExplainerSlotsMeta.length > 0 && (
                      <div className="p-3 rounded-xl border border-cyan-500/35 bg-gradient-to-r from-slate-950 via-cyan-950/20 to-slate-950 space-y-2.5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                                <Sparkles className="w-3.5 h-3.5 text-[#00f5d4]" />
                                <span>AI Auto Generate (GPT Image 1 Mini)</span>
                              </span>
                              <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/35 text-[10px] font-mono font-bold text-cyan-200">
                                Selected: {selectedAutoGenRequests.length} / {allExplainerSlotsMeta.length}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-300">
                              Check <strong>Auto Generate</strong> on the slots below (or upload manually).{' '}
                              <span className="font-mono text-[#00f5d4] font-semibold">
                                {explainerAssetRate.toFixed(2)} Credit / icon or image
                              </span>
                              {selectedAutoGenRequests.length > 0 && (
                                <span className="text-amber-300 font-mono font-bold">
                                  {' '}
                                  • Total: {selectedAutoGenCost.toFixed(2)} Credits
                                </span>
                              )}
                            </p>
                          </div>

                          <div className="flex items-center justify-end gap-1.5 flex-wrap shrink-0 self-end sm:self-center ml-auto">
                            <button
                              type="button"
                              disabled={explainerAssetGenerating || missingExplainerSlotKeys.length === 0}
                              onClick={() => {
                                const next: Record<string, boolean> = {};
                                for (const k of missingExplainerSlotKeys) next[k] = true;
                                setSelectedAutoGenKeys(next);
                              }}
                              className="px-2 py-1 rounded text-[10px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 disabled:opacity-40 cursor-pointer"
                            >
                              Select Missing ({missingExplainerSlotKeys.length})
                            </button>
                            <button
                              type="button"
                              disabled={explainerAssetGenerating || allExplainerSlotsMeta.length === 0}
                              onClick={() => {
                                const next: Record<string, boolean> = {};
                                for (const m of allExplainerSlotsMeta) next[m.key] = true;
                                setSelectedAutoGenKeys(next);
                              }}
                              className="px-2 py-1 rounded text-[10px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 disabled:opacity-40 cursor-pointer"
                            >
                              Select All
                            </button>
                            {selectedAutoGenRequests.length > 0 && (
                              <button
                                type="button"
                                disabled={explainerAssetGenerating}
                                onClick={() => setSelectedAutoGenKeys({})}
                                className="px-2 py-1 rounded text-[10px] font-semibold bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-700 disabled:opacity-40 cursor-pointer"
                              >
                                Clear
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={
                                explainerAssetGenerating ||
                                selectedAutoGenRequests.length === 0 ||
                                !onGenerateExplainerAssets
                              }
                              onClick={() => void handleTriggerBatchAutoGenerate()}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00f5d4] hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 text-xs font-extrabold shadow-sm transition-all cursor-pointer"
                            >
                              {explainerAssetGenerating ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>
                                    Generating {explainerAssetProgress.done}/{explainerAssetProgress.total}...
                                  </span>
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-3.5 h-3.5" />
                                  <span>
                                    Generate All Icons &amp; Images ({selectedAutoGenCost.toFixed(2)} Credits)
                                  </span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        {explainerAssetError && (
                          <div className="px-2.5 py-2 rounded-lg bg-amber-500/10 border border-amber-500/35 text-amber-200 text-[11px] flex items-center justify-between gap-2 flex-wrap">
                            <span>{explainerAssetError}</span>
                            {/credit/i.test(explainerAssetError) && onOpenAddCredits && (
                              <button
                                type="button"
                                onClick={onOpenAddCredits}
                                className="px-2 py-0.5 rounded bg-[#00f5d4]/20 hover:bg-[#00f5d4]/30 text-[#00f5d4] font-semibold text-[10px] cursor-pointer"
                              >
                                Add Credits
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                    {currentStyle.motionExplainerPlan.scenes.map((scene, sIdx) => (
                      <div
                        key={scene.id || sIdx}
                        className="p-3 rounded-xl bg-slate-950/85 border border-slate-800 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="px-1.5 py-0.5 rounded bg-[#00f5d4]/15 text-[#00f5d4] font-mono text-[10px] font-bold shrink-0">
                              S{sIdx + 1}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase shrink-0 border ${
                                scene.sceneKind === 'kinetic_caption'
                                  ? 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/40'
                                  : 'bg-cyan-500/15 text-cyan-200 border-cyan-400/35'
                              }`}
                            >
                              {scene.sceneKind === 'kinetic_caption' ? 'BIG CAPTION' : 'EXPLAINER'}
                            </span>
                            <span className="text-xs font-bold text-white truncate">
                              {scene.title}
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0 tabular-nums">
                            {scene.start.toFixed(1)}s–{scene.end.toFixed(1)}s · {scene.template.replace('_', ' ')}
                          </span>
                        </div>

                        {/* Per-Scene Mode, Presenter Animation, Shot Framing, Caption Motion & Color Controls */}
                        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-800/70">
                          <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300">
                            <span className="text-slate-400 font-mono">Scene:</span>
                            <select
                              value={scene.sceneKind || 'explainer'}
                              onChange={(e) =>
                                updateExplainerScene(sIdx, {
                                  sceneKind: e.target.value as MotionExplainerSceneKind,
                                })
                              }
                              className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-fuchsia-200 font-semibold focus:outline-none focus:border-fuchsia-400"
                            >
                              <option value="explainer">Explainer Diagram</option>
                              <option value="kinetic_caption">Solo + Big Caption</option>
                            </select>
                          </label>

                          {scene.sceneKind !== 'kinetic_caption' && (
                            <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300">
                              <span className="text-slate-400 font-mono">Tpl:</span>
                              <select
                                value={scene.template || 'numbered_list'}
                                onChange={(e) =>
                                  updateExplainerScene(sIdx, {
                                    template: e.target.value as MotionExplainerTemplate,
                                  })
                                }
                                className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-cyan-200 font-semibold focus:outline-none focus:border-[#00f5d4]"
                              >
                                <option value="image_showcase">Image Showcase (Large Photo)</option>
                                <option value="headline">Headline Hero</option>
                                <option value="numbered_list">Numbered List</option>
                                <option value="progressive_stepper">Progressive Stepper (1-2-3 Ladder)</option>
                                <option value="flowchart">Flowchart Sequence</option>
                                <option value="mind_map">Mind Map (Branching Web)</option>
                                <option value="pyramid">Pyramid (Hierarchy Levels)</option>
                                <option value="funnel">Funnel (Pipeline Filter)</option>
                                <option value="cycle_loop">Cycle Loop (Revolving Process)</option>
                                <option value="versus_battle">Versus Battle (Duel VS)</option>
                                <option value="comparison">Comparison (Side-by-Side)</option>
                                <option value="before_after">Before / After</option>
                                <option value="matrix_2x2">Matrix 2x2 Grid</option>
                                <option value="hub_spoke">Hub &amp; Spoke</option>
                                <option value="formula">Formula Equation</option>
                                <option value="stat_highlight">Stat Bar</option>
                                <option value="donut_gauge">Donut Gauge</option>
                                <option value="progress_meter">Progress Meter (Growth Bar)</option>
                                <option value="quote_card">Quote Card (Editorial Insight)</option>
                                <option value="qa_callout">Q&amp;A Callout</option>
                                <option value="timeline">Timeline</option>
                              </select>
                            </label>
                          )}

                          <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300">
                            <span className="text-slate-400 font-mono">Presenter:</span>
                            <select
                              disabled={Boolean(explainerDirector.lockStaticPresenter)}
                              value={
                                explainerDirector.lockStaticPresenter
                                  ? 'none'
                                  : currentStyle.useGreenScreen &&
                                    (scene.presenterAnim === 'zoom_in' || !scene.presenterAnim)
                                  ? 'pop_up'
                                  : scene.presenterAnim || 'zoom_in'
                              }
                              onChange={(e) =>
                                updateExplainerScene(sIdx, {
                                  presenterAnim: e.target.value as MotionExplainerPresenterAnim,
                                })
                              }
                              className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-emerald-300 font-semibold focus:outline-none focus:border-emerald-400 disabled:opacity-50"
                            >
                              {!currentStyle.useGreenScreen && (
                                <option value="zoom_in">Zoom In</option>
                              )}
                              <option value="zoom_out">Zoom Out</option>
                              <option value="fade_in">Fade In</option>
                              <option value="fade_out">Fade Out</option>
                              <option value="fade_in_out">Fade In &amp; Out</option>
                              <option value="slide_left">Slide Left</option>
                              <option value="slide_right">Slide Right</option>
                              <option value="slide_up">Slide Up</option>
                              <option value="pop_up">Pop Up</option>
                              <option value="elastic_pop">Elastic Pop</option>
                              <option value="breathe_float">Breathe Float</option>
                              <option value="none">None</option>
                            </select>
                          </label>

                          {scene.sceneKind === 'kinetic_caption' && (
                            <>
                              <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300">
                                <span className="text-slate-400 font-mono">Cap Zone:</span>
                                <select
                                  value={scene.captionZone || 'center'}
                                  onChange={(e) =>
                                    updateExplainerScene(sIdx, {
                                      captionZone: e.target.value as NonNullable<typeof scene.captionZone>,
                                    })
                                  }
                                  className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-sky-200 font-semibold focus:outline-none focus:border-sky-400"
                                >
                                  <option value="center">Center Screen</option>
                                  <option value="upper_mid">Upper Mid</option>
                                  <option value="lower_mid">Lower Mid</option>
                                  <option value="top_safe">Top Safe</option>
                                  <option value="bottom_safe">Bottom Safe</option>
                                </select>
                              </label>

                              <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300">
                                <span className="text-slate-400 font-mono">Cap In:</span>
                                <select
                                  value={scene.captionInAnim || 'pop_bounce'}
                                  onChange={(e) =>
                                    updateExplainerScene(sIdx, {
                                      captionInAnim: e.target.value as MotionExplainerCaptionInAnim,
                                    })
                                  }
                                  className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-amber-200 font-semibold focus:outline-none focus:border-amber-400"
                                >
                                  <option value="pop_bounce">Pop Bounce</option>
                                  <option value="elastic_drop">Elastic Drop</option>
                                  <option value="zoom_in">Zoom In</option>
                                  <option value="slide_up">Slide Up</option>
                                  <option value="slide_left">Slide Left</option>
                                  <option value="slide_right">Slide Right</option>
                                  <option value="blur_focus">Blur Focus</option>
                                  <option value="fade">Fade</option>
                                </select>
                              </label>

                              <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300">
                                <span className="text-slate-400 font-mono">Cap Out:</span>
                                <select
                                  value={scene.captionOutAnim || 'fade'}
                                  onChange={(e) =>
                                    updateExplainerScene(sIdx, {
                                      captionOutAnim: e.target.value as MotionExplainerCaptionOutAnim,
                                    })
                                  }
                                  className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-rose-200 font-semibold focus:outline-none focus:border-rose-400"
                                >
                                  <option value="fade">Fade Out</option>
                                  <option value="zoom_out">Zoom Out</option>
                                  <option value="pop_out">Pop Out</option>
                                  <option value="slide_down">Slide Down</option>
                                  <option value="slide_up">Slide Up</option>
                                  <option value="slide_left">Slide Left</option>
                                  <option value="slide_right">Slide Right</option>
                                  <option value="blur_out">Blur Out</option>
                                </select>
                              </label>
                            </>
                          )}

                          {explainerDirector.enabled && !explainerDirector.lockStaticPresenter && (
                            <>
                              <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300">
                                <span className="text-slate-400 font-mono">Shot:</span>
                                <select
                                  value={
                                    currentStyle.useGreenScreen &&
                                    scene.shotMode === 'presenter_closeup'
                                      ? 'presenter_half'
                                      : scene.shotMode || 'presenter_full'
                                  }
                                  onChange={(e) =>
                                    updateExplainerScene(sIdx, {
                                      shotMode: e.target.value as MotionExplainerShotMode,
                                    })
                                  }
                                  className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-[#00f5d4] font-semibold focus:outline-none focus:border-[#00f5d4]"
                                >
                                  <option value="presenter_full">Full Shot</option>
                                  <option value="presenter_half">
                                    {currentStyle.useGreenScreen ? 'Split View' : 'Half Shot'}
                                  </option>
                                  {!currentStyle.useGreenScreen && (
                                    <option value="presenter_closeup">Close Zoom</option>
                                  )}
                                  <option value="presenter_pip">
                                    {currentStyle.useGreenScreen
                                      ? 'Cutout Position'
                                      : 'Headshot PiP'}
                                  </option>
                                  <option value="fullscreen_graphics">Full Screen</option>
                                </select>
                              </label>

                              {(scene.shotMode || 'presenter_full') === 'presenter_pip' && (
                                <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300">
                                  <span className="text-slate-400 font-mono">Pos:</span>
                                  <select
                                    value={
                                      scene.pipCorner ||
                                      (aspectType === '16:9' ? 'bottom_right' : 'top_center')
                                    }
                                    onChange={(e) =>
                                      updateExplainerScene(sIdx, {
                                        pipCorner: e.target.value as MotionExplainerPipCorner,
                                      })
                                    }
                                    className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-cyan-200 font-semibold focus:outline-none focus:border-[#00f5d4]"
                                  >
                                    <option value="top_center">Top Center</option>
                                    <option value="top_left">Top Left</option>
                                    <option value="top_right">Top Right</option>
                                    <option value="middle_left">Left Side</option>
                                    <option value="middle_right">Right Side</option>
                                    <option value="bottom_center">Bottom Center</option>
                                    <option value="bottom_left">Bottom Left</option>
                                    <option value="bottom_right">Bottom Right</option>
                                  </select>
                                </label>
                              )}

                              <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300">
                                <span className="text-slate-400 font-mono">Color:</span>
                                <select
                                  value={
                                    scene.paletteId ||
                                    MOTION_EXPLAINER_DYNAMIC_PALETTES[
                                      sIdx % MOTION_EXPLAINER_DYNAMIC_PALETTES.length
                                    ].id
                                  }
                                  onChange={(e) =>
                                    updateExplainerScene(sIdx, { paletteId: e.target.value })
                                  }
                                  className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-amber-200 font-semibold focus:outline-none focus:border-[#00f5d4]"
                                >
                                  {MOTION_EXPLAINER_DYNAMIC_PALETTES.map((pal) => (
                                    <option key={pal.id} value={pal.id}>
                                      {pal.label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </>
                          )}

                          <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300">
                            <span className="text-slate-400 font-mono">Anim:</span>
                            <select
                              value={scene.enterAnim || 'kinetic_pop'}
                              onChange={(e) =>
                                updateExplainerScene(sIdx, {
                                  enterAnim: e.target.value as NonNullable<typeof scene.enterAnim>,
                                })
                              }
                              className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-emerald-200 font-semibold focus:outline-none focus:border-[#00f5d4]"
                            >
                              <option value="kinetic_pop">Kinetic Pop</option>
                              <option value="elastic_bounce">Elastic Bounce</option>
                              <option value="slide_up">Slide Up</option>
                              <option value="slide_left">Slide Left</option>
                              <option value="draw_sweep">Draw Sweep</option>
                              <option value="type_reveal">Type Reveal</option>
                              <option value="zoom_blur">Zoom Blur</option>
                              <option value="split_unfold">Split Unfold</option>
                            </select>
                          </label>

                          <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300">
                            <span className="text-slate-400 font-mono">Font:</span>
                            <select
                              value={scene.fontFamily || currentStyle.fontFamily}
                              onChange={(e) =>
                                updateExplainerScene(sIdx, {
                                  fontFamily: e.target.value as BengaliFontKey,
                                })
                              }
                              className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-slate-200 font-semibold focus:outline-none focus:border-[#00f5d4]"
                            >
                              {BENGALI_FONTS.map((f) => (
                                <option key={f.key} value={f.key}>
                                  {f.name}
                                </option>
                              ))}
                            </select>
                          </label>

                          {explainerDirector.use3dLayouts && scene.sceneKind !== 'kinetic_caption' && (
                            <label className="inline-flex items-center gap-1.5 text-[10px] text-cyan-200 cursor-pointer select-none px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-cyan-400/60">
                              <input
                                type="checkbox"
                                checked={shouldSceneUse3dLayout(scene, explainerDirector)}
                                onChange={(e) =>
                                  updateExplainerScene(sIdx, {
                                    layout3d: e.target.checked,
                                    topHeadline3d: e.target.checked ? true : scene.topHeadline3d,
                                  })
                                }
                                className="w-3 h-3 accent-cyan-400 rounded cursor-pointer"
                              />
                              <span className="font-mono font-semibold">3D Layout</span>
                            </label>
                          )}
                        </div>

                        <div className="grid grid-cols-1 gap-2.5">
                          {scene.slots.map((slot, slIdx) => {
                            const hasCustom = Boolean(slot.customImageDataUrl);
                            const isLargeShowcase =
                              slot.recommendedMediaSize === 'large' ||
                              scene.template === 'image_showcase';
                            const previewImg =
                              slot.customImageDataUrl || getExplainerIconUrl(slot.iconId);
                            const promptKey = `${scene.id || sIdx}_${slot.id || slIdx}`;
                            const cachedMeta = explainerSlotMetaMap.get(promptKey);
                            const slotSpec =
                              cachedMeta?.slotSpec ||
                              computeExplainerSlotMediaSpec({
                                scene,
                                slotIndex: slIdx,
                                aspectRatio: aspectType,
                                box: currentStyle.motionExplainerBox,
                                director: currentStyle.motionExplainerDirector,
                                useGreenScreen: Boolean(currentStyle.useGreenScreen),
                                behindPresenter: Boolean(currentStyle.motionExplainerBehindPresenter),
                              });
                            const aiPromptText =
                              cachedMeta?.aiPromptText ||
                              buildExplainerSlotAiPrompt({
                                scene,
                                slot,
                                slotSpec,
                                sceneTranscript: '',
                                scriptText: explainerFullScriptText,
                                planSummary: currentStyle.motionExplainerPlan?.summary,
                              });
                            const isPromptCopied = copiedPromptKey === promptKey;
                            const isPromptExpanded = expandedPromptKey === promptKey;
                            const isAutoGenChecked = Boolean(selectedAutoGenKeys[promptKey]);
                            const isSlotGeneratingNow =
                              explainerAssetGenerating &&
                              explainerAssetProgress.activeKeys.includes(promptKey);
                            const isSlotRecentlyGenerated = Boolean(recentlyGeneratedKeys[promptKey]);

                            return (
                              <div
                                key={slot.id || slIdx}
                                className={`p-2.5 rounded-xl border flex flex-col gap-2.5 transition-all ${
                                  isSlotGeneratingNow
                                    ? 'border-[#00f5d4] bg-[#00f5d4]/10 ring-1 ring-[#00f5d4]/40'
                                    : isLargeShowcase && !hasCustom
                                    ? 'border-cyan-400/70 bg-cyan-950/25 ring-1 ring-cyan-400/40'
                                    : slot.needsCustomPng && !hasCustom
                                    ? 'border-amber-400/60 bg-amber-500/10'
                                    : 'border-slate-800 bg-slate-900/70'
                                }`}
                              >
                                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 w-full">
                                  <div className="flex items-center gap-3 min-w-0 w-full sm:w-auto">
                                    <div className="relative shrink-0">
                                      <img
                                        src={previewImg}
                                        alt={slot.label}
                                        className={`${
                                          isLargeShowcase ? 'w-14 h-14' : 'w-10 h-10'
                                        } rounded-lg object-contain bg-slate-950/90 border ${
                                          isLargeShowcase ? 'border-cyan-400/60' : 'border-slate-800'
                                        } p-1 shrink-0`}
                                      />
                                      {isLargeShowcase && (
                                        <span className="absolute -top-1.5 -right-1.5 px-1 py-0.2 rounded bg-cyan-400 text-slate-950 text-[8px] font-bold font-mono uppercase tracking-wider">
                                          Big
                                        </span>
                                      )}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-[12px] font-bold text-white block truncate">
                                          {slot.label}
                                        </span>
                                        {isLargeShowcase ? (
                                          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold bg-cyan-400/20 text-cyan-200 border border-cyan-400/40">
                                            Large Photo
                                          </span>
                                        ) : null}
                                        {hasCustom ? (
                                          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">
                                            {isSlotRecentlyGenerated ? 'AI Generated' : 'Custom Ready'}
                                          </span>
                                        ) : null}
                                        {isSlotGeneratingNow ? (
                                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold bg-[#00f5d4]/20 text-[#00f5d4] border border-[#00f5d4]/40">
                                            <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                            <span>Generating...</span>
                                          </span>
                                        ) : null}
                                      </div>
                                      <p className="text-[10px] font-mono text-cyan-300 mt-0.5">
                                        {slotSpec.specText}
                                      </p>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 flex-wrap justify-end shrink-0 self-end sm:self-center ml-auto">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateExplainerSlot(sIdx, slIdx, {
                                          recommendedMediaSize: isLargeShowcase ? 'icon' : 'large',
                                          needsCustomPng: true,
                                        })
                                      }
                                      title="Toggle between Large Photo showcase and standard icon size"
                                      className={`px-2 py-1 rounded text-[10px] font-semibold border cursor-pointer transition-colors ${
                                        isLargeShowcase
                                          ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400/50'
                                          : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200'
                                      }`}
                                    >
                                      {isLargeShowcase ? 'Size: Large' : 'Size: Icon'}
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateExplainerSlot(sIdx, slIdx, {
                                          isImportant: !slot.isImportant,
                                        })
                                      }
                                      title="Toggle emphasis pop for this point"
                                      className={`px-2 py-1 rounded text-[10px] font-semibold border cursor-pointer transition-colors ${
                                        slot.isImportant
                                          ? 'bg-amber-400/20 text-amber-300 border-amber-400/50'
                                          : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200'
                                      }`}
                                    >
                                      Pop
                                    </button>

                                    <label
                                      title={slotSpec.specText}
                                      className={`px-2.5 py-1 rounded text-[10px] font-bold border cursor-pointer inline-flex items-center gap-1 shadow-sm transition-all ${
                                        isLargeShowcase && !hasCustom
                                          ? 'bg-cyan-400 text-slate-950 border-cyan-300 hover:brightness-110 animate-pulse'
                                          : slot.needsCustomPng && !hasCustom
                                          ? 'bg-amber-400 text-slate-950 border-amber-300 hover:brightness-110'
                                          : 'bg-slate-800 text-slate-200 border-slate-700 hover:border-[#00f5d4]/50'
                                      }`}
                                    >
                                      <Upload className="w-3 h-3" />
                                      <span>{hasCustom ? 'Replace' : isLargeShowcase ? 'Upload Photo' : 'Upload PNG'}</span>
                                      <input
                                        type="file"
                                        accept="image/png,image/webp,image/jpeg,image/jpg"
                                        className="hidden"
                                        onChange={async (e) => {
                                          const file = e.target.files?.[0];
                                          if (!file) return;
                                          try {
                                            const compressed = await compressCustomSlotPng(
                                              file,
                                              1280
                                            );
                                            updateExplainerSlot(sIdx, slIdx, {
                                              customImageDataUrl: compressed.dataUrl,
                                              customImageWidth: compressed.width,
                                              customImageHeight: compressed.height,
                                              needsCustomPng: true,
                                              recommendedMediaSize: 'large',
                                            });
                                          } catch (err: any) {
                                            console.error('Custom image upload failed:', err);
                                            showBgBanner(
                                              err?.message || 'Could not load image. Please select a valid PNG, JPG, or WebP.',
                                              'warning'
                                            );
                                          }
                                          e.target.value = '';
                                        }}
                                      />
                                    </label>

                                    {hasCustom ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateExplainerSlot(sIdx, slIdx, {
                                            customImageDataUrl: undefined,
                                            customImageWidth: undefined,
                                            customImageHeight: undefined,
                                          })
                                        }
                                        title="Reset to built-in SVG icon"
                                        className="p-1 rounded bg-slate-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 border border-slate-700 cursor-pointer"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setIconSearchQuery('');
                                          setIconCategoryFilter('all');
                                          setIconPickerTarget({ sceneIdx: sIdx, slotIdx: slIdx });
                                        }}
                                        className="px-2 py-1 rounded bg-slate-800 hover:border-[#00f5d4]/50 text-[#00f5d4] text-[10px] font-semibold border border-slate-700 cursor-pointer"
                                      >
                                        Swap
                                      </button>
                                    )}

                                    <label
                                      title={`Include in Auto Generate batch (${explainerAssetRate.toFixed(2)} Credit)`}
                                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded text-[10px] font-bold border select-none transition-colors ${
                                        explainerAssetGenerating ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                                      } ${
                                        isAutoGenChecked
                                          ? 'bg-[#00f5d4]/15 text-[#00f5d4] border-[#00f5d4]/60'
                                          : 'bg-slate-800/90 text-slate-300 border-slate-700 hover:border-slate-500'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        disabled={explainerAssetGenerating}
                                        checked={isAutoGenChecked}
                                        onChange={(e) =>
                                          setSelectedAutoGenKeys((prev) => ({
                                            ...prev,
                                            [promptKey]: e.target.checked,
                                          }))
                                        }
                                        className="w-3 h-3 accent-[#00f5d4] rounded cursor-pointer"
                                      />
                                      <span>Auto Generate ({explainerAssetRate.toFixed(0)} Cr)</span>
                                    </label>
                                  </div>
                                </div>

                                <div className="w-full rounded-lg bg-slate-950/85 border border-slate-800/90 px-2.5 py-2 space-y-1.5">
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <span className="text-[10px] font-mono font-semibold text-cyan-300/90">
                                      AI Image/Icon Prompt (ChatGPT / Nano Banana • PNG)
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedPromptKey((cur) =>
                                            cur === promptKey ? null : promptKey
                                          )
                                        }
                                        className="px-1.5 py-0.5 rounded text-[9px] font-mono font-medium bg-slate-800/90 text-slate-300 hover:text-white border border-slate-700 cursor-pointer transition-colors"
                                      >
                                        {isPromptExpanded ? 'Collapse' : 'View Full'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleCopySlotPrompt(promptKey, aiPromptText)}
                                        title="Copy complete prompt for ChatGPT or Google Nano Banana"
                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer transition-colors ${
                                          isPromptCopied
                                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                                            : 'bg-cyan-500/15 text-cyan-200 border-cyan-400/40 hover:bg-cyan-500/25'
                                        }`}
                                      >
                                        {isPromptCopied ? (
                                          <>
                                            <Check className="w-3 h-3" />
                                            <span>Copied!</span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy className="w-3 h-3" />
                                            <span>Copy Prompt</span>
                                          </>
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                  <p
                                    className={`text-[10px] leading-relaxed text-slate-300 font-mono select-all ${
                                      isPromptExpanded ? 'whitespace-pre-line' : 'line-clamp-2'
                                    }`}
                                  >
                                    {aiPromptText}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                  </>
                )}
              </div>
            </div>
          ) : (isGreenScreenMode || isText3dMode) ? (
            /* DEDICATED 3D TEXT & GREEN SCREEN STUDIO CONTROLS */
            <div className="space-y-5">
              {/* 1. Custom Background Studio & 3D Text Position */}
              <div
                className={`p-4 rounded-xl border bg-slate-900/75 space-y-4 ${
                  isGreenScreenMode ? 'border-emerald-500/35' : 'border-[#00f5d4]/30'
                }`}
              >
                {isGreenScreenMode && (
                  <>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-1.5">
                    <Palette className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Custom Background Replacement</span>
                  </label>
                  <span className="text-[10px] font-mono text-emerald-300 tabular-nums">
                    $0 Chroma Key
                  </span>
                </div>

                {/* Background Mode Selector */}
                <div className="grid grid-cols-3 gap-2">
                  {([
                    { id: 'gradient' as GreenScreenBgType, label: 'Studio Gradient' },
                    { id: 'solid' as GreenScreenBgType, label: 'Solid Color' },
                    { id: 'image' as GreenScreenBgType, label: 'Custom Image' },
                  ]).map((bgOpt) => {
                    const active = (currentStyle.greenScreenBgType || 'gradient') === bgOpt.id;
                    return (
                      <button
                        key={bgOpt.id}
                        type="button"
                        onClick={() =>
                          onStyleChange({
                            ...currentStyle,
                            greenScreenBgType: bgOpt.id,
                          })
                        }
                        className={`py-2 px-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                            : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {bgOpt.label}
                      </button>
                    );
                  })}
                </div>

                {/* Background Presets */}
                {(currentStyle.greenScreenBgType || 'gradient') !== 'image' && (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {GREEN_SCREEN_BG_PRESETS.map((preset) => {
                        const isSel =
                          (currentStyle.greenScreenBgType || 'gradient') === preset.type &&
                          (currentStyle.greenScreenBgColor || '#0f172a').toLowerCase() ===
                            preset.color1.toLowerCase() &&
                          (currentStyle.greenScreenBgColor2 || '#1e1b4b').toLowerCase() ===
                            preset.color2.toLowerCase();
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              onStyleChange({
                                ...currentStyle,
                                greenScreenBgType: preset.type,
                                greenScreenBgColor: preset.color1,
                                greenScreenBgColor2: preset.color2,
                              })
                            }
                            className={`p-2 rounded-lg border text-left flex items-center gap-2 transition-colors cursor-pointer ${
                              isSel
                                ? 'border-emerald-400 bg-emerald-500/10 text-white'
                                : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            <span
                              className="w-4 h-4 rounded shrink-0 border border-white/20"
                              style={{
                                background:
                                  preset.type === 'solid'
                                    ? preset.color1
                                    : `radial-gradient(circle, ${preset.color2}, ${preset.color1})`,
                              }}
                            />
                            <span className="text-[11px] font-medium truncate">{preset.name}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-slate-800/80">
                      <label className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-800 bg-slate-950 text-xs text-slate-300 cursor-pointer">
                        <span>Outer / Base Color</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            {(currentStyle.greenScreenBgColor || '#0f172a').toUpperCase()}
                          </span>
                          <input
                            type="color"
                            value={currentStyle.greenScreenBgColor || '#0f172a'}
                            onChange={(e) =>
                              onStyleChange({ ...currentStyle, greenScreenBgColor: e.target.value })
                            }
                            className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer p-0"
                          />
                        </div>
                      </label>

                      {(currentStyle.greenScreenBgType || 'gradient') === 'gradient' && (
                        <label className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-800 bg-slate-950 text-xs text-slate-300 cursor-pointer">
                          <span>Center Spotlight</span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {(currentStyle.greenScreenBgColor2 || '#1e1b4b').toUpperCase()}
                            </span>
                            <input
                              type="color"
                              value={currentStyle.greenScreenBgColor2 || '#1e1b4b'}
                              onChange={(e) =>
                                onStyleChange({
                                  ...currentStyle,
                                  greenScreenBgColor2: e.target.value,
                                })
                              }
                              className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer p-0"
                            />
                          </div>
                        </label>
                      )}
                    </div>
                  </>
                )}

                {/* Custom Background Image Uploader */}
                {(currentStyle.greenScreenBgType || 'gradient') === 'image' && (
                  <div className="p-3 rounded-lg border border-slate-800 bg-slate-950/80 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {currentStyle.greenScreenBgImage ? (
                          <div className="w-12 h-12 rounded-lg overflow-hidden border border-slate-700 shrink-0 bg-slate-900">
                            <img
                              src={currentStyle.greenScreenBgImage}
                              alt="Custom studio backdrop"
                              className="w-full h-full object-cover"
                              style={{
                                filter:
                                  (currentStyle.greenScreenBgBlur ?? 0) > 0
                                    ? `blur(${Math.max(0.5, ((currentStyle.greenScreenBgBlur ?? 0) / 100) * 6).toFixed(1)}px)`
                                    : undefined,
                                transform:
                                  (currentStyle.greenScreenBgBlur ?? 0) > 0 ? 'scale(1.08)' : undefined,
                              }}
                            />
                          </div>
                        ) : (
                          <div className="w-12 h-12 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-500 shrink-0">
                            <Upload className="w-4 h-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">
                            {currentStyle.greenScreenBgImage ? 'Custom Background Ready' : 'Upload Studio Image'}
                          </p>
                          <p className="text-[11px] font-mono text-cyan-300">
                            {canvasBgSpec.specText}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <label className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5">
                          <Upload className="w-3.5 h-3.5" />
                          <span>{currentStyle.greenScreenBgImage ? 'Change' : 'Upload Image'}</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              const reader = new FileReader();
                              reader.onload = () => {
                                const rawResult = reader.result;
                                if (typeof rawResult !== 'string') return;
                                // Keep PNG, JPEG, WebP at 100% original resolution and pixel data without resizing or lossy re-compression
                                const isSupportedOriginal = /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(rawResult);
                                if (isSupportedOriginal) {
                                  onStyleChange({
                                    ...currentStyle,
                                    greenScreenBgType: 'image',
                                    greenScreenBgImage: rawResult,
                                  });
                                  return;
                                }
                                const img = new Image();
                                img.onload = () => {
                                  const cw = Math.max(16, img.width);
                                  const ch = Math.max(16, img.height);
                                  const c = document.createElement('canvas');
                                  c.width = cw;
                                  c.height = ch;
                                  const ctx = c.getContext('2d');
                                  if (!ctx) return;
                                  ctx.drawImage(img, 0, 0, cw, ch);
                                  const dataUrl = c.toDataURL('image/png');
                                  onStyleChange({
                                    ...currentStyle,
                                    greenScreenBgType: 'image',
                                    greenScreenBgImage: dataUrl,
                                  });
                                };
                                img.src = rawResult;
                              };
                              reader.readAsDataURL(file);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        {currentStyle.greenScreenBgImage && (
                          <button
                            type="button"
                            onClick={() =>
                              onStyleChange({
                                ...currentStyle,
                                greenScreenBgImage: undefined,
                                greenScreenBgType: 'gradient',
                                greenScreenBgBlur: 0,
                              })
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>

                    {currentStyle.greenScreenBgImage && (
                      <div className="pt-2.5 border-t border-slate-800/80 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-300 font-medium">
                            Background Blur
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-emerald-300 tabular-nums font-semibold">
                              {Math.max(0, Math.min(100, Math.round(currentStyle.greenScreenBgBlur ?? 0)))}%
                            </span>
                            {(currentStyle.greenScreenBgBlur ?? 0) > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  onStyleChange({
                                    ...currentStyle,
                                    greenScreenBgBlur: 0,
                                  })
                                }
                                className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 cursor-pointer"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={Math.max(0, Math.min(100, Math.round(currentStyle.greenScreenBgBlur ?? 0)))}
                          onChange={(e) =>
                            onStyleChange({
                              ...currentStyle,
                              greenScreenBgBlur: Number(e.target.value),
                            })
                          }
                          style={{
                            background: `linear-gradient(to right, #10b981 0%, #06b6d4 ${Math.max(0, Math.min(100, Math.round(currentStyle.greenScreenBgBlur ?? 0)))}%, #1e293b ${Math.max(0, Math.min(100, Math.round(currentStyle.greenScreenBgBlur ?? 0)))}%, #1e293b 100%)`,
                          }}
                          className="w-full h-2 rounded-full appearance-none accent-emerald-400 cursor-pointer"
                        />
                      </div>
                    )}
                  </div>
                )}

                  </>
                )}

                {/* Chroma Key Precision & Behind-Person Text Y Position */}
                <div className={isGreenScreenMode ? 'pt-3 border-t border-slate-800/80 space-y-3' : 'space-y-3'}>
                  {isGreenScreenMode && !currentStyle.isAudioSource && (
                  <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-300">Chroma Key Color</span>
                    <div className="flex items-center gap-1.5">
                      {([
                        { id: 'auto' as GreenScreenKeyMode, label: 'Auto Green' },
                        { id: 'green' as GreenScreenKeyMode, label: 'Pure #00FF00' },
                        { id: 'blue' as GreenScreenKeyMode, label: 'Blue Screen' },
                      ]).map((km) => (
                        <button
                          key={km.id}
                          type="button"
                          onClick={() =>
                            onStyleChange({ ...currentStyle, greenScreenKeyColor: km.id })
                          }
                          className={`px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                            (currentStyle.greenScreenKeyColor || 'auto') === km.id
                              ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                              : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {km.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                        <span>Key Sensitivity</span>
                        <span className="font-mono text-emerald-300 tabular-nums">
                          {Math.round((currentStyle.greenScreenSimilarity ?? 0.08) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.02}
                        max={0.42}
                        step={0.01}
                        value={currentStyle.greenScreenSimilarity ?? 0.08}
                        onChange={(e) =>
                          onStyleChange({
                            ...currentStyle,
                            greenScreenSimilarity: Number(e.target.value),
                          })
                        }
                        className="w-full accent-emerald-400 cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                        <span>Edge Smoothness</span>
                        <span className="font-mono text-emerald-300 tabular-nums">
                          {Math.round((currentStyle.greenScreenBlend ?? 0.08) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.02}
                        max={0.20}
                        step={0.01}
                        value={currentStyle.greenScreenBlend ?? 0.08}
                        onChange={(e) =>
                          onStyleChange({
                            ...currentStyle,
                            greenScreenBlend: Number(e.target.value),
                          })
                        }
                        className="w-full accent-emerald-400 cursor-pointer"
                      />
                    </div>
                  </div>
                  </>
                  )}

                  {/* 3D Text Position: Left / Right & Up / Down */}
                  <div className={isGreenScreenMode ? 'pt-3 border-t border-slate-800/80 space-y-3' : 'space-y-3'}>
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div>
                        <span className="text-xs font-semibold text-slate-200 block">
                          3D Text Position
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {isGreenScreenMode
                            ? 'Move the behind-subject 3D text left, right, up, or down'
                            : 'Move the 3D text left, right, up, or down over your video'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onStyleChange({
                            ...currentStyle,
                            greenScreenTextXPercent: 50,
                            greenScreenYPercent: isText3dMode ? 68 : 36,
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[#00f5d4] text-[11px] font-semibold cursor-pointer transition-colors"
                        title="Reset 3D text position to default"
                      >
                        Reset Text Pos
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* 3D Text Left / Right */}
                      <div className="bg-slate-950/40 p-2.5 rounded-lg border border-slate-800/60">
                        <div className="flex justify-between items-center text-[11px] text-slate-300 mb-1.5">
                          <span className="font-medium">3D Text Left / Right</span>
                          <span className="font-mono text-[#00f5d4] tabular-nums font-semibold">
                            {currentStyle.greenScreenTextXPercent ?? 50}%{' '}
                            {(currentStyle.greenScreenTextXPercent ?? 50) === 50
                              ? '(Center)'
                              : (currentStyle.greenScreenTextXPercent ?? 50) < 50
                              ? '(Left)'
                              : '(Right)'}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={15}
                          max={85}
                          step={1}
                          value={currentStyle.greenScreenTextXPercent ?? 50}
                          onChange={(e) =>
                            onStyleChange({
                              ...currentStyle,
                              greenScreenTextXPercent: Number(e.target.value),
                            })
                          }
                          className="w-full accent-[#00f5d4] cursor-pointer"
                        />
                        <div className="flex justify-between items-center mt-1 text-[10px] text-slate-500">
                          <button
                            type="button"
                            onClick={() =>
                              onStyleChange({
                                ...currentStyle,
                                greenScreenTextXPercent: Math.max(
                                  15,
                                  (currentStyle.greenScreenTextXPercent ?? 50) - 10
                                ),
                              })
                            }
                            className="hover:text-slate-300 px-1 py-0.5"
                          >
                            ◀ Left (-10%)
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onStyleChange({
                                ...currentStyle,
                                greenScreenTextXPercent: 50,
                              })
                            }
                            className="hover:text-[#00f5d4] font-mono"
                          >
                            Center (50%)
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onStyleChange({
                                ...currentStyle,
                                greenScreenTextXPercent: Math.min(
                                  85,
                                  (currentStyle.greenScreenTextXPercent ?? 50) + 10
                                ),
                              })
                            }
                            className="hover:text-slate-300 px-1 py-0.5"
                          >
                            Right (+10%) ▶
                          </button>
                        </div>
                      </div>

                      {/* 3D Text Up / Down */}
                      <div className="bg-slate-950/40 p-2.5 rounded-lg border border-slate-800/60">
                        <div className="flex justify-between items-center text-[11px] text-slate-300 mb-1.5">
                          <span className="font-medium">3D Text Up / Down</span>
                          <span className="font-mono text-[#00f5d4] tabular-nums font-semibold">
                            {currentStyle.greenScreenYPercent ?? (isText3dMode ? 68 : 36)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={14}
                          max={86}
                          step={1}
                          value={currentStyle.greenScreenYPercent ?? (isText3dMode ? 68 : 36)}
                          onChange={(e) =>
                            onStyleChange({
                              ...currentStyle,
                              greenScreenYPercent: Number(e.target.value),
                            })
                          }
                          className="w-full accent-[#00f5d4] cursor-pointer"
                        />
                        <div className="flex justify-between items-center mt-1 text-[10px] text-slate-500">
                          <button
                            type="button"
                            onClick={() =>
                              onStyleChange({
                                ...currentStyle,
                                greenScreenYPercent: Math.max(
                                  14,
                                  (currentStyle.greenScreenYPercent ?? (isText3dMode ? 68 : 36)) - 8
                                ),
                              })
                            }
                            className="hover:text-slate-300 px-1 py-0.5"
                          >
                            ▲ Up (-8%)
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onStyleChange({
                                ...currentStyle,
                                greenScreenYPercent: isText3dMode ? 68 : 36,
                              })
                            }
                            className="hover:text-[#00f5d4] font-mono"
                          >
                            Default ({isText3dMode ? 68 : 36}%)
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onStyleChange({
                                ...currentStyle,
                                greenScreenYPercent: Math.min(
                                  86,
                                  (currentStyle.greenScreenYPercent ?? (isText3dMode ? 68 : 36)) + 8
                                ),
                              })
                            }
                            className="hover:text-slate-300 px-1 py-0.5"
                          >
                            Down (+8%) ▼
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Foreground Video Resize, Left/Right Move & Reset */}
                  {isGreenScreenMode && !currentStyle.isAudioSource && (
                  <div className="pt-3 border-t border-slate-800/80 space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div>
                        <span className="text-xs font-semibold text-slate-200 block">
                          Foreground Video Position &amp; Resize
                        </span>
                        <span className="text-[11px] text-slate-400">
                          Drag on the preview thumbnail or use sliders below to resize and move
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onStyleChange({
                            ...currentStyle,
                            greenScreenSimilarity: 0.08,
                            greenScreenBlend: 0.08,
                            greenScreenScale: 1.0,
                            greenScreenOffsetX: 0,
                            greenScreenOffsetY: 0,
                            greenScreenTextXPercent: 50,
                            greenScreenYPercent: 36,
                            greenScreenKeyColor: 'auto',
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[11px] font-semibold cursor-pointer transition-colors"
                        title="Reset video position and size"
                      >
                        Reset All Defaults
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="bg-slate-950/40 p-2.5 rounded-lg border border-slate-800/60">
                        <div className="flex justify-between items-center text-[11px] text-slate-300 mb-1.5">
                          <span className="font-medium">Video Size</span>
                          <span className="font-mono text-cyan-300 tabular-nums font-semibold">
                            {Math.round((currentStyle.greenScreenScale ?? 1.0) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.35}
                          max={2.2}
                          step={0.02}
                          value={currentStyle.greenScreenScale ?? 1.0}
                          onChange={(e) =>
                            applyStylePatch({
                              greenScreenScale: Number(e.target.value),
                            })
                          }
                          className="w-full accent-cyan-400 cursor-pointer"
                        />
                        <div className="flex justify-between items-center mt-1 text-[10px] text-slate-500">
                          <button
                            type="button"
                            onClick={() =>
                              applyStylePatch({
                                greenScreenScale: Math.max(
                                  0.35,
                                  Number(((currentStyle.greenScreenScale ?? 1.0) - 0.1).toFixed(2))
                                ),
                              })
                            }
                            className="hover:text-slate-300 px-1 py-0.5"
                          >
                            -10%
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              applyStylePatch({
                                greenScreenScale: 1.0,
                              })
                            }
                            className="hover:text-cyan-400 font-mono"
                          >
                            100%
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              applyStylePatch({
                                greenScreenScale: Math.min(
                                  2.2,
                                  Number(((currentStyle.greenScreenScale ?? 1.0) + 0.1).toFixed(2))
                                ),
                              })
                            }
                            className="hover:text-slate-300 px-1 py-0.5"
                          >
                            +10%
                          </button>
                        </div>
                      </div>

                      <div className="bg-slate-950/40 p-2.5 rounded-lg border border-slate-800/60">
                        <div className="flex justify-between items-center text-[11px] text-slate-300 mb-1.5">
                          <span className="font-medium">Move Left / Right</span>
                          <span className="font-mono text-cyan-300 tabular-nums font-semibold">
                            {Math.round(currentStyle.greenScreenOffsetX ?? 0)}px
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-800}
                          max={800}
                          step={5}
                          value={currentStyle.greenScreenOffsetX ?? 0}
                          onChange={(e) =>
                            applyStylePatch({
                              greenScreenOffsetX: Number(e.target.value),
                            })
                          }
                          className="w-full accent-cyan-400 cursor-pointer"
                        />
                        <div className="flex justify-between items-center mt-1 text-[10px] text-slate-500">
                          <button
                            type="button"
                            onClick={() =>
                              applyStylePatch({
                                greenScreenOffsetX: Math.max(
                                  -800,
                                  (currentStyle.greenScreenOffsetX ?? 0) - 40
                                ),
                              })
                            }
                            className="hover:text-slate-300 px-1 py-0.5"
                          >
                            ◀ Left
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              applyStylePatch({
                                greenScreenOffsetX: 0,
                              })
                            }
                            className="hover:text-cyan-400 font-mono"
                          >
                            Center
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              applyStylePatch({
                                greenScreenOffsetX: Math.min(
                                  800,
                                  (currentStyle.greenScreenOffsetX ?? 0) + 40
                                ),
                              })
                            }
                            className="hover:text-slate-300 px-1 py-0.5"
                          >
                            Right ▶
                          </button>
                        </div>
                      </div>

                      <div className="bg-slate-950/40 p-2.5 rounded-lg border border-slate-800/60">
                        <div className="flex justify-between items-center text-[11px] text-slate-300 mb-1.5">
                          <span className="font-medium">Move Up / Down</span>
                          <span className="font-mono text-cyan-300 tabular-nums font-semibold">
                            {Math.round(currentStyle.greenScreenOffsetY ?? 0)}px
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-600}
                          max={600}
                          step={5}
                          value={currentStyle.greenScreenOffsetY ?? 0}
                          onChange={(e) =>
                            applyStylePatch({
                              greenScreenOffsetY: Number(e.target.value),
                            })
                          }
                          className="w-full accent-cyan-400 cursor-pointer"
                        />
                        <div className="flex justify-between items-center mt-1 text-[10px] text-slate-500">
                          <button
                            type="button"
                            onClick={() =>
                              applyStylePatch({
                                greenScreenOffsetY: Math.max(
                                  -600,
                                  (currentStyle.greenScreenOffsetY ?? 0) - 30
                                ),
                              })
                            }
                            className="hover:text-slate-300 px-1 py-0.5"
                          >
                            ▲ Up
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              applyStylePatch({
                                greenScreenOffsetY: 0,
                              })
                            }
                            className="hover:text-cyan-400 font-mono"
                          >
                            Bottom
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              applyStylePatch({
                                greenScreenOffsetY: Math.min(
                                  600,
                                  (currentStyle.greenScreenOffsetY ?? 0) + 30
                                ),
                              })
                            }
                            className="hover:text-slate-300 px-1 py-0.5"
                          >
                            Down ▼
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                  )}
                </div>
              </div>



              {/* 2. Thick 80px+ 3D Fonts & Typography */}
              <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/60 space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-xs font-semibold text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                    <Type className="w-3.5 h-3.5 text-[#00f5d4]" />
                    <span>
                      {isGreenScreenMode ? '3D Behind-Person Typography' : '3D Animated Typography'}
                    </span>
                  </label>
                  <span className="text-[11px] font-mono text-emerald-300">
                    Big: 2 Words • Short: 3 Words
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {BENGALI_FONTS.map((font) => {
                    const isSelected = currentStyle.fontFamily === font.key;
                    return (
                      <button
                        key={`gs-font-${font.key}`}
                        type="button"
                        onClick={() =>
                          onStyleChange({ ...currentStyle, fontFamily: font.key })
                        }
                        className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-[#00f5d4] bg-[#00f5d4]/10 text-white'
                            : 'border-slate-800 bg-slate-950/60 hover:border-slate-700 text-slate-300'
                        }`}
                      >
                        <span className="text-xs font-semibold truncate">{font.name}</span>
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 text-[#00f5d4] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Font Size (Minimum 80px) + Outline + Animated Lighting Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-800/80">
                  <div>
                    <div className="flex justify-between text-xs text-slate-300 mb-1">
                      <span>Font Size (Min 80px)</span>
                      <span className="font-mono text-[#00f5d4] font-semibold tabular-nums">
                        {Math.max(80, currentStyle.fontSize || 88)}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={80}
                      max={130}
                      step={2}
                      value={Math.max(80, Math.min(130, currentStyle.fontSize || 88))}
                      onChange={(e) =>
                        onStyleChange({
                          ...currentStyle,
                          fontSize: Math.max(80, Number(e.target.value)),
                        })
                      }
                      className="w-full accent-[#00f5d4] cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-slate-300 mb-1">
                      <span>3D Outline Thickness</span>
                      <span className="font-mono text-[#00f5d4] font-semibold tabular-nums">
                        {currentStyle.outlineWidth ?? 6}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={18}
                      step={1}
                      value={currentStyle.outlineWidth ?? 6}
                      onChange={(e) =>
                        onStyleChange({
                          ...currentStyle,
                          outlineWidth: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[#00f5d4] cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-slate-300 mb-1">
                      <span>Lighting Pulse</span>
                      <span className="font-mono text-[#f72585] font-semibold tabular-nums">
                        {currentStyle.glowSize ?? 18}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={6}
                      max={36}
                      step={1}
                      value={currentStyle.glowSize ?? 18}
                      onChange={(e) =>
                        onStyleChange({
                          ...currentStyle,
                          glowSize: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[#f72585] cursor-pointer"
                    />
                  </div>
                </div>

                {/* Colors: Text, Active Spoken Highlight, 3D Outline, Animated Lighting */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs text-slate-300">Main 3D Text Color</span>
                      <input
                        type="color"
                        value={currentStyle.baseColor || '#ffffff'}
                        onChange={(e) =>
                          onStyleChange({ ...currentStyle, baseColor: e.target.value })
                        }
                        className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer p-0"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {HEADLINE_TEXT_COLORS.slice(0, 8).map((c) => (
                        <button
                          key={`gs-txt-${c.hex}`}
                          type="button"
                          title={c.name}
                          onClick={() => onStyleChange({ ...currentStyle, baseColor: c.hex })}
                          className={`w-6 h-6 rounded-full border cursor-pointer ${
                            (currentStyle.baseColor || '#ffffff').toLowerCase() ===
                            c.hex.toLowerCase()
                              ? 'border-white scale-110'
                              : 'border-slate-700 opacity-80 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs text-slate-300">Active Spoken Word Color</span>
                      <input
                        type="color"
                        value={currentStyle.activeColor || '#ffe600'}
                        onChange={(e) =>
                          onStyleChange({ ...currentStyle, activeColor: e.target.value })
                        }
                        className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer p-0"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {COLOR_PALETTE.map((c) => (
                        <button
                          key={`gs-act-${c.hex}`}
                          type="button"
                          title={c.name}
                          onClick={() => onStyleChange({ ...currentStyle, activeColor: c.hex })}
                          className={`w-6 h-6 rounded-full border cursor-pointer ${
                            (currentStyle.activeColor || '#ffe600').toLowerCase() ===
                            c.hex.toLowerCase()
                              ? 'border-white scale-110'
                              : 'border-slate-700 opacity-80 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs text-slate-300">3D Extrude Outline Color</span>
                      <input
                        type="color"
                        value={currentStyle.outlineColor || '#05070d'}
                        onChange={(e) =>
                          onStyleChange({ ...currentStyle, outlineColor: e.target.value })
                        }
                        className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer p-0"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {HEADLINE_OUTLINE_COLORS.slice(0, 8).map((c) => (
                        <button
                          key={`gs-out-${c.hex}`}
                          type="button"
                          title={c.name}
                          onClick={() =>
                            onStyleChange({ ...currentStyle, outlineColor: c.hex })
                          }
                          className={`w-6 h-6 rounded-full border cursor-pointer ${
                            (currentStyle.outlineColor || '#05070d').toLowerCase() ===
                            c.hex.toLowerCase()
                              ? 'border-white scale-110'
                              : 'border-slate-700 opacity-80 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs text-slate-300">Animated Lighting Glow Color</span>
                      <input
                        type="color"
                        value={currentStyle.glowColor || '#00f5d4'}
                        onChange={(e) =>
                          onStyleChange({ ...currentStyle, glowColor: e.target.value })
                        }
                        className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer p-0"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {HEADLINE_GLOW_COLORS.slice(0, 8).map((c) => (
                        <button
                          key={`gs-glow-${c.hex}`}
                          type="button"
                          title={c.name}
                          onClick={() => onStyleChange({ ...currentStyle, glowColor: c.hex })}
                          className={`w-6 h-6 rounded-full border cursor-pointer ${
                            (currentStyle.glowColor || '#00f5d4').toLowerCase() ===
                            c.hex.toLowerCase()
                              ? 'border-white scale-110'
                              : 'border-slate-700 opacity-80 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Quick Presets (Only in modes that use manual presets) */}
              {!isRingMode && !isTopHeadlineMode && (
                <div>
                  <div className="flex items-center justify-between mb-2.5">
                    <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block">
                      1-Click Style Presets
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {STYLE_PRESETS.map((preset) => {
                      const isSelected =
                        currentStyle.fontFamily === preset.style.fontFamily &&
                        currentStyle.activeColor === preset.style.activeColor;

                      return (
                        <button
                          key={preset.id}
                          onClick={() =>
                            onStyleChange({
                              ...currentStyle,
                              ...preset.style,
                              fontSize: currentStyle.fontSize || preset.style.fontSize,
                              position: isParagraphMode ? 'bottom' : currentStyle.position,
                              wordsPerScreen: currentStyle.wordsPerScreen,
                              animationMode: isParagraphMode
                                ? 'paragraph'
                                : isEcommerceMode
                                ? 'ecommerce'
                                : isPodcastMode
                                ? 'podcast'
                                : 'standard',
                            })
                          }
                          className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                            isSelected
                              ? 'border-[#00f5d4] bg-[#00f5d4]/10'
                              : 'border-slate-800 bg-slate-900/50 hover:border-slate-700 hover:bg-slate-900'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-white">
                              {preset.name}
                            </span>
                            {isSelected && (
                              <Check className="w-3.5 h-3.5 text-[#00f5d4]" />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Stylish Bengali Fonts */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
                  <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Type className="w-3.5 h-3.5 text-[#00f5d4]" />
                    Stylish Bengali Fonts ({BENGALI_FONTS.length})
                  </label>
                  <div className="flex items-center gap-3">
                    {isTopHeadlineMode && (
                      <label
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer transition-colors select-none ${
                          currentStyle.topHeadline3d
                            ? 'border-[#00f5d4] bg-[#00f5d4]/15 text-[#00f5d4]'
                            : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600 hover:text-white'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(currentStyle.topHeadline3d)}
                          onChange={(e) =>
                            onStyleChange({
                              ...currentStyle,
                              topHeadline3d: e.target.checked,
                            })
                          }
                          className="w-3.5 h-3.5 rounded accent-[#00f5d4] cursor-pointer"
                        />
                        <span>3D View</span>
                      </label>
                    )}
                    <span className="text-[11px] font-mono text-[#00f5d4]">
                      {currentStyle.fontFamily}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {BENGALI_FONTS.map((font) => {
                    const isSelected = currentStyle.fontFamily === font.key;
                    return (
                      <button
                        key={font.key}
                        onClick={() =>
                          onStyleChange({ ...currentStyle, fontFamily: font.key })
                        }
                        className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-[#00f5d4] bg-[#00f5d4]/10 text-white'
                            : 'border-slate-800 bg-slate-900/40 hover:border-slate-700 text-slate-300'
                        }`}
                      >
                        <div>
                          <span className="text-xs font-semibold block">{font.name}</span>
                        </div>
                        {isSelected && (
                          <span className="w-2 h-2 rounded-full bg-[#00f5d4] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Top Headline 3-Color Customizer OR Standard Word Highlight Customizer */}
              {isTopHeadlineMode ? (
                <div className="p-4 rounded-xl border border-[#00f5d4]/30 bg-slate-900/50 space-y-4">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                      <Palette className="w-3.5 h-3.5 text-[#00f5d4]" />
                      Top Headline Colors (1M+ Tier)
                    </label>
                    <span className="text-[10px] font-mono text-[#00f5d4]">
                      Pinned Top · Min 3 Words/Line
                    </span>
                  </div>

                  {/* 1. Text Color */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs text-slate-300 font-medium">Text Color</span>
                      <span className="text-[11px] font-mono text-slate-400">
                        {(currentStyle.baseColor || '#ffffff').toUpperCase()}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {HEADLINE_TEXT_COLORS.map((color) => {
                        const isSelected = (currentStyle.baseColor || '#ffffff').toLowerCase() === color.hex.toLowerCase();
                        return (
                          <button
                            key={`th-text-${color.hex}`}
                            type="button"
                            onClick={() => onStyleChange({ ...currentStyle, baseColor: color.hex })}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer ${
                              isSelected
                                ? 'border-white bg-slate-800 text-white'
                                : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <span
                              className="w-3 h-3 rounded-full shrink-0 border border-white/20"
                              style={{ backgroundColor: color.hex }}
                            />
                            <span>{color.name}</span>
                          </button>
                        );
                      })}
                      <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-950 text-xs text-slate-300 cursor-pointer hover:border-[#00f5d4]/60">
                        <input
                          type="color"
                          aria-label="Custom Text Color"
                          value={currentStyle.baseColor || '#ffffff'}
                          onChange={(e) => onStyleChange({ ...currentStyle, baseColor: e.target.value })}
                          className="w-5 h-5 rounded cursor-pointer bg-transparent border-0 p-0"
                        />
                        <span>Custom</span>
                      </label>
                    </div>
                  </div>

                  {/* 2. Outline Color */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs text-slate-300 font-medium">Outline Color</span>
                      <span className="text-[11px] font-mono text-slate-400">
                        {(currentStyle.outlineColor || '#05070d').toUpperCase()}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {HEADLINE_OUTLINE_COLORS.map((color) => {
                        const isSelected = (currentStyle.outlineColor || '#05070d').toLowerCase() === color.hex.toLowerCase();
                        return (
                          <button
                            key={`th-outline-${color.hex}`}
                            type="button"
                            onClick={() => onStyleChange({ ...currentStyle, outlineColor: color.hex })}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer ${
                              isSelected
                                ? 'border-white bg-slate-800 text-white'
                                : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <span
                              className="w-3 h-3 rounded-full shrink-0 border border-white/30"
                              style={{ backgroundColor: color.hex }}
                            />
                            <span>{color.name}</span>
                          </button>
                        );
                      })}
                      <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-950 text-xs text-slate-300 cursor-pointer hover:border-[#00f5d4]/60">
                        <input
                          type="color"
                          aria-label="Custom Outline Color"
                          value={currentStyle.outlineColor || '#05070d'}
                          onChange={(e) => onStyleChange({ ...currentStyle, outlineColor: e.target.value })}
                          className="w-5 h-5 rounded cursor-pointer bg-transparent border-0 p-0"
                        />
                        <span>Custom</span>
                      </label>
                    </div>
                  </div>

                  {/* 3. Glow Color */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs text-slate-300 font-medium">Glow Color</span>
                      <span className="text-[11px] font-mono text-slate-400">
                        {(currentStyle.glowColor || '#00f5d4').toUpperCase()}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {HEADLINE_GLOW_COLORS.map((color) => {
                        const isSelected = (currentStyle.glowColor || '#00f5d4').toLowerCase() === color.hex.toLowerCase();
                        return (
                          <button
                            key={`th-glow-${color.hex}`}
                            type="button"
                            onClick={() => onStyleChange({ ...currentStyle, glowColor: color.hex })}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer ${
                              isSelected
                                ? 'border-white bg-slate-800 text-white'
                                : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <span
                              className="w-3 h-3 rounded-full shrink-0 border border-white/20"
                              style={{ backgroundColor: color.hex }}
                            />
                            <span>{color.name}</span>
                          </button>
                        );
                      })}
                      <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-950 text-xs text-slate-300 cursor-pointer hover:border-[#00f5d4]/60">
                        <input
                          type="color"
                          aria-label="Custom Glow Color"
                          value={currentStyle.glowColor || '#00f5d4'}
                          onChange={(e) => onStyleChange({ ...currentStyle, glowColor: e.target.value })}
                          className="w-5 h-5 rounded cursor-pointer bg-transparent border-0 p-0"
                        />
                        <span>Custom</span>
                      </label>
                    </div>
                  </div>
                </div>
              ) : (
              <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/40 space-y-4">
                <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-[#f72585]" />
                  {isRingMode ? 'Ring & Text Color Customizer' : 'Word Highlight Customizer'}
                </label>

                {/* Active Word / Text Color */}
                <div>
                  <span className="text-xs text-slate-400 block mb-2">
                    {isRingMode
                      ? 'Active Text Color'
                      : isParagraphMode
                      ? 'Active Word Highlight Color'
                      : 'Active Word Color'}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {COLOR_PALETTE.map((color) => {
                      const isSelected = currentStyle.activeColor === color.hex;
                      return (
                        <button
                          key={color.hex}
                          onClick={() =>
                            onStyleChange({ ...currentStyle, activeColor: color.hex })
                          }
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer ${
                            isSelected
                              ? 'border-white bg-slate-800 text-white'
                              : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: color.hex }}
                          />
                          <span>{color.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Base Text Color */}
                {!isRingMode && (
                  <div>
                    <span className="text-xs text-slate-400 block mb-2">
                      {isParagraphMode
                        ? 'Paragraph Base Text Color'
                        : 'Base Text Color (Inactive Words)'}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {COLOR_PALETTE.map((color) => {
                        const isSelected = currentStyle.baseColor.toLowerCase() === color.hex.toLowerCase();
                        return (
                          <button
                            key={`base-${color.hex}`}
                            onClick={() =>
                              onStyleChange({ ...currentStyle, baseColor: color.hex })
                            }
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer ${
                              isSelected
                                ? 'border-white bg-slate-800 text-white'
                                : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <span
                              className="w-3 h-3 rounded-full shrink-0"
                              style={{ backgroundColor: color.hex }}
                            />
                            <span>{color.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Paragraph Flow Settings */}
                {isParagraphMode && (
                  <div className="p-3 rounded-xl border border-[#00f5d4]/30 bg-slate-950/70 space-y-3">
                    <span className="text-xs font-semibold text-[#00f5d4] block">
                      Paragraph Flow Controls (Bottom 30% Box)
                    </span>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <span className="text-[11px] text-slate-400 block mb-1.5">Word Reveal</span>
                        <div className="grid grid-cols-2 gap-1.5">
                          {[
                            { id: 'fade', label: 'Fade-in' },
                            { id: 'typewriter', label: 'Typewriter |' },
                          ].map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() =>
                                onStyleChange({
                                  ...currentStyle,
                                  paragraphReveal: item.id as 'fade' | 'typewriter',
                                })
                              }
                              className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                                (currentStyle.paragraphReveal || 'fade') === item.id
                                  ? 'border-[#00f5d4] bg-[#00f5d4]/15 text-[#00f5d4]'
                                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <span className="text-[11px] text-slate-400 block mb-1.5">Paragraph Align</span>
                        <div className="grid grid-cols-2 gap-1.5">
                          {[
                            { id: 'left', label: 'Left' },
                            { id: 'center', label: 'Center' },
                          ].map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() =>
                                onStyleChange({
                                  ...currentStyle,
                                  paragraphAlign: item.id as 'left' | 'center',
                                })
                              }
                              className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                                (currentStyle.paragraphAlign || 'center') === item.id
                                  ? 'border-[#00f5d4] bg-[#00f5d4]/15 text-[#00f5d4]'
                                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <span className="text-[11px] text-slate-400 block mb-1.5">Soft Dark Box</span>
                        <div className="grid grid-cols-2 gap-1.5">
                          {[
                            { val: true, label: 'On' },
                            { val: false, label: 'Off' },
                          ].map((item) => (
                            <button
                              key={String(item.val)}
                              type="button"
                              onClick={() =>
                                onStyleChange({
                                  ...currentStyle,
                                  paragraphBackdrop: item.val,
                                })
                              }
                              className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                                (currentStyle.paragraphBackdrop ?? false) === item.val
                                  ? 'border-[#00f5d4] bg-[#00f5d4]/15 text-[#00f5d4]'
                                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Tire Ring Color Picker */}
                {isRingMode && (
                  <div>
                    <span className="text-xs text-slate-400 block mb-2">
                      Ring Color (3D Ring Accent)
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {RING_COLOR_PALETTE.map((color) => {
                        const isSelected = (currentStyle.ringColor || '#00f5d4') === color.hex;
                        return (
                          <button
                            key={color.hex}
                            onClick={() =>
                              onStyleChange({ ...currentStyle, ringColor: color.hex })
                            }
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer ${
                              isSelected
                                ? 'border-white bg-slate-800 text-white'
                                : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <span
                              className="w-3 h-3 rounded-full shrink-0"
                              style={{ backgroundColor: color.hex }}
                            />
                            <span>{color.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Highlight Animation Style */}
                {!isRingMode && !isParagraphMode && !isTopHeadlineMode && (
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs text-slate-400 block">
                        Word Animation Effect
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { id: 'pop', label: 'Scale Pop' },
                        { id: 'pill', label: 'Neon Pill' },
                        { id: 'color', label: 'Color Swap' },
                      ].map((item) => (
                        <button
                          key={item.id}
                          onClick={() =>
                            onStyleChange({
                              ...currentStyle,
                              highlightStyle: item.id as 'pop' | 'pill' | 'color',
                            })
                          }
                          className={`py-2 px-2 text-center rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                            currentStyle.highlightStyle === item.id
                              ? 'border-[#00f5d4] bg-[#00f5d4]/15 text-[#00f5d4]'
                              : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Glow / Outline Mode */}
                {!isRingMode && !isTopHeadlineMode && (
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs text-slate-400 block">
                        Glow &amp; Outline Effect
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { id: 'neon', label: 'Neon Glow' },
                        { id: 'stroke', label: 'Outline' },
                        { id: 'shadow', label: 'Shadow' },
                        { id: 'clean', label: 'Clean' },
                      ].map((effect) => (
                        <button
                          key={effect.id}
                          onClick={() =>
                            onStyleChange({
                              ...currentStyle,
                              glowEffect: effect.id as 'neon' | 'stroke' | 'shadow' | 'clean',
                            })
                          }
                          className={`py-2 px-2 text-center rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                            currentStyle.glowEffect === effect.id
                              ? 'border-[#f72585] bg-[#f72585]/15 text-[#f72585]'
                              : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {effect.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Position & Font Size (Standard / Paragraph / Ring only — Top Headline has dedicated panel below) */}
                {!isTopHeadlineMode && (
                  <>
                    <div className={`grid gap-4 pt-2 ${!isRingMode && !isParagraphMode ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                      {!isRingMode && !isParagraphMode && (
                        <div>
                          <div className="flex justify-between text-xs text-slate-400 mb-1.5">
                            <span>Screen Position</span>
                          </div>
                          <div className="flex rounded-lg border border-slate-800 p-0.5 bg-slate-950">
                            {([
                              { id: 'bottom', label: 'Bottom' },
                              { id: 'center', label: 'Middle' },
                              { id: 'top', label: 'Top' },
                            ] as const).map((pos) => (
                              <button
                                key={pos.id}
                                onClick={() =>
                                  onStyleChange({ ...currentStyle, position: pos.id })
                                }
                                className={`flex-1 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                                  currentStyle.position === pos.id
                                    ? 'bg-slate-800 text-white font-medium'
                                    : 'text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {pos.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div>
                        <div className="flex justify-between text-xs text-slate-400 mb-1.5">
                          <span>{isRingMode ? 'Ring Text Size' : 'Font Size'}</span>
                          <span className="font-mono text-[#00f5d4]">
                            {isRingMode
                              ? `${currentStyle.fontSize}px (Ring Fit)`
                              : isParagraphMode
                              ? `${currentStyle.fontSize}px (30% Box)`
                              : `${currentStyle.fontSize}px ${isLandscape ? '(16:9 Optimized)' : isSquare ? '(1:1 Optimized)' : isFeed45 ? '(4:5 Feed Optimized)' : '(9:16 Optimized)'}`}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={isRingMode ? '24' : isLandscape ? '18' : '24'}
                          max={isRingMode ? '72' : isLandscape ? '54' : '72'}
                          step="2"
                          value={currentStyle.fontSize}
                          onChange={(e) =>
                            onStyleChange({
                              ...currentStyle,
                              fontSize: Number(e.target.value),
                            })
                          }
                          className="w-full accent-[#00f5d4] cursor-pointer"
                        />
                      </div>
                    </div>

                    {/* Subtitle Format (Words Per Screen) */}
                    {!isRingMode && !isParagraphMode && (
                      <div className="pt-2">
                        <div className="flex justify-between items-center mb-1.5 text-xs text-slate-400">
                          <span>Words Per Screen</span>
                          <span className="font-mono text-[#00f5d4]">
                            {(currentStyle.wordsPerScreen || 3) === 1
                              ? 'Single Word'
                              : `${currentStyle.wordsPerScreen || 3} words`}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                          {[
                            { count: 1, label: 'Single Word' },
                            { count: 2, label: '2 Words' },
                            { count: 3, label: '3 Words' },
                            { count: 4, label: '4 Words' },
                            { count: 5, label: '5 Words' },
                          ].map(({ count, label }) => (
                            <button
                              key={count}
                              onClick={() => onStyleChange({ ...currentStyle, wordsPerScreen: count })}
                              className={`py-1.5 px-1 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                                (currentStyle.wordsPerScreen || 3) === count
                                  ? 'border-[#00f5d4] bg-[#00f5d4]/15 text-[#00f5d4]'
                                  : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
              )}

              {isTopHeadlineMode && (
                <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/40 space-y-4">
                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
                      <span>Headline Font Size (Default: 60px)</span>
                      <div className="flex items-center gap-2">
                        {currentStyle.fontSize !== 60 && (
                          <button
                            type="button"
                            onClick={() => onStyleChange({ ...currentStyle, fontSize: 60 })}
                            className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-mono text-slate-300 cursor-pointer"
                          >
                            Reset 60px
                          </button>
                        )}
                        <span className="font-mono text-[#00f5d4] font-semibold">
                          {currentStyle.fontSize || 60}px
                        </span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={88}
                      step={1}
                      value={currentStyle.fontSize || 60}
                      onChange={(e) =>
                        onStyleChange({
                          ...currentStyle,
                          fontSize: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[#00f5d4] cursor-pointer"
                    />
                  </div>

                  {/* Outline Width (px) & Glow Size (px) Linear Sliders */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 border-t border-slate-800/80">
                    <div>
                      <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
                        <span>Outline Size (px)</span>
                        <div className="flex items-center gap-2">
                          {(currentStyle.outlineWidth ?? 5) !== 5 && (
                            <button
                              type="button"
                              onClick={() => onStyleChange({ ...currentStyle, outlineWidth: 5 })}
                              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-mono text-slate-300 cursor-pointer"
                            >
                              Reset
                            </button>
                          )}
                          <span className="font-mono text-[#00f5d4] font-semibold">
                            {currentStyle.outlineWidth ?? 5}px
                          </span>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={16}
                        step={1}
                        value={currentStyle.outlineWidth ?? 5}
                        onChange={(e) =>
                          onStyleChange({
                            ...currentStyle,
                            outlineWidth: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[#00f5d4] cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
                        <span>Glow Size (px)</span>
                        <div className="flex items-center gap-2">
                          {(currentStyle.glowSize ?? 14) !== 14 && (
                            <button
                              type="button"
                              onClick={() => onStyleChange({ ...currentStyle, glowSize: 14 })}
                              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-mono text-slate-300 cursor-pointer"
                            >
                              Reset
                            </button>
                          )}
                          <span className="font-mono text-[#f72585] font-semibold">
                            {currentStyle.glowSize ?? 14}px
                          </span>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={32}
                        step={1}
                        value={currentStyle.glowSize ?? 14}
                        onChange={(e) =>
                          onStyleChange({
                            ...currentStyle,
                            glowSize: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[#f72585] cursor-pointer"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-1.5 text-xs text-slate-400">
                      <span>Words Per Line (Minimum 3 Words)</span>
                      <span className="font-mono text-[#00f5d4]">
                        {wordsPerScreen === 6 ? '6 Words (3 + 3)' : `${wordsPerScreen} Words / Line`}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { count: 3, label: '3 Words (Min)' },
                        { count: 4, label: '4 Words' },
                        { count: 5, label: '5 Words' },
                        { count: 6, label: '6 Words (3+3)' },
                      ].map(({ count, label }) => (
                        <button
                          key={`th-words-${count}`}
                          type="button"
                          onClick={() => onStyleChange({ ...currentStyle, wordsPerScreen: count })}
                          className={`py-1.5 px-2 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                            wordsPerScreen === count
                              ? 'border-[#00f5d4] bg-[#00f5d4]/15 text-[#00f5d4]'
                              : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}



          {/* Single Export Resolution, Cost Summary & Generate Video Card */}
          <div className="pt-2">
            <div className="p-4 rounded-xl bg-slate-900/90 border border-[#00f5d4]/40 shadow-xl space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 text-slate-300">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#00f5d4] animate-pulse"></span>
                  <span className="font-semibold text-white text-xs">Export Resolution &amp; Render</span>
                </div>
                <div className="grid grid-cols-2 gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => {
                      if (!canUse1Month) {
                        onOpenAccessPass?.();
                        return;
                      }
                      onStyleChange({ ...currentStyle, resolution: '1080p' });
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                      !canUse1Month
                        ? 'bg-slate-950/90 text-slate-400 border-slate-800 hover:border-cyan-500/50 hover:text-cyan-200'
                        : (currentStyle.resolution || '1080p') === '1080p'
                        ? 'bg-[#00f5d4]/20 text-[#00f5d4] border-[#00f5d4] shadow-sm'
                        : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    {!canUse1Month && <Lock className="w-3 h-3 text-cyan-400 shrink-0" />}
                    <span>1080p Full HD</span>
                    {!canUse1Month && (
                      <span className="text-[9px] font-mono text-cyan-300">1M+</span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onStyleChange({ ...currentStyle, resolution: '720p' })}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                      (!canUse1Month || currentStyle.resolution === '720p')
                        ? 'bg-[#00f5d4]/20 text-[#00f5d4] border-[#00f5d4] shadow-sm'
                        : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    720p HD
                  </button>
                </div>
              </div>

              {(() => {
                const durationSec = Math.max(1, videoMetadata?.duration || 15);
                const displaySecs = Math.round(durationSec);
                const isFreeEligible = freeRemaining > 0 && durationSec <= 30.5;
                const captionCharge = currentStyle.noCaptions || isFreeEligible
                  ? 0
                  : Math.round(durationSec * ratePerSec * 100) / 100;
                const imageOverlayCount = activeOverlays.filter((ov) => ov.mediaType !== 'video').length;
                const videoOverlayCount = activeOverlays.filter((ov) => ov.mediaType === 'video').length;
                const imageOverlayCharge = Math.round(imageOverlayCount * overlayRate * 100) / 100;
                const videoOverlayCharge = Math.round(videoOverlayCount * videoOverlayRate * 100) / 100;
                const overlayCharge = Math.round((imageOverlayCharge + videoOverlayCharge) * 100) / 100;
                const aiExtraCharge = isAiAnimatedMode ? Math.round(aiCaptionRate * 100) / 100 : 0;
                const sfxCharge = currentStyle.useSoundEffects ? 2.00 : 0;
                const totalCharge = Math.round((captionCharge + overlayCharge + aiExtraCharge + sfxCharge) * 100) / 100;
                const hasEnoughCredits = totalCharge <= 0 || userCredits >= totalCharge;

                const isGeneratingBtn =
                  (isAiAnimatedMode && aiAnalyzing) ||
                  (isMotionExplainerMode && explainerAnalyzing);

                const btnText =
                  isAiAnimatedMode && aiAnalyzing
                    ? 'Analyzing AI Layout...'
                    : isMotionExplainerMode && explainerAnalyzing
                    ? 'Building Motion Graphics...'
                    : isMotionExplainerMode &&
                      !currentStyle.noCaptions &&
                      (!currentStyle.motionExplainerPlan ||
                        currentStyle.motionExplainerPlan.scenes.length === 0)
                    ? `First Click 'Generate ${isClaudeMotionEngine ? 'Motion Graphics' : 'Explainer'}' Above`
                    : (!canUse1Month || currentStyle.resolution === '720p')
                    ? 'Generate 720p HD Video'
                    : 'Generate 1080p Full HD Video';

                return (
                  <div className="space-y-3">
                    <div
                      className={`flex flex-col gap-2 px-3.5 py-2.5 rounded-xl border text-xs ${
                        totalCharge <= 0
                          ? 'bg-[#00f5d4]/5 border-[#00f5d4]/30'
                          : hasEnoughCredits
                          ? 'bg-slate-950/70 border-slate-800'
                          : 'bg-rose-950/40 border-rose-500/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-slate-300">
                          <span className="text-[11px] font-mono text-slate-400">
                            Duration: <strong className="text-white">{displaySecs}s</strong>
                          </span>
                          <span className="text-slate-600">•</span>
                          {currentStyle.noCaptions ? (
                            <span className="text-[11px] font-semibold text-slate-400">
                              Captions Disabled (No Need)
                            </span>
                          ) : isFreeEligible ? (
                            <span className="text-[11px] font-semibold text-[#00f5d4]">
                              Free Starter Caption ({freeRemaining}/2 Left)
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-300">
                              Caption: <strong className="text-white">{captionCharge.toFixed(2)} Credits</strong> ({ratePerSec.toFixed(2)} Credits/sec)
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {totalCharge <= 0 ? (
                            <span className="px-2.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 font-bold text-[11px] border border-emerald-500/30">
                              FREE (0.00 Credits)
                            </span>
                          ) : (
                            <>
                              <span
                                className={`font-mono font-bold text-[11px] ${
                                  hasEnoughCredits ? 'text-[#00f5d4]' : 'text-rose-400'
                                }`}
                              >
                                Total: {totalCharge.toFixed(2)} Credits
                              </span>
                              {!hasEnoughCredits && onOpenAddCredits && (
                                <button
                                  type="button"
                                  onClick={onOpenAddCredits}
                                  className="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 font-semibold text-[11px] border border-rose-500/40 cursor-pointer"
                                >
                                  Add Credits
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      {isAiAnimatedMode && (
                        <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-800/80 font-mono">
                          <span className="text-amber-300">
                            AI Animated Caption ({selectedAiFormat === 'large' ? 'Large' : selectedAiFormat === 'medium' ? 'Medium' : 'Small'}):
                          </span>
                          <span className="text-amber-300 font-semibold">
                            +{aiExtraCharge.toFixed(2)} Credits
                          </span>
                        </div>
                      )}

                      {currentStyle.useSoundEffects && (
                        <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-800/80 font-mono">
                          <span className="text-amber-300">
                            Sound Effects (SFX):
                          </span>
                          <span className="text-amber-300 font-semibold">
                            +2.00 Credits
                          </span>
                        </div>
                      )}

                      {currentStyle.autoDynamicZoom && (
                        <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-800/80 font-mono">
                          <span className="text-slate-300">
                            Auto Dynamic Zoom (AI):
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                            FREE
                          </span>
                        </div>
                      )}

                      {currentStyle.autoMixEnglish && (
                        <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-800/80 font-mono">
                          <span className="text-slate-300">
                            Mix English Words:
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                            FREE
                          </span>
                        </div>
                      )}

                      {currentStyle.autoEmojiPop && (
                        <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-800/80 font-mono">
                          <span className="text-slate-300">
                            Auto Emoji Pop (AI):
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                            FREE
                          </span>
                        </div>
                      )}

                      {currentStyle.highlighterMarker && (
                        <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-800/80 font-mono">
                          <span className="text-slate-300">
                            Highlighter Marker:
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                            FREE
                          </span>
                        </div>
                      )}

                      {(isEcommerceMode || isPodcastMode) && (
                        <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-800/80 font-mono">
                          <span className="text-slate-300">
                            {isEcommerceMode
                              ? 'Offer Card Mode:'
                              : 'Podcast Dual-Speaker Mode:'}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                            FREE
                          </span>
                        </div>
                      )}

                      {isMotionExplainerMode && (
                        <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-800/80 font-mono gap-2">
                          <span className="text-slate-300">
                            AI Motion Explainer Storyboard:
                          </span>
                          {currentStyle.motionExplainerPlan?.scenes?.length ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                              READY ({currentStyle.motionExplainerPlan.scenes.length} SCENES)
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 font-bold border border-amber-500/35">
                              GENERATE FIRST ({explainerBtnCreditText.toUpperCase()})
                            </span>
                          )}
                        </div>
                      )}

                      {areForegroundOverlaysBypassed && savedActiveOverlays.length > 0 && (
                        <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-800/80 font-mono">
                          <span className="text-slate-400">
                            Saved Overlays ({savedActiveOverlays.length}):
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-semibold border border-slate-700">
                            SKIPPED IN EXPLAINER
                          </span>
                        </div>
                      )}

                      {imageOverlayCount > 0 && (
                        <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-800/80 font-mono">
                          <span className="text-slate-300">
                            {imageOverlayCharge <= 0
                              ? `Image Overlays (${imageOverlayCount}):`
                              : `Image Overlays (${imageOverlayCount} × ${overlayRate.toFixed(2)} Credits):`}
                          </span>
                          {imageOverlayCharge <= 0 ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                              FREE
                            </span>
                          ) : (
                            <span className="text-[#00f5d4] font-semibold">
                              +{imageOverlayCharge.toFixed(2)} Credits
                            </span>
                          )}
                        </div>
                      )}

                      {videoOverlayCount > 0 && (
                        <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-800/80 font-mono">
                          <span className="text-slate-300">
                            {videoOverlayCharge <= 0
                              ? `Video Overlays (${videoOverlayCount}):`
                              : `Video Overlays (${videoOverlayCount} × ${videoOverlayRate.toFixed(2)} Credits):`}
                          </span>
                          {videoOverlayCharge <= 0 ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                              FREE
                            </span>
                          ) : (
                            <span className="text-[#ff79ba] font-semibold">
                              +{videoOverlayCharge.toFixed(2)} Credits
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if ((isGreenScreenMode || (isMotionExplainerMode && currentStyle.useGreenScreen)) && draftBgClip) {
                          showBgBanner('Please click "Done" or "Cancel" on your active background clip selection first.', 'warning');
                          return;
                        }
                        if (draftOverlay) {
                          showOvBanner('Please click "Done" or "Cancel" on your active overlay selection first.', 'warning');
                          return;
                        }
                        if (
                          isMotionExplainerMode &&
                          !currentStyle.noCaptions &&
                          (!currentStyle.motionExplainerPlan ||
                            currentStyle.motionExplainerPlan.scenes.length === 0)
                        ) {
                          onRequestExplainerPlan?.(true);
                          return;
                        }
                        onStartRender();
                      }}
                      disabled={
                        (isAiAnimatedMode && aiAnalyzing) ||
                        (isMotionExplainerMode && explainerAnalyzing) ||
                        ((isGreenScreenMode || (isMotionExplainerMode && currentStyle.useGreenScreen)) && Boolean(draftBgClip)) ||
                        Boolean(draftOverlay)
                      }
                      className="w-full py-3.5 px-6 rounded-xl font-bold text-sm bg-gradient-to-r from-[#00f5d4] to-[#00e5ff] hover:brightness-110 disabled:opacity-50 text-slate-950 shadow-lg glow-cyan flex items-center justify-center gap-2 transition-all cursor-pointer"
                    >
                      {isGeneratingBtn ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Video className="w-4 h-4" />
                      )}
                      <span>{btnText}</span>
                    </button>
                  </div>
                );
              })()}
            </div>
          </div>
          </div>
        </div>
      </div>

      {/* Built-in Icon Swapper Modal */}
      {iconPickerTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-slate-900 border border-[#00f5d4]/40 shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
            <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0">
                <LayoutGrid className="w-4 h-4 text-[#00f5d4] mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <span className="text-sm font-bold text-white block">
                    Choose Explainer SVG/PNG Icon ({EXPLAINER_ICON_CATALOG.length} Built-in Icons)
                  </span>
                  {(() => {
                    const targetScene =
                      currentStyle.motionExplainerPlan?.scenes?.[iconPickerTarget.sceneIdx];
                    if (!targetScene) return null;
                    const targetSlotSpec = computeExplainerSlotMediaSpec({
                      scene: targetScene,
                      slotIndex: iconPickerTarget.slotIdx,
                      aspectRatio: aspectType,
                      box: currentStyle.motionExplainerBox,
                      director: currentStyle.motionExplainerDirector,
                      useGreenScreen: Boolean(currentStyle.useGreenScreen),
                      behindPresenter: Boolean(currentStyle.motionExplainerBehindPresenter),
                    });
                    return (
                      <span className="text-[11px] font-mono text-cyan-300 block mt-0.5">
                        {targetSlotSpec.specText}
                      </span>
                    );
                  })()}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIconPickerTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-slate-800 space-y-2.5 bg-slate-950/50">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={iconSearchQuery}
                  onChange={(e) => setIconSearchQuery(e.target.value)}
                  placeholder="Search 600+ SVG & PNG icons (e.g. matrix, funnel, arrow, money, ai, business)..."
                  className="w-full pl-8 pr-3 py-2 rounded-lg bg-slate-900 border border-slate-700 focus:border-[#00f5d4] text-xs text-white outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: `All (${EXPLAINER_ICON_CATALOG.length})` },
                    { id: 'claude_diagrams', label: 'Claude Diagrams' },
                    { id: 'arrows_connectors', label: 'Arrows & Flow' },
                    { id: 'business', label: 'Business' },
                    { id: 'ai_tech', label: 'AI & Tech' },
                    { id: 'commerce', label: 'Commerce' },
                    { id: 'math', label: 'Math' },
                    { id: 'arrows', label: 'Connectors' },
                    { id: 'status', label: 'Status' },
                    { id: 'numbers', label: 'Numbers' },
                    { id: 'media', label: 'Media' },
                    { id: 'lifestyle', label: 'Lifestyle' },
                  ] as Array<{ id: 'all' | ExplainerIconCategory; label: string }>
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setIconCategoryFilter(cat.id)}
                    className={`px-2 py-1 rounded-md text-[10px] font-semibold border cursor-pointer transition-colors ${
                      iconCategoryFilter === cat.id
                        ? 'border-[#00f5d4] bg-[#00f5d4]/20 text-[#00f5d4]'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3 overflow-y-auto grid grid-cols-3 sm:grid-cols-5 gap-2">
              {filteredExplainerIcons.map((icon) => (
                <button
                  key={icon.id}
                  type="button"
                  onClick={() => {
                    updateExplainerSlot(iconPickerTarget.sceneIdx, iconPickerTarget.slotIdx, {
                      iconId: icon.id,
                      customImageDataUrl: undefined,
                    });
                    setIconPickerTarget(null);
                  }}
                  className="p-2 rounded-xl border border-slate-800 bg-slate-950/70 hover:border-[#00f5d4] hover:bg-[#00f5d4]/10 flex flex-col items-center gap-1.5 transition-all cursor-pointer"
                >
                  <img
                    src={getExplainerIconUrl(icon.id)}
                    alt={icon.label}
                    className="w-9 h-9 object-contain"
                  />
                  <span className="text-[10px] text-slate-300 text-center leading-tight line-clamp-1">
                    {icon.label}
                  </span>
                </button>
              ))}
              {filteredExplainerIcons.length === 0 && (
                <div className="col-span-full py-8 text-center text-xs text-slate-400">
                  No matching icons found. Try another keyword or upload a custom PNG logo.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Overlay Compression / Upload Processing Notification Modal (Blocking UI) */}
      {(isCompressingOverlay || isUploadingVideoOverlay) && (
        <div className="fixed inset-0 z-[999999] bg-black/85 backdrop-blur-md flex flex-col items-center justify-center p-4 animate-in fade-in duration-200 select-none">
          <div className="max-w-sm w-full bg-[#0e1422] border border-[#00f5d4]/40 rounded-3xl p-8 shadow-[0_0_50px_rgba(0,245,212,0.2)] flex flex-col items-center text-center space-y-4">
            <div className="relative">
              <div className="w-16 h-16 rounded-2xl bg-[#00f5d4]/10 border border-[#00f5d4]/40 flex items-center justify-center text-[#00f5d4] shadow-[0_0_25px_rgba(0,245,212,0.3)] animate-pulse">
                <Loader2 className="w-8 h-8 animate-spin text-[#00f5d4]" />
              </div>
              <div className="absolute inset-0 rounded-2xl border border-[#00f5d4]/30 animate-ping opacity-25" />
            </div>

            <div>
              <h3 className="text-base font-bold text-white tracking-wide font-sans">
                Processing
              </h3>
            </div>

            <div className="w-full bg-slate-900 rounded-full h-1.5 overflow-hidden border border-slate-800">
              <div className="h-full bg-gradient-to-r from-[#00f5d4] to-cyan-400 animate-pulse rounded-full w-3/4" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
