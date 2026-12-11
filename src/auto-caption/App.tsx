import React, { useState, useEffect } from 'react';
import {
  AiCaptionFormat,
  AiCaptionPopMode,
  AppStep,
  ExplainerAssetGenerateRequest,
  ImageOverlayItem,
  MotionExplainerPlanBilling,
  SubtitleStyle,
  WordItem,
} from './types';
import { DEFAULT_MOTION_EXPLAINER_DIRECTOR, DEFAULT_STYLE } from './constants';
import { renderSubtitledVideo } from './utils/videoRenderer';
import { correctBengaliWordsLocally } from './utils/bengaliSpellCorrector';
import { resolveOverlayIntervals } from './utils/overlayHelper';
import { getApiUrl } from '../utils/apiUrl';

import { UploadStep } from './components/UploadStep';
import { HistoryVoicePickerModal, HistoryVoicePickMode } from './components/HistoryVoicePickerModal';
import { TranscribingStep } from './components/TranscribingStep';
import { TextReviewStep } from './components/TextReviewStep';
import { StyleStep } from './components/StyleStep';
import { RenderingStep } from './components/RenderingStep';
import { ReadyStep } from './components/ReadyStep';
import { AlertCircle } from 'lucide-react';

import { flattenToSingleWords } from './utils/wordSplitter';
import { alignTimedWordsToScript } from './utils/scriptAlignment';

import { getRecommendedStyleForAspectRatio, buildVideoMetadata, overrideVideoAspect, VideoMetadata } from './utils/videoAspectDetector';
import {
  adaptExplainerBoxToAspectRatio,
  adaptExplainerPlanToAspectRatio,
  estimateMotionExplainerPlanRate,
  EXPLAINER_GEMINI_COST_CREDITS,
  EXPLAINER_GEMINI_CREDITS,
  getDefaultExplainerBoxForAspect,
} from './utils/motionExplainerLayout';
import {
  buildPreservedSlotHints,
  harvestAssetsFromPlan,
  reapplySavedAssetsToExplainerPlan,
  upsertExplainerSavedAsset,
} from './utils/explainerAssetVault';
import { compressCustomSlotPng } from './utils/slotImageOptimizer';
import { safeFetchJson, wakeUpConnection } from './utils/apiClient';
import { uploadVideoDirect } from './utils/videoUploader';
import { uploadJsonToR2 } from '../utils/r2Upload';
import {
  deductUserCredits,
  holdUserCreditsUpfront,
  getLiveUserCreditsFromServer,
  UpfrontCreditHold,
  getUserAutoCaptionFreeUsed,
  incrementAutoCaptionFreeUsed,
  saveGenerationHistory,
} from '../lib/firebase';
import {
  getAllVoicesFromDevice,
  HistoryVoiceItem,
  saveVideoToDevice,
  SaveVideoInput,
} from '../services/historyStorage';
import { generateSrtContent, parseSrtToWordTimestamps } from '../utils/subtitleGenerator';
import {
  LoadedRecentProject,
  invalidateRecentProjectVideoCache,
  saveRecentProject,
} from '../services/recentProjectsStorage';
import { GENERIC_USER_ERROR, toUserError } from '../utils/userError';

const FREE_QUOTA_LIMIT = 2;
const FREE_MAX_DURATION_SEC = 30.5;

export interface AutoCaptionAppProps {
  userId?: string;
  userEmail?: string;
  userCredits?: number;
  hasActiveAccessPass?: boolean;
  accessPassTierRank?: number;
  onOpenAccessPass?: () => void;
  autoCaptionFreeUsed?: number;
  autoCaptionRate?: number;
  autoCaptionCostRate?: number;
  autoCaptionFreeCostRate?: number;
  autoCaptionOverlayRate?: number;
  autoCaptionVideoOverlayRate?: number;
  autoCaptionAiRate?: number;
  autoCaptionAiRegenRate?: number;
  autoCaptionAiRegenCostRate?: number;
  onFreeUsedIncrement?: (nextCount: number) => void;
  onOpenAddCredits?: () => void;
  onOpenAuthModal?: () => void;
  pendingRecentProject?: LoadedRecentProject | null;
  onRecentProjectRestored?: () => void;
  pendingVoiceImport?: {
    id: number;
    audioUrl?: string;
    dataUri?: string;
    audioBase64?: string;
    format: 'mp3' | 'wav';
    fileName: string;
    duration?: number;
    autoMotionExplainer?: boolean;
    scriptText?: string;
    wordTimestamps?: Array<{ id?: string; word: string; start: number; end: number }>;
  } | null;
  onConsumedVoiceImport?: () => void;
}

