import React, { useState, useRef, useEffect, useMemo } from 'react';
import { onSnapshot, doc, getDocFromServer } from 'firebase/firestore';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import {
  auth,
  db,
  signOutFirebase,
  getFirebaseIdToken,
  subscribeUserClonedVoices,
  handleFirestoreError,
  OperationType,
  MAX_V2_DAILY_LIMIT,
  checkUserV2Limit,
  incrementUserV2Limit,
  holdUserCreditsUpfront,
  refundUserCredits,
  getPendingFalHolds,
  consumePendingFalHold,
  removePendingFalHold,
  roundCredits,
  UpfrontCreditHold,
  getPricingSettings,
  saveGenerationHistory,
  clearUserVerifiedFace,
  getUserVerifiedFace,
  VerifiedFaceData,
  CURRENT_VERIFIED_FACE_VERSION,
  VERIFIED_FACE_EVENT,
  getAccessPassStatus,
  syncUserToFirestore,
  CREDITS_SYNCED_EVENT,
  getAutoCaptionDailyFreeUsage,
  getAutoCaptionDayKey,
} from './lib/firebase';
import { getDeviceFingerprintId } from './utils/deviceId';
import { CharacterId, VoiceGenerationResponse, EngineMode, CHARACTERS } from './types';
import { Header } from './components/Header';
import { AudioPlayer } from './components/AudioPlayer';
import { HistoryModal } from './components/HistoryModal';
import { AdminPanelModal } from './components/AdminPanelModal';
import { VoiceCloningModal, ClonedVoiceItem } from './components/VoiceCloningModal';
import { GoogleAuthModal, GoogleUser } from './components/GoogleAuthModal';
import { CreditsModal } from './components/CreditsModal';
import { AccessPassModal } from './components/AccessPassModal';
import { convertNumbersAndDatesToBanglaWords } from './utils/banglaNumberDateConverter';
import {
  HistoryVoiceItem,
  HistoryVideoItem,
  MAX_VOICE_HISTORY_ITEMS,
  getAllVoicesFromDevice,
  saveVoiceToDevice,
  deleteVoiceFromDevice,
  clearAllVoicesFromDevice,
  getAllVideosFromDevice,
  deleteVideoFromDevice,
  clearAllVideosFromDevice,
} from './services/historyStorage';
import { Loader2, Zap, Plus } from 'lucide-react';
import { PlayvearIcon } from './components/PlayvearIcon';
import VideoGeneratorScreen from './video-generator/App';
import CharacterReplaceScreen from './character-replace/CharacterReplaceScreen';
import AutoCaptionScreen from './auto-caption/App';
import { RecentProjectsModal } from './auto-caption/components/RecentProjectsModal';
import {
  LoadedRecentProject,
  getRecentProjectsMeta,
  setRecentProjectsUserScope,
  RECENT_PROJECTS_UPDATED_EVENT,
} from './services/recentProjectsStorage';
import { setActiveUserStorageScope } from './services/userStorageScope';
import { generatePlayVearFileName } from './utils/fileNameHelper';
import {
  generateSrtContent,
  generateSrtFromWordTimestamps,
  parseSrtToWordTimestamps,
} from './utils/subtitleGenerator';
import { GENERIC_USER_ERROR } from './utils/userError';
import { handleBackStackPop, useBackButton } from './utils/backHandler';

