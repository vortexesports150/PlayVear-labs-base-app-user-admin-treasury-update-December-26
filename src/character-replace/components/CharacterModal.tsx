import React, { useState, useEffect, useRef } from 'react';
import { useBackButton } from '../../utils/backHandler';
import {
  X,
  Upload,
  Check,
  Trash2,
  UserCheck,
  Maximize2,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { CharacterAngleSlot } from '../types';
import {
  SAMPLE_CHARACTER_SLOTS,
  saveCustomSlots,
  clearSavedCustomSlots,
} from '../utils/sampleData';
import { ImagePreviewModal } from './ImagePreviewModal';
import { readOriginalImageAsDataUrl } from '../../video-generator/utils/imageUploadHelper';
import {
  VerifiedFaceData,
  VerifiedAvatarSlotRecord,
  UserVerifiedCharacterReplaceAvatarsData,
  getVerifiedFaceReferenceUrls,
  saveUserVerifiedCharacterReplaceAvatars,
  clearUserVerifiedCharacterReplaceAvatars,
} from '../../lib/firebase';
import {
  computeSha256HexPrefix,
  verifyAndStoreAvatarWithServer,
} from '../../utils/biometricVerification';

interface CharacterModalProps {
  isOpen: boolean;
  onClose: () => void;
  slots: CharacterAngleSlot[];
  onSlotsChange: (slots: CharacterAngleSlot[]) => void;
  userId?: string | null;
  verifiedFace?: VerifiedFaceData | null;
  onRequireAuth?: () => void;
  onRequireBiometric?: () => void;
}

interface PendingCrConfirmation {
  slotId: string;
  slotIndex: number;
  slotLabel: string;
  imageDataUrl: string;
}

function isSampleSlot(slot: CharacterAngleSlot): boolean {
  return Boolean(
    slot.url && SAMPLE_CHARACTER_SLOTS.some((demo) => demo.url === slot.url)
  );
}

export function isCrSlotCertified(slot: CharacterAngleSlot | null | undefined): boolean {
  return Boolean(
    slot &&
      typeof slot.url === 'string' &&
      slot.url.startsWith('https://') &&
      typeof slot.token === 'string' &&
      slot.token.length > 20
  );
}

function toVerifiedRecord(
  slot: CharacterAngleSlot | undefined
): VerifiedAvatarSlotRecord | undefined {
  if (slot && isCrSlotCertified(slot) && slot.url && slot.token) {
    return {
      url: slot.url,
      token: slot.token,
      verifiedAt: slot.verifiedAt || new Date().toISOString(),
    };
  }
  return undefined;
}

export const CharacterModal: React.FC<CharacterModalProps> = ({
  isOpen,
  onClose,
  slots,
  onSlotsChange,
  userId = null,
  verifiedFace = null,
  onRequireAuth,
  onRequireBiometric,
}) => {
  const [processingSlotId, setProcessingSlotId] = useState<string | null>(null);
  const [previewSlotId, setPreviewSlotId] = useState<string | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [modalNotice, setModalNotice] = useState<string | null>(null);

  // In-modal Confirmation & 1-Time Face Verification Popup State (matching Step 2)
  const [pendingConfirm, setPendingConfirm] = useState<PendingCrConfirmation | null>(null);
  const [isVerifyingConfirm, setIsVerifyingConfirm] = useState(false);
  const [verifyStageText, setVerifyStageText] = useState('Verifying face & saving photo...');
  const [confirmError, setConfirmError] = useState<string | null>(null);

  useBackButton(
    isOpen && Boolean(pendingConfirm),
    () => {
      if (!isVerifyingConfirm) {
        setPendingConfirm(null);
        setConfirmError(null);
      }
    },
    40
  );
  useBackButton(isOpen && isPreviewOpen, () => setIsPreviewOpen(false), 40);

  const repickSlotRef = useRef<{ slotId: string; slotIndex: number } | null>(null);
  const repickInputRef = useRef<HTMLInputElement | null>(null);
  const awaitingBiometricRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      setPendingConfirm(null);
      setConfirmError(null);
      setModalNotice(null);
      setIsVerifyingConfirm(false);
      awaitingBiometricRef.current = false;
    }
  }, [isOpen]);

  const syncVerifiedSlotsToCloud = async (nextSlots: CharacterAngleSlot[]) => {
    if (!userId) return;
    const payload: Partial<UserVerifiedCharacterReplaceAvatarsData> = {
      slot1: toVerifiedRecord(nextSlots[0]),
      slot2: toVerifiedRecord(nextSlots[1]),
      slot3: toVerifiedRecord(nextSlots[2]),
      slot4: toVerifiedRecord(nextSlots[3]),
    };

    const hasAnyVerified = Boolean(
      payload.slot1 || payload.slot2 || payload.slot3 || payload.slot4
    );

    if (hasAnyVerified) {
      await saveUserVerifiedCharacterReplaceAvatars(userId, payload).catch(() => {});
    } else {
      await clearUserVerifiedCharacterReplaceAvatars(userId).catch(() => {});
    }
  };

  const executeVerifyAndUpload = async (
    confirmation: PendingCrConfirmation,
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
          res.reason || 'Biometric Mismatch: could be a different person or lookalike'
        );
        return;
      }

      const updated = slots.map((s) =>
        s.id === confirmation.slotId
          ? {
              ...s,
              url: res.url!,
              token: res.verifiedToken!,
              verifiedAt: res.verifiedAt || new Date().toISOString(),
              file: undefined,
            }
          : s
      );

      saveCustomSlots(updated);
      onSlotsChange(updated);
      setPendingConfirm(null);
      setConfirmError(null);
      setModalNotice(null);

      await syncVerifiedSlotsToCloud(updated);
    } catch (err: any) {
      setConfirmError(err?.message || 'Verification failed. Please try again.');
    } finally {
      setIsVerifyingConfirm(false);
    }
  };

  // Auto-resume pending photo verification immediately after 1-time Live Biometric Onboarding completes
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

  if (!isOpen) return null;

  // Opens confirmation & 1-time face verification popup for any uploaded slot photo
  const handleFileSelectedForSlot = async (
    slotId: string,
    slotIndex: number,
    file: File | undefined
  ) => {
    if (!file) return;
    setProcessingSlotId(slotId);
    setModalNotice(null);
    setConfirmError(null);

    try {
      const originalDataUrl = await readOriginalImageAsDataUrl(file);
      const targetSlot = slots[slotIndex];
      setPendingConfirm({
        slotId,
        slotIndex,
        slotLabel: targetSlot ? `Img ${slotIndex + 1} (${targetSlot.label})` : `Img ${slotIndex + 1}`,
        imageDataUrl: originalDataUrl,
      });
    } catch (err: any) {
      setModalNotice(err?.message || 'Image size exceeds the 10 MB limit.');
    } finally {
      setProcessingSlotId(null);
    }
  };

  const handleTriggerLegacyReverify = (
    slot: CharacterAngleSlot,
    slotIndex: number,
    e: React.MouseEvent
  ) => {
    e.stopPropagation();
    e.preventDefault();
    if (!slot.url) return;
    setConfirmError(null);
    setModalNotice(null);
    setPendingConfirm({
      slotId: slot.id,
      slotIndex,
      slotLabel: `Img ${slotIndex + 1} (${slot.label})`,
      imageDataUrl: slot.url,
    });
  };

  const handleConfirmPendingClick = async () => {
    if (!pendingConfirm || isVerifyingConfirm) return;

    if (!userId) {
      setConfirmError('Please sign in with your Google account first.');
      onRequireAuth?.();
      return;
    }

    if (!verifiedFace?.isVerified || !verifiedFace?.faceDataUrl) {
      awaitingBiometricRef.current = true;
      setConfirmError(
        'Please complete 1-time live face verification first — this photo will then be verified automatically.'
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

  const handlePickAnotherFromConfirm = () => {
    if (!pendingConfirm || isVerifyingConfirm) return;
    repickSlotRef.current = {
      slotId: pendingConfirm.slotId,
      slotIndex: pendingConfirm.slotIndex,
    };
    repickInputRef.current?.click();
  };

  const handleOpenPreview = (slotId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setPreviewSlotId(slotId);
    setIsPreviewOpen(true);
  };

  const handleClearSlot = (slotId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const updated = slots.map((s) =>
      s.id === slotId ? { ...s, url: null, token: undefined, verifiedAt: undefined, file: undefined } : s
    );
    saveCustomSlots(updated);
    onSlotsChange(updated);
    syncVerifiedSlotsToCloud(updated);
  };

  const handleResetToDemo = () => {
    setModalNotice(null);
    clearSavedCustomSlots();
    onSlotsChange(SAMPLE_CHARACTER_SLOTS);
    if (userId) {
      clearUserVerifiedCharacterReplaceAvatars(userId).catch(() => {});
    }
  };

  const handleClearAll = () => {
    setModalNotice(null);
    clearSavedCustomSlots();
    const emptySlots = slots.map((s) => ({
      ...s,
      url: null,
      token: undefined,
      verifiedAt: undefined,
      file: undefined,
    }));
    onSlotsChange(emptySlots);
    if (userId) {
      clearUserVerifiedCharacterReplaceAvatars(userId).catch(() => {});
    }
  };

  const handleApplyAndDone = () => {
    const firstUnverifiedIdx = slots.findIndex(
      (s) => Boolean(s.url) && !isSampleSlot(s) && !isCrSlotCertified(s)
    );
    if (firstUnverifiedIdx !== -1) {
      const target = slots[firstUnverifiedIdx];
      setConfirmError(null);
      setPendingConfirm({
        slotId: target.id,
        slotIndex: firstUnverifiedIdx,
        slotLabel: `Img ${firstUnverifiedIdx + 1} (${target.label})`,
        imageDataUrl: target.url!,
      });
      return;
    }
    onClose();
  };

  const loadedCount = slots.filter((s) => Boolean(s.url)).length;

  return (
    <div
      onClick={() => !isVerifyingConfirm && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4 bg-black/90 backdrop-blur-md animate-in fade-in duration-200"
    >
      <input
        ref={repickInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const target = repickSlotRef.current;
          e.target.value = '';
          repickSlotRef.current = null;
          if (file && target) {
            handleFileSelectedForSlot(target.slotId, target.slotIndex, file);
          }
        }}
      />

      <div
        className="relative w-full h-full max-w-none max-h-none sm:w-[92vw] sm:h-[90vh] sm:max-w-6xl sm:rounded-2xl bg-[#12151e] border-0 sm:border sm:border-slate-700/80 rounded-none shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between bg-[#090b12] flex-shrink-0">
          <h3 className="text-xs sm:text-sm font-bold text-slate-100 tracking-tight">
            Upload Character Photos
          </h3>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetToDemo}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-mono text-slate-300 hover:text-white flex items-center justify-center transition-all cursor-pointer"
              title="Reset to sample photos"
            >
              <span>Reset image</span>
            </button>

            {loadedCount > 0 && (
              <button
                type="button"
                onClick={handleClearAll}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/60 border border-slate-700 hover:border-rose-500/40 text-xs font-mono text-slate-400 hover:text-rose-300 flex items-center gap-1 transition-all cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => !isVerifyingConfirm && onClose()}
              className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer ml-1"
              title="Close"
            >
              <X className="w-4.5 h-4.5" />
            </button>
          </div>
        </div>

        {/* Notice banner (e.g., file size limit) */}
        {modalNotice && (
          <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-amber-950/55 border border-amber-500/45 text-amber-200 text-xs flex items-center justify-between gap-2 flex-shrink-0">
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

        {/* 4 Angle Slots */}
        <div className="flex-1 p-3 pt-3 sm:p-6 sm:pt-4 bg-[#0c0e16] overflow-y-auto scrollbar-thin scrollbar-thumb-slate-700 flex flex-col items-center justify-start">
          <div className="grid grid-cols-4 gap-3 sm:gap-3.5 max-w-[365px] mx-auto w-full mt-1 sm:mt-2">
            {slots.map((slot, index) => {
              const imageIndex = index + 1;
              const isProcessingThis = processingSlotId === slot.id;
              const inputId = `slot-file-input-${slot.id}`;
              const sample = isSampleSlot(slot);
              const certified = isCrSlotCertified(slot);

              return (
                <div key={slot.id} className="flex flex-col items-center w-full">
                  <input
                    id={inputId}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleFileSelectedForSlot(slot.id, index, file);
                      if (e.target) e.target.value = '';
                    }}
                  />

                  <div
                    className={`group relative aspect-[9/16] w-full max-w-[94px] rounded-xl border transition-all duration-200 overflow-hidden shadow-lg ${
                      slot.url
                        ? certified
                          ? 'border-emerald-400/70 hover:border-emerald-300 bg-black'
                          : 'border-slate-700/80 hover:border-slate-500 bg-black'
                        : 'border-dashed border-slate-700/80 hover:border-slate-500 bg-slate-900/60 hover:bg-slate-800/80'
                    }`}
                  >
                    <label
                      htmlFor={inputId}
                      className="absolute inset-0 z-10 cursor-pointer flex flex-col items-center justify-center"
                      title={
                        slot.url
                          ? 'Click to select or replace photo'
                          : 'Click to select photo'
                      }
                    >
                      {isProcessingThis ? (
                        <div className="h-full w-full flex flex-col items-center justify-center p-1 text-center bg-black/85 z-20">
                          <Loader2 className="w-4 h-4 text-slate-300 animate-spin mb-1" />
                          <span className="text-[8px] text-slate-300 font-mono">
                            Loading...
                          </span>
                        </div>
                      ) : slot.url ? (
                        <>
                          <img
                            src={slot.url}
                            alt={slot.label}
                            referrerPolicy="no-referrer"
                            className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-200 pointer-events-none"
                          />

                          <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center transition-opacity backdrop-blur-[1px] p-1 text-center pointer-events-none">
                            <span className="px-1.5 py-0.5 rounded-full bg-slate-950/90 border border-slate-700 text-[8px] font-mono text-slate-200 flex items-center gap-0.5">
                              <Upload className="w-2.5 h-2.5 text-slate-300" /> Tap
                            </span>
                          </div>
                        </>
                      ) : (
                        <div className="h-full flex flex-col items-center justify-center p-1 text-center pointer-events-none">
                          <div className="w-6 h-6 rounded-full border border-slate-700 bg-slate-800 flex items-center justify-center text-slate-300 group-hover:scale-110 transition-all mb-1 shadow-inner">
                            <Upload className="w-3 h-3" />
                          </div>
                          <span className="text-[8px] text-slate-300 font-mono font-medium underline">
                            Pick
                          </span>
                        </div>
                      )}
                    </label>

                    {/* Top action buttons */}
                    {slot.url && !isProcessingThis && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => handleOpenPreview(slot.id, e)}
                          title="View large preview"
                          className="absolute top-1 left-1 w-4 h-4 rounded-full bg-black/85 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center opacity-85 group-hover:opacity-100 transition-all z-20 cursor-pointer border border-slate-700 shadow-sm"
                        >
                          <Maximize2 className="w-2 h-2" />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => handleClearSlot(slot.id, e)}
                          title="Remove photo"
                          className="absolute top-1 right-1 w-4 h-4 rounded-full bg-black/85 hover:bg-rose-600 text-slate-300 hover:text-white flex items-center justify-center opacity-85 group-hover:opacity-100 transition-all z-20 cursor-pointer border border-slate-700 hover:border-rose-500 shadow-sm"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </>
                    )}

                    {/* Bottom verification badge (matching Step 2) */}
                    {slot.url && !isProcessingThis && !sample && (
                      certified ? (
                        <span className="absolute bottom-1 left-1 right-1 z-10 py-0.5 px-1 rounded-md bg-emerald-950/90 border border-emerald-400/50 text-emerald-300 text-[8.5px] font-semibold flex items-center justify-center gap-0.5 pointer-events-none shadow">
                          <Check className="w-2.5 h-2.5 shrink-0" />
                          <span>Verified</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => handleTriggerLegacyReverify(slot, index, e)}
                          className="absolute bottom-1 left-1 right-1 z-20 py-0.5 px-1 rounded-md bg-amber-950/95 hover:bg-amber-900 border border-amber-400/70 text-amber-200 text-[8.5px] font-semibold flex items-center justify-center gap-0.5 cursor-pointer shadow"
                          title="Verify this photo once to save"
                        >
                          <span>Verify</span>
                        </button>
                      )
                    )}

                    {slot.url && !isProcessingThis && sample && (
                      <span className="absolute bottom-1 left-1 right-1 z-10 py-0.5 px-1 rounded-md bg-slate-950/85 border border-slate-600/60 text-slate-300 text-[8px] font-medium text-center pointer-events-none shadow">
                        Demo
                      </span>
                    )}
                  </div>

                  {/* Details below card */}
                  <div className="mt-1.5 text-center w-full px-0.5 max-w-[94px]">
                    <div className="text-[10px] font-bold text-slate-100 leading-tight truncate">
                      Img {imageIndex}
                    </div>
                    <div className="text-[8.5px] text-slate-400 font-mono truncate mt-0.5">
                      {slot.label}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer + Bottom 6px AI-edit support note */}
        <div className="px-6 pt-3 pb-2 border-t border-slate-800 bg-[#090b12] flex flex-col gap-1.5 flex-shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="text-[7.5px] font-mono text-slate-400 flex items-center gap-1.5">
              <UserCheck className="w-3 h-3 text-cyan-400" />
              <span>
                {loadedCount} of {slots.length} Loaded &bull; Primary:{' '}
                <strong className="text-slate-200 font-bold">@Image1</strong>
              </span>
            </div>

            <button
              type="button"
              onClick={handleApplyAndDone}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-cyan-400 via-cyan-500 to-fuchsia-500 hover:from-cyan-300 hover:to-fuchsia-400 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 border border-cyan-300/60 transition-all cursor-pointer shadow-[0_0_20px_rgba(0,240,255,0.4)] hover:shadow-[0_0_25px_rgba(0,240,255,0.7)] hover:scale-[1.02] active:scale-[0.98]"
            >
              <Check className="w-4 h-4 stroke-[3]" />
              Apply &amp; Done
            </button>
          </div>

          <p className="text-[6px] leading-tight text-slate-400/80 text-center">
            Note: Lightly AI-edited photos, outfit changes, and background changes are supported, but heavily AI-edited or face-altered images are not supported.
          </p>
        </div>

        {/* INLINE CONFIRMATION & 1-TIME FACE VERIFICATION POPUP OVERLAY */}
        {pendingConfirm && (
          <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-150">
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
                  Once confirmed, the face in this photo will be verified once and saved. After that, you won&apos;t need face verification again when creating videos with this photo.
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
                    onClick={handlePickAnotherFromConfirm}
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

        {/* Full-Screen Image Lightbox Preview */}
        <ImagePreviewModal
          isOpen={isPreviewOpen}
          onClose={() => setIsPreviewOpen(false)}
          slots={slots}
          initialSlotId={previewSlotId}
        />
      </div>
    </div>
  );
};
