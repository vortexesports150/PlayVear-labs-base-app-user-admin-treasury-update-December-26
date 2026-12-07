import React, { useState, useEffect, useRef } from 'react';
import {
  Video,
  Square,
  Mic,
  X,
  RotateCcw,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Loader2,
  Trash2,
  Sun,
  RefreshCw,
  ArrowLeft,
  ArrowRight,
  User,
} from 'lucide-react';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import {
  saveUserVerifiedFace,
  clearUserVerifiedFace,
  CURRENT_VERIFIED_FACE_VERSION,
  VerifiedFaceData,
} from '../../lib/firebase';
import {
  verifyConsentVideoWithServer,
  ConsentVideoVerificationResult,
} from '../../utils/biometricVerification';
import {
  clearMediaPermissionGrant,
  markMediaPermissionsGranted,
} from '../../utils/mediaPermissions';
import { getApiUrl } from '../../utils/apiUrl';

interface BiometricVerificationModalProps {
  isOpen: boolean;
  userId: string;
  userEmail?: string;
  existingVerifiedFace?: VerifiedFaceData | null;
  onClose: () => void;
  onVerified: (faceData: VerifiedFaceData) => void;
  onCleared?: () => void;
}

type VerificationPhase = 'ready' | 'recording' | 'verifying' | 'result' | 'success';
type ScriptLanguage = 'bn' | 'en';
type AngleCue = 'front' | 'left' | 'right' | 'done';

const MAX_RECORD_SECONDS = 30;
const MIN_BRIGHTNESS_LUMA = 38;
const FRONT_YAW_MAX = 0.09; // Must look straight within ~±8°
const TURN_YAW_THRESHOLD = 0.155; // Must genuinely turn head ~15°–35° left/right
const TURN_YAW_MAX = 0.62;

let sharedLandmarkerPromise: Promise<FaceLandmarker> | null = null;
let lastGlobalVideoTimestampMs = 0;

const isBenignMediaPipeInfoLog = (args: unknown[]): boolean => {
  const joined = args.map((a) => (typeof a === 'string' ? a : String(a ?? ''))).join(' ');
  return (
    /Created TensorFlow Lite XNNPACK delegate/i.test(joined) ||
    /^INFO:\s*Created TensorFlow Lite/i.test(joined)
  );
};

async function withSuppressedTfliteInfoLogs<T>(fn: () => Promise<T>): Promise<T> {
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    if (isBenignMediaPipeInfoLog(args)) {
      console.info(...args);
      return;
    }
    origError.apply(console, args);
  };
  try {
    return await fn();
  } finally {
    console.error = origError;
  }
}

async function createLandmarkerFromWasmBase(wasmBaseUrl: string, modelAssetPath: string): Promise<FaceLandmarker> {
  const vision = await FilesetResolver.forVisionTasks(wasmBaseUrl);
  // Prefer CPU (XNNPACK WASM SIMD) first so MediaPipe's WebGL GPU delegate never locks
  // or stalls the live <video> decode surface on mobile/desktop GPUs or inside iframes.
  try {
    return await FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath,
        delegate: 'CPU',
      },
      runningMode: 'VIDEO',
      numFaces: 2,
      minFaceDetectionConfidence: 0.55,
      minFacePresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    });
  } catch {
    return await FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath,
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numFaces: 2,
      minFaceDetectionConfidence: 0.55,
      minFacePresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    });
  }
}

async function getSharedFaceLandmarker(): Promise<FaceLandmarker> {
  if (!sharedLandmarkerPromise) {
    sharedLandmarkerPromise = withSuppressedTfliteInfoLogs(async () => {
      try {
        return await createLandmarkerFromWasmBase('/mediapipe/wasm', '/mediapipe/face_landmarker.task');
      } catch (localErr) {
        const backendOrigin = getApiUrl('/api/health').replace(/\/api\/health$/, '');
        if (backendOrigin && /^https?:\/\//i.test(backendOrigin)) {
          return await createLandmarkerFromWasmBase(
            `${backendOrigin}/mediapipe/wasm`,
            '/mediapipe/face_landmarker.task'
          );
        }
        throw localErr;
      }
    }).catch((err) => {
      sharedLandmarkerPromise = null;
      throw err;
    });
  }
  return sharedLandmarkerPromise;
}

type LivePoseStatus =
  | 'ok'
  | 'no_face'
  | 'multiple_faces'
  | 'too_far'
  | 'off_center';

interface LivePoseMetrics {
  status: LivePoseStatus;
  yawRatio: number; // Negative = turned toward LEFT side of mirrored screen; Positive = turned toward RIGHT side
  hint: string;
}

function evaluateMirroredHeadPose(landmarksList: Array<Array<{ x: number; y: number; z: number }>>): LivePoseMetrics {
  if (!landmarksList || landmarksList.length === 0) {
    return { status: 'no_face', yawRatio: 0, hint: 'ক্যামেরার ভেতর মুখ রাখুন' };
  }
  if (landmarksList.length > 1) {
    return { status: 'multiple_faces', yawRatio: 0, hint: 'শুধু ১ জন ক্যামেরার সামনে থাকুন' };
  }

  const pts = landmarksList[0];
  const nose = pts[1];
  const cheekA = pts[234];
  const cheekB = pts[454];
  const eyeA = pts[33];
  const eyeB = pts[263];
  if (!nose || !cheekA || !cheekB || !eyeA || !eyeB) {
    return { status: 'no_face', yawRatio: 0, hint: 'মুখ স্পষ্টভাবে দেখান' };
  }

  // Video UI uses scale-x-[-1], so mirrored screenX = 1 - rawX
  const cheek1ScreenX = 1 - cheekA.x;
  const cheek2ScreenX = 1 - cheekB.x;
  const minCheekX = Math.min(cheek1ScreenX, cheek2ScreenX);
  const maxCheekX = Math.max(cheek1ScreenX, cheek2ScreenX);
  const faceWidth = maxCheekX - minCheekX;

  if (faceWidth < 0.16) {
    return { status: 'too_far', yawRatio: 0, hint: 'ক্যামেরার আরেকটু কাছে আসুন' };
  }

  const noseScreenX = 1 - nose.x;
  const noseY = nose.y;
  if (noseScreenX < 0.14 || noseScreenX > 0.86 || noseY < 0.15 || noseY > 0.85) {
    return { status: 'off_center', yawRatio: 0, hint: 'মুখ বৃত্তের মাঝখানে রাখুন' };
  }

  const midCheekX = (minCheekX + maxCheekX) / 2;
  const midEyeX = ((1 - eyeA.x) + (1 - eyeB.x)) / 2;
  const anchorMidX = midCheekX * 0.65 + midEyeX * 0.35;
  const yawRatio = (noseScreenX - anchorMidX) / Math.max(0.08, faceWidth);

  return {
    status: 'ok',
    yawRatio,
    hint: '',
  };
}

const DIGIT_WORDS: Record<number, { en: string; bn: string; bnDigit: string }> = {
  0: { en: 'Zero', bn: 'শূন্য', bnDigit: '০' },
  1: { en: 'One', bn: 'এক', bnDigit: '১' },
  2: { en: 'Two', bn: 'দুই', bnDigit: '২' },
  3: { en: 'Three', bn: 'তিন', bnDigit: '৩' },
  4: { en: 'Four', bn: 'চার', bnDigit: '৪' },
  5: { en: 'Five', bn: 'পাঁচ', bnDigit: '৫' },
  6: { en: 'Six', bn: 'ছয়', bnDigit: '৬' },
  7: { en: 'Seven', bn: 'সাত', bnDigit: '৭' },
  8: { en: 'Eight', bn: 'আট', bnDigit: '৮' },
  9: { en: 'Nine', bn: 'নয়', bnDigit: '৯' },
};

