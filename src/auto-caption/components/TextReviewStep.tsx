import React, { useMemo, useRef, useState } from 'react';
import {
  ImageOverlayItem,
  OverlayPosition,
  OverlaySize,
  WordItem,
} from '../types';
import {
  FileText,
  ArrowRight,
  Clock,
  SlidersHorizontal,
  Film,
  X,
  Check,
  Trash2,
  Edit3,
  ImagePlus,
  Video as VideoIcon,
  Lock,
  AlertTriangle,
  Layers,
  Loader2,
  ChevronDown,
} from 'lucide-react';
import { flattenToSingleWords } from '../utils/wordSplitter';
import { toUserError } from '../../utils/userError';
import { useBackButton } from '../../utils/backHandler';
import {
  compressImageToWebP,
  formatBytesCompact,
  MAX_COMBINED_STORAGE_BYTES,
  MAX_OVERLAY_IMAGES,
  MAX_OVERLAY_VIDEOS,
  MAX_VIDEO_OVERLAY_BYTES,
  OVERLAY_ANIMATION_OPTIONS,
  OVERLAY_BADGE_COLORS,
  prepareAndUploadOverlayVideo,
} from '../utils/overlayHelper';

interface TextReviewStepProps {
  words: WordItem[];
  videoDuration?: number;
  videoFileSizeBytes?: number;
  overlays: ImageOverlayItem[];
  greenScreenBgClips?: ImageOverlayItem[];
  overlayRate?: number;
  videoOverlayRate?: number;
  accessPassTierRank?: number;
  onOpenAccessPass?: () => void;
  onUpdateWords: (updatedWords: WordItem[]) => void;
  onUpdateOverlays: (updatedOverlays: ImageOverlayItem[]) => void;
  onUpdateGreenScreenBgClips?: (updatedClips: ImageOverlayItem[]) => void;
  onProceedToStyle: () => void;
}