export default function App({
  userId,
  userEmail,
  userCredits = 0,
  hasActiveAccessPass,
  accessPassTierRank,
  onOpenAccessPass,
  autoCaptionFreeUsed = 0,
  autoCaptionRate = 0.15,
  autoCaptionCostRate = 0.07,
  autoCaptionFreeCostRate = 0.016,
  autoCaptionOverlayRate = 0,
  autoCaptionVideoOverlayRate = 0,
  autoCaptionAiRate = 3.00,
  autoCaptionAiRegenRate = 2,
  autoCaptionAiRegenCostRate = 1.2,
  onFreeUsedIncrement,
  onOpenAddCredits,
  onOpenAuthModal,
  pendingRecentProject,
  onRecentProjectRestored,
  pendingVoiceImport,
  onConsumedVoiceImport,
}: AutoCaptionAppProps) {
  const effectiveTierRank =
    typeof accessPassTierRank === 'number'
      ? accessPassTierRank
      : hasActiveAccessPass
      ? 3
      : 0;
  const freeRemaining = Math.max(0, FREE_QUOTA_LIMIT - autoCaptionFreeUsed);
  const ratePerSec = typeof autoCaptionRate === 'number' && autoCaptionRate >= 0 ? autoCaptionRate : 0.15;
  const costPerSec = typeof autoCaptionCostRate === 'number' && autoCaptionCostRate >= 0 ? autoCaptionCostRate : 0.07;
  const overlayRatePerImg =
    typeof autoCaptionOverlayRate === 'number' && autoCaptionOverlayRate >= 0 ? autoCaptionOverlayRate : 0;
  const videoOverlayRatePerClip =
    typeof autoCaptionVideoOverlayRate === 'number' && autoCaptionVideoOverlayRate >= 0 ? autoCaptionVideoOverlayRate : 0;
  const aiCaptionRate =
    typeof autoCaptionAiRate === 'number' && autoCaptionAiRate >= 0 ? autoCaptionAiRate : 3.00;
  const aiRegenRate =
    typeof autoCaptionAiRegenRate === 'number' && autoCaptionAiRegenRate >= 0 ? autoCaptionAiRegenRate : 2;
  const aiRegenCostRate =
    typeof autoCaptionAiRegenCostRate === 'number' && autoCaptionAiRegenCostRate >= 0 ? autoCaptionAiRegenCostRate : 1.2;
  const sfxRate = 2.00;

  const [step, setStep] = useState<AppStep>('upload');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoFileSizeBytes, setVideoFileSizeBytes] = useState<number>(0);
  const [videoId, setVideoId] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoMetadata, setVideoMetadata] = useState<VideoMetadata | null>(null);
  const [words, setWords] = useState<WordItem[]>([]);
  const [overlays, setOverlays] = useState<ImageOverlayItem[]>([]);
  const latestOverlaysRef = React.useRef<ImageOverlayItem[]>(overlays);
  latestOverlaysRef.current = overlays;
  const [greenScreenBgClips, setGreenScreenBgClips] = useState<ImageOverlayItem[]>([]);
  const [style, setStyle] = useState<SubtitleStyle>(() => ({
    ...DEFAULT_STYLE,
    resolution: effectiveTierRank >= 1 ? DEFAULT_STYLE.resolution || '1080p' : '720p',
  }));
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderStage, setRenderStage] = useState<'processing' | 'waiting' | 'queued' | 'rendering' | 'completed' | 'failed'>('processing');
  const [renderStageMessage, setRenderStageMessage] = useState('Processing video...');
  const [renderQueuePosition, setRenderQueuePosition] = useState(0);
  const [readyVideo, setReadyVideo] = useState<{
    previewUrl: string;
    downloadUrl?: string;
    filename: string;
    metadata?: { title: string; tags: string; hashtags: string };
  } | null>(null);

  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiAnalyzeError, setAiAnalyzeError] = useState<string | null>(null);
  const [aiCacheVersion, setAiCacheVersion] = useState(0);
  const aiPlanCacheRef = React.useRef<Record<string, NonNullable<SubtitleStyle['aiCaptionPlan']>>>({});
  const isRenderingRef = React.useRef(false);
  const activeProjectIdRef = React.useRef<string | null>(null);
  const pendingDeviceSaveRef = React.useRef<SaveVideoInput | null>(null);
  const historySavedForUrlRef = React.useRef<string | null>(null);

  const [isMixingEnglish, setIsMixingEnglish] = useState(false);
  const pureWordsRef = React.useRef<WordItem[] | null>(null);
  const mixedWordsCacheRef = React.useRef<{ baseSig: string; words: WordItem[] } | null>(null);

  const [isAnalyzingEmoji, setIsAnalyzingEmoji] = useState(false);
  const [isAnalyzingOffers, setIsAnalyzingOffers] = useState(false);
  const [isAnalyzingPodcast, setIsAnalyzingPodcast] = useState(false);
  const [explainerAnalyzing, setExplainerAnalyzing] = useState(false);
  const [explainerAnalyzeError, setExplainerAnalyzeError] = useState<string | null>(null);
  const emojiCacheRef = React.useRef<{ sig: string; cues: NonNullable<SubtitleStyle['emojiCues']> } | null>(null);
  const offerCacheRef = React.useRef<{ sig: string; offers: NonNullable<SubtitleStyle['offerCues']> } | null>(null);
  const podcastCacheRef = React.useRef<{ sig: string; turns: NonNullable<SubtitleStyle['podcastTurns']> } | null>(null);
  const explainerPlanCacheRef = React.useRef<Record<string, NonNullable<SubtitleStyle['motionExplainerPlan']>>>({});
  const [pendingUploadPicker, setPendingUploadPicker] = useState<{
    file: File;
    isAudioFile: boolean;
    detectedDuration: number;
    voices: HistoryVoiceItem[];
  } | null>(null);

  const getWordIdsSig = (list: WordItem[]) =>
    list.map((w) => `${w.id}:${w.word}`).join('|');

  const remapAiPlanWords = (
    plan: NonNullable<SubtitleStyle['aiCaptionPlan']>,
    updatedWords: WordItem[]
  ): NonNullable<SubtitleStyle['aiCaptionPlan']> => {
    const map = new Map(updatedWords.map((w) => [w.id, w.word]));
    return {
      ...plan,
      blocks: plan.blocks.map((blk) => ({
        ...blk,
        words: blk.words.map((bw) => ({
          ...bw,
          word: map.get(bw.id) ?? bw.word,
        })),
      })),
    };
  };

  const remapPodcastTurnsWords = (
    turns: NonNullable<SubtitleStyle['podcastTurns']>,
    updatedWords: WordItem[]
  ): NonNullable<SubtitleStyle['podcastTurns']> => {
    const map = new Map(updatedWords.map((w) => [w.id, w.word]));
    return turns.map((t) => ({
      ...t,
      words: (t.words || []).map((tw) => ({
        ...tw,
        word: map.get(tw.id) ?? tw.word,
      })),
    }));
  };

  const applyWordsWithAiPlanSync = (nextWords: WordItem[], nextMixEnabled: boolean) => {
    setWords(nextWords);
    const updatedCache: Record<string, NonNullable<SubtitleStyle['aiCaptionPlan']>> = {};
    const aspect = getCurrentAspectType();
    Object.entries(aiPlanCacheRef.current).forEach(([k, plan]) => {
      const remapped = remapAiPlanWords(plan as any, nextWords);
      const nextKey = getWordsSignature(
        nextWords,
        aspect,
        overlays,
        remapped.format || 'small',
        remapped.popMode || 'auto'
      );
      updatedCache[k] = remapped;
      updatedCache[nextKey] = remapped;
    });
    aiPlanCacheRef.current = updatedCache;
    setAiCacheVersion((v) => v + 1);
    setStyle((prev) => ({
      ...prev,
      autoMixEnglish: nextMixEnabled,
      aiCaptionPlan: prev.aiCaptionPlan ? remapAiPlanWords(prev.aiCaptionPlan, nextWords) : prev.aiCaptionPlan,
      podcastTurns: prev.podcastTurns ? remapPodcastTurnsWords(prev.podcastTurns, nextWords) : prev.podcastTurns,
    }));
  };

  const handleToggleEmojiPop = async (enabled: boolean) => {
    if (!enabled) {
      setStyle((prev) => ({ ...prev, autoEmojiPop: false }));
      return;
    }
    if (effectiveTierRank < 2) {
      setErrorMessage('Auto Emoji Pop (AI) unlocks with the 3 Months Access Pass or 6 Months VIP.');
      onOpenAccessPass?.();
      return;
    }

    setStyle((prev) => ({ ...prev, autoEmojiPop: true }));
    if (words.length === 0 || isAnalyzingEmoji) return;

    const sig = getWordIdsSig(words);
    if (emojiCacheRef.current && emojiCacheRef.current.sig === sig) {
      setStyle((prev) => ({ ...prev, autoEmojiPop: true, emojiCues: emojiCacheRef.current!.cues }));
      return;
    }

    setIsAnalyzingEmoji(true);
    try {
      const activeOvs = overlays.filter((o) => o.wordIds.length > 0);
      const ovIntervals = resolveOverlayIntervals(activeOvs, words).map((o) => ({
        start: o.start,
        end: o.end,
      }));
      const { ok, data } = await safeFetchJson<{
        success?: boolean;
        errorCode?: string;
        cues?: NonNullable<SubtitleStyle['emojiCues']>;
      }>('/api/ai-emoji-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          words,
          overlays: ovIntervals,
        }),
      });
      if (data?.errorCode === 'ACCESS_PASS_REQUIRED' || data?.errorCode === 'ACCESS_PASS_UPGRADE_REQUIRED') {
        setStyle((prev) => ({ ...prev, autoEmojiPop: false }));
        onOpenAccessPass?.();
        return;
      }
      if (ok && data?.success && Array.isArray(data.cues)) {
        emojiCacheRef.current = { sig, cues: data.cues };
        setStyle((prev) => ({ ...prev, autoEmojiPop: true, emojiCues: data.cues }));
      }
    } catch (err) {
      console.warn('Emoji pop analysis failed gracefully (fallback ready):', err);
    } finally {
      setIsAnalyzingEmoji(false);
    }
  };

  const handleGenerateOfferCards = async (force = false) => {
    if (effectiveTierRank < 2) {
      setErrorMessage('Offer Card Mode unlocks with the 3 Months Access Pass or 6 Months VIP.');
      onOpenAccessPass?.();
      return;
    }
    if (words.length === 0 || isAnalyzingOffers) return;
    const sig = getWordIdsSig(words);
    if (!force && offerCacheRef.current && offerCacheRef.current.sig === sig) {
      setStyle((prev) => ({ ...prev, offerCues: offerCacheRef.current!.offers }));
      return;
    }

    setIsAnalyzingOffers(true);
    try {
      const { ok, data } = await safeFetchJson<{
        success?: boolean;
        errorCode?: string;
        offers?: NonNullable<SubtitleStyle['offerCues']>;
      }>('/api/ai-ecommerce-offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          words,
          duration: videoMetadata?.duration,
        }),
      });
      if (data?.errorCode === 'ACCESS_PASS_REQUIRED' || data?.errorCode === 'ACCESS_PASS_UPGRADE_REQUIRED') {
        onOpenAccessPass?.();
        return;
      }
      if (ok && data?.success && Array.isArray(data.offers)) {
        offerCacheRef.current = { sig, offers: data.offers };
        setStyle((prev) => ({ ...prev, offerCues: data.offers }));
      }
    } catch (err) {
      console.warn('Offer card analysis failed gracefully (fallback ready):', err);
    } finally {
      setIsAnalyzingOffers(false);
    }
  };

  const handleSplitPodcast = async (force = false) => {
    if (effectiveTierRank < 2) {
      setErrorMessage('Podcast Dual-Speaker Mode unlocks with the 3 Months Access Pass or 6 Months VIP.');
      onOpenAccessPass?.();
      return;
    }
    if (words.length === 0 || isAnalyzingPodcast) return;
    const sig = getWordIdsSig(words);
    if (!force && podcastCacheRef.current && podcastCacheRef.current.sig === sig) {
      setStyle((prev) => ({ ...prev, podcastTurns: podcastCacheRef.current!.turns }));
      return;
    }

    setIsAnalyzingPodcast(true);
    try {
      const { ok, data } = await safeFetchJson<{
        success?: boolean;
        errorCode?: string;
        turns?: NonNullable<SubtitleStyle['podcastTurns']>;
      }>('/api/ai-podcast-split', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          words,
        }),
      });
      if (data?.errorCode === 'ACCESS_PASS_REQUIRED' || data?.errorCode === 'ACCESS_PASS_UPGRADE_REQUIRED') {
        onOpenAccessPass?.();
        return;
      }
      if (ok && data?.success && Array.isArray(data.turns)) {
        podcastCacheRef.current = { sig, turns: data.turns };
        setStyle((prev) => ({ ...prev, podcastTurns: data.turns }));
      }
    } catch (err) {
      console.warn('Podcast split failed gracefully (fallback ready):', err);
    } finally {
      setIsAnalyzingPodcast(false);
    }
  };

  const handleToggleMixEnglish = async (enabled: boolean) => {
    if (isMixingEnglish) return;
    setErrorMessage(null);

    if (!enabled) {
      const restored = pureWordsRef.current && pureWordsRef.current.length === words.length
        ? pureWordsRef.current
        : words;
      applyWordsWithAiPlanSync(restored, false);
      return;
    }
    if (effectiveTierRank < 1) {
      setErrorMessage('Mix English Words unlocks with the 1 Month Access Pass or higher.');
      onOpenAccessPass?.();
      return;
    }

    const baseWords = pureWordsRef.current && pureWordsRef.current.length === words.length
      ? pureWordsRef.current
      : words;
    pureWordsRef.current = baseWords;
    const baseSig = getWordIdsSig(baseWords);

    if (mixedWordsCacheRef.current && mixedWordsCacheRef.current.baseSig === baseSig) {
      applyWordsWithAiPlanSync(mixedWordsCacheRef.current.words, true);
      return;
    }

    setIsMixingEnglish(true);
    try {
      const { ok, data } = await safeFetchJson<{
        success?: boolean;
        errorCode?: string;
        words?: WordItem[];
        error?: string;
      }>('/api/mix-english-words', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          words: baseWords,
        }),
      });

      if (data?.errorCode === 'ACCESS_PASS_REQUIRED' || data?.errorCode === 'ACCESS_PASS_UPGRADE_REQUIRED') {
        setStyle((prev) => ({ ...prev, autoMixEnglish: false }));
        onOpenAccessPass?.();
        throw new Error(data?.error || 'Active Access Pass required.');
      }

      if (!ok || !data?.success || !Array.isArray(data.words) || data.words.length === 0) {
        throw new Error(data?.error || 'Could not convert English words.');
      }

      mixedWordsCacheRef.current = { baseSig, words: data.words };
      applyWordsWithAiPlanSync(data.words, true);
    } catch (err: any) {
      console.error('Mix English words error:', err);
      setErrorMessage(toUserError(err?.message, [/access pass/i]));
      setStyle((prev) => ({ ...prev, autoMixEnglish: false }));
    } finally {
      setIsMixingEnglish(false);
    }
  };

  const getCurrentAspectType = (): '9:16' | '16:9' | '1:1' | '4:5' => {
    const rawAspect = videoMetadata?.aspectRatioType;
    return rawAspect === '16:9' || rawAspect === '1:1' || rawAspect === '4:5' ? rawAspect : '9:16';
  };

  const getWordsSignature = (
    wList: WordItem[],
    aspect: '9:16' | '16:9' | '1:1' | '4:5',
    ovList: ImageOverlayItem[] = [],
    format: AiCaptionFormat = 'small',
    popMode: AiCaptionPopMode = 'auto'
  ) =>
    `${aspect}::${format}::pops_${popMode}::${wList.map((w) => `${w.id}:${w.word}:${w.start.toFixed(2)}-${w.end.toFixed(2)}`).join('|')}::ov:${ovList.map((o) => `${o.id}:${o.wordIds.join(',')}:${o.animation}:${o.position}`).join('|')}`;

  const currentAspectType = getCurrentAspectType();
  const currentPopMode: AiCaptionPopMode = style.aiPopMode || 'auto';
  const currentFormatSelected: AiCaptionFormat = style.aiCaptionFormat || 'small';
  const isCurrentAiSelectionCached = React.useMemo(() => {
    void aiCacheVersion;
    return Boolean(
      aiPlanCacheRef.current[
        getWordsSignature(words, currentAspectType, overlays, currentFormatSelected, currentPopMode)
      ]
    );
  }, [words, currentAspectType, overlays, currentFormatSelected, currentPopMode, aiCacheVersion]);

  const hasGeneratedAiPlan = React.useMemo(() => {
    void aiCacheVersion;
    return Boolean(style.aiCaptionPlan || Object.keys(aiPlanCacheRef.current).length > 0);
  }, [style.aiCaptionPlan, aiCacheVersion]);

  const handleSelectAiFormat = (format: AiCaptionFormat) => {
    const popMode: AiCaptionPopMode = style.aiPopMode || 'auto';
    const cacheKey = getWordsSignature(words, getCurrentAspectType(), overlays, format, popMode);
    const cachedPlan = aiPlanCacheRef.current[cacheKey] || null;
    setAiAnalyzeError(null);
    setStyle((prev) => ({
      ...prev,
      animationMode: 'ai_animated',
      aiCaptionFormat: format,
      aiCaptionPlan: cachedPlan,
    }));
  };

  const handleSelectAiPopMode = (popMode: AiCaptionPopMode) => {
    const format: AiCaptionFormat = style.aiCaptionFormat || 'small';
    const cacheKey = getWordsSignature(words, getCurrentAspectType(), overlays, format, popMode);
    const cachedPlan = aiPlanCacheRef.current[cacheKey] || null;
    setAiAnalyzeError(null);
    setStyle((prev) => ({
      ...prev,
      animationMode: 'ai_animated',
      aiPopMode: popMode,
      aiCaptionPlan: cachedPlan,
    }));
  };

  const requestAiCaptionPlan = async (
    forceRegenerate = false,
    aspectOverride?: '9:16' | '16:9' | '1:1' | '4:5',
    formatOverride?: AiCaptionFormat,
    popModeOverride?: AiCaptionPopMode
  ) => {
    if (aiAnalyzing) return;
    if (effectiveTierRank < 3) {
      setAiAnalyzeError('6 Months VIP Access Pass required for AI Animated Captions.');
      onOpenAccessPass?.();
      return;
    }

    const targetAspect: '9:16' | '16:9' | '1:1' | '4:5' = aspectOverride || getCurrentAspectType();
    const targetFormat: AiCaptionFormat = formatOverride || style.aiCaptionFormat || 'small';
    const targetPopMode: AiCaptionPopMode = popModeOverride || style.aiPopMode || 'auto';

    if (words.length === 0) {
      setAiAnalyzeError('No words found to analyze.');
      return;
    }

    const cacheKey = getWordsSignature(words, targetAspect, overlays, targetFormat, targetPopMode);
    if (!forceRegenerate && aiPlanCacheRef.current[cacheKey]) {
      setAiAnalyzeError(null);
      setStyle((prev) => ({
        ...prev,
        animationMode: 'ai_animated',
        aiCaptionFormat: targetFormat,
        aiPopMode: targetPopMode,
        aiCaptionPlan: aiPlanCacheRef.current[cacheKey],
      }));
      return;
    }

    const hasGeneratedBefore =
      Boolean(style.aiCaptionPlan) || Object.keys(aiPlanCacheRef.current).length > 0;
    const isPaidRegenerate = Boolean(hasGeneratedBefore);
    const regenCharge = isPaidRegenerate ? Math.round(aiRegenRate * 100) / 100 : 0;

    if (!userId && (regenCharge > 0 || aiCaptionRate > 0)) {
      setAiAnalyzeError('Please sign in with Google to generate an AI caption variation.');
      onOpenAuthModal?.();
      return;
    }

    setAiAnalyzing(true);
    setAiAnalyzeError(null);
    let creditHold: UpfrontCreditHold | null = null;

    try {
      // Check live database balance directly for initial free-pass-covered AI preview or paid regenerate
      if (regenCharge === 0 && aiCaptionRate > 0 && userId) {
        const liveRes = await getLiveUserCreditsFromServer(userId);
        if (!liveRes.ok) {
          setAiAnalyzeError(GENERIC_USER_ERROR);
          return;
        }
        if (liveRes.credits < aiCaptionRate) {
          setAiAnalyzeError(
            `AI Animated Caption requires ${aiCaptionRate.toFixed(2)} Credits. Current balance: ${liveRes.credits.toFixed(2)} Credits.`
          );
          onOpenAddCredits?.();
          return;
        }
      }

      // Upfront atomic balance check & deduction immediately on clicking Regenerate
      if (regenCharge > 0 && userId) {
        creditHold = await holdUserCreditsUpfront(userId, regenCharge);
        if (!creditHold.charged) {
          if (creditHold.reason === 'insufficient_credits') {
            const liveBal = creditHold.previousBalance ?? userCredits;
            setAiAnalyzeError(
              `Generating another AI Caption requires ${regenCharge.toFixed(2)} Credits. Current balance: ${liveBal.toFixed(2)} Credits.`
            );
            onOpenAddCredits?.();
          } else {
            setAiAnalyzeError(GENERIC_USER_ERROR);
          }
          return;
        }
      }

      const activeOverlays = overlays.filter((o) => o.wordIds.length > 0);
      const resolvedOverlays = resolveOverlayIntervals(activeOverlays, words).map((o) => ({
        start: o.start,
        end: o.end,
      }));

      const { ok, data } = await safeFetchJson<{
        success?: boolean;
        errorCode?: string;
        plan?: NonNullable<SubtitleStyle['aiCaptionPlan']>;
        error?: string;
      }>('/api/ai-caption-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          words,
          aspectRatio: targetAspect,
          format: targetFormat,
          popMode: targetPopMode,
          duration: videoMetadata?.duration,
          overlays: resolvedOverlays,
        }),
      });

      if (data?.errorCode === 'ACCESS_PASS_REQUIRED' || data?.errorCode === 'ACCESS_PASS_UPGRADE_REQUIRED') {
        onOpenAccessPass?.();
      }
      if (!ok || !data?.success || !data?.plan) {
        throw new Error(data?.error || 'Could not generate AI caption layout.');
      }

      // Commit upfront charge upon successful AI caption plan generation
      creditHold?.commit();

      if (regenCharge > 0 && userId) {
        const regenCost = Math.round(aiRegenCostRate * 100) / 100;
        const regenProfit = Math.max(0, Math.round((regenCharge - regenCost) * 100) / 100);
        const popLabel =
          targetPopMode === 'single_line'
            ? ' · Single Line'
            : targetPopMode === '1'
            ? ' · 1 Pop'
            : targetPopMode === '2'
            ? ' · 2 Pops'
            : targetPopMode === '3'
            ? ' · 3 Pops'
            : '';
        void saveGenerationHistory({
          id: `ac_regen_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: 'auto_caption',
          model: `Auto Caption (AI Regenerate · ${targetFormat === 'large' ? 'Large' : targetFormat === 'medium' ? 'Medium' : 'Small'}${popLabel})`,
          userId,
          userEmail: userEmail || '',
          duration: Math.round(videoMetadata?.duration || 0),
          cost: regenCost,
          charge: regenCharge,
          profit: regenProfit,
          isPaid: true,
          status: 'completed',
        });
      }

      aiPlanCacheRef.current[cacheKey] = data.plan;
      setAiCacheVersion((v) => v + 1);
      setStyle((prev) => ({
        ...prev,
        animationMode: 'ai_animated',
        aiCaptionFormat: targetFormat,
        aiPopMode: targetPopMode,
        aiCaptionPlan: data.plan,
      }));
    } catch (err: any) {
      console.error('AI caption plan error:', err);
      const refunded = creditHold?.charged
        ? await creditHold.refund('AI caption plan API failed')
        : false;
      if (regenCharge > 0 && userId) {
        void saveGenerationHistory({
          id: `ac_regen_err_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: 'auto_caption',
          model: `Auto Caption (AI Regenerate · ${targetFormat === 'large' ? 'Large' : targetFormat === 'medium' ? 'Medium' : 'Small'})`,
          userId,
          userEmail: userEmail || '',
          duration: Math.round(videoMetadata?.duration || 0),
          cost: 0,
          charge: 0,
          profit: 0,
          isPaid: false,
          status: 'failed',
          errorMessage: err?.message || 'AI caption regenerate failed (refunded)',
        });
      }
      const safeErr = toUserError(err?.message, [/insufficient credits/i, /access pass/i]);
      setAiAnalyzeError(
        refunded && safeErr === GENERIC_USER_ERROR ? `${GENERIC_USER_ERROR} (Credits refunded)` : safeErr
      );
    } finally {
      setAiAnalyzing(false);
    }
  };

  const isClaudeMotionGraphicsMode =
    style.motionExplainerDirector?.claudeCodedMotion !== false;
  const EXPLAINER_REGEN_RATE = estimateMotionExplainerPlanRate(
    words.length,
    isClaudeMotionGraphicsMode
  );
  const EXPLAINER_ASSET_UNIT_RATE = 1.00;
  const EXPLAINER_ASSET_UNIT_COST = 0.60;

  const [explainerAssetGenerating, setExplainerAssetGenerating] = useState(false);
  const [explainerAssetProgress, setExplainerAssetProgress] = useState<{
    done: number;
    total: number;
    activeKeys: string[];
  }>({ done: 0, total: 0, activeKeys: [] });
  const [explainerAssetError, setExplainerAssetError] = useState<string | null>(null);
  const explainerAssetGeneratingRef = React.useRef(false);
  const explainerRegenSeedRef = React.useRef(1);

  const buildExplainerCacheKey = (targetAspect: '9:16' | '16:9' | '1:1' | '4:5') => {
    const dir = style.motionExplainerDirector;
    const mixFlag = Boolean(dir?.selectiveMixMode);
    const gsFlag = Boolean(style.useGreenScreen);
    const lockStaticFlag = Boolean(dir?.lockStaticPresenter);
    const use3dFlag = Boolean(dir?.use3dLayouts);
    const codedFlag = dir?.claudeCodedMotion !== false;
    const dirEnabledFlag = dir?.enabled !== false;
    return `${targetAspect}::dir=${dirEnabledFlag}::coded=${codedFlag}::mix=${mixFlag}::3d=${use3dFlag}::gs=${gsFlag}::static=${lockStaticFlag}::${getWordIdsSig(words)}`;
  };

  const requestMotionExplainerPlan = async (forceRegenerate = true) => {
    if (explainerAnalyzing) return;
    if (effectiveTierRank < 3) {
      setExplainerAnalyzeError('AI Motion Explainer unlocks exclusively with the 6 Months VIP Access Pass.');
      onOpenAccessPass?.();
      return;
    }
    if (words.length === 0) {
      setExplainerAnalyzeError('No transcript words found to analyze.');
      return;
    }
    const targetAspect = getCurrentAspectType();
    const cacheKey = buildExplainerCacheKey(targetAspect);
    const hasGeneratedBefore = Boolean(
      style.motionExplainerPlan?.scenes?.length || explainerPlanCacheRef.current[cacheKey]
    );

    const mergedSavedAssets = harvestAssetsFromPlan(
      style.explainerSavedAssets,
      style.motionExplainerPlan,
      words
    );

    const planCharge = EXPLAINER_REGEN_RATE;
    const actionLabel = hasGeneratedBefore ? 'Regenerating' : 'Generating';
    const historyActionLabel = hasGeneratedBefore ? 'Regenerate' : 'Generate';

    if (!userId) {
      onOpenAuthModal?.();
      return;
    }

    setExplainerAnalyzing(true);
    setExplainerAnalyzeError(null);
    let creditHold: UpfrontCreditHold | null = null;

    try {
      creditHold = await holdUserCreditsUpfront(userId, planCharge);
      if (!creditHold.charged) {
        if (creditHold.reason === 'insufficient_credits') {
          const liveBal = creditHold.previousBalance ?? userCredits;
          setExplainerAnalyzeError(
            `${actionLabel} AI Motion Graphics requires ${planCharge.toFixed(2)} Credits. Current balance: ${liveBal.toFixed(2)} Credits.`
          );
          onOpenAddCredits?.();
        } else {
          setExplainerAnalyzeError(GENERIC_USER_ERROR);
        }
        return;
      }

      const preservedSlotHints = buildPreservedSlotHints(mergedSavedAssets);
      const isActualRegenerate = Boolean(forceRegenerate && hasGeneratedBefore);
      const variationSeed = isActualRegenerate
        ? explainerRegenSeedRef.current++ + (Date.now() % 997)
        : 1;
      const currentActivePlan =
        style.motionExplainerPlan || explainerPlanCacheRef.current[cacheKey];
      const previousPlanHint =
        isActualRegenerate && currentActivePlan?.scenes?.length
          ? {
              recommendedTheme: currentActivePlan.recommendedTheme,
              recommendedFont: currentActivePlan.recommendedFont,
              scenes: currentActivePlan.scenes.slice(0, 14).map((sc) => ({
                title: sc.title,
                template: sc.template,
                paletteId: sc.paletteId,
                shotMode: sc.shotMode,
                fontFamily: sc.fontFamily,
                enterAnim: sc.enterAnim,
                layout3d: sc.layout3d,
                slotIconIds: (sc.slots || [])
                  .map((sl) => sl.iconId)
                  .filter((id): id is string => Boolean(id))
                  .slice(0, 6),
              })),
            }
          : undefined;

      const { ok, data } = await safeFetchJson<{
        success?: boolean;
        errorCode?: string;
        plan?: NonNullable<SubtitleStyle['motionExplainerPlan']>;
        billing?: MotionExplainerPlanBilling;
        error?: string;
      }>('/api/motion-explainer-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          words,
          aspectRatio: targetAspect,
          duration: videoMetadata?.duration,
          box: style.motionExplainerBox,
          isRegenerate: isActualRegenerate,
          variationSeed,
          ...(previousPlanHint ? { previousPlan: previousPlanHint } : {}),
          directorConfig: style.motionExplainerDirector,
          useGreenScreen: Boolean(style.useGreenScreen),
          isAudioSource: Boolean(style.isAudioSource),
          ...(preservedSlotHints.length > 0 ? { preservedSlotHints } : {}),
        }),
      });

      if (data?.errorCode === 'ACCESS_PASS_REQUIRED' || data?.errorCode === 'ACCESS_PASS_UPGRADE_REQUIRED') {
        onOpenAccessPass?.();
      }
      if (!ok || !data?.success || !data?.plan) {
        throw new Error(data?.error || 'Could not generate AI Motion Explainer.');
      }

      // Settle exact billing: Gemini Explainer stays 3.00 Credits; Claude Motion Graphics charges actual API Cost + 30% Margin
      const serverBilling = data.billing;
      const maxAvailableBal =
        typeof creditHold?.previousBalance === 'number' && creditHold.previousBalance > 0
          ? creditHold.previousBalance
          : planCharge;
      const settledCharge =
        serverBilling && Number.isFinite(serverBilling.chargeCredits) && serverBilling.chargeCredits > 0
          ? Math.min(maxAvailableBal, Math.round(serverBilling.chargeCredits * 100) / 100)
          : planCharge;
      const settledCost =
        serverBilling && Number.isFinite(serverBilling.apiCostCredits) && serverBilling.apiCostCredits >= 0
          ? Math.round(serverBilling.apiCostCredits * 100) / 100
          : isClaudeMotionGraphicsMode
          ? Math.round((settledCharge / 1.3) * 100) / 100
          : EXPLAINER_GEMINI_COST_CREDITS;
      const settledProfit = Math.max(0, Math.round((settledCharge - settledCost) * 100) / 100);

      if (Math.abs(settledCharge - planCharge) < 0.01) {
        creditHold?.commit();
      } else {
        await creditHold?.refund('Settling exact token-based charge');
        await deductUserCredits(userId, settledCharge);
      }

      const modeHistoryTitle =
        serverBilling?.mode === 'motion_graphics_claude'
          ? 'Claude Motion Graphics'
          : isClaudeMotionGraphicsMode
          ? 'AI Motion Graphics'
          : 'AI Explainer (Gemini)';

      void saveGenerationHistory({
        id: `ac_explainer_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'auto_caption',
        model: `Auto Caption (${modeHistoryTitle} ${historyActionLabel} · ${settledCharge.toFixed(2)} Credits)`,
        userId,
        userEmail: userEmail || '',
        duration: Math.round(videoMetadata?.duration || 0),
        cost: settledCost,
        charge: settledCharge,
        profit: settledProfit,
        isPaid: true,
        status: 'completed',
      });

      const hydratedPlan =
        reapplySavedAssetsToExplainerPlan(data.plan, mergedSavedAssets, words) || data.plan;
      explainerPlanCacheRef.current[cacheKey] = hydratedPlan;
      setStyle((prev) => {
        const latestVault = harvestAssetsFromPlan(
          prev.explainerSavedAssets,
          prev.motionExplainerPlan,
          words
        );
        const finalPlan =
          reapplySavedAssetsToExplainerPlan(data.plan, latestVault, words) || hydratedPlan;
        explainerPlanCacheRef.current[cacheKey] = finalPlan;
        return {
          ...prev,
          animationMode: 'motion_explainer',
          motionExplainerPlan: finalPlan,
          explainerSavedAssets: latestVault,
          fontFamily: finalPlan?.recommendedFont || prev.fontFamily || 'Anek Bangla',
          motionExplainerTheme:
            finalPlan?.recommendedTheme || prev.motionExplainerTheme || 'glass_dark',
        };
      });
    } catch (err: any) {
      console.error('Motion explainer plan error:', err);
      const refunded = creditHold?.charged
        ? await creditHold.refund(`AI Motion Explainer ${historyActionLabel.toLowerCase()} failed`)
        : false;

      void saveGenerationHistory({
        id: `ac_explainer_err_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'auto_caption',
        model: `Auto Caption (AI Motion Explainer ${historyActionLabel})`,
        userId,
        userEmail: userEmail || '',
        duration: Math.round(videoMetadata?.duration || 0),
        cost: 0,
        charge: 0,
        profit: 0,
        isPaid: false,
        status: 'failed',
        errorMessage: err?.message || `Motion explainer ${historyActionLabel.toLowerCase()} failed (refunded)`,
      });

      const safeErr = toUserError(err?.message, [/insufficient credits/i, /access pass/i]);
      setExplainerAnalyzeError(
        refunded && safeErr === GENERIC_USER_ERROR
          ? `${GENERIC_USER_ERROR} (${planCharge.toFixed(2)} Credits refunded)`
          : safeErr
      );
    } finally {
      setExplainerAnalyzing(false);
    }
  };

  const handleGenerateExplainerAssets = async (
    requests: ExplainerAssetGenerateRequest[]
  ): Promise<{ succeededKeys: string[]; failedKeys: string[] }> => {
    if (explainerAssetGeneratingRef.current || requests.length === 0) {
      return { succeededKeys: [], failedKeys: [] };
    }

    if (effectiveTierRank < 3) {
      setExplainerAssetError('AI Icon & Image Auto-Generate requires the 6 Months VIP Access Pass.');
      onOpenAccessPass?.();
      return { succeededKeys: [], failedKeys: requests.map((r) => r.key) };
    }

    if (!userId) {
      setExplainerAssetError('Please sign in with Google to auto-generate icons and images.');
      onOpenAuthModal?.();
      return { succeededKeys: [], failedKeys: requests.map((r) => r.key) };
    }

    const totalRequestedCost = Number((requests.length * EXPLAINER_ASSET_UNIT_RATE).toFixed(2));
    const preCheck = await holdUserCreditsUpfront(userId, totalRequestedCost);
    if (!preCheck.charged) {
      if (preCheck.reason === 'insufficient_credits') {
        const liveBal = preCheck.previousBalance ?? userCredits;
        setExplainerAssetError(
          `Insufficient credits. Generating ${requests.length} item${
            requests.length > 1 ? 's' : ''
          } requires ${totalRequestedCost.toFixed(2)} Credits (${EXPLAINER_ASSET_UNIT_RATE.toFixed(
            2
          )} Credit/item). Current balance: ${liveBal.toFixed(2)} Credits.`
        );
        onOpenAddCredits?.();
      } else {
        setExplainerAssetError(GENERIC_USER_ERROR);
      }
      return { succeededKeys: [], failedKeys: requests.map((r) => r.key) };
    }
    // Pre-check only verifies live balance; we settle once after counting succeeded generations.
    void preCheck.refund();

    explainerAssetGeneratingRef.current = true;
    setExplainerAssetGenerating(true);
    setExplainerAssetError(null);
    setExplainerAssetProgress({ done: 0, total: requests.length, activeKeys: [] });

    const succeededKeys: string[] = [];
    const failedKeys: string[] = [];
    let firstFailureMessage: string | null = null;
    let nextIdx = 0;

    const runWorker = async () => {
      while (true) {
        const idx = nextIdx++;
        if (idx >= requests.length) break;
        const item = requests[idx];

        setExplainerAssetProgress((prev) => ({
          ...prev,
          activeKeys: prev.activeKeys.includes(item.key)
            ? prev.activeKeys
            : [...prev.activeKeys, item.key],
        }));

        try {
          const { ok, status, data } = await safeFetchJson<{
            success?: boolean;
            dataUrl?: string;
            error?: string;
            errorCode?: string;
          }>('/api/generate-explainer-asset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              prompt: item.prompt,
              isLarge: item.isLarge,
              widthPx: item.widthPx,
              heightPx: item.heightPx,
              aspectRatio: item.aspectRatio,
            }),
          });

          if (
            status === 403 &&
            (data?.errorCode === 'ACCESS_PASS_REQUIRED' ||
              data?.errorCode === 'ACCESS_PASS_UPGRADE_REQUIRED')
          ) {
            onOpenAccessPass?.();
          }

          if (!ok || !data?.success || !data?.dataUrl) {
            throw new Error(data?.error || 'Could not generate image for this slot.');
          }

          const optimized = await compressCustomSlotPng(
            data.dataUrl,
            1280
          );

          setStyle((prev) => {
            const plan = prev.motionExplainerPlan;
            if (!plan || !Array.isArray(plan.scenes)) return prev;
            const targetScene = plan.scenes[item.sceneIdx];
            const targetSlot = targetScene?.slots?.[item.slotIdx];
            if (!targetScene || !targetSlot) return prev;

            const nextScenes = plan.scenes.map((sc, si) => {
              if (si !== item.sceneIdx) return sc;
              const nextSlots = sc.slots.map((sl, sli) =>
                sli !== item.slotIdx
                  ? sl
                  : {
                      ...sl,
                      customImageDataUrl: optimized.dataUrl,
                      customImageWidth: optimized.width,
                      customImageHeight: optimized.height,
                      needsCustomPng: true,
                      recommendedMediaSize: 'large' as const,
                    }
              );
              let nextTemplate = sc.template;
              if (
                item.isLarge &&
                nextSlots.length === 1 &&
                nextTemplate !== 'stat_highlight' &&
                nextTemplate !== 'donut_gauge' &&
                nextTemplate !== 'quote_card' &&
                nextTemplate !== 'progress_meter'
              ) {
                nextTemplate = 'image_showcase';
              }
              return { ...sc, template: nextTemplate, slots: nextSlots };
            });

            const nextSavedAssets = upsertExplainerSavedAsset(prev.explainerSavedAssets, {
              scene: targetScene,
              slotIdx: item.slotIdx,
              words,
              customImageDataUrl: optimized.dataUrl,
              customImageWidth: optimized.width,
              customImageHeight: optimized.height,
              recommendedMediaSize: item.isLarge ? 'large' : 'icon',
            });

            return {
              ...prev,
              motionExplainerPlan: { ...plan, scenes: nextScenes },
              explainerSavedAssets: nextSavedAssets,
            };
          });

          succeededKeys.push(item.key);
        } catch (err: any) {
          console.error('Explainer asset generation failed:', item.label, err);
          failedKeys.push(item.key);
          if (!firstFailureMessage) {
            firstFailureMessage = toUserError(err?.message, [
              /access pass/i,
              /insufficient credits/i,
              /rate limit/i,
            ]);
          }
        } finally {
          setExplainerAssetProgress((prev) => ({
            done: Math.min(prev.total, prev.done + 1),
            total: prev.total,
            activeKeys: prev.activeKeys.filter((k) => k !== item.key),
          }));
        }
      }
    };

    try {
      const concurrency = Math.min(3, requests.length);
      await Promise.all(Array.from({ length: concurrency }, () => runWorker()));
    } finally {
      if (succeededKeys.length > 0 && userId) {
        const finalCharge = Number((succeededKeys.length * EXPLAINER_ASSET_UNIT_RATE).toFixed(2));
        const finalCost = Number((succeededKeys.length * EXPLAINER_ASSET_UNIT_COST).toFixed(2));
        const finalProfit = Number((finalCharge - finalCost).toFixed(2));

        const settleHold = await holdUserCreditsUpfront(userId, finalCharge);
        if (settleHold.charged) {
          settleHold.commit();
        }

        void saveGenerationHistory({
          id: `ac_assets_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: 'auto_caption',
          model: `Auto Caption (GPT Image 1 Mini Low × ${succeededKeys.length})`,
          userId,
          userEmail: userEmail || '',
          duration: Math.round(videoMetadata?.duration || 0),
          cost: finalCost,
          charge: finalCharge,
          profit: finalProfit,
          isPaid: true,
          status: 'completed',
        });
      }

      if (failedKeys.length > 0) {
        if (succeededKeys.length > 0) {
          setExplainerAssetError(
            `${succeededKeys.length} generated (${(
              succeededKeys.length * EXPLAINER_ASSET_UNIT_RATE
            ).toFixed(2)} Credits charged), ${
              failedKeys.length
            } failed (not charged — still checked for retry).`
          );
        } else {
          setExplainerAssetError(firstFailureMessage || GENERIC_USER_ERROR);
        }
      }

      explainerAssetGeneratingRef.current = false;
      setExplainerAssetGenerating(false);
    }

    return { succeededKeys, failedKeys };
  };

  const handleAspectSelect = (targetType: '9:16' | '16:9' | '1:1' | '4:5') => {
    const newMeta = overrideVideoAspect(videoMetadata, targetType);
    setVideoMetadata(newMeta);
    const rec = getRecommendedStyleForAspectRatio(newMeta);
    const currentFormat: AiCaptionFormat = style.aiCaptionFormat || 'small';
    const activePopMode: AiCaptionPopMode = style.aiPopMode || 'auto';
    const nextCacheKey = getWordsSignature(words, targetType, overlays, currentFormat, activePopMode);
    const cachedForNewAspect = aiPlanCacheRef.current[nextCacheKey] || null;
    const explainerKey = buildExplainerCacheKey(targetType);
    const cachedExplainer = explainerPlanCacheRef.current[explainerKey] || null;
    setStyle((prev) => {
      const isGs = prev.animationMode === 'green_screen';
      const rawOldAspect = videoMetadata?.aspectRatioType;
      const oldAspect: '9:16' | '16:9' | '1:1' | '4:5' =
        rawOldAspect === '16:9' || rawOldAspect === '1:1' || rawOldAspect === '4:5'
          ? rawOldAspect
          : '9:16';
      const adaptedBox = adaptExplainerBoxToAspectRatio(prev.motionExplainerBox, oldAspect, targetType);
      const basePlan =
        reapplySavedAssetsToExplainerPlan(
          cachedExplainer || prev.motionExplainerPlan,
          prev.explainerSavedAssets,
          words
        ) ||
        cachedExplainer ||
        prev.motionExplainerPlan;
      const adaptedPlan = adaptExplainerPlanToAspectRatio(basePlan, oldAspect, targetType);

      return {
        ...prev,
        fontSize: isGs
          ? Math.max(80, prev.fontSize || 88)
          : prev.animationMode === 'top_headline'
          ? prev.fontSize || 60
          : rec.fontSize,
        wordsPerScreen:
          prev.animationMode === 'top_headline'
            ? Math.max(3, prev.wordsPerScreen || 3)
            : prev.wordsPerScreen || rec.wordsPerScreen,
        position:
          prev.animationMode === 'top_headline'
            ? 'top'
            : prev.position || rec.position,
        animationMode: isGs
          ? 'green_screen'
          : targetType === '9:16'
          ? prev.animationMode || 'standard'
          : prev.animationMode === 'ring' || prev.animationMode === 'note'
          ? 'standard'
          : prev.animationMode || 'standard',
        aiCaptionPlan: prev.animationMode === 'ai_animated' ? cachedForNewAspect : prev.aiCaptionPlan,
        motionExplainerPlan: adaptedPlan,
        motionExplainerBox: adaptedBox,
      };
    });
  };
  
  const [hasGroqKey, setHasGroqKey] = useState(false);
  const [processingProgress, setProcessingProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [needsVideoReattach, setNeedsVideoReattach] = useState(false);
  const [isReattachingVideo, setIsReattachingVideo] = useState(false);
  const reattachVideoInputRef = React.useRef<HTMLInputElement | null>(null);

  const detachFileIntoMemory = React.useCallback(async (file: File): Promise<File> => {
    if (file.size > 35 * 1024 * 1024) {
      return file;
    }
    try {
      const ab = await Promise.race<ArrayBuffer>([
        file.arrayBuffer(),
        new Promise<ArrayBuffer>((_, reject) =>
          setTimeout(() => reject(new Error('File read timeout')), 12000)
        ),
      ]);
      if (ab && ab.byteLength > 0) {
        const lowerName = (file.name || '').toLowerCase();
        const mimeFallback =
          lowerName.endsWith('.mp3') || lowerName.endsWith('.mpeg')
            ? 'audio/mpeg'
            : lowerName.endsWith('.wav')
            ? 'audio/wav'
            : lowerName.endsWith('.m4a')
            ? 'audio/mp4'
            : lowerName.endsWith('.aac')
            ? 'audio/aac'
            : lowerName.endsWith('.ogg') || lowerName.endsWith('.opus')
            ? 'audio/ogg'
            : lowerName.endsWith('.flac')
            ? 'audio/flac'
            : 'video/mp4';
        return new File([ab], file.name || 'video.mp4', {
          type: file.type || mimeFallback,
          lastModified: file.lastModified || Date.now(),
        });
      }
    } catch {}
    return file;
  }, []);

  const resolveRecoverableVideoFile = React.useCallback(async (): Promise<File | null> => {
    if (videoFile && videoFile.size > 0) {
      try {
        const probe = await videoFile.slice(0, 64).arrayBuffer();
        if (probe && probe.byteLength > 0) {
          return await detachFileIntoMemory(videoFile);
        }
      } catch {}
    }
    if (videoUrl && (videoUrl.startsWith('blob:') || videoUrl.startsWith('data:'))) {
      try {
        const res = await fetch(videoUrl);
        if (res.ok) {
          const blob = await res.blob();
          if (blob && blob.size > 0) {
            const isAud = blob.type.toLowerCase().startsWith('audio/') || Boolean(style.isAudioSource);
            const fallbackName = videoFile?.name || (isAud ? (blob.type.includes('wav') ? 'voice.wav' : 'voice.mp3') : 'video.mp4');
            return new File([blob], fallbackName, {
              type: blob.type || (isAud ? 'audio/mpeg' : 'video/mp4'),
              lastModified: Date.now(),
            });
          }
        }
      } catch {}
    }
    return null;
  }, [videoFile, videoUrl, style.isAudioSource, detachFileIntoMemory]);

  // Keep Free Tier locked to 720p HD export resolution by default
  useEffect(() => {
    if (effectiveTierRank < 1 && style.resolution !== '720p') {
      setStyle((prev) => (prev.resolution === '720p' ? prev : { ...prev, resolution: '720p' }));
    }
  }, [effectiveTierRank, style.resolution]);

  // Check backend environment status on mount + keep connection/session alive while browser stays open idle
  useEffect(() => {
    safeFetchJson<{ hasGroqKey?: boolean }>('/api/status')
      .then(({ ok, data }) => {
        if (ok && data && data.hasGroqKey) {
          setHasGroqKey(true);
        }
      })
      .catch((err) => {
        console.warn('Could not reach /api/status', err);
      });

    let lastPingAt = Date.now();
    const runKeepAlive = async (force = false) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (!force && now - lastPingAt < 30000) return;
      lastPingAt = now;
      const res = await wakeUpConnection(6000);
      if (res.sessionExpired) {
        console.warn('Keep-alive noticed non-JSON ping response.');
      }
    };

    // Periodic gentle 60s heartbeat keeps proxy tunnel & HTTP/2 socket warm while tab stays open
    const heartbeatTimer = setInterval(() => {
      void runKeepAlive(true);
    }, 60000);

    let lastWakeTimestamp = 0;
    const handleWakeEvent = () => {
      if (document.visibilityState === 'visible') {
        const now = Date.now();
        // Throttle wake calls from tab switching / screen toggling to at most once per 30s
        if (now - lastWakeTimestamp > 30000) {
          lastWakeTimestamp = now;
          void runKeepAlive(true);
        }
      }
    };

    document.addEventListener('visibilitychange', handleWakeEvent);
    window.addEventListener('focus', handleWakeEvent);
    window.addEventListener('pageshow', handleWakeEvent);
    window.addEventListener('online', handleWakeEvent);

    return () => {
      clearInterval(heartbeatTimer);
      document.removeEventListener('visibilitychange', handleWakeEvent);
      window.removeEventListener('focus', handleWakeEvent);
      window.removeEventListener('pageshow', handleWakeEvent);
      window.removeEventListener('online', handleWakeEvent);
    };
  }, []);

  // Auto-save active Auto Caption session (max 3 projects kept in local storage + IndexedDB)
  const buildProjectSnapshot = React.useCallback(() => {
    if ((step !== 'review_text' && step !== 'select_style') || words.length === 0) {
      return null;
    }
    if (!activeProjectIdRef.current) {
      activeProjectIdRef.current = `proj_${videoId || Date.now()}`;
    }
    const cleanFilename = videoFile?.name?.replace(/\.[^/.]+$/, '') || '';
    const wordsPreview = words.slice(0, 5).map((w) => w.word).join(' ').trim();
    const title = cleanFilename || wordsPreview || `Auto Caption (${Math.round(videoMetadata?.duration || 0)}s)`;

    return {
      payload: {
        id: activeProjectIdRef.current,
        title,
        step: step as 'review_text' | 'select_style',
        videoId,
        videoUrl: videoUrl && !videoUrl.startsWith('blob:') ? getApiUrl(videoUrl) : (videoId ? getApiUrl(`/api/video?id=video_${videoId}`) : null),
        videoFilename: videoFile?.name || cleanFilename || undefined,
        videoFileSizeBytes,
        videoMetadata,
        words,
        overlays,
        greenScreenBgClips,
        style,
      },
      file: videoFile,
    };
  }, [
    step,
    words,
    videoId,
    videoUrl,
    videoFile,
    videoFileSizeBytes,
    videoMetadata,
    overlays,
    greenScreenBgClips,
    style,
  ]);

  const latestSnapshotRef = React.useRef<ReturnType<typeof buildProjectSnapshot>>(null);
  latestSnapshotRef.current = buildProjectSnapshot();
  const latestUserIdRef = React.useRef<string | null | undefined>(userId);
  latestUserIdRef.current = userId;
  const prevAuthUserIdRef = React.useRef<string | null>(userId || null);

  useEffect(() => {
    if (prevAuthUserIdRef.current && prevAuthUserIdRef.current !== (userId || null)) {
      return;
    }
    const snap = buildProjectSnapshot();
    if (!snap) return;

    const timer = setTimeout(() => {
      void saveRecentProject(snap.payload, snap.file, userId ?? null);
    }, 500);

    return () => clearTimeout(timer);
  }, [buildProjectSnapshot, userId]);

  useEffect(() => {
    const flushSave = () => {
      const snap = latestSnapshotRef.current;
      if (snap) {
        void saveRecentProject(snap.payload, snap.file, latestUserIdRef.current ?? null);
      }
    };
    window.addEventListener('pagehide', flushSave);
    window.addEventListener('beforeunload', flushSave);
    return () => {
      window.removeEventListener('pagehide', flushSave);
      window.removeEventListener('beforeunload', flushSave);
    };
  }, []);

  // Restore a saved Recent Project to the exact step & edits
  useEffect(() => {
    if (!pendingRecentProject) return;

    if (videoUrl && videoUrl.startsWith('blob:')) {
      URL.revokeObjectURL(videoUrl);
    }

    activeProjectIdRef.current = pendingRecentProject.id;
    const restoredFile = pendingRecentProject.videoFile || null;
    const restoredUrl = restoredFile
      ? URL.createObjectURL(restoredFile)
      : pendingRecentProject.videoUrl
        ? getApiUrl(pendingRecentProject.videoUrl)
        : (pendingRecentProject.videoId ? getApiUrl(`/api/video?id=video_${pendingRecentProject.videoId}`) : null);

    setVideoFile(restoredFile);
    setVideoFileSizeBytes(pendingRecentProject.videoFileSizeBytes || restoredFile?.size || 0);
    setVideoId(pendingRecentProject.videoId || null);
    setVideoUrl(restoredUrl);
    setVideoMetadata(pendingRecentProject.videoMetadata || null);

    const restoredWords = Array.isArray(pendingRecentProject.words) ? pendingRecentProject.words : [];
    setWords(restoredWords);
    pureWordsRef.current = restoredWords;
    mixedWordsCacheRef.current = null;
    emojiCacheRef.current = null;
    offerCacheRef.current = null;
    podcastCacheRef.current = null;

    setOverlays(Array.isArray(pendingRecentProject.overlays) ? pendingRecentProject.overlays : []);
    setGreenScreenBgClips(
      Array.isArray(pendingRecentProject.greenScreenBgClips)
        ? pendingRecentProject.greenScreenBgClips
        : []
    );

    const restoredStyle: SubtitleStyle = {
      ...DEFAULT_STYLE,
      ...(pendingRecentProject.style || {}),
      resolution:
        effectiveTierRank >= 1
          ? pendingRecentProject.style?.resolution || DEFAULT_STYLE.resolution || '1080p'
          : '720p',
    };
    setStyle(restoredStyle);

    // Populate AI / Explainer plan caches if already present on the saved project
    aiPlanCacheRef.current = {};
    explainerPlanCacheRef.current = {};
    const aspectRaw = pendingRecentProject.videoMetadata?.aspectRatioType;
    const aspectKey: '9:16' | '16:9' | '1:1' | '4:5' =
      aspectRaw === '16:9' || aspectRaw === '1:1' || aspectRaw === '4:5' ? aspectRaw : '9:16';

    if (restoredStyle.aiCaptionPlan && restoredWords.length > 0) {
      const aiKey = getWordsSignature(
        restoredWords,
        aspectKey,
        pendingRecentProject.overlays || [],
        restoredStyle.aiCaptionPlan.format || restoredStyle.aiCaptionFormat || 'small',
        restoredStyle.aiCaptionPlan.popMode || restoredStyle.aiPopMode || 'auto'
      );
      aiPlanCacheRef.current[aiKey] = restoredStyle.aiCaptionPlan;
    }
    if (restoredStyle.motionExplainerPlan && restoredWords.length > 0) {
      const expKey = `${aspectKey}::${getWordIdsSig(restoredWords)}`;
      explainerPlanCacheRef.current[expKey] = restoredStyle.motionExplainerPlan;
    }

    setAiCacheVersion((v) => v + 1);
    setAiAnalyzeError(null);
    setExplainerAnalyzeError(null);
    setReadyVideo(null);
    setRenderProgress(0);
    setErrorMessage(null);
    setNeedsVideoReattach(false);
    setStep(pendingRecentProject.step === 'select_style' ? 'select_style' : 'review_text');

    if (!restoredFile && pendingRecentProject.videoId) {
      const checkId = pendingRecentProject.videoId;
      void fetch(`/api/video?id=video_${encodeURIComponent(checkId)}`, {
        method: 'GET',
        headers: { Range: 'bytes=0-0' },
        credentials: 'include',
        cache: 'no-store',
      })
        .then((res) => {
          if (res.status === 404 && activeProjectIdRef.current === pendingRecentProject.id) {
            setNeedsVideoReattach(true);
            setErrorMessage(
              'Original video expired from temporary storage. Click "Select Video" to re-attach it — your captions and styles are saved.'
            );
          }
        })
        .catch(() => {});
    }

    onRecentProjectRestored?.();
  }, [pendingRecentProject]);

  // Log actual backend/server failures (Transcribe Groq or Render FFmpeg) for Admin diagnostics
  const logAutoCaptionFailure = (params: {
    stage: 'transcribe' | 'render';
    errorCode: string;
    errorMessage: string;
    duration?: number;
    isPaid?: boolean;
  }) => {
    if (!userId) return;
    void saveGenerationHistory({
      id: `ac_err_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: 'auto_caption',
      model: `Auto Caption (${style.resolution || '1080p'})`,
      userId,
      userEmail: userEmail || '',
      duration: Math.round(params.duration ?? videoMetadata?.duration ?? 0),
      cost: 0,
      charge: 0,
      profit: 0,
      isPaid: Boolean(params.isPaid),
      status: 'failed',
      errorCode: params.errorCode,
      errorMessage: params.errorMessage,
      errorStage: params.stage,
    });
  };

  const measureLocalMediaDuration = async (file: File, isAudio: boolean): Promise<number> => {
    try {
      const objUrl = URL.createObjectURL(file);
      const probed = await new Promise<number>((resolve) => {
        const mediaEl = document.createElement(isAudio ? 'audio' : 'video');
        let settled = false;
        const finish = (val: number) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          URL.revokeObjectURL(objUrl);
          resolve(Number.isFinite(val) && val > 0 ? val : 0);
        };
        const timer = setTimeout(() => finish(0), 2800);
        mediaEl.preload = 'metadata';
        mediaEl.onloadedmetadata = () => finish(mediaEl.duration);
        mediaEl.onerror = () => finish(0);
        mediaEl.src = objUrl;
      });
      if (probed > 0) return probed;
    } catch {}
    if (isAudio) {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const ab = await file.arrayBuffer();
          const decoded = await ctx.decodeAudioData(ab.slice(0));
          const dur = decoded?.duration || 0;
          ctx.close().catch(() => {});
          if (dur > 0) return dur;
        }
      } catch {}
    }
    return 0;
  };

  const handleUploadStepFileChosen = async (file: File) => {
    setErrorMessage(null);

    if (!userId) {
      setErrorMessage('Please sign in with Google to use Auto Caption.');
      onOpenAuthModal?.();
      return;
    }

    if (hasActiveAccessPass === false && freeRemaining === 0) {
      setErrorMessage('Free Tier quota (2 starter captions) used. Activate an Access Pass to continue.');
      onOpenAccessPass?.();
      return;
    }

    if (freeRemaining === 0 && ratePerSec > 0) {
      const liveRes = await getLiveUserCreditsFromServer(userId);
      if (!liveRes.ok) {
        setErrorMessage(GENERIC_USER_ERROR);
        return;
      }
      if (liveRes.credits < ratePerSec) {
        setErrorMessage(
          `Insufficient credits. Caption rendering requires ${ratePerSec.toFixed(2)} Credits/sec. Current balance: ${liveRes.credits.toFixed(2)} Credits.`
        );
        onOpenAddCredits?.();
        return;
      }
    }

    const MAX_FILE_SIZE_BYTES = Math.round(160.5 * 1024 * 1024);
    if (file.size > MAX_FILE_SIZE_BYTES) {
      const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
      setErrorMessage(
        `Size limit exceeded: Media file is more than 160 MB (${sizeMB} MB). Please select a file under 160 MB.`
      );
      return;
    }

    const isAudioInput =
      /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i.test(file.name || '') ||
      (file.type || '').toLowerCase().startsWith('audio/');

    const [voices, detectedDuration] = await Promise.all([
      getAllVoicesFromDevice(userId ?? null).catch(() => [] as HistoryVoiceItem[]),
      measureLocalMediaDuration(file, isAudioInput),
    ]);

    const usableVoices = (voices || []).filter(
      (v) =>
        (v.script && v.script.trim().length > 0) ||
        (Array.isArray(v.wordTimestamps) && v.wordTimestamps.length > 0) ||
        Boolean(v.srtContent && v.srtContent.trim().length > 0)
    );

    if (usableVoices.length === 0) {
      await handleFileSelected(file, {
        duration: detectedDuration > 0 ? detectedDuration : undefined,
      });
      return;
    }

    setPendingUploadPicker({
      file,
      isAudioFile: isAudioInput,
      detectedDuration,
      voices: usableVoices,
    });
  };

  const handleConfirmHistoryPicker = (voice: HistoryVoiceItem, mode: HistoryVoicePickMode) => {
    if (!pendingUploadPicker) return;
    const { file, detectedDuration } = pendingUploadPicker;
    setPendingUploadPicker(null);

    const trimmedScript = (voice.script || '').trim();
    const estDuration =
      voice.duration && voice.duration > 0
        ? voice.duration
        : Math.max(2, Math.round(trimmedScript.length / 13));

    if (mode === 'sync_via_whisper') {
      void handleFileSelected(file, {
        scriptText: trimmedScript || undefined,
        duration: detectedDuration > 0 ? detectedDuration : undefined,
        dropUnmatchedRefWords: true,
      });
      return;
    }

    let resolvedTimestamps =
      Array.isArray(voice.wordTimestamps) && voice.wordTimestamps.length > 0
        ? voice.wordTimestamps
        : voice.srtContent
        ? parseSrtToWordTimestamps(voice.srtContent)
        : [];

    if (resolvedTimestamps.length === 0 && trimmedScript) {
      resolvedTimestamps = parseSrtToWordTimestamps(
        generateSrtContent(trimmedScript, estDuration)
      );
    }

    void handleFileSelected(file, {
      scriptText: trimmedScript || undefined,
      duration: detectedDuration > 0 ? detectedDuration : estDuration,
      wordTimestamps: resolvedTimestamps.length > 0 ? resolvedTimestamps : undefined,
    });
  };

  const handleSkipHistoryPicker = () => {
    if (!pendingUploadPicker) return;
    const { file, detectedDuration } = pendingUploadPicker;
    setPendingUploadPicker(null);
    void handleFileSelected(file, {
      duration: detectedDuration > 0 ? detectedDuration : undefined,
    });
  };

  // Handle direct single-file upload (video or audio, max 160 MB / 1 min)
  const handleFileSelected = async (
    file: File,
    options?: {
      preferMotionExplainer?: boolean;
      scriptText?: string;
      duration?: number;
      wordTimestamps?: Array<{ id?: string; word: string; start: number; end: number }>;
      dropUnmatchedRefWords?: boolean;
    }
  ) => {
    setErrorMessage(null);

    if (!userId) {
      setErrorMessage('Please sign in with Google to use Auto Caption.');
      onOpenAuthModal?.();
      return;
    }

    if (hasActiveAccessPass === false && freeRemaining === 0) {
      setErrorMessage('Free Tier quota (2 starter captions) used. Activate an Access Pass to continue.');
      onOpenAccessPass?.();
      return;
    }

    // Check upfront against live Firestore DB if free tier is exhausted and user has less than 1 second worth of credits
    if (freeRemaining === 0 && ratePerSec > 0) {
      const liveRes = await getLiveUserCreditsFromServer(userId);
      if (!liveRes.ok) {
        setErrorMessage(GENERIC_USER_ERROR);
        return;
      }
      if (liveRes.credits < ratePerSec) {
        setErrorMessage(
          `Insufficient credits. Caption rendering requires ${ratePerSec.toFixed(2)} Credits/sec. Current balance: ${liveRes.credits.toFixed(2)} Credits.`
        );
        onOpenAddCredits?.();
        return;
      }
    }

    // 1. Internal 160.5 MB threshold (displays 160 MB to user so 160.0x MB files don't fail unexpectedly)
    const MAX_FILE_SIZE_BYTES = Math.round(160.5 * 1024 * 1024);
    if (file.size > MAX_FILE_SIZE_BYTES) {
      const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
      setErrorMessage(
        `Size limit exceeded: Media file is more than 160 MB (${sizeMB} MB). Please select a file under 160 MB.`
      );
      return;
    }

    const directTimestamps = Array.isArray(options?.wordTimestamps)
      ? options.wordTimestamps
          .map((w, idx) => ({
            id: w.id || `w_${idx}`,
            word: String(w.word || '').trim(),
            start: Math.max(0, Number(w.start) || 0),
            end: Math.max(0.06, Number(w.end) || 0.2),
          }))
          .filter((w) => w.word.length > 0)
      : [];
    const referenceScript = typeof options?.scriptText === 'string' ? options.scriptText.trim() : '';
    const isAudioInput =
      /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i.test(file.name || '') ||
      (file.type || '').toLowerCase().startsWith('audio/');

    // Fast 0-upload path: When we already have an audio file + timestamped SRT/wordTimestamps,
    // enter Edit Words & Live Preview immediately in browser and defer server upload until Render!
    if (directTimestamps.length > 0 && isAudioInput) {
      const bufferedFile = await detachFileIntoMemory(file);
      const probedDuration =
        typeof options?.duration === 'number' && options.duration > 0
          ? options.duration
          : await measureLocalMediaDuration(bufferedFile, true);
      const maxTsEnd = Math.max(...directTimestamps.map((w) => Number(w.end) || 0));
      const detectedDuration = Math.max(
        1,
        probedDuration > 0 ? probedDuration : maxTsEnd > 0 ? maxTsEnd : 15
      );

      if (detectedDuration > 61) {
        const mins = Math.floor(detectedDuration / 60);
        const secs = Math.round(detectedDuration % 60);
        setErrorMessage(
          `Maximum duration is 1 minute (60 seconds). Your file is ${mins}m ${secs}s long. Please upload a file under 1 minute.`
        );
        return;
      }

      const isFreeEligible = freeRemaining > 0 && detectedDuration <= FREE_MAX_DURATION_SEC;
      if (hasActiveAccessPass === false && !isFreeEligible) {
        setErrorMessage(
          freeRemaining > 0 && detectedDuration > FREE_MAX_DURATION_SEC
            ? `Free Tier covers 2 starter videos up to 30 seconds each (detected: ${Math.round(detectedDuration)}s). Activate an Access Pass for longer videos.`
            : 'Free Tier quota (2 starter captions) used. Activate an Access Pass to continue.'
        );
        onOpenAccessPass?.();
        return;
      }
      if (!isFreeEligible && ratePerSec > 0) {
        const requiredCredits = Math.round(detectedDuration * ratePerSec * 100) / 100;
        const liveRes = await getLiveUserCreditsFromServer(userId);
        if (!liveRes.ok) {
          setErrorMessage(GENERIC_USER_ERROR);
          return;
        }
        if (liveRes.credits < requiredCredits) {
          setErrorMessage(
            freeRemaining > 0 && detectedDuration > FREE_MAX_DURATION_SEC
              ? `Free Auto Caption covers videos up to 30 seconds (detected: ${Math.round(detectedDuration)}s). Generating captions for this video costs ${requiredCredits.toFixed(2)} Credits (${ratePerSec.toFixed(2)} Credits/sec). Current balance: ${liveRes.credits.toFixed(2)} Credits.`
              : `Insufficient credits. Generating captions for this ${Math.round(detectedDuration)}s video costs ${requiredCredits.toFixed(2)} Credits (${ratePerSec.toFixed(2)} Credits/sec). Current balance: ${liveRes.credits.toFixed(2)} Credits.`
          );
          onOpenAddCredits?.();
          return;
        }
      }

      activeProjectIdRef.current = null;
      setOverlays([]);
      setGreenScreenBgClips([]);
      aiPlanCacheRef.current = {};
      explainerPlanCacheRef.current = {};
      setAiCacheVersion((v) => v + 1);
      setAiAnalyzeError(null);
      setExplainerAnalyzeError(null);

      if (videoUrl && videoUrl.startsWith('blob:')) {
        URL.revokeObjectURL(videoUrl);
      }
      const localAudioBlobUrl = URL.createObjectURL(bufferedFile);
      setNeedsVideoReattach(false);
      setVideoFile(bufferedFile);
      setVideoFileSizeBytes(bufferedFile.size || 0);
      setVideoId(null); // Deferred: audio is uploaded directly to VPS only when clicking Render
      setVideoUrl(localAudioBlobUrl);

      const meta = buildVideoMetadata(1080, 1920, detectedDuration);
      setVideoMetadata(meta);

      const rec = getRecommendedStyleForAspectRatio(meta);
      const preferMotionExplainer = Boolean(options?.preferMotionExplainer);
      const alignedDirect = referenceScript
        ? alignTimedWordsToScript(directTimestamps, referenceScript, detectedDuration)
        : directTimestamps;
      const cleanedDirectWords = referenceScript
        ? flattenToSingleWords(alignedDirect)
        : correctBengaliWordsLocally(flattenToSingleWords(alignedDirect));

      pureWordsRef.current = cleanedDirectWords;
      mixedWordsCacheRef.current = null;
      emojiCacheRef.current = null;
      offerCacheRef.current = null;
      podcastCacheRef.current = null;

      setStyle((prev) => {
        const sourceAspect = prev.motionExplainerPlan?.aspectRatio || '9:16';
        const nextAnimationMode = preferMotionExplainer
          ? effectiveTierRank >= 3
            ? 'motion_explainer'
            : 'green_screen'
          : prev.animationMode === 'motion_explainer'
          ? 'motion_explainer'
          : 'green_screen';
        return {
          ...prev,
          isAudioSource: true,
          useGreenScreen: true,
          fontSize: Math.max(80, prev.fontSize >= 80 ? prev.fontSize : 88),
          wordsPerScreen: 3,
          position: prev.position || rec.position,
          animationMode: nextAnimationMode,
          autoMixEnglish: false,
          emojiCues: null,
          offerCues: null,
          podcastTurns: null,
          aiCaptionPlan: null,
          motionExplainerDirector: {
            ...(prev.motionExplainerDirector || DEFAULT_MOTION_EXPLAINER_DIRECTOR),
            audioOnly: true,
            videoPipeline: 'green_screen',
          },
          motionExplainerBox: adaptExplainerBoxToAspectRatio(
            prev.motionExplainerBox,
            sourceAspect,
            '9:16'
          ),
          motionExplainerPlan: null,
          explainerSavedAssets: undefined,
        };
      });

      setWords(cleanedDirectWords);
      setProcessingProgress(100);
      activeProjectIdRef.current = `proj_local_${Date.now()}`;
      setStep('review_text');
      return;
    }

    activeProjectIdRef.current = null;
    setOverlays([]);
    setGreenScreenBgClips([]);
    aiPlanCacheRef.current = {};
    explainerPlanCacheRef.current = {};
    setAiCacheVersion((v) => v + 1);
    setAiAnalyzeError(null);
    setExplainerAnalyzeError(null);
    setStyle((prev) => ({
      ...prev,
      aiCaptionPlan: null,
      motionExplainerPlan: null,
      explainerSavedAssets: undefined,
      isAudioSource: undefined,
    }));
    setVideoFileSizeBytes(file.size || 0);
    setStep('transcribing');
    setProcessingProgress(2);

    let transcribePollTimer: ReturnType<typeof setInterval> | null = null;
    try {
      // 1. Direct Upload -> Backend Auto-Detection/Compression (1080p MP4) + Audio Extraction
      const prepData = await uploadVideoDirect(file, (pct, serverStage) => {
        if (serverStage) {
          const mapped = Math.min(40, Math.max(26, Math.round(25 + (pct / 100) * 15)));
          setProcessingProgress((prev) => Math.max(prev, mapped));
        } else {
          const mapped = Math.min(25, Math.max(2, Math.round(pct * 0.25)));
          setProcessingProgress((prev) => Math.max(prev, mapped));
        }
      });

      if (!prepData.success || !prepData.videoId) {
        const rawErrMsg = prepData.error || 'Unable to process the video.';
        const rawErrCode = prepData.errorCode || 'AC_UPLOAD_FAILED';
        console.error('Video prepare/upload failed:', rawErrCode, rawErrMsg);
        if (rawErrCode === 'ACCESS_PASS_REQUIRED') {
          onOpenAccessPass?.();
        }
        const safeUiMsg = toUserError(rawErrMsg, [
          /size limit exceeded/i,
          /under 160 mb/i,
          /under 30 mb/i,
          /maximum video duration/i,
          /r2|cloud/i,
          /access pass/i,
        ]);
        if (safeUiMsg === GENERIC_USER_ERROR) {
          logAutoCaptionFailure({
            stage: 'transcribe',
            errorCode: String(rawErrCode),
            errorMessage: rawErrMsg,
            isPaid: freeRemaining === 0,
          });
        }
        setVideoFile(null);
        setVideoFileSizeBytes(0);
        setVideoId(null);
        setVideoUrl(null);
        setStep('upload');
        setErrorMessage(safeUiMsg);
        return;
      }

      // 2. 1-minute duration check (61s internal threshold, displays 1 minute / 60s to user)
      if (prepData.duration && prepData.duration > 61) {
        const mins = Math.floor(prepData.duration / 60);
        const secs = Math.round(prepData.duration % 60);
        const errMsg = `Maximum duration is 1 minute (60 seconds). Your file is ${mins}m ${secs}s long. Please upload a file under 1 minute.`;
        setVideoFile(null);
        setVideoFileSizeBytes(0);
        setVideoId(null);
        setVideoUrl(null);
        setStep('upload');
        setErrorMessage(errMsg);
        return;
      }

      // 2b. Free quota (2 videos, max 30s each) & Access Pass / Credit check BEFORE calling transcription API
      const detectedDuration = Math.max(1, prepData.duration || 15);
      const isFreeEligible = freeRemaining > 0 && detectedDuration <= FREE_MAX_DURATION_SEC;
      if (hasActiveAccessPass === false && !isFreeEligible) {
        setVideoFile(null);
        setVideoFileSizeBytes(0);
        setVideoId(null);
        setVideoUrl(null);
        setStep('upload');
        setErrorMessage(
          freeRemaining > 0 && detectedDuration > FREE_MAX_DURATION_SEC
            ? `Free Tier covers 2 starter videos up to 30 seconds each (detected: ${Math.round(detectedDuration)}s). Activate an Access Pass for longer videos.`
            : 'Free Tier quota (2 starter captions) used. Activate an Access Pass to continue.'
        );
        onOpenAccessPass?.();
        return;
      }
      if (!isFreeEligible && ratePerSec > 0) {
        const requiredCredits = Math.round(detectedDuration * ratePerSec * 100) / 100;
        const liveRes = await getLiveUserCreditsFromServer(userId);
        if (!liveRes.ok) {
          setVideoFile(null);
          setVideoFileSizeBytes(0);
          setVideoId(null);
          setVideoUrl(null);
          setStep('upload');
          setErrorMessage(GENERIC_USER_ERROR);
          return;
        }
        if (liveRes.credits < requiredCredits) {
          setVideoFile(null);
          setVideoFileSizeBytes(0);
          setVideoId(null);
          setVideoUrl(null);
          setStep('upload');
          setErrorMessage(
            freeRemaining > 0 && detectedDuration > FREE_MAX_DURATION_SEC
              ? `Free Auto Caption covers videos up to 30 seconds (detected: ${Math.round(detectedDuration)}s). Generating captions for this video costs ${requiredCredits.toFixed(2)} Credits (${ratePerSec.toFixed(2)} Credits/sec). Current balance: ${liveRes.credits.toFixed(2)} Credits.`
              : `Insufficient credits. Generating captions for this ${Math.round(detectedDuration)}s video costs ${requiredCredits.toFixed(2)} Credits (${ratePerSec.toFixed(2)} Credits/sec). Current balance: ${liveRes.credits.toFixed(2)} Credits.`
          );
          onOpenAddCredits?.();
          return;
        }
      }

      const bufferedFile = await detachFileIntoMemory(file);
      setNeedsVideoReattach(false);
      setVideoFile(bufferedFile);
      setVideoFileSizeBytes(
        typeof prepData.finalSizeBytes === 'number' && prepData.finalSizeBytes > 0
          ? prepData.finalSizeBytes
          : bufferedFile.size || 0
      );
      setVideoId(prepData.videoId);
      setVideoUrl(getApiUrl(prepData.previewUrl || `/api/video?id=video_${prepData.videoId}`));

      const meta = buildVideoMetadata(
        prepData.width || 1080,
        prepData.height || 1920,
        prepData.duration || 15
      );
      setVideoMetadata(meta);

      // Auto-tune default font size and layout parameters (preserving Green Screen mode if checked on Upload)
      const rec = getRecommendedStyleForAspectRatio(meta);
      const uploadExplainerAspect: '9:16' | '16:9' | '1:1' | '4:5' =
        meta.aspectRatioType === '16:9' ||
        meta.aspectRatioType === '1:1' ||
        meta.aspectRatioType === '4:5'
          ? meta.aspectRatioType
          : meta.aspectRatioType === '9:16'
          ? '9:16'
          : meta.width > meta.height
          ? '16:9'
          : '9:16';
      const isAudioSrc = Boolean(prepData.isAudioSource);
      const preferMotionExplainer = Boolean(options?.preferMotionExplainer);
      setStyle((prev) => {
        const keepGreenScreen = Boolean(
          prev.useGreenScreen ||
            prev.animationMode === 'green_screen' ||
            isAudioSrc ||
            preferMotionExplainer
        );
        const sourceAspect = prev.motionExplainerPlan?.aspectRatio || '9:16';
        const nextAnimationMode = preferMotionExplainer
          ? effectiveTierRank >= 3
            ? 'motion_explainer'
            : 'green_screen'
          : prev.animationMode === 'motion_explainer'
          ? 'motion_explainer'
          : keepGreenScreen
          ? 'green_screen'
          : meta.aspectRatioType === '9:16'
          ? prev.animationMode || 'standard'
          : prev.animationMode === 'ring' || prev.animationMode === 'note'
          ? 'standard'
          : prev.animationMode || 'standard';
        return {
          ...prev,
          isAudioSource: isAudioSrc,
          useGreenScreen: keepGreenScreen,
          fontSize: keepGreenScreen ? Math.max(80, prev.fontSize >= 80 ? prev.fontSize : 88) : rec.fontSize,
          wordsPerScreen: 3,
          position: prev.position || rec.position,
          animationMode: nextAnimationMode,
          motionExplainerDirector: {
            ...(prev.motionExplainerDirector || DEFAULT_MOTION_EXPLAINER_DIRECTOR),
            audioOnly: isAudioSrc,
            videoPipeline: keepGreenScreen ? 'green_screen' : 'normal',
          },
          motionExplainerBox: adaptExplainerBoxToAspectRatio(
            prev.motionExplainerBox,
            sourceAspect,
            uploadExplainerAspect
          ),
          motionExplainerPlan: adaptExplainerPlanToAspectRatio(
            prev.motionExplainerPlan,
            sourceAspect,
            uploadExplainerAspect
          ),
        };
      });

      const directTimestamps = Array.isArray(options?.wordTimestamps)
        ? options.wordTimestamps
            .map((w, idx) => ({
              id: w.id || `w_${idx}`,
              word: String(w.word || '').trim(),
              start: Math.max(0, Number(w.start) || 0),
              end: Math.max(0.06, Number(w.end) || 0.2),
            }))
            .filter((w) => w.word.length > 0)
        : [];
      const referenceScript = typeof options?.scriptText === 'string' ? options.scriptText.trim() : '';

      if (directTimestamps.length > 0) {
        // Cartesia V4 already includes exact spoken word timestamps -> skip Whisper completely!
        setProcessingProgress(100);
        const alignedDirect = referenceScript
          ? alignTimedWordsToScript(directTimestamps, referenceScript, prepData.duration)
          : directTimestamps;
        const cleanedDirectWords = referenceScript
          ? flattenToSingleWords(alignedDirect)
          : correctBengaliWordsLocally(flattenToSingleWords(alignedDirect));

        setErrorMessage(null);
        pureWordsRef.current = cleanedDirectWords;
        mixedWordsCacheRef.current = null;
        emojiCacheRef.current = null;
        offerCacheRef.current = null;
        podcastCacheRef.current = null;
        explainerPlanCacheRef.current = {};
        setStyle((prev) => ({
          ...prev,
          autoMixEnglish: false,
          emojiCues: null,
          offerCues: null,
          podcastTurns: null,
          motionExplainerPlan: null,
          explainerSavedAssets: undefined,
        }));
        setWords(cleanedDirectWords);
        activeProjectIdRef.current = `proj_${prepData.videoId}_${Date.now()}`;
        setStep('review_text');
        return;
      }

      // 3. Call backend transcription proxy (and auto-align with Step 1 scriptHint when available, e.g., Gemini V2)
      const transcribeJobId = `tr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setProcessingProgress((prev) => Math.max(prev, 42));

      transcribePollTimer = setInterval(async () => {
        try {
          const { ok: stOk, data: st } = await safeFetchJson<{
            stage?: 'transcribing' | 'refining' | 'done';
            progress?: number;
          }>(`/api/transcribe-status?jobId=${encodeURIComponent(transcribeJobId)}`);
          if (stOk && st) {
            setProcessingProgress((prev) => {
              const serverPct = typeof st.progress === 'number' ? st.progress : prev;
              const ceiling = st.stage === 'refining' ? 97 : st.stage === 'done' ? 100 : 77;
              const stepped = prev < ceiling ? prev + 2 : prev;
              return Math.min(100, Math.max(prev, serverPct, stepped));
            });
          }
        } catch {}
      }, 2000);

      const { ok: transOk, status: transStatus, data: result } = await safeFetchJson<{
        success?: boolean;
        error?: string;
        errorCode?: string;
        requiresKey?: boolean;
        noAudio?: boolean;
        duration?: number;
        words?: WordItem[];
      }>('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoId: prepData.videoId,
          duration: prepData.duration,
          jobId: transcribeJobId,
          ...(referenceScript ? { scriptHint: referenceScript } : {}),
        }),
      });

      if (transcribePollTimer) {
        clearInterval(transcribePollTimer);
        transcribePollTimer = null;
      }
      setProcessingProgress(100);

      if (result?.duration && result.duration > 0.5) {
        setVideoMetadata(buildVideoMetadata(
          prepData.width || 1080,
          prepData.height || 1920,
          result.duration
        ));
      }

      if (transOk && result.success && Array.isArray(result.words) && result.words.length > 0) {
        // Words are transcribed by Whisper & aligned/refined into crisp script words
        setErrorMessage(null);
        const cleanedPureWords = referenceScript
          ? flattenToSingleWords(
              alignTimedWordsToScript(
                result.words,
                referenceScript,
                result.duration || prepData.duration,
                { dropUnmatchedRefWords: Boolean(options?.dropUnmatchedRefWords) }
              )
            )
          : correctBengaliWordsLocally(flattenToSingleWords(result.words));
        pureWordsRef.current = cleanedPureWords;
        mixedWordsCacheRef.current = null;
        emojiCacheRef.current = null;
        offerCacheRef.current = null;
        podcastCacheRef.current = null;
        explainerPlanCacheRef.current = {};
        setStyle((prev) => ({
          ...prev,
          autoMixEnglish: false,
          emojiCues: null,
          offerCues: null,
          podcastTurns: null,
          motionExplainerPlan: null,
          explainerSavedAssets: undefined,
        }));
        setWords(cleanedPureWords);
        activeProjectIdRef.current = `proj_${prepData.videoId}_${Date.now()}`;
        setStep('review_text');
      } else {
        let rawErrMsg = '';
        let errCode = '';
        let userFacingMsg = GENERIC_USER_ERROR;
        if (result.requiresKey || !hasGroqKey) {
          errCode = result.errorCode || 'AC_GROQ_KEY_MISSING';
          rawErrMsg = 'API Key required in Secret Environment.';
          userFacingMsg = GENERIC_USER_ERROR;
        } else if (result.error) {
          errCode =
            result.errorCode ||
            (transStatus >= 400 ? `AC_TRANSCRIBE_HTTP_${transStatus}` : 'AC_TRANSCRIBE_FAILED');
          rawErrMsg = `Transcription alert: ${result.error}`;
          userFacingMsg = GENERIC_USER_ERROR;
        } else {
          errCode = 'AC_NO_SPEECH_DETECTED';
          rawErrMsg = 'No clear speech was detected in the video. You can add words manually by clicking "+ Add Word".';
          userFacingMsg = rawErrMsg;
        }
        console.error('Transcription failure:', errCode, rawErrMsg);
        setErrorMessage(userFacingMsg);
        logAutoCaptionFailure({
          stage: 'transcribe',
          errorCode: errCode,
          errorMessage: rawErrMsg,
          duration: result?.duration || prepData.duration,
          isPaid: !isFreeEligible,
        });
        setWords([]);
        setStep('review_text');
      }
    } catch (err: any) {
      if (transcribePollTimer) {
        clearInterval(transcribePollTimer);
        transcribePollTimer = null;
      }
      console.error('Transcription exception:', err);
      const errMsg = err?.message || 'Unable to process video.';
      const errCode = err?.errorCode || err?.code || 'AC_TRANSCRIBE_EXCEPTION';
      setStep('upload');
      setErrorMessage(GENERIC_USER_ERROR);
      logAutoCaptionFailure({
        stage: 'transcribe',
        errorCode: String(errCode),
        errorMessage: errMsg,
        isPaid: freeRemaining === 0,
      });
    }
  };

  const consumedVoiceImportIdRef = React.useRef<number | null>(null);
  useEffect(() => {
    if (!pendingVoiceImport) return;
    if (consumedVoiceImportIdRef.current === pendingVoiceImport.id) return;
    consumedVoiceImportIdRef.current = pendingVoiceImport.id;

    const payload = pendingVoiceImport;
    onConsumedVoiceImport?.();

    const importVoice = async () => {
      try {
        const mime = payload.format === 'wav' ? 'audio/wav' : 'audio/mpeg';
        const rawName = (payload.fileName || `voice_explainer.${payload.format}`).trim();
        const safeName = /\.(mp3|wav)$/i.test(rawName)
          ? rawName
          : `${rawName}.${payload.format}`;
        let blob: Blob | null = null;

        if (payload.audioBase64) {
          const cleanB64 = payload.audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
          const binaryStr = atob(cleanB64);
          const bytes = new Uint8Array(binaryStr.length);
          for (let i = 0; i < binaryStr.length; i++) {
            bytes[i] = binaryStr.charCodeAt(i);
          }
          blob = new Blob([bytes], { type: mime });
        } else if (payload.dataUri) {
          const res = await fetch(payload.dataUri);
          if (res.ok) blob = await res.blob();
        } else if (payload.audioUrl) {
          const res = await fetch(payload.audioUrl);
          if (res.ok) blob = await res.blob();
        }

        if (!blob || blob.size === 0) {
          setErrorMessage('Could not load generated audio. Please download and upload the audio file directly.');
          return;
        }

        const audioFile = new File([blob], safeName, {
          type: blob.type || mime,
          lastModified: Date.now(),
        });
        await handleFileSelected(audioFile, {
          preferMotionExplainer: Boolean(payload.autoMotionExplainer),
          scriptText: payload.scriptText,
          duration: payload.duration,
          wordTimestamps: payload.wordTimestamps,
        });
      } catch (err) {
        console.error('Failed to import Step 1 voice into Step 3:', err);
        setErrorMessage('Could not load generated audio. Please try again or upload the audio file.');
      }
    };

    void importVoice();
  }, [pendingVoiceImport]);

  const handleReattachVideo = async (file: File) => {
    if (!file || isReattachingVideo) return;
    const MAX_FILE_SIZE_BYTES = Math.round(160.5 * 1024 * 1024);
    if (file.size > MAX_FILE_SIZE_BYTES) {
      const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
      setErrorMessage(
        `Size limit exceeded: Video file is more than 160 MB (${sizeMB} MB). Please select a video under 160 MB.`
      );
      return;
    }

    setIsReattachingVideo(true);
    setErrorMessage('Re-attaching video... Please wait.');
    try {
      const detached = await detachFileIntoMemory(file);
      const prepData = await uploadVideoDirect(detached);
      if (!prepData.success || !prepData.videoId) {
        if (prepData.errorCode === 'ACCESS_PASS_REQUIRED') {
          onOpenAccessPass?.();
        }
        setErrorMessage(
          prepData.error || 'Could not re-attach video. Please select the video again.'
        );
        return;
      }

      if (videoUrl && videoUrl.startsWith('blob:')) {
        URL.revokeObjectURL(videoUrl);
      }
      const nextBlobUrl = URL.createObjectURL(detached);
      setVideoFile(detached);
      setVideoFileSizeBytes(
        typeof prepData.finalSizeBytes === 'number' && prepData.finalSizeBytes > 0
          ? prepData.finalSizeBytes
          : detached.size || 0
      );
      setVideoId(prepData.videoId);
      setVideoUrl(nextBlobUrl);
      setNeedsVideoReattach(false);
      setErrorMessage(null);
      if (activeProjectIdRef.current) {
        invalidateRecentProjectVideoCache(activeProjectIdRef.current, userId ?? null);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not re-attach video. Please try again.');
    } finally {
      setIsReattachingVideo(false);
    }
  };


  // Start server-side rendering (100% Mobile Safe, No RAM OOM Crashes, Full 1080p Studio Quality)
  const handleStartRender = async () => {
    if (isRenderingRef.current) return;
    if (!videoId && !videoFile && !videoUrl) return;
    if (!userId) {
      setErrorMessage('Please sign in with Google to generate your subtitled video.');
      onOpenAuthModal?.();
      return;
    }

    isRenderingRef.current = true;
    let creditHold: UpfrontCreditHold | null = null;
    let progressTimer: ReturnType<typeof setInterval> | null = null;
    let wakeLockSentinel: any = null;
    let releaseWakeLockListener: (() => void) | null = null;
    const billDuration = Math.max(1, videoMetadata?.duration || 15);
    let totalCharge = 0;

    try {
      const serverFreeUsed = await getUserAutoCaptionFreeUsed(userId);
      const effectiveFreeUsed = Math.max(autoCaptionFreeUsed, serverFreeUsed);
      const currentFreeRemaining = Math.max(0, FREE_QUOTA_LIMIT - effectiveFreeUsed);
      const isFreeEligible = currentFreeRemaining > 0 && billDuration <= FREE_MAX_DURATION_SEC;

      const isMotionExplainerActive =
        style.animationMode === 'motion_explainer' && !Boolean(style.noCaptions);
      if (
        isMotionExplainerActive &&
        (!style.motionExplainerPlan ||
          !Array.isArray(style.motionExplainerPlan.scenes) ||
          style.motionExplainerPlan.scenes.length === 0)
      ) {
        const msg =
          'Please configure your Motion Explainer options and click "Generate AI Motion Graphics (3.00 Credits)" first before rendering the video.';
        setExplainerAnalyzeError(msg);
        setErrorMessage(msg);
        return;
      }
      const activeOverlays = isMotionExplainerActive
        ? []
        : overlays.filter((o) => o.wordIds.length > 0);
      const resolvedOverlays = resolveOverlayIntervals(activeOverlays, words);
      const isGreenScreenActive = style.animationMode === 'green_screen' || Boolean(style.useGreenScreen);
      const activeBgClips = isGreenScreenActive
        ? greenScreenBgClips.filter((bg) => bg.wordIds.length > 0)
        : [];
      const resolvedBgClips = resolveOverlayIntervals(activeBgClips, words, true);
      const imageOvCount = resolvedOverlays.filter((o) => o.mediaType !== 'video').length;
      const videoOvCount = resolvedOverlays.filter((o) => o.mediaType === 'video').length;

      const baseCaptionCharge = style.noCaptions || isFreeEligible
        ? 0
        : Math.round(billDuration * ratePerSec * 100) / 100;
      const overlayCharge =
        Math.round((imageOvCount * overlayRatePerImg + videoOvCount * videoOverlayRatePerClip) * 100) / 100;
      const isAiAnimated = style.animationMode === 'ai_animated';
      const aiExtraCharge = isAiAnimated ? Math.round(aiCaptionRate * 100) / 100 : 0;
      const sfxExtraCharge = style.useSoundEffects ? Math.round(sfxRate * 100) / 100 : 0;
      totalCharge = Math.round((baseCaptionCharge + overlayCharge + aiExtraCharge + sfxExtraCharge) * 100) / 100;

      if (hasActiveAccessPass === false && (!isFreeEligible || totalCharge > 0)) {
        setErrorMessage(
          totalCharge > 0
            ? 'Pro add-ons and paid caption options require an active Access Pass.'
            : 'Free Tier caption quota (2 starter videos up to 30s) used. Activate an Access Pass to continue.'
        );
        onOpenAccessPass?.();
        return;
      }

      // Enforce 4-tier Access Pass feature rules before charging credits or rendering
      const renderResolution = style.resolution || (effectiveTierRank >= 1 ? '1080p' : '720p');
      const requiredTierRank =
        style.animationMode === 'ai_animated' ||
        style.animationMode === 'motion_explainer' ||
        Boolean(style.autoDynamicZoom)
          ? 3
          : style.animationMode === 'ring' ||
            style.animationMode === 'note' ||
            style.animationMode === 'ecommerce' ||
            style.animationMode === 'podcast' ||
            Boolean(style.useSoundEffects) ||
            Boolean(style.autoEmojiPop)
          ? 2
          : renderResolution === '1080p' ||
            style.animationMode === 'top_headline' ||
            Boolean(style.highlighterMarker) ||
            Boolean(style.autoMixEnglish) ||
            Boolean(style.noCaptions)
          ? 1
          : 0;

      if (effectiveTierRank < requiredTierRank) {
        const tierLabel =
          requiredTierRank === 3
            ? '6 Months VIP Access Pass'
            : requiredTierRank === 2
            ? '3 Months Access Pass'
            : '1 Month Access Pass';
        setErrorMessage(`Your selected caption style, overlay, or 1080p export requires the ${tierLabel}.`);
        onOpenAccessPass?.();
        return;
      }

      // Upfront atomic balance check & deduction immediately upon clicking Generate
      if (totalCharge > 0) {
        creditHold = await holdUserCreditsUpfront(userId, totalCharge);
        if (!creditHold.charged) {
          if (creditHold.reason === 'insufficient_credits') {
            const liveBal = creditHold.previousBalance ?? userCredits;
            setErrorMessage(
              isFreeEligible && (overlayCharge > 0 || aiExtraCharge > 0 || sfxExtraCharge > 0)
                ? `Insufficient credits for add-ons (${aiExtraCharge > 0 ? `AI Mode ${aiExtraCharge.toFixed(2)}` : ''}${aiExtraCharge > 0 && sfxExtraCharge > 0 ? ' + ' : ''}${sfxExtraCharge > 0 ? `SFX ${sfxExtraCharge.toFixed(2)}` : ''}${(aiExtraCharge > 0 || sfxExtraCharge > 0) && overlayCharge > 0 ? ' + ' : ''}${overlayCharge > 0 ? `Overlays ${overlayCharge.toFixed(2)}` : ''}). Total: ${totalCharge.toFixed(2)} Credits. Current balance: ${liveBal.toFixed(2)} Credits.`
                : `Insufficient credits. Total cost is ${totalCharge.toFixed(2)} Credits (Caption: ${baseCaptionCharge.toFixed(2)}${aiExtraCharge > 0 ? ` + AI Mode: ${aiExtraCharge.toFixed(2)}` : ''}${sfxExtraCharge > 0 ? ` + SFX: ${sfxExtraCharge.toFixed(2)}` : ''}${overlayCharge > 0 ? ` + Overlays: ${overlayCharge.toFixed(2)}` : ''}). Current balance: ${liveBal.toFixed(2)} Credits.`
            );
            onOpenAddCredits?.();
          } else {
            setErrorMessage(GENERIC_USER_ERROR);
          }
          return;
        }
      }

      setErrorMessage(null);
      setStep('rendering');
      setRenderProgress(10);
      setRenderStage('processing');
      setRenderStageMessage('Processing video & uploading...');
      setRenderQueuePosition(0);

      // Keep mobile screen awake while rendering when supported
      const requestWakeLock = async () => {
        try {
          if (typeof navigator !== 'undefined' && (navigator as any).wakeLock?.request && document.visibilityState === 'visible') {
            wakeLockSentinel = await (navigator as any).wakeLock.request('screen');
          }
        } catch {}
      };
      void requestWakeLock();
      const onVisWakeLock = () => {
        if (document.visibilityState === 'visible' && isRenderingRef.current) {
          void requestWakeLock();
        }
      };
      document.addEventListener('visibilitychange', onVisWakeLock);
      releaseWakeLockListener = () => document.removeEventListener('visibilitychange', onVisWakeLock);

      // Gentle initial progress animation until server FFmpeg reports live progress
      progressTimer = setInterval(() => {
        setRenderProgress((prev) => (prev < 24 ? prev + Math.floor(Math.random() * 3 + 1) : prev));
      }, 800);

      let renderResult: { previewUrl: string; downloadUrl?: string; filename: string; metadata?: { title: string; tags: string; hashtags: string } };

      let activeVideoId = videoId;
      if (!activeVideoId) {
        const localRecovery = await resolveRecoverableVideoFile();
        if (!localRecovery) {
          const err = new Error('Audio or video source is missing. Please re-attach the file to render.') as Error & { errorCode?: string };
          err.errorCode = 'AC_RENDER_SOURCE_MISSING';
          throw err;
        }
        const prepData = await uploadVideoDirect(localRecovery, (pct) => {
          setRenderProgress((prev) => Math.max(prev, Math.min(28, Math.round(10 + pct * 0.18))));
        });
        if (!prepData.success || !prepData.videoId) {
          const err = new Error(prepData.error || 'Could not upload audio for rendering.') as Error & { errorCode?: string };
          err.errorCode = prepData.errorCode || 'AC_UPLOAD_FAILED';
          throw err;
        }
        activeVideoId = prepData.videoId;
        setVideoId(prepData.videoId);
        setVideoFile(localRecovery);
        setNeedsVideoReattach(false);
        if (!videoUrl || !videoUrl.startsWith('blob:')) {
          setVideoUrl(getApiUrl(prepData.previewUrl || `/api/video?id=video_${prepData.videoId}`));
        }
      }

      if (activeVideoId) {
        // Warm up connection softly without blocking the actual authenticated render POST
        await wakeUpConnection(4000).catch(() => {});

        // Strip unused thumbnail dataUrl on video clips before sending render payload
        const wireOverlays = resolvedOverlays.map((ov) =>
          ov.mediaType === 'video' ? { ...ov, dataUrl: '' } : ov
        );
        const wireBgClips = resolvedBgClips.map((bg) =>
          bg.mediaType === 'video' ? { ...bg, dataUrl: '' } : bg
        );

        // Direct Server-Side FFmpeg Render (Zero browser RAM consumption!)
        type RenderResp = {
          success?: boolean;
          async?: boolean;
          jobId?: string;
          status?: 'processing' | 'completed' | 'failed';
          progress?: number;
          error?: string;
          errorCode?: string;
          previewUrl?: string;
          downloadUrl?: string;
          filename?: string;
          metadata?: { title: string; tags: string; hashtags: string };
        };
        const wireStyle = style.explainerSavedAssets
          ? { ...style, explainerSavedAssets: undefined }
          : style;
        const buildRenderPayload = (vid: string) =>
          JSON.stringify({
            videoId: vid,
            words,
            style: wireStyle,
            aspectRatio: videoMetadata?.aspectRatioType || '9:16',
            resolution: style.resolution || '1080p',
            overlays: wireOverlays,
            asyncMode: true,
            ...(wireBgClips.length > 0 ? { greenScreenBgClips: wireBgClips } : {}),
          });

        const submitRenderPayload = async (vid: string) => {
          const payloadStr = buildRenderPayload(vid);
          const DIRECT_LIMIT_BYTES = 4 * 1024 * 1024;
          const postViaR2 = async () => {
            const r2Json = await uploadJsonToR2(payloadStr);
            if (r2Json.success && r2Json.objectKey) {
              return safeFetchJson<RenderResp>('/api/render-subtitles', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ renderPayloadR2Key: r2Json.objectKey }),
              });
            }
            if (!r2Json.r2NotConfigured) {
              return {
                ok: false,
                status: 400,
                data: {
                  success: false,
                  errorCode: r2Json.errorCode || 'AC_R2_RENDER_UPLOAD_FAILED',
                  error: r2Json.error || 'Could not upload render assets to cloud storage.',
                } as RenderResp,
              };
            }
            return null;
          };

          if (payloadStr.length > DIRECT_LIMIT_BYTES) {
            const r2Res = await postViaR2();
            if (r2Res) return r2Res;
          }

          const directRes = await safeFetchJson<RenderResp>('/api/render-subtitles', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payloadStr,
          });

          if (!directRes.ok && directRes.status === 413) {
            const r2Retry = await postViaR2();
            if (r2Retry) return r2Retry;
          }

          return directRes;
        };

        let renderRes = await submitRenderPayload(activeVideoId);

        // Auto-recover if temp video was evicted after idle TTL / server restart / Recent Project restore
        const isMissingServerSource =
          (!renderRes.ok || !renderRes.data?.success) &&
          (renderRes.data?.errorCode === 'AC_RENDER_SOURCE_MISSING' ||
            /source file not found/i.test(renderRes.data?.error || ''));

        if (isMissingServerSource) {
          const recoverableFile = await resolveRecoverableVideoFile();
          if (recoverableFile) {
            console.warn(
              'Server temp video expired/missing; re-uploading local copy via /api/prepare-video...'
            );
            const prepData = await uploadVideoDirect(recoverableFile, (pct) => {
              setRenderProgress((prev) => Math.max(prev, Math.min(35, Math.round(12 + pct * 0.22))));
            });
            if (prepData.success && prepData.videoId) {
              activeVideoId = prepData.videoId;
              setVideoId(prepData.videoId);
              setVideoFile(recoverableFile);
              setNeedsVideoReattach(false);
              if (!videoUrl || !videoUrl.startsWith('blob:')) {
                setVideoUrl(getApiUrl(prepData.previewUrl || `/api/video?id=video_${prepData.videoId}`));
              }
              if (activeProjectIdRef.current) {
                invalidateRecentProjectVideoCache(activeProjectIdRef.current, userId ?? null);
              }
              renderRes = await submitRenderPayload(activeVideoId);
            } else if (prepData.errorCode) {
              renderRes = {
                ok: false,
                status: 400,
                data: {
                  success: false,
                  errorCode: prepData.errorCode,
                  error: prepData.error || 'Could not re-upload video for rendering.',
                },
              };
            }
          }
        }

        let { ok, status: renderStatus, data } = renderRes;
        if (!ok || !data?.success) {
          if (
            renderStatus === 403 &&
            (data?.errorCode === 'ACCESS_PASS_REQUIRED' ||
              data?.errorCode === 'ACCESS_PASS_UPGRADE_REQUIRED')
          ) {
            onOpenAccessPass?.();
          }
          const err = new Error(data?.error || 'Could not complete video rendering.') as Error & { errorCode?: string };
          err.errorCode =
            data?.errorCode ||
            (renderStatus >= 400 ? `AC_RENDER_HTTP_${renderStatus}` : 'AC_RENDER_FAILED');
          throw err;
        }

        // Poll async background render job resiliently so mobile sleep, background tabs, or long queues never falsely fail
        if (data.async && data.jobId) {
          if (progressTimer) {
            clearInterval(progressTimer);
            progressTimer = null;
          }
          const jobId = data.jobId;
          const maxPollMs = 30 * 60 * 1000;
          const pollStartedAt = Date.now();
          let consecutivePollErrors = 0;
          let pollIteration = 0;

          const waitPollInterval = (ms: number) =>
            new Promise<void>((resolve) => {
              let done = false;
              const finish = () => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                document.removeEventListener('visibilitychange', onVisible);
                resolve();
              };
              const onVisible = () => {
                if (document.visibilityState === 'visible') {
                  finish();
                }
              };
              const timer = setTimeout(finish, ms);
              document.addEventListener('visibilitychange', onVisible);
            });

          while (Date.now() - pollStartedAt < maxPollMs) {
            pollIteration++;
            // Adaptive polling: starts at 2500ms, then 3500ms, then 4500ms to stay well below rate limits
            const pollDelay = pollIteration <= 2 ? 2500 : pollIteration <= 8 ? 3500 : 4500;
            await waitPollInterval(pollDelay);

            // Pause polling silently while phone/tab is backgrounded so mobile OS sleep doesn't burn error retries
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
              await waitPollInterval(15000);
            }

            const pollRes = await safeFetchJson<RenderResp>(
              `/api/render-status?jobId=${encodeURIComponent(jobId)}`
            );

            if (!pollRes.ok) {
              const isRateLimited =
                pollRes.status === 429 ||
                pollRes.data?.errorCode === 'RATE_EXCEEDED' ||
                (typeof pollRes.data?.error === 'string' &&
                  /rate|quota/i.test(pollRes.data.error));

              if (isRateLimited) {
                // Back off gently without sending extra retry/wake requests
                console.warn('[RenderPoll] Rate limit detected, backing off for 6 seconds...');
                await waitPollInterval(6000);
                continue;
              }

              // If server explicitly failed the job or reported not found, abort immediately
              if (pollRes.data?.status === 'failed' || pollRes.status === 404) {
                const err = new Error(
                  pollRes.data?.error || 'Could not complete video rendering.'
                ) as Error & { errorCode?: string };
                err.errorCode = pollRes.data?.errorCode || 'AC_FFMPEG_RENDER_FAILED';
                throw err;
              }

              const isBackgroundNetworkPause =
                typeof document !== 'undefined' &&
                document.visibilityState === 'hidden' &&
                pollRes.status === 0;

              if (!isBackgroundNetworkPause) {
                consecutivePollErrors++;
              }

              if (consecutivePollErrors >= 24) {
                const err = new Error(
                  pollRes.data?.error || 'Connection lost while checking video render status.'
                ) as Error & { errorCode?: string };
                err.errorCode = pollRes.data?.errorCode || 'AC_RENDER_POLL_FAILED';
                throw err;
              }
              await waitPollInterval(Math.min(5000, 1500 + consecutivePollErrors * 250));
              continue;
            }

            consecutivePollErrors = 0;
            const st = pollRes.data as any;
            if (st?.stage) {
              setRenderStage(st.stage);
            }
            if (st?.stageMessage) {
              setRenderStageMessage(st.stageMessage);
            } else if (st?.status === 'queued') {
              setRenderStageMessage(
                st.queuePosition
                  ? `In Queue: Position #${st.queuePosition} (1-by-1 safe render)...`
                  : 'In Queue: Waiting for active render...'
              );
            } else if (st?.status === 'waiting') {
              setRenderStageMessage('Waiting for queue slot...');
            } else if (st?.status === 'rendering') {
              setRenderStageMessage(`Rendering video (${Math.round(st.progress || 0)}%)...`);
            }

            if (typeof st?.queuePosition === 'number') {
              setRenderQueuePosition(st.queuePosition);
            }

            if (typeof st?.progress === 'number') {
              setRenderProgress((prev) => Math.max(prev, Math.min(96, st.progress!)));
            }
            if (st?.status === 'completed' && st?.previewUrl) {
              data = st;
              break;
            }
            if (st?.status === 'failed') {
              const err = new Error(st.error || 'Could not complete video rendering.') as Error & {
                errorCode?: string;
              };
              err.errorCode = st.errorCode || 'AC_FFMPEG_RENDER_FAILED';
              throw err;
            }
          }
        }

        if (!data?.previewUrl) {
          const err = new Error(data?.error || 'Video rendering timed out before completion.') as Error & {
            errorCode?: string;
          };
          err.errorCode = data?.errorCode || 'AC_RENDER_FAILED';
          throw err;
        }

        renderResult = {
          previewUrl: getApiUrl(data.previewUrl),
          downloadUrl: data.downloadUrl ? getApiUrl(data.downloadUrl) : data.downloadUrl,
          filename: data.filename || 'subtitled_video.mp4',
          metadata: data.metadata,
        };
      } else {
        // Fallback to local browser renderer if no server videoId
        const source = videoFile || videoUrl!;
        const localRes = await renderSubtitledVideo(
          source,
          words,
          style,
          (progress) => {
            setRenderProgress(progress);
          },
          resolvedOverlays
        );
        renderResult = {
          previewUrl: localRes.url,
          downloadUrl: localRes.url,
          filename: localRes.filename,
        };
      }

      if (progressTimer) {
        clearInterval(progressTimer);
        progressTimer = null;
      }
      setRenderProgress(100);

      // Commit upfront credit charge upon confirmed render completion
      creditHold?.commit();

      if (isFreeEligible) {
        const nextCount = await incrementAutoCaptionFreeUsed(userId);
        if (nextCount > 0) {
          onFreeUsedIncrement?.(nextCount);
        }
      }

      // Overlay processing has 0.00 API cost -> 100% of overlayCharge is net profit
      const costAmount = isFreeEligible
        ? 0
        : Math.round(billDuration * costPerSec * 100) / 100;
      const profitAmount = Math.max(0, Math.round((totalCharge - costAmount) * 100) / 100);

      const historyId = `ac_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const overlayParts: string[] = [];
      if (isAiAnimated) {
        const fmtLabel =
          style.aiCaptionFormat === 'large'
            ? 'Large'
            : style.aiCaptionFormat === 'medium'
            ? 'Medium'
            : 'Small';
        overlayParts.push(`AI Animated · ${fmtLabel}`);
      }
      if (style.animationMode === 'motion_explainer') overlayParts.push('AI Motion Explainer');
      if (style.animationMode === 'ecommerce') overlayParts.push('Offer Card');
      if (style.animationMode === 'podcast') overlayParts.push('Podcast');
      if (isAiAnimated && style.useSoundEffects) overlayParts.push('SFX');
      if (style.autoDynamicZoom) overlayParts.push('AI Zoom');
      if (style.autoMixEnglish) overlayParts.push('Eng Mix');
      if (style.autoEmojiPop) overlayParts.push('Emoji Pop');
      if (style.highlighterMarker) overlayParts.push('Marker');
      if (imageOvCount > 0) overlayParts.push(`${imageOvCount} Img`);
      if (videoOvCount > 0) overlayParts.push(`${videoOvCount} Vid`);
      const modelLabel =
        overlayParts.length > 0
          ? `Auto Caption (${style.resolution || '1080p'} • ${overlayParts.join(', ')})`
          : `Auto Caption (${style.resolution || '1080p'})`;

      await saveGenerationHistory({
        id: historyId,
        type: 'auto_caption',
        model: modelLabel,
        userId,
        userEmail: userEmail || '',
        duration: Math.round(billDuration),
        cost: costAmount,
        charge: totalCharge,
        profit: profitAmount,
        isPaid: totalCharge > 0,
        status: 'completed',
      });

      const snippet = words.slice(0, 8).map((w) => w.word).join(' ').trim();
      const videoTitle = snippet
        ? `Auto Caption: ${snippet.length > 32 ? snippet.slice(0, 32) + '...' : snippet}`
        : `Auto Caption (${Math.round(billDuration)}s)`;

      pendingDeviceSaveRef.current = {
        title: videoTitle,
        videoUrl: renderResult.previewUrl,
        duration: Math.round(billDuration),
        resolution: style.resolution || '1080p',
        model: isFreeEligible && totalCharge === 0 ? 'Auto Caption (Free)' : 'Auto Caption',
        prompt: words.map((w) => w.word).join(' '),
        metadata: renderResult.metadata,
      };
      historySavedForUrlRef.current = null;

      setReadyVideo(renderResult);
      setStep('ready');
    } catch (err: any) {
      if (progressTimer) {
        clearInterval(progressTimer);
        progressTimer = null;
      }
      const rawMessage = err?.message || 'Unknown rendering error';
      const errCode = err?.errorCode || err?.code || 'AC_RENDER_FAILED';
      const isSessionExpiredErr = errCode === 'AC_SESSION_EXPIRED';
      const isAccessPassErr =
        errCode === 'ACCESS_PASS_REQUIRED' || errCode === 'ACCESS_PASS_UPGRADE_REQUIRED';
      const isSourceMissingErr =
        errCode === 'AC_RENDER_SOURCE_MISSING' || /source file not found/i.test(rawMessage);

      if (isSourceMissingErr) {
        setNeedsVideoReattach(true);
      }

      if (isSessionExpiredErr || isAccessPassErr || isSourceMissingErr) {
        console.warn('Rendering halted:', errCode, rawMessage);
      } else {
        console.error('Rendering error:', err);
      }
      const refunded = creditHold?.charged
        ? await creditHold.refund('Auto caption render failed')
        : false;
      setErrorMessage(
        isSourceMissingErr
          ? refunded
            ? 'Original video expired from temporary storage. Click "Select Video" to re-attach it and render. (Credits refunded)'
            : 'Original video expired from temporary storage. Click "Select Video" to re-attach it and render.'
          : isSessionExpiredErr || isAccessPassErr
          ? refunded
            ? `${rawMessage} (Credits refunded)`
            : rawMessage
          : refunded
          ? `${GENERIC_USER_ERROR} (Credits refunded)`
          : GENERIC_USER_ERROR
      );
      logAutoCaptionFailure({
        stage: 'render',
        errorCode: String(errCode),
        errorMessage: refunded ? `${rawMessage} (refunded)` : rawMessage,
        duration: billDuration,
        isPaid: false,
      });
      setStep('select_style');
    } finally {
      isRenderingRef.current = false;
      try { releaseWakeLockListener?.(); } catch {}
      try { await wakeLockSentinel?.release?.(); } catch {}
    }
  };

  const handleReset = () => {
    activeProjectIdRef.current = null;
    latestSnapshotRef.current = null;
    setNeedsVideoReattach(false);
    if (videoUrl && videoUrl.startsWith('blob:')) {
      URL.revokeObjectURL(videoUrl);
    }
    setVideoFile(null);
    setVideoFileSizeBytes(0);
    setVideoId(null);
    setVideoUrl(null);
    setVideoMetadata(null);
    setWords([]);
    pureWordsRef.current = null;
    mixedWordsCacheRef.current = null;
    emojiCacheRef.current = null;
    offerCacheRef.current = null;
    podcastCacheRef.current = null;
    setOverlays([]);
    setGreenScreenBgClips([]);
    setStyle((prev) => ({
      ...prev,
      isAudioSource: false,
      useGreenScreen: false,
      animationMode: prev.animationMode === 'green_screen' ? 'standard' : prev.animationMode,
      fontSize: prev.animationMode === 'green_screen' ? 42 : prev.fontSize,
      motionExplainerDirector: prev.motionExplainerDirector
        ? { ...prev.motionExplainerDirector, audioOnly: false }
        : prev.motionExplainerDirector,
      aiCaptionPlan: null,
      motionExplainerPlan: null,
      explainerSavedAssets: undefined,
      autoMixEnglish: false,
      autoEmojiPop: false,
      emojiCues: null,
      highlighterMarker: false,
      offerCues: null,
      podcastTurns: null,
    }));
    aiPlanCacheRef.current = {};
    explainerPlanCacheRef.current = {};
    setAiCacheVersion((v) => v + 1);
    setAiAnalyzeError(null);
    setExplainerAnalyzeError(null);
    pendingDeviceSaveRef.current = null;
    historySavedForUrlRef.current = null;
    setReadyVideo(null);
    setRenderProgress(0);
    setErrorMessage(null);
    setStep('upload');
  };

  useEffect(() => {
    const prevUid = prevAuthUserIdRef.current;
    const nextUid = userId || null;
    prevAuthUserIdRef.current = nextUid;
    if (prevUid && prevUid !== nextUid) {
      handleReset();
    }
  }, [userId]);

  return (
    <div className="min-h-screen bg-[#080c14] text-slate-100 flex flex-col font-sans selection:bg-[#00f5d4]/30 selection:text-[#00f5d4]">
      {/* Tiny 7px pricing sub-bar right below header */}
      <div className="w-full flex items-center justify-center py-1 px-4 bg-[#0a0e17]/95 border-b border-stone-800/60 select-none">
        <span className="text-[7px] font-medium tracking-wide text-stone-400">
          {effectiveTierRank >= 3
            ? '6 Months VIP Access Pass'
            : effectiveTierRank === 2
            ? '3 Months Access Pass'
            : effectiveTierRank === 1
            ? '1 Month Access Pass'
            : freeRemaining > 0
            ? 'Free Tier Active'
            : 'Access Pass Required'}{' '}
          <span className="text-stone-600 font-bold">•</span> {ratePerSec.toFixed(2)} Credits/sec
        </span>
      </div>

      {/* Main Container */}
      <main className="flex-1 flex flex-col justify-center px-4">
        {/* Error banner if present */}
        {errorMessage && (
          <div className="max-w-2xl mx-auto w-full mt-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-center justify-between gap-3 animate-in fade-in">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
              <span>{errorMessage}</span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {needsVideoReattach && (
                <>
                  <input
                    ref={reattachVideoInputRef}
                    type="file"
                    accept="video/*,audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac"
                    className="hidden"
                    onChange={(e) => {
                      const picked = e.target.files?.[0];
                      e.target.value = '';
                      if (picked) void handleReattachVideo(picked);
                    }}
                  />
                  <button
                    type="button"
                    disabled={isReattachingVideo}
                    onClick={() => reattachVideoInputRef.current?.click()}
                    className="px-2.5 py-1 rounded-md bg-[#00f5d4]/20 hover:bg-[#00f5d4]/30 text-[#00f5d4] font-semibold text-xs cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    {isReattachingVideo ? 'Uploading...' : 'Select Video'}
                  </button>
                </>
              )}
              {!/refund/i.test(errorMessage) && /credit/i.test(errorMessage) && onOpenAddCredits && (
                <button
                  type="button"
                  onClick={onOpenAddCredits}
                  className="px-2.5 py-1 rounded-md bg-[#00f5d4]/20 hover:bg-[#00f5d4]/30 text-[#00f5d4] font-semibold text-xs cursor-pointer whitespace-nowrap"
                >
                  Add Credits
                </button>
              )}
              {/reload|session|timed out/i.test(errorMessage) && (
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="px-2.5 py-1 rounded-md bg-amber-400/20 hover:bg-amber-400/30 text-amber-200 font-medium text-xs cursor-pointer whitespace-nowrap"
                >
                  Reload Page
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setNeedsVideoReattach(false);
                }}
                className="text-amber-300 hover:text-white text-xs underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Step 1: Upload */}
        {step === 'upload' && (
          <UploadStep
            onFileSelected={handleUploadStepFileChosen}
            freeRemaining={freeRemaining}
            ratePerSec={ratePerSec}
            userCredits={userCredits}
            onOpenAddCredits={onOpenAddCredits}
          />
        )}

        <HistoryVoicePickerModal
          isOpen={Boolean(pendingUploadPicker)}
          file={pendingUploadPicker?.file || null}
          isAudioFile={Boolean(pendingUploadPicker?.isAudioFile)}
          detectedDuration={pendingUploadPicker?.detectedDuration || 0}
          voices={pendingUploadPicker?.voices || []}
          onSelectVoice={handleConfirmHistoryPicker}
          onSkipToWhisper={handleSkipHistoryPicker}
          onCancel={() => setPendingUploadPicker(null)}
        />

        {/* Step 2: Transcribing */}
        {step === 'transcribing' && (
          <TranscribingStep
            progress={processingProgress}
          />
        )}

        {/* Step 3: Text Review & Edit (NO VIDEO SHOWN) */}
        {step === 'review_text' && (
          <TextReviewStep
            words={words}
            videoDuration={videoMetadata?.duration}
            videoFileSizeBytes={videoFileSizeBytes}
            overlays={overlays}
            greenScreenBgClips={greenScreenBgClips}
            overlayRate={overlayRatePerImg}
            videoOverlayRate={videoOverlayRatePerClip}
            accessPassTierRank={effectiveTierRank}
            onOpenAccessPass={onOpenAccessPass}
            onUpdateWords={(newWords) => {
              setWords(newWords);
              pureWordsRef.current = newWords;
              mixedWordsCacheRef.current = null;
              emojiCacheRef.current = null;
              offerCacheRef.current = null;
              podcastCacheRef.current = null;
              aiPlanCacheRef.current = {};
              setAiCacheVersion((v) => v + 1);
              setStyle((prev) => ({
                ...prev,
                autoMixEnglish: false,
                emojiCues: null,
                offerCues: null,
                podcastTurns: null,
                aiCaptionPlan: prev.aiCaptionPlan ? null : prev.aiCaptionPlan,
                motionExplainerPlan: null,
              }));
              explainerPlanCacheRef.current = {};
            }}
            onUpdateOverlays={(newOverlays) => {
              setOverlays(newOverlays);
              aiPlanCacheRef.current = {};
              setAiCacheVersion((v) => v + 1);
              setStyle((prev) => (prev.aiCaptionPlan ? { ...prev, aiCaptionPlan: null } : prev));
            }}
            onUpdateGreenScreenBgClips={setGreenScreenBgClips}
            onProceedToStyle={() => {
              setStep('select_style');
            }}
          />
        )}

        {/* Step 4: Subtitle Template & Style Studio (NO VIDEO SHOWN) */}
        {step === 'select_style' && (
          <StyleStep
            words={words}
            overlays={overlays}
            onUpdateOverlays={(newOverlays) => {
              const prev = latestOverlaysRef.current;
              const isTransformOnly =
                prev.length === newOverlays.length &&
                prev.every((p, idx) => {
                  const n = newOverlays[idx];
                  return (
                    p.id === n.id &&
                    p.size === n.size &&
                    p.position === n.position &&
                    p.wordIds.length === n.wordIds.length &&
                    p.wordIds.every((wid, wi) => wid === n.wordIds[wi])
                  );
                });
              latestOverlaysRef.current = newOverlays;
              setOverlays(newOverlays);
              if (!isTransformOnly) {
                aiPlanCacheRef.current = {};
                setAiCacheVersion((v) => v + 1);
                setStyle((prevStyle) =>
                  prevStyle.aiCaptionPlan ? { ...prevStyle, aiCaptionPlan: null } : prevStyle
                );
              }
            }}
            greenScreenBgClips={greenScreenBgClips}
            onUpdateGreenScreenBgClips={setGreenScreenBgClips}
            videoFileSizeBytes={videoFileSizeBytes}
            overlayRate={overlayRatePerImg}
            videoOverlayRate={videoOverlayRatePerClip}
            aiCaptionRate={aiCaptionRate}
            aiRegenRate={aiRegenRate}
            explainerRegenRate={EXPLAINER_REGEN_RATE}
            aiAnalyzing={aiAnalyzing}
            aiAnalyzeError={aiAnalyzeError}
            hasGeneratedAiPlan={hasGeneratedAiPlan}
            isCurrentAiSelectionCached={isCurrentAiSelectionCached}
            explainerAnalyzing={explainerAnalyzing}
            explainerAnalyzeError={explainerAnalyzeError}
            onRequestExplainerPlan={(force) => void requestMotionExplainerPlan(Boolean(force))}
            explainerAssetRate={EXPLAINER_ASSET_UNIT_RATE}
            explainerAssetGenerating={explainerAssetGenerating}
            explainerAssetProgress={explainerAssetProgress}
            explainerAssetError={explainerAssetError}
            onGenerateExplainerAssets={handleGenerateExplainerAssets}
            isMixingEnglish={isMixingEnglish}
            onToggleMixEnglish={(enabled) => void handleToggleMixEnglish(enabled)}
            isAnalyzingEmoji={isAnalyzingEmoji}
            onToggleEmojiPop={(enabled) => void handleToggleEmojiPop(enabled)}
            isAnalyzingOffers={isAnalyzingOffers}
            onGenerateOfferCards={(force) => void handleGenerateOfferCards(Boolean(force))}
            isAnalyzingPodcast={isAnalyzingPodcast}
            onSplitPodcast={(force) => void handleSplitPodcast(Boolean(force))}
            onSelectAiFormat={handleSelectAiFormat}
            onSelectAiPopMode={handleSelectAiPopMode}
            onRequestAiPlan={(force, format, popMode) =>
              void requestAiCaptionPlan(Boolean(force), undefined, format, popMode)
            }
            currentStyle={style}
            videoMetadata={videoMetadata}
            videoUrl={videoUrl || undefined}
            onStyleChange={setStyle}
            onAspectSelect={handleAspectSelect}
            onStartRender={handleStartRender}
            onBackToEdit={() => setStep('review_text')}
            freeRemaining={freeRemaining}
            ratePerSec={ratePerSec}
            userCredits={userCredits}
            onOpenAddCredits={onOpenAddCredits}
            accessPassTierRank={effectiveTierRank}
            onOpenAccessPass={onOpenAccessPass}
          />
        )}

        {/* Step 5: Rendering */}
        {step === 'rendering' && (
          <RenderingStep
            progress={renderProgress}
            stage={renderStage}
            stageMessage={renderStageMessage}
            queuePosition={renderQueuePosition}
          />
        )}

        {/* Step 6: Ready for Download */}
        {step === 'ready' && readyVideo && (
          <ReadyStep
            videoUrl={readyVideo.previewUrl}
            downloadUrl={readyVideo.downloadUrl}
            filename={readyVideo.filename}
            metadata={readyVideo.metadata}
            onVideoBlobReady={(blob) => {
              const payload = pendingDeviceSaveRef.current;
              if (!payload || historySavedForUrlRef.current === readyVideo.previewUrl) return;
              historySavedForUrlRef.current = readyVideo.previewUrl;
              void saveVideoToDevice({ ...payload, videoBlob: blob }, userId ?? null);
            }}
            onReset={handleReset}
          />
        )}
      </main>
    </div>
  );
}
