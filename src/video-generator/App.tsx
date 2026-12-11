/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { getApiUrl } from '../utils/apiUrl';
import {
  Plus,
  Mic,
  Square,
  ArrowUp,
  X,
  RotateCcw,
  Download,
  Volume2,
  Image as ImageIcon,
  AlertCircle,
  Play,
  Pause,
  Settings2,
  Radio,
  Video,
  Check,
  Upload,
  Loader2,
  Film,
  User,
  UserCheck,
  HelpCircle,
  Shield,
} from 'lucide-react';
import { doc, onSnapshot, getDocFromServer } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { useBackButton } from '../utils/backHandler';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  holdUserCreditsUpfront,
  roundCredits,
  UpfrontCreditHold,
  getPricingSettings,
  saveGenerationHistory,
  getUserVerifiedFace,
  saveUserVerifiedFace,
  getVerifiedFaceReferenceUrls,
  VerifiedFaceData,
  VERIFIED_FACE_EVENT,
  getFirebaseIdToken,
  getUserVerifiedAvatars,
  VERIFIED_AVATARS_EVENT,
  UserVerifiedAvatarsData,
  CREDITS_SYNCED_EVENT,
} from '../lib/firebase';
import { PlayvearIcon } from '../components/PlayvearIcon';
import { ApiStatusModal } from './components/ApiStatusModal';
import { GeneratedVideosScreen } from './components/GeneratedVideosScreen';
import { GENERIC_USER_ERROR, toUserError } from '../utils/userError';
import { AuthScreen } from './components/AuthScreen';
import { VideoHelpModal } from './components/VideoHelpModal';
import { BiometricVerificationModal } from './components/BiometricVerificationModal';
import {
  ReferenceAngleModal,
  AvatarSceneMode,
  VideoResolutionTier,
  getMaxScenesForAudioDuration,
} from './components/ReferenceAngleModal';
import { GenerationHistoryItem, UserProfile } from './types';
import {
  VoiceRecorder,
  blobUrlToDataUri,
  getAudioDuration,
  convertAudioBlobToWav,
} from './utils/audio';
import { PRESET_PRESENTERS } from './data/presets';
import { saveVideoToDevice } from '../services/historyStorage';
import { readOriginalImageAsDataUrl } from './utils/imageUploadHelper';
import {
  loadRecentCustomImageFromStorage,
  saveRecentCustomImageToStorage,
  loadSlotPhotosFromStorage,
  loadMultiScenePhotosFromStorage,
  getRecentCustomImageLsKey,
} from '../services/slotPhotosStorage';
import { USER_STORAGE_SCOPE_CHANGED_EVENT } from '../services/userStorageScope';
import {
  verifyFacesWithServer,
  computeSha256HexPrefix,
} from '../utils/biometricVerification';

const isBuiltInSampleImage = (url?: string | null): boolean =>
  Boolean(url && PRESET_PRESENTERS.some((p) => p.imagePath === url));

const SAMPLE_IMAGE_NOTICE =
  'এটি শুধু উদাহরণ (Sample) ছবি — ভিডিও বানাতে আপনার নিজের ছবি আপলোড করুন।';

const BASIC_SINGLE_IMAGE_PROMPT =
  'Keep the presenter facial identity, outfit, and environment consistent with the reference photo. Deliver a natural performance with expressive hand gestures and body movement. CAMERA INSTRUCTIONS: Static locked camera shot, zero zoom-in, zero zoom-out, fixed framing with absolutely no camera movement or zooming.';

const BASIC_MULTI_SCENE_PROMPT =
  'Create a multi-scene talking presenter video transitioning smoothly through all reference scenes. Keep facial identity and outfit consistent with expressive hand gestures and body movement. CAMERA INSTRUCTIONS: Static locked camera shot, zero zoom-in, zero zoom-out, fixed framing across all scenes.';

const BASIC_TURBO_MOTION_PROMPT =
  'Natural presenter speaking directly into the camera matching the audio emotion, using expressive hand gestures and body movement. CAMERA INSTRUCTIONS: Static locked camera shot, zero zoom-in, zero zoom-out, fixed framing with zero camera movement or zooming.';

function getBasicDefaultPrompt(isTurbo: boolean, isMultiScene: boolean): string {
  if (isTurbo) return BASIC_TURBO_MOTION_PROMPT;
  return isMultiScene ? BASIC_MULTI_SCENE_PROMPT : BASIC_SINGLE_IMAGE_PROMPT;
}

export interface VideoGeneratorProps {
  onOpenVoiceGenerator?: () => void;
  initialAudio?: string | null;
  initialAudioName?: string;
  initialScript?: string;
  userCredit?: number;
  hasActiveAccessPass?: boolean;
  accessPassTierRank?: number;
  onOpenAccessPass?: () => void;
}