export default function App() {
  // Main Tab Navigation: Step 1 (Voice Generator) vs Step 2 (Video Generator) vs Step 3 (Auto Caption) vs Character Replace
  const [activeMainTab, setActiveMainTab] = useState<'step1_voice' | 'step2_video' | 'step3_autocaption' | 'character_replace'>('step1_voice');

  const [selectedCharacter, setSelectedCharacter] = useState<CharacterId>('news_anchor');
  const [script, setScript] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioFormat, setAudioFormat] = useState<'mp3' | 'wav'>('mp3');
  const [audioDuration, setAudioDuration] = useState<number | undefined>(undefined);
  const audioBase64Ref = useRef<string | null>(null);
  const audioDataUriRef = useRef<string | null>(null);
  const generatedVoiceTimestampsRef = useRef<
    Array<{ id?: string; word: string; start: number; end: number }> | null
  >(null);
  const generatedVoiceScriptRef = useRef<string>('');
  const [step2AudioData, setStep2AudioData] = useState<{ audio: string; name: string; script?: string } | null>(null);
  const [pendingStep3Voice, setPendingStep3Voice] = useState<{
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
  } | null>(null);


  // Multi-Engine Selection:
  // - Model V2 (v2): Gemini TTS Built-in standard voices (free)
  // - Model V3 (v3): Reserved empty tab for future voice engine integration
  // - Model V4 (v4): Cartesia Paid Subscription & Dedicated Voice Cloning Engine (exclusive to paid key)
  const [engineMode, setEngineMode] = useState<EngineMode>('v2');
  const [cartesiaPaidApiKey, setCartesiaPaidApiKey] = useState<string>(() => {
    try {
      return localStorage.getItem('playvear_cartesia_paid_api_key') || '';
    } catch {
      return '';
    }
  });
  const [hasPaidKey, setHasPaidKey] = useState<boolean>(false);
  const [showCartesiaKeyModal, setShowCartesiaKeyModal] = useState<boolean>(false);

  // Model V4 Paid Cloned Voices state (Strictly populated from Paid key)
  const [clonedVoices, setClonedVoices] = useState<ClonedVoiceItem[]>([]);

  const [selectedClonedVoiceId, setSelectedClonedVoiceId] = useState<string | null>(null);

  // Dropdown open states for Step 1 character/voice selection
  const [isVoiceDropdownOpen, setIsVoiceDropdownOpen] = useState<boolean>(false);
  const [isCategoryDropdownOpen, setIsCategoryDropdownOpen] = useState<boolean>(false);

  // Voice cloning modal state (Active exclusively on Model V4)
  const [showVoiceCloneModal, setShowVoiceCloneModal] = useState<boolean>(false);

  // Google Authentication State
  const [googleUser, setGoogleUser] = useState<GoogleUser | null>(() => {
    try {
      const saved = localStorage.getItem('playvear_google_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [showGoogleAuthModal, setShowGoogleAuthModal] = useState<boolean>(false);
  const [isAuthReady, setIsAuthReady] = useState<boolean>(false);
  const authIntentRef = useRef<'voice_clone' | 'general' | null>(null);
  const [userCredit, setUserCredit] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('playvear_google_user');
      const parsed = saved ? JSON.parse(saved) : null;
      if (parsed?.uid) {
        const cached = localStorage.getItem(`playvear_cached_credits_${parsed.uid}`);
        if (cached !== null) {
          const val = parseFloat(cached);
          if (Number.isFinite(val) && val >= 0) return val;
        }
      }
    } catch {}
    return 0.00;
  });
  const [v2UsedToday, setV2UsedToday] = useState<number>(() => {
    try {
      const todayStr = new Date().toISOString().split('T')[0];
      return parseInt(localStorage.getItem(`playvear_v2_usage_${todayStr}`) || '0', 10) || 0;
    } catch {
      return 0;
    }
  });
  const [autoCaptionFreeUsed, setAutoCaptionFreeUsed] = useState<number>(() => {
    try {
      const todayKey = getAutoCaptionDayKey();
      return parseInt(localStorage.getItem(`playvear_ac_daily_used_${todayKey}`) || '0', 10) || 0;
    } catch {
      return 0;
    }
  });
  const [accessPassData, setAccessPassData] = useState<{
    accessPassPlan?: string;
    accessPassActivatedAt?: string;
    accessPassExpiresAt?: string;
  } | null>(null);
  const [showCreditsModal, setShowCreditsModal] = useState<boolean>(false);
  const [showAccessPassModal, setShowAccessPassModal] = useState<boolean>(false);
  const [isRecentProjectsOpen, setIsRecentProjectsOpen] = useState<boolean>(false);
  const [pendingRecentProject, setPendingRecentProject] = useState<LoadedRecentProject | null>(null);
  const [recentProjectsCount, setRecentProjectsCount] = useState<number>(() => getRecentProjectsMeta().length);
  const [verifiedFace, setVerifiedFace] = useState<VerifiedFaceData | null>(null);

  const accessPassStatus = useMemo(() => getAccessPassStatus(accessPassData), [accessPassData]);

  useEffect(() => {
    if (!googleUser?.uid) {
      setVerifiedFace(null);
      return;
    }
    getUserVerifiedFace(googleUser.uid).then((face) => {
      setVerifiedFace(face);
    });
    const onFaceChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ userId?: string; face?: VerifiedFaceData | null }>).detail;
      if (detail?.userId === googleUser.uid) {
        setVerifiedFace(detail.face ?? null);
      }
    };
    window.addEventListener(VERIFIED_FACE_EVENT, onFaceChanged);
    return () => window.removeEventListener(VERIFIED_FACE_EVENT, onFaceChanged);
  }, [googleUser?.uid]);

  // Persistent Firebase Authentication session observer (auto-enters Home unless signed out)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser: FirebaseUser | null) => {
      if (firebaseUser) {
        const persistedUser: GoogleUser = {
          name: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User',
          email: firebaseUser.email || '',
          avatar: firebaseUser.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(firebaseUser.displayName || 'User')}&background=00f3ff&color=090b0e&bold=true`,
          uid: firebaseUser.uid,
        };
        try {
          localStorage.setItem('playvear_google_user', JSON.stringify(persistedUser));
        } catch {}
        setGoogleUser(persistedUser);
        syncUserToFirestore(firebaseUser).catch(() => {});
      } else {
        setGoogleUser((prev) => {
          if (prev?.uid) {
            try {
              localStorage.removeItem(`playvear_cached_credits_${prev.uid}`);
            } catch {}
          }
          return null;
        });
        setClonedVoices([]);
        setSelectedClonedVoiceId(null);
        setAutoCaptionFreeUsed(0);
        try {
          localStorage.removeItem('playvear_google_user');
        } catch {}
      }
      setIsAuthReady(true);
    });

    return () => unsubscribe();
  }, []);

  const handleFullSignOut = async () => {
    const prevUid = googleUser?.uid;
    try {
      await signOutFirebase();
    } catch (err) {
      console.warn('Sign out error:', err);
    }
    setGoogleUser(null);
    setClonedVoices([]);
    setSelectedClonedVoiceId(null);
    setUserCredit(0.00);
    setV2UsedToday(0);
    setAutoCaptionFreeUsed(0);
    setAccessPassData(null);
    setShowGoogleAuthModal(false);
    setIsRecentProjectsOpen(false);
    setPendingRecentProject(null);
    try {
      if (prevUid) {
        localStorage.removeItem(`playvear_cached_credits_${prevUid}`);
      }
      localStorage.removeItem('playvear_google_user');
    } catch {}
  };

  // Real-time Firestore Credit & Quota Sync (Wait for Firebase Auth session hydration)
  useEffect(() => {
    if (!googleUser?.uid) {
      setUserCredit(0.00);
      setV2UsedToday(0);
      setAutoCaptionFreeUsed(0);
      setAccessPassData(null);
      return;
    }

    if (!isAuthReady || !auth.currentUser || auth.currentUser.uid !== googleUser.uid) {
      return;
    }

    const uid = googleUser.uid;
    const userRef = doc(db, 'users', uid);
    let isDisposed = false;
    let lastServerFetchAt = 0;

    const applyUserDocData = (data: Record<string, any>) => {
      if (isDisposed) return;
      if (typeof data.credits === 'number') {
        const rounded = roundCredits(data.credits);
        setUserCredit(rounded);
        try {
          localStorage.setItem(`playvear_cached_credits_${uid}`, String(rounded));
        } catch {}
      } else if (typeof data.credit === 'number') {
        // Fallback for old field name if any
        const rounded = roundCredits(data.credit);
        setUserCredit(rounded);
        try {
          localStorage.setItem(`playvear_cached_credits_${uid}`, String(rounded));
        } catch {}
      }
      const todayStr = new Date().toISOString().split('T')[0];
      const fsV2Count = Number(data.v2Usage?.[todayStr] || 0);
      setV2UsedToday(fsV2Count);
      try {
        localStorage.setItem(`playvear_v2_usage_${todayStr}`, String(fsV2Count));
      } catch {}
      const fsDailyAc = Number(data.autoCaptionDailyUsage?.[todayStr] || 0) || 0;
      setAutoCaptionFreeUsed((prev) => Math.max(prev, fsDailyAc));
      void getDeviceFingerprintId().then((devId) =>
        getAutoCaptionDailyFreeUsage(uid, devId).then((combinedUsed) => {
          if (!isDisposed) {
            setAutoCaptionFreeUsed((prev) => Math.max(prev, combinedUsed));
          }
        })
      ).catch(() => {});
      setAccessPassData({
        accessPassPlan: data.accessPassPlan,
        accessPassActivatedAt: data.accessPassActivatedAt,
        accessPassExpiresAt: data.accessPassExpiresAt,
      });
      // Automatically purge pre-reset legacy biometric face data from Firestore & localStorage
      if (data.verifiedFace) {
        if (data.verifiedFace.verificationVersion !== CURRENT_VERIFIED_FACE_VERSION) {
          clearUserVerifiedFace(uid).catch(() => {});
        }
      } else {
        try {
          const localKey = `playvear_verified_face_${uid}`;
          if (localStorage.getItem(localKey)) {
            localStorage.removeItem(localKey);
            window.dispatchEvent(
              new CustomEvent(VERIFIED_FACE_EVENT, {
                detail: { userId: uid, face: null },
              })
            );
          }
        } catch {}
      }
    };

    const refreshFromServer = (force = false) => {
      const now = Date.now();
      if (!force && now - lastServerFetchAt < 1500) return;
      lastServerFetchAt = now;
      getDocFromServer(userRef)
        .then((snap) => {
          if (!isDisposed && snap.exists()) {
            applyUserDocData(snap.data() as Record<string, any>);
          }
        })
        .catch(() => {});
    };

    // Fetch immediately from server so cached WebView state cannot show stale balance
    refreshFromServer(true);

    const unsubscribe = onSnapshot(
      userRef,
      (docSnap) => {
        if (docSnap.exists()) {
          applyUserDocData(docSnap.data() as Record<string, any>);
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `users/${uid}`);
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
        const rounded = roundCredits(detail.credits);
        setUserCredit(rounded);
        try {
          localStorage.setItem(`playvear_cached_credits_${uid}`, String(rounded));
        } catch {}
      }
    };

    // Periodically refresh Header balance directly from Firestore server while active
    const periodicRefreshTimer = window.setInterval(() => {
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
      window.clearInterval(periodicRefreshTimer);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('online', handleForceRefresh);
      window.removeEventListener('playvear-refresh-credits', handleForceRefresh);
      window.removeEventListener(CREDITS_SYNCED_EVENT, handleCreditsSyncedEvent);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [googleUser?.uid, isAuthReady]);

  // Refresh live Header balance whenever user switches main tabs or opens Credit/Access Pass modals
  useEffect(() => {
    if (!googleUser?.uid || !isAuthReady) return;
    window.dispatchEvent(new CustomEvent('playvear-refresh-credits'));
  }, [activeMainTab, showCreditsModal, showAccessPassModal, googleUser?.uid, isAuthReady]);

  // Global background reconciler for async Character Replace (Fal.ai) upfront credit holds:
  // If user switches tabs or reloads while a Fal job is running and Fal returns FAILED, automatically refund credits!
  useEffect(() => {
    if (!googleUser?.uid || activeMainTab === 'character_replace') return;

    let cancelled = false;
    const checkPendingHolds = async () => {
      const pending = getPendingFalHolds(googleUser.uid);
      if (pending.length === 0) return;

      for (const hold of pending) {
        if (cancelled) return;
        try {
          const idToken = await getFirebaseIdToken().catch(() => null);
          const res = await fetch(`/api/fal/status/${encodeURIComponent(hold.jobId)}`, {
            headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
          });
          if (res.status === 404) {
            const consumed = consumePendingFalHold(hold.jobId);
            if (consumed) {
              await refundUserCredits(consumed.userId, consumed.amount, 'Character Replace job expired/not found');
              saveGenerationHistory({
                id: consumed.jobId,
                type: 'character_replace',
                model: 'Kling 4.0 Character Replace',
                userId: consumed.userId,
                userEmail: consumed.userEmail,
                duration: consumed.duration,
                cost: 0,
                charge: 0,
                profit: 0,
                status: 'failed',
                isPaid: false,
                errorMessage: 'Job lost on server before completion (refunded)',
              }).catch(() => {});
            }
            continue;
          }
          if (!res.ok) continue;
          const updated = await res.json();
          if (updated.status === 'FAILED') {
            const consumed = consumePendingFalHold(hold.jobId);
            if (consumed) {
              await refundUserCredits(consumed.userId, consumed.amount, 'Character Replace API failed');
              saveGenerationHistory({
                id: consumed.jobId,
                type: 'character_replace',
                model: 'Kling 4.0 Character Replace',
                userId: consumed.userId,
                userEmail: consumed.userEmail,
                duration: consumed.duration,
                cost: 0,
                charge: 0,
                profit: 0,
                status: 'failed',
                isPaid: false,
                errorMessage: updated.error || 'Fal API reported job failure (refunded)',
              }).catch(() => {});
            }
          } else if (updated.status === 'COMPLETED') {
            const consumed = consumePendingFalHold(hold.jobId);
            if (consumed) {
              const profit = roundCredits(consumed.amount - consumed.apiCost);
              saveGenerationHistory({
                id: consumed.jobId,
                type: 'character_replace',
                model: 'Kling 4.0 Character Replace',
                userId: consumed.userId,
                userEmail: consumed.userEmail,
                duration: consumed.duration,
                cost: consumed.apiCost,
                charge: consumed.amount,
                profit,
                status: 'completed',
                isPaid: true,
              }).catch(() => {});
            } else {
              removePendingFalHold(hold.jobId);
            }
          }
        } catch {
          // Transient network error: retry on next tick
        }
      }
    };

    void checkPendingHolds();
    const timer = setInterval(() => {
      void checkPendingHolds();
    }, 4500);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [googleUser?.uid, activeMainTab]);

  // Real-time Firestore Sync for Authenticated User's Private Cloned Voices (Model V4)
  // Ensures User A ONLY sees their own voices, and never anyone else's!
  useEffect(() => {
    if (!googleUser?.uid) {
      setClonedVoices([]);
      return;
    }

    // Try loading immediate cached user voices for fast offline/instant display
    try {
      const userCachedKey = `playvear_v4_voices_${googleUser.uid}`;
      const cached = localStorage.getItem(userCachedKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setClonedVoices(parsed);
          setSelectedClonedVoiceId((prev) => (prev ? prev : parsed[0].id));
        }
      }
    } catch {}

    if (!isAuthReady || !auth.currentUser || auth.currentUser.uid !== googleUser.uid) {
      return;
    }

    const unsubscribe = subscribeUserClonedVoices(googleUser.uid, (userVoiceRecords) => {
      const userItems: ClonedVoiceItem[] = userVoiceRecords.map((v) => ({
        id: v.id,
        name: v.name.replace(/^[💎\s]+/, '').trim() || 'Cloned Voice',
        description: v.description || 'Personal V4 Cloned Character',
        category: v.category || 'news_anchor',
        speed: '1.0x',
        emotion: 'neutral',
        createdAt: v.createdAt ? new Date(v.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Cloned',
        isCloned: true,
        isPaidCloned: true,
        isV4: true,
      }));

      setClonedVoices(userItems);

      try {
        localStorage.setItem(`playvear_v4_voices_${googleUser.uid}`, JSON.stringify(userItems));
      } catch {}

      // Synchronize selection with user's personal voices
      if (userItems.length > 0) {
        setSelectedClonedVoiceId((prevId) => {
          const exists = userItems.some((v) => v.id === prevId);
          return exists ? prevId : userItems[0].id;
        });
      } else {
        setSelectedClonedVoiceId(null);
      }
    });

    return () => unsubscribe();
  }, [googleUser?.uid, isAuthReady]);

  // Load and synchronize Cartesia Paid Key availability for Model V4
  const loadCartesiaVoices = async () => {
    try {
      const res4 = await fetch('/api/cartesia-voices?model=v4');
      if (res4.ok) {
        const data4 = await res4.json();
        if (data4.hasPaidKey !== undefined) {
          setHasPaidKey(Boolean(data4.hasPaidKey));
        }
      }
    } catch (err) {
      console.warn('Error checking Cartesia Model V4 status:', err);
    }
  };

  useEffect(() => {
    loadCartesiaVoices();
  }, [engineMode]);

  // History modal state (Voice & Video)
  const [isHistoryOpen, setIsHistoryOpen] = useState<boolean>(false);
  const [historyItems, setHistoryItems] = useState<HistoryVoiceItem[]>([]);
  const [videoHistoryItems, setVideoHistoryItems] = useState<HistoryVideoItem[]>([]);

  const loadVideoHistory = React.useCallback((uid?: string | null) => {
    const targetUid = uid !== undefined ? uid : (googleUser?.uid ?? null);
    getAllVideosFromDevice(targetUid)
      .then((items) => setVideoHistoryItems(items))
      .catch((err) => console.warn('Error loading video history from device storage:', err));
  }, [googleUser?.uid]);

  useEffect(() => {
    const activeUid = googleUser?.uid ?? null;
    loadVideoHistory(activeUid);
    const handleVideoSaved = () => loadVideoHistory(activeUid);
    window.addEventListener('video-saved-to-history', handleVideoSaved);
    return () => window.removeEventListener('video-saved-to-history', handleVideoSaved);
  }, [googleUser?.uid, loadVideoHistory]);

  // Double tap exit toast indicator
  const [showExitToast, setShowExitToast] = useState<boolean>(false);

  const prevAudioUrlRef = useRef<string | null>(null);
  const lastBackPressTimeRef = useRef<number>(0);
  const exitToastTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Prevent browser pull-to-refresh on mobile swipe down while keeping app neutral
  useEffect(() => {
    let startX = 0;
    let startY = 0;
    let startedAtTop = false;

    const getRootScrollTop = () =>
      Math.max(
        window.scrollY || 0,
        document.documentElement?.scrollTop || 0,
        document.body?.scrollTop || 0,
        document.scrollingElement?.scrollTop || 0
      );

    const hasScrolledAncestor = (target: EventTarget | null) => {
      let el = target as HTMLElement | null;
      while (el && el !== document.body && el !== document.documentElement) {
        if (el.scrollTop > 0) {
          return true;
        }
        el = el.parentElement;
      }
      return false;
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        startedAtTop = getRootScrollTop() <= 0 && !hasScrolledAncestor(e.target);
      } else {
        startedAtTop = false;
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const deltaX = e.touches[0].clientX - startX;
      const deltaY = e.touches[0].clientY - startY;

      // Only intercept predominantly downward vertical gestures at scroll top
      if (deltaY > 0 && Math.abs(deltaY) > Math.abs(deltaX)) {
        const atRootTop = getRootScrollTop() <= 0;
        if ((startedAtTop || atRootTop) && atRootTop && !hasScrolledAncestor(e.target)) {
          if (e.cancelable) {
            e.preventDefault();
          }
        }
      }
    };

    document.addEventListener('touchstart', handleTouchStart, { passive: true });
    document.addEventListener('touchmove', handleTouchMove, { passive: false });

    return () => {
      document.removeEventListener('touchstart', handleTouchStart);
      document.removeEventListener('touchmove', handleTouchMove);
    };
  }, []);

  // Load persistent voice history items from IndexedDB scoped to active Google account
  useEffect(() => {
    let mounted = true;
    const activeUid = googleUser?.uid ?? null;
    setActiveUserStorageScope(activeUid);
    setRecentProjectsUserScope(activeUid);
    getAllVoicesFromDevice(activeUid)
      .then((items: HistoryVoiceItem[]) => {
        if (mounted) setHistoryItems(items);
      })
      .catch((err: unknown) => console.error('Error loading history from device storage:', err));
    return () => {
      mounted = false;
    };
  }, [googleUser?.uid]);

  useEffect(() => {
    const activeUid = googleUser?.uid ?? null;
    setActiveUserStorageScope(activeUid);
    const syncCount = () => setRecentProjectsCount(getRecentProjectsMeta(activeUid).length);
    syncCount();
    window.addEventListener(RECENT_PROJECTS_UPDATED_EVENT, syncCount);
    return () => window.removeEventListener(RECENT_PROJECTS_UPDATED_EVENT, syncCount);
  }, [googleUser?.uid]);

  // Register all top-level App modals & dropdowns on the hardware back button stack
  useBackButton(Boolean(googleUser && showAccessPassModal), () => setShowAccessPassModal(false), 20);
  useBackButton(Boolean(googleUser && showCreditsModal), () => setShowCreditsModal(false), 25);
  useBackButton(showCartesiaKeyModal, () => setShowCartesiaKeyModal(false), 20);
  useBackButton(showVoiceCloneModal, () => setShowVoiceCloneModal(false), 20);
  useBackButton(showGoogleAuthModal, () => setShowGoogleAuthModal(false), 30);
  useBackButton(isHistoryOpen, () => setIsHistoryOpen(false), 20);
  useBackButton(isVoiceDropdownOpen, () => setIsVoiceDropdownOpen(false), 30);
  useBackButton(isCategoryDropdownOpen, () => setIsCategoryDropdownOpen(false), 30);

  const isExitingAppRef = useRef<boolean>(false);

  // Sync browser/mobile history state for hardware back button interception
  useEffect(() => {
    // Ensure a guard entry sits on top of the root history state so back presses are intercepted
    if (window.history.state?.appState !== 'active') {
      window.history.replaceState({ appState: 'root' }, '');
      window.history.pushState({ appState: 'active' }, '');
    }

    const handlePopState = (event: PopStateEvent) => {
      if (isExitingAppRef.current) return;
      if (event.state?.appState === 'active') return;

      // Step 1: Close topmost registered modal, settings panel, popup, confirmation dialog, or dropdown
      if (handleBackStackPop()) {
        lastBackPressTimeRef.current = 0;
        setShowExitToast(false);
        window.history.pushState({ appState: 'active' }, '');
        return;
      }

      // Legacy DOM fallback for any unmounted/portal menus
      const isDropdownOpen = !!document.getElementById('character-dropdown-menu');
      const isMenuOpen = !!document.getElementById('header-options-dropdown');
      if (isDropdownOpen || isMenuOpen) {
        window.dispatchEvent(new CustomEvent('close-all-header-menus'));
        window.history.pushState({ appState: 'active' }, '');
        return;
      }

      // Step 2: Nothing open on screen -> keep screen unchanged, require double-tap within 2s to exit
      const now = Date.now();
      const timeDiff = now - lastBackPressTimeRef.current;

      if (timeDiff > 0 && timeDiff < 2000) {
        if (exitToastTimerRef.current) {
          clearTimeout(exitToastTimerRef.current);
        }
        setShowExitToast(false);
        isExitingAppRef.current = true;
        window.history.back();

        // Safety re-arm in case the browser tab had no prior entry and stayed on screen
        setTimeout(() => {
          isExitingAppRef.current = false;
          if (window.history.state?.appState !== 'active') {
            window.history.pushState({ appState: 'active' }, '');
          }
        }, 450);
      } else {
        lastBackPressTimeRef.current = now;
        window.history.pushState({ appState: 'active' }, '');

        setShowExitToast(true);
        if (exitToastTimerRef.current) {
          clearTimeout(exitToastTimerRef.current);
        }
        exitToastTimerRef.current = setTimeout(() => {
          setShowExitToast(false);
        }, 2000);
      }
    };

    window.addEventListener('popstate', handlePopState);

    const handleOpenCredits = () => {
      setShowCreditsModal(true);
    };
    const handleOpenAccessPass = () => {
      setShowAccessPassModal(true);
    };
    window.addEventListener('open-credits-modal', handleOpenCredits);
    window.addEventListener('open-access-pass-modal', handleOpenAccessPass);

    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('open-credits-modal', handleOpenCredits);
      window.removeEventListener('open-access-pass-modal', handleOpenAccessPass);
      if (exitToastTimerRef.current) {
        clearTimeout(exitToastTimerRef.current);
      }
    };
  }, []);

  // Pricing Settings for estimation
  const [pricingSettings, setPricingSettings] = useState<{ heygenRate: number; heygen1080pRate: number; heygen2kRate: number; v4CharRate: number; klingRate: number; kling1080pRate: number; autoCaptionRate: number; autoCaptionCostRate: number; autoCaptionFreeCostRate: number; autoCaptionOverlayRate: number; autoCaptionVideoOverlayRate: number; autoCaptionAiRate: number; autoCaptionAiRegenRate: number; autoCaptionAiRegenCostRate: number }>({
    heygenRate: 2.95,
    heygen1080pRate: 7.63,
    heygen2kRate: 13.35,
    v4CharRate: 7.2,
    klingRate: 17.6,
    kling1080pRate: 26.4,
    autoCaptionRate: 0.15,
    autoCaptionCostRate: 0.07,
    autoCaptionFreeCostRate: 0.016,
    autoCaptionOverlayRate: 0,
    autoCaptionVideoOverlayRate: 0,
    autoCaptionAiRate: 3.00,
    autoCaptionAiRegenRate: 2,
    autoCaptionAiRegenCostRate: 1.2,
  });

  useEffect(() => {
    const unsubscribe = onSnapshot(doc(db, 'settings', 'pricing'), (doc) => {
      if (doc.exists()) {
        const data = doc.data();
        const hRate = typeof data?.heygenRate === 'number' && data.heygenRate > 0 && data.heygenRate < 50 ? data.heygenRate : 2.95;
        const h1080Rate = typeof data?.heygen1080pRate === 'number' && data.heygen1080pRate > 0 && data.heygen1080pRate < 100 ? data.heygen1080pRate : 7.63;
        const h2kRate = typeof data?.heygen2kRate === 'number' && data.heygen2kRate > 0 && data.heygen2kRate < 150 ? data.heygen2kRate : 13.35;
        const vRate = typeof data?.v4CharRate === 'number' && data.v4CharRate > 0 && data.v4CharRate < 100 ? data.v4CharRate : 7.2;
        const kRate = typeof data?.klingRate === 'number' && data.klingRate > 0 && data.klingRate < 100 ? data.klingRate : 17.6;
        const k1080Rate = typeof data?.kling1080pRate === 'number' && data.kling1080pRate > 0 && data.kling1080pRate < 150 ? data.kling1080pRate : 26.4;
        const acRate = typeof data?.autoCaptionRate === 'number' && data.autoCaptionRate >= 0 && data.autoCaptionRate < 50 ? data.autoCaptionRate : 0.15;
        const acCostRate = typeof data?.autoCaptionCostRate === 'number' && data.autoCaptionCostRate >= 0 && data.autoCaptionCostRate < 50 ? data.autoCaptionCostRate : 0.07;
        const acFreeCostRate = typeof data?.autoCaptionFreeCostRate === 'number' && data.autoCaptionFreeCostRate >= 0 && data.autoCaptionFreeCostRate < 50 ? data.autoCaptionFreeCostRate : 0.016;
        const acOverlayRate = typeof data?.autoCaptionOverlayRate === 'number' && data.autoCaptionOverlayRate >= 0 && data.autoCaptionOverlayRate < 50 ? data.autoCaptionOverlayRate : 0;
        const acVideoOverlayRate = typeof data?.autoCaptionVideoOverlayRate === 'number' && data.autoCaptionVideoOverlayRate >= 0 && data.autoCaptionVideoOverlayRate < 50 ? data.autoCaptionVideoOverlayRate : 0;
        const acAiRate = typeof data?.autoCaptionAiRate === 'number' && data.autoCaptionAiRate >= 0 && data.autoCaptionAiRate < 50 ? data.autoCaptionAiRate : 3.00;
        const acAiRegenRate = typeof data?.autoCaptionAiRegenRate === 'number' && data.autoCaptionAiRegenRate >= 0 && data.autoCaptionAiRegenRate < 100 ? data.autoCaptionAiRegenRate : 2;
        const acAiRegenCostRate = typeof data?.autoCaptionAiRegenCostRate === 'number' && data.autoCaptionAiRegenCostRate >= 0 && data.autoCaptionAiRegenCostRate < 100 ? data.autoCaptionAiRegenCostRate : 1.2;
        setPricingSettings({
          heygenRate: hRate,
          heygen1080pRate: h1080Rate,
          heygen2kRate: h2kRate,
          v4CharRate: vRate,
          klingRate: kRate,
          kling1080pRate: k1080Rate,
          autoCaptionRate: acRate,
          autoCaptionCostRate: acCostRate,
          autoCaptionFreeCostRate: acFreeCostRate,
          autoCaptionOverlayRate: acOverlayRate,
          autoCaptionVideoOverlayRate: acVideoOverlayRate,
          autoCaptionAiRate: acAiRate,
          autoCaptionAiRegenRate: acAiRegenRate,
          autoCaptionAiRegenCostRate: acAiRegenCostRate,
        });
      }
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'settings/pricing');
    });
    return () => unsubscribe();
  }, []);

  const isV2FreeExhausted = v2UsedToday >= MAX_V2_DAILY_LIMIT;
  const estimatedCreditCost =
    engineMode === 'v4'
      ? script.trim().length > 0
        ? Math.max(0.01, roundCredits((script.length / 1000) * (pricingSettings.v4CharRate || 7.2)))
        : 0
      : engineMode === 'v2' && isV2FreeExhausted && script.trim().length > 0
      ? Math.max(0.01, roundCredits((script.length / 1000) * 3))
      : 0;

  const handleGenerate = async () => {
    if (isGenerating || engineMode === 'v3') return;

    if (!googleUser?.uid) {
      authIntentRef.current = 'general';
      setShowGoogleAuthModal(true);
      return;
    }

    if (engineMode === 'v4' && !accessPassStatus.isActive) {
      setErrorMessage('Active Access Pass required for Model V4. Free Tier includes Voice V2.');
      setShowAccessPassModal(true);
      return;
    }

    if (!script.trim()) {
      setErrorMessage('Please enter or paste your script text.');
      return;
    }

    // Automatically convert numeric digits, dates, currencies into natural Bengali spoken words
    const normalizedScript = convertNumbersAndDatesToBanglaWords(script.trim());
    if (normalizedScript !== script.trim()) {
      setScript(normalizedScript);
    }

    const maxCharsAllowed = engineMode === 'v4' ? 5000 : 2500;
    if (script.trim().length > maxCharsAllowed) {
      setErrorMessage('Too long text');
      return;
    }
    let isV2FreeUsed = false;
    if (engineMode === 'v2') {
      const todayStr = new Date().toISOString().split('T')[0];
      const storageKey = `playvear_v2_usage_${todayStr}`;
      const countStr = localStorage.getItem(storageKey) || '0';
      const localCount = Math.max(parseInt(countStr, 10) || 0, v2UsedToday);
      isV2FreeUsed = localCount >= MAX_V2_DAILY_LIMIT;
      if (!isV2FreeUsed && googleUser?.uid) {
        try {
          const accountUsed = await checkUserV2Limit(googleUser.uid);
          if (accountUsed) {
            isV2FreeUsed = true;
            setV2UsedToday((prev) => Math.max(prev, MAX_V2_DAILY_LIMIT));
          }
        } catch {}
      }

      // Rule: Free tier is max 30 seconds (~400 characters)
      const maxFreeChars = 400; // ~30 seconds of spoken speech
      if (!isV2FreeUsed && normalizedScript.length > maxFreeChars) {
        setErrorMessage('Free limit allows max 30 seconds (400 characters). Please shorten text to 30s for free, or use credits after the free limit.');
        return;
      }
    }

    const isCartesiaEngine = engineMode === 'v4';

    // Strict Commercial Guard: Halt before charging if no cloned character exists in Model V4
    if (isCartesiaEngine) {
      const targetVoice = clonedVoices.find((v) => v.id === selectedClonedVoiceId) || clonedVoices[0];
      if (!targetVoice || !targetVoice.id) {
        setErrorMessage('You do not have any cloned characters in Model V4. Please clone your own voice first.');
        return;
      }
    }

    // Charge calculations for Model V2 (paid after free limit) and Model V4
    let v2ChargeAmount = 0;
    let v4ChargeAmount = 0;
    if (engineMode === 'v2') {
      if (isV2FreeUsed) {
        if (!googleUser?.uid) {
          authIntentRef.current = 'general';
          setShowGoogleAuthModal(true);
          return;
        }
        v2ChargeAmount = Math.max(
          0.01,
          roundCredits((normalizedScript.length / 1000) * 3)
        );
      }
    } else if (engineMode === 'v4') {
      const hasKey = Boolean(cartesiaPaidApiKey) || hasPaidKey;
      if (!hasKey) {
        console.error('Model V4 paid key missing.');
        setErrorMessage(GENERIC_USER_ERROR);
        setIsGenerating(false);
        return;
      }
      if (!googleUser?.uid) {
        authIntentRef.current = 'general';
        setShowGoogleAuthModal(true);
        setIsGenerating(false);
        return;
      }
      v4ChargeAmount = Math.max(
        0.01,
        roundCredits((normalizedScript.length / 1000) * (pricingSettings.v4CharRate || 7.2))
      );
    }

    setErrorMessage(null);
    setIsGenerating(true);

    // Upfront atomic balance check & deduction immediately upon clicking Generate
    let creditHold: UpfrontCreditHold | null = null;
    const activeChargeAmount = engineMode === 'v4' ? v4ChargeAmount : v2ChargeAmount;
    if (activeChargeAmount > 0 && googleUser?.uid) {
      creditHold = await holdUserCreditsUpfront(googleUser.uid, activeChargeAmount);
      if (!creditHold.charged) {
        setIsGenerating(false);
        if (creditHold.reason === 'insufficient_credits') {
          const liveBal = creditHold.previousBalance ?? userCredit;
          setErrorMessage(
            `You don't have enough credits. This voice requires ${activeChargeAmount.toFixed(2)} credits. Current balance: ${liveBal.toFixed(2)} credits.`
          );
          setShowCreditsModal(true);
        } else {
          setErrorMessage(GENERIC_USER_ERROR);
        }
        return;
      }
    }

    // Get active voice details
    const activeClonedVoice = isCartesiaEngine
      ? clonedVoices.find((v) => v.id === selectedClonedVoiceId) || clonedVoices[0]
      : null;

    const activeVoiceName = activeClonedVoice?.name
      ? activeClonedVoice.name.replace(/^[💎\s]+/, '').split(' - ')[0].trim()
      : '';

    try {
      const endpoint = isCartesiaEngine ? '/api/cartesia-generate' : '/api/generate-voice';
      const bodyPayload = isCartesiaEngine
        ? {
            text: normalizedScript,
            character: activeClonedVoice?.category ? activeClonedVoice.category : selectedCharacter,
            voiceId: activeClonedVoice?.id || '',
            voiceName: activeVoiceName,
            emotion:
              activeClonedVoice?.emotion && activeClonedVoice.emotion !== 'neutral'
                ? activeClonedVoice.emotion
                : undefined,
            speed:
              activeClonedVoice?.speed && activeClonedVoice.speed !== '1.0x'
                ? activeClonedVoice.speed
                : undefined,
            isV4: true,
            paidApiKey: cartesiaPaidApiKey,
          }
        : {
            text: normalizedScript,
            character: selectedCharacter,
            voiceName: CHARACTERS.find((c) => c.id === selectedCharacter)?.name || selectedCharacter,
            useCredits: v2ChargeAmount > 0,
          };

      const idToken = await getFirebaseIdToken().catch(() => null);
      const voiceHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (idToken) {
        voiceHeaders['Authorization'] = `Bearer ${idToken}`;
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: voiceHeaders,
        body: JSON.stringify(bodyPayload),
      });

      let data: any = null;
      try {
        data = await response.json();
      } catch {
        throw new Error('Could not get valid audio data from server. Please try again.');
      }

      if (!response.ok || data?.error) {
        if (data?.errorCode === 'ACCESS_PASS_REQUIRED') {
          setShowAccessPassModal(true);
        }
        throw new Error(data?.error || GENERIC_USER_ERROR);
      }

      if (!data?.audioBase64) {
        throw new Error('Audio data not found. Please try again.');
      }

      // Model V4: Commit upfront credit charge upon confirmed audio generation
      creditHold?.commit();

      // If Model V2 succeeded, increment daily device and user account usage count
      if (engineMode === 'v2') {
        try {
          const todayStr = new Date().toISOString().split('T')[0];
          const storageKey = `playvear_v2_usage_${todayStr}`;
          const countStr = localStorage.getItem(storageKey) || '0';
          const fallbackCount = (parseInt(countStr, 10) || 0) + 1;
          const nextCount = typeof data?.v2TodayCount === 'number' ? data.v2TodayCount : fallbackCount;
          localStorage.setItem(storageKey, String(nextCount));
          setV2UsedToday(nextCount);

          if (googleUser?.uid && !data?.v2UsagePersisted) {
            await incrementUserV2Limit(googleUser.uid);
          }
        } catch (e) {
          console.warn('V2 usage increment warning:', e);
        }
      }

      // Convert base64 to Blob URL
      const byteCharacters = atob(data.audioBase64);
      const byteArray = new Uint8Array(byteCharacters.length);
      for (let i = 0; i < byteCharacters.length; i++) {
        byteArray[i] = byteCharacters.charCodeAt(i);
      }
      
      // Accurately verify audio format from magic bytes for robust cross-browser playback
      const isMp3 =
        byteArray.length > 3 &&
        ((byteArray[0] === 0x49 && byteArray[1] === 0x44 && byteArray[2] === 0x33) ||
          (byteArray[0] === 0xff && (byteArray[1] & 0xe0) === 0xe0));
      const isWav =
        byteArray.length > 12 &&
        byteArray[0] === 0x52 &&
        byteArray[1] === 0x49 &&
        byteArray[2] === 0x46 &&
        byteArray[3] === 0x46 &&
        byteArray[8] === 0x57 &&
        byteArray[9] === 0x41 &&
        byteArray[10] === 0x56 &&
        byteArray[11] === 0x45;

      const resolvedMime = isMp3
        ? 'audio/mpeg'
        : isWav
        ? 'audio/wav'
        : data.mimeType || 'audio/mpeg';
      const resolvedFormat: 'mp3' | 'wav' = isMp3
        ? 'mp3'
        : isWav
        ? 'wav'
        : data.format === 'wav'
        ? 'wav'
        : 'mp3';
      const blob = new Blob([byteArray], { type: resolvedMime });

      // Save persistent base64, data URI & spoken word timestamps (for Step 2/3 transfer)
      audioBase64Ref.current = data.audioBase64;
      audioDataUriRef.current = `data:${resolvedMime};base64,${data.audioBase64}`;
      generatedVoiceTimestampsRef.current =
        isCartesiaEngine && Array.isArray(data.wordTimestamps) && data.wordTimestamps.length > 0
          ? data.wordTimestamps
          : null;
      generatedVoiceScriptRef.current = normalizedScript;

      const newUrl = URL.createObjectURL(blob);
      const oldUrl = prevAudioUrlRef.current;
      prevAudioUrlRef.current = newUrl;
      setAudioFormat(resolvedFormat);
      setAudioDuration(typeof data.duration === 'number' && data.duration > 0 ? data.duration : undefined);
      setAudioUrl(newUrl);

      // Gracefully revoke previous blob URL after component has re-rendered with new audio
      if (oldUrl) {
        setTimeout(() => {
          try {
            URL.revokeObjectURL(oldUrl);
          } catch {
            // Ignore
          }
        }, 3000);
      }

      // Save to device local storage (IndexedDB persistent storage) with exact V4 timestamped SRT when available
      const exactTimestamps = generatedVoiceTimestampsRef.current || undefined;
      const exactDuration =
        typeof data.duration === 'number' && data.duration > 0 ? data.duration : undefined;
      const exactSrtContent =
        exactTimestamps && exactTimestamps.length > 0
          ? generateSrtFromWordTimestamps(exactTimestamps)
          : undefined;

      saveVoiceToDevice(
        {
          character: selectedCharacter,
          script: script.trim(),
          audioBase64: data.audioBase64,
          mimeType: resolvedMime,
          format: resolvedFormat,
          duration: exactDuration,
          srtContent: exactSrtContent,
          wordTimestamps: exactTimestamps,
          hasExactSrt: Boolean(exactTimestamps && exactTimestamps.length > 0),
        },
        googleUser?.uid ?? null
      )
        .then((savedItem) => {
          setHistoryItems((prev) =>
            [savedItem, ...prev.filter((item) => item.id !== savedItem.id)].slice(0, MAX_VOICE_HISTORY_ITEMS)
          );
        })
        .catch((err) => {
          console.warn('Could not save to local device storage:', err);
        });

      // Save to generation history for admin panel
      if (googleUser?.uid) {
        const charCount = normalizedScript.length;
        let cost = 0;
        let charge = 0;
        let profit = 0;

        if (engineMode === 'v4') {
          cost = roundCredits((charCount / 1000) * 6.0);
          charge = v4ChargeAmount || roundCredits((charCount / 1000) * (pricingSettings.v4CharRate || 7.2));
          profit = roundCredits(charge - cost);
        } else if (engineMode === 'v2' && v2ChargeAmount > 0) {
          cost = roundCredits((charCount / 1000) * 1.1);
          charge = v2ChargeAmount;
          profit = Math.max(0, roundCredits(charge - cost));
        }

        saveGenerationHistory({
          id: 'voice_' + Date.now(),
          type: 'voice',
          model: engineMode === 'v2' && v2ChargeAmount > 0 ? 'V2 (OpenRouter TTS Paid)' : engineMode.toUpperCase(),
          userId: googleUser.uid,
          userEmail: googleUser.email || '',
          chars: charCount,
          cost,
          charge,
          profit,
          isPaid: engineMode === 'v4' || v2ChargeAmount > 0,
          status: 'completed'
        });
      }
    } catch (err: any) {
      console.error('Generation error:', err);
      const refunded = creditHold?.charged
        ? await creditHold.refund(`Voice ${engineMode.toUpperCase()} API generation failed`)
        : false;
      if ((engineMode === 'v4' || v2ChargeAmount > 0) && googleUser?.uid) {
        saveGenerationHistory({
          id: 'voice_err_' + Date.now(),
          type: 'voice',
          model: engineMode.toUpperCase(),
          userId: googleUser.uid,
          userEmail: googleUser.email || '',
          chars: normalizedScript.length,
          cost: 0,
          charge: 0,
          profit: 0,
          isPaid: false,
          status: 'failed',
          errorMessage: err?.message || 'Voice generation failed (refunded)',
        }).catch(() => {});
      }
      setErrorMessage(
        refunded ? `${GENERIC_USER_ERROR} (Credits refunded)` : err?.message || GENERIC_USER_ERROR
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownload = () => {
    const downloadHref = audioUrl || audioDataUriRef.current;
    if (!downloadHref) return;
    const a = document.createElement('a');
    a.href = downloadHref;
    a.download = generatePlayVearFileName(script, audioFormat);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleResetToNew = () => {
    if (prevAudioUrlRef.current) {
      URL.revokeObjectURL(prevAudioUrlRef.current);
      prevAudioUrlRef.current = null;
    }
    audioBase64Ref.current = null;
    audioDataUriRef.current = null;
    generatedVoiceTimestampsRef.current = null;
    generatedVoiceScriptRef.current = '';
    setAudioDuration(undefined);
    setAudioUrl(null);
    setScript('');
    setErrorMessage(null);
  };

  const handleDeleteHistoryItem = async (id: string) => {
    await deleteVoiceFromDevice(id, googleUser?.uid ?? null);
    setHistoryItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearAllHistory = async () => {
    await clearAllVoicesFromDevice(googleUser?.uid ?? null);
    setHistoryItems([]);
  };

  const handleDeleteVideoItem = async (id: string) => {
    await deleteVideoFromDevice(id, googleUser?.uid ?? null);
    setVideoHistoryItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearAllVideos = async () => {
    await clearAllVideosFromDevice(googleUser?.uid ?? null);
    setVideoHistoryItems([]);
  };

  const handleSelectHistoryScript = (historicScript: string) => {
    setScript(historicScript);
  };

  const handleSelectHistoryVoiceToMotionGraphics = (item: HistoryVoiceItem) => {
    const resolvedFormat: 'mp3' | 'wav' =
      item.format === 'wav' || /wav/i.test(item.mimeType || '') ? 'wav' : 'mp3';
    const fileName = generatePlayVearFileName(
      item.script || 'voice_explainer',
      resolvedFormat,
      item.createdAt
    );
    const trimmedScript = item.script?.trim() || '';
    const estDuration =
      item.duration && item.duration > 0
        ? item.duration
        : Math.max(2, Math.round(trimmedScript.length / 13));

    let resolvedTimestamps =
      Array.isArray(item.wordTimestamps) && item.wordTimestamps.length > 0
        ? item.wordTimestamps
        : item.srtContent
        ? parseSrtToWordTimestamps(item.srtContent)
        : [];

    if (resolvedTimestamps.length === 0 && trimmedScript) {
      resolvedTimestamps = parseSrtToWordTimestamps(
        generateSrtContent(trimmedScript, estDuration)
      );
    }

    setPendingStep3Voice({
      id: Date.now(),
      audioBase64: item.audioBase64,
      format: resolvedFormat,
      fileName,
      duration: item.duration && item.duration > 0 ? item.duration : estDuration,
      autoMotionExplainer: true,
      scriptText: trimmedScript || undefined,
      wordTimestamps: resolvedTimestamps.length > 0 ? resolvedTimestamps : undefined,
    });
    setIsHistoryOpen(false);
    setActiveMainTab('step3_autocaption');
  };

  const activeCategoryObj = CHARACTERS.find((c) => c.id === selectedCharacter) || CHARACTERS[0];
  const activeV4VoiceObj = clonedVoices.find((v) => v.id === selectedClonedVoiceId) || clonedVoices[0];

  if (!isAuthReady && !googleUser) {
    return (
      <div className="min-h-screen bg-[#080c14] flex items-center justify-center text-cyan-400">
        <Loader2 className="w-7 h-7 animate-spin" />
      </div>
    );
  }

  if (!googleUser) {
    return (
      <GoogleAuthModal
        isOpen={true}
        allowClose={false}
        onClose={() => {}}
        currentUser={null}
        onLoginSuccess={(user) => {
          setGoogleUser(user);
          setShowGoogleAuthModal(false);
          if (authIntentRef.current === 'voice_clone') {
            setShowVoiceCloneModal(true);
          }
          authIntentRef.current = null;
        }}
        onLogout={handleFullSignOut}
      />
    );
  }

  return (
    <div
      id="app-root"
      className={`overscroll-none bg-[#090b0e] text-stone-100 flex flex-col font-['Plus_Jakarta_Sans','Hind_Siliguri',sans-serif] selection:bg-cyan-500 selection:text-stone-950 relative ${
        activeMainTab === 'character_replace' ? 'h-[100dvh] overflow-hidden' : 'min-h-screen'
      }`}
    >
      {/* Top Header with Dynamic Character Dropdown & 3-Dots Menu (Shared across Step 1 & Step 2) */}
      <Header
        engineMode={engineMode}
        selectedCharacter={selectedCharacter}
        onSelectCharacter={(char) => {
          setSelectedCharacter(char);
          setErrorMessage(null);
        }}
        selectedClonedVoiceId={selectedClonedVoiceId}
        onSelectClonedVoiceId={(id) => {
          setSelectedClonedVoiceId(id);
          setErrorMessage(null);
        }}
        v4Voices={clonedVoices}
        googleUser={googleUser}
        onOpenGoogleAuth={() => {
          authIntentRef.current = 'general';
          setShowGoogleAuthModal(true);
        }}
        onOpenVoiceCloneModal={() => {
          if (!googleUser) {
            authIntentRef.current = 'voice_clone';
            setShowGoogleAuthModal(true);
          } else if (!accessPassStatus.isActive) {
            setShowAccessPassModal(true);
          } else {
            setShowVoiceCloneModal(true);
          }
        }}
        onOpenHistory={() => setIsHistoryOpen(true)}
        onOpenRecentProjects={() => setIsRecentProjectsOpen(true)}
        recentProjectsCount={recentProjectsCount}
        onOpenAdminPanel={() => setShowCartesiaKeyModal(true)}
        historyCount={historyItems.length + videoHistoryItems.length}
        hasPaidKey={hasPaidKey || Boolean(cartesiaPaidApiKey)}
        onLogout={handleFullSignOut}
        userCredit={userCredit}
        showVoiceSelector={false}
        verifiedFace={verifiedFace}
        accessPassStatus={accessPassStatus}
        onOpenAccessPass={() => setShowAccessPassModal(true)}
        onOpenBiometricModal={() => {
          if (!googleUser) {
            authIntentRef.current = 'general';
            setShowGoogleAuthModal(true);
            return;
          }
          if (activeMainTab !== 'step2_video' && activeMainTab !== 'character_replace') {
            setActiveMainTab('step2_video');
          }
          window.dispatchEvent(new CustomEvent('open-biometric-modal'));
        }}
      />

      {/* Step 1: Voice Generator View */}
      {activeMainTab === 'step1_voice' && (
        <main id="main-content" className="flex-1 flex flex-col w-full max-w-4xl mx-auto p-4 sm:p-6 pb-28 sm:pb-32 gap-5 relative z-10">
        {/* Model Engine Selector Switch (V2 vs V3 vs V4) - 80% Neon Cyan + 20% Neon Magenta Dark Theme */}
        <div id="model-engine-selector-bar" className="w-full flex items-center justify-between bg-[#0a0e18]/90 border border-cyan-500/30 rounded-2xl p-1 shadow-[0_0_20px_rgba(0,243,255,0.08)] backdrop-blur-md">
          <div className="grid grid-cols-3 gap-1.5 w-full">
            {/* V2 Button (Core Free Standard - Neon Cyan) */}
            <button
              id="engine-v2-tab-btn"
              type="button"
              onClick={() => {
                setEngineMode('v2');
                setErrorMessage(null);
              }}
              className={`py-2 px-2 rounded-xl text-xs sm:text-sm font-bold tracking-wider transition-all cursor-pointer flex items-center justify-center gap-1.5 border ${
                engineMode === 'v2'
                  ? 'bg-gradient-to-r from-cyan-950/90 via-[#0e1726] to-cyan-950/70 text-cyan-300 border-cyan-400/60 shadow-[0_0_15px_rgba(0,243,255,0.25)]'
                  : 'bg-transparent border-transparent text-stone-400 hover:text-cyan-200 hover:bg-cyan-950/20'
              }`}
            >
              {engineMode === 'v2' && (
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_8px_#00f3ff] animate-pulse" />
              )}
              <span>V2</span>
            </button>

            {/* V3 Button (Empty slot for future voice provider) */}
            <button
              id="engine-v3-tab-btn"
              type="button"
              onClick={() => {
                setEngineMode('v3');
                setErrorMessage(null);
                setIsVoiceDropdownOpen(false);
                setIsCategoryDropdownOpen(false);
              }}
              className={`py-2 px-2 rounded-xl text-xs sm:text-sm font-bold tracking-wider transition-all cursor-pointer flex items-center justify-center gap-1.5 border ${
                engineMode === 'v3'
                  ? 'bg-gradient-to-r from-cyan-950/80 via-[#121226] to-fuchsia-950/70 text-cyan-200 border-cyan-400/50 shadow-[0_0_15px_rgba(0,243,255,0.2)]'
                  : 'bg-transparent border-transparent text-stone-400 hover:text-cyan-200 hover:bg-cyan-950/20'
              }`}
            >
              {engineMode === 'v3' && (
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_8px_#00f3ff] animate-pulse" />
              )}
              <span>V3</span>
            </button>

            {/* V4 Button (Paid Pro & Custom Clones - 20% Neon Magenta Accent) */}
            <button
              id="engine-v4-tab-btn"
              type="button"
              onClick={() => {
                setEngineMode('v4');
                setErrorMessage(null);
                loadCartesiaVoices();
              }}
              className={`py-2 px-2 rounded-xl text-xs sm:text-sm font-bold tracking-wider transition-all cursor-pointer flex items-center justify-center gap-1.5 border ${
                engineMode === 'v4'
                  ? 'bg-gradient-to-r from-cyan-950/50 via-[#180e28] to-fuchsia-950/90 text-fuchsia-200 border-fuchsia-500/60 shadow-[0_0_18px_rgba(255,0,234,0.3)]'
                  : 'bg-transparent border-transparent text-stone-400 hover:text-fuchsia-200 hover:bg-fuchsia-950/20'
              }`}
            >
              {engineMode === 'v4' && (
                <span className="w-1.5 h-1.5 rounded-full bg-fuchsia-400 shadow-[0_0_8px_#ff00ea] animate-pulse" />
              )}
              <span>V4</span>
            </button>
          </div>
        </div>

        {engineMode === 'v3' ? (
          <div
            id="engine-v3-empty-panel"
            className="w-full min-h-[260px] rounded-2xl border border-dashed border-cyan-500/20 bg-[#0a0e18]/40"
          />
        ) : (
        <>
        {/* Output Category & Character Selector Bar */}
        <div id="character-category-selector-bar" className="w-full relative z-20">
          {engineMode === 'v4' ? (
            /* Model V4: Personal Cloned Voice Selection & Floating Plus Icon */
            <div className="relative w-full pt-1">
              {/* Floating Plus Icon - 20% Neon Magenta Accent */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!googleUser) {
                    authIntentRef.current = 'voice_clone';
                    setShowGoogleAuthModal(true);
                  } else if (!accessPassStatus.isActive) {
                    setShowAccessPassModal(true);
                  } else {
                    setShowVoiceCloneModal(true);
                  }
                }}
                title="Open Voice Cloning"
                className="absolute -top-1.5 -right-1.5 z-30 w-6 h-6 rounded-full bg-gradient-to-br from-fuchsia-600 to-fuchsia-700 hover:from-fuchsia-500 hover:to-fuchsia-600 text-white border border-fuchsia-400/80 shadow-[0_0_12px_rgba(255,0,234,0.55)] flex items-center justify-center transition-all cursor-pointer active:scale-90"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (clonedVoices.length > 0) {
                    setIsVoiceDropdownOpen(!isVoiceDropdownOpen);
                  } else {
                    if (!googleUser) {
                      authIntentRef.current = 'voice_clone';
                      setShowGoogleAuthModal(true);
                    } else if (!accessPassStatus.isActive) {
                      setShowAccessPassModal(true);
                    } else {
                      setShowVoiceCloneModal(true);
                    }
                  }
                  setIsCategoryDropdownOpen(false);
                }}
                className="w-full px-4 py-2.5 rounded-2xl text-xs font-bold border bg-gradient-to-r from-[#0a0f1c] via-[#0d1424] to-[#140e22] border-cyan-500/40 hover:border-cyan-400 text-stone-100 shadow-[0_0_18px_rgba(0,243,255,0.08)] flex items-center justify-between gap-2 cursor-pointer transition-all text-left"
              >
                <div className="flex items-center gap-2 overflow-hidden">
                  <span className="w-2 h-2 rounded-full animate-pulse bg-cyan-400 shadow-[0_0_8px_#00f3ff] shrink-0" />
                  <span className="truncate font-semibold text-stone-100 text-xs sm:text-sm">
                    {clonedVoices.length > 0 && activeV4VoiceObj
                      ? activeV4VoiceObj.name.replace(/^[💎\s]+/, '').split(' - ')[0].trim()
                      : '+ Clone Your Own Voice'}
                  </span>
                </div>
                <svg className={`w-4 h-4 shrink-0 text-cyan-400 transition-transform ${isVoiceDropdownOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {isVoiceDropdownOpen && clonedVoices.length > 0 && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setIsVoiceDropdownOpen(false)} />
                  <div className="absolute left-0 top-full mt-1.5 w-full bg-[#090d18]/98 border border-cyan-500/40 rounded-2xl shadow-[0_0_35px_rgba(0,243,255,0.18)] z-50 p-2 max-h-64 overflow-y-auto flex flex-col gap-1 backdrop-blur-xl">
                    {clonedVoices.map((voice) => {
                      const isSelected = selectedClonedVoiceId === voice.id;
                      const cleanName = voice.name.replace(/^[💎\s]+/, '').split(' - ')[0].trim();
                      const categoryRole = CHARACTERS.find((c) => c.id === voice.category)?.role || voice.description || 'Model V4 Personal Character';
                      return (
                        <button
                          key={voice.id}
                          type="button"
                          onClick={() => {
                            setSelectedClonedVoiceId(voice.id);
                            setIsVoiceDropdownOpen(false);
                          }}
                          className={`w-full text-left p-2.5 rounded-xl transition-colors cursor-pointer flex flex-col gap-0.5 border ${
                            isSelected
                              ? 'bg-gradient-to-r from-cyan-500/20 via-cyan-500/10 to-fuchsia-500/15 border-cyan-400/70 text-cyan-200 font-bold'
                              : 'bg-[#0c121e] hover:bg-cyan-950/30 border-cyan-900/30 text-stone-300'
                          }`}
                        >
                          <span className="text-xs font-semibold truncate text-white">{cleanName}</span>
                          <span className="text-[10px] text-cyan-300/80 truncate font-normal">{categoryRole}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          ) : (
            /* Model V2: Output Category Dropdown */
            <div className="relative w-full">
              <button
                type="button"
                onClick={() => setIsCategoryDropdownOpen(!isCategoryDropdownOpen)}
                className="w-full bg-gradient-to-r from-[#0a0f1c] via-[#0d1424] to-[#120e20] text-stone-100 px-4 py-2.5 rounded-2xl border border-cyan-500/40 hover:border-cyan-400 cursor-pointer transition-all shadow-[0_0_18px_rgba(0,243,255,0.08)] flex items-center justify-between gap-3 text-left"
              >
                <div className="flex items-center gap-2 overflow-hidden">
                  <span className="w-2 h-2 rounded-full animate-pulse bg-cyan-400 shadow-[0_0_8px_#00f3ff] shrink-0" />
                  <span className="text-xs sm:text-sm font-bold text-stone-100 tracking-wide truncate">
                    {activeCategoryObj.name}
                  </span>
                </div>
                <div className={`transition-transform duration-200 shrink-0 text-cyan-400 ${isCategoryDropdownOpen ? 'rotate-180' : ''}`}>
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </div>
              </button>

              {isCategoryDropdownOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setIsCategoryDropdownOpen(false)} />
                  <div
                    id="character-dropdown-menu"
                    role="listbox"
                    className="absolute top-full mt-1.5 left-0 w-full max-h-[60vh] overflow-y-auto bg-[#090d18]/98 border border-cyan-500/40 rounded-2xl shadow-[0_0_35px_rgba(0,243,255,0.18)] z-50 p-2 flex flex-col gap-1 backdrop-blur-xl"
                  >
                    <div className="px-3 py-2 border-b border-cyan-900/40 flex items-center justify-between text-xs font-semibold text-stone-300">
                      <span className="flex items-center gap-1.5">
                        <PlayvearIcon className="w-3.5 h-3.5" />
                        <span className="text-cyan-300">Select Output Category</span>
                      </span>
                    </div>
                    {CHARACTERS.map((char) => {
                      const isSelected = char.id === selectedCharacter;
                      return (
                        <button
                          key={char.id}
                          type="button"
                          onClick={() => {
                            setSelectedCharacter(char.id);
                            setIsCategoryDropdownOpen(false);
                          }}
                          className={`w-full text-left p-2.5 rounded-xl transition-all flex flex-col gap-0.5 cursor-pointer border ${
                            isSelected
                              ? 'bg-gradient-to-r from-cyan-500/20 via-cyan-500/10 to-fuchsia-500/15 border-cyan-400/70 text-cyan-200 font-bold'
                              : 'border-cyan-950/40 hover:bg-cyan-950/30 text-stone-200'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold tracking-wide text-stone-100">{char.name}</span>
                            {isSelected && (
                              <span className="font-bold text-cyan-400 uppercase tracking-wider bg-cyan-950/90 px-1.5 py-0.5 rounded border border-cyan-400/50 shadow-[0_0_8px_rgba(0,243,255,0.3)] text-[9px]">
                                Active
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-cyan-300/80 leading-snug font-normal">{char.role}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Script Text Box & Stats Bar */}
        <div className="w-full flex flex-col gap-1.5">
          {/* Daily Free Limit Display above script box */}
          <div
            className="flex items-center gap-1.5 font-mono select-none tracking-wider uppercase text-[8px] sm:text-[9px] px-1"
          >
            <span className={engineMode === 'v4' ? "text-fuchsia-400 font-bold drop-shadow-[0_0_6px_rgba(255,0,234,0.3)]" : "text-cyan-400/90 font-medium drop-shadow-[0_0_6px_rgba(0,243,255,0.25)]"}>
              {engineMode === 'v2' && !isV2FreeExhausted &&
                `DAILY FREE LIMIT: ${Math.max(0, MAX_V2_DAILY_LIMIT - v2UsedToday)}/${MAX_V2_DAILY_LIMIT} GENERATION REMAINING (MAX 30 SEC / 400 CHARS)`
              }
              {engineMode === 'v2' && isV2FreeExhausted &&
                `FREE LIMIT USED • PAID MODE: UNLIMITED (3 CREDITS / 1000 CHARS)`
              }
              {engineMode === 'v4' &&
                `PAID MODEL: UNLIMITED GENERATIONS (${pricingSettings.v4CharRate || 7.2} CREDITS / 1000 CHARS)`
              }
            </span>
          </div>

          <div className="w-full flex flex-col h-[180px] sm:h-[280px] rounded-2xl p-[1px] bg-gradient-to-b from-cyan-500/40 via-cyan-500/20 to-fuchsia-500/30 shadow-[0_0_20px_rgba(0,243,255,0.08)] focus-within:shadow-[0_0_25px_rgba(0,243,255,0.2)] focus-within:from-cyan-400 focus-within:to-fuchsia-400/60 transition-all">
            <textarea
              id="script-input-box"
              value={script}
              onChange={(e) => {
                setScript(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              onBlur={() => {
                if (script.trim()) {
                  const converted = convertNumbersAndDatesToBanglaWords(script);
                  if (converted !== script) {
                    setScript(converted);
                  }
                }
              }}
              onPaste={(e) => {
                setTimeout(() => {
                  setScript((current) => {
                    if (!current.trim()) return current;
                    return convertNumbersAndDatesToBanglaWords(current);
                  });
                }, 50);
              }}
              placeholder=""
              className="w-full h-full bg-[#080d16] text-stone-100 placeholder-stone-600 text-sm sm:text-base leading-relaxed p-3.5 sm:p-4 rounded-2xl border-none focus:outline-none transition-all resize-y font-normal selection:bg-cyan-500 selection:text-black"
            />
          </div>

          {/* Character counter & estimated voice length */}
          <div className="flex items-center justify-between px-1 text-xs">
            <div>
              {script.length > (engineMode === 'v4' ? 5000 : engineMode === 'v2' && !isV2FreeExhausted ? 400 : 2500) && (
                <span className="text-[9px] font-bold text-fuchsia-400 animate-pulse drop-shadow-[0_0_8px_rgba(255,0,234,0.5)]">
                  {engineMode === 'v2' && !isV2FreeExhausted ? '⚠️ Free limit max 30s (400 chars)' : '⚠️ Too long text'}
                </span>
              )}
            </div>
            <div
              id="script-counter-stats"
              className="flex items-center gap-2 font-mono select-none tracking-wider uppercase text-[8px] sm:text-[9px]"
            >
              <span id="script-character-count" className="text-cyan-400/90 font-medium">
                Characters: {script.length}
              </span>
              <span className="text-fuchsia-500/60 font-bold">|</span>
              <span id="script-estimated-duration" className="text-cyan-300/90 font-medium">
                Est. Voice: ~{(() => {
                  const clean = script.trim();
                  if (!clean) return '0s';
                  const totalSeconds = Math.max(1, Math.round(clean.length / 13));
                  const mins = Math.floor(totalSeconds / 60);
                  const secs = totalSeconds % 60;
                  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
                })()}
              </span>
              {(engineMode === 'v4' || (engineMode === 'v2' && isV2FreeExhausted)) && script.trim().length > 0 && (
                <>
                  <span className="text-fuchsia-500/60 font-bold">|</span>
                  <span id="script-estimated-cost" className="text-cyan-400/90 font-medium">
                    Est. Charge: {estimatedCreditCost.toFixed(2)} Credits
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Dynamic inline error display */}
        {errorMessage && (
          <div
            id="error-message"
            className="w-full bg-red-950/80 border border-red-500/70 text-red-200 text-xs font-semibold py-2.5 px-4 rounded-xl text-center max-w-md mx-auto shadow-lg animate-in fade-in duration-200 flex items-center justify-between gap-2"
          >
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-red-300 hover:text-white text-xs font-bold px-1.5 py-0.5 rounded cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {/* Generate Button & Small "New" Option - 80% Neon Cyan + 20% Neon Magenta Accent */}
        <div className="flex items-center justify-center gap-3 w-full relative">
          <div className="flex flex-col items-center gap-2">
            <button
              id="generate-voice-btn"
              type="button"
              onClick={handleGenerate}
              disabled={isGenerating}
              className="group relative inline-flex items-center justify-center gap-2 px-6 py-2.5 sm:py-3 bg-gradient-to-r from-cyan-500 via-[#00f3ff] to-cyan-400 hover:from-cyan-400 hover:to-cyan-300 active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-black text-xs sm:text-sm rounded-2xl shadow-[0_0_25px_rgba(0,243,255,0.45)] hover:shadow-[0_0_35px_rgba(0,243,255,0.7)] border border-cyan-200 transition-all cursor-pointer min-h-[42px]"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-slate-950 stroke-[2.5]" />
                  <span>Generating...</span>
                </>
              ) : (
                <>
                  <PlayvearIcon className="w-4 h-4 group-hover:scale-110 transition-transform duration-200" />
                  <span className="tracking-wide">Generate Voice</span>
                </>
              )}
            </button>
          </div>

          {/* Small "New" text button on the right side of Generate button */}
          {audioUrl && (
            <button
              id="reset-new-screen-btn"
              type="button"
              onClick={handleResetToNew}
              className="text-xs font-bold text-cyan-300 hover:text-white cursor-pointer transition-colors p-2 bg-[#0a0e18] hover:bg-cyan-950/40 border border-cyan-500/40 hover:border-cyan-300 rounded-xl select-none shrink-0 min-h-[42px] px-3.5 flex items-center justify-center shadow-[0_0_12px_rgba(0,243,255,0.15)] active:scale-95"
            >
              New
            </button>
          )}
        </div>

        {/* Voice Play Layout & Action Links */}
        {audioUrl && (
          <div id="result-audio-container" className="w-full mt-2">
            <AudioPlayer
              key={audioUrl}
              audioUrl={audioUrl}
              fallbackDataUri={audioDataUriRef.current || undefined}
              audioBase64={audioBase64Ref.current || undefined}
              initialDuration={audioDuration}
              audioFormat={audioFormat}
              characterId={selectedCharacter}
              scriptText={script}
              onDownloadRaw={handleDownload}
            />

            {/* Compact Action Bridges to Step 2 & Step 3 */}
            <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const characterObj = CHARACTERS.find((c) => c.id === selectedCharacter);
                  const charLabel = characterObj?.name || selectedCharacter;
                  const audioName = `Voice (${charLabel})`;
                  const audioPayload = audioDataUriRef.current || audioUrl || '';
                  setStep2AudioData({
                    audio: audioPayload,
                    name: audioName,
                    script: script.trim(),
                  });
                  window.dispatchEvent(
                    new CustomEvent('playvear-set-step2-audio', {
                      detail: {
                        audio: audioPayload,
                        name: audioName,
                        script: script.trim(),
                        character: selectedCharacter,
                      },
                    })
                  );
                  setActiveMainTab('step2_video');
                }}
                className="py-1.5 px-2.5 rounded-lg bg-gradient-to-r from-fuchsia-950/75 to-purple-950/75 hover:from-fuchsia-900/85 hover:to-purple-900/85 border border-fuchsia-500/45 text-fuchsia-200 text-[11px] font-semibold leading-tight transition-all flex items-center justify-center gap-1 cursor-pointer shadow-sm active:scale-98"
              >
                <span>Create Presenter Video</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const fileName = generatePlayVearFileName(script, audioFormat);
                  const activeVoiceScript = (generatedVoiceScriptRef.current || script).trim();
                  setPendingStep3Voice({
                    id: Date.now(),
                    audioUrl: audioUrl || undefined,
                    dataUri: audioDataUriRef.current || undefined,
                    audioBase64: audioBase64Ref.current || undefined,
                    format: audioFormat,
                    fileName,
                    duration: audioDuration,
                    autoMotionExplainer: true,
                    scriptText: activeVoiceScript || undefined,
                    wordTimestamps:
                      generatedVoiceTimestampsRef.current && generatedVoiceTimestampsRef.current.length > 0
                        ? generatedVoiceTimestampsRef.current
                        : undefined,
                  });
                  setActiveMainTab('step3_autocaption');
                }}
                className="py-1.5 px-2.5 rounded-lg bg-gradient-to-r from-cyan-950/80 to-teal-950/80 hover:from-cyan-900/85 hover:to-teal-900/85 border border-cyan-500/45 text-cyan-200 text-[11px] font-semibold leading-tight transition-all flex items-center justify-center gap-1 cursor-pointer shadow-sm active:scale-98"
              >
                <span>Create Motion Explainer without Face</span>
              </button>
            </div>
          </div>
        )}
        </>
        )}
        </main>
      )}

      {/* Step 2: Video Generator View (Identical architecture, design, and layout) */}
      {activeMainTab === 'step2_video' && (
        <div className="flex-1 w-full pb-14 sm:pb-16">
          <VideoGeneratorScreen
            onOpenVoiceGenerator={() => setActiveMainTab('step1_voice')}
            initialAudio={step2AudioData?.audio}
            initialAudioName={step2AudioData?.name}
            initialScript={step2AudioData?.script}
            userCredit={userCredit}
            hasActiveAccessPass={accessPassStatus.isActive}
            accessPassTierRank={accessPassStatus.tierRank}
            onOpenAccessPass={() => setShowAccessPassModal(true)}
          />
        </div>
      )}

      {/* Step 3: Auto Caption View (Original repository code & layout preserved verbatim) */}
      {activeMainTab === 'step3_autocaption' && (
        <div className="flex-1 w-full pb-16 sm:pb-20">
          <AutoCaptionScreen
            userId={googleUser?.uid}
            userEmail={googleUser?.email}
            userCredits={userCredit}
            hasActiveAccessPass={accessPassStatus.isActive}
            accessPassTierRank={accessPassStatus.tierRank}
            onOpenAccessPass={() => setShowAccessPassModal(true)}
            autoCaptionFreeUsed={autoCaptionFreeUsed}
            autoCaptionRate={pricingSettings.autoCaptionRate}
            autoCaptionCostRate={pricingSettings.autoCaptionCostRate}
            autoCaptionFreeCostRate={pricingSettings.autoCaptionFreeCostRate}
            autoCaptionOverlayRate={pricingSettings.autoCaptionOverlayRate}
            autoCaptionVideoOverlayRate={pricingSettings.autoCaptionVideoOverlayRate}
            autoCaptionAiRate={pricingSettings.autoCaptionAiRate}
            autoCaptionAiRegenRate={pricingSettings.autoCaptionAiRegenRate}
            autoCaptionAiRegenCostRate={pricingSettings.autoCaptionAiRegenCostRate}
            onFreeUsedIncrement={(nextCount) => setAutoCaptionFreeUsed(nextCount)}
            onOpenAddCredits={() => setShowCreditsModal(true)}
            onOpenAuthModal={() => {
              authIntentRef.current = 'general';
              setShowGoogleAuthModal(true);
            }}
            pendingRecentProject={pendingRecentProject}
            onRecentProjectRestored={() => setPendingRecentProject(null)}
            pendingVoiceImport={pendingStep3Voice}
            onConsumedVoiceImport={() => setPendingStep3Voice(null)}
          />
        </div>
      )}

      {/* Character Replace View (Kling 4.0 Clean-Core Video-to-Video Replacement) */}
      {activeMainTab === 'character_replace' && (
        <div className="flex-1 w-full min-h-0 flex flex-col overflow-hidden pb-14 sm:pb-16">
          <CharacterReplaceScreen
            userCredit={userCredit}
            googleUser={googleUser}
            hasActiveAccessPass={accessPassStatus.isActive}
            accessPassTierRank={accessPassStatus.tierRank}
            onOpenAccessPass={() => setShowAccessPassModal(true)}
            onOpenAuthModal={() => {
              authIntentRef.current = 'general';
              setShowGoogleAuthModal(true);
            }}
            onOpenCreditsModal={() => setShowCreditsModal(true)}
            klingRate={pricingSettings.klingRate || 17.6}
            kling1080pRate={pricingSettings.kling1080pRate || 26.4}
          />
        </div>
      )}



      {/* Voice & Video History Modal */}
      {isHistoryOpen && (
        <HistoryModal
          isOpen={isHistoryOpen}
          onClose={() => setIsHistoryOpen(false)}
          historyItems={historyItems}
          onDeleteItem={handleDeleteHistoryItem}
          onClearAll={handleClearAllHistory}
          onSelectScript={handleSelectHistoryScript}
          onSelectVoiceToMotionGraphics={handleSelectHistoryVoiceToMotionGraphics}
          videoHistoryItems={videoHistoryItems}
          onDeleteVideoItem={handleDeleteVideoItem}
          onClearAllVideos={handleClearAllVideos}
          defaultTab={activeMainTab === 'step2_video' || activeMainTab === 'step3_autocaption' ? 'video' : 'voice'}
        />
      )}

      {/* Recent Projects Modal (Auto Caption max 3 saved sessions) */}
      {isRecentProjectsOpen && (
        <RecentProjectsModal
          isOpen={isRecentProjectsOpen}
          onClose={() => setIsRecentProjectsOpen(false)}
          userId={googleUser?.uid ?? null}
          onOpenProject={(loadedProject) => {
            setPendingRecentProject(loadedProject);
            setActiveMainTab('step3_autocaption');
          }}
        />
      )}

      {/* Admin Panel & Quota Tracker Modal */}
      {showCartesiaKeyModal && (
        <AdminPanelModal
          isOpen={showCartesiaKeyModal}
          onClose={() => setShowCartesiaKeyModal(false)}
          paidApiKey={cartesiaPaidApiKey}
          onSavePaidApiKey={(key) => {
            setCartesiaPaidApiKey(key);
            try {
              localStorage.setItem('playvear_cartesia_paid_api_key', key);
            } catch (e) {
              console.warn('Could not save cartesia paid key to localStorage:', e);
            }
            loadCartesiaVoices();
          }}
          userEmail={googleUser?.email || ''}
        />
      )}

      {/* Voice Cloning Modal */}
      {showVoiceCloneModal && (
        <VoiceCloningModal
          isOpen={showVoiceCloneModal}
          onClose={() => setShowVoiceCloneModal(false)}
          cartesiaPaidApiKey={cartesiaPaidApiKey}
          currentUser={googleUser}
          hasActiveAccessPass={accessPassStatus.isActive}
          onOpenAccessPass={() => {
            setShowVoiceCloneModal(false);
            setShowAccessPassModal(true);
          }}
          onSavePaidApiKey={(key: string) => {
            setCartesiaPaidApiKey(key);
            try {
              localStorage.setItem('playvear_cartesia_paid_api_key', key);
            } catch (e) {
              console.warn('Could not save cartesia paid key to localStorage:', e);
            }
            loadCartesiaVoices();
          }}
          clonedVoices={clonedVoices}
          onVoiceCloned={(newVoice) => {
            setClonedVoices((prev) => {
              const exists = prev.some((v) => v.id === newVoice.id);
              const updated = exists ? prev : [newVoice, ...prev];
              if (googleUser?.uid) {
                try {
                  localStorage.setItem(`playvear_v4_voices_${googleUser.uid}`, JSON.stringify(updated));
                } catch (e) {
                  console.warn('Could not save cloned voices:', e);
                }
              }
              return updated;
            });
            setSelectedClonedVoiceId(newVoice.id);
            setEngineMode('v4');
          }}
          onDeleteVoice={(id) => {
            setClonedVoices((prev) => {
              const updated = prev.filter((v) => v.id !== id);
              if (googleUser?.uid) {
                try {
                  localStorage.setItem(`playvear_v4_voices_${googleUser.uid}`, JSON.stringify(updated));
                } catch (e) {
                  console.warn('Could not save cloned voices:', e);
                }
              } else {
                try {
                  localStorage.setItem('playvear_v4_voices_guest', JSON.stringify(updated));
                } catch {}
              }
              return updated;
            });
            setSelectedClonedVoiceId((prev) => {
              if (prev === id) {
                const remaining = clonedVoices.filter((v) => v.id !== id);
                return remaining.length > 0 ? remaining[0].id : null;
              }
              return prev;
            });
          }}
          selectedClonedVoiceId={selectedClonedVoiceId}
          onSelectClonedVoice={(id) => setSelectedClonedVoiceId(id)}
        />
      )}

      {/* Google Authentication Modal */}
      {showGoogleAuthModal && (
        <GoogleAuthModal
          isOpen={showGoogleAuthModal}
          onClose={() => setShowGoogleAuthModal(false)}
          currentUser={googleUser}
          onLoginSuccess={(user) => {
            setGoogleUser(user);
            setShowGoogleAuthModal(false);
            if (authIntentRef.current === 'voice_clone') {
              setShowVoiceCloneModal(true);
            }
            authIntentRef.current = null;
          }}
          onLogout={handleFullSignOut}
        />
      )}

      {/* Bottom Navigation Bar */}
      <nav
        id="bottom-navigation-bar"
        className="fixed bottom-0 left-0 right-0 z-50 bg-[#080c14]/95 backdrop-blur-2xl border-t border-cyan-500/25 px-2 py-1.5 shadow-[0_-4px_25px_rgba(0,0,0,0.7)]"
      >
        <div className="max-w-lg mx-auto grid grid-cols-4 gap-1 sm:gap-2">
          {/* Tab 1: Step 1 Voice Generator */}
          <button
            id="nav-tab-step1-voice"
            type="button"
            onClick={() => setActiveMainTab('step1_voice')}
            className={`flex flex-col items-center justify-center py-1.5 px-1.5 sm:px-2 rounded-xl transition-all cursor-pointer relative select-none min-h-[36px] active:scale-[0.97] border ${
              activeMainTab === 'step1_voice'
                ? 'bg-gradient-to-r from-cyan-950/80 to-[#0e1728] border-cyan-400/50 text-cyan-200 shadow-[0_0_15px_rgba(0,243,255,0.2)]'
                : 'bg-transparent border-transparent text-stone-400 hover:text-cyan-200 hover:bg-cyan-950/15'
            }`}
          >
            <div className="flex items-center gap-1">
              <span
                className={`w-1.5 h-1.5 rounded-full transition-all ${
                  activeMainTab === 'step1_voice'
                    ? 'bg-cyan-400 shadow-[0_0_8px_#00f3ff] scale-110 animate-pulse'
                    : 'bg-stone-700/40'
                }`}
              />
              <span className="text-[9px] font-bold tracking-wider uppercase opacity-90 font-mono">
                Step 1
              </span>
            </div>
            <span className="text-[10px] sm:text-[11px] font-bold tracking-tight truncate max-w-full">
              Voice
            </span>
          </button>

          {/* Tab 2: Step 2 Video Generator */}
          <button
            id="nav-tab-step2-video"
            type="button"
            onClick={() => setActiveMainTab('step2_video')}
            className={`flex flex-col items-center justify-center py-1.5 px-1.5 sm:px-2 rounded-xl transition-all cursor-pointer relative select-none min-h-[36px] active:scale-[0.97] border ${
              activeMainTab === 'step2_video'
                ? 'bg-gradient-to-r from-cyan-950/40 to-fuchsia-950/70 border-fuchsia-400/50 text-fuchsia-200 shadow-[0_0_15px_rgba(255,0,234,0.2)]'
                : 'bg-transparent border-transparent text-stone-400 hover:text-fuchsia-200 hover:bg-fuchsia-950/15'
            }`}
          >
            <div className="flex items-center gap-1">
              <span
                className={`w-1.5 h-1.5 rounded-full transition-all ${
                  activeMainTab === 'step2_video'
                    ? 'bg-fuchsia-400 shadow-[0_0_8px_#ff00ea] scale-110 animate-pulse'
                    : 'bg-stone-700/40'
                }`}
              />
              <span className="text-[9px] font-bold tracking-wider uppercase opacity-90 font-mono">
                Step 2
              </span>
            </div>
            <span className="text-[10px] sm:text-[11px] font-bold tracking-tight truncate max-w-full">
              Presenter Video
            </span>
          </button>

          {/* Tab 3: Step 3 Auto Caption */}
          <button
            id="nav-tab-step3-autocaption"
            type="button"
            onClick={() => setActiveMainTab('step3_autocaption')}
            className={`flex flex-col items-center justify-center py-1.5 px-1.5 sm:px-2 rounded-xl transition-all cursor-pointer relative select-none min-h-[36px] active:scale-[0.97] border ${
              activeMainTab === 'step3_autocaption'
                ? 'bg-gradient-to-r from-teal-950/70 to-cyan-950/70 border-[#00f5d4]/60 text-[#00f5d4] shadow-[0_0_15px_rgba(0,245,212,0.22)]'
                : 'bg-transparent border-transparent text-stone-400 hover:text-[#00f5d4] hover:bg-teal-950/15'
            }`}
          >
            <div className="flex items-center gap-1">
              <span
                className={`w-1.5 h-1.5 rounded-full transition-all ${
                  activeMainTab === 'step3_autocaption'
                    ? 'bg-[#00f5d4] shadow-[0_0_8px_#00f5d4] scale-110 animate-pulse'
                    : 'bg-stone-700/40'
                }`}
              />
              <span className="text-[9px] font-bold tracking-wider uppercase opacity-90 font-mono">
                Step 3
              </span>
            </div>
            <span className="text-[10px] sm:text-[11px] font-bold tracking-tight truncate max-w-full">
              Caption &amp; Overlay
            </span>
          </button>

          {/* Tab 4: Character Replace */}
          <button
            id="nav-tab-character-replace"
            type="button"
            onClick={() => setActiveMainTab('character_replace')}
            className={`flex flex-col items-center justify-center py-1.5 px-1.5 sm:px-2 rounded-xl transition-all cursor-pointer relative select-none min-h-[36px] active:scale-[0.97] border ${
              activeMainTab === 'character_replace'
                ? 'bg-gradient-to-r from-emerald-950/50 via-teal-950/60 to-cyan-950/70 border-emerald-400/60 text-emerald-200 shadow-[0_0_15px_rgba(16,185,129,0.25)]'
                : 'bg-transparent border-transparent text-stone-400 hover:text-emerald-300 hover:bg-emerald-950/15'
            }`}
          >
            <div className="flex items-center gap-1">
              <span
                className={`w-1.5 h-1.5 rounded-full transition-all ${
                  activeMainTab === 'character_replace'
                    ? 'bg-emerald-400 shadow-[0_0_8px_#10b981] scale-110 animate-pulse'
                    : 'bg-stone-700/40'
                }`}
              />
              <span className="text-[9px] font-bold tracking-wider uppercase opacity-90 font-mono">
                Character
              </span>
            </div>
            <span className="text-[10px] sm:text-[11px] font-bold tracking-tight truncate max-w-full">
              Replace
            </span>
          </button>
        </div>
      </nav>

      {/* Double Tap Exit Toast Notification */}
      {showExitToast && (
        <div
          id="exit-toast-notification"
          className="fixed bottom-16 sm:bottom-20 left-1/2 -translate-x-1/2 z-[999999] bg-[#141a26]/95 border border-cyan-500/40 text-stone-200 px-4 py-2 rounded-full shadow-2xl backdrop-blur-md text-xs font-medium tracking-wide animate-in fade-in slide-in-from-bottom-3 duration-150 flex items-center gap-2 pointer-events-none whitespace-nowrap"
        >
          <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
          <span>Press back again to exit</span>
        </div>
      )}
      {/* Credits Modal - only mounted when showCreditsModal is true to guarantee fresh mount on Deposit tab */}
      {googleUser && showCreditsModal && (
        <CreditsModal
          isOpen={true}
          onClose={() => setShowCreditsModal(false)}
          userId={googleUser.uid || ''}
          userEmail={googleUser.email || ''}
          hasActiveAccessPass={accessPassStatus.isActive}
        />
      )}

      {/* Access Pass Modal */}
      {googleUser && showAccessPassModal && (
        <AccessPassModal
          isOpen={true}
          onClose={() => setShowAccessPassModal(false)}
          userId={googleUser.uid || ''}
          userCredits={userCredit}
          accessPassStatus={accessPassStatus}
          onOpenAddCredits={() => setShowCreditsModal(true)}
        />
      )}
    </div>
  );
}
