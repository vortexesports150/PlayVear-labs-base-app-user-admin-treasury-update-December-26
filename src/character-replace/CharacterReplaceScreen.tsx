import { useState, useEffect, useRef } from 'react';
import { useBackButton } from '../utils/backHandler';
import { ChatGptPromptBar, CHARACTER_REPLACE_PRESETS } from './components/ChatGptPromptBar';
import { CharacterModal, isCrSlotCertified } from './components/CharacterModal';
import { VideoModal } from './components/VideoModal';
import { CleanOutputPlayer } from './components/CleanOutputPlayer';
import { VideoAsset, GenerationJob, AspectRatioType, CharacterAngleSlot, ReplacePresetId } from './types';
import {
  SAMPLE_CHARACTER_SLOTS,
  SAMPLE_VIDEOS,
  generateCompositeCharacterSheet,
  loadSavedCustomSlots,
  loadSlotsFromIDB,
  saveCustomSlots,
  clearSavedCustomSlots,
  loadVideoFromIDB,
  clearVideoFromIDB,
  loadVideoGalleryFromIDB,
  saveVideoGalleryToIDB
} from './utils/sampleData';
import {
  RotateCcw,
  Loader2,
  AlertCircle,
  Shield,
} from 'lucide-react';
import { GoogleUser } from '../components/GoogleAuthModal';
import {
  holdUserCreditsUpfront,
  refundUserCredits,
  registerPendingFalHold,
  consumePendingFalHold,
  getPendingFalHolds,
  roundCredits,
  UpfrontCreditHold,
  saveGenerationHistory,
  getUserVerifiedFace,
  getVerifiedFaceReferenceUrls,
  VerifiedFaceData,
  VERIFIED_FACE_EVENT,
  getFirebaseIdToken,
  getUserVerifiedCharacterReplaceAvatars,
  UserVerifiedCharacterReplaceAvatarsData,
  VERIFIED_CR_AVATARS_EVENT,
} from '../lib/firebase';
import { BiometricVerificationModal } from '../video-generator/components/BiometricVerificationModal';
import { saveVideoToDevice } from '../services/historyStorage';
import { GENERIC_USER_ERROR } from '../utils/userError';
import {
  verifyFacesWithServer,
  computeSha256HexPrefix,
} from '../utils/biometricVerification';
import {
  uploadFileToR2,
  getR2SignedReadUrl,
  MAX_VIDEO_UPLOAD_BYTES,
  MAX_VIDEO_UPLOAD_MB,
} from '../utils/r2Upload';


export interface CharacterReplaceScreenProps {
  userCredit?: number;
  googleUser?: GoogleUser | null;
  hasActiveAccessPass?: boolean;
  accessPassTierRank?: number;
  onOpenAccessPass?: () => void;
  onOpenAuthModal?: () => void;
  onOpenCreditsModal?: () => void;
  klingRate?: number;
  kling1080pRate?: number;
}

