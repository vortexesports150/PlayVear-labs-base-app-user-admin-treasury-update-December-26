import React, { useState, useEffect, useRef } from 'react';
import { useBackButton } from '../../utils/backHandler';
import {
  X,
  Plus,
  Check,
  Layers,
  Focus,
  ChevronDown,
  Info,
  Loader2,
  AlertTriangle,
  Upload,
} from 'lucide-react';
import { readOriginalImageAsDataUrl } from '../utils/imageUploadHelper';
import {
  saveSlotPhotosToStorage,
  loadSlotPhotosFromStorage,
  clearSlotPhotosFromStorage,
  saveMultiScenePhotosToStorage,
  loadMultiScenePhotosFromStorage,
} from '../../services/slotPhotosStorage';
import {
  VerifiedFaceData,
  VerifiedAvatarSlotRecord,
  UserVerifiedAvatarsData,
  getVerifiedFaceReferenceUrls,
  getUserVerifiedAvatars,
  saveUserVerifiedAvatars,
  clearUserVerifiedAvatars,
} from '../../lib/firebase';
import {
  computeSha256HexPrefix,
  verifyAndStoreAvatarWithServer,
} from '../../utils/biometricVerification';

export type AvatarSceneMode = 'multi_scene' | 'single_scene';
export type VideoResolutionTier = '768p' | '1080p' | '2k';

/**
 * Calculates the maximum number of scenes allowed in Multi Scene mode (768p Standard)
 * based on the current audio duration:
 * - 5s–7s audio   -> 1
 * - 8s–11s audio  -> 2
 * - 12s–13s audio -> 3
 * - 14s–15s audio -> 4
 */
export function getMaxScenesForAudioDuration(durationSec?: number): number {
  const sec = Math.max(1, Math.round(Number(durationSec) || 5));
  if (sec <= 7) return 1;
  if (sec <= 11) return 2;
  if (sec <= 13) return 3;
  return 4;
}

interface PricingRates {
  heygenRate: number;
  heygen1080pRate: number;
  heygen2kRate: number;
}

interface AvatarSlotEntry {
  url: string;
  token?: string;
  verifiedAt?: string;
}

interface PendingImageConfirmation {
  target: UploadTarget;
  slotLabel: string;
  imageDataUrl: string;
}

interface ReferenceAngleModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: AvatarSceneMode;
  audioDuration?: number;
  resolution: VideoResolutionTier;
  onResolutionChange: (next: VideoResolutionTier) => void;
  pricingSettings?: PricingRates;
  initialNotice?: string | null;
  userId?: string | null;
  verifiedFace?: VerifiedFaceData | null;
  accessPassTierRank?: number;
  onRequireAccessPassUpgrade?: () => void;
  onRequireAuth?: () => void;
  onRequireBiometric?: () => void;
  onApplyImages: (
    images: string[],
    primaryImage: string,
    label: string,
    mode: AvatarSceneMode,
    preservedMultiPhotos?: string[],
    certificateMap?: Record<string, string>
  ) => void;
}

interface UploadTarget {
  mode: AvatarSceneMode | 'turbo_front';
  index: number | 'append';
}

function persistMultiUrls(list: AvatarSlotEntry[]) {
  saveMultiScenePhotosToStorage({
    scene1: list[0]?.url ?? null,
    scene2: list[1]?.url ?? null,
    scene3: list[2]?.url ?? null,
    scene4: list[3]?.url ?? null,
  }).catch(() => {});
}

function persistSingleUrl(entry: AvatarSlotEntry | null) {
  if (entry?.url) {
    saveSlotPhotosToStorage({
      front: entry.url,
      left: null,
      right: null,
      smile: null,
    }).catch(() => {});
  } else {
    clearSlotPhotosFromStorage().catch(() => {});
  }
}

function toVerifiedSlotRecord(entry: AvatarSlotEntry | null | undefined): VerifiedAvatarSlotRecord | undefined {
  if (
    entry &&
    typeof entry.url === 'string' &&
    entry.url.startsWith('https://') &&
    typeof entry.token === 'string' &&
    entry.token.length > 20
  ) {
    return {
      url: entry.url,
      token: entry.token,
      verifiedAt: entry.verifiedAt || new Date().toISOString(),
    };
  }
  return undefined;
}

function isSlotCertified(entry: AvatarSlotEntry | null | undefined): boolean {
  return Boolean(entry?.url?.startsWith('https://') && entry?.token && entry.token.length > 20);
}

function getTargetLabel(target: UploadTarget, multiCount: number): string {
  if (target.mode === 'turbo_front') return 'Main Front Photo';
  if (target.mode === 'single_scene') return 'Portrait Photo';
  const sceneNum = target.index === 'append' ? multiCount + 1 : target.index + 1;
  return `Scene ${sceneNum}`;
}