function generateChallengeDigits(): number[] {
  const digits: number[] = [];
  while (digits.length < 4) {
    const d = Math.floor(Math.random() * 9) + 1;
    if (digits.length >= 1 && digits[digits.length - 1] === d) continue;
    digits.push(d);
  }
  return digits;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode recorded audio.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

function captureVideoFramePair(
  video: HTMLVideoElement,
  isPrimaryFront: boolean
): { analysisUrl: string; storageUrl: string; meanLuma: number } | null {
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
  const vw = video.videoWidth;
  const vh = video.videoHeight;

  // Compact yet crisp storage size so all 3 angles together stay ~110-160 KB (well under Firestore 1 MiB cap)
  const storeMaxDim = isPrimaryFront ? 576 : 512;
  const storeQuality = isPrimaryFront ? 0.85 : 0.82;
  const stScale = Math.min(1, storeMaxDim / Math.max(vw, vh));
  const stW = Math.max(128, Math.round(vw * stScale));
  const stH = Math.max(128, Math.round(vh * stScale));
  const stCanvas = document.createElement('canvas');
  stCanvas.width = stW;
  stCanvas.height = stH;
  const stCtx = stCanvas.getContext('2d');
  if (!stCtx) return null;
  stCtx.drawImage(video, 0, 0, stW, stH);
  const storageUrl = stCanvas.toDataURL('image/jpeg', storeQuality);

  // 384px compact frame keeps Groq Vision well below 7,000 ITPM while remaining crystal clear for head-angle & spoof checks
  const anScale = Math.min(1, 384 / Math.max(vw, vh));
  const anW = Math.max(128, Math.round(vw * anScale));
  const anH = Math.max(128, Math.round(vh * anScale));
  const anCanvas = document.createElement('canvas');
  anCanvas.width = anW;
  anCanvas.height = anH;
  const anCtx = anCanvas.getContext('2d');
  if (!anCtx) return null;
  anCtx.drawImage(stCanvas, 0, 0, anW, anH);
  const analysisUrl = anCanvas.toDataURL('image/jpeg', 0.78);

  // Real luminance check to block pitch-dark captures
  const lumaCanvas = document.createElement('canvas');
  lumaCanvas.width = 64;
  lumaCanvas.height = 64;
  const lCtx = lumaCanvas.getContext('2d', { willReadFrequently: true });
  let meanLuma = 120;
  if (lCtx) {
    lCtx.drawImage(anCanvas, 0, 0, 64, 64);
    const px = lCtx.getImageData(0, 0, 64, 64).data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) {
      sum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    }
    meanLuma = sum / (64 * 64);
  }

  return { analysisUrl, storageUrl, meanLuma };
}

