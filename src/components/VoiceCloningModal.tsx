import React, { useState, useRef, useEffect } from 'react';
import { useBackButton } from '../utils/backHandler';
import {
  X,
  Mic,
  Square,
  Loader2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Info,
  Lock,
  Trash2,
} from 'lucide-react';

import { CLONE_VERIFICATION_SCRIPTS } from '../data/cloneScripts';
import {
  saveUserClonedVoice,
  deleteUserClonedVoice,
  getFirebaseIdToken,
  MAX_CLONED_VOICES_PER_USER,
} from '../lib/firebase';
import type { GoogleUser } from './GoogleAuthModal';
import { CHARACTERS, CharacterId } from '../types';
import {
  clearMediaPermissionGrant,
  markMediaPermissionsGranted,
} from '../utils/mediaPermissions';

export interface ClonedVoiceItem {
  id: string;
  name: string;
  description?: string;
  category?: string;
  speed?: string;
  emotion?: string;
  createdAt: string;
  sampleAudioBase64?: string;
  isPaidCloned?: boolean;
  isV4?: boolean;
}

interface VoiceCloningModalProps {
  isOpen: boolean;
  onClose: () => void;
  cartesiaPaidApiKey?: string;
  onSavePaidApiKey?: (key: string) => void;
  clonedVoices: ClonedVoiceItem[];
  onVoiceCloned: (newVoice: ClonedVoiceItem) => void;
  onDeleteVoice: (id: string) => void;
  selectedClonedVoiceId: string | null;
  onSelectClonedVoice: (id: string | null) => void;
  currentUser?: GoogleUser | null;
  hasActiveAccessPass?: boolean;
  onOpenAccessPass?: () => void;
}

const MIN_VERIFICATION_ACCURACY = 65;