export default function CharacterReplaceScreen({
  userCredit = 0,
  googleUser,
  hasActiveAccessPass,
  accessPassTierRank,
  onOpenAccessPass,
  onOpenAuthModal,
  onOpenCreditsModal,
  klingRate = 17.6,
  kling1080pRate = 26.4
}: CharacterReplaceScreenProps = {}) {
  const effectiveTierRank = typeof accessPassTierRank === 'number' ? accessPassTierRank : hasActiveAccessPass ? 3 : 0;
  const googleUserUid = googleUser?.uid ?? null;
  const onOpenAuthModalRef = useRef(onOpenAuthModal);
  onOpenAuthModalRef.current = onOpenAuthModal;
  const characterSlotsRef = useRef<CharacterAngleSlot[]>([]);
  // Modals triggered strictly by '+' button
  const [isCharacterModalOpen, setIsCharacterModalOpen] = useState(false);
  const [isVideoModalOpen, setIsVideoModalOpen] = useState(false);
  const [isBiometricModalOpen, setIsBiometricModalOpen] = useState(false);
  const [verifiedFace, setVerifiedFace] = useState<VerifiedFaceData | null>(null);

  useBackButton(isCharacterModalOpen, () => setIsCharacterModalOpen(false), 20);
  useBackButton(isVideoModalOpen, () => setIsVideoModalOpen(false), 20);
  useBackButton(isBiometricModalOpen, () => setIsBiometricModalOpen(false), 25);

  // Sync user's verified face profile + verified Character Replace avatar certificates
  useEffect(() => {
    if (!googleUserUid) {
      setVerifiedFace(null);
      return;
    }

    const applyCloudCrAvatars = (avatars: UserVerifiedCharacterReplaceAvatarsData | null) => {
      const prev = characterSlotsRef.current;
      if (!avatars) {
        if (prev.some((s) => Boolean(s.token))) {
          const stripped = prev.map((s) =>
            s.token ? { ...s, token: undefined, verifiedAt: undefined } : s
          );
          characterSlotsRef.current = stripped;
          setCharacterSlots(stripped);
        }
        return;
      }
      const cloudList = [avatars.slot1, avatars.slot2, avatars.slot3, avatars.slot4];
      const hasAnyCloud = cloudList.some((c) => Boolean(c?.url?.startsWith('https://') && c?.token));
      if (!hasAnyCloud) return;

      const hasLocalCustom = prev.some(
        (s) => s.url && !SAMPLE_CHARACTER_SLOTS.some((d) => d.url === s.url)
      );
      const next = prev.map((s, idx) => {
        const cloud = cloudList[idx];
        if (cloud?.url?.startsWith('https://') && cloud?.token) {
          return {
            ...s,
            url: cloud.url,
            token: cloud.token,
            verifiedAt: cloud.verifiedAt,
          };
        }
        return hasLocalCustom
          ? s
          : { ...s, url: null, token: undefined, verifiedAt: undefined };
      });
      characterSlotsRef.current = next;
      saveCustomSlots(next);
      setCharacterSlots(next);
      setCustomSlots(next);
    };

    getUserVerifiedFace(googleUserUid).then((face) => {
      setVerifiedFace(face);
    });
    getUserVerifiedCharacterReplaceAvatars(googleUserUid)
      .then((avatars) => {
        applyCloudCrAvatars(avatars);
      })
      .catch(() => {});

    const onFaceChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ userId?: string; face?: VerifiedFaceData | null }>).detail;
      if (detail?.userId === googleUserUid) {
        setVerifiedFace(detail.face ?? null);
      }
    };
    const onCrAvatarsChanged = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{ userId?: string; avatars?: UserVerifiedCharacterReplaceAvatarsData | null }>
      ).detail;
      if (detail?.userId === googleUserUid) {
        applyCloudCrAvatars(detail.avatars ?? null);
      }
    };
    window.addEventListener(VERIFIED_FACE_EVENT, onFaceChanged);
    window.addEventListener(VERIFIED_CR_AVATARS_EVENT, onCrAvatarsChanged);
    const handleOpenBiometric = () => {
      if (!googleUserUid) {
        onOpenAuthModalRef.current?.();
        return;
      }
      setIsBiometricModalOpen(true);
    };
    window.addEventListener('open-biometric-modal', handleOpenBiometric);
    return () => {
      window.removeEventListener(VERIFIED_FACE_EVENT, onFaceChanged);
      window.removeEventListener(VERIFIED_CR_AVATARS_EVENT, onCrAvatarsChanged);
      window.removeEventListener('open-biometric-modal', handleOpenBiometric);
    };
  }, [googleUserUid]);

  const settledJobsRef = useRef<Set<string>>(new Set());

  const activeJobHoldsRef = useRef<
    Map<
      string,
      {
        hold: UpfrontCreditHold;
        amount: number;
        duration: number;
        resolution: string;
        apiCost: number;
        userId: string;
        userEmail: string;
        prompt: string;
      }
    >
  >(new Map());

  // Character Slots (Default: user's saved gallery photos if exist, otherwise 9 Bangladeshi demo actor angles)
  const [characterSlots, setCharacterSlots] = useState<CharacterAngleSlot[]>(() => {
    const saved = loadSavedCustomSlots();
    return saved || SAMPLE_CHARACTER_SLOTS;
  });
  characterSlotsRef.current = characterSlots;
  const [isCharacterAttached, setIsCharacterAttached] = useState<boolean>(true);
  const [customSlots, setCustomSlots] = useState<CharacterAngleSlot[] | null>(() => {
    return loadSavedCustomSlots();
  });

  // Target Video List & Selected Video
  const [videoList, setVideoList] = useState<VideoAsset[]>([]);
  const [selectedVideo, setSelectedVideo] = useState<VideoAsset | null>(null);

  // Prompt & Settings
  const [replacePreset, setReplacePreset] = useState<ReplacePresetId | null>(null);
  const [prompt, setPrompt] = useState<string>(
    "In @Video1, replace the main character with my character (@Image1 to @Image4) using all angles for 100% identity consistency. Keep @Video1's original scene, actions, camera motion, lighting, background, and audio completely unchanged."
  );
  const handleSelectReplacePreset = (presetId: ReplacePresetId) => {
    setReplacePreset(presetId);
    const chosen = CHARACTER_REPLACE_PRESETS.find((item) => item.id === presetId);
    if (chosen) {
      setPrompt(chosen.prompt);
    }
  };
  const [resolution, setResolution] = useState<'768p' | '720p' | '1080p'>('720p');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioType>('auto');

  // Active Job State
  const [currentJob, setCurrentJob] = useState<GenerationJob | null>(null);
  const [isVerifyingFace, setIsVerifyingFace] = useState<boolean>(false);
  const [verifyingFaceMessage, setVerifyingFaceMessage] = useState<string>('Verifying Your Face Identity...');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const isStartingRef = useRef<boolean>(false);

  const characterImages = isCharacterAttached
    ? characterSlots.map((s) => s.url).filter((u): u is string => Boolean(u))
    : [];

  // When slots change in CharacterModal
  const handleSlotsChange = (newSlots: CharacterAngleSlot[]) => {
    characterSlotsRef.current = newSlots;
    setCharacterSlots(newSlots);
    setIsCharacterAttached(true);

    // Check if slots contain custom user uploads or non-demo images
    const hasCustom = newSlots.some(
      (s) => s.file || (s.url && !SAMPLE_CHARACTER_SLOTS.some((demo) => demo.url === s.url))
    );

    if (hasCustom) {
      setCustomSlots(newSlots);
      saveCustomSlots(newSlots);
    } else {
      const isDemo = newSlots.every((s, idx) => s.url === SAMPLE_CHARACTER_SLOTS[idx]?.url);
      if (isDemo) {
        setCustomSlots(null);
        clearSavedCustomSlots();
      } else {
        setCustomSlots(newSlots);
      }
    }
  };

  // When user clicks '+' -> 'Add Image' in prompt bar:
  // If user previously imported their custom photos, show them.
  // If user hasn't imported custom photos yet, show the 4 demo sample images!
  const handleOpenCharacterModalFromMenu = () => {
    setIsCharacterAttached(true);
    const saved = customSlots || loadSavedCustomSlots();
    if (saved && saved.some((s) => Boolean(s.url))) {
      characterSlotsRef.current = saved;
      setCharacterSlots(saved);
      setCustomSlots(saved);
    } else {
      characterSlotsRef.current = SAMPLE_CHARACTER_SLOTS;
      setCharacterSlots(SAMPLE_CHARACTER_SLOTS);
    }
    setIsCharacterModalOpen(true);
  };


  // When user clears/detaches character photos from the prompt box strip
  const handleRemoveCharacterFromPrompt = () => {
    setIsCharacterAttached(false);
  };

  // Hydrate user-scoped character slots and custom video gallery on mount or account switch
  useEffect(() => {
    let isCancelled = false;
    const savedLocalSlots = loadSavedCustomSlots();
    if (savedLocalSlots && savedLocalSlots.some((s) => Boolean(s.url))) {
      characterSlotsRef.current = savedLocalSlots;
      setCustomSlots(savedLocalSlots);
      setCharacterSlots(savedLocalSlots);
    } else {
      characterSlotsRef.current = SAMPLE_CHARACTER_SLOTS;
      setCustomSlots(null);
      setCharacterSlots(SAMPLE_CHARACTER_SLOTS);
    }
    setVideoList([]);
    setSelectedVideo(null);
    setCurrentJob(null);
    setIsGenerating(false);

    // Check IndexedDB if localStorage was partitioned or unpopulated
    loadSlotsFromIDB().then((idbSlots) => {
      if (isCancelled) return;
      if (idbSlots && idbSlots.some((s) => Boolean(s.url))) {
        if (!characterSlotsRef.current.some((s) => isCrSlotCertified(s))) {
          characterSlotsRef.current = idbSlots;
          setCharacterSlots(idbSlots);
          setCustomSlots(idbSlots);
        }
      }
    });
    // Check IndexedDB for saved custom video gallery list
    loadVideoGalleryFromIDB().then((res) => {
      if (isCancelled) return;
      if (res && res.videos.length > 0) {
        setVideoList(res.videos);
        const sel = res.videos.find((v) => v.id === res.selectedId) || res.videos[0];
        setSelectedVideo(sel);
      } else {
        // Fallback check single video
        loadVideoFromIDB().then((savedVid) => {
          if (isCancelled) return;
          if (savedVid) {
            setVideoList([savedVid]);
            setSelectedVideo(savedVid);
          }
        });
      }
    });

    return () => {
      isCancelled = true;
    };
  }, [googleUser?.uid]);

  // Resume monitoring any pending Fal.ai job if user returned from another tab or reloaded
  useEffect(() => {
    if (!googleUser?.uid || currentJob) return;
    const pending = getPendingFalHolds(googleUser.uid);
    if (pending.length > 0) {
      const latest = pending[pending.length - 1];
      setIsGenerating(true);
      setCurrentJob({
        jobId: latest.jobId,
        status: 'IN_PROGRESS',
        progress: 40,
        currentStep: 'Resuming PlayVear AI video generation...',
        videoUrl: '',
        characterSheetUrl: characterImages[0] || '',
        createdAt: latest.createdAt,
        resolution: (latest.resolution as '768p' | '720p' | '1080p') || '720p',
        aspectRatio: 'auto',
      });
    }
  }, [googleUser?.uid]);

  // Poll job status (strictly for real submitted Fal jobIds, never init-/err- placeholders)
  useEffect(() => {
    let interval: any;
    const isRealActiveJob =
      currentJob &&
      currentJob.jobId &&
      !currentJob.jobId.startsWith('init-') &&
      !currentJob.jobId.startsWith('err-') &&
      (currentJob.status === 'IN_QUEUE' || currentJob.status === 'IN_PROGRESS');

    if (isRealActiveJob) {
      const activeJobId = currentJob.jobId;
      interval = setInterval(async () => {
        try {
          const idToken = await getFirebaseIdToken().catch(() => null);
          const res = await fetch(`/api/fal/status/${encodeURIComponent(activeJobId)}`, {
            headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
          });
          if (res.status === 404) {
            if (!settledJobsRef.current.has(activeJobId)) {
              settledJobsRef.current.add(activeJobId);
              const activeHold = activeJobHoldsRef.current.get(activeJobId);
              activeJobHoldsRef.current.delete(activeJobId);
              const persisted = consumePendingFalHold(activeJobId);
              let refunded = false;
              if (activeHold) {
                refunded = await activeHold.hold.refund('Fal job not found (404)');
              } else if (persisted) {
                refunded = await refundUserCredits(persisted.userId, persisted.amount, 'Fal job not found (404)');
              }
              const uid = activeHold?.userId || persisted?.userId || googleUser?.uid;
              if (uid) {
                saveGenerationHistory({
                  id: activeJobId,
                  type: 'character_replace',
                  model: 'Kling 4.0 Character Replace',
                  userId: uid,
                  userEmail: activeHold?.userEmail || persisted?.userEmail || googleUser?.email || '',
                  duration: activeHold?.duration || persisted?.duration || 5,
                  cost: 0,
                  charge: 0,
                  profit: 0,
                  status: 'failed',
                  isPaid: false,
                  errorMessage: 'Job not found on server (refunded)',
                }).catch((e) => console.warn('Save failed history error:', e));
              }
              setIsGenerating(false);
              setCurrentJob((prev) =>
                prev
                  ? {
                      ...prev,
                      status: 'FAILED',
                      progress: 0,
                      currentStep: 'Generation failed',
                      error: refunded ? `${GENERIC_USER_ERROR} (Credits refunded)` : GENERIC_USER_ERROR,
                    }
                  : null
              );
            }
            return;
          }

          if (res.ok) {
            const updated = await res.json();
            if (updated.status === 'COMPLETED' || updated.status === 'FAILED') {
              setIsGenerating(false);

              if (updated.status === 'COMPLETED' && !settledJobsRef.current.has(updated.jobId)) {
                settledJobsRef.current.add(updated.jobId);
                const activeHold = activeJobHoldsRef.current.get(updated.jobId);
                activeJobHoldsRef.current.delete(updated.jobId);
                activeHold?.hold.commit();
                const persisted = consumePendingFalHold(updated.jobId);

                const duration =
                  activeHold?.duration ||
                  persisted?.duration ||
                  Math.max(
                    3,
                    Math.min(
                      30,
                      Math.round(
                        selectedVideo?.trimEnd && selectedVideo.trimEnd > selectedVideo.trimStart
                          ? selectedVideo.trimEnd - selectedVideo.trimStart
                          : selectedVideo?.duration || 5
                      )
                    )
                  );
                const effRes = activeHold?.resolution || persisted?.resolution || resolution;
                const rate = effRes === '1080p' ? kling1080pRate : klingRate;
                const charge = activeHold?.amount || persisted?.amount || roundCredits(duration * rate);
                const apiCost =
                  activeHold?.apiCost ||
                  persisted?.apiCost ||
                  roundCredits(duration * (effRes === '1080p' ? 21.96 : 14.64));
                const profit = roundCredits(charge - apiCost);
                const uid = activeHold?.userId || persisted?.userId || googleUser?.uid;

                if (uid) {
                  saveGenerationHistory({
                    id: updated.jobId,
                    type: 'character_replace',
                    model: 'Kling 4.0 Character Replace',
                    userId: uid,
                    userEmail: activeHold?.userEmail || persisted?.userEmail || googleUser?.email || '',
                    duration,
                    cost: apiCost,
                    charge,
                    profit,
                    status: 'completed',
                    isPaid: true,
                  }).catch((e) => console.warn('Save history error:', e));
                }

                if (updated.resultVideoUrl) {
                  const usedPrompt = activeHold?.prompt || persisted?.prompt || prompt;
                  saveVideoToDevice(
                    {
                      videoUrl: updated.resultVideoUrl,
                      title: usedPrompt ? `Character Replace: ${usedPrompt.substring(0, 30)}` : 'Character Replace Video',
                      duration,
                      resolution: (effRes === '1080p' ? '1080p' : '720p') as '720p' | '1080p',
                      model: 'Kling 4.0 Character Replace',
                      prompt: usedPrompt || 'Character replacement video',
                    },
                    uid || googleUser?.uid || null
                  )
                    .then(() => {
                      window.dispatchEvent(new CustomEvent('video-saved-to-history'));
                    })
                    .catch((e) => console.warn('Save video to device error:', e));
                }

                setCurrentJob(updated);
              } else if (updated.status === 'FAILED' && !settledJobsRef.current.has(updated.jobId)) {
                settledJobsRef.current.add(updated.jobId);
                const activeHold = activeJobHoldsRef.current.get(updated.jobId);
                activeJobHoldsRef.current.delete(updated.jobId);
                const persisted = consumePendingFalHold(updated.jobId);

                // Automatic credit refund when Fal API callback reports failure
                let refunded = false;
                if (activeHold) {
                  refunded = await activeHold.hold.refund('Fal API callback reported failure');
                } else if (persisted) {
                  refunded = await refundUserCredits(
                    persisted.userId,
                    persisted.amount,
                    'Fal API callback reported failure'
                  );
                }

                const duration =
                  activeHold?.duration ||
                  persisted?.duration ||
                  Math.max(
                    3,
                    Math.min(
                      30,
                      Math.round(
                        selectedVideo?.trimEnd && selectedVideo.trimEnd > selectedVideo.trimStart
                          ? selectedVideo.trimEnd - selectedVideo.trimStart
                          : selectedVideo?.duration || 5
                      )
                    )
                  );
                const uid = activeHold?.userId || persisted?.userId || googleUser?.uid;
                if (uid) {
                  saveGenerationHistory({
                    id: updated.jobId,
                    type: 'character_replace',
                    model: 'Kling 4.0 Character Replace',
                    userId: uid,
                    userEmail: activeHold?.userEmail || persisted?.userEmail || googleUser?.email || '',
                    duration,
                    cost: 0,
                    charge: 0,
                    profit: 0,
                    status: 'failed',
                    isPaid: false,
                    errorMessage: updated.error || 'Fal API reported failure (refunded)',
                  }).catch((e) => console.warn('Save failed history error:', e));
                }

                setCurrentJob({
                  ...updated,
                  status: 'FAILED',
                  error: refunded ? `${GENERIC_USER_ERROR} (Credits refunded)` : GENERIC_USER_ERROR,
                });
              } else {
                setCurrentJob(updated);
              }
            } else {
              setCurrentJob(updated);
            }
          }
        } catch (err) {
          console.error('Poll error:', err);
        }
      }, 1500);
    }
    return () => clearInterval(interval);
  }, [currentJob?.jobId, currentJob?.status]);

  // Smooth scroll down to output video player below prompt bar when completed
  const outputVideoRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (currentJob?.status === 'COMPLETED' && currentJob?.resultVideoUrl) {
      setTimeout(() => {
        outputVideoRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 250);
    }
  }, [currentJob?.status, currentJob?.resultVideoUrl]);