export function ReferenceAngleModal({
  isOpen,
  onClose,
  initialMode = 'multi_scene',
  audioDuration = 12,
  resolution,
  onResolutionChange,
  pricingSettings,
  initialNotice = null,
  userId = null,
  verifiedFace = null,
  accessPassTierRank = 3,
  onRequireAccessPassUpgrade,
  onRequireAuth,
  onRequireBiometric,
  onApplyImages,
}: ReferenceAngleModalProps) {
  const [activeMode, setActiveMode] = useState<AvatarSceneMode>(initialMode);
  const [multiSlots, setMultiSlots] = useState<AvatarSlotEntry[]>([]);
  const [singleSlot, setSingleSlot] = useState<AvatarSlotEntry | null>(null);
  const [modalNotice, setModalNotice] = useState<string | null>(null);

  // In-modal Confirmation Popup State (triggered on EVERY photo upload/change)
  const [pendingConfirm, setPendingConfirm] = useState<PendingImageConfirmation | null>(null);
  const [isVerifyingConfirm, setIsVerifyingConfirm] = useState(false);
  const [verifyStageText, setVerifyStageText] = useState('Verifying face identity...');
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetRef = useRef<UploadTarget | null>(null);
  const awaitingBiometricRef = useRef(false);

  const isTurboTier = resolution === '1080p' || resolution === '2k';
  const displayAudioSec = Math.max(1, Math.round(Number(audioDuration) || 12));
  const maxScenes = getMaxScenesForAudioDuration(Math.min(15, displayAudioSec));

  useEffect(() => {
    if (isOpen) {
      setActiveMode(initialMode);
      setModalNotice(initialNotice || null);
      setConfirmError(null);
    } else {
      setPendingConfirm(null);
      setConfirmError(null);
      setIsVerifyingConfirm(false);
      awaitingBiometricRef.current = false;
    }
  }, [isOpen, initialMode, initialNotice]);

  // Persist verified slots snapshot to Firestore + local storage cleanly
  const syncSlotsToCloudAndStorage = async (
    nextMulti: AvatarSlotEntry[],
    nextSingle: AvatarSlotEntry | null,
    modeOverride?: AvatarSceneMode
  ) => {
    persistMultiUrls(nextMulti);
    persistSingleUrl(nextSingle);

    if (!userId) return;
    const payload: Partial<UserVerifiedAvatarsData> = {
      activeMode: modeOverride || activeMode,
      single: toVerifiedSlotRecord(nextSingle),
      scene1: toVerifiedSlotRecord(nextMulti[0]),
      scene2: toVerifiedSlotRecord(nextMulti[1]),
      scene3: toVerifiedSlotRecord(nextMulti[2]),
      scene4: toVerifiedSlotRecord(nextMulti[3]),
    };

    const hasAnyVerified = Boolean(
      payload.single || payload.scene1 || payload.scene2 || payload.scene3 || payload.scene4
    );

    if (hasAnyVerified) {
      await saveUserVerifiedAvatars(userId, payload).catch(() => {});
    } else {
      await clearUserVerifiedAvatars(userId).catch(() => {});
    }
  };

  // Load saved cloud ImgBB verified slots + local fallback when modal opens
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    Promise.all([
      userId ? getUserVerifiedAvatars(userId).catch(() => null) : Promise.resolve(null),
      loadMultiScenePhotosFromStorage().catch(() => null),
      loadSlotPhotosFromStorage().catch(() => null),
    ]).then(([cloudAvatars, savedMulti, savedSingle]) => {
      if (cancelled) return;

      const cloudMulti = [
        cloudAvatars?.scene1,
        cloudAvatars?.scene2,
        cloudAvatars?.scene3,
        cloudAvatars?.scene4,
      ].filter(
        (s): s is VerifiedAvatarSlotRecord =>
          Boolean(s && typeof s.url === 'string' && s.url.startsWith('https://'))
      );

      if (cloudMulti.length > 0) {
        setMultiSlots(cloudMulti);
        persistMultiUrls(cloudMulti);
      } else {
        const legacyMulti = [
          savedMulti?.scene1,
          savedMulti?.scene2,
          savedMulti?.scene3,
          savedMulti?.scene4,
        ]
          .filter((img): img is string => typeof img === 'string' && img.length > 0)
          .map((url) => ({ url }));
        setMultiSlots(legacyMulti);
      }

      if (cloudAvatars?.single?.url?.startsWith('https://')) {
        setSingleSlot(cloudAvatars.single);
        persistSingleUrl(cloudAvatars.single);
      } else {
        const legacySingle =
          savedSingle?.front ||
          savedSingle?.left ||
          savedSingle?.right ||
          savedSingle?.smile ||
          null;
        setSingleSlot(legacySingle ? { url: legacySingle } : null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, userId]);

  const executeVerifyAndUpload = async (
    confirmation: PendingImageConfirmation,
    activeFace: VerifiedFaceData
  ) => {
    if (!userId) return;
    setIsVerifyingConfirm(true);
    setConfirmError(null);
    setVerifyStageText('Verifying face & saving photo...');

    try {
      const refHash = await computeSha256HexPrefix(activeFace.faceDataUrl);
      const res = await verifyAndStoreAvatarWithServer({
        userId,
        verifiedReferenceUrls: getVerifiedFaceReferenceUrls(activeFace),
        imageBase64: confirmation.imageDataUrl,
        faceRefHash: refHash || undefined,
      });

      if (!res.verified || !res.url || !res.verifiedToken) {
        setConfirmError(
          res.reason ||
            'Biometric Mismatch: could be a different person or lookalike'
        );
        return;
      }

      const verifiedEntry: AvatarSlotEntry = {
        url: res.url,
        token: res.verifiedToken,
        verifiedAt: res.verifiedAt || new Date().toISOString(),
      };

      let nextMulti = [...multiSlots];
      let nextSingle = singleSlot;

      if (confirmation.target.mode === 'turbo_front') {
        nextSingle = verifiedEntry;
        nextMulti = nextMulti.length > 0 ? [verifiedEntry, ...nextMulti.slice(1)] : [verifiedEntry];
      } else if (confirmation.target.mode === 'single_scene') {
        nextSingle = verifiedEntry;
      } else {
        if (confirmation.target.index === 'append') {
          if (nextMulti.length < 4) {
            nextMulti.push(verifiedEntry);
          }
        } else {
          nextMulti[confirmation.target.index] = verifiedEntry;
        }
      }

      setSingleSlot(nextSingle);
      setMultiSlots(nextMulti);
      setPendingConfirm(null);
      setConfirmError(null);
      setModalNotice(null);

      await syncSlotsToCloudAndStorage(nextMulti, nextSingle);
    } catch (err: any) {
      setConfirmError(
        err?.message || 'Verification failed. Please try again.'
      );
    } finally {
      setIsVerifyingConfirm(false);
    }
  };

  // Auto-resume pending photo verification immediately after the user finishes 1-time Live Biometric Onboarding
  useEffect(() => {
    if (
      awaitingBiometricRef.current &&
      pendingConfirm &&
      verifiedFace?.isVerified &&
      verifiedFace?.faceDataUrl &&
      userId &&
      !isVerifyingConfirm
    ) {
      awaitingBiometricRef.current = false;
      executeVerifyAndUpload(pendingConfirm, verifiedFace);
    }
  }, [verifiedFace, pendingConfirm, userId, isVerifyingConfirm]);



  const isMultiScene = activeMode === 'multi_scene';
  const visibleMultiSlots = multiSlots.slice(0, maxScenes);
  const canAddMoreScenes = visibleMultiSlots.length < maxScenes;

  // In 1080p / 2K, automatically show ONLY the primary Front image
  // while keeping all remaining multiSlots hidden (NEVER deleted!) so switching back to 768p restores them.
  const turboPrimarySlot = isMultiScene
    ? multiSlots[0] || singleSlot || null
    : singleSlot || multiSlots[0] || null;

  const activeCount = isTurboTier
    ? turboPrimarySlot
      ? 1
      : 0
    : isMultiScene
    ? visibleMultiSlots.length
    : singleSlot
    ? 1
    : 0;

  const activeRate =
    resolution === '2k'
      ? pricingSettings?.heygen2kRate ?? 13.35
      : resolution === '1080p'
      ? pricingSettings?.heygen1080pRate ?? 7.63
      : pricingSettings?.heygenRate ?? 2.95;

  const handleSwitchResolution = (nextRes: VideoResolutionTier) => {
    if (nextRes === '1080p' && accessPassTierRank < 2) {
      if (onRequireAccessPassUpgrade) {
        onRequireAccessPassUpgrade();
      } else {
        setModalNotice('1080p Full HD requires a 3 Months+ Access Pass.');
      }
      return;
    }
    if (nextRes === '2k' && accessPassTierRank < 3) {
      if (onRequireAccessPassUpgrade) {
        onRequireAccessPassUpgrade();
      } else {
        setModalNotice('2K Ultra HD is included in the 6 Months VIP Access Pass.');
      }
      return;
    }
    setModalNotice(null);
    onResolutionChange(nextRes);
  };

  const handleSwitchMode = (mode: AvatarSceneMode) => {
    setActiveMode(mode);
    setModalNotice(null);
  };

  const openFilePicker = (target: UploadTarget) => {
    setModalNotice(null);
    setConfirmError(null);
    uploadTargetRef.current = target;
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = uploadTargetRef.current;
    e.target.value = '';
    uploadTargetRef.current = null;
    if (!file || !target) return;

    try {
      const originalDataUrl = await readOriginalImageAsDataUrl(file);
      // Open Confirmation Popup instead of saving immediately unverified
      setConfirmError(null);
      setPendingConfirm({
        target,
        slotLabel: getTargetLabel(target, visibleMultiSlots.length),
        imageDataUrl: originalDataUrl,
      });
    } catch (err: any) {
      setModalNotice(err?.message || 'Image size exceeds the 10 MB limit');
    }
  };

  const handleTriggerLegacyReverify = (
    e: React.MouseEvent,
    target: UploadTarget,
    imageUrl: string
  ) => {
    e.stopPropagation();
    setConfirmError(null);
    setPendingConfirm({
      target,
      slotLabel: getTargetLabel(target, visibleMultiSlots.length),
      imageDataUrl: imageUrl,
    });
  };

  const handleConfirmPendingClick = async () => {
    if (!pendingConfirm || isVerifyingConfirm) return;

    if (!userId) {
      setConfirmError('অনুগ্রহ করে প্রথমে Google অ্যাকাউন্ট দিয়ে Sign In করুন।');
      onRequireAuth?.();
      return;
    }

    if (!verifiedFace?.isVerified || !verifiedFace?.faceDataUrl) {
      awaitingBiometricRef.current = true;
      setConfirmError(
        'প্রথমে ১ বারের লাইভ ফেস ভেরিফিকেশন সম্পন্ন করুন — তারপর এই ছবিটি স্বয়ংক্রিয়ভাবে ভেরিফাই হয়ে যাবে।'
      );
      onRequireBiometric?.();
      return;
    }

    await executeVerifyAndUpload(pendingConfirm, verifiedFace);
  };

  const handleCancelPendingConfirm = () => {
    if (isVerifyingConfirm) return;
    awaitingBiometricRef.current = false;
    setPendingConfirm(null);
    setConfirmError(null);
  };

  useBackButton(
    isOpen && Boolean(pendingConfirm),
    () => {
      if (!isVerifyingConfirm) handleCancelPendingConfirm();
    },
    40
  );

  if (!isOpen) return null;

  const handleRemoveMultiPhoto = (e: React.MouseEvent, idx: number) => {
    e.stopPropagation();
    const nextMulti = multiSlots.filter((_, i) => i !== idx);
    setMultiSlots(nextMulti);
    syncSlotsToCloudAndStorage(nextMulti, singleSlot);
  };

  const handleRemoveSinglePhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSingleSlot(null);
    syncSlotsToCloudAndStorage(multiSlots, null);
  };

  const handleRemoveTurboFrontPhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextMulti = multiSlots.length > 0 ? multiSlots.slice(1) : multiSlots;
    setSingleSlot(null);
    setMultiSlots(nextMulti);
    syncSlotsToCloudAndStorage(nextMulti, null);
  };

  const buildCertificateMap = (entries: AvatarSlotEntry[]): Record<string, string> => {
    const map: Record<string, string> = {};
    for (const item of entries) {
      if (item.url && item.token) {
        map[item.url] = item.token;
      }
    }
    return map;
  };

  const handleDone = () => {
    const allSlotsForCerts = [
      ...(singleSlot ? [singleSlot] : []),
      ...multiSlots,
    ];
    const certMap = buildCertificateMap(allSlotsForCerts);

    if (isTurboTier) {
      if (!turboPrimarySlot) return;
      if (!isSlotCertified(turboPrimarySlot)) {
        setPendingConfirm({
          target: { mode: 'turbo_front', index: 0 },
          slotLabel: 'Main Front Photo',
          imageDataUrl: turboPrimarySlot.url,
        });
        return;
      }
      const resLabel = resolution === '2k' ? '2K' : '1080p';
      onApplyImages(
        [turboPrimarySlot.url],
        turboPrimarySlot.url,
        `Front Photo (${resLabel})`,
        activeMode,
        multiSlots.map((s) => s.url),
        certMap
      );
      onClose();
      return;
    }

    if (isMultiScene) {
      if (visibleMultiSlots.length === 0) return;
      const firstUnverifiedIdx = visibleMultiSlots.findIndex((s) => !isSlotCertified(s));
      if (firstUnverifiedIdx !== -1) {
        setPendingConfirm({
          target: { mode: 'multi_scene', index: firstUnverifiedIdx },
          slotLabel: `Scene ${firstUnverifiedIdx + 1}`,
          imageDataUrl: visibleMultiSlots[firstUnverifiedIdx].url,
        });
        return;
      }
      const urls = visibleMultiSlots.map((s) => s.url);
      const label =
        urls.length > 1
          ? `Multi Scene (${urls.length} Scenes)`
          : 'Custom Photo';
      onApplyImages(
        urls,
        urls[0],
        label,
        'multi_scene',
        multiSlots.map((s) => s.url),
        certMap
      );
      onClose();
      return;
    }

    if (!singleSlot) return;
    if (!isSlotCertified(singleSlot)) {
      setPendingConfirm({
        target: { mode: 'single_scene', index: 0 },
        slotLabel: 'Portrait Photo',
        imageDataUrl: singleSlot.url,
      });
      return;
    }
    onApplyImages(
      [singleSlot.url],
      singleSlot.url,
      'Custom Photo',
      'single_scene',
      multiSlots.map((s) => s.url),
      certMap
    );
    onClose();
  };

  const renderSlotBadge = (
    entry: AvatarSlotEntry,
    target: UploadTarget
  ) => {
    if (isSlotCertified(entry)) {
      return (
        <span className="absolute bottom-1 left-1 right-1 z-10 py-0.5 px-1 rounded-md bg-emerald-950/90 border border-emerald-400/50 text-emerald-300 text-[9px] font-semibold flex items-center justify-center gap-0.5 pointer-events-none shadow">
          <Check className="w-2.5 h-2.5 shrink-0" />
          <span>Verified</span>
        </span>
      );
    }
    return (
      <button
        type="button"
        onClick={(e) => handleTriggerLegacyReverify(e, target, entry.url)}
        className="absolute bottom-1 left-1 right-1 z-20 py-0.5 px-1 rounded-md bg-amber-950/95 hover:bg-amber-900 border border-amber-400/70 text-amber-200 text-[9px] font-semibold flex items-center justify-center gap-0.5 cursor-pointer shadow"
        title="Verify this photo once to save"
      >
        <span>Verify</span>
      </button>
    );
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="fixed inset-0" onClick={() => !isVerifyingConfirm && onClose()} />

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileSelected}
      />

      {/* Modal Dialog */}
      <div className="relative z-10 w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-[#161c28]/95 border border-cyan-500/35 rounded-2xl p-4 sm:p-5 shadow-[0_0_35px_rgba(0,243,255,0.16)] flex flex-col gap-3.5 backdrop-blur-2xl text-slate-100 font-sans">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-cyan-900/40 pb-2.5">
          <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">
            Upload Image &amp; Quality Settings
          </h3>

          <button
            type="button"
            onClick={() => !isVerifyingConfirm && onClose()}
            className="h-8 w-8 rounded-lg text-slate-400 hover:text-white hover:bg-cyan-950/40 flex items-center justify-center transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Resolution / Video Quality Switcher */}
        <div className="flex flex-col gap-2">
          <div
            className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#0d131f] border border-cyan-900/50"
            role="group"
            aria-label="Video resolution and quality"
          >
            {(
              [
                { value: '768p', label: '768p', sub: 'Standard' },
                { value: '1080p', label: '1080p', sub: 'Full HD' },
                { value: '2k', label: '2K', sub: 'Ultra HD' },
              ] as const
            ).map(({ value, label, sub }) => {
              const isSelected = resolution === value;
              const isLocked =
                (value === '1080p' && accessPassTierRank < 2) ||
                (value === '2k' && accessPassTierRank < 3);
              const lockTag = value === '2k' ? 'VIP' : value === '1080p' ? '3M+' : '';
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => handleSwitchResolution(value)}
                  className={`py-2 px-2 rounded-lg flex flex-col items-center justify-center transition-all cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? value === '2k'
                        ? 'bg-gradient-to-r from-fuchsia-500 to-amber-400 text-black shadow-[0_0_12px_rgba(245,158,11,0.3)]'
                        : value === '1080p'
                        ? 'bg-gradient-to-r from-cyan-400 to-fuchsia-500 text-black shadow-[0_0_12px_rgba(0,240,255,0.3)]'
                        : 'bg-cyan-400 text-black shadow-[0_0_10px_rgba(0,240,255,0.28)]'
                      : isLocked
                      ? 'text-slate-400 hover:text-fuchsia-300 hover:bg-slate-800/50'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                  }`}
                >
                  <span className="text-xs font-bold leading-tight">
                    {label}
                    {isLocked && (
                      <span className="ml-1 text-[9px] font-semibold text-fuchsia-300">
                        · {lockTag}
                      </span>
                    )}
                  </span>
                  <span
                    className={`text-[10px] leading-tight mt-0.5 ${
                      isSelected ? 'text-black/80 font-semibold' : 'text-slate-400'
                    }`}
                  >
                    {sub}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Dynamic Tier Capability Note */}
          <div className="rounded-xl bg-[#0c1220] border border-cyan-900/45 px-3 py-2.5 text-[11px] leading-relaxed text-slate-300">
            {isTurboTier ? (
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-cyan-300 font-semibold">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {resolution === '2k' ? '2K Ultra HD' : '1080p Full HD'} · PlayVear Pro Mode · {activeRate.toFixed(2)} Credits/s
                  </span>
                </div>
                <p className="text-slate-300/90">
                  Generates ultra-realistic video from a single main front photo. No 15s limit — supports long 20–60+s audio with natural expressions and crisp lip-sync matching your audio.
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-cyan-300 font-semibold">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>768p Standard · Multi-Scene &amp; Budget Mode</span>
                </div>
                <p className="text-slate-300/90">
                  Create up to 15-second videos at low cost ({activeRate.toFixed(2)} Credits/s). Use 1–4 Multi-Scene photos based on audio duration, plus an optional Reference Video.
                </p>
                {displayAudioSec > 15 && (
                  <p className="text-amber-300 pt-0.5">
                    আপনার বর্তমান অডিও {displayAudioSec}s — 768p-এ সর্বোচ্চ 15s পর্যন্ত তৈরি হবে। সম্পূর্ণ অডিওর জন্য 1080p বা 2K সিলেক্ট করুন।
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {modalNotice && (
          <div className="px-3 py-2 rounded-xl bg-amber-950/50 border border-amber-500/40 text-amber-200 text-xs flex items-center justify-between gap-2">
            <span>{modalNotice}</span>
            <button
              type="button"
              onClick={() => setModalNotice(null)}
              className="text-amber-300 hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* DYNAMIC LAYOUT SECTION: 1080p/2K (Single Main Front Image) vs 768p (Multi/Single Scene) */}
        {isTurboTier ? (
          /* 1080p / 2K LAYOUT: Single Main Front Image ONLY */
          <div className="flex flex-col items-center justify-center gap-2 py-1">
            <div className="text-center text-xs font-medium text-slate-300">
              Main Front Photo <span className="text-slate-500">·</span>{' '}
              <span className="text-cyan-300 font-mono tabular-nums">
                {turboPrimarySlot ? '1 of 1' : '0 of 1'}
              </span>
            </div>

            {turboPrimarySlot ? (
              <div
                onClick={() => openFilePicker({ mode: 'turbo_front', index: 0 })}
                className="group relative w-[96px] sm:w-[108px] rounded-xl overflow-hidden aspect-[9/16] border border-cyan-400/80 bg-black shadow-[0_0_16px_rgba(0,243,255,0.22)] transition-transform duration-150 hover:scale-[1.03] cursor-pointer"
                title="Click to replace main front photo"
              >
                <img
                  src={turboPrimarySlot.url}
                  alt="Main front portrait"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-center group-hover:opacity-90 transition-opacity"
                />

                {renderSlotBadge(turboPrimarySlot, { mode: 'turbo_front', index: 0 })}

                <button
                  type="button"
                  onClick={handleRemoveTurboFrontPhoto}
                  title="Remove"
                  className="absolute top-1 right-1 z-20 w-5 h-5 rounded-full bg-black/80 hover:bg-rose-600 text-white border border-white/20 flex items-center justify-center transition-colors shadow cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => openFilePicker({ mode: 'turbo_front', index: 0 })}
                className="group w-[96px] sm:w-[108px] rounded-xl aspect-[9/16] border-2 border-dashed border-cyan-500/45 hover:border-cyan-400 bg-[#0d131f] hover:bg-cyan-950/25 flex flex-col items-center justify-center gap-1.5 transition-all duration-150 cursor-pointer"
                title="Upload Front Photo"
              >
                <div className="w-9 h-9 rounded-full bg-cyan-950/80 border border-cyan-400/50 group-hover:border-cyan-300 group-hover:bg-cyan-900/70 flex items-center justify-center transition-transform group-hover:scale-105 shadow-[0_0_12px_rgba(0,243,255,0.18)]">
                  <Plus className="w-4 h-4 text-cyan-300 stroke-[2.5]" />
                </div>
                <span className="text-[10px] font-medium text-cyan-300/90">Front Photo</span>
              </button>
            )}
          </div>
        ) : (
          /* 768p LAYOUT: Multi Scene & Single Scene Selector + All Uploaded Photos */
          <div className="flex flex-col gap-3">
            {/* Mode Tabs */}
            <div className="inline-flex items-center self-center gap-1 p-0.5 rounded-lg bg-[#0d131f] border border-cyan-900/50">
              <button
                type="button"
                onClick={() => handleSwitchMode('multi_scene')}
                className={`py-1.5 px-3 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  isMultiScene
                    ? 'bg-gradient-to-r from-cyan-400 to-cyan-500 text-black shadow-[0_0_10px_rgba(0,243,255,0.28)]'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                }`}
              >
                <Layers className="w-3 h-3 shrink-0" />
                <span>Use Multi Scene</span>
              </button>

              <button
                type="button"
                onClick={() => handleSwitchMode('single_scene')}
                className={`py-1.5 px-3 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  !isMultiScene
                    ? 'bg-gradient-to-r from-cyan-400 to-cyan-500 text-black shadow-[0_0_10px_rgba(0,243,255,0.28)]'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                }`}
              >
                <Focus className="w-3 h-3 shrink-0" />
                <span>Use Single Scene</span>
              </button>
            </div>

            {isMultiScene ? (
              <div className="space-y-2.5 py-1">
                <div className="text-center text-xs font-semibold text-cyan-300 tabular-nums">
                  {visibleMultiSlots.length} of {maxScenes}
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
                  {visibleMultiSlots.map((slot, idx) => (
                    <div
                      key={`scene-${idx}`}
                      onClick={() => openFilePicker({ mode: 'multi_scene', index: idx })}
                      className="group relative w-[76px] sm:w-[90px] rounded-xl overflow-hidden aspect-[9/16] border border-cyan-400/80 bg-black shadow-[0_0_12px_rgba(0,243,255,0.2)] transition-transform duration-150 hover:scale-[1.03] cursor-pointer shrink-0"
                      title="Click to replace photo"
                    >
                      <img
                        src={slot.url}
                        alt={`Scene ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-center group-hover:opacity-90 transition-opacity"
                      />

                      {renderSlotBadge(slot, { mode: 'multi_scene', index: idx })}

                      <button
                        type="button"
                        onClick={(e) => handleRemoveMultiPhoto(e, idx)}
                        title="Remove"
                        className="absolute top-1 right-1 z-20 w-5 h-5 rounded-full bg-black/80 hover:bg-rose-600 text-white border border-white/20 flex items-center justify-center transition-colors shadow cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}

                  {canAddMoreScenes && (
                    <button
                      type="button"
                      onClick={() => openFilePicker({ mode: 'multi_scene', index: 'append' })}
                      className="group relative w-[76px] sm:w-[90px] rounded-xl aspect-[9/16] border-2 border-dashed border-cyan-500/45 hover:border-cyan-400 bg-[#0d131f] hover:bg-cyan-950/25 flex items-center justify-center transition-all duration-150 cursor-pointer shrink-0"
                      title="Add Image"
                    >
                      <div className="w-8 h-8 rounded-full bg-cyan-950/80 border border-cyan-400/50 group-hover:border-cyan-300 group-hover:bg-cyan-900/70 flex items-center justify-center transition-transform group-hover:scale-105 shadow-[0_0_10px_rgba(0,243,255,0.16)]">
                        <Plus className="w-4 h-4 text-cyan-300 stroke-[2.5]" />
                      </div>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-center py-1">
                {singleSlot ? (
                  <div
                    onClick={() => openFilePicker({ mode: 'single_scene', index: 0 })}
                    className="group relative w-[90px] sm:w-[98px] rounded-xl overflow-hidden aspect-[9/16] border border-cyan-400/80 bg-black shadow-[0_0_14px_rgba(0,243,255,0.22)] transition-transform duration-150 hover:scale-[1.03] cursor-pointer"
                    title="Click to replace photo"
                  >
                    <img
                      src={singleSlot.url}
                      alt="Selected portrait"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-center group-hover:opacity-90 transition-opacity"
                    />

                    {renderSlotBadge(singleSlot, { mode: 'single_scene', index: 0 })}

                    <button
                      type="button"
                      onClick={handleRemoveSinglePhoto}
                      title="Remove"
                      className="absolute top-1 right-1 z-20 w-5 h-5 rounded-full bg-black/80 hover:bg-rose-600 text-white border border-white/20 flex items-center justify-center transition-colors shadow cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => openFilePicker({ mode: 'single_scene', index: 0 })}
                    className="group w-[90px] sm:w-[98px] rounded-xl aspect-[9/16] border-2 border-dashed border-cyan-500/45 hover:border-cyan-400 bg-[#0d131f] hover:bg-cyan-950/25 flex items-center justify-center transition-all duration-150 cursor-pointer"
                    title="Add Image"
                  >
                    <div className="w-9 h-9 rounded-full bg-cyan-950/80 border border-cyan-400/50 group-hover:border-cyan-300 group-hover:bg-cyan-900/70 flex items-center justify-center transition-transform group-hover:scale-105 shadow-[0_0_12px_rgba(0,243,255,0.18)]">
                      <Plus className="w-4 h-4 text-cyan-300 stroke-[2.5]" />
                    </div>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Footer Action */}
        {activeCount > 0 && (
          <div className="flex flex-col items-center justify-center gap-1.5 pt-1">
            <button
              type="button"
              onClick={handleDone}
              className="py-2 px-6 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 whitespace-nowrap bg-gradient-to-r from-cyan-400 to-cyan-500 hover:from-cyan-300 hover:to-cyan-400 text-black shadow-[0_0_14px_rgba(0,240,255,0.3)] cursor-pointer active:scale-95"
            >
              <Check className="w-3.5 h-3.5 stroke-[3]" />
              <span>Done</span>
            </button>
          </div>
        )}

        {/* Bottom Note */}
        <p className="text-[6px] leading-tight text-slate-400/80 text-center pt-0.5">
          Note: Lightly AI-edited photos, outfit changes, and background changes are supported, but heavily AI-edited or face-altered images are not supported.
        </p>

        {/* INLINE CONFIRMATION & 1-TIME FACE VERIFICATION POPUP OVERLAY */}
        {pendingConfirm && (
          <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md rounded-2xl animate-in fade-in duration-150">
            <div className="w-full max-w-sm rounded-2xl bg-[#0e1524] border border-cyan-400/55 p-4 sm:p-5 shadow-[0_0_32px_rgba(0,240,255,0.28)] flex flex-col items-center text-center gap-3">
              <div className="flex items-center justify-between w-full">
                <span className="text-[11px] font-semibold text-cyan-300">
                  Confirm &amp; Verify · {pendingConfirm.slotLabel}
                </span>
                {!isVerifyingConfirm && (
                  <button
                    type="button"
                    onClick={handleCancelPendingConfirm}
                    className="h-6 w-6 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                    title="Cancel"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Portrait Preview */}
              <div className="relative w-28 sm:w-32 aspect-[9/16] rounded-xl overflow-hidden border-2 border-cyan-400/75 bg-black shadow-[0_0_20px_rgba(0,240,255,0.22)]">
                <img
                  src={pendingConfirm.imageDataUrl}
                  alt="Selected preview"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-center"
                />
                {isVerifyingConfirm && (
                  <div className="absolute inset-0 bg-black/70 backdrop-blur-[2px] flex flex-col items-center justify-center p-2 gap-2">
                    <Loader2 className="w-6 h-6 text-cyan-400 animate-spin" />
                    <span className="text-[10px] font-semibold text-cyan-200 leading-tight">
                      Verifying...
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <h4 className="text-sm font-bold text-white">
                  Confirm This Image?
                </h4>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Once confirmed, the face in this photo will be verified once and saved. After that, you won't need face verification again when creating videos with this photo.
                </p>
              </div>

              {isVerifyingConfirm && (
                <div className="w-full px-3 py-2 rounded-xl bg-cyan-950/60 border border-cyan-500/40 text-cyan-200 text-[11px] font-medium flex items-center justify-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-cyan-400" />
                  <span>{verifyStageText}</span>
                </div>
              )}

              {confirmError && !isVerifyingConfirm && (
                <div className="w-full px-3 py-2 rounded-xl bg-rose-950/60 border border-rose-500/45 text-rose-200 text-[11px] leading-relaxed text-left flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{confirmError}</span>
                </div>
              )}

              <div className="flex items-center gap-2 w-full pt-1">
                <button
                  type="button"
                  disabled={isVerifyingConfirm}
                  onClick={handleCancelPendingConfirm}
                  className="flex-1 py-2 px-3 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>

                {confirmError && !isVerifyingConfirm ? (
                  <button
                    type="button"
                    onClick={() => openFilePicker(pendingConfirm.target)}
                    className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-cyan-400 to-cyan-500 hover:from-cyan-300 hover:to-cyan-400 text-black text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-[0_0_14px_rgba(0,240,255,0.28)]"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Pick Another</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isVerifyingConfirm}
                    onClick={handleConfirmPendingClick}
                    className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-cyan-400 to-cyan-500 hover:from-cyan-300 hover:to-cyan-400 text-black text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-[0_0_16px_rgba(0,240,255,0.35)] disabled:opacity-60 active:scale-95"
                  >
                    {isVerifyingConfirm ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Verifying...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>Confirm &amp; Verify</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