export const TextReviewStep: React.FC<TextReviewStepProps> = ({
  words,
  videoDuration,
  videoFileSizeBytes = 0,
  overlays,
  greenScreenBgClips = [],
  overlayRate = 0,
  videoOverlayRate = 0,
  accessPassTierRank = 0,
  onOpenAccessPass,
  onUpdateWords,
  onUpdateOverlays,
  onUpdateGreenScreenBgClips,
  onProceedToStyle,
}) => {
  const canUseImageOverlays = true;
  const canUseVideoOverlays = true;
  // Modal state for editing a single word safely
  const [selectedWord, setSelectedWord] = useState<WordItem | null>(null);
  const [editWordText, setEditWordText] = useState('');
  const [editStartTime, setEditStartTime] = useState<number>(0);

  // Banner / warning feedback
  const [statusBanner, setStatusBanner] = useState<{
    type: 'info' | 'warning';
    text: string;
  } | null>(null);

  // Overlay import & contiguous selection state
  const [showAdvancedFeatures, setShowAdvancedFeatures] = useState<boolean>(
    () => overlays.length > 0
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoFileInputRef = useRef<HTMLInputElement | null>(null);
  const [isCompressingOverlay, setIsCompressingOverlay] = useState(false);
  const [isUploadingVideoOverlay, setIsUploadingVideoOverlay] = useState(false);
  const [draftOverlay, setDraftOverlay] = useState<ImageOverlayItem | null>(null);
  const [isEditingExistingOverlay, setIsEditingExistingOverlay] = useState(false);
  const [isAnimDropdownOpen, setIsAnimDropdownOpen] = useState(false);

  useBackButton(Boolean(selectedWord), () => setSelectedWord(null), 40);
  useBackButton(isAnimDropdownOpen, () => setIsAnimDropdownOpen(false), 30);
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

  const showBanner = (text: string, type: 'info' | 'warning' = 'info') => {
    setStatusBanner({ text, type });
    setTimeout(() => {
      setStatusBanner((cur) => (cur?.text === text ? null : cur));
    }, 4500);
  };

  // Combined 30 MB storage tracking (original video + overlays + green screen background clips)
  const totalOverlayBytes = useMemo(
    () =>
      overlays.reduce((acc, ov) => acc + (ov.sizeBytes || 0), 0) +
      greenScreenBgClips.reduce((acc, bg) => acc + (bg.sizeBytes || 0), 0),
    [overlays, greenScreenBgClips]
  );
  const imageOverlayCount = useMemo(
    () => overlays.filter((ov) => ov.mediaType !== 'video').length,
    [overlays]
  );
  const videoOverlayCount = useMemo(
    () => overlays.filter((ov) => ov.mediaType === 'video').length,
    [overlays]
  );
  const bgImageCount = useMemo(
    () => greenScreenBgClips.filter((bg) => bg.mediaType !== 'video').length,
    [greenScreenBgClips]
  );
  const bgVideoCount = useMemo(
    () => greenScreenBgClips.filter((bg) => bg.mediaType === 'video').length,
    [greenScreenBgClips]
  );
  const totalCombinedImages = imageOverlayCount + bgImageCount;
  const totalCombinedVideos = videoOverlayCount + bgVideoCount;
  const totalOverlayCredits = useMemo(
    () =>
      Math.round(
        (imageOverlayCount * overlayRate + videoOverlayCount * videoOverlayRate) * 100
      ) / 100,
    [imageOverlayCount, videoOverlayCount, overlayRate, videoOverlayRate]
  );
  const usedCombinedBytes = Math.max(0, videoFileSizeBytes) + totalOverlayBytes;
  const remainingBytes = Math.max(0, MAX_COMBINED_STORAGE_BYTES - usedCombinedBytes);
  const storagePercent = Math.min(
    100,
    Math.round((usedCombinedBytes / MAX_COMBINED_STORAGE_BYTES) * 100)
  );
  const isStorageFull = usedCombinedBytes >= MAX_COMBINED_STORAGE_BYTES;
  const isMaxImagesReached = totalCombinedImages >= MAX_OVERLAY_IMAGES;
  const isMaxVideosReached = totalCombinedVideos >= MAX_OVERLAY_VIDEOS;

  // Map wordId -> overlay owning it (excluding the overlay currently being edited)
  const lockedWordOwnerMap = useMemo(() => {
    const map = new Map<string, ImageOverlayItem>();
    for (const ov of overlays) {
      if (draftOverlay && ov.id === draftOverlay.id) continue;
      for (const wid of ov.wordIds) {
        map.set(wid, ov);
      }
    }
    return map;
  }, [overlays, draftOverlay]);

  // Word index lookup
  const wordIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    words.forEach((w, idx) => map.set(w.id, idx));
    return map;
  }, [words]);

  // Compute contiguous range [minIdx, maxIdx] for the active draftOverlay
  const draftSelectionBounds = useMemo(() => {
    if (!draftOverlay || draftOverlay.wordIds.length === 0) {
      return { minIdx: -1, maxIdx: -1, selectedSet: new Set<string>() };
    }
    const indices = draftOverlay.wordIds
      .map((id) => wordIndexMap.get(id))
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
  }, [draftOverlay, wordIndexMap]);

  const handleProceed = () => {
    if (draftOverlay) {
      showBanner('Please click "Done" or "Cancel" on your active overlay selection first.', 'warning');
      return;
    }

    // Flatten any multi-word edits into single words while remapping overlay wordIds
    const normalized: WordItem[] = [];
    const idRemap = new Map<string, string[]>();

    words.forEach((item) => {
      const splitItems = flattenToSingleWords([item]);
      splitItems.forEach((s) => normalized.push(s));
      idRemap.set(
        item.id,
        splitItems.map((s) => s.id)
      );
    });

    const remappedOverlays = overlays
      .map((ov) => ({
        ...ov,
        wordIds: ov.wordIds.flatMap((wid) => idRemap.get(wid) || []),
      }))
      .filter((ov) => ov.wordIds.length > 0);

    if (onUpdateGreenScreenBgClips && greenScreenBgClips.length > 0) {
      const remappedBgClips = greenScreenBgClips
        .map((bg) => ({
          ...bg,
          wordIds: bg.wordIds.flatMap((wid) => idRemap.get(wid) || []),
        }))
        .filter((bg) => bg.wordIds.length > 0);
      onUpdateGreenScreenBgClips(remappedBgClips);
    }

    onUpdateWords(normalized);
    onUpdateOverlays(remappedOverlays);
    onProceedToStyle();
  };

  // Trigger image gallery picker with tier + 8-image + 30 MB guard
  const handleAddOverlayClick = () => {
    if (!canUseImageOverlays) {
      showBanner('Image Overlays unlock with the 1 Month Access Pass or higher.', 'warning');
      onOpenAccessPass?.();
      return;
    }
    if (draftOverlay) {
      showBanner('Finish or cancel the current overlay before adding another item.', 'warning');
      return;
    }
    if (isMaxImagesReached) {
      showBanner(`Maximum limit reached: You can add up to ${MAX_OVERLAY_IMAGES} image overlays per video.`, 'warning');
      return;
    }
    if (isStorageFull) {
      showBanner('File size limit exceeded: Combined storage already reached 200.0 MB.', 'warning');
      return;
    }
    fileInputRef.current?.click();
  };

  // Trigger video clip gallery picker with tier + 4-clip + 30 MB guard
  const handleAddVideoOverlayClick = () => {
    if (!canUseVideoOverlays) {
      showBanner('Video Overlays unlock with the 3 Months Access Pass or 6 Months VIP.', 'warning');
      onOpenAccessPass?.();
      return;
    }
    if (draftOverlay) {
      showBanner('Finish or cancel the current overlay before adding another item.', 'warning');
      return;
    }
    if (isMaxVideosReached) {
      showBanner(`Maximum limit reached: You can upload up to ${MAX_OVERLAY_VIDEOS} video clips as overlays.`, 'warning');
      return;
    }
    if (isStorageFull) {
      showBanner('File size limit exceeded: Combined storage already reached 200.0 MB.', 'warning');
      return;
    }
    videoFileInputRef.current?.click();
  };

  const handleOverlayFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      showBanner('Please select a valid image file from your gallery.', 'warning');
      return;
    }

    if (totalCombinedImages >= MAX_OVERLAY_IMAGES) {
      showBanner(`Maximum limit reached: Up to ${MAX_OVERLAY_IMAGES} combined images (overlays + green screen backgrounds) allowed.`, 'warning');
      return;
    }

    setIsCompressingOverlay(true);
    try {
      const compressed = await compressImageToWebP(file);

      // Duplicate image check (prevent file conflict or double import)
      if (overlays.some((ov) => ov.fileHash === compressed.fileHash || ov.id === compressed.fileHash)) {
        showBanner('This image has already been added. Each image must be unique.', 'warning');
        return;
      }

      // 200.0 MB combined size check
      const projectedTotal = usedCombinedBytes + compressed.sizeBytes;
      if (projectedTotal > MAX_COMBINED_STORAGE_BYTES) {
        showBanner(
          `File size limit exceeded: Adding this image (${formatBytesCompact(compressed.sizeBytes)}) exceeds the 200.0 MB combined limit.`,
          'warning'
        );
        return;
      }

      const usedColors = new Set(overlays.map((o) => o.color));
      const badgeColor =
        OVERLAY_BADGE_COLORS.find((c) => !usedColors.has(c)) ||
        OVERLAY_BADGE_COLORS[overlays.length % OVERLAY_BADGE_COLORS.length];

      const newDraft: ImageOverlayItem = {
        id: `ov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        mediaType: 'image',
        name: file.name.replace(/\.[^.]+$/, '') || `Image ${imageOverlayCount + 1}`,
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
      setIsAnimDropdownOpen(false);
      setDraftOverlay(newDraft);
    } catch (err: any) {
      console.error('Image overlay processing error:', err);
      showBanner(
        toUserError(err?.message, [/size limit/i, /combined limit/i]),
        'warning'
      );
    } finally {
      setIsCompressingOverlay(false);
    }
  };

  const handleVideoOverlayFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('video/')) {
      showBanner('Please select a valid video clip from your gallery.', 'warning');
      return;
    }

    if (totalCombinedVideos >= MAX_OVERLAY_VIDEOS) {
      showBanner(`Maximum limit reached: Up to ${MAX_OVERLAY_VIDEOS} combined video clips (overlays + green screen backgrounds) allowed.`, 'warning');
      return;
    }

    if (file.size > MAX_VIDEO_OVERLAY_BYTES) {
      const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
      showBanner(
        `File size limit exceeded: Video clip must be 4.0 MB or smaller (selected: ${sizeMB} MB).`,
        'warning'
      );
      return;
    }

    setIsUploadingVideoOverlay(true);
    try {
      const uploaded = await prepareAndUploadOverlayVideo(file);

      if (overlays.some((ov) => ov.fileHash === uploaded.fileHash)) {
        showBanner('This video clip has already been imported. Each clip can only be used once.', 'warning');
        return;
      }

      const projectedTotal = usedCombinedBytes + uploaded.compressedSizeBytes;
      if (projectedTotal > MAX_COMBINED_STORAGE_BYTES) {
        showBanner(
          `File size limit exceeded: Adding this clip (${formatBytesCompact(uploaded.compressedSizeBytes)}) exceeds the 200.0 MB combined limit.`,
          'warning'
        );
        return;
      }

      const usedColors = new Set(overlays.map((o) => o.color));
      const badgeColor =
        OVERLAY_BADGE_COLORS.find((c) => !usedColors.has(c)) ||
        OVERLAY_BADGE_COLORS[overlays.length % OVERLAY_BADGE_COLORS.length];

      const newDraft: ImageOverlayItem = {
        id: `ov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        mediaType: 'video',
        name: file.name.replace(/\.[^.]+$/, '') || `Video Clip ${videoOverlayCount + 1}`,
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
      setIsAnimDropdownOpen(false);
      setDraftOverlay(newDraft);
    } catch (err: any) {
      console.error('Video overlay processing error:', err);
      showBanner(
        toUserError(err?.message, [/size limit/i, /duration limit/i, /combined limit/i, /4\.0 mb/i, /3 seconds/i]),
        'warning'
      );
    } finally {
      setIsUploadingVideoOverlay(false);
    }
  };

  // Toggle a word checkbox inside active contiguous overlay selection
  const handleToggleWordForDraft = (word: WordItem, idx: number) => {
    if (!draftOverlay) return;

    // Locked by an earlier overlay -> ignore
    if (lockedWordOwnerMap.has(word.id)) {
      return;
    }

    const { minIdx, maxIdx, selectedSet } = draftSelectionBounds;

    // First word selected for this overlay
    if (selectedSet.size === 0) {
      setDraftOverlay({
        ...draftOverlay,
        wordIds: [word.id],
      });
      return;
    }

    // Already selected -> allow unchecking ONLY from start or end boundary
    if (selectedSet.has(word.id)) {
      if (idx === minIdx || idx === maxIdx) {
        const nextIds = draftOverlay.wordIds.filter((id) => id !== word.id);
        setDraftOverlay({
          ...draftOverlay,
          wordIds: nextIds,
        });
      } else {
        showBanner('Uncheck from the first or last selected word to keep the overlay continuous.', 'warning');
      }
      return;
    }

    // Not selected -> ONLY allow immediately adjacent word (minIdx - 1 or maxIdx + 1)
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
    if (!draftOverlay) return;
    if (draftOverlay.wordIds.length === 0) {
      showBanner('Please check at least one word for this overlay.', 'warning');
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
    setIsAnimDropdownOpen(false);
    showBanner(
      wasVideo
        ? 'Video overlay saved! You can add more overlays or proceed to styling.'
        : 'Image overlay saved! You can add another image or proceed to styling.',
      'info'
    );
  };

  const handleCancelDraftOverlay = () => {
    setDraftOverlay(null);
    setIsEditingExistingOverlay(false);
    setIsAnimDropdownOpen(false);
  };

  const handleEditOverlay = (ov: ImageOverlayItem) => {
    if (draftOverlay) {
      showBanner('Finish or cancel the active overlay selection first.', 'warning');
      return;
    }
    setIsEditingExistingOverlay(true);
    setIsAnimDropdownOpen(false);
    setDraftOverlay({ ...ov });
  };

  const handleDeleteOverlay = (overlayId: string) => {
    if (draftOverlay?.id === overlayId) {
      setDraftOverlay(null);
      setIsEditingExistingOverlay(false);
    }
    onUpdateOverlays(overlays.filter((ov) => ov.id !== overlayId));
    showBanner('Overlay removed and assigned words are now unlocked.', 'info');
  };

  // Open modal for editing word
  const openEditModal = (word: WordItem) => {
    setSelectedWord(word);
    setEditWordText(word.word);
    setEditStartTime(word.start);
  };

  // Save changes from modal
  const handleSaveModal = () => {
    if (!selectedWord) return;
    const trimmed = editWordText.trim();
    if (!trimmed) {
      return;
    }

    const duration = Math.max(0.2, selectedWord.end - selectedWord.start);
    const updatedWord: WordItem = {
      ...selectedWord,
      word: trimmed,
      start: Math.round(editStartTime * 100) / 100,
      end: Math.round((editStartTime + duration) * 100) / 100,
    };

    const exists = words.some((w) => w.id === selectedWord.id);
    let newWordsList: WordItem[] = [];

    if (exists) {
      newWordsList = words.map((w) => (w.id === selectedWord.id ? updatedWord : w));
    } else {
      newWordsList = [...words, updatedWord].sort((a, b) => a.start - b.start);
    }

    onUpdateWords(newWordsList);
    setSelectedWord(null);
  };

  // Delete word deliberately from inside modal (also clean any overlay reference)
  const handleDeleteFromModal = () => {
    if (!selectedWord) return;
    const deletedId = selectedWord.id;
    onUpdateWords(words.filter((w) => w.id !== deletedId));
    if (overlays.some((ov) => ov.wordIds.includes(deletedId))) {
      onUpdateOverlays(
        overlays
          .map((ov) => ({
            ...ov,
            wordIds: ov.wordIds.filter((id) => id !== deletedId),
          }))
          .filter((ov) => ov.wordIds.length > 0)
      );
    }
    setSelectedWord(null);
  };

  // Auto-align timestamps cleanly without erasing natural speech pauses
  const autoAlignTimestamps = () => {
    if (words.length === 0) return;
    const maxDur = videoDuration && videoDuration > 0.5 ? videoDuration : 0;
    const sorted = [...words].sort((a, b) => a.start - b.start);
    const aligned: WordItem[] = [];

    for (let i = 0; i < sorted.length; i++) {
      const cur = sorted[i];
      const prev = aligned[aligned.length - 1];
      let start = Math.max(0, Number(cur.start) || 0);
      let end = Math.max(start + 0.14, Number(cur.end) || start + 0.35);

      if (prev && start < prev.end) {
        start = Math.round(prev.end * 100) / 100;
        end = Math.max(start + 0.14, end);
      }

      if (maxDur > 0) {
        if (start >= maxDur - 0.08) {
          start = Math.max(prev ? prev.end : 0, maxDur - 0.12);
        }
        end = Math.min(maxDur, Math.max(start + 0.08, end));
      }

      aligned.push({
        ...cur,
        start: Math.round(start * 100) / 100,
        end: Math.round(end * 100) / 100,
      });
    }
    onUpdateWords(aligned);
    showBanner('Timestamps aligned cleanly to video duration!', 'info');
  };

  const duration =
    videoDuration && videoDuration > 0
      ? videoDuration.toFixed(1)
      : words.length > 0
      ? words[words.length - 1].end.toFixed(1)
      : '15.0';

  return (
    <div className="w-full max-w-3xl mx-auto py-6 px-4 animate-in fade-in duration-300">
      {/* Hidden gallery image & video inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleOverlayFileSelected}
        className="hidden"
      />
      <input
        ref={videoFileInputRef}
        type="file"
        accept="video/*"
        onChange={handleVideoOverlayFileSelected}
        className="hidden"
      />

      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-xl font-bold text-white">Review & Edit Subtitles</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {showAdvancedFeatures
              ? `Edit words or add up to ${MAX_OVERLAY_IMAGES} images & ${MAX_OVERLAY_VIDEOS} video clips (max 3s, 4 MB).`
              : 'Tap any word chip below to edit spelling, fix timing, or add a missing word.'}
          </p>
        </div>

        {/* Word count & duration badges */}
        <div className="flex items-center gap-2">
          <div className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-300 font-mono flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-[#00f5d4]" />
            <span>{words.length} words</span>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-300 font-mono flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#f72585]" />
            <span>{duration}s</span>
          </div>
        </div>
      </div>

      {/* Combined 30 MB Storage & Overlay Quota Bar (Visible only in Advanced Features) */}
      {showAdvancedFeatures && (
        <div
          className={`mb-4 p-3 rounded-xl border text-xs transition-all animate-in fade-in duration-200 ${
            isStorageFull
              ? 'bg-rose-950/30 border-rose-500/40'
              : 'bg-slate-900/75 border-slate-800/90'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
              <Layers className="w-3.5 h-3.5 text-[#00f5d4]" />
              <span className="text-slate-300">
                Combined Size:{' '}
                <strong className={isStorageFull ? 'text-rose-400' : 'text-white'}>
                  {(usedCombinedBytes / (1024 * 1024)).toFixed(2)} MB
                </strong>{' '}
                / 200.0 MB
              </span>
              <span className="text-slate-600">•</span>
              <span className="text-slate-300">
                Images: <strong className="text-[#00f5d4]">{totalCombinedImages}/{MAX_OVERLAY_IMAGES}</strong>
              </span>
              <span className="text-slate-600">•</span>
              <span className="text-slate-300">
                Videos: <strong className="text-[#ff79ba]">{totalCombinedVideos}/{MAX_OVERLAY_VIDEOS}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2 font-mono text-[11px]">
              <span className="text-slate-400">
                {overlayRate <= 0 ? (
                  <span className="text-emerald-400 font-bold">FREE</span>
                ) : (
                  `${overlayRate.toFixed(2)} Credits`
                )}
                /Image •{' '}
                {videoOverlayRate <= 0 ? (
                  <span className="text-emerald-400 font-bold">FREE</span>
                ) : (
                  `${videoOverlayRate.toFixed(2)} Credits`
                )}
                /Video
              </span>
              {overlays.length > 0 && (
                totalOverlayCredits <= 0 ? (
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold">
                    FREE
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-[#00f5d4]/15 border border-[#00f5d4]/30 text-[#00f5d4] font-semibold">
                    +{totalOverlayCredits.toFixed(2)} Credits
                  </span>
                )
              )}
            </div>
          </div>
          <div className="w-full h-1.5 rounded-full bg-slate-950 overflow-hidden border border-slate-800/70">
            <div
              className={`h-full transition-all duration-300 ${
                storagePercent >= 95
                  ? 'bg-rose-500'
                  : storagePercent >= 80
                  ? 'bg-amber-400'
                  : 'bg-[#00f5d4]'
              }`}
              style={{ width: `${Math.max(2, storagePercent)}%` }}
            />
          </div>
          {isStorageFull && (
            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-rose-300">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
              <span>
                200.0 MB limit reached ({formatBytesCompact(remainingBytes)} free). Further overlay uploads are disabled for this video.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3 mb-4">
        <div className="text-[11px] text-slate-400">
          {draftOverlay ? (
            <span className="text-[#00f5d4] font-medium">
              Overlay Selection Mode Active
            </span>
          ) : (
            <span>Tap any word chip to edit text or timing</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const lastEnd = words.length > 0 ? words[words.length - 1].end : 0;
              const newWordObj: WordItem = {
                id: `w-user-${Date.now()}`,
                word: '',
                start: Math.round((lastEnd + 0.3) * 100) / 100,
                end: Math.round((lastEnd + 0.8) * 100) / 100,
              };
              setSelectedWord(newWordObj);
              setEditWordText('');
              setEditStartTime(newWordObj.start);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#00f5d4] hover:bg-[#00f5d4]/10 rounded-lg border border-[#00f5d4]/30 transition-all cursor-pointer"
            title="Manually add a new word and timestamp"
          >
            <Edit3 className="w-3 h-3" />
            <span>+ Add Word</span>
          </button>

          <button
            type="button"
            onClick={autoAlignTimestamps}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-[#00f5d4] hover:bg-[#00f5d4]/10 rounded-lg border border-[#00f5d4]/30 transition-all cursor-pointer"
            title="Auto-fix timestamp gaps"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Auto-Align Times</span>
          </button>

          {/* Image & Video Overlay Buttons shown only after opening Advanced Features */}
          {showAdvancedFeatures && (
            <>
              <button
                type="button"
                onClick={handleAddOverlayClick}
                disabled={canUseImageOverlays && (isCompressingOverlay || isUploadingVideoOverlay || Boolean(draftOverlay) || isMaxImagesReached || isStorageFull)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all animate-in fade-in duration-200 ${
                  !canUseImageOverlays
                    ? 'bg-slate-900/90 border-cyan-500/30 text-slate-300 hover:border-cyan-400/60 hover:text-cyan-200 cursor-pointer'
                    : isCompressingOverlay || isUploadingVideoOverlay || Boolean(draftOverlay) || isMaxImagesReached || isStorageFull
                    ? 'bg-slate-900 border-slate-800 text-slate-500 cursor-not-allowed opacity-60'
                    : 'bg-[#00f5d4]/15 hover:bg-[#00f5d4]/25 text-[#00f5d4] border-[#00f5d4]/50 cursor-pointer shadow-sm'
                }`}
                title={!canUseImageOverlays ? 'Requires 1 Month Access Pass or higher' : overlayRate <= 0 ? 'Import an image overlay (Free)' : `Import an image overlay (${overlayRate.toFixed(2)} Credits per image)`}
              >
                {!canUseImageOverlays ? (
                  <Lock className="w-3 h-3 text-cyan-400" />
                ) : isCompressingOverlay ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ImagePlus className="w-3.5 h-3.5" />
                )}
                <span>
                  {isCompressingOverlay ? 'Compressing...' : '+ Add Overlay'}
                </span>
                {!canUseImageOverlays && (
                  <span className="text-[9px] font-mono text-cyan-300 ml-0.5">1M+</span>
                )}
              </button>

              <button
                type="button"
                onClick={handleAddVideoOverlayClick}
                disabled={canUseVideoOverlays && (isCompressingOverlay || isUploadingVideoOverlay || Boolean(draftOverlay) || isMaxVideosReached || isStorageFull)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all animate-in fade-in duration-200 ${
                  !canUseVideoOverlays
                    ? 'bg-slate-900/90 border-fuchsia-500/30 text-slate-300 hover:border-fuchsia-400/60 hover:text-fuchsia-200 cursor-pointer'
                    : isCompressingOverlay || isUploadingVideoOverlay || Boolean(draftOverlay) || isMaxVideosReached || isStorageFull
                    ? 'bg-slate-900 border-slate-800 text-slate-500 cursor-not-allowed opacity-60'
                    : 'bg-[#f72585]/15 hover:bg-[#f72585]/25 text-[#ff6eb4] border-[#f72585]/50 cursor-pointer shadow-sm'
                }`}
                title={!canUseVideoOverlays ? 'Requires 3 Months Access Pass or VIP' : videoOverlayRate <= 0 ? 'Upload a 3-second video overlay clip up to 4 MB (Free)' : `Upload a 3-second video overlay clip up to 4 MB (${videoOverlayRate.toFixed(2)} Credits per clip)`}
              >
                {!canUseVideoOverlays ? (
                  <Lock className="w-3 h-3 text-fuchsia-400" />
                ) : isUploadingVideoOverlay ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <VideoIcon className="w-3.5 h-3.5" />
                )}
                <span>
                  {isUploadingVideoOverlay ? 'Compressing Video...' : '+ Add Video (3s)'}
                </span>
                {!canUseVideoOverlays && (
                  <span className="text-[9px] font-mono text-fuchsia-300 ml-0.5">3M+</span>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Status / Warning Banner */}
      {statusBanner && (
        <div
          className={`mb-4 p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 animate-in fade-in ${
            statusBanner.type === 'warning'
              ? 'bg-amber-500/10 border-amber-500/35 text-amber-200'
              : 'bg-[#00f5d4]/10 border-[#00f5d4]/30 text-[#00f5d4]'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusBanner.type === 'warning' && (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
            )}
            <span>{statusBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Active Overlay Configuration & Word Selection Panel */}
      {showAdvancedFeatures && draftOverlay && (
        <div className="mb-4 p-4 rounded-2xl bg-[#0d1524] border border-[#00f5d4]/50 shadow-lg space-y-3 animate-in fade-in duration-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className="w-14 h-14 rounded-xl overflow-hidden border-2 shrink-0 bg-slate-950 flex items-center justify-center"
                style={{ borderColor: draftOverlay.color }}
              >
                <img
                  src={draftOverlay.dataUrl}
                  alt={draftOverlay.name}
                  className="w-full h-full object-cover"
                />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-white truncate max-w-[160px]">
                    {draftOverlay.name}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {/* Compact In & Out Animation Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsAnimDropdownOpen((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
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
                      isAnimDropdownOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {isAnimDropdownOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      onClick={() => setIsAnimDropdownOpen(false)}
                    />
                    <div className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 w-44 rounded-xl bg-slate-950 border border-[#00f5d4]/40 shadow-2xl p-1 z-30 animate-in fade-in duration-150">
                      <div className="px-2 py-1 text-[9px] font-semibold uppercase tracking-wider text-slate-400 border-b border-slate-800/80 mb-0.5">
                        In & Out Animation
                      </div>
                      {OVERLAY_ANIMATION_OPTIONS.map((opt) => {
                        const isSelected = (draftOverlay.animation || 'none') === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setDraftOverlay({ ...draftOverlay, animation: opt.id });
                              setIsAnimDropdownOpen(false);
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
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  draftOverlay.wordIds.length === 0
                    ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    : 'bg-[#00f5d4] hover:bg-[#00e5ff] text-slate-950 cursor-pointer shadow-sm'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>Done</span>
              </button>
            </div>
          </div>

          {/* Placement Controls: Video (Top / Bottom / Full Screen) vs Image (Size + Position) */}
          {draftOverlay.mediaType === 'video' ? (
            <div className="pt-2 border-t border-slate-800/80">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-medium text-slate-400">
                  Video Overlay Placement (Muted • Max 3s)
                </span>
                <span className="text-[10px] font-mono text-[#ff79ba]">
                  {(() => {
                    const clipDur = draftOverlay.duration || 0;
                    const matchedDraft = words.filter((w) => draftOverlay.wordIds.includes(w.id));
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
                      className={`py-2 px-2 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
              <div>
                <span className="text-[11px] font-medium text-slate-400 block mb-1.5">
                  Overlay Size
                </span>
                <div className="grid grid-cols-3 gap-1.5">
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
                      className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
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
                className={
                  draftOverlay.size === 'fullscreen'
                    ? 'opacity-40 pointer-events-none select-none'
                    : ''
                }
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-medium text-slate-400">
                    Overlay Position
                  </span>
                  {draftOverlay.size === 'fullscreen' && (
                    <span className="text-[10px] font-mono text-[#00f5d4]">
                      Covers Full Frame
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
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
                      className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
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
        </div>
      )}

      {/* Saved Overlays Strip */}
      {showAdvancedFeatures && overlays.length > 0 && (
        <div className="mb-4 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-400 px-1">
            <span className="font-semibold uppercase tracking-wider text-slate-300">
              Added Overlays ({imageOverlayCount} Images • {videoOverlayCount} Videos)
            </span>
            <span className="font-mono text-[#00f5d4]">
              Subtitles always stay on top layer
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {overlays.map((ov, idx) => {
              const matched = words.filter((w) => ov.wordIds.includes(w.id));
              const timeLabel =
                matched.length > 0
                  ? `${Math.min(...matched.map((m) => m.start)).toFixed(1)}s–${Math.max(
                      ...matched.map((m) => m.end)
                    ).toFixed(1)}s`
                  : 'No words';
              const isVideo = ov.mediaType === 'video';
              const spanStart = matched.length > 0 ? Math.min(...matched.map((m) => Number(m.start) || 0)) : 0;
              const spanEnd = matched.length > 0 ? Math.max(...matched.map((m) => Number(m.end) || 0)) : 0;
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
              return (
                <div
                  key={ov.id}
                  className="flex items-center justify-between gap-2.5 p-2 rounded-xl bg-slate-900/80 border border-slate-800"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="relative w-10 h-10 rounded-lg overflow-hidden border-2 shrink-0 bg-slate-950 flex items-center justify-center"
                      style={{ borderColor: ov.color }}
                    >
                      {ov.dataUrl ? (
                        <img
                          src={ov.dataUrl}
                          alt={ov.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <VideoIcon className="w-4 h-4 text-[#ff79ba]" />
                      )}
                      {isVideo && (
                        <span className="absolute bottom-0 inset-x-0 bg-black/75 text-[7px] font-bold text-center text-[#ff79ba] py-0.5 leading-none">
                          VID
                        </span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: ov.color }}
                        />
                        <span className="text-xs font-semibold text-white truncate">
                          {isVideo ? `Video #${idx + 1}` : `Image #${idx + 1}`}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                          ({formatBytesCompact(ov.sizeBytes)})
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono truncate">
                        {placementLabel}{animBadge} • {ov.wordIds.length}w ({timeLabel}){videoModeBadge}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEditOverlay(ov)}
                      disabled={Boolean(draftOverlay)}
                      className="px-2 py-1 rounded-lg text-[11px] font-medium text-[#00f5d4] hover:bg-[#00f5d4]/10 border border-slate-800 hover:border-[#00f5d4]/40 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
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
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Content Area: Words Chips Grid */}
      <div className="p-5 sm:p-6 rounded-2xl bg-slate-900/60 border border-slate-800/90 shadow-inner min-h-[220px]">
        <div className="flex items-center justify-between mb-3">
          <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
            Subtitles
          </span>
          {!showAdvancedFeatures ? (
            <button
              type="button"
              onClick={() => setShowAdvancedFeatures(true)}
              className="text-[9px] font-medium text-slate-400 hover:text-[#00f5d4] underline underline-offset-2 tracking-wide transition-colors cursor-pointer"
            >
              Advanced Features
            </button>
          ) : overlays.length === 0 && !draftOverlay ? (
            <button
              type="button"
              onClick={() => setShowAdvancedFeatures(false)}
              className="text-[9px] font-medium text-slate-500 hover:text-slate-300 underline underline-offset-2 tracking-wide transition-colors cursor-pointer"
            >
              Hide Advanced
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2.5 items-center">
          {words.map((item, idx) => {
            const ownerOverlay = lockedWordOwnerMap.get(item.id);
            const isLockedByOther = Boolean(ownerOverlay);

            if (draftOverlay) {
              const { minIdx, maxIdx, selectedSet } = draftSelectionBounds;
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
                  onClick={() => handleToggleWordForDraft(item, idx)}
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border transition-all text-left shadow-sm ${
                    isLockedByOther
                      ? 'bg-slate-900/40 border-slate-800/70 opacity-45 cursor-not-allowed'
                      : isSelectedForDraft
                      ? 'bg-[#00f5d4]/15 border-[#00f5d4] text-white cursor-pointer'
                      : isAdjacentAvailable
                      ? 'bg-slate-800/90 hover:bg-slate-750 border-slate-600 hover:border-[#00f5d4]/70 cursor-pointer'
                      : 'bg-slate-900/30 border-slate-800/50 opacity-35 cursor-not-allowed'
                  }`}
                >
                  {/* Checkbox Indicator */}
                  {isLockedByOther && ownerOverlay ? (
                    <span
                      className="w-4 h-4 rounded flex items-center justify-center border shrink-0"
                      style={{
                        borderColor: ownerOverlay.color,
                        backgroundColor: `${ownerOverlay.color}22`,
                      }}
                      title="Assigned to an earlier overlay"
                    >
                      <Lock className="w-2.5 h-2.5" style={{ color: ownerOverlay.color }} />
                    </span>
                  ) : (
                    <span
                      className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                        isSelectedForDraft
                          ? 'bg-[#00f5d4] border-[#00f5d4] text-slate-950'
                          : isAdjacentAvailable
                          ? 'bg-slate-950 border-slate-500'
                          : 'bg-slate-950/60 border-slate-800'
                      }`}
                    >
                      {isSelectedForDraft && (
                        <Check className="w-3 h-3 stroke-[3]" />
                      )}
                    </span>
                  )}

                  <span
                    className={`font-hind text-base sm:text-lg ${
                      isSelectedForDraft
                        ? 'text-[#00f5d4] font-semibold'
                        : isLockedByOther
                        ? 'text-slate-500'
                        : 'text-slate-100'
                    }`}
                  >
                    {item.word}
                  </span>

                  <span className="text-[10px] font-mono text-slate-400 bg-slate-900/80 px-1.5 py-0.5 rounded border border-slate-800">
                    {item.start}s
                  </span>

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
            }

            // Default Word Edit Mode (shows subtle badge if assigned to an overlay)
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => openEditModal(item)}
                className="group inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-750 active:bg-slate-700 border border-slate-700/80 hover:border-[#00f5d4]/60 transition-all cursor-pointer text-left shadow-sm"
                style={
                  ownerOverlay
                    ? {
                        borderColor: `${ownerOverlay.color}80`,
                        backgroundColor: `${ownerOverlay.color}12`,
                      }
                    : undefined
                }
              >
                {ownerOverlay && (
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: ownerOverlay.color }}
                    title={`Overlay: ${ownerOverlay.name}`}
                  />
                )}
                <span className="font-hind text-base sm:text-lg text-slate-100 group-hover:text-[#00f5d4] transition-colors">
                  {item.word}
                </span>
                <span className="text-[10px] font-mono text-slate-400 group-hover:text-slate-300 bg-slate-900/80 px-1.5 py-0.5 rounded border border-slate-800">
                  {item.start}s
                </span>
                <Edit3 className="w-3 h-3 text-slate-500 group-hover:text-[#00f5d4] transition-colors shrink-0" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Action Footer */}
      <div className="mt-8 flex items-center justify-end pt-4 border-t border-slate-800/80">
        <button
          type="button"
          onClick={handleProceed}
          className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#00f5d4] hover:bg-[#00e5ff] text-slate-950 glow-cyan transition-all cursor-pointer whitespace-nowrap"
        >
          <span>Next</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Safe Dedicated Word Edit Modal (Prevents accidental deletion & layout jumps) */}
      {selectedWord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-sm rounded-2xl bg-[#0d131f] border border-slate-800 p-6 shadow-2xl relative glow-cyan-sm">
            <button
              type="button"
              onClick={() => setSelectedWord(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="text-base font-bold text-white mb-1">Edit Word</h3>
            <p className="text-xs text-slate-400 mb-4 font-mono">
              Original timing: {selectedWord.start}s – {selectedWord.end}s
            </p>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Word Text
                </label>
                <input
                  type="text"
                  autoFocus
                  value={editWordText}
                  onChange={(e) => setEditWordText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSaveModal()}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-750 text-white font-hind text-lg font-medium outline-none focus:border-[#00f5d4] transition-colors"
                  placeholder="Enter word..."
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Start Time (seconds)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max={Math.ceil(videoDuration || 65)}
                    value={editStartTime}
                    onChange={(e) => setEditStartTime(parseFloat(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-750 text-[#00f5d4] font-mono text-sm outline-none focus:border-[#00f5d4] transition-colors"
                  />
                  <span className="text-xs text-slate-400 font-mono">sec</span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={handleDeleteFromModal}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded-xl transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Word</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedWord(null)}
                    className="px-3.5 py-2 text-xs text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveModal}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-[#00f5d4] hover:bg-[#00e5ff] text-slate-950 transition-all cursor-pointer glow-cyan-sm"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Save</span>
                  </button>
                </div>
              </div>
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