export default function VideoGeneratorScreen({
  onOpenVoiceGenerator,
  initialAudio,
  initialAudioName,
  initialScript,
  userCredit: parentUserCredit,
  hasActiveAccessPass,
  accessPassTierRank,
  onOpenAccessPass,
}: VideoGeneratorProps = {}) {
  const effectiveTierRank = typeof accessPassTierRank === 'number' ? accessPassTierRank : hasActiveAccessPass ? 3 : 0;
  // Current Authenticated User (saved in localStorage or synced from playvear_google_user)
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => {
    try {
      const googleUserStr = localStorage.getItem('playvear_google_user');
      if (googleUserStr) {
        const gu = JSON.parse(googleUserStr);
        if (gu && gu.email) {
          return {
            id: gu.uid || 'google_user',
            name: gu.name || gu.displayName || gu.email.split('@')[0],
            email: gu.email,
            photoUrl: gu.avatar || gu.photoURL || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80',
            provider: 'google',
            signedInAt: new Date().toISOString(),
          };
        }
      }
      const saved = localStorage.getItem('playvear_current_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  // Listen to cross-tab / auth updates to keep user synced
  useEffect(() => {
    const isSameUser = (a: UserProfile | null, b: UserProfile | null) =>
      a === b ||
      (Boolean(a && b) &&
        a!.id === b!.id &&
        a!.email === b!.email &&
        a!.name === b!.name &&
        a!.photoUrl === b!.photoUrl &&
        a!.provider === b!.provider);

    const handleSyncAuth = () => {
      try {
        const googleUserStr = localStorage.getItem('playvear_google_user');
        if (googleUserStr) {
          const gu = JSON.parse(googleUserStr);
          if (gu && gu.email) {
            const nextUser: UserProfile = {
              id: gu.uid || 'google_user',
              name: gu.name || gu.displayName || gu.email.split('@')[0],
              email: gu.email,
              photoUrl: gu.avatar || gu.photoURL || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80',
              provider: 'google',
              signedInAt: new Date().toISOString(),
            };
            setCurrentUser((prev) => (isSameUser(prev, nextUser) ? prev : nextUser));
            return;
          }
        }
        const saved = localStorage.getItem('playvear_current_user');
        const parsed: UserProfile | null = saved ? JSON.parse(saved) : null;
        setCurrentUser((prev) => (isSameUser(prev, parsed) ? prev : parsed));
      } catch {}
    };

    window.addEventListener('storage', handleSyncAuth);
    window.addEventListener(USER_STORAGE_SCOPE_CHANGED_EVENT, handleSyncAuth);
    return () => {
      window.removeEventListener('storage', handleSyncAuth);
      window.removeEventListener(USER_STORAGE_SCOPE_CHANGED_EVENT, handleSyncAuth);
    };
  }, []);

  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  // Screen View: 'studio' | 'gallery' (Generated Videos Screen)
  const [currentView, setCurrentView] = useState<'studio' | 'gallery'>('studio');

  // Helper to derive per-user localStorage key
  const getStorageKey = (user: UserProfile | null) => {
    if (!user) return 'playvear_generated_videos_guest';
    return `playvear_generated_videos_${user.email.toLowerCase()}`;
  };

  // Generated Videos History for current user (persisted in localStorage per user)
  const [generatedVideos, setGeneratedVideos] = useState<GenerationHistoryItem[]>([]);

  // Sync generated videos whenever currentUser changes (strictly from localStorage, no online server storage)
  useEffect(() => {
    const key = currentUser?.email
      ? `playvear_generated_videos_${currentUser.email.toLowerCase()}`
      : 'playvear_generated_videos_guest';
    let localItems: GenerationHistoryItem[] = [];
    try {
      const saved = localStorage.getItem(key);
      if (saved) localItems = JSON.parse(saved);
    } catch (e) {
      console.warn('Failed to load user videos from localStorage:', e);
    }
    setGeneratedVideos(localItems);
  }, [currentUser?.id, currentUser?.email]);

  const handleSignIn = (user: UserProfile) => {
    setCurrentUser(user);
    try {
      localStorage.setItem('playvear_current_user', JSON.stringify(user));
    } catch (e) {
      console.warn('LocalStorage error:', e);
    }
    setIsAuthModalOpen(false);
  };

  const handleSignOut = () => {
    setCurrentUser(null);
    try {
      localStorage.removeItem('playvear_current_user');
    } catch (e) {
      console.warn('LocalStorage error:', e);
    }
    setCurrentVideoUrl(null);
  };

  // Top Tabs: Chat & ✦ Work
  const [activeTab, setActiveTab] = useState<'chat' | 'work'>('chat');

  // API Config Status
  const [isConfigured, setIsConfigured] = useState(false);
  const [keyPrefix, setKeyPrefix] = useState<string | null>(null);
  const [isApiModalOpen, setIsApiModalOpen] = useState(false);

  // User's Recently Uploaded Custom Image (persisted in account-scoped localStorage) — NEVER a sample preset
  const [recentCustomImage, setRecentCustomImage] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem(getRecentCustomImageLsKey());
      return saved && !isBuiltInSampleImage(saved) ? saved : null;
    } catch {
      return null;
    }
  });

  // Attached Media in Bottom Input Box (Starts with user's own uploaded image if any, NEVER a sample preset)
  const [attachedImage, setAttachedImage] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem(getRecentCustomImageLsKey());
      return saved && !isBuiltInSampleImage(saved) ? saved : null;
    } catch {
      return null;
    }
  });
  const [attachedImageName, setAttachedImageName] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(getRecentCustomImageLsKey());
      return saved && !isBuiltInSampleImage(saved) ? 'Custom Photo' : '';
    } catch {
      return '';
    }
  });
  const [attachedReferenceImages, setAttachedReferenceImages] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(getRecentCustomImageLsKey());
      return saved && !isBuiltInSampleImage(saved) ? [saved] : [];
    } catch {
      return [];
    }
  });
  const attachedReferenceImagesRef = useRef<string[]>(attachedReferenceImages);
  attachedReferenceImagesRef.current = attachedReferenceImages;
  // Preserves hidden Multi-Scene photos when switching 768p -> 1080p/2K so switching back restores them!
  const [savedMultiSceneImages, setSavedMultiSceneImages] = useState<string[]>([]);
  const [sceneMode, setSceneMode] = useState<AvatarSceneMode>('multi_scene');
  const [isReferenceAngleModalOpen, setIsReferenceAngleModalOpen] = useState(false);
  const [modalInitialNotice, setModalInitialNotice] = useState<string | null>(null);
  const [attachedVideo, setAttachedVideo] = useState<string | null>(null);
  const [attachedVideoFile, setAttachedVideoFile] = useState<File | null>(null);
  const [attachedVideoName, setAttachedVideoName] = useState<string>('');
  const [attachedAudio, setAttachedAudio] = useState<string | null>(() => initialAudio || null);
  const [attachedAudioName, setAttachedAudioName] = useState<string>(() => initialAudioName || '');
  const [isCustomAudio, setIsCustomAudio] = useState<boolean>(() => Boolean(initialAudio));
  const [audioDuration, setAudioDuration] = useState<number>(12);
  const [isAudioPreviewPlaying, setIsAudioPreviewPlaying] = useState(false);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  // Basic HeyGen Prompt Text in Input Box
  const [inputPrompt, setInputPrompt] = useState<string>(BASIC_SINGLE_IMAGE_PROMPT);

  // Generation Settings (Controlled inside ReferenceAngleModal: 768p Standard vs 1080p/2K Avatar 6 Turbo)
  const [resolution, setResolution] = useState<VideoResolutionTier>('768p');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isVideoHelpOpen, setIsVideoHelpOpen] = useState(false);
  const [isBiometricModalOpen, setIsBiometricModalOpen] = useState(false);

  useBackButton(isApiModalOpen, () => setIsApiModalOpen(false), 20);
  useBackButton(isAuthModalOpen, () => setIsAuthModalOpen(false), 30);
  useBackButton(isVideoHelpOpen, () => setIsVideoHelpOpen(false), 20);
  useBackButton(
    isReferenceAngleModalOpen,
    () => {
      setIsReferenceAngleModalOpen(false);
      setModalInitialNotice(null);
    },
    20
  );
  useBackButton(isBiometricModalOpen, () => setIsBiometricModalOpen(false), 25);
  useBackButton(isMenuOpen, () => setIsMenuOpen(false), 30);
  const [verifiedFace, setVerifiedFace] = useState<VerifiedFaceData | null>(null);
  const [verifiedAvatarCerts, setVerifiedAvatarCerts] = useState<Record<string, string>>({});

  // Helper to apply cloud ImgBB verified avatar slots into certificate map & restore saved photos cleanly
  const applyCloudVerifiedAvatars = (avatars: UserVerifiedAvatarsData | null) => {
    if (!avatars) {
      setVerifiedAvatarCerts({});
      return;
    }
    const nextCerts: Record<string, string> = {};
    const slotList = [
      avatars.single,
      avatars.scene1,
      avatars.scene2,
      avatars.scene3,
      avatars.scene4,
    ];
    for (const slot of slotList) {
      if (
        slot &&
        typeof slot.url === 'string' &&
        slot.url.startsWith('https://') &&
        typeof slot.token === 'string' &&
        slot.token.length > 20
      ) {
        nextCerts[slot.url] = slot.token;
      }
    }
    setVerifiedAvatarCerts(nextCerts);

    const cloudMultiUrls = [avatars.scene1?.url, avatars.scene2?.url, avatars.scene3?.url, avatars.scene4?.url].filter(
      (u): u is string => typeof u === 'string' && u.startsWith('https://') && !isBuiltInSampleImage(u)
    );
    if (cloudMultiUrls.length > 0) {
      setSavedMultiSceneImages((prev) =>
        prev.length > 0 && prev.every((u) => u.startsWith('https://')) ? prev : cloudMultiUrls
      );
    }

    const primaryCloudUrl =
      (avatars.activeMode === 'single_scene' ? avatars.single?.url : cloudMultiUrls[0]) ||
      cloudMultiUrls[0] ||
      avatars.single?.url ||
      null;

    if (primaryCloudUrl && primaryCloudUrl.startsWith('https://') && !isBuiltInSampleImage(primaryCloudUrl)) {
      setRecentCustomImage((prev) => (prev && prev.startsWith('https://') ? prev : primaryCloudUrl));
      setAttachedImage((prev) => (prev && prev.startsWith('https://') && !isBuiltInSampleImage(prev) ? prev : primaryCloudUrl));
      setAttachedReferenceImages((prev) => {
        if (prev.length > 0 && prev.every((u) => u.startsWith('https://') && !isBuiltInSampleImage(u))) {
          return prev;
        }
        return avatars.activeMode === 'single_scene'
          ? [primaryCloudUrl]
          : cloudMultiUrls.length > 0
          ? cloudMultiUrls
          : [primaryCloudUrl];
      });
      setAttachedImageName((prev) => {
        if (prev && prev !== 'Custom Photo') return prev;
        return avatars.activeMode !== 'single_scene' && cloudMultiUrls.length > 1
          ? `Multi Scene (${cloudMultiUrls.length} Scenes)`
          : 'Custom Photo';
      });
    }
  };

  // Sync user's biometric verified face profile + verified ImgBB avatar certificates
  useEffect(() => {
    const uid = currentUser?.id;
    if (!uid) {
      setVerifiedFace(null);
      setVerifiedAvatarCerts({});
      return;
    }
    getUserVerifiedFace(uid).then((face) => {
      setVerifiedFace(face);
    });
    getUserVerifiedAvatars(uid)
      .then((avatars) => {
        applyCloudVerifiedAvatars(avatars);
      })
      .catch(() => {});

    const onFaceChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ userId?: string; face?: VerifiedFaceData | null }>).detail;
      if (detail?.userId === uid) {
        setVerifiedFace(detail.face ?? null);
      }
    };
    const onAvatarsChanged = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{ userId?: string; avatars?: UserVerifiedAvatarsData | null }>
      ).detail;
      if (detail?.userId === uid) {
        applyCloudVerifiedAvatars(detail.avatars ?? null);
      }
    };
    window.addEventListener(VERIFIED_FACE_EVENT, onFaceChanged);
    window.addEventListener(VERIFIED_AVATARS_EVENT, onAvatarsChanged);
    const handleOpenBiometric = () => {
      if (!uid) {
        setIsAuthModalOpen(true);
        return;
      }
      setIsBiometricModalOpen(true);
    };
    window.addEventListener('open-biometric-modal', handleOpenBiometric);
    return () => {
      window.removeEventListener(VERIFIED_FACE_EVENT, onFaceChanged);
      window.removeEventListener(VERIFIED_AVATARS_EVENT, onAvatarsChanged);
      window.removeEventListener('open-biometric-modal', handleOpenBiometric);
    };
  }, [currentUser?.id]);


  // Recording State
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  // Aspect Ratio State & Auto-detection
  const [aspectRatio, setAspectRatio] = useState<'auto' | '9:16' | '16:9' | '1:1'>('auto');

  useEffect(() => {
    if (!attachedImage || isBuiltInSampleImage(attachedImage)) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = img.naturalWidth || img.width || 1;
      const h = img.naturalHeight || img.height || 1;
      const ratio = w / h;
      if (ratio > 1.15) {
        setAspectRatio('16:9');
      } else if (ratio < 0.85) {
        setAspectRatio('9:16');
      } else {
        setAspectRatio('1:1');
      }
    };
    img.src = attachedImage;
  }, [attachedImage]);

  // Video Player & Generation State
  const [currentVideoUrl, setCurrentVideoUrl] = useState<string | null>(null);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [isVerifyingFace, setIsVerifyingFace] = useState(false);
  const [verifyingFaceMessage, setVerifyingFaceMessage] = useState('Verifying Your Face Identity...');
  const [isGenerating, setIsGenerating] = useState(false);
  const [currentProgress, setCurrentProgress] = useState(0);
  const [currentStatus, setCurrentStatus] = useState('Polishing details');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);

  // Refs
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const audioPreviewRef = useRef<HTMLAudioElement>(null);
  const portraitVideoRef = useRef<HTMLVideoElement>(null);
  const videoSectionRef = useRef<HTMLDivElement>(null);
  const recorderRef = useRef<VoiceRecorder | null>(null);
  const micTimerRef = useRef<any>(null);
  const recordStartTimeRef = useRef<number>(0);
  const isSendingRef = useRef<boolean>(false);

  // Check Backend FAL_KEY Status
  const checkConfigStatus = async () => {
    try {
      const idToken = await getFirebaseIdToken().catch(() => null);
      const res = await fetch('/api/config-status', {
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
      });
      if (res.ok) {
        const data = await res.json();
        setIsConfigured(data.configured);
        setKeyPrefix(data.keyPrefix);
      }
    } catch (err) {
      console.warn('API status check error:', err);
    }
  };

  const isTurboMode = resolution === '1080p' || resolution === '2k';

  // Helper to open Add Image & Model Settings modal cleanly
  const openImageSettingsModal = (notice: string | null = null) => {
    setModalInitialNotice(notice);
    setIsReferenceAngleModalOpen(true);
  };

  // Switch between 768p Standard and 1080p/2K Avatar 6 Turbo WITHOUT deleting multi-scene photos
  const handleResolutionChange = (nextRes: VideoResolutionTier) => {
    const nextIsTurbo = nextRes === '1080p' || nextRes === '2k';
    setResolution(nextRes);
    setErrorMessage(null);

    if (nextIsTurbo) {
      // Preserve current multi-scene images before collapsing active view to the 1st Front photo
      if (attachedReferenceImages.length > 1) {
        setSavedMultiSceneImages(attachedReferenceImages);
      }
      const primary = attachedReferenceImages[0] || attachedImage;
      if (primary && !isBuiltInSampleImage(primary)) {
        setAttachedImage(primary);
        setAttachedReferenceImages([primary]);
        setAttachedImageName(`Front Photo (${nextRes === '2k' ? '2K' : '1080p'})`);
      }
    } else {
      // Returning to 768p: restore previously hidden multi-scene photos if available
      const maxAllowed =
        sceneMode === 'multi_scene' ? getMaxScenesForAudioDuration(Math.min(15, audioDuration)) : 1;
      if (sceneMode === 'multi_scene' && savedMultiSceneImages.length > 0) {
        const restored = savedMultiSceneImages.slice(0, maxAllowed);
        setAttachedImage(restored[0] || attachedImage);
        setAttachedReferenceImages(restored);
        setAttachedImageName(
          restored.length > 1 ? `Multi Scene (${restored.length} Scenes)` : 'Custom Photo'
        );
      } else if (attachedImage && !isBuiltInSampleImage(attachedImage)) {
        setAttachedReferenceImages([attachedImage]);
        setAttachedImageName('Custom Photo');
      }
    }
  };

  // Helper to auto-upgrade 768p -> 1080p Avatar 6 Turbo when attached audio exceeds 15 seconds
  const handleAudioDurationDetected = (detectedSeconds: number) => {
    const rounded = Math.max(1, Math.min(180, Math.ceil(Math.max(0.1, detectedSeconds - 0.08))));
    setAudioDuration(rounded);
    if (rounded > 15 && resolution === '768p') {
      handleResolutionChange('1080p');
      setInfoNotice(
        `আপনার অডিও ${rounded} সেকেন্ড — ১৫ সেকেন্ডের বেশি অডিওর জন্য স্বয়ংক্রিয়ভাবে 1080p (Full HD) সিলেক্ট করা হয়েছে।`
      );
    } else {
      setInfoNotice(null);
    }
  };

  // Automatically enforce scene count cap in 768p Multi Scene if audio duration shortens
  useEffect(() => {
    if (isTurboMode) return;
    if (sceneMode === 'single_scene') {
      setAttachedReferenceImages((prev) => (prev.length > 1 ? [prev[0]] : prev));
      return;
    }
    const maxScenes = getMaxScenesForAudioDuration(Math.min(15, audioDuration));
    if (savedMultiSceneImages.length > 0) {
      const sliced = savedMultiSceneImages.slice(0, maxScenes);
      setAttachedReferenceImages(sliced);
      if (sliced.length > 0) {
        setAttachedImage(sliced[0]);
        setAttachedImageName(
          sliced.length > 1 ? `Multi Scene (${sliced.length} Scenes)` : 'Custom Photo'
        );
      }
      return;
    }
    if (attachedReferenceImagesRef.current.length > maxScenes) {
      const trimmed = attachedReferenceImagesRef.current.slice(0, maxScenes);
      attachedReferenceImagesRef.current = trimmed;
      setAttachedReferenceImages(trimmed);
      setAttachedImageName(
        trimmed.length > 1 ? `Multi Scene (${trimmed.length} Scenes)` : 'Custom Photo'
      );
    }
  }, [audioDuration, sceneMode, isTurboMode]);

  // Dynamic Default Prompt Logic using HeyGen's basic prompt for the active scene/tier mode
  useEffect(() => {
    const isMultiScene = !isTurboMode && sceneMode === 'multi_scene' && attachedReferenceImages.length > 1;
    const desiredDefault = getBasicDefaultPrompt(isTurboMode, isMultiScene);

    setInputPrompt((current) => {
      const trimmed = (current || '').trim();
      const isDefault =
        !trimmed ||
        trimmed === BASIC_SINGLE_IMAGE_PROMPT ||
        trimmed === BASIC_MULTI_SCENE_PROMPT ||
        trimmed === BASIC_TURBO_MOTION_PROMPT ||
        PRESET_PRESENTERS.some((p) => p.recommendedPrompt === trimmed);
      if (!isDefault) return current;
      return desiredDefault;
    });
  }, [isTurboMode, sceneMode, attachedReferenceImages.length]);

  // Handle single or multi-scene reference images from modal
  const handleApplyReferenceImages = (
    images: string[],
    primaryImage: string,
    label: string,
    mode: AvatarSceneMode,
    preservedMultiPhotos?: string[],
    certificateMap?: Record<string, string>
  ) => {
    if (certificateMap && Object.keys(certificateMap).length > 0) {
      setVerifiedAvatarCerts((prev) => ({ ...prev, ...certificateMap }));
    }

    const cleanMulti = (preservedMultiPhotos || images).filter(
      (img) => Boolean(img) && !isBuiltInSampleImage(img)
    );
    if (cleanMulti.length > 0) {
      setSavedMultiSceneImages(cleanMulti);
    }

    const maxAllowed = isTurboMode
      ? 1
      : mode === 'multi_scene'
      ? getMaxScenesForAudioDuration(Math.min(15, audioDuration))
      : 1;
    const capped = images
      .filter((img) => Boolean(img) && !isBuiltInSampleImage(img))
      .slice(0, maxAllowed);
    const primary = capped[0] || (!isBuiltInSampleImage(primaryImage) ? primaryImage : '');
    if (!primary) return;

    setAttachedImage(primary);
    setAttachedReferenceImages(capped.length > 0 ? capped : [primary]);
    setSceneMode(mode);
    setAttachedImageName(label);
    setRecentCustomImage(primary);
    setErrorMessage(null);
    saveRecentCustomImageToStorage(primary).catch(() => {});
    if (primary.startsWith('https://')) {
      try {
        localStorage.setItem(getRecentCustomImageLsKey(), primary);
      } catch {}
    }
  };

  const hydrateScopedUserImages = React.useCallback((resetExisting: boolean) => {
    if (resetExisting) {
      setRecentCustomImage(null);
      setAttachedImage(null);
      setAttachedReferenceImages([]);
      setAttachedImageName('');
      setSavedMultiSceneImages([]);
    }

    Promise.all([
      loadRecentCustomImageFromStorage().catch(() => null),
      loadMultiScenePhotosFromStorage().catch(() => null),
      loadSlotPhotosFromStorage().catch(() => null),
    ]).then(([savedRecent, savedMulti, savedSlots]) => {
      const compactedMulti = [
        savedMulti?.scene1,
        savedMulti?.scene2,
        savedMulti?.scene3,
        savedMulti?.scene4,
      ].filter(
        (img): img is string =>
          typeof img === 'string' && img.length > 0 && !isBuiltInSampleImage(img)
      );

      setSavedMultiSceneImages(compactedMulti);

      const candidateCustom =
        (savedRecent && !isBuiltInSampleImage(savedRecent) ? savedRecent : null) ||
        compactedMulti[0] ||
        savedSlots?.front ||
        savedSlots?.left ||
        savedSlots?.right ||
        savedSlots?.smile ||
        null;

      if (candidateCustom && !isBuiltInSampleImage(candidateCustom)) {
        setRecentCustomImage(candidateCustom);
        setAttachedImage((prev) => (!resetExisting && prev && !isBuiltInSampleImage(prev) ? prev : candidateCustom));
        setAttachedReferenceImages((prev) => {
          if (!resetExisting && prev.length > 0 && !prev.some((p) => isBuiltInSampleImage(p))) return prev;
          return compactedMulti.length > 0 ? compactedMulti : [candidateCustom];
        });
        setAttachedImageName((prev) =>
          !resetExisting && prev
            ? prev
            : compactedMulti.length > 1
            ? `Multi Scene (${compactedMulti.length} Scenes)`
            : 'Custom Photo'
        );
      }
    });
  }, []);

  useEffect(() => {
    const onScopeChanged = () => {
      hydrateScopedUserImages(true);
    };
    window.addEventListener(USER_STORAGE_SCOPE_CHANGED_EVENT, onScopeChanged);
    return () => window.removeEventListener(USER_STORAGE_SCOPE_CHANGED_EVENT, onScopeChanged);
  }, [hydrateScopedUserImages]);

  useEffect(() => {
    checkConfigStatus();
    hydrateScopedUserImages(false);

    // If incoming audio provided from Step 1, load it cleanly without ever attaching sample preset images
    if (initialAudio) {
      setIsCustomAudio(true);
      setAttachedAudio(initialAudio);
      setAttachedAudioName(initialAudioName || 'Step 1 Voiceover');
      getAudioDuration(initialAudio)
        .then((dur) => {
          if (dur && dur > 0) {
            handleAudioDurationDetected(dur);
          }
        })
        .catch(() => {});
      if (audioPreviewRef.current) {
        audioPreviewRef.current.pause();
        audioPreviewRef.current.src = initialAudio;
        try {
          audioPreviewRef.current.load();
        } catch {}
        setIsAudioPreviewPlaying(false);
      }
    }
  }, [initialAudio, initialAudioName]);

  // Also support custom event from Step 1 bridge or localStorage
  useEffect(() => {
    const handleVoiceoverSelected = (e: any) => {
      const detail = e.detail;
      if (detail && detail.audio) {
        setIsCustomAudio(true);
        setAttachedAudio(detail.audio);
        setAttachedAudioName(detail.name || 'Step 1 Voiceover');
        if (typeof detail.duration === 'number' && detail.duration > 0) {
          handleAudioDurationDetected(detail.duration);
        } else {
          getAudioDuration(detail.audio)
            .then((dur) => {
              if (dur && dur > 0) handleAudioDurationDetected(dur);
            })
            .catch(() => {});
        }
        if (audioPreviewRef.current) {
          audioPreviewRef.current.pause();
          audioPreviewRef.current.src = detail.audio;
          try {
            audioPreviewRef.current.load();
          } catch {}
          setIsAudioPreviewPlaying(false);
        }
      }
    };

    window.addEventListener('playvear-set-step2-audio', handleVoiceoverSelected);
    return () => window.removeEventListener('playvear-set-step2-audio', handleVoiceoverSelected);
  }, [resolution]);

  // Handle Custom Photo Upload
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const imageResult = await readOriginalImageAsDataUrl(file);
      // STRICT: Custom user photo only. Zero sample images.
      setAttachedImage(imageResult);
      setAttachedReferenceImages([imageResult]);
      setSceneMode('single_scene');
      setAttachedImageName(file.name);
      setRecentCustomImage(imageResult);
      setErrorMessage(null);
      saveRecentCustomImageToStorage(imageResult).catch(() => {});
      try {
        localStorage.setItem(getRecentCustomImageLsKey(), imageResult);
      } catch (err) {
        console.warn('Failed to save recent custom image to localStorage:', err);
      }
    } catch (err: any) {
      console.error('Photo upload error:', err);
      setErrorMessage(toUserError(err?.message, [/10\s*mb/i, /size/i]));
    }
    e.target.value = '';
    setIsMenuOpen(false);
  };

  // Handle Custom Video Reference Upload (Strict 15 MB & 15s Limit - Direct single-request upload, no chunking)
  const MAX_REFERENCE_VIDEO_MB = 15;
  const MAX_REFERENCE_VIDEO_BYTES = MAX_REFERENCE_VIDEO_MB * 1024 * 1024;
  const MAX_REFERENCE_VIDEO_SECONDS = 15;

  const getVideoFileDuration = (file: File): Promise<number> => {
    return new Promise((resolve, reject) => {
      const tempUrl = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      video.onloadedmetadata = () => {
        const dur = video.duration;
        URL.revokeObjectURL(tempUrl);
        resolve(Number.isFinite(dur) ? dur : 0);
      };
      video.onerror = () => {
        URL.revokeObjectURL(tempUrl);
        reject(new Error('Could not read video duration'));
      };
      video.src = tempUrl;
    });
  };

  const uploadReferenceVideoDirect = async (file: File): Promise<string> => {
    const contentType = file.type || 'video/mp4';
    const query = new URLSearchParams({
      fileName: file.name || 'reference_video.mp4',
      contentType,
    });

    const idToken = await getFirebaseIdToken().catch(() => null);
    const res = await fetch(`/api/fal/storage/upload-binary?${query.toString()}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: file,
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error || `Reference video upload failed (${res.status})`);
    }

    const data = await res.json();
    if (!data?.url) {
      throw new Error('Reference video upload did not return a valid URL.');
    }
    return data.url;
  };

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setIsMenuOpen(false);
    if (!file) return;

    if (file.size > MAX_REFERENCE_VIDEO_BYTES) {
      const actualMb = (file.size / (1024 * 1024)).toFixed(1);
      setErrorMessage(
        `Reference video size limit is ${MAX_REFERENCE_VIDEO_MB} MB max. (Selected file: ${actualMb} MB)`
      );
      return;
    }

    try {
      const videoDurationSec = await getVideoFileDuration(file);
      if (videoDurationSec > MAX_REFERENCE_VIDEO_SECONDS + 0.5) {
        setErrorMessage(
          `Reference video duration limit is ${MAX_REFERENCE_VIDEO_SECONDS} seconds max. (Selected video: ${Math.round(videoDurationSec)}s)`
        );
        return;
      }
    } catch (durErr) {
      console.warn('Reference video metadata check skipped:', durErr);
    }

    if (attachedVideo && attachedVideo.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(attachedVideo);
      } catch {}
    }

    const previewBlobUrl = URL.createObjectURL(file);
    setAttachedVideo(previewBlobUrl);
    setAttachedVideoFile(file);
    setAttachedVideoName(file.name);
    setErrorMessage(null);
  };

  // Handle Custom Audio File Upload with accurate duration and WAV conversion (supports up to 180s for Avatar 6 Turbo)
  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsCustomAudio(true);
      const wavResult = await convertAudioBlobToWav(file, undefined, 180);
      setAttachedAudio(wavResult.dataUri);
      setAttachedAudioName(file.name);
      handleAudioDurationDetected(wavResult.duration);
    } catch (err) {
      console.warn('Audio upload conversion error, falling back to direct reader:', err);
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setIsCustomAudio(true);
          setAttachedAudio(reader.result);
          setAttachedAudioName(file.name);
          setAudioDuration(5);
        }
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
    setIsMenuOpen(false);
  };

  // Microphone Recording Handler
  const startLiveRecording = async () => {
    try {
      recorderRef.current = new VoiceRecorder();
      await recorderRef.current.start();
      recordStartTimeRef.current = Date.now();
      setIsRecording(true);
      setRecordSeconds(0);

      micTimerRef.current = setInterval(() => {
        setRecordSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      console.error('Mic error:', err);
      setErrorMessage('Microphone access is denied or not supported.');
    }
  };

  const stopLiveRecording = async () => {
    if (!recorderRef.current) return;
    if (micTimerRef.current) clearInterval(micTimerRef.current);

    const wallClockSeconds = recordStartTimeRef.current > 0
      ? (Date.now() - recordStartTimeRef.current) / 1000
      : recordSeconds;

    try {
      const { blob, elapsedSeconds } = await recorderRef.current.stop();
      setIsRecording(false);
      setIsCustomAudio(true);

      // Convert recorded WebM/Opus into clean PCM WAV preserving full speech duration (up to 180s)
      try {
        const wavResult = await convertAudioBlobToWav(blob, undefined, 180);
        setAttachedAudio(wavResult.dataUri);
        setAttachedAudioName(`Live Voice Record (${wavResult.duration}s)`);
        handleAudioDurationDetected(wavResult.duration);
      } catch (convErr) {
        console.warn('WAV conversion fallback for recording:', convErr);
        const dataUri = await blobUrlToDataUri(blob);
        const exactSeconds = Math.max(
          1,
          Math.min(180, Math.ceil(elapsedSeconds || wallClockSeconds || 5))
        );
        setAttachedAudio(dataUri);
        setAttachedAudioName(`Live Voice Record (${exactSeconds}s)`);
        handleAudioDurationDetected(exactSeconds);
      }
    } catch (err) {
      console.error('Mic stop error:', err);
      setIsRecording(false);
    }
  };

  // Toggle Audio Preview
  const toggleAudioPreview = () => {
    if (!attachedAudio) return;

    if (isAudioPreviewPlaying) {
      if (audioPreviewRef.current) {
        audioPreviewRef.current.pause();
      }
      setIsAudioPreviewPlaying(false);
      return;
    }

    const audioEl = audioPreviewRef.current;
    if (audioEl) {
      if (audioEl.src !== attachedAudio) {
        audioEl.src = attachedAudio;
      }
      audioEl.currentTime = 0;
      try {
        audioEl.load();
      } catch {}

      const playPromise = audioEl.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            setIsAudioPreviewPlaying(true);
          })
          .catch((e) => {
            console.warn('Audio element play failed, trying fallback Audio instance:', e);
            try {
              const directAudio = new Audio(attachedAudio);
              directAudio.onended = () => setIsAudioPreviewPlaying(false);
              directAudio.play()
                .then(() => setIsAudioPreviewPlaying(true))
                .catch(() => setIsAudioPreviewPlaying(false));
            } catch {
              setIsAudioPreviewPlaying(false);
            }
          });
      }
    } else {
      try {
        const directAudio = new Audio(attachedAudio);
        directAudio.onended = () => setIsAudioPreviewPlaying(false);
        directAudio.play()
          .then(() => setIsAudioPreviewPlaying(true))
          .catch(() => setIsAudioPreviewPlaying(false));
      } catch {
        setIsAudioPreviewPlaying(false);
      }
    }
  };

  // Toggle Video Playback in Portrait Player
  const toggleVideoPlayback = () => {
    if (!portraitVideoRef.current || !currentVideoUrl) {
      toggleAudioPreview();
      return;
    }
    if (isVideoPlaying) {
      portraitVideoRef.current.pause();
      setIsVideoPlaying(false);
    } else {
      portraitVideoRef.current.play().then(() => {
        setIsVideoPlaying(true);
      }).catch((e) => {
        console.warn('Video play error:', e);
        setIsVideoPlaying(false);
      });
    }
  };

  // Reset / Clear Session (Never attaches sample preset images)
  const handleResetSession = () => {
    setCurrentVideoUrl(null);
    if (attachedVideo && attachedVideo.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(attachedVideo);
      } catch {}
    }
    setAttachedVideo(null);
    setAttachedVideoFile(null);
    setAttachedVideoName('');
    setAttachedAudio(null);
    setAttachedAudioName('');
    setIsCustomAudio(false);
    setAudioDuration(12);
    setInputPrompt(
      getBasicDefaultPrompt(
        isTurboMode,
        !isTurboMode && sceneMode === 'multi_scene' && attachedReferenceImages.length > 1
      )
    );
    setErrorMessage(null);
    setInfoNotice(null);
    setIsGenerating(false);
  };

  // Load and play a generated video directly in the Studio
  const handlePlayInStudio = (videoItem: GenerationHistoryItem) => {
    setCurrentVideoUrl(videoItem.videoUrl);
    if (videoItem.imageUrl) {
      setAttachedImage(videoItem.imageUrl);
      setAttachedImageName('Presenter Image');
    }
    if (videoItem.prompt) {
      setInputPrompt(videoItem.prompt);
    }
    setCurrentView('studio');
    setTimeout(() => {
      videoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (portraitVideoRef.current) {
        portraitVideoRef.current.load();
        portraitVideoRef.current.play().catch(() => {});
        setIsVideoPlaying(true);
      }
    }, 300);
  };

  // Delete a generated video from local history
  const handleDeleteVideo = (id: string) => {
    setGeneratedVideos((prev) => {
      const updated = prev.filter((v) => v.id !== id);
      try {
        const key = getStorageKey(currentUser);
        localStorage.setItem(key, JSON.stringify(updated));
      } catch (e) {
        console.warn('LocalStorage error:', e);
      }
      return updated;
    });
  };

  // Clear all generated videos from local history
  const handleClearAllVideos = () => {
    if (window.confirm('Are you sure you want to delete all generated videos for this account?')) {
      setGeneratedVideos([]);
      try {
        const key = getStorageKey(currentUser);
        localStorage.removeItem(key);
      } catch (e) {
        console.warn('LocalStorage error:', e);
      }
    }
  };

  // Direct In-Site Video Download Handler
  const downloadVideoByUrl = async (targetUrl: string) => {
    if (!targetUrl || isDownloading) return;

    try {
      setIsDownloading(true);
      const fileName = `playvear_${resolution}_video.mp4`;

      // Method 1: Try in-browser direct blob fetch & save directly from HeyGen/Fal CDN
      let downloaded = false;
      try {
        const response = await fetch(targetUrl);
        if (response.ok) {
          const blob = await response.blob();
          const blobUrl = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = blobUrl;
          link.download = fileName;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
          downloaded = true;
        }
      } catch (fetchErr) {
        console.warn('Direct blob fetch failed, falling back to server download proxy:', fetchErr);
      }

      // Method 2: Server-side attachment proxy with Content-Disposition (guaranteed direct download)
      if (!downloaded) {
        const proxyUrl = getApiUrl(`/api/download-video?url=${encodeURIComponent(targetUrl)}&name=${encodeURIComponent(fileName)}`);
        const link = document.createElement('a');
        link.href = proxyUrl;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
    } catch (err) {
      console.error('Download error:', err);
    } finally {
      setIsDownloading(false);
    }
  };

  const handleDownloadVideo = async () => {
    if (!currentVideoUrl) return;
    await downloadVideoByUrl(currentVideoUrl);
  };

  // Track live Firebase Auth UID and keep currentUser synced in same tab
  const [firebaseAuthUid, setFirebaseAuthUid] = useState<string | null>(() => auth.currentUser?.uid ?? null);
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseAuthUid(fbUser?.uid ?? null);
      if (fbUser) {
        setCurrentUser((prev) => {
          if (prev && prev.id === fbUser.uid) return prev;
          return {
            id: fbUser.uid,
            name: fbUser.displayName || fbUser.email?.split('@')[0] || 'User',
            email: fbUser.email || '',
            photoUrl: fbUser.photoURL || prev?.photoUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80',
            provider: 'google',
            signedInAt: new Date().toISOString(),
          };
        });
      }
    });
    return () => unsub();
  }, []);

  // Real-time Firestore Credit Sync for Video Generator
  const [userCredit, setUserCredit] = useState<number>(() =>
    typeof parentUserCredit === 'number' ? parentUserCredit : 0
  );

  useEffect(() => {
    if (typeof parentUserCredit === 'number') {
      setUserCredit((prev) => (prev === parentUserCredit ? prev : parentUserCredit));
    }
  }, [parentUserCredit]);

  useEffect(() => {
    if (!currentUser?.id || !firebaseAuthUid || currentUser.id !== firebaseAuthUid) {
      if (!currentUser?.id && typeof parentUserCredit !== 'number') setUserCredit(0);
      return;
    }
    const uid = currentUser.id;
    const userRef = doc(db, 'users', uid);
    let isDisposed = false;
    let lastFetchAt = 0;

    const applyCreditDoc = (data: Record<string, any>) => {
      if (isDisposed) return;
      if (typeof data.credits === 'number') {
        setUserCredit(roundCredits(data.credits));
      } else if (typeof data.credit === 'number') {
        setUserCredit(roundCredits(data.credit));
      }
    };

    const refreshFromServer = (force = false) => {
      const now = Date.now();
      if (!force && now - lastFetchAt < 1500) return;
      lastFetchAt = now;
      getDocFromServer(userRef)
        .then((snap) => {
          if (!isDisposed && snap.exists()) {
            applyCreditDoc(snap.data() as Record<string, any>);
          }
        })
        .catch(() => {});
    };

    refreshFromServer(true);

    const unsubscribe = onSnapshot(
      userRef,
      (docSnap) => {
        if (docSnap.exists()) {
          applyCreditDoc(docSnap.data() as Record<string, any>);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `users/${uid}`);
      }
    );

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        refreshFromServer();
      }
    };

    const handleForceRefresh = () => {
      refreshFromServer(true);
    };

    const handleCreditsSyncedEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ uid?: string; credits?: number }>).detail;
      if (detail?.uid === uid && typeof detail.credits === 'number') {
        setUserCredit(roundCredits(detail.credits));
      }
    };

    const periodicTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshFromServer(true);
      }
    }, 15000);

    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('online', handleForceRefresh);
    window.addEventListener('playvear-refresh-credits', handleForceRefresh);
    window.addEventListener(CREDITS_SYNCED_EVENT, handleCreditsSyncedEvent);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      isDisposed = true;
      unsubscribe();
      window.clearInterval(periodicTimer);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('online', handleForceRefresh);
      window.removeEventListener('playvear-refresh-credits', handleForceRefresh);
      window.removeEventListener(CREDITS_SYNCED_EVENT, handleCreditsSyncedEvent);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [currentUser?.id, firebaseAuthUid]);

  // Pricing Settings for estimation
  const [pricingSettings, setPricingSettings] = useState<{ heygenRate: number; heygen1080pRate: number; heygen2kRate: number; v4CharRate: number }>({
    heygenRate: 2.95,
    heygen1080pRate: 7.63,
    heygen2kRate: 13.35,
    v4CharRate: 7.2,
  });

  useEffect(() => {
    const unsubscribe = onSnapshot(
      doc(db, 'settings', 'pricing'),
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          const hRate = typeof data?.heygenRate === 'number' && data.heygenRate > 0 && data.heygenRate < 50 ? data.heygenRate : 2.95;
          const h1080Rate = typeof data?.heygen1080pRate === 'number' && data.heygen1080pRate > 0 && data.heygen1080pRate < 100 ? data.heygen1080pRate : 7.63;
          const h2kRate = typeof data?.heygen2kRate === 'number' && data.heygen2kRate > 0 && data.heygen2kRate < 150 ? data.heygen2kRate : 13.35;
          const vRate = typeof data?.v4CharRate === 'number' && data.v4CharRate > 0 && data.v4CharRate < 100 ? data.v4CharRate : 7.2;
          setPricingSettings({
            heygenRate: hRate,
            heygen1080pRate: h1080Rate,
            heygen2kRate: h2kRate,
            v4CharRate: vRate,
          });
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'settings/pricing');
      }
    );
    return () => unsubscribe();
  }, []);

  const displayResolution = resolution === '2k' ? '2K' : resolution;
  const activeHeygenRate =
    resolution === '2k'
      ? pricingSettings.heygen2kRate || 13.35
      : resolution === '1080p'
      ? pricingSettings.heygen1080pRate || 7.63
      : pricingSettings.heygenRate || 2.95;
  // 768p Standard is strictly 5..15s; 1080p & 2K Avatar 6 Turbo bill actual audio length (1..180s)
  const billableSeconds = isTurboMode
    ? Math.max(1, Math.min(180, Math.round(audioDuration || 12)))
    : Math.max(5, Math.min(15, Math.round(audioDuration || 12)));
  const estimatedCreditCost = roundCredits(billableSeconds * activeHeygenRate);

  // Send & Generate Request (Strictly Zero-Bypass: Custom Verified Photo + Face Matching MUST pass BEFORE video generation or credit hold!)
  const handleSend = async () => {
    if (isSendingRef.current || isGenerating || isVerifyingFace) return;

    if (!currentUser) {
      setIsAuthModalOpen(true);
      return;
    }

    if (effectiveTierRank < 1 && resolution !== '768p') {
      setErrorMessage('Presenter Video 1080p / 2K requires an Access Pass. Free Tier users can generate 768p videos using credits.');
      onOpenAccessPass?.();
      return;
    }

    if (resolution === '1080p' && effectiveTierRank < 2) {
      setErrorMessage('1080p Full HD Presenter Video requires a 3 Months+ Access Pass.');
      onOpenAccessPass?.();
      return;
    }

    if (resolution === '2k' && effectiveTierRank < 3) {
      setErrorMessage('2K Ultra HD Presenter Video is a VIP tool included in the 6 Months VIP Access Pass.');
      onOpenAccessPass?.();
      return;
    }

    if (!isConfigured) {
      setIsApiModalOpen(true);
      return;
    }

    // 0A. STRICTLY BLOCK SAMPLE PRESET IMAGES OR MISSING IMAGE
    if (!attachedImage || isBuiltInSampleImage(attachedImage)) {
      setErrorMessage(
        'স্যাম্পল ছবি দিয়ে ভিডিও তৈরি করা যাবে না। অনুগ্রহ করে Add Image থেকে আপনার নিজের ভেরিফাইড ছবি আপলোড করুন।'
      );
      openImageSettingsModal(SAMPLE_IMAGE_NOTICE);
      return;
    }

    // 0B. AVATAR 6 TURBO (1080p / 2K) REQUIRES AUDIO TRACK
    if (isTurboMode && !attachedAudio) {
      setErrorMessage(
        '1080p / 2K ভিডিও তৈরি করতে অডিও যুক্ত করা আবশ্যক। "+" বাটন থেকে অডিও আপলোড করুন বা মাইক দিয়ে রেকর্ড করুন।'
      );
      return;
    }

    isSendingRef.current = true;
    setErrorMessage(null);
    setInfoNotice(null);

    const requiredCredits = roundCredits(estimatedCreditCost);
    const billDuration = billableSeconds;

    const maxAllowedScenes = isTurboMode
      ? 1
      : sceneMode === 'multi_scene'
      ? getMaxScenesForAudioDuration(billDuration)
      : 1;

    const cleanCustomList = (
      attachedReferenceImages && attachedReferenceImages.length > 0
        ? attachedReferenceImages
        : [attachedImage]
    ).filter((img): img is string => Boolean(img) && !isBuiltInSampleImage(img));

    const effectiveImageUrls = isTurboMode
      ? [cleanCustomList[0] || attachedImage]
      : cleanCustomList.slice(0, maxAllowedScenes);

    if (effectiveImageUrls.length === 0 || effectiveImageUrls.some((img) => isBuiltInSampleImage(img))) {
      isSendingRef.current = false;
      setErrorMessage(
        'স্যাম্পল ছবি দিয়ে ভিডিও তৈরি করা যাবে না। অনুগ্রহ করে আপনার নিজের ভেরিফাইড ছবি আপলোড করুন।'
      );
      openImageSettingsModal(SAMPLE_IMAGE_NOTICE);
      return;
    }

    // 1. MANDATORY 1-TIME LIVE FACE VERIFICATION CHECK (Required before ANY video generation can start!)
    let activeVerifiedFace = verifiedFace;
    if (!activeVerifiedFace?.isVerified || !activeVerifiedFace?.faceDataUrl) {
      try {
        activeVerifiedFace = await getUserVerifiedFace(currentUser.id);
        if (activeVerifiedFace) {
          setVerifiedFace(activeVerifiedFace);
        }
      } catch {
        activeVerifiedFace = null;
      }
    }

    if (!activeVerifiedFace?.isVerified || !activeVerifiedFace?.faceDataUrl) {
      isSendingRef.current = false;
      setIsVerifyingFace(false);
      setIsGenerating(false);
      setIsBiometricModalOpen(true);
      setErrorMessage(
        '1-time Live Face Verification is required before generating videos. Complete face verification first.'
      );
      return;
    }

    // 2. ZERO-COST CERTIFICATE CHECK FOR CLOUD-VERIFIED IMGBB PHOTOS,
    //    OR FAIL-CLOSED FALLBACK FOR UNCERTIFIED PHOTOS
    const allCandidateImages = Array.from(
      new Set(
        effectiveImageUrls.filter(
          (img): img is string => typeof img === 'string' && img.trim().length > 0
        )
      )
    );

    const [idToken, faceRefHash] = await Promise.all([
      getFirebaseIdToken().catch(() => null),
      computeSha256HexPrefix(activeVerifiedFace.faceDataUrl),
    ]);

    const allCertifiedCloudImages =
      Boolean(idToken) &&
      allCandidateImages.length > 0 &&
      allCandidateImages.every(
        (imgUrl) =>
          imgUrl.startsWith('https://') &&
          typeof verifiedAvatarCerts[imgUrl] === 'string' &&
          verifiedAvatarCerts[imgUrl].length > 20
      );

    let biometricProofToken: string | undefined;
    let avatarCertificates: Array<{ url: string; token: string }> | undefined;

    if (allCertifiedCloudImages) {
      // Skip repeat Vision API calls — photos were already verified once on upload & stored in ImgBB
      avatarCertificates = allCandidateImages.map((url) => ({
        url,
        token: verifiedAvatarCerts[url],
      }));
    } else if (allCandidateImages.length > 0) {
      setIsVerifyingFace(true);
      setVerifyingFaceMessage(
        allCandidateImages.length > 1
          ? `Verifying Your Face Identity (${allCandidateImages.length} photos)...`
          : 'Verifying Your Face Identity...'
      );

      let verifyResult;
      try {
        verifyResult = await verifyFacesWithServer(
          getVerifiedFaceReferenceUrls(activeVerifiedFace),
          allCandidateImages
        );
      } finally {
        setIsVerifyingFace(false);
      }

      if (!verifyResult.verified || !verifyResult.biometricProofToken) {
        isSendingRef.current = false;
        setIsGenerating(false);
        setErrorMessage(
          verifyResult.reason ||
            'Biometric Mismatch: Uploaded photo does not match your verified face.'
        );
        return;
      }

      biometricProofToken = verifyResult.biometricProofToken;
    }

    // 3. Upfront atomic balance check & credit deduction ONLY AFTER biometric verification & face matching succeed!
    let creditHold: UpfrontCreditHold | null = null;
    if (currentUser?.id && requiredCredits > 0) {
      creditHold = await holdUserCreditsUpfront(currentUser.id, requiredCredits);
      if (!creditHold.charged) {
        isSendingRef.current = false;
        setIsGenerating(false);
        if (creditHold.reason === 'insufficient_credits') {
          const liveBal = creditHold.previousBalance ?? userCredit;
          setErrorMessage(
            `Insufficient credits. Generating this video requires ${requiredCredits.toFixed(2)} credits. Current balance: ${liveBal.toFixed(2)} credits.`
          );
          window.dispatchEvent(new CustomEvent('open-credits-modal'));
        } else {
          setErrorMessage(GENERIC_USER_ERROR);
        }
        return;
      }
    }

    // 4. ONLY NOW enter video generation state (after 100% biometric verification + face match + credit hold!)
    setIsGenerating(true);
    setCurrentProgress(14);
    setCurrentStatus(isTurboMode ? 'Initializing HD Video Engine...' : 'Polishing details');

    let progressVal = 14;
    const progressInterval = setInterval(() => {
      progressVal += Math.random() * 3.5 + 1.2;
      if (progressVal > 94) progressVal = 94;
      setCurrentProgress(Math.round(progressVal));

      if (progressVal > 65) {
        setCurrentStatus('Polishing details');
      } else if (progressVal > 40) {
        setCurrentStatus(
          isTurboMode
            ? `PlayVear ${displayResolution} Acting & Lip-Sync...`
            : 'Lip-sync & Studio Scene Generation...'
        );
      } else if (progressVal > 20) {
        setCurrentStatus('Video Frame Encoding...');
      }
    }, 1100);

    try {
      // Ensure audio payload is converted to Base64 Data URI if it is a local blob URL
      let audioPayload = attachedAudio;
      if (attachedAudio && attachedAudio.startsWith('blob:')) {
        try {
          audioPayload = await blobUrlToDataUri(attachedAudio);
        } catch (convErr) {
          console.warn('Blob audio conversion fallback:', convErr);
        }
      }

      const trimmedPrompt = (inputPrompt || '').trim();
      const isDefaultPrompt =
        !trimmedPrompt ||
        trimmedPrompt === BASIC_SINGLE_IMAGE_PROMPT ||
        trimmedPrompt === BASIC_MULTI_SCENE_PROMPT ||
        trimmedPrompt === BASIC_TURBO_MOTION_PROMPT ||
        PRESET_PRESENTERS.some((p) => p.recommendedPrompt === trimmedPrompt);

      const finalPrompt = isDefaultPrompt
        ? getBasicDefaultPrompt(
            isTurboMode,
            !isTurboMode && sceneMode === 'multi_scene' && effectiveImageUrls.length > 1
          )
        : trimmedPrompt;

      // Reference Video is ONLY used in 768p Standard mode (Avatar 6 Turbo uses motion_prompt + audio)
      let videoPayload: string | null = null;
      if (!isTurboMode) {
        videoPayload = attachedVideo;
        if (attachedVideoFile) {
          if (attachedVideoFile.size > MAX_REFERENCE_VIDEO_BYTES) {
            throw new Error(`Reference video size limit is ${MAX_REFERENCE_VIDEO_MB} MB max.`);
          }
          setCurrentStatus('Uploading reference video...');
          const uploadedVideoUrl = await uploadReferenceVideoDirect(attachedVideoFile);
          if (attachedVideo && attachedVideo.startsWith('blob:')) {
            try {
              URL.revokeObjectURL(attachedVideo);
            } catch {}
          }
          setAttachedVideo(uploadedVideoUrl);
          setAttachedVideoFile(null);
          videoPayload = uploadedVideoUrl;
        } else if (videoPayload && videoPayload.startsWith('blob:')) {
          videoPayload = null;
        }
      }

      const reqHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (idToken) {
        reqHeaders['Authorization'] = `Bearer ${idToken}`;
      }

      const response = await fetch('/api/generate-video', {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify({
          prompt: finalPrompt,
          isCustomPrompt: !isDefaultPrompt && Boolean(trimmedPrompt),
          sceneMode: isTurboMode ? 'single_scene' : sceneMode,
          imageUrl: effectiveImageUrls[0],
          imageUrls: effectiveImageUrls,
          videoUrl: videoPayload,
          audioUrl: audioPayload,
          duration: billDuration,
          resolution,
          aspectRatio,
          biometricProofToken,
          avatarCertificates,
          faceRefHash: faceRefHash || undefined,
        }),
      });

      clearInterval(progressInterval);

      let result: any = null;
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        try {
          result = await response.json();
        } catch (e) {
          console.warn('JSON parsing error:', e);
        }
      } else {
        const textResp = await response.text();
        console.warn('Non-JSON response from /api/generate-video:', textResp.slice(0, 300));
      }

      if (!response.ok || !result) {
        if (response.status === 403 && result?.errorCode === 'ACCESS_PASS_REQUIRED') {
          onOpenAccessPass?.();
        }
        if (response.status === 403 && result?.error === 'BIOMETRIC_VERIFICATION_REQUIRED' && allCandidateImages.length > 0) {
          setVerifiedAvatarCerts((prev) => {
            const cleaned = { ...prev };
            for (const url of allCandidateImages) {
              delete cleaned[url];
            }
            return cleaned;
          });
        }
        const errorMsg =
          result?.message ||
          result?.error ||
          (response.status === 413
            ? 'Uploaded files are too large. Please use smaller files.'
            : `Server returned error (${response.status}).`);
        throw new Error(errorMsg);
      }

      const finalVideoUrl = result.videoUrl || result.data?.video?.url || result.data?.url;
      if (!finalVideoUrl) {
        throw new Error('Video generation completed without returning a playable video URL.');
      }

      // Commit upfront credit hold upon confirmed video generation
      creditHold?.commit();

      setCurrentProgress(100);
      setCurrentStatus('Video creation completed!');

      setCurrentVideoUrl(finalVideoUrl);
      void downloadVideoByUrl(finalVideoUrl);

      // Clean imageUrl so multi-megabyte base64 images don't overflow localStorage quota
      const safeImageUrl = attachedImage && !attachedImage.startsWith('data:') ? attachedImage : undefined;

      // Auto-save to Generated Videos History & localStorage
      const resLabel = resolution === '2k' ? '2K' : resolution;
      const modelLabel = `PlayVear AI Video (${resLabel})`;
      const apiUsdPerSec =
        resolution === '2k' ? 0.0875 : resolution === '1080p' ? 0.05 : 0.02;
      const newHistoryItem: GenerationHistoryItem = {
        id: 'vid_' + Date.now(),
        videoUrl: finalVideoUrl,
        prompt: finalPrompt || 'AI Presenter Video',
        imageUrl: safeImageUrl,
        audioName: attachedAudioName || 'Audio Voiceover',
        duration: billDuration,
        resolution: resLabel,
        model: modelLabel,
        costUsd: Number((billDuration * apiUsdPerSec).toFixed(2)),
        costBdt: Math.round(requiredCredits),
        createdAt: new Date().toISOString(),
      };

      setGeneratedVideos((prev) => {
        const updated = [newHistoryItem, ...prev.filter((v) => v.videoUrl !== finalVideoUrl)];
        try {
          const key = getStorageKey(currentUser);
          localStorage.setItem(key, JSON.stringify(updated));
        } catch (e) {
          console.warn('LocalStorage error:', e);
        }
        return updated;
      });

      // Save to generation history for admin panel
      if (currentUser?.id) {
        const apiCostPerSec =
          resolution === '2k' ? 10.68 : resolution === '1080p' ? 6.1 : 2.44;
        const cost = roundCredits(billDuration * apiCostPerSec);
        const charge = requiredCredits;
        const profit = roundCredits(charge - cost);

        saveGenerationHistory({
          id: 'video_' + Date.now(),
          type: 'video',
          model: modelLabel,
          userId: currentUser.id,
          userEmail: currentUser.email || '',
          duration: billDuration,
          cost,
          charge,
          profit,
          isPaid: true,
          status: 'completed'
        });
      }

      // Immediately cache and save video directly to device IndexedDB
      const videoTitle = `AI Presenter Video (${resLabel})`;

      saveVideoToDevice(
        {
          title: videoTitle,
          videoUrl: finalVideoUrl,
          thumbnailUrl: safeImageUrl,
          duration: billDuration,
          resolution: resLabel,
          model: modelLabel,
          prompt: finalPrompt || 'AI Presenter Video',
        },
        currentUser?.id || null
      ).catch((err) => console.warn('Failed to cache video to local device storage:', err));

      // After showing 'Generation Done' in the marked area, smoothly glide down to the video player
      setTimeout(() => {
        videoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (portraitVideoRef.current) {
          portraitVideoRef.current.load();
          portraitVideoRef.current.play().catch(() => {});
          setIsVideoPlaying(true);
        }
      }, 1200);
    } catch (err: any) {
      clearInterval(progressInterval);
      console.error('Generation error:', err);
      const refunded = creditHold?.charged
        ? await creditHold.refund('Avatar video API failed')
        : false;
      if (currentUser?.id) {
        const failedResLabel = resolution === '2k' ? '2K' : resolution;
        saveGenerationHistory({
          id: 'video_err_' + Date.now(),
          type: 'video',
          model: `PlayVear AI Video (${failedResLabel})`,
          userId: currentUser.id,
          userEmail: currentUser.email || '',
          duration: billDuration,
          cost: 0,
          charge: 0,
          profit: 0,
          isPaid: false,
          status: 'failed',
          errorMessage: err?.message || 'Avatar video generation failed (refunded)',
        }).catch(() => {});
      }
      const safeMsg = toUserError(err?.message, [
        /uploaded files are too large/i,
        /insufficient credits/i,
        /biometric/i,
        /face/i,
        /mismatch/i,
        /verification/i,
        /sample/i,
        /audio/i,
        /15\s*mb/i,
        /15\s*seconds/i,
      ]);
      setErrorMessage(
        refunded && safeMsg === GENERIC_USER_ERROR ? `${GENERIC_USER_ERROR} (Credits refunded)` : safeMsg
      );
    } finally {
      isSendingRef.current = false;
      setIsVerifyingFace(false);
      setIsGenerating(false);
    }
  };

  return (
    <div className="w-full flex-1 bg-transparent text-slate-100 flex flex-col font-sans">
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handlePhotoUpload}
        className="hidden"
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        onChange={handleVideoUpload}
        className="hidden"
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        onChange={handleAudioUpload}
        className="hidden"
      />

      {/* Hidden Audio Player for Preview */}
      {attachedAudio && (
        <audio
          key={attachedAudio}
          ref={audioPreviewRef}
          src={attachedAudio}
          preload="auto"
          onEnded={() => setIsAudioPreviewPlaying(false)}
          onError={() => setIsAudioPreviewPlaying(false)}
          className="hidden"
        />
      )}

      {/* VIEW CONDITIONAL: GALLERY SCREEN OR MAIN STUDIO */}
      {currentView === 'gallery' ? (
        <GeneratedVideosScreen
          videos={generatedVideos}
          currentUser={currentUser}
          onOpenSignIn={() => setIsAuthModalOpen(true)}
          onBackToStudio={() => setCurrentView('studio')}
          onPlayInStudio={handlePlayInStudio}
          onDeleteVideo={handleDeleteVideo}
          onClearAllVideos={handleClearAllVideos}
        />
      ) : (
      <main className="w-full max-w-2xl mx-auto px-3 sm:px-4 flex flex-col items-center">
        {/* FIRST SCREEN VIEWPORT SECTION: DOCKS CHATGPT INPUT BOX AT SCREEN BOTTOM ON MOBILE */}
        <section className="w-full min-h-[calc(100dvh-8.5rem)] sm:min-h-[calc(100dvh-9rem)] flex flex-col justify-between pb-2 pt-1">
          {/* TOP / CENTER: HERO & STATUS DISPLAY */}
          <div className="flex-1 flex flex-col items-center justify-center w-full my-auto">
            {/* If Info Notice occurred (e.g. Auto-upgraded to 1080p for long audio) */}
            {infoNotice && !errorMessage && (
              <div className="w-full mb-3 rounded-xl border border-cyan-500/40 bg-cyan-950/35 p-2.5 text-xs text-cyan-200 flex items-center justify-between gap-2 animate-in fade-in">
                <span>{infoNotice}</span>
                <button
                  type="button"
                  onClick={() => setInfoNotice(null)}
                  className="text-cyan-300 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* If Error occurred */}
            {errorMessage && (
              <div className="w-full mb-3 rounded-xl border border-rose-500/40 bg-rose-950/40 p-2.5 text-xs text-rose-300 flex items-center gap-2 animate-in fade-in">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* MARKED HERO & STATUS AREA (ABOVE CHATGPT INPUT BOX) */}
            <div className="w-full flex flex-col items-center justify-center py-4 text-center">
          {isVerifyingFace ? (
            /* 0. DEDICATED BIOMETRIC FACE VERIFICATION CHECK (NEVER SHOWS "GENERATING VIDEO" BEFORE FACE MATCHES!) */
            <div className="w-full flex flex-col items-center justify-center space-y-3 py-4 animate-in fade-in duration-200">
              <div className="relative h-14 w-14 rounded-full bg-cyan-950/90 border-2 border-cyan-400 flex items-center justify-center text-cyan-300 shadow-[0_0_28px_rgba(0,240,255,0.4)]">
                <Shield className="h-7 w-7 text-cyan-300 animate-pulse" />
                <Loader2 className="absolute -bottom-1 -right-1 h-5 w-5 text-fuchsia-400 animate-spin bg-[#070b14] rounded-full p-0.5 border border-fuchsia-400/60" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-cyan-300 tracking-wide">
                  {verifyingFaceMessage}
                </p>
                <p className="text-xs text-neutral-400 max-w-xs">
                  Matching uploaded photo against your verified live identity before starting video generation...
                </p>
              </div>
            </div>
          ) : isGenerating ? (
            /* 1. STATUS DURING GENERATION: RICH STATUS, ANIMATED DOT MATRIX (80% CYAN, 20% MAGENTA) & PROGRESS */
            <div className="w-full flex flex-col items-center justify-center space-y-3.5 animate-in fade-in duration-300">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#07131e] border border-cyan-400/60 text-cyan-300 text-xs font-medium shadow-[0_0_20px_rgba(0,240,255,0.3)]">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-fuchsia-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-fuchsia-500 shadow-[0_0_6px_#ff007f]" />
                  </span>
                  <span>{currentStatus}</span>
                </div>
                <p className="text-xs text-neutral-400 font-mono">
                  Generating <span className="text-cyan-400 font-semibold">{billableSeconds}s ({displayResolution})</span> AI presenter video...
                </p>
              </div>

              {/* Glowing Dot Matrix Visualizer: 80% Neon Cyan, 20% Neon Magenta */}
              <div className="relative w-48 h-28 flex items-center justify-center bg-black/90 rounded-none border border-cyan-500/40 p-2.5 shadow-[0_0_30px_rgba(0,240,255,0.25)]">
                <div className="grid grid-cols-11 gap-1.5">
                  {Array.from({ length: 66 }).map((_, i) => {
                    const isActive = (i + Math.floor(currentProgress / 2)) % 6 === 0;
                    // Exactly 20% Neon Magenta, 80% Neon Cyan
                    const isMagenta = i % 5 === 0;
                    const neonColor = isMagenta ? '#ff007f' : '#00f0ff';
                    const glowShadow = isMagenta ? '0 0 10px #ff007f' : '0 0 10px #00f0ff';
                    const idleColor = isMagenta ? '#280c20' : '#0d1f2d';

                    return (
                      <div
                        key={i}
                        className="w-1.5 h-1.5 transition-all duration-700"
                        style={{
                          backgroundColor: isActive ? neonColor : idleColor,
                          boxShadow: isActive ? glowShadow : 'none',
                        }}
                      />
                    );
                  })}
                </div>

                {/* Progress Percentage Badge */}
                <div className="absolute bottom-1.5 right-1.5 bg-[#07131e]/95 text-cyan-300 font-mono text-[11px] px-2 py-0.5 rounded-none border border-cyan-400/50 backdrop-blur-sm shadow-[0_0_10px_rgba(0,240,255,0.25)]">
                  {currentProgress}%
                </div>
              </div>

              {/* Animated Progress Bar: 80% Cyan with Magenta punch tip */}
              <div className="w-56 h-1.5 bg-neutral-900 rounded-full overflow-hidden border border-cyan-500/30">
                <div
                  className="h-full bg-gradient-to-r from-cyan-500 via-cyan-400 to-fuchsia-500 shadow-[0_0_12px_rgba(0,240,255,0.5)] transition-all duration-300"
                  style={{ width: `${currentProgress}%` }}
                />
              </div>
            </div>
           ) : currentVideoUrl ? (
            /* 2. GENERATION COMPLETE: 'Generation Done' MESSAGE & DOWNLOAD BUTTON */
            <div className="w-full flex flex-col items-center justify-center space-y-2.5 py-2 animate-in fade-in zoom-in-95 duration-300">
              <div className="h-11 w-11 rounded-full bg-gradient-to-br from-cyan-950/90 to-fuchsia-950/80 border border-cyan-400 flex items-center justify-center text-cyan-400 shadow-[0_0_25px_rgba(0,240,255,0.4)]">
                <PlayvearIcon className="h-5 w-5" />
              </div>
              <div className="space-y-0.5">
                <h2 className="text-base font-bold text-white flex items-center justify-center gap-1.5">
                  <span className="text-cyan-400 text-lg font-bold">✓</span> Generation Done <span className="text-fuchsia-400 text-xs font-semibold px-2 py-0.5 rounded-full bg-fuchsia-950/60 border border-fuchsia-500/40">Done</span>
                </h2>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleDownloadVideo}
                  disabled={isDownloading}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-gradient-to-r from-cyan-400 to-cyan-500 hover:from-cyan-300 hover:to-cyan-400 text-black text-xs font-bold shadow-[0_0_20px_rgba(0,240,255,0.45)] transition-all hover:scale-105 active:scale-95 cursor-pointer disabled:opacity-60"
                >
                  {isDownloading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-black" />
                      <span>Downloading...</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5 text-black" />
                      <span>Download Video</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCurrentVideoUrl(null);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-fuchsia-950/40 hover:bg-fuchsia-950/80 border border-fuchsia-500/40 text-fuchsia-300 text-xs font-medium transition-colors cursor-pointer shadow-[0_0_10px_rgba(255,0,128,0.2)]"
                  title="Create New Video"
                >
                  <RotateCcw className="h-3 w-3 text-fuchsia-400" />
                  <span>New Video</span>
                </button>
              </div>
            </div>
          ) : (
            /* 3. DEFAULT IDLE STATE: PLAYVEAR LAB STUDIO WELCOME */
            <div className="w-full flex flex-col items-center justify-center py-2 text-center space-y-2">
              <div className="relative h-10 w-10 sm:h-12 sm:w-12 rounded-full bg-gradient-to-br from-cyan-950/80 via-black to-fuchsia-950/50 border border-cyan-400/60 flex items-center justify-center shadow-[0_0_20px_rgba(0,240,255,0.25)]">
                <PlayvearIcon className="h-5 w-5 sm:h-6 sm:w-6" />
                <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-fuchsia-500 shadow-[0_0_8px_#ff007f] animate-pulse" />
              </div>

              {/* Creator Biometric Identity Status Pill */}
              <div className="flex items-center justify-center pt-0.5">
                {verifiedFace?.isVerified ? null : (
                  <button
                    type="button"
                    onClick={() => {
                      if (!currentUser) {
                        setIsAuthModalOpen(true);
                        return;
                      }
                      setIsBiometricModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-fuchsia-950/70 hover:bg-fuchsia-900/90 border border-fuchsia-500/50 text-fuchsia-300 text-[11px] font-medium shadow-[0_0_15px_rgba(255,0,128,0.25)] transition-all hover:scale-105 cursor-pointer"
                    title="Complete 1-time Live Camera Identity Verification to unlock custom avatar generation"
                  >
                    <Shield className="h-3.5 w-3.5 text-fuchsia-400" />
                    <span>Verify Face (1-Time)</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* CHATGPT-STYLE INPUT TEXT BOX (CARD - DOCKED AT SCREEN BOTTOM) */}
      <div className="w-full rounded-2xl sm:rounded-3xl bg-[#0f121a] border border-cyan-500/40 p-2.5 sm:p-3 shadow-[0_0_20px_rgba(0,240,255,0.12)] space-y-1.5 shrink-0 focus-within:border-cyan-400 focus-within:shadow-[0_0_25px_rgba(0,240,255,0.2)] transition-all">
          {/* Top Media Row: Photo, Video, Audio & Mic Recorder in ONE SINGLE ROW */}
          <div className="flex items-center justify-between gap-2 border-b border-cyan-950/60 pb-1.5">
            {/* Left: Attached Media Chips (Photo, Video, Audio) side by side */}
            <div className="flex items-center gap-2 overflow-x-auto scrollbar-none py-0.5 max-w-[calc(100%-2.75rem)]">
              {/* Attached Photo Thumbnail (Compact 36px) OR Add Photo Quick Trigger */}
              {attachedImage && !isBuiltInSampleImage(attachedImage) ? (
                <div
                  onClick={() => openImageSettingsModal(null)}
                  className="relative group rounded-lg overflow-hidden border border-cyan-500/60 h-9 w-9 bg-neutral-900 shrink-0 shadow-[0_0_10px_rgba(0,240,255,0.25)] cursor-pointer"
                  title="Click to change photo, resolution, or category"
                >
                  <img
                    src={attachedImage}
                    alt="Thumbnail"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                  />
                  {!isTurboMode && sceneMode === 'multi_scene' && attachedReferenceImages.length > 1 && (
                    <span className="absolute bottom-0 inset-x-0 bg-black/85 text-[8px] font-mono tabular-nums text-cyan-300 text-center leading-tight py-0.5 border-t border-cyan-500/40 pointer-events-none">
                      {attachedReferenceImages.length} Scenes
                    </span>
                  )}
                  {/* Close (X) button */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setAttachedImage(null);
                      setAttachedImageName('');
                      setAttachedReferenceImages([]);
                    }}
                    className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-fuchsia-600 hover:bg-fuchsia-500 text-white flex items-center justify-center transition-all shadow-[0_0_8px_#ff007f] cursor-pointer z-10"
                    title="Remove photo"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => openImageSettingsModal(null)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-950/60 hover:bg-cyan-900/70 border border-dashed border-cyan-400/60 text-[11px] font-semibold text-cyan-300 hover:text-white transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                  title="Upload your photo & select model"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                  <span>Add Photo</span>
                </button>
              )}

              {/* Attached Video Chip (Hidden automatically in 1080p / 2K Avatar 6 Turbo mode, preserved for 768p) */}
              {!isTurboMode && attachedVideo && (
                <div className="flex items-center gap-1.5 bg-cyan-950/90 px-2.5 py-1 rounded-full border border-cyan-400/60 text-[11px] text-cyan-300 shadow-[0_0_12px_rgba(0,240,255,0.25)] shrink-0">
                  <Film className="h-3 w-3 text-cyan-400 shrink-0" />
                  <span className="font-mono truncate max-w-[100px] sm:max-w-[150px]">
                    {attachedVideoName || 'Reference Video'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsVideoHelpOpen(true)}
                    className="text-cyan-400 hover:text-white transition-colors cursor-pointer"
                    title="View video guidelines"
                  >
                    <HelpCircle className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (attachedVideo && attachedVideo.startsWith('blob:')) {
                        try {
                          URL.revokeObjectURL(attachedVideo);
                        } catch {}
                      }
                      setAttachedVideo(null);
                      setAttachedVideoFile(null);
                      setAttachedVideoName('');
                    }}
                    className="text-neutral-400 hover:text-fuchsia-400 ml-0.5 transition-colors cursor-pointer"
                    title="Remove video"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}

              {/* Attached Audio Preview Chip */}
              {attachedAudio && (
                <div className="flex items-center gap-1.5 bg-cyan-950/80 px-2.5 py-1 rounded-full border border-cyan-400/60 text-[11px] text-cyan-300 shadow-[0_0_12px_rgba(0,240,255,0.25)] shrink-0">
                  <button
                    type="button"
                    onClick={toggleAudioPreview}
                    className="hover:text-white transition-colors cursor-pointer"
                    title={isAudioPreviewPlaying ? 'Stop voice' : `Listen to ${audioDuration}s voice preview`}
                  >
                    {isAudioPreviewPlaying ? (
                      <Pause className="h-3 w-3 text-cyan-400" />
                    ) : (
                      <Play className="h-3 w-3 text-cyan-400 ml-0.5" />
                    )}
                  </button>
                  <span className="font-mono truncate max-w-[110px] sm:max-w-[160px]">
                    {attachedAudioName || 'Voiceover Audio'}
                  </span>
                  <span className="text-[9px] px-1 py-0.2 rounded bg-cyan-900/80 border border-cyan-400/40 font-mono tabular-nums text-cyan-300">
                    {audioDuration}s
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachedAudio(null);
                      setAttachedAudioName('');
                      setIsCustomAudio(false);
                      if (audioPreviewRef.current) {
                        audioPreviewRef.current.pause();
                        setIsAudioPreviewPlaying(false);
                      }
                    }}
                    className="text-neutral-400 hover:text-fuchsia-400 ml-0.5 transition-colors cursor-pointer"
                    title="Remove audio"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>

            {/* Voice Recorder Mic Button (Top-Right on the same row) */}
            <button
              type="button"
              onClick={isRecording ? stopLiveRecording : startLiveRecording}
              className={`h-9 w-9 rounded-full flex items-center justify-center transition-all cursor-pointer shrink-0 ${
                isRecording
                  ? 'bg-fuchsia-600 text-white animate-pulse shadow-[0_0_22px_rgba(255,0,128,0.7)] border border-fuchsia-400'
                  : 'text-cyan-400 hover:text-white bg-cyan-950/60 hover:bg-cyan-900/80 border border-cyan-500/40 hover:border-cyan-400 shadow-[0_0_12px_rgba(0,240,255,0.2)]'
              }`}
              title={isRecording ? 'Stop Recording' : 'Record Voice'}
            >
              {isRecording ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-4.5 w-4.5" />}
            </button>
          </div>

          {/* Aspect Ratio Row above Prompt Box */}
          <div className="flex items-center justify-end gap-2 px-1 pt-1.5 pb-1 text-[11px] text-stone-400 border-t border-cyan-950/40 mt-1">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] text-cyan-300/80 tracking-wide hidden sm:inline">
                Aspect: <span className="text-cyan-400 font-bold">{aspectRatio === 'auto' ? 'Auto' : aspectRatio}</span>
              </span>
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as any)}
                aria-label="Video Aspect Ratio"
                className="bg-[#080d16] text-cyan-300 border border-cyan-500/40 hover:border-cyan-400 rounded px-2 py-1 text-[10px] font-mono focus:outline-none cursor-pointer shadow-sm transition-colors"
              >
                <option value="auto">Auto (Detect)</option>
                <option value="9:16">9:16 (Portrait / Reel)</option>
                <option value="16:9">16:9 (Landscape)</option>
                <option value="1:1">1:1 (Square)</option>
              </select>
            </div>
          </div>

          <textarea
            ref={textareaRef}
            rows={4}
            value={inputPrompt}
            onChange={(e) => setInputPrompt(e.target.value)}
            placeholder="Describe natural expressions, camera style, or acting direction..."
            className="w-full min-h-[80px] sm:min-h-[96px] bg-transparent text-sm sm:text-base text-slate-100 placeholder-slate-500 focus:outline-none resize-none font-sans leading-relaxed pt-1"
          />

          {/* Prompt Stats & Estimated Cost Bar */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums select-none tracking-wider uppercase text-[8px] sm:text-[9px] px-1 pb-1">
            <span className="text-cyan-300/90 font-medium">
              Est. Video: ~{billableSeconds}s · {displayResolution}
            </span>
            <span className="text-fuchsia-500/60 font-bold">|</span>
            <span className="text-cyan-400/90 font-medium">
              Estimated Cost: {estimatedCreditCost.toFixed(2)} Credits
            </span>
          </div>

          {/* Bottom Action Row: (+) Attach + Model/Category summary trigger on Left, Send Button on Right */}
          <div className="flex items-center justify-between pt-1">
            <div className="relative flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setIsMenuOpen(!isMenuOpen)}
                className={`h-9 w-9 rounded-full bg-[#161c28] hover:bg-[#1e2538] text-cyan-300 border border-cyan-500/40 hover:border-cyan-400 flex items-center justify-center transition-all shadow-[0_0_12px_rgba(0,240,255,0.15)] cursor-pointer shrink-0 ${
                  isMenuOpen ? 'rotate-45 border-cyan-400 text-white' : ''
                }`}
                title="Add Media"
              >
                <Plus className="h-5 w-5 transition-transform duration-200" />
              </button>

              {/* Popover Menu: Add Image & Settings, Add Video (768p only), Add Audio */}
              {isMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setIsMenuOpen(false)}
                  />

                  <div className="absolute bottom-11 left-0 z-50 w-52 bg-[#0a0d14] border border-cyan-500/50 rounded-xl p-1.5 shadow-[0_0_25px_rgba(0,240,255,0.3)] space-y-1 animate-in fade-in zoom-in-95">
                    <button
                      type="button"
                      onClick={() => {
                        openImageSettingsModal(null);
                        setIsMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-cyan-950/70 text-slate-200 hover:text-cyan-300 text-xs font-semibold text-left transition-colors cursor-pointer group"
                    >
                      <ImageIcon className="h-4 w-4 text-cyan-400 shrink-0 group-hover:scale-110 transition-transform" />
                      <span>Add Image &amp; Model</span>
                    </button>

                    {/* Add Video Option (Only available in 768p Standard mode) */}
                    {!isTurboMode && (
                      <div className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-cyan-950/70 text-slate-200 hover:text-cyan-300 text-xs font-semibold transition-colors cursor-pointer group">
                        <button
                          type="button"
                          onClick={() => {
                            videoInputRef.current?.click();
                            setIsMenuOpen(false);
                          }}
                          className="flex-1 flex items-center gap-2.5 text-left whitespace-nowrap"
                        >
                          <Film className="h-4 w-4 text-cyan-400 shrink-0" />
                          <span>Add Video (Optional)</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setIsVideoHelpOpen(true);
                            setIsMenuOpen(false);
                          }}
                          className="h-5 w-5 rounded-full bg-cyan-950 border border-cyan-400/60 text-cyan-300 hover:bg-cyan-900 hover:text-white flex items-center justify-center transition-all cursor-pointer shrink-0 ml-1"
                          title="View video guidelines (?)"
                        >
                          <HelpCircle className="h-3 w-3" />
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        audioInputRef.current?.click();
                        setIsMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-cyan-950/70 text-slate-200 hover:text-cyan-300 text-xs font-semibold text-left transition-colors cursor-pointer"
                    >
                      <Volume2 className="h-4 w-4 text-cyan-400 shrink-0" />
                      <span>Add Audio</span>
                    </button>
                  </div>
                </>
              )}

              {/* Quiet clickable summary opening Image & Model Settings Modal */}
              <button
                type="button"
                onClick={() => openImageSettingsModal(null)}
                disabled={isGenerating}
                className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300 hover:text-cyan-300 transition-colors cursor-pointer truncate max-w-[200px] sm:max-w-[280px] disabled:opacity-50"
                title="Change resolution, model, or photo"
              >
                <Settings2 className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                <span className="truncate">
                  {displayResolution} · {isTurboMode ? 'Pro Mode' : sceneMode === 'multi_scene' ? 'Multi-Scene' : 'Single Scene'}
                </span>
              </button>
            </div>

            {/* Right: Send / Generate Button */}
            <div className="flex flex-col items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleSend}
                disabled={isGenerating || isVerifyingFace}
                className={`h-9 w-9 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                  isGenerating || isVerifyingFace
                    ? 'bg-cyan-800/50 cursor-not-allowed text-black/50 border border-cyan-500/30'
                    : 'bg-gradient-to-r from-cyan-400 to-cyan-500 hover:from-cyan-300 hover:to-cyan-400 text-black font-bold shadow-[0_0_22px_rgba(0,240,255,0.55)] active:scale-95'
                }`}
                title={isVerifyingFace ? 'Verifying face identity...' : 'Generate video'}
              >
                {isVerifyingFace ? (
                  <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
                ) : isGenerating ? (
                  <Square className="h-4 w-4 fill-black text-black" />
                ) : (
                  <ArrowUp className="h-5 w-5 stroke-[2.8]" />
                )}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 3. EXACT 200 PIXEL SPACE (WITH SLEEK CYBER-GLOW DIVIDER) */}
      <div
        className="w-full shrink-0 flex items-center justify-center pointer-events-none"
        style={{ height: '200px' }}
        aria-hidden="true"
      >
        <div className="w-48 h-0.5 bg-gradient-to-r from-transparent via-cyan-400 via-fuchsia-500 to-transparent shadow-[0_0_12px_rgba(0,240,255,0.4)]" />
      </div>

        {/* 4. 9:16 PORTRAIT VIDEO PLAYER (PLACED BELOW 200PX SPACE AT THE BOTTOM) */}
        <div
          ref={videoSectionRef}
          className="w-full flex flex-col items-center justify-center pb-24"
        >
          {/* YOUR PHOTO + VISUAL SAMPLE GALLERY (Samples cannot be used to generate videos) */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 w-full max-w-[340px] sm:max-w-[380px] mx-auto">
            {/* 1. "ADD IMAGE" SLOT: USER'S OWN CUSTOM PHOTO */}
            {recentCustomImage && !isBuiltInSampleImage(recentCustomImage) ? (
              <div
                onClick={() => {
                  if (!attachedImage || isBuiltInSampleImage(attachedImage)) {
                    setAttachedImage(recentCustomImage);
                    setAttachedReferenceImages([recentCustomImage]);
                    setAttachedImageName('Custom Photo');
                  } else {
                    openImageSettingsModal(null);
                  }
                }}
                className={`relative group rounded-2xl overflow-hidden aspect-[3/4.2] flex flex-col transition-all duration-200 cursor-pointer ${
                  attachedImage && !isBuiltInSampleImage(attachedImage)
                    ? 'border-2 border-cyan-400 ring-2 ring-cyan-400/40 shadow-[0_0_24px_rgba(0,240,255,0.4)] scale-[1.02]'
                    : 'border border-cyan-900/40 bg-[#080d18] opacity-90 hover:opacity-100 hover:border-cyan-500/50 hover:shadow-[0_0_15px_rgba(0,240,255,0.2)]'
                }`}
                title="Change Image & Model Settings"
              >
                <img
                  src={recentCustomImage}
                  alt="Your uploaded portrait"
                  referrerPolicy="no-referrer"
                  className="w-full flex-1 object-cover object-top"
                />

                {attachedImage && !isBuiltInSampleImage(attachedImage) && (
                  <div className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full bg-cyan-400 text-black flex items-center justify-center shadow-[0_0_10px_rgba(0,240,255,0.8)] z-10">
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </div>
                )}

                <div className="w-full py-2 px-1.5 bg-[#070b14] border-t border-cyan-900/40 text-center shrink-0 z-10">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openImageSettingsModal(null);
                    }}
                    className="text-[11px] font-semibold text-cyan-300 hover:text-white tracking-wide transition-colors cursor-pointer"
                  >
                    Change Image
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => openImageSettingsModal(null)}
                className="relative group rounded-2xl overflow-hidden aspect-[3/4.2] flex flex-col items-center justify-center p-3 text-center transition-all duration-200 cursor-pointer border-2 border-dashed border-cyan-500/70 hover:border-cyan-400 bg-[#070b14]/85 hover:bg-[#0b1220] shadow-[0_0_18px_rgba(0,240,255,0.14)]"
                title="Upload your own photo"
              >
                <div className="flex flex-col items-center justify-center my-auto">
                  <div className="w-12 h-12 rounded-full bg-cyan-950/70 border border-cyan-500/40 text-cyan-300 flex items-center justify-center mb-2 shadow-[0_0_14px_rgba(0,240,255,0.2)] group-hover:scale-105 transition-transform">
                    <Upload className="h-5 w-5 text-cyan-400" />
                  </div>
                  <span className="text-xs sm:text-sm font-semibold text-white/95">
                    Add Image
                  </span>
                  <span className="text-[11px] text-cyan-400 font-medium mt-1.5 group-hover:underline">
                    Upload your photo
                  </span>
                </div>
              </button>
            )}

            {/* VISUAL SAMPLE REFERENCE CARDS (Non-generatable examples only) */}
            {PRESET_PRESENTERS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => openImageSettingsModal(SAMPLE_IMAGE_NOTICE)}
                title={`${preset.title} (Visual Sample Only — Upload your own photo)`}
                className="relative group rounded-2xl overflow-hidden aspect-[3/4.2] flex flex-col transition-all duration-200 cursor-pointer border border-slate-800/80 bg-[#080d18] opacity-80 hover:opacity-100 hover:border-cyan-500/45"
              >
                <img
                  src={preset.imagePath}
                  alt={`${preset.title} visual sample`}
                  referrerPolicy="no-referrer"
                  decoding="async"
                  className="w-full flex-1 object-cover object-top"
                />

                <div className="w-full py-2 px-1.5 bg-[#070b14] border-t border-slate-800/80 text-center shrink-0">
                  <span className="text-[10px] font-medium text-slate-300 tracking-wide truncate block">
                    Sample · {preset.title}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </main>
      )}

      {/* API Key Modal */}
      <ApiStatusModal
        isOpen={isApiModalOpen}
        onClose={() => setIsApiModalOpen(false)}
        isConfigured={isConfigured}
        keyPrefix={keyPrefix}
        onRefreshStatus={checkConfigStatus}
      />

      {/* Google Authentication Modal */}
      {isAuthModalOpen && (
        <AuthScreen
          isModal={true}
          onSignIn={handleSignIn}
          onCancel={() => setIsAuthModalOpen(false)}
        />
      )}

      {/* Video Reference Help & Guidelines Modal */}
      <VideoHelpModal
        isOpen={isVideoHelpOpen}
        onClose={() => setIsVideoHelpOpen(false)}
      />

      {/* Reference Modal (Resolution 768p / 1080p / 2K & Dynamic Photo Layout) */}
      <ReferenceAngleModal
        isOpen={isReferenceAngleModalOpen}
        onClose={() => {
          setIsReferenceAngleModalOpen(false);
          setModalInitialNotice(null);
        }}
        initialMode={sceneMode}
        audioDuration={audioDuration}
        resolution={resolution}
        onResolutionChange={handleResolutionChange}
        pricingSettings={pricingSettings}
        initialNotice={modalInitialNotice}
        userId={currentUser?.id || null}
        verifiedFace={verifiedFace}
        accessPassTierRank={effectiveTierRank}
        onRequireAccessPassUpgrade={() => {
          setIsReferenceAngleModalOpen(false);
          onOpenAccessPass?.();
        }}
        onRequireAuth={() => setIsAuthModalOpen(true)}
        onRequireBiometric={() => setIsBiometricModalOpen(true)}
        onApplyImages={handleApplyReferenceImages}
      />

      {/* Biometric Face & Liveness Verification Modal */}
      {currentUser && (
        <BiometricVerificationModal
          isOpen={isBiometricModalOpen}
          userId={currentUser.id}
          userEmail={currentUser.email}
          existingVerifiedFace={verifiedFace}
          onClose={() => setIsBiometricModalOpen(false)}
          onVerified={(data) => {
            setVerifiedFace(data);
            setErrorMessage(null);
          }}
          onCleared={() => {
            setVerifiedFace(null);
          }}
        />
      )}
    </div>
  );
}