// Ultra-reliable Base64 JSON file upload with FileReader + ArrayBuffer fallback
async function uploadVideoToFalStorage(
  blob: Blob,
  fileName: string,
  onProgress?: (pct: number, stepText: string) => void
): Promise<string> {
  const totalMb = blob && blob.size ? (blob.size / (1024 * 1024)).toFixed(1) : '0';
  if (onProgress) onProgress(5, `Preparing video file (${totalMb}MB)...`);

  let dataUrl: string = '';

  // 1. Primary Attempt: FileReader.readAsDataURL
  if (blob instanceof Blob) {
    try {
      dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string' && reader.result.length > 0) {
            resolve(reader.result);
          } else {
            reject(new Error('FileReader returned empty result.'));
          }
        };
        reader.onerror = () => reject(reader.error || new Error('FileReader read error.'));
        reader.readAsDataURL(blob);
      });
    } catch (frErr) {
      console.warn('[PlayVear Labs] FileReader failed, trying ArrayBuffer fallback:', frErr);
    }
  }

  // 2. Secondary Fallback: ArrayBuffer -> Uint8Array -> Base64
  if (!dataUrl && blob && typeof (blob as any).arrayBuffer === 'function') {
    try {
      if (onProgress) onProgress(20, `Converting video buffer (${totalMb}MB)...`);
      const buffer = await (blob as any).arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      const len = bytes.byteLength;
      const CHUNK = 0x8000;
      for (let i = 0; i < len; i += CHUNK) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + CHUNK, len)) as any);
      }
      const mime = blob.type || 'video/mp4';
      dataUrl = `data:${mime};base64,${btoa(binary)}`;
    } catch (abErr) {
      console.warn('[PlayVear Labs] ArrayBuffer conversion failed:', abErr);
    }
  }

  if (!dataUrl) {
    throw new Error('Video file memory permission expired. Please re-select the video from the "Add Video" modal.');
  }

  if (onProgress) onProgress(50, `Uploading video to Fal Storage CDN (${totalMb}MB)...`);

  const response = await postJsonViaXHR('/api/fal/storage/upload', {
    dataUrl,
    fileName: fileName || 'input_video.mp4',
    fileType: blob.type || 'video/mp4'
  });

  if (response?.url) {
    if (onProgress) onProgress(100, `Video uploaded to Fal CDN (${totalMb}MB)!`);
    return response.url;
  }

  throw new Error(response?.error || 'Server did not return Fal CDN URL.');
}