export const VoiceCloningModal: React.FC<VoiceCloningModalProps> = ({
  isOpen,
  onClose,
  cartesiaPaidApiKey = '',
  clonedVoices,
  onVoiceCloned,
  onDeleteVoice,
  selectedClonedVoiceId,
  onSelectClonedVoice,
  currentUser,
  hasActiveAccessPass,
  onOpenAccessPass,
}) => {
  const [voiceName, setVoiceName] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<CharacterId>('news_anchor');

  const [script, setScript] = useState(() => {
    const idx = Math.floor(Math.random() * CLONE_VERIFICATION_SCRIPTS.length);
    return CLONE_VERIFICATION_SCRIPTS[idx];
  });
  const [isGeneratingScript, setIsGeneratingScript] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(15);
  const [recordedAudioBlob, setRecordedAudioBlob] = useState<Blob | null>(null);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isSpeakingDetected, setIsSpeakingDetected] = useState(false);

  const [verificationStatus, setVerificationStatus] = useState<'idle' | 'verifying' | 'success' | 'failed'>('idle');
  const [accuracy, setAccuracy] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [confirmDeleteVoiceId, setConfirmDeleteVoiceId] = useState<string | null>(null);
  const [isDeletingVoiceId, setIsDeletingVoiceId] = useState<string | null>(null);

  useBackButton(
    isOpen && Boolean(confirmDeleteVoiceId),
    () => {
      if (!isDeletingVoiceId) setConfirmDeleteVoiceId(null);
    },
    40
  );

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<any>(null);
  const audioContextRef = useRef<any>(null);
  const animFrameRef = useRef<any>(null);
  const currentScriptRef = useRef<string>(script);

  useEffect(() => {
    currentScriptRef.current = script;
  }, [script]);

  useEffect(() => {
    if (isOpen) {
      generateNewScript();
      setVoiceName('');
      resetRecordingState();
      setIsSubmitting(false);
      isSubmittingRef.current = false;
      setConfirmDeleteVoiceId(null);
      setIsDeletingVoiceId(null);
    }
  }, [isOpen]);

  const generateNewScript = () => {
    setIsGeneratingScript(true);
    const total = CLONE_VERIFICATION_SCRIPTS.length;
    let randomIndex = Math.floor(Math.random() * total);
    if (total > 1 && CLONE_VERIFICATION_SCRIPTS[randomIndex] === currentScriptRef.current) {
      randomIndex = (randomIndex + 1 + Math.floor(Math.random() * (total - 1))) % total;
    }
    const nextScript = CLONE_VERIFICATION_SCRIPTS[randomIndex];
    setScript(nextScript);
    currentScriptRef.current = nextScript;
    setTimeout(() => setIsGeneratingScript(false), 250);
  };

  const resetRecordingState = () => {
    if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
    setRecordedAudioBlob(null);
    setRecordedAudioUrl(null);
    setAccuracy(0);
    setRecordingSeconds(15);
    setVerificationStatus('idle');
    setErrorMessage(null);
    setIsTranscribing(false);
    setIsSpeakingDetected(false);
  };

  const transcribeAndVerify = async (blob: Blob, targetScript: string) => {
    if (blob.size < 1500) {
      setAccuracy(0);
      setVerificationStatus('failed');
      setIsTranscribing(false);
      return;
    }

    setIsTranscribing(true);
    setVerificationStatus('verifying');

    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = String(reader.result || '');
          const split = result.split(',')[1];
          if (split) resolve(split);
          else reject(new Error('Failed to encode audio'));
        };
        reader.onerror = () => reject(new Error('Failed to read audio'));
        reader.readAsDataURL(blob);
      });

      const controller = new AbortController();
      const fetchTimeout = setTimeout(() => controller.abort(), 25000);

      try {
        const idToken = await getFirebaseIdToken().catch(() => null);
        const reqHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
        if (idToken) reqHeaders['Authorization'] = `Bearer ${idToken}`;

        const response = await fetch('/api/transcribe-voice', {
          method: 'POST',
          headers: reqHeaders,
          signal: controller.signal,
          body: JSON.stringify({
            audioBase64: base64Data,
            mimeType: blob.type || 'audio/webm',
            script: targetScript,
          }),
        });
        clearTimeout(fetchTimeout);

        if (!response.ok) {
          setAccuracy(0);
          setVerificationStatus('failed');
          return;
        }

        const data = await response.json();
        const calculatedScore = typeof data.accuracy === 'number' ? data.accuracy : 0;
        setAccuracy(calculatedScore);

        if (data.isVerified === true && calculatedScore >= MIN_VERIFICATION_ACCURACY) {
          setVerificationStatus('success');
        } else {
          setVerificationStatus('failed');
        }
      } catch (postErr) {
        clearTimeout(fetchTimeout);
        console.warn('Transcription API error/timeout:', postErr);
        setAccuracy(0);
        setVerificationStatus('failed');
      }
    } catch (e) {
      console.warn('Audio reader error:', e);
      setAccuracy(0);
      setVerificationStatus('failed');
    } finally {
      setIsTranscribing(false);
    }
  };

  const startRecording = async () => {
    if (clonedVoices.length >= MAX_CLONED_VOICES_PER_USER) {
      setErrorMessage(
        `Maximum limit reached (${clonedVoices.length}/${MAX_CLONED_VOICES_PER_USER}). Please delete an existing cloned voice below to create a new one.`
      );
      return;
    }
    if (hasActiveAccessPass === false) {
      setErrorMessage('Active Access Pass required for Voice Cloning.');
      onOpenAccessPass?.();
      return;
    }
    let stream: MediaStream | null = null;
    try {
      setErrorMessage(null);
      setVerificationStatus('idle');
      setAccuracy(0);
      setIsSpeakingDetected(false);

      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        setErrorMessage('এই ব্রাউজারে মাইক্রোফোন সাপোর্ট করছে না। অনুগ্রহ করে HTTPS-এ Chrome বা Safari ব্যবহার করুন।');
        return;
      }

      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      markMediaPermissionsGranted({ mic: true });

      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav'];
      const mime = mimeCandidates.find((t) => {
        try {
          return typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t);
        } catch {
          return false;
        }
      }) || '';
      const mediaRecorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      const activeMime = mediaRecorder.mimeType || mime || 'audio/webm';
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      const activeScript = currentScriptRef.current;

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      mediaRecorder.onstop = () => {
        const recordedBlob = new Blob(audioChunksRef.current, { type: activeMime });
        setRecordedAudioBlob(recordedBlob);
        setRecordedAudioUrl(URL.createObjectURL(recordedBlob));
        stream?.getTracks().forEach((track) => track.stop());

        transcribeAndVerify(recordedBlob, activeScript);
      };

      // Voice volume detection via AudioContext
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const audioCtx = new AudioCtx();
          audioContextRef.current = audioCtx;
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);

          const detectVoice = () => {
            if (!mediaRecorderRef.current || mediaRecorderRef.current.state !== 'recording') return;
            analyser.getByteFrequencyData(dataArray);
            let total = 0;
            for (let i = 0; i < dataArray.length; i++) {
              total += dataArray[i];
            }
            const avg = total / dataArray.length;
            if (avg > 12) {
              setIsSpeakingDetected(true);
            }
            animFrameRef.current = requestAnimationFrame(detectVoice);
          };
          animFrameRef.current = requestAnimationFrame(detectVoice);
        }
      } catch (err) {
        console.warn('AudioContext volume meter warning:', err);
      }

      mediaRecorder.start();
      setIsRecording(true);
      setRecordingSeconds(15);

      recordTimerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => {
          if (prev <= 1) {
            stopRecording();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } catch (err: any) {
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
      const errName = err?.name || '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        clearMediaPermissionGrant('mic');
        setErrorMessage(
          'Microphone access denied. Please allow Microphone permission in both your browser address bar and device Settings.'
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setErrorMessage('No microphone device found. Please connect a microphone and try again.');
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setErrorMessage('Microphone is currently in use by another app. Close it and try again.');
      } else {
        setErrorMessage('Could not start microphone recording. Please allow microphone permissions.');
      }
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (recordTimerRef.current) {
        clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      if (audioContextRef.current) {
        try {
          audioContextRef.current.close();
        } catch (e) {}
        audioContextRef.current = null;
      }
      setIsSpeakingDetected(false);
      setVerificationStatus('verifying');
    }
  };

  const resetRecording = () => {
    resetRecordingState();
    generateNewScript();
  };

  const handleCloneSubmit = async () => {
    if (isSubmittingRef.current || isSubmitting) return;
    if (clonedVoices.length >= MAX_CLONED_VOICES_PER_USER) {
      setErrorMessage(
        `Maximum limit reached (${clonedVoices.length}/${MAX_CLONED_VOICES_PER_USER}). Please delete an existing cloned voice below to create a new one.`
      );
      return;
    }
    if (hasActiveAccessPass === false) {
      setErrorMessage('Active Access Pass required to clone voices.');
      onOpenAccessPass?.();
      return;
    }

    if (!voiceName.trim()) {
      setErrorMessage('Please enter a voice name.');
      return;
    }

    if (!recordedAudioBlob) {
      setErrorMessage('Please record the live verification script first.');
      return;
    }

    if (verificationStatus !== 'success' || accuracy < MIN_VERIFICATION_ACCURACY) {
      setErrorMessage(
        `Verification failed (Script match: ${accuracy}%). Please read the script clearly and re-record.`
      );
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const reader = new FileReader();
      reader.readAsDataURL(recordedAudioBlob);
      reader.onloadend = async () => {
        try {
          const base64Data = (reader.result as string).split(',')[1];
          const idToken = await getFirebaseIdToken().catch(() => null);
          const cloneHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
          if (idToken) cloneHeaders['Authorization'] = `Bearer ${idToken}`;
          const response = await fetch('/api/cartesia-clone-voice', {
            method: 'POST',
            headers: cloneHeaders,
            body: JSON.stringify({
              name: voiceName.trim(),
              description: 'Live verified 15s script voice clone',
              audioBase64: base64Data,
              mimeType: recordedAudioBlob.type || 'audio/webm',
              paidApiKey: cartesiaPaidApiKey,
              category: selectedCategory,
            }),
          });
          const data = await response.json();
          if (!response.ok) {
            if (response.status === 403 && data?.errorCode === 'ACCESS_PASS_REQUIRED') {
              onOpenAccessPass?.();
            }
            throw new Error(data.error || 'Cloning failed.');
          }

          // 1. Strictly persist into authenticated user's private Firestore collection
          if (currentUser?.uid) {
            try {
              await saveUserClonedVoice(currentUser.uid, currentUser.email || '', {
                id: data.id,
                name: voiceName.trim(),
                description: `Cartesia V4 Cloned Character (${selectedCategory})`,
                category: selectedCategory,
              });
            } catch (fireErr) {
              console.warn('Failed to save voice clone to user Firestore:', fireErr);
            }
          }

          // 2. Notify parent state
          onVoiceCloned({
            id: data.id,
            name: voiceName.trim(),
            description: `Cartesia V4 Cloned Character (${selectedCategory})`,
            category: selectedCategory,
            createdAt: new Date().toLocaleDateString('en-US'),
            isPaidCloned: true,
            isV4: true,
          });
          onSelectClonedVoice(data.id);
          setSuccessMessage('Voice cloned successfully! Saved exclusively to your private account.');
          setTimeout(() => {
            onClose();
            setSuccessMessage(null);
            setIsSubmitting(false);
            isSubmittingRef.current = false;
          }, 1500);
        } catch (err: any) {
          setErrorMessage(err.message || 'Cloning failed.');
          setIsSubmitting(false);
          isSubmittingRef.current = false;
        }
      };
      reader.onerror = () => {
        setErrorMessage('Failed to read audio data.');
        setIsSubmitting(false);
        isSubmittingRef.current = false;
      };
    } catch (err: any) {
      setErrorMessage(err.message);
      setIsSubmitting(false);
      isSubmittingRef.current = false;
    }
  };

  if (!isOpen) return null;

  const isCloneLimitReached = clonedVoices.length >= MAX_CLONED_VOICES_PER_USER;

  const canSubmitClone =
    !isCloneLimitReached &&
    Boolean(recordedAudioBlob) &&
    verificationStatus === 'success' &&
    accuracy >= MIN_VERIFICATION_ACCURACY &&
    !isTranscribing &&
    !isSubmitting;

  return (
    <div className="fixed inset-0 z-[99999] bg-[#090b0e] flex flex-col animate-in fade-in duration-300">
      <div className="flex items-center justify-between p-4 sm:p-6 border-b border-cyan-900/40 bg-[#0a0f1c]/90">
        <div className="flex items-center gap-3">
          <h2 className="text-xl sm:text-2xl font-bold text-white bg-gradient-to-r from-cyan-400 to-fuchsia-400 bg-clip-text text-transparent">
            Voice Cloning
          </h2>
          <span
            className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
              isCloneLimitReached
                ? 'bg-amber-950/60 border-amber-500/50 text-amber-300'
                : 'bg-cyan-950/60 border-cyan-500/40 text-cyan-300'
            }`}
          >
            {clonedVoices.length} / {MAX_CLONED_VOICES_PER_USER} Slots
          </span>
        </div>
        <button
          onClick={onClose}
          className="w-10 h-10 rounded-full bg-cyan-950/50 border border-cyan-500/30 flex items-center justify-center text-cyan-400 hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-6 h-6" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 sm:p-6 flex flex-col items-center justify-start max-w-2xl mx-auto w-full gap-3 sm:gap-4 bg-[#090b0e]">
        <div className="w-full flex flex-col gap-1">
          <label className="text-xs font-semibold text-cyan-300">Voice Name</label>
          <input
            type="text"
            value={voiceName}
            onChange={(e) => setVoiceName(e.target.value)}
            placeholder="e.g. My Own Voice"
            className="w-full bg-[#0a0f1c] border border-cyan-500/30 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:border-cyan-400 outline-none transition-all placeholder:text-stone-600 focus:shadow-[0_0_10px_rgba(0,240,255,0.2)]"
          />
        </div>

        <div className="w-full flex flex-col gap-1">
          <label className="text-xs font-semibold text-cyan-300">Output Category / Persona</label>
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value as CharacterId)}
            className="w-full bg-[#0a0f1c] border border-cyan-500/30 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:border-cyan-400 outline-none transition-all cursor-pointer focus:shadow-[0_0_10px_rgba(0,240,255,0.2)]"
          >
            {CHARACTERS.map((char) => (
              <option key={char.id} value={char.id} className="bg-[#0a0f1c] text-white">
                {char.name}
              </option>
            ))}
          </select>
        </div>

        {isCloneLimitReached && (
          <div className="w-full rounded-xl bg-amber-950/40 border border-amber-500/40 px-4 py-3 flex items-start gap-2.5 text-amber-200">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-[13px] leading-relaxed">
              <span className="font-bold text-amber-300">
                Maximum limit reached ({clonedVoices.length}/{MAX_CLONED_VOICES_PER_USER} voices cloned).
              </span>{' '}
              Delete any saved voice below to free up a slot and clone a new voice.
            </div>
          </div>
        )}

        {/* Live Voice Verification Section */}
        <div className="w-full flex flex-col gap-2">
          <div className="w-full flex items-start sm:items-center gap-2 px-1">
            <Info className="w-3 h-3 text-cyan-400 shrink-0 mt-0.5 sm:mt-0" />
            <p className="text-[11px] sm:text-xs font-normal leading-relaxed text-stone-400">
              <span className="font-bold text-cyan-400 mr-1">Note:</span>
              Click the record button and read the verification script aloud. Complete within{' '}
              <span className="whitespace-nowrap">
                <strong className="font-bold text-cyan-400 text-xs sm:text-sm tracking-wider">15</strong>{' '}
                seconds
              </span>.
            </p>
          </div>

          {/* Random Verification Script Card */}
          <div className="w-full bg-[#11141c] border border-cyan-500/20 rounded-xl p-4 sm:p-5 flex items-center justify-center shadow-inner">
            {isGeneratingScript ? (
              <div className="flex items-center justify-center py-4">
                <Loader2 className="w-6 h-6 animate-spin text-cyan-500" />
              </div>
            ) : (
              <p className="text-base sm:text-lg leading-relaxed text-stone-100 text-center font-medium font-sans select-none">
                {script}
              </p>
            )}
          </div>
        </div>

        {/* Verification Status Feedback */}
        <div className="text-center min-h-[28px] flex items-center justify-center">
          {isRecording && (
            <p className="text-xs sm:text-sm text-rose-400 font-medium flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
              <span>
                {isSpeakingDetected
                  ? 'Voice detected... Keep reading the script clearly'
                  : 'Recording in progress... Read the script clearly'}
              </span>
            </p>
          )}
          {(verificationStatus === 'verifying' || isTranscribing) && !isRecording && (
            <div className="flex items-center justify-center gap-2 text-cyan-400 text-sm font-semibold">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Transcribing & verifying spoken script...</span>
            </div>
          )}
          {verificationStatus === 'success' && !isRecording && !isTranscribing && (
            <div className="flex items-center justify-center gap-2 text-emerald-400 text-sm font-bold">
              <CheckCircle2 className="w-4 h-4" />
              <span>Voice and script successfully verified!</span>
            </div>
          )}
          {verificationStatus === 'failed' && !isRecording && !isTranscribing && (
            <div className="flex items-center justify-center gap-2 text-rose-400 text-xs sm:text-sm font-bold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                Script match: {accuracy}%. Please read the script clearly and re-record.
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-col items-center gap-3">
          {!recordedAudioBlob ? (
            <div className="flex items-center justify-center gap-3">
              <div className="w-16" />
              <div className="relative">
                {isRecording && <div className="absolute inset-0 rounded-full bg-rose-500/20 animate-ping" />}
                <button
                  onClick={isRecording ? stopRecording : startRecording}
                  disabled={!isRecording && isCloneLimitReached}
                  className={`w-16 h-16 sm:w-18 sm:h-18 rounded-full flex items-center justify-center transition-all shadow-2xl relative z-10 ${
                    !isRecording && isCloneLimitReached
                      ? 'bg-stone-800 text-stone-500 opacity-50 cursor-not-allowed'
                      : isRecording
                      ? 'bg-rose-600 hover:bg-rose-500 ring-4 ring-rose-500/30 cursor-pointer'
                      : 'bg-cyan-600 hover:bg-cyan-500 cursor-pointer'
                  }`}
                  title={isCloneLimitReached ? 'Limit reached (3/3). Delete a voice below first.' : isRecording ? 'Stop' : 'Record'}
                >
                  {isRecording ? <Square className="w-7 h-7 text-white" /> : <Mic className="w-7 h-7 text-white" />}
                </button>
              </div>
              <div className="w-16 flex items-center justify-start">
                <span
                  className={`inline-block font-mono text-xs font-semibold px-2 py-1 rounded-md border transition-all ${
                    isRecording
                      ? 'text-rose-400 bg-rose-950/60 border-rose-500/40 animate-pulse'
                      : 'text-stone-400 bg-stone-900 border-stone-800'
                  }`}
                >
                  00:{recordingSeconds < 10 ? `0${recordingSeconds}` : recordingSeconds}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-4">
              <button
                onClick={resetRecording}
                disabled={isTranscribing || isSubmitting}
                className="px-5 py-2.5 rounded-xl bg-stone-800 text-stone-300 font-bold text-sm hover:bg-stone-700 transition-all cursor-pointer disabled:opacity-50"
              >
                Re-record
              </button>
              <button
                onClick={handleCloneSubmit}
                disabled={!canSubmitClone}
                className="px-6 py-2.5 rounded-xl bg-cyan-600 text-white font-bold text-sm hover:bg-cyan-500 transition-all shadow-lg shadow-cyan-900/50 flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Cloning...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-4 h-4" />
                    <span>Clone Voice</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Global Progress, Error & Success messages */}
        {isSubmitting && (
          <div className="w-full bg-cyan-950/80 border border-cyan-500/60 rounded-xl p-3.5 flex items-center justify-center gap-3 animate-pulse shadow-lg">
            <Loader2 className="w-5 h-5 text-cyan-400 animate-spin shrink-0" />
            <span className="text-xs sm:text-sm font-bold text-cyan-200">
              Voice cloning in progress, please wait...
            </span>
          </div>
        )}

        {errorMessage && (
          <div className="w-full text-center">
            <p className="text-rose-400 text-xs sm:text-sm font-semibold">{errorMessage}</p>
          </div>
        )}
        {successMessage && (
          <div className="w-full text-center">
            <p className="text-emerald-400 text-xs sm:text-sm font-semibold">{successMessage}</p>
          </div>
        )}

        {/* User's Own Cloned Characters List */}
        {clonedVoices.length > 0 && (
          <div className="w-full mt-4 flex flex-col gap-2.5 pt-4 border-t border-stone-800/80">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-stone-300">
                <Lock className="w-3.5 h-3.5 text-cyan-400" />
                <span>
                  Your Custom Cloned Characters ({clonedVoices.length} / {MAX_CLONED_VOICES_PER_USER})
                </span>
              </div>
              <span className="text-[11px] text-cyan-400/80 font-medium">🔒 Stored privately under your account</span>
            </div>

            <div className="flex flex-col gap-2 max-h-52 overflow-y-auto pr-1">
              {clonedVoices.map((voice) => {
                const isSelected = selectedClonedVoiceId === voice.id;
                const cleanName = voice.name.replace(/^[💎\s]+/, '').split(' - ')[0].trim();
                return (
                  <div
                    key={voice.id}
                    className={`w-full p-3 rounded-xl border flex items-center justify-between gap-3 transition-all ${
                      isSelected
                        ? 'bg-cyan-950/40 border-cyan-500/60 shadow-[0_0_12px_rgba(6,182,212,0.15)]'
                        : 'bg-[#11141c] border-stone-800/80 hover:border-stone-700'
                    }`}
                  >
                    <div
                      className="flex-1 min-w-0 cursor-pointer"
                      onClick={() => onSelectClonedVoice(voice.id)}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-white truncate">{cleanName}</span>
                        {isSelected && (
                          <span className="text-[10px] bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 px-2 py-0.5 rounded-full font-bold">
                            Active
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {confirmDeleteVoiceId === voice.id ? (
                        <div className="flex items-center gap-1.5 animate-in fade-in zoom-in-95 duration-150">
                          <button
                            type="button"
                            disabled={isDeletingVoiceId === voice.id}
                            onClick={async (e) => {
                              e.stopPropagation();
                              setIsDeletingVoiceId(voice.id);
                              try {
                                const idToken = await getFirebaseIdToken().catch(() => null);
                                if (idToken) {
                                  await fetch('/api/cartesia-delete-voice', {
                                    method: 'POST',
                                    headers: {
                                      'Content-Type': 'application/json',
                                      Authorization: `Bearer ${idToken}`,
                                    },
                                    body: JSON.stringify({ voiceId: voice.id }),
                                  }).catch(() => {});
                                }
                                if (currentUser?.uid) {
                                  await deleteUserClonedVoice(voice.id);
                                }
                              } catch (err) {
                                console.warn('Could not delete from Firestore:', err);
                              }
                              onDeleteVoice(voice.id);
                              setErrorMessage(null);
                              setIsDeletingVoiceId(null);
                              setConfirmDeleteVoiceId(null);
                            }}
                            className="px-2.5 py-1 text-[11px] font-bold bg-rose-600 hover:bg-rose-500 text-white rounded-lg flex items-center gap-1 transition-all cursor-pointer shadow-[0_0_8px_rgba(244,63,94,0.4)] disabled:opacity-50"
                            title="Confirm delete"
                          >
                            {isDeletingVoiceId === voice.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Trash2 className="w-3 h-3" />
                            )}
                            <span>Delete</span>
                          </button>
                          <button
                            type="button"
                            disabled={isDeletingVoiceId === voice.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteVoiceId(null);
                            }}
                            className="w-7 h-7 rounded-lg bg-stone-800 text-stone-400 hover:text-stone-200 flex items-center justify-center transition-colors cursor-pointer"
                            title="Cancel"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteVoiceId(voice.id);
                          }}
                          title="Delete character"
                          className="w-8 h-8 rounded-lg bg-stone-900 border border-stone-800 text-stone-400 hover:text-rose-400 hover:border-rose-500/40 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="p-6 text-center border-t border-stone-800">
        <span className="text-[10px] uppercase tracking-widest text-stone-600 font-bold">PlayVear Secure Cloning</span>
      </div>
    </div>
  );
};