export function BiometricVerificationModal({
  isOpen,
  userId,
  existingVerifiedFace,
  onClose,
  onVerified,
  onCleared,
}: BiometricVerificationModalProps) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [hasAudioTrack, setHasAudioTrack] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isEnablingMic, setIsEnablingMic] = useState(false);

  const [phase, setPhase] = useState<VerificationPhase>('ready');
  const [language, setLanguage] = useState<ScriptLanguage>('bn');
  const [challengeDigits, setChallengeDigits] = useState<number[]>(() => generateChallengeDigits());

  // Live pre-flight status & real-time 3D FaceLandmarker tracking
  const [isTooDark, setIsTooDark] = useState(false);
  const [isLandmarkerReady, setIsLandmarkerReady] = useState(false);
  const [landmarkerError, setLandmarkerError] = useState<string | null>(null);
  const [livePoseHint, setLivePoseHint] = useState<string | null>(null);
  const [turnBarPercent, setTurnBarPercent] = useState(0);
  const [faceDetectedLive, setFaceDetectedLive] = useState(false);

  // 3-Angle Hybrid Consent Recording state (Front -> Slight Left -> Slight Right)
  const [elapsedSec, setElapsedSec] = useState(0);
  const [canStopEarly, setCanStopEarly] = useState(false);
  const [activeAngleCue, setActiveAngleCue] = useState<AngleCue>('front');
  const [capturedAngles, setCapturedAngles] = useState<{
    front: boolean;
    left: boolean;
    right: boolean;
  }>({ front: false, left: false, right: false });

  // Verification outcome
  const [verificationResult, setVerificationResult] =
    useState<ConsentVideoVerificationResult | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isClearing, setIsClearing] = useState(false);
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioBarRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoOnlyStreamRef = useRef<MediaStream | null>(null);
  const cameraSessionIdRef = useRef<number>(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const analysisAnglesRef = useRef<Array<string | null>>([null, null, null]); // [front, left, right]
  const storageAnglesRef = useRef<Array<string | null>>([null, null, null]);
  const angleLumasRef = useRef<Array<number | null>>([null, null, null]);
  const recordStartedAtRef = useRef<number>(0);
  const discardRecordingRef = useRef<boolean>(false);
  const stoppingRef = useRef<boolean>(false);

  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const landmarkerInitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lumaIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const lastAudioDrawAtRef = useRef<number>(0);
  const poseAnimRef = useRef<number | null>(null);
  const poseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const lastPoseDetectAtRef = useRef<number>(0);
  const poseIntervalMsRef = useRef<number>(135);
  const lastFaceDetectedRef = useRef<boolean>(false);
  const lastPoseHintRef = useRef<string | null>(null);
  const lastTurnBarPercentRef = useRef<number>(0);
  const lastIsTooDarkRef = useRef<boolean>(false);
  const phaseRef = useRef<VerificationPhase>(phase);
  const activeCueRef = useRef<AngleCue>('front');
  const poseHoldCountRef = useRef<number>(0);
  const isTooDarkRef = useRef<boolean>(false);
  const isOpenRef = useRef<boolean>(isOpen);
  const challengeDigitsRef = useRef<number[]>(challengeDigits);
  const languageRef = useRef<ScriptLanguage>(language);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    isTooDarkRef.current = isTooDark;
  }, [isTooDark]);

  useEffect(() => {
    challengeDigitsRef.current = challengeDigits;
  }, [challengeDigits]);

  useEffect(() => {
    languageRef.current = language;
  }, [language]);

  const clearRecordingTimers = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (autoStopTimerRef.current) {
      clearTimeout(autoStopTimerRef.current);
      autoStopTimerRef.current = null;
    }
  };

  const abortActiveRecording = () => {
    clearRecordingTimers();
    discardRecordingRef.current = true;
    stoppingRef.current = false;
    if (mediaRecorderRef.current) {
      try {
        if (mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {}
      mediaRecorderRef.current = null;
    }
    audioChunksRef.current = [];
    analysisAnglesRef.current = [null, null, null];
    storageAnglesRef.current = [null, null, null];
    angleLumasRef.current = [null, null, null];
    activeCueRef.current = 'front';
    poseHoldCountRef.current = 0;
    lastPoseHintRef.current = null;
    lastTurnBarPercentRef.current = 0;
    setElapsedSec(0);
    setCanStopEarly(false);
    setActiveAngleCue('front');
    setCapturedAngles({ front: false, left: false, right: false });
    setLivePoseHint(null);
    setTurnBarPercent(0);
  };

  const stopCamera = () => {
    cameraSessionIdRef.current += 1;
    abortActiveRecording();
    if (landmarkerInitTimerRef.current) {
      clearTimeout(landmarkerInitTimerRef.current);
      landmarkerInitTimerRef.current = null;
    }
    if (poseAnimRef.current) {
      cancelAnimationFrame(poseAnimRef.current);
      poseAnimRef.current = null;
    }
    if (lumaIntervalRef.current) {
      clearInterval(lumaIntervalRef.current);
      lumaIntervalRef.current = null;
    }
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    analyserRef.current = null;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.onended = null;
          track.stop();
        } catch {}
      });
      streamRef.current = null;
    }
    videoOnlyStreamRef.current = null;
    if (videoRef.current) {
      videoRef.current.onloadedmetadata = null;
      videoRef.current.srcObject = null;
    }
    if (audioBarRef.current) {
      audioBarRef.current.style.width = '5%';
    }
    lastFaceDetectedRef.current = false;
    lastIsTooDarkRef.current = false;
    setFaceDetectedLive(false);
    setIsTooDark(false);
    setStream(null);
    setHasAudioTrack(false);
  };

  const attachAudioMeter = (mediaStream: MediaStream) => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    analyserRef.current = null;

    const liveAudioTracks = mediaStream.getAudioTracks().filter((t) => t.readyState === 'live');
    setHasAudioTrack(liveAudioTracks.length > 0);
    if (liveAudioTracks.length === 0) return;

    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        const audioCtx = new AudioCtx();
        audioContextRef.current = audioCtx;
        const audioOnlyStream = new MediaStream(liveAudioTracks);
        const source = audioCtx.createMediaStreamSource(audioOnlyStream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        analyserRef.current = analyser;

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const checkVolume = (now: number) => {
          if (!analyserRef.current || !isOpenRef.current) return;
          animFrameRef.current = requestAnimationFrame(checkVolume);

          if (
            document.hidden ||
            phaseRef.current === 'verifying' ||
            phaseRef.current === 'success'
          ) {
            return;
          }
          // Throttle DOM bar updates (~14 FPS) without triggering React re-renders
          if (now - lastAudioDrawAtRef.current < 70) return;
          lastAudioDrawAtRef.current = now;

          analyserRef.current.getByteFrequencyData(dataArray);
          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
          const avg = sum / dataArray.length;
          const level = Math.min(100, Math.round((avg / 110) * 100));
          const bar = audioBarRef.current;
          if (bar) {
            bar.style.width = `${Math.max(5, level)}%`;
            bar.style.backgroundColor = level > 12 ? '#34d399' : '#475569';
          }
        };
        animFrameRef.current = requestAnimationFrame(checkVolume);
      }
    } catch (audioErr) {
      console.warn('Audio analyzer warning:', audioErr);
    }
  };

  const startBrightnessMonitor = (sessionId: number) => {
    if (lumaIntervalRef.current) {
      clearInterval(lumaIntervalRef.current);
      lumaIntervalRef.current = null;
    }
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 48;
    probeCanvas.height = 48;
    const pCtx = probeCanvas.getContext('2d', { willReadFrequently: true });
    if (!pCtx) return;

    lumaIntervalRef.current = setInterval(() => {
      if (
        cameraSessionIdRef.current !== sessionId ||
        !isOpenRef.current ||
        !streamRef.current ||
        document.hidden ||
        phaseRef.current === 'verifying' ||
        phaseRef.current === 'success'
      ) {
        return;
      }
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth) return;

      // Auto-recover if browser paused the live camera element unexpectedly
      if (video.paused && !video.ended) {
        video.play().catch(() => {});
      }

      pCtx.drawImage(video, 0, 0, 48, 48);
      const data = pCtx.getImageData(0, 0, 48, 48).data;
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) {
        sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      }
      const tooDark = sum / (48 * 48) < MIN_BRIGHTNESS_LUMA;
      if (tooDark !== lastIsTooDarkRef.current) {
        lastIsTooDarkRef.current = tooDark;
        setIsTooDark(tooDark);
      }
    }, 450);
  };

  const startCamera = async () => {
    try {
      stopCamera();
      const sessionId = cameraSessionIdRef.current;
      setCameraError(null);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError(
          'এই ব্রাউজারে লাইভ ক্যামেরা সাপোর্ট করছে না। অনুগ্রহ করে HTTPS-এ Chrome বা Safari ব্যবহার করুন।'
        );
        return;
      }

      let mediaStream: MediaStream | null = null;
      let lastErr: any = null;

      const constraintAttempts: MediaStreamConstraints[] = [
        {
          video: {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 24, max: 30 },
          },
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        },
        {
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: true,
        },
        { video: { facingMode: 'user' }, audio: true },
        { video: { facingMode: 'user' }, audio: false },
        { video: true, audio: false },
      ];

      for (let i = 0; i < constraintAttempts.length; i++) {
        const constraints = constraintAttempts[i];
        if (cameraSessionIdRef.current !== sessionId || !isOpenRef.current) {
          return;
        }
        try {
          mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
          break;
        } catch (attemptErr: any) {
          lastErr = attemptErr;
          const errName = attemptErr?.name || '';
          const isPermDenied =
            errName === 'NotAllowedError' || errName === 'PermissionDeniedError';
          if (isPermDenied) {
            if (!constraints.audio) {
              break;
            }
            const videoOnlyIdx = constraintAttempts.findIndex((c, idx) => idx > i && !c.audio);
            if (videoOnlyIdx !== -1) {
              i = videoOnlyIdx - 1;
            } else {
              break;
            }
          }
        }
      }

      if (cameraSessionIdRef.current !== sessionId || !isOpenRef.current) {
        if (mediaStream) {
          mediaStream.getTracks().forEach((track) => track.stop());
        }
        return;
      }

      if (!mediaStream) {
        throw lastErr || new Error('Unable to access camera');
      }

      const videoTracks = mediaStream.getVideoTracks();
      if (videoTracks.length === 0) {
        mediaStream.getTracks().forEach((track) => track.stop());
        throw new Error('No live video track available');
      }

      markMediaPermissionsGranted({
        cam: true,
        mic: mediaStream.getAudioTracks().length > 0,
      });

      videoTracks[0].onended = () => {
        if (cameraSessionIdRef.current === sessionId && isOpenRef.current) {
          stopCamera();
          setCameraError('ক্যামেরা সংযোগ বিচ্ছিন্ন হয়ে গেছে। আবার চালু করতে Retry চাপুন।');
        }
      };

      streamRef.current = mediaStream;
      setStream(mediaStream);

      // Keep <video>.srcObject strictly video-only so enabling/mutating mic tracks
      // never pauses or stalls live video frame playback.
      const videoOnlyStream = new MediaStream(videoTracks);
      videoOnlyStreamRef.current = videoOnlyStream;

      const videoEl = videoRef.current;
      if (videoEl) {
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.srcObject = videoOnlyStream;
        videoEl.onloadedmetadata = () => {
          if (cameraSessionIdRef.current === sessionId && isOpenRef.current) {
            videoEl.play().catch(() => {});
          }
        };
        videoEl.play().catch(() => {});
      }

      attachAudioMeter(mediaStream);
      startBrightnessMonitor(sessionId);
      startHeadPoseLoop(sessionId);
    } catch (err: any) {
      const errName = err?.name || '';
      const errMsg = String(err?.message || '').toLowerCase();
      if (
        errName === 'NotAllowedError' ||
        errName === 'PermissionDeniedError' ||
        errMsg.includes('permission') ||
        errMsg.includes('denied')
      ) {
        clearMediaPermissionGrant('both');
        setCameraError(
          'ক্যামেরা ও মাইক্রোফোন পারমিশন ব্লক করা আছে। ব্রাউজারের অ্যাড্রেস বারের Lock/Settings আইকন এবং আপনার ডিভাইসের Settings → Apps → Browser → Permissions থেকে Camera ও Microphone Allow করে "আবার চেষ্টা করুন" চাপুন।'
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setCameraError('কোনো ক্যামেরা পাওয়া যায়নি। ক্যামেরা সংযুক্ত করে Retry চাপুন।');
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setCameraError('আপনার ক্যামেরা অন্য কোনো অ্যাপে চালু আছে। সেটি বন্ধ করে Retry চাপুন।');
      } else {
        setCameraError('লাইভ ক্যামেরা চালু করা যায়নি। পারমিশন দিয়ে আবার চেষ্টা করুন।');
      }
    }
  };

  const enableMicrophoneTrack = async () => {
    if (isEnablingMic) return;
    const sessionId = cameraSessionIdRef.current;
    setIsEnablingMic(true);
    setActionError(null);
    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const [newAudioTrack] = audioStream.getAudioTracks();
      if (!newAudioTrack) {
        audioStream.getTracks().forEach((t) => t.stop());
        setActionError('মাইক্রোফোন পাওয়া যায়নি। অনুগ্রহ করে মাইক্রোফোন পারমিশন দিন।');
        return;
      }
      if (cameraSessionIdRef.current !== sessionId || !isOpenRef.current || !streamRef.current) {
        audioStream.getTracks().forEach((t) => t.stop());
        return;
      }
      markMediaPermissionsGranted({ mic: true });
      streamRef.current.getAudioTracks().forEach((t) => {
        try {
          streamRef.current?.removeTrack(t);
          t.stop();
        } catch {}
      });
      streamRef.current.addTrack(newAudioTrack);
      attachAudioMeter(streamRef.current);
    } catch (err: any) {
      const errName = err?.name || '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        clearMediaPermissionGrant('mic');
        setActionError(
          'মাইক্রোফোন পারমিশন ব্লক করা আছে। ব্রাউজার ও ডিভাইসের Settings থেকে Microphone Allow করে আবার চেষ্টা করুন।'
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setActionError('কোনো মাইক্রোফোন ডিভাইস পাওয়া যায়নি।');
      } else {
        setActionError(
          'মাইক্রোফোন চালু করা যায়নি। ব্রাউজার সেটিংস থেকে Microphone Allow করে আবার চেষ্টা করুন।'
        );
      }
    } finally {
      setIsEnablingMic(false);
    }
  };

  const resetForRetry = (freshCode = true) => {
    abortActiveRecording();
    setPhase('ready');
    setVerificationResult(null);
    setActionError(null);
    if (freshCode) {
      const next = generateChallengeDigits();
      challengeDigitsRef.current = next;
      setChallengeDigits(next);
    }
  };

  const updateFaceDetectedState = (detected: boolean) => {
    if (detected !== lastFaceDetectedRef.current) {
      lastFaceDetectedRef.current = detected;
      setFaceDetectedLive(detected);
    }
  };

  const updateLivePoseHintState = (hint: string | null) => {
    if (hint !== lastPoseHintRef.current) {
      lastPoseHintRef.current = hint;
      setLivePoseHint(hint);
    }
  };

  const updateTurnBarState = (pct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    if (clamped === 0 && lastTurnBarPercentRef.current !== 0) {
      lastTurnBarPercentRef.current = 0;
      setTurnBarPercent(0);
    } else if (Math.abs(clamped - lastTurnBarPercentRef.current) >= 4 || (clamped === 100 && lastTurnBarPercentRef.current !== 100)) {
      lastTurnBarPercentRef.current = clamped;
      setTurnBarPercent(clamped);
    }
  };

  const startHeadPoseLoop = (sessionId: number) => {
    if (poseAnimRef.current) {
      cancelAnimationFrame(poseAnimRef.current);
      poseAnimRef.current = null;
    }

    if (!poseCanvasRef.current) {
      poseCanvasRef.current = document.createElement('canvas');
    }

    const tickPose = () => {
      if (
        cameraSessionIdRef.current !== sessionId ||
        !isOpenRef.current ||
        !streamRef.current
      ) {
        return;
      }
      poseAnimRef.current = requestAnimationFrame(tickPose);

      if (
        document.hidden ||
        phaseRef.current === 'verifying' ||
        phaseRef.current === 'success'
      ) {
        return;
      }

      const now = performance.now();
      if (now - lastPoseDetectAtRef.current < poseIntervalMsRef.current) return;
      lastPoseDetectAtRef.current = now;

      const video = videoRef.current;
      const landmarker = landmarkerRef.current;
      if (
        !video ||
        !landmarker ||
        video.readyState < 2 ||
        video.paused ||
        video.ended ||
        !video.videoWidth ||
        !video.videoHeight
      ) {
        return;
      }

      // Draw to a compact <=256px offscreen canvas so MediaPipe never binds or stalls <video> textures directly
      const poseCanvas = poseCanvasRef.current;
      if (!poseCanvas) return;
      const maxDim = 256;
      const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
      const targetW = Math.max(128, Math.round(video.videoWidth * scale));
      const targetH = Math.max(128, Math.round(video.videoHeight * scale));
      if (poseCanvas.width !== targetW || poseCanvas.height !== targetH) {
        poseCanvas.width = targetW;
        poseCanvas.height = targetH;
      }
      const pCtx = poseCanvas.getContext('2d');
      if (!pCtx) return;
      pCtx.drawImage(video, 0, 0, targetW, targetH);

      const ts = Math.max(lastGlobalVideoTimestampMs + 1, Math.round(now));
      lastGlobalVideoTimestampMs = ts;

      const inferStart = performance.now();
      let result;
      try {
        result = landmarker.detectForVideo(poseCanvas, ts);
      } catch {
        return;
      }
      const inferMs = performance.now() - inferStart;
      // Back off automatically on slower devices so live video rendering never drops frames
      poseIntervalMsRef.current = Math.min(280, Math.max(135, Math.round(inferMs * 2.4)));

      const metrics = evaluateMirroredHeadPose(result.faceLandmarks || []);
      updateFaceDetectedState(metrics.status === 'ok');

      // Show live framing guidance even before Start is pressed
      if (phaseRef.current !== 'recording') {
        updateTurnBarState(0);
        updateLivePoseHintState(metrics.status === 'ok' ? null : metrics.hint);
        return;
      }

      if (isTooDarkRef.current) {
        poseHoldCountRef.current = 0;
        updateTurnBarState(0);
        updateLivePoseHintState('আলো খুব কম — মুখ পরিষ্কার দেখাতে আলো বাড়ান');
        return;
      }

      if (metrics.status !== 'ok') {
        poseHoldCountRef.current = 0;
        updateTurnBarState(0);
        updateLivePoseHintState(metrics.hint);
        return;
      }

      const cue = activeCueRef.current;
      const elapsedMs = Date.now() - recordStartedAtRef.current;

      if (cue === 'front') {
        updateTurnBarState(0);
        if (Math.abs(metrics.yawRatio) <= FRONT_YAW_MAX) {
          updateLivePoseHintState('সোজা তাকান (স্থির থাকুন)...');
          if (elapsedMs >= 450) {
            poseHoldCountRef.current += 1;
            if (poseHoldCountRef.current >= 2) {
              const snapped = snapAngleFrame(0);
              if (snapped) {
                poseHoldCountRef.current = 0;
                activeCueRef.current = 'left';
                setActiveAngleCue('left');
                updateLivePoseHintState('এবার মাথা হালকা বামে (←) ঘোরান');
              }
            }
          }
        } else {
          poseHoldCountRef.current = 0;
          updateLivePoseHintState('মুখ ক্যামেরার দিকে সোজা করুন');
        }
      } else if (cue === 'left') {
        updateTurnBarState((Math.max(0, -metrics.yawRatio) / TURN_YAW_THRESHOLD) * 100);
        if (metrics.yawRatio <= -TURN_YAW_THRESHOLD && metrics.yawRatio >= -TURN_YAW_MAX) {
          poseHoldCountRef.current += 1;
          updateLivePoseHintState('হয়েছে, একটু ধরে রাখুন...');
          if (poseHoldCountRef.current >= 2) {
            const snapped = snapAngleFrame(1);
            if (snapped) {
              poseHoldCountRef.current = 0;
              activeCueRef.current = 'right';
              updateTurnBarState(0);
              setActiveAngleCue('right');
              updateLivePoseHintState('এবার মাথা হালকা ডানে (→) ঘোরান');
            }
          }
        } else if (metrics.yawRatio >= 0.13) {
          poseHoldCountRef.current = 0;
          updateLivePoseHintState('উল্টো দিকে ঘুরেছেন — তীরের দিকে বামে (←) ঘোরান');
        } else {
          poseHoldCountRef.current = 0;
          updateLivePoseHintState('মাথা আরেকটু বামে (←) ঘোরান');
        }
      } else if (cue === 'right') {
        updateTurnBarState((Math.max(0, metrics.yawRatio) / TURN_YAW_THRESHOLD) * 100);
        if (metrics.yawRatio >= TURN_YAW_THRESHOLD && metrics.yawRatio <= TURN_YAW_MAX) {
          poseHoldCountRef.current += 1;
          updateLivePoseHintState('হয়েছে, একটু ধরে রাখুন...');
          if (poseHoldCountRef.current >= 2) {
            const snapped = snapAngleFrame(2);
            if (snapped) {
              poseHoldCountRef.current = 0;
              activeCueRef.current = 'done';
              updateTurnBarState(0);
              setActiveAngleCue('done');
              setCanStopEarly(true);
              updateLivePoseHintState(null);
            }
          }
        } else if (metrics.yawRatio <= -0.13) {
          poseHoldCountRef.current = 0;
          updateLivePoseHintState('উল্টো দিকে ঘুরেছেন — এবার ডানে (→) ঘোরান');
        } else {
          poseHoldCountRef.current = 0;
          updateLivePoseHintState('মাথা আরেকটু ডানে (→) ঘোরান');
        }
      } else {
        updateTurnBarState(0);
        updateLivePoseHintState(null);
      }
    };

    poseAnimRef.current = requestAnimationFrame(tickPose);
  };

  useEffect(() => {
    if (isOpen) {
      isOpenRef.current = true;
      setDeleteNotice(null);
      setLandmarkerError(null);
      resetForRetry(true);
      void startCamera();

      const alreadyReady = Boolean(landmarkerRef.current);
      setIsLandmarkerReady(alreadyReady);

      // Defer WASM/model setup slightly so the camera stream paints immediately without main-thread contention
      landmarkerInitTimerRef.current = setTimeout(() => {
        landmarkerInitTimerRef.current = null;
        if (!isOpenRef.current) return;
        getSharedFaceLandmarker()
          .then((lm) => {
            landmarkerRef.current = lm;
            if (isOpenRef.current) {
              setIsLandmarkerReady(true);
              setLandmarkerError(null);
            }
          })
          .catch((err) => {
            console.error('Verification initialization failed:', err);
            if (isOpenRef.current) {
              setIsLandmarkerReady(false);
              setLandmarkerError('ক্যামেরা সেশন প্রস্তুত করা যায়নি। আবার চেষ্টা করুন।');
            }
          });
      }, alreadyReady ? 0 : 250);
    } else {
      isOpenRef.current = false;
      stopCamera();
    }
    return () => {
      isOpenRef.current = false;
      stopCamera();
    };
  }, [isOpen]);

  const snapAngleFrame = (slotIndex: 0 | 1 | 2): boolean => {
    const video = videoRef.current;
    if (!video || !isOpenRef.current) return false;
    const snapped = captureVideoFramePair(video, slotIndex === 0);
    if (!snapped) return false;
    analysisAnglesRef.current[slotIndex] = snapped.analysisUrl;
    storageAnglesRef.current[slotIndex] = snapped.storageUrl;
    angleLumasRef.current[slotIndex] = snapped.meanLuma;
    setCapturedAngles((prev) => ({
      front: slotIndex === 0 ? true : prev.front,
      left: slotIndex === 1 ? true : prev.left,
      right: slotIndex === 2 ? true : prev.right,
    }));
    return true;
  };

  const handleStartConsentRecording = () => {
    if (phase !== 'ready' && phase !== 'result') return;
    if (!streamRef.current || !videoRef.current) {
      setActionError('ক্যামেরা এখনো প্রস্তুত নয়। একটু অপেক্ষা করুন।');
      return;
    }
    if (!isLandmarkerReady || !landmarkerRef.current) {
      setActionError('এখনো প্রস্তুত হচ্ছে। ১–২ সেকেন্ড অপেক্ষা করে আবার চাপুন।');
      return;
    }
    if (isTooDark) {
      setActionError('আলো খুব কম। মুখ পরিষ্কার দেখাতে পর্যাপ্ত আলোতে আসুন।');
      return;
    }

    const liveAudioTracks = streamRef.current
      .getAudioTracks()
      .filter((t) => t.readyState === 'live');
    if (liveAudioTracks.length === 0) {
      setHasAudioTrack(false);
      setActionError('কনসেন্ট ভিডিও রেকর্ড করতে মাইক্রোফোন চালু করা আবশ্যক।');
      return;
    }

    if (typeof MediaRecorder === 'undefined') {
      setActionError('এই ব্রাউজারে অডিও রেকর্ডিং সাপোর্ট নেই। অনুগ্রহ করে Chrome বা Safari ব্যবহার করুন।');
      return;
    }

    if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
      audioContextRef.current.resume().catch(() => {});
    }

    abortActiveRecording();
    setVerificationResult(null);
    setActionError(null);
    setDeleteNotice(null);
    discardRecordingRef.current = false;
    analysisAnglesRef.current = [null, null, null];
    storageAnglesRef.current = [null, null, null];
    angleLumasRef.current = [null, null, null];
    audioChunksRef.current = [];
    activeCueRef.current = 'front';
    poseHoldCountRef.current = 0;

    try {
      const audioOnlyStream = new MediaStream(liveAudioTracks);
      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const chosenMime =
        preferredTypes.find((t) => {
          try {
            return MediaRecorder.isTypeSupported(t);
          } catch {
            return false;
          }
        }) || '';

      const recorder = chosenMime
        ? new MediaRecorder(audioOnlyStream, { mimeType: chosenMime })
        : new MediaRecorder(audioOnlyStream);

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        clearRecordingTimers();
        if (discardRecordingRef.current || !isOpenRef.current) {
          return;
        }

        const framesForAi = analysisAnglesRef.current.filter((f): f is string => Boolean(f));
        const storedFront = storageAnglesRef.current[0] || framesForAi[0];
        const storedLeft = storageAnglesRef.current[1] || undefined;
        const storedRight = storageAnglesRef.current[2] || undefined;
        const lumas = angleLumasRef.current.filter((v): v is number => typeof v === 'number');
        const chunks = [...audioChunksRef.current];
        const mimeType = recorder.mimeType || chosenMime || 'audio/webm';
        const audioBlob = new Blob(chunks, { type: mimeType });

        const avgLuma =
          lumas.length > 0 ? lumas.reduce((acc, v) => acc + v, 0) / lumas.length : 0;
        if (
          !analysisAnglesRef.current[0] ||
          !analysisAnglesRef.current[1] ||
          !analysisAnglesRef.current[2] ||
          !storedFront
        ) {
          setPhase('ready');
          setActionError(
            '৩টি অ্যাঙ্গেল (সোজা, বাম ও ডান) সম্পূর্ণ হয়নি। মাথা সোজা, বাম ও ডানে ঘুরিয়ে আবার চেষ্টা করুন।'
          );
          return;
        }
        if (avgLuma < MIN_BRIGHTNESS_LUMA) {
          setPhase('ready');
          setActionError(
            'আলো খুব কম ছিল। আপনার মুখমণ্ডল স্পষ্ট দেখাতে পর্যাপ্ত আলোতে এসে আবার রেকর্ড করুন।'
          );
          return;
        }
        if (audioBlob.size < 1200) {
          setPhase('ready');
          setActionError(
            'অডিও রেকর্ড হয়নি। মাইক্রোফোনের কাছাকাছি এসে স্পষ্টভাবে বাক্যটি ও কোড বলুন।'
          );
          return;
        }

        setPhase('verifying');
        try {
          const audioDataUrl = await blobToDataUrl(audioBlob);
          const currentExpected = [...challengeDigitsRef.current];
          const result = await verifyConsentVideoWithServer(
            framesForAi,
            audioDataUrl,
            currentExpected,
            languageRef.current,
            '3_angle'
          );

          if (!isOpenRef.current) return;
          setVerificationResult(result);

          if (result.verified) {
            // Save ALL 3 verified angles (Front + Slight Left + Slight Right) for all-angle face matching!
            const verifiedPayload: VerifiedFaceData = {
              faceDataUrl: storedFront,
              faceLeftDataUrl: storedLeft,
              faceRightDataUrl: storedRight,
              verifiedAt: new Date().toISOString(),
              livenessCode: `3-Angle (${currentExpected.join('')})`,
              isVerified: true,
              verificationVersion: CURRENT_VERIFIED_FACE_VERSION,
            };

            await saveUserVerifiedFace(userId, verifiedPayload);
            if (!isOpenRef.current) return;

            setPhase('success');
            onVerified(verifiedPayload);

            setTimeout(() => {
              if (isOpenRef.current) onClose();
            }, 1900);
          } else {
            setPhase('result');
          }
        } catch (err: any) {
          console.error('3-angle consent video verification error:', err);
          setPhase('ready');
          setActionError(
            'কনসেন্ট ভিডিও যাচাই করা যায়নি। অনুগ্রহ করে আবার রেকর্ড করুন।'
          );
        }
      };

      recorder.onerror = () => {
        clearRecordingTimers();
        setPhase('ready');
        setActionError('রেকর্ডিং শুরু করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
      };

      mediaRecorderRef.current = recorder;
      recordStartedAtRef.current = Date.now();
      recorder.start(250);
      setPhase('recording');
      setElapsedSec(0);
      setCanStopEarly(false);
      setActiveAngleCue('front');
      setCapturedAngles({ front: false, left: false, right: false });

      // Real-time FaceLandmarker tracking handles Front -> Left -> Right progression automatically!
      // Timer tracks remaining duration only (never fakes ticks).
      recordTimerRef.current = setInterval(() => {
        const secs = (Date.now() - recordStartedAtRef.current) / 1000;
        setElapsedSec(Math.min(MAX_RECORD_SECONDS, Math.floor(secs)));
      }, 200);

      autoStopTimerRef.current = setTimeout(() => {
        handleStopConsentRecording();
      }, MAX_RECORD_SECONDS * 1000);
    } catch (e) {
      console.warn('MediaRecorder start failed:', e);
      setPhase('ready');
      setActionError('রেকর্ডিং চালু করা যায়নি। ক্যামেরা ও মাইক্রোফোন পারমিশন চেক করুন।');
    }
  };

  const handleStopConsentRecording = () => {
    if (stoppingRef.current) return;
    clearRecordingTimers();
    discardRecordingRef.current = false;
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      stoppingRef.current = true;
      setPhase('verifying');
      // Capture an extra 250ms tail so the user's final spoken digit is never clipped on Stop click
      setTimeout(() => {
        stoppingRef.current = false;
        if (discardRecordingRef.current) return;
        try {
          if (rec.state !== 'inactive') {
            rec.stop();
          }
        } catch {}
      }, 250);
    }
  };

  const handleDeleteFace = async () => {
    setIsClearing(true);
    setDeleteNotice(null);
    try {
      await clearUserVerifiedFace(userId);
      onCleared?.();
      setDeleteNotice('আগের ফেস ডিটেইলস মুছে ফেলা হয়েছে। এখন নতুন ৩-অ্যাঙ্গেল কনসেন্ট ভিডিও রেকর্ড করতে পারেন।');
      resetForRetry(true);
    } catch (err) {
      console.error('Failed to clear biometric face:', err);
    } finally {
      setIsClearing(false);
    }
  };

  if (!isOpen) return null;

  const remainingSec = Math.max(0, MAX_RECORD_SECONDS - elapsedSec);

  const angleBannerText =
    livePoseHint && phase === 'recording'
      ? livePoseHint
      : activeAngleCue === 'front'
      ? '১/৩ · সোজা তাকান'
      : activeAngleCue === 'left'
      ? '২/৩ · মাথা হালকা বামে ঘোরান'
      : activeAngleCue === 'right'
      ? '৩/৩ · মাথা হালকা ডানে ঘোরান'
      : 'বাক্য ও কোড বলে "শেষ করুন" চাপুন';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-2.5 sm:p-4 bg-black/85 backdrop-blur-md">
      <div className="relative w-full max-w-md max-h-[94dvh] bg-[#0b0f17] border border-slate-800 rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col text-slate-100">
        {/* Compact Header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800/80 bg-[#080c13] shrink-0">
          <h2 className="text-sm sm:text-[15px] font-semibold text-white tracking-tight">
            {existingVerifiedFace?.isVerified ? 'ফেস ভেরিফিকেশন পরিবর্তন' : 'ফেস ভেরিফিকেশন'}
          </h2>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[40px] min-w-[40px] rounded-full bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Compact Single-Screen Content */}
        <div className="p-3.5 sm:p-4 overflow-y-auto flex-1 space-y-3">
          {deleteNotice && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>{deleteNotice}</span>
            </div>
          )}

          {cameraError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
              <div className="flex-1 space-y-1.5">
                <p className="leading-relaxed">{cameraError}</p>
                <button
                  type="button"
                  onClick={startCamera}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium transition-colors cursor-pointer"
                >
                  আবার চেষ্টা করুন
                </button>
              </div>
            </div>
          )}

          {landmarkerError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200 flex items-center justify-between gap-2">
              <span>{landmarkerError}</span>
              <button
                type="button"
                onClick={() => {
                  sharedLandmarkerPromise = null;
                  setLandmarkerError(null);
                  getSharedFaceLandmarker()
                    .then((lm) => {
                      landmarkerRef.current = lm;
                      setIsLandmarkerReady(true);
                    })
                    .catch(() => setLandmarkerError('প্রস্তুত করা যায়নি। আবার চেষ্টা করুন।'));
                }}
                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-medium shrink-0 cursor-pointer"
              >
                রিট্রাই
              </button>
            </div>
          )}

          {/* Live Camera + Immediate Compact Action Button Underneath */}
          <div className="flex flex-col items-center">
            <div
              className={`relative w-full max-w-[210px] sm:max-w-[230px] aspect-square rounded-2xl overflow-hidden bg-black border-2 transition-colors ${
                phase === 'recording'
                  ? activeAngleCue === 'done'
                    ? 'border-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.28)]'
                    : 'border-rose-500 shadow-[0_0_20px_rgba(244,63,94,0.28)]'
                  : phase === 'success'
                  ? 'border-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.28)]'
                  : isTooDark
                  ? 'border-amber-500/80'
                  : faceDetectedLive
                  ? 'border-cyan-500/70'
                  : 'border-slate-700'
              }`}
            >
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover scale-x-[-1]"
              />

              {/* Subtle Face Framing Oval Guide */}
              {phase !== 'success' && (
                <svg
                  viewBox="0 0 260 260"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                  aria-hidden="true"
                >
                  <ellipse
                    cx="130"
                    cy="122"
                    rx="66"
                    ry="86"
                    fill="none"
                    stroke={
                      phase === 'recording'
                        ? activeAngleCue === 'done'
                          ? 'rgba(16, 185, 129, 0.9)'
                          : 'rgba(34, 211, 238, 0.9)'
                        : isTooDark
                        ? 'rgba(245, 158, 11, 0.85)'
                        : faceDetectedLive
                        ? 'rgba(34, 211, 238, 0.7)'
                        : 'rgba(226, 232, 240, 0.55)'
                    }
                    strokeWidth="2"
                    strokeDasharray="6 6"
                  />
                </svg>
              )}

              {/* Active Recording Countdown (Live stream state only) */}
              {phase === 'recording' && (
                <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-sm text-[11px] font-mono tabular-nums text-white">
                  <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
                  <span>বাকি {remainingSec}s</span>
                </div>
              )}

              {/* Pre-start live face framing hint */}
              {phase !== 'recording' && phase !== 'verifying' && phase !== 'success' && !isTooDark && livePoseHint && (
                <div className="absolute inset-x-2.5 bottom-2.5 px-2.5 py-1 rounded-xl bg-black/80 border border-slate-700/80 text-slate-200 text-[11px] text-center backdrop-blur-sm">
                  {livePoseHint}
                </div>
              )}

              {/* Live 3-Angle Directional Prompt + Real-Time Head-Turn Progress Scrim during Recording */}
              {phase === 'recording' && !isTooDark && (
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent pt-6 pb-2.5 px-2.5 space-y-1.5">
                  {(activeAngleCue === 'left' || activeAngleCue === 'right') && (
                    <div className="w-full max-w-[140px] mx-auto h-1.5 rounded-full bg-slate-800/90 overflow-hidden">
                      <div
                        className="h-full bg-cyan-400 transition-all duration-75 rounded-full"
                        style={{ width: `${turnBarPercent}%` }}
                      />
                    </div>
                  )}
                  <div className="flex items-center justify-center gap-1.5 text-[11px] sm:text-xs font-semibold text-white text-center">
                    {activeAngleCue === 'left' && (
                      <ArrowLeft className="h-3.5 w-3.5 text-cyan-300 shrink-0 animate-pulse" />
                    )}
                    {activeAngleCue === 'front' && (
                      <User className="h-3.5 w-3.5 text-cyan-300 shrink-0" />
                    )}
                    {activeAngleCue === 'done' && (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    )}
                    <span>{angleBannerText}</span>
                    {activeAngleCue === 'right' && (
                      <ArrowRight className="h-3.5 w-3.5 text-cyan-300 shrink-0 animate-pulse" />
                    )}
                  </div>
                </div>
              )}

              {/* Darkness Warning */}
              {isTooDark && phase !== 'success' && (
                <div className="absolute inset-x-2.5 bottom-2.5 px-2.5 py-1.5 rounded-xl bg-amber-950/90 border border-amber-500/70 text-amber-100 text-[11px] text-center backdrop-blur-sm">
                  <div className="flex items-center justify-center gap-1 font-semibold">
                    <Sun className="h-3.5 w-3.5 text-amber-400" />
                    <span>আলো খুব কম</span>
                  </div>
                </div>
              )}

              {/* Verifying Overlay */}
              {phase === 'verifying' && (
                <div className="absolute inset-0 bg-black/75 backdrop-blur-sm flex flex-col items-center justify-center px-4 text-center space-y-2">
                  <Loader2 className="h-7 w-7 text-cyan-400 animate-spin" />
                  <p className="text-xs sm:text-sm font-semibold text-white">যাচাই হচ্ছে...</p>
                </div>
              )}

              {/* Success Overlay */}
              {phase === 'success' && (
                <div className="absolute inset-0 bg-emerald-950/85 backdrop-blur-sm flex flex-col items-center justify-center px-4 text-center space-y-2">
                  <div className="h-11 w-11 rounded-full bg-emerald-500/20 border border-emerald-400 flex items-center justify-center">
                    <CheckCircle2 className="h-6 w-6 text-emerald-300" />
                  </div>
                  <h3 className="text-sm font-semibold text-white">ভেরিফিকেশন সফল</h3>
                  <p className="text-xs text-emerald-200">
                    আপনার ৩টি অ্যাঙ্গেল সেভ হয়েছে
                  </p>
                </div>
              )}
            </div>

            {/* Compact 3-Angle Progress + Mic Bar (Unboxed Typography) */}
            {phase !== 'success' && (
              <div className="w-full max-w-[260px] mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-0.5 ${
                      capturedAngles.front
                        ? 'text-emerald-400 font-medium'
                        : phase === 'recording' && activeAngleCue === 'front'
                        ? 'text-cyan-300 font-semibold'
                        : 'text-slate-400'
                    }`}
                  >
                    {capturedAngles.front && <CheckCircle2 className="h-3 w-3" />}
                    <span>সোজা</span>
                  </span>
                  <span className="text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className={`inline-flex items-center gap-0.5 ${
                      capturedAngles.left
                        ? 'text-emerald-400 font-medium'
                        : phase === 'recording' && activeAngleCue === 'left'
                        ? 'text-cyan-300 font-semibold'
                        : 'text-slate-400'
                    }`}
                  >
                    {capturedAngles.left && <CheckCircle2 className="h-3 w-3" />}
                    <span>বাম</span>
                  </span>
                  <span className="text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className={`inline-flex items-center gap-0.5 ${
                      capturedAngles.right
                        ? 'text-emerald-400 font-medium'
                        : phase === 'recording' && activeAngleCue === 'right'
                        ? 'text-cyan-300 font-semibold'
                        : 'text-slate-400'
                    }`}
                  >
                    {capturedAngles.right && <CheckCircle2 className="h-3 w-3" />}
                    <span>ডান</span>
                  </span>
                </div>

                {hasAudioTrack ? (
                  <div className="flex items-center gap-1.5">
                    <Mic className="h-3 w-3 text-slate-400 shrink-0" />
                    <div className="w-14 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        ref={audioBarRef}
                        className="h-full transition-all duration-75 bg-slate-600"
                        style={{ width: '5%' }}
                      />
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isEnablingMic}
                    onClick={enableMicrophoneTrack}
                    className="text-amber-400 hover:text-amber-300 font-medium underline underline-offset-2 cursor-pointer disabled:opacity-50"
                  >
                    {isEnablingMic ? 'চালু হচ্ছে...' : 'মাইক চালু করুন'}
                  </button>
                )}
              </div>
            )}

            {/* COMPACT PRIMARY ACTION BUTTON — IMMEDIATELY BELOW CAMERA */}
            {phase !== 'success' && (
              <div className="mt-2.5 flex items-center justify-center gap-2">
                {phase === 'recording' ? (
                  <button
                    type="button"
                    disabled={!canStopEarly}
                    onClick={handleStopConsentRecording}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:bg-rose-950/80 disabled:text-rose-200/80 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span>
                      {canStopEarly
                        ? 'শেষ করুন'
                        : activeAngleCue === 'front'
                        ? 'সোজা তাকান...'
                        : activeAngleCue === 'left'
                        ? 'বামে ঘোরান...'
                        : 'ডানে ঘোরান...'}
                    </span>
                  </button>
                ) : phase === 'verifying' ? (
                  <button
                    type="button"
                    disabled
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-not-allowed whitespace-nowrap"
                  >
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>যাচাই হচ্ছে...</span>
                  </button>
                ) : phase === 'result' ? (
                  <button
                    type="button"
                    disabled={!stream || isTooDark || !isLandmarkerReady}
                    onClick={() => resetForRetry(true)}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-45 text-slate-950 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>আবার চেষ্টা করুন</span>
                  </button>
                ) : !hasAudioTrack ? (
                  <button
                    type="button"
                    disabled={isEnablingMic || !stream}
                    onClick={enableMicrophoneTrack}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-slate-950 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    {isEnablingMic ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Mic className="h-3.5 w-3.5" />
                    )}
                    <span>{isEnablingMic ? 'চালু হচ্ছে...' : 'মাইক্রোফোন চালু করুন'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!stream || isTooDark || !isLandmarkerReady}
                    onClick={handleStartConsentRecording}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-45 text-slate-950 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    {!isLandmarkerReady ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Waiting...</span>
                      </>
                    ) : (
                      <>
                        <Video className="h-3.5 w-3.5" />
                        <span>স্টার্ট ভেরিফিকেশন</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Consent Script + Dynamic 4-Digit Code */}
          {phase !== 'success' && (
            <div className="rounded-2xl border border-slate-800 bg-[#101622] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-400">
                  ভিডিও চালু করে বাক্য ও কোডটি বলুন
                </span>

                <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-900 border border-slate-800 shrink-0">
                  <button
                    type="button"
                    disabled={phase === 'recording' || phase === 'verifying'}
                    onClick={() => setLanguage('bn')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      language === 'bn'
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    বাংলা
                  </button>
                  <button
                    type="button"
                    disabled={phase === 'recording' || phase === 'verifying'}
                    onClick={() => setLanguage('en')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      language === 'en'
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    English
                  </button>
                </div>
              </div>

              <p className="text-xs sm:text-sm text-white font-medium leading-relaxed text-center">
                {language === 'bn'
                  ? '“আমি অ্যাভাতার তৈরির অনুমতি দিচ্ছি, কোড:”'
                  : '“I authorize my avatar, code:”'}
              </p>

              {/* Dynamic 4-Digit Security Code Grid */}
              <div className="flex items-center justify-center gap-2">
                {challengeDigits.map((digit, idx) => {
                  const wordInfo = DIGIT_WORDS[digit];
                  const hasResult = phase === 'result' && verificationResult;
                  const isDigitMatched = hasResult ? verificationResult.matchedFlags[idx] : null;
                  return (
                    <div
                      key={`${idx}-${digit}`}
                      className={`w-12 sm:w-14 py-1.5 rounded-xl border text-center transition-colors ${
                        isDigitMatched === true
                          ? 'bg-emerald-950/60 border-emerald-500/70 text-emerald-200'
                          : isDigitMatched === false
                          ? 'bg-rose-950/60 border-rose-500/70 text-rose-200'
                          : phase === 'recording'
                          ? 'bg-slate-900 border-cyan-500/60 text-white'
                          : 'bg-slate-900/90 border-slate-700 text-white'
                      }`}
                    >
                      <div className="font-mono tabular-nums text-lg sm:text-xl font-bold leading-none">
                        {language === 'bn' ? wordInfo.bnDigit : digit}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {language === 'bn' ? `${wordInfo.bn} (${digit})` : wordInfo.en}
                      </div>
                    </div>
                  );
                })}

                {(phase === 'ready' || phase === 'result') && (
                  <button
                    type="button"
                    onClick={() => resetForRetry(true)}
                    title="নতুন কোড"
                    aria-label="Generate new code"
                    className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-800 bg-slate-900/80 hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {actionError && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-950/35 px-3 py-2 text-xs text-amber-200 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{actionError}</span>
                </div>
              )}

              {phase === 'result' && verificationResult && !verificationResult.verified && (
                <div className="pt-2 border-t border-slate-800 space-y-2">
                  <p className="text-xs text-rose-300 leading-relaxed flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{verificationResult.reason}</span>
                  </p>

                  {verificationResult.refinedTranscript && (
                    <div className="text-xs text-slate-300 bg-slate-900/90 border border-slate-800 rounded-lg px-2.5 py-2 leading-relaxed space-y-1">
                      <p>
                        <span className="text-slate-400">AI যা শুনেছে: </span>
                        &ldquo;{verificationResult.refinedTranscript}&rdquo;
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-slate-400">
                        শনাক্ত কোড:{' '}
                        <span className="text-slate-200">
                          {verificationResult.detectedDigits.length > 0
                            ? verificationResult.detectedDigits.join(' ')
                            : 'পাওয়া যায়নি'}
                        </span>
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1 text-slate-300">
                      {verificationResult.lightingOk ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                      )}
                      <span>ফেস ও আলো</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-300">
                      {verificationResult.liveMotionOk && verificationResult.antiSpoofOk ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                      )}
                      <span>৩ডি মোশন</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-300">
                      {verificationResult.consentSpoken && verificationResult.codeMatched ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                      )}
                      <span>অনুমতি ও কোড</span>
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {existingVerifiedFace?.isVerified &&
            phase !== 'recording' &&
            phase !== 'verifying' &&
            phase !== 'success' && (
              <div className="flex items-center justify-center">
                <button
                  type="button"
                  disabled={isClearing}
                  onClick={handleDeleteFace}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-rose-300/90 hover:text-rose-200 hover:bg-rose-950/40 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isClearing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  <span>{isClearing ? 'মুছে ফেলা হচ্ছে...' : 'আগের ফেস মুছে ফেলুন'}</span>
                </button>
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