// Dynamically inspects exact video duration in seconds (e.g. 4s, 5s, 12s, 30s)
async function getExactVideoDuration(vid: VideoAsset): Promise<number> {
  if (vid.duration && vid.duration !== 10) {
    return vid.duration;
  }
  if (vid.file && vid.file instanceof File) {
    try {
      const dur = await new Promise<number>((resolve) => {
        const tempVid = document.createElement('video');
        const objectUrl = URL.createObjectURL(vid.file as File);
        tempVid.src = objectUrl;
        tempVid.preload = 'metadata';

        let done = false;
        const finish = (d: number) => {
          if (!done) {
            done = true;
            clearTimeout(t);
            URL.revokeObjectURL(objectUrl);
            resolve(d);
          }
        };
        const t = setTimeout(() => finish(vid.duration || 10), 3000);

        tempVid.onloadedmetadata = () => {
          if (tempVid.duration && !isNaN(tempVid.duration) && tempVid.duration > 0 && isFinite(tempVid.duration)) {
            finish(Math.max(1, Math.round(tempVid.duration)));
          }
        };
        tempVid.onerror = () => finish(vid.duration || 10);
      });
      return dur;
    } catch {
      return vid.duration || 10;
    }
  }
  return vid.duration || 10;
}

// Safely retrieves a Blob from a local blob URL using XMLHttpRequest without invoking window.fetch
function readBlobViaXHR(blobUrl: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', blobUrl, true);
    xhr.responseType = 'blob';
    xhr.onload = () => {
      if (xhr.status === 200 || xhr.status === 0) {
        if (xhr.response && xhr.response.size > 0) {
          resolve(xhr.response);
        } else {
          reject(new Error('Empty blob returned from local URL'));
        }
      } else {
        reject(new Error(`Failed to read blob (status ${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error('Local blob URL could not be read. Please re-select the video file.'));
    xhr.send();
  });
}

// Safe POST JSON request that avoids iframe fetch patching
async function postJsonViaXHR<T = any>(
  url: string,
  payload: any,
  extraHeaders?: Record<string, string>
): Promise<T> {
  const idToken = await getFirebaseIdToken().catch(() => null);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    if (idToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
    }
    if (extraHeaders) {
      for (const [k, v] of Object.entries(extraHeaders)) {
        if (v) xhr.setRequestHeader(k, v);
      }
    }
    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(json);
        } else {
          const err: any = new Error(
            json.message || json.error || json.details || `Server error (${xhr.status})`
          );
          err.status = xhr.status;
          err.errorCode = json.errorCode || json.error;
          reject(err);
        }
      } catch {
        const err: any = new Error(`Server error (${xhr.status})`);
        err.status = xhr.status;
        reject(err);
      }
    };
    xhr.onerror = () => reject(new Error('Network error contacting server. Please check your connection.'));
    xhr.send(JSON.stringify(payload));
  });
}

  const handleStartReplacement = async () => {
    if (isStartingRef.current || isGenerating || isVerifyingFace) return;

    if (!selectedVideo) {
      setIsVideoModalOpen(true);
      return;
    }
    if (characterImages.length === 0) {
      setIsCharacterModalOpen(true);
      return;
    }

    // 1. Check user login & active Access Pass
    if (!googleUser?.uid) {
      onOpenAuthModal?.();
      return;
    }

    if (effectiveTierRank < 3) {
      setCurrentJob({
        jobId: `err-${Date.now()}`,
        status: 'FAILED',
        progress: 0,
        currentStep: '6 Months VIP Access Pass Required',
        error: 'Character Replace is included in the 6 Months VIP Access Pass.',
        videoUrl: selectedVideo?.url || '',
        characterSheetUrl: characterImages[0] || '',
        createdAt: Date.now(),
        resolution,
        aspectRatio,
      });
      onOpenAccessPass?.();
      return;
    }

    isStartingRef.current = true;

    // 2. MANDATORY 1-TIME LIVE FACE VERIFICATION CHECK (Required BEFORE any video generation can start!)
    //    NEVER set isGenerating = true or create an IN_PROGRESS generation card before verification completes.
    let activeVerifiedFace = verifiedFace;
    if (!activeVerifiedFace?.isVerified || !activeVerifiedFace?.faceDataUrl) {
      try {
        activeVerifiedFace = await getUserVerifiedFace(googleUser.uid);
        if (activeVerifiedFace) {
          setVerifiedFace(activeVerifiedFace);
        }
      } catch {
        activeVerifiedFace = null;
      }
    }

    if (!activeVerifiedFace?.isVerified || !activeVerifiedFace?.faceDataUrl) {
      isStartingRef.current = false;
      setIsVerifyingFace(false);
      setIsGenerating(false);
      setIsBiometricModalOpen(true);
      return;
    }

    // 3. ZERO-COST UPLOAD-TIME AVATAR CERTIFICATES FOR SAVED VERIFIED PHOTOS
    //    OR FAIL-CLOSED FACE MATCHING FALLBACK FOR UNCERTIFIED CUSTOM PHOTOS
    const activeReferenceImages = characterImages.slice(0, 4);
    const customCandidateImages = Array.from(
      new Set(
        activeReferenceImages.filter(
          (img) => Boolean(img) && !SAMPLE_CHARACTER_SLOTS.some((s) => s.url === img)
        )
      )
    );

    const slotCertMap: Record<string, string> = {};
    for (const s of characterSlots) {
      if (s.url && isCrSlotCertified(s) && s.token) {
        slotCertMap[s.url] = s.token;
      }
    }

    const [idToken, faceRefHash] = await Promise.all([
      getFirebaseIdToken().catch(() => null),
      computeSha256HexPrefix(activeVerifiedFace.faceDataUrl),
    ]);

    const allCertifiedCloudImages =
      Boolean(idToken) &&
      customCandidateImages.length > 0 &&
      customCandidateImages.every(
        (imgUrl) =>
          imgUrl.startsWith('https://') &&
          typeof slotCertMap[imgUrl] === 'string' &&
          slotCertMap[imgUrl].length > 20
      );

    let biometricProofToken: string | undefined;
    let avatarCertificates: Array<{ url: string; token: string }> | undefined;

    if (allCertifiedCloudImages) {
      avatarCertificates = customCandidateImages.map((url) => ({
        url,
        token: slotCertMap[url],
      }));
    } else if (customCandidateImages.length > 0) {
      setIsVerifyingFace(true);
      setVerifyingFaceMessage(
        customCandidateImages.length > 1
          ? `Verifying Your Face Identity (${customCandidateImages.length} photos)...`
          : 'Verifying Your Face Identity...'
      );

      let verifyResult;
      try {
        verifyResult = await verifyFacesWithServer(
          getVerifiedFaceReferenceUrls(activeVerifiedFace),
          customCandidateImages
        );
      } finally {
        setIsVerifyingFace(false);
      }

      if (!verifyResult.verified || !verifyResult.biometricProofToken) {
        isStartingRef.current = false;
        setIsGenerating(false);
        setCurrentJob({
          jobId: `err-${Date.now()}`,
          status: 'FAILED',
          progress: 0,
          currentStep: 'Face mismatch blocked',
          error:
            verifyResult.reason ||
            'Biometric Mismatch: could be a different person or lookalike',
          videoUrl: selectedVideo?.url || '',
          characterSheetUrl: characterImages[0] || '',
          createdAt: Date.now(),
          resolution,
          aspectRatio,
        });
        return;
      }

      biometricProofToken = verifyResult.biometricProofToken;
    }

    // 4. Compute exact clip duration & required credits before deducting upfront
    const exactDuration =
      selectedVideo.trimEnd && selectedVideo.trimEnd > selectedVideo.trimStart
        ? selectedVideo.trimEnd - selectedVideo.trimStart
        : await getExactVideoDuration(selectedVideo);
    const clipDuration = Math.max(3, Math.min(30, Math.round(exactDuration || 5)));
    const effectiveRate = resolution === '1080p' ? kling1080pRate : klingRate;
    const requiredCredits = roundCredits(clipDuration * effectiveRate);
    const apiCost = roundCredits(clipDuration * (resolution === '1080p' ? 21.96 : 14.64));

    // 5. Upfront atomic balance check & credit deduction ONLY AFTER biometric verification & face matching succeed!
    let creditHold: UpfrontCreditHold | null = null;
    if (requiredCredits > 0) {
      creditHold = await holdUserCreditsUpfront(googleUser.uid, requiredCredits);
      if (!creditHold.charged) {
        isStartingRef.current = false;
        setIsGenerating(false);
        if (creditHold.reason === 'insufficient_credits') {
          onOpenCreditsModal?.();
        } else {
          setCurrentJob({
            jobId: `err-${Date.now()}`,
            status: 'FAILED',
            progress: 0,
            currentStep: 'Generation failed to start',
            error: GENERIC_USER_ERROR,
            videoUrl: selectedVideo?.url || '',
            characterSheetUrl: characterImages[0] || '',
            createdAt: Date.now(),
            resolution,
            aspectRatio,
          });
        }
        return;
      }
    }

    // 6. ONLY NOW enter video generation state and display the generation card!
    setIsGenerating(true);

    // Immediately display the generation screen so user gets instant visual response
    const primaryPreview = characterImages[0] || '';
    setCurrentJob({
      jobId: `init-${Date.now()}`,
      status: 'IN_PROGRESS',
      progress: 8,
      currentStep: 'Preparing assets and initializing PlayVear AI pipeline...',
      videoUrl: selectedVideo.url,
      characterSheetUrl: primaryPreview,
      createdAt: Date.now(),
      resolution,
      aspectRatio
    });

    try {
      // 1. Ensure target video is uploaded to Cloudflare R2 (or Fal Storage fallback for <=30MB if R2 unconfigured)
      let resolvedVideoUrl = selectedVideo.url;
      let resolvedR2Key = selectedVideo.r2Key || undefined;

      if (!resolvedVideoUrl.startsWith('https://v3b.fal.media/') && (!resolvedVideoUrl.startsWith('https://') || resolvedVideoUrl.startsWith('blob:') || resolvedVideoUrl.includes('localhost'))) {
        let uploadedRemoteUrl: string | null = null;

        let blobToUpload: Blob | null = null;
        if (selectedVideo.file && (selectedVideo.file as any) instanceof Blob && (selectedVideo.file as any).size > 0) {
          blobToUpload = selectedVideo.file as Blob;
        } else if (resolvedVideoUrl.startsWith('blob:')) {
          try {
            blobToUpload = await readBlobViaXHR(resolvedVideoUrl);
          } catch (e) {
            console.warn('Could not read blob via XHR:', e);
          }
        }

        if (blobToUpload) {
          if (blobToUpload.size > MAX_VIDEO_UPLOAD_BYTES) {
            setIsVideoModalOpen(true);
            throw new Error(`Selected video size is ${(blobToUpload.size / (1024 * 1024)).toFixed(1)}MB. Maximum allowed upload size is ${MAX_VIDEO_UPLOAD_MB}MB.`);
          }

          setCurrentJob((prev) => (prev ? {
            ...prev,
            progress: 5,
            currentStep: `Uploading video to cloud (${(blobToUpload.size / (1024 * 1024)).toFixed(1)}MB)...`
          } : null));

          const r2Res = await uploadFileToR2(
            blobToUpload,
            selectedVideo.name || 'input_video.mp4',
            'character-replace',
            (pct, stepText) => {
              setCurrentJob((prev) => (prev ? {
                ...prev,
                progress: 5 + Math.round(pct * 0.15),
                currentStep: stepText || `Uploading video (${pct}%)...`
              } : null));
            }
          );

          if (r2Res.success && r2Res.objectKey) {
            resolvedR2Key = r2Res.objectKey;
            uploadedRemoteUrl = await getR2SignedReadUrl(r2Res.objectKey);
          } else if (!r2Res.r2NotConfigured) {
            throw new Error(r2Res.error || 'Failed to upload video to cloud storage.');
          } else {
            // R2 unconfigured fallback for <= 30 MB
            if (blobToUpload.size > 30 * 1024 * 1024) {
              setIsVideoModalOpen(true);
              throw new Error('Video upload over 30 MB is temporarily unavailable. Please select a smaller video.');
            }
            uploadedRemoteUrl = await uploadVideoToFalStorage(
              blobToUpload,
              selectedVideo.name || 'input_video.mp4',
              (pct, stepText) => {
                setCurrentJob((prev) => (prev ? {
                  ...prev,
                  progress: 5 + Math.round(pct * 0.15),
                  currentStep: stepText
                } : null));
              }
            );
          }
        } else if (selectedVideo.dataUrl && selectedVideo.dataUrl.startsWith('data:')) {
          setCurrentJob((prev) => (prev ? {
            ...prev,
            progress: 8,
            currentStep: 'Uploading video to Fal Storage CDN...'
          } : null));

          const res = await postJsonViaXHR('/api/fal/storage/upload', {
            dataUrl: selectedVideo.dataUrl,
            fileName: selectedVideo.name || 'input_video.mp4',
            fileType: 'video/mp4'
          });
          if (res?.url) uploadedRemoteUrl = res.url;
        } else {
          setIsVideoModalOpen(true);
          throw new Error('Video file needs time to process. Please open "Add Video" modal and select the video.');
        }

        if (uploadedRemoteUrl) {
          resolvedVideoUrl = uploadedRemoteUrl;
        } else {
          throw new Error('Video upload failed without returning URL.');
        }
      }

      // 2. Character reference images are processed on server directly
      setCurrentJob((prev) => (prev ? {
        ...prev,
        progress: 22,
        currentStep: 'Submitting request to PlayVear AI engine...'
      } : null));

      const primaryImage = characterImages[0];
      const additionalImages = characterImages.slice(1, 4); // Max 3 items (@Image2, @Image3, @Image4)

      const jobData = await postJsonViaXHR(
        '/api/fal/character-replace',
        {
          videoUrl: resolvedVideoUrl,
          r2Key: resolvedR2Key,
          startImageUrl: primaryImage,
          characterSheetUrl: primaryImage,
          middleImageUrls: additionalImages,
          prompt,
          duration: clipDuration,
          resolution,
          aspectRatio,
          endpoint: 'kling/v4/video-to-video/edit',
          biometricProofToken,
          avatarCertificates,
          faceRefHash: faceRefHash || undefined,
        },
        idToken ? { Authorization: `Bearer ${idToken}` } : undefined
      );

      if (!jobData?.jobId || jobData.status === 'FAILED') {
        throw new Error(jobData?.error || 'Could not queue PlayVear AI video generation.');
      }

      // Bind upfront credit hold to the real Fal jobId (both in-memory and persistent across tab switches/reloads)
      if (creditHold?.charged) {
        activeJobHoldsRef.current.set(jobData.jobId, {
          hold: creditHold,
          amount: requiredCredits,
          duration: clipDuration,
          resolution,
          apiCost,
          userId: googleUser.uid,
          userEmail: googleUser.email || '',
          prompt,
        });
        registerPendingFalHold({
          jobId: jobData.jobId,
          userId: googleUser.uid,
          userEmail: googleUser.email || '',
          amount: requiredCredits,
          duration: clipDuration,
          resolution,
          apiCost,
          prompt,
          createdAt: Date.now(),
        });
      }

      setCurrentJob({
        jobId: jobData.jobId,
        status: jobData.status || 'IN_PROGRESS',
        progress: 25,
        currentStep: 'Queued with PlayVear AI. Synthesizing choreography and face replacement...',
        videoUrl: resolvedVideoUrl,
        characterSheetUrl: primaryImage,
        createdAt: Date.now(),
        resolution,
        aspectRatio,
        isDemo: jobData.isDemo
      });
    } catch (error: any) {
      console.error('Generation startup error:', error);
      // Immediately refund upfront charge if upload or job submission failed
      const refunded = creditHold?.charged
        ? await creditHold.refund('Character replace startup failed')
        : false;
      if (googleUser?.uid) {
        saveGenerationHistory({
          id: `cr_err_${Date.now()}`,
          type: 'character_replace',
          model: 'Kling 4.0 Character Replace',
          userId: googleUser.uid,
          userEmail: googleUser.email || '',
          duration: clipDuration,
          cost: 0,
          charge: 0,
          profit: 0,
          status: 'failed',
          isPaid: false,
          errorMessage: error?.message || 'Character replace startup failed (refunded)',
        }).catch(() => {});
      }
      if (error?.status === 403 && error?.errorCode === 'ACCESS_PASS_REQUIRED') {
        onOpenAccessPass?.();
      }
      if (error?.status === 403 && error?.errorCode === 'BIOMETRIC_VERIFICATION_REQUIRED') {
        const cleaned = characterSlotsRef.current.map((s) =>
          s.url && customCandidateImages.includes(s.url)
            ? { ...s, token: undefined, verifiedAt: undefined }
            : s
        );
        characterSlotsRef.current = cleaned;
        saveCustomSlots(cleaned);
        setCharacterSlots(cleaned);
        setCustomSlots(cleaned);
      }
      setCurrentJob((prev) => ({
        jobId: prev?.jobId || `err-${Date.now()}`,
        status: 'FAILED',
        progress: 0,
        currentStep: 'Generation failed to start',
        error:
          error?.status === 403 && error?.errorCode === 'BIOMETRIC_VERIFICATION_REQUIRED'
            ? `${error.message || 'Biometric face verification is required. Please verify your photo in Upload Character Photos.'}${refunded ? ' (Credits refunded)' : ''}`
            : refunded
            ? `${GENERIC_USER_ERROR} (Credits refunded)`
            : GENERIC_USER_ERROR,
        videoUrl: selectedVideo?.url || '',
        characterSheetUrl: primaryPreview,
        createdAt: Date.now(),
        resolution,
        aspectRatio
      }));
      setIsGenerating(false);
    } finally {
      isStartingRef.current = false;
      setIsVerifyingFace(false);
    }
  };

  const handleNewChat = () => {
    setCurrentJob(null);
    setIsGenerating(false);
  };

  const canGenerate = Boolean(selectedVideo && characterImages.length > 0 && prompt.trim());

  return (
    <div className="h-full w-full bg-[#060911] text-slate-100 flex flex-col font-sans selection:bg-cyan-500/30 selection:text-cyan-200 overflow-hidden min-h-0">
      {/* Main Screen Area: Upper scrollable history & status, Prompt Box fixed at bottom */}
      <div className="flex-1 flex flex-col h-full overflow-hidden relative bg-[#060911] min-h-0">

        {/* Scrollable Container: Top Area + Generation Status / Video Output */}
        <div className="flex-1 overflow-y-auto scrollbar-thin scrollbar-thumb-slate-800 flex flex-col min-h-0">
          {/* Upper Viewport: Shows generation status / error card while active */}
          <main className="flex-1 min-h-0 flex flex-col justify-end px-3 sm:px-6 py-2 max-w-3xl mx-auto w-full">
            {isVerifyingFace ? (
              <div className="flex-1 min-h-0 flex flex-col items-center justify-center py-6 text-center space-y-3 animate-in fade-in duration-200">
                <div className="relative h-14 w-14 rounded-full bg-cyan-950/90 border-2 border-cyan-400 flex items-center justify-center text-cyan-300 shadow-[0_0_28px_rgba(0,240,255,0.4)]">
                  <Shield className="h-7 w-7 text-cyan-300 animate-pulse" />
                  <Loader2 className="absolute -bottom-1 -right-1 h-5 w-5 text-fuchsia-400 animate-spin bg-[#060911] rounded-full p-0.5 border border-fuchsia-400/60" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-bold text-cyan-300 tracking-wide">
                    {verifyingFaceMessage}
                  </p>
                  <p className="text-xs text-slate-400 max-w-xs">
                    Matching uploaded character photos against your verified live identity before starting replacement...
                  </p>
                </div>
              </div>
            ) : !currentJob ? (
              <div className="flex-1 min-h-0 flex flex-col items-center justify-center py-4">
                {/* Creator Biometric Identity Badge in Character Replace */}
                {verifiedFace?.isVerified ? null : (
                  <button
                    type="button"
                    onClick={() => {
                      if (!googleUser) {
                        onOpenAuthModal?.();
                        return;
                      }
                      setIsBiometricModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-fuchsia-950/70 hover:bg-fuchsia-900/90 border border-fuchsia-500/50 text-fuchsia-300 text-xs font-medium shadow-[0_0_15px_rgba(255,0,128,0.25)] transition-all hover:scale-105 cursor-pointer"
                    title="Complete 1-time Live Camera Identity Verification to unlock custom avatar replacement"
                  >
                    <Shield className="h-3.5 w-3.5 text-fuchsia-400" />
                    <span>Verify Face (1-Time)</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="w-full my-auto py-3 space-y-4 animate-in fade-in duration-300">
                {/* User Prompt Turn */}
                <div className="flex justify-end">
                  <div className="max-w-xl bg-[#090e1c] border border-cyan-500/30 rounded-[22px] rounded-br-sm px-4 py-2.5 text-sm text-slate-100 shadow-[0_0_15px_rgba(0,240,255,0.1)]">
                    {prompt}
                  </div>
                </div>

                {/* ChatGPT-style Video Generation Status Card */}
                {isGenerating && currentJob.status !== 'COMPLETED' ? (
                  <div className="w-full bg-[#080d1a] border border-cyan-500/40 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-[0_0_35px_rgba(0,240,255,0.2)] overflow-hidden relative">
                    <div className="aspect-video w-full rounded-xl sm:rounded-2xl bg-[#050812] border border-cyan-500/25 flex flex-col items-center justify-center p-6 text-center relative overflow-hidden">
                      <div className="relative mb-4 hidden">
                        <div className="w-14 h-14 rounded-full bg-cyan-950/80 border border-cyan-400/50 flex items-center justify-center text-cyan-300 shadow-[0_0_25px_rgba(0,240,255,0.4)] animate-pulse">
                        </div>
                        <div className="absolute inset-0 rounded-full border border-cyan-400/40 animate-ping opacity-30" />
                      </div>

                      <span className="text-sm sm:text-base font-bold text-white tracking-wide mb-1">
                        Creating video with PlayVear AI
                      </span>

                      <span className="text-xs text-slate-400 max-w-sm font-sans mb-5 leading-relaxed">
                        {currentJob.currentStep || 'Synthesizing choreography, actor replacement & lighting...'}
                      </span>

                      <div className="w-full max-w-xs space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-mono text-cyan-300">
                          <span className="flex items-center gap-1.5">
                            <Loader2 className="w-3 h-3 animate-spin text-cyan-400" />
                            Rendering frames
                          </span>
                          <span className="font-bold text-cyan-300 tabular-nums">
                            {currentJob.progress}%
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden border border-cyan-500/20">
                          <div
                            className="h-full bg-gradient-to-r from-cyan-400 via-fuchsia-500 to-pink-500 transition-all duration-500 rounded-full shadow-[0_0_12px_rgba(0,240,255,0.8)]"
                            style={{ width: `${currentJob.progress}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* Failure / Error Card */}
                {currentJob.status === 'FAILED' ? (
                  <div className="w-full bg-[#14080e] border border-red-500/50 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-[0_0_35px_rgba(255,0,50,0.25)] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-red-400 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-red-400" />
                        Generation Failed
                      </span>
                      <button
                        onClick={handleStartReplacement}
                        className="px-3.5 py-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white transition-all flex items-center gap-1.5 cursor-pointer border border-slate-700"
                      >
                        <RotateCcw className="w-3 h-3" /> Retry
                      </button>
                    </div>
                    <p className="text-xs text-red-200/90 font-mono bg-red-950/40 p-3 rounded-xl border border-red-500/20 break-words leading-relaxed">
                      {currentJob.error || 'An unexpected error occurred while processing PlayVear AI generation.'}
                    </p>
                  </div>
                ) : null}
              </div>
            )}
          </main>

          {/* Generated Video Player Output Section */}
          {currentJob?.status === 'COMPLETED' && currentJob?.resultVideoUrl ? (
            <div ref={outputVideoRef} className="w-full max-w-3xl mx-auto px-3 sm:px-6 py-4 scroll-mt-6 animate-in slide-in-from-bottom-6 duration-300">
              <CleanOutputPlayer
                resultVideoUrl={currentJob.resultVideoUrl}
                resultFile={currentJob.resultFile}
                onReset={handleNewChat}
              />
            </div>
          ) : null}
        </div>

        {/* Prompt Box: Anchored at the Bottom of Mobile & Desktop View (Zero scrolling required to access) */}
        <div className="w-full max-w-3xl mx-auto px-3 sm:px-6 py-2 bg-[#060911]/95 backdrop-blur-md flex-shrink-0 z-20">
          <ChatGptPromptBar
            prompt={prompt}
            onPromptChange={setPrompt}
            replacePreset={replacePreset}
            onSelectPreset={handleSelectReplacePreset}
            onSubmit={handleStartReplacement}
            isGenerating={isGenerating || isVerifyingFace}
            canGenerate={canGenerate}
            video={selectedVideo}
            onOpenVideoModal={() => setIsVideoModalOpen(true)}
            onRemoveVideo={() => {
              setSelectedVideo(null);
              clearVideoFromIDB();
            }}
            characterSlots={isCharacterAttached ? characterSlots : []}
            onOpenCharacterModal={handleOpenCharacterModalFromMenu}
            onRemoveCharacter={handleRemoveCharacterFromPrompt}
            resolution={resolution}
            onResolutionChange={setResolution}
            aspectRatio={aspectRatio}
            onAspectRatioChange={setAspectRatio}
            pricingRate={resolution === '1080p' ? kling1080pRate : klingRate}
          />
        </div>
      </div>

      {/* Character Modal (Opens from '+' button -> 'Add Image': 4 9:16 vertical photos with 1-time verification & badges) */}
      <CharacterModal
        isOpen={isCharacterModalOpen}
        onClose={() => setIsCharacterModalOpen(false)}
        slots={characterSlots}
        onSlotsChange={handleSlotsChange}
        userId={googleUser?.uid || null}
        verifiedFace={verifiedFace}
        onRequireAuth={() => onOpenAuthModal?.()}
        onRequireBiometric={() => setIsBiometricModalOpen(true)}
      />

      {/* Video Modal (Opens from '+' button -> 'Add Video') */}
      <VideoModal
        isOpen={isVideoModalOpen}
        onClose={() => setIsVideoModalOpen(false)}
        selectedVideo={selectedVideo}
        onSelectVideo={setSelectedVideo}
        videoList={videoList}
        onVideoListChange={setVideoList}
      />

      {/* Biometric Face & Liveness Verification Modal */}
      {googleUser?.uid && (
        <BiometricVerificationModal
          isOpen={isBiometricModalOpen}
          userId={googleUser.uid}
          userEmail={googleUser.email || undefined}
          existingVerifiedFace={verifiedFace}
          onClose={() => setIsBiometricModalOpen(false)}
          onVerified={(data) => {
            setVerifiedFace(data);
          }}
          onCleared={() => {
            setVerifiedFace(null);
          }}
        />
      )}
    </div>
  );
}

