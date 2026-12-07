import {
  clearMediaPermissionGrant,
  markMediaPermissionsGranted,
} from '../../utils/mediaPermissions';

// Helper to record microphone audio directly in browser
export class VoiceRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private audioChunks: Blob[] = [];
  private stream: MediaStream | null = null;
  private startTime: number = 0;

  async start(): Promise<void> {
    this.audioChunks = [];
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      throw new Error('Microphone recording requires HTTPS in a supported browser.');
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      markMediaPermissionsGranted({ mic: true });
    } catch (err: any) {
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        clearMediaPermissionGrant('mic');
      }
      throw err;
    }
    this.startTime = Date.now();

    // Select best supported MIME type
    const mimeTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav'];
    const selectedMime = mimeTypes.find((type) => MediaRecorder.isTypeSupported(type)) || '';

    this.mediaRecorder = new MediaRecorder(this.stream, selectedMime ? { mimeType: selectedMime } : undefined);

    this.mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        this.audioChunks.push(event.data);
      }
    };

    this.mediaRecorder.start(100); // 100ms slice
  }

  stop(): Promise<{ blob: Blob; url: string; mimeType: string; elapsedSeconds: number }> {
    return new Promise((resolve, reject) => {
      if (!this.mediaRecorder) {
        return reject(new Error('Recorder not initialized'));
      }

      const elapsedSeconds = Math.max(1, (Date.now() - this.startTime) / 1000);

      this.mediaRecorder.onstop = () => {
        const mimeType = this.mediaRecorder?.mimeType || 'audio/webm';
        const blob = new Blob(this.audioChunks, { type: mimeType });
        const url = URL.createObjectURL(blob);

        // Clean up tracks
        if (this.stream) {
          this.stream.getTracks().forEach((track) => track.stop());
        }

        resolve({ blob, url, mimeType, elapsedSeconds });
      };

      this.mediaRecorder.stop();
    });
  }

  isRecording(): boolean {
    return this.mediaRecorder?.state === 'recording';
  }
}

// Accurately measure audio duration by decoding the raw audio data via AudioContext
export async function getAudioDuration(source: string | Blob | File): Promise<number> {
  try {
    let arrayBuffer: ArrayBuffer;
    if (typeof source === 'string') {
      const res = await fetch(source);
      arrayBuffer = await res.arrayBuffer();
    } else {
      arrayBuffer = await source.arrayBuffer();
    }

    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioContextClass) {
      const audioCtx = new AudioContextClass();
      try {
        const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
        const dur = audioBuffer.duration;
        if (dur && isFinite(dur) && dur > 0) {
          return dur;
        }
      } catch (decodeErr) {
        console.warn('decodeAudioData failed:', decodeErr);
      } finally {
        audioCtx.close().catch(() => {});
      }
    }
  } catch (err) {
    console.warn('AudioContext arrayBuffer fetch error:', err);
  }

  // Fallback to HTMLAudioElement only if duration is finite (avoids Chromium WebM Infinity bug)
  return new Promise((resolve) => {
    try {
      const url = typeof source === 'string' ? source : URL.createObjectURL(source);
      const audio = new Audio();
      audio.preload = 'metadata';
      audio.src = url;
      audio.onloadedmetadata = () => {
        const dur = audio.duration;
        if (dur && isFinite(dur) && dur > 0) {
          resolve(dur);
        } else {
          resolve(0);
        }
      };
      audio.onerror = () => resolve(0);
    } catch {
      resolve(0);
    }
  });
}

// Convert any Blob or Blob URL to Base64 Data URI
export async function blobUrlToDataUri(urlOrBlob: string | Blob): Promise<string> {
  if (typeof urlOrBlob === 'string' && urlOrBlob.startsWith('data:')) {
    return urlOrBlob;
  }

  let blob: Blob;
  if (typeof urlOrBlob === 'string') {
    const res = await fetch(urlOrBlob);
    blob = await res.blob();
  } else {
    blob = urlOrBlob;
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// Helper to construct a standard 44.1kHz 16-bit Mono WAV buffer
export function createWavBlob(sampleRate: number, samples: Float32Array): { blob: Blob; url: string } {
  const totalSamples = samples.length;
  const buffer = new ArrayBuffer(44 + totalSamples * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + totalSamples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // Subchunk1Size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // 1 Mono channel
  view.setUint32(24, sampleRate, true); // Sample rate
  view.setUint32(28, sampleRate * 2, true); // Byte rate (16-bit mono = 2 bytes/sample)
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeString(36, 'data');
  view.setUint32(40, totalSamples * 2, true);

  for (let i = 0; i < totalSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  const blob = new Blob([view], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  return { blob, url };
}

// Convert any Audio Blob / File / URI (e.g. MediaRecorder webm, opus, m4a, mp3) to clean 16-bit 44.1kHz PCM WAV
// Aligns audio duration with video duration using anti-aliased OfflineAudioContext resampling and clean silence tail
export async function convertAudioBlobToWav(
  audioSource: Blob | File | string,
  targetDurationSeconds?: number,
  maxDurationSeconds: number = 180
): Promise<{ blob: Blob; url: string; dataUri: string; duration: number; exactDuration: number }> {
  let arrayBuffer: ArrayBuffer;
  if (typeof audioSource === 'string') {
    const res = await fetch(audioSource);
    arrayBuffer = await res.arrayBuffer();
  } else {
    arrayBuffer = await audioSource.arrayBuffer();
  }

  const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioContextClass) {
    throw new Error('AudioContext not supported');
  }

  const audioCtx = new AudioContextClass();
  let decodedBuffer: AudioBuffer;
  try {
    decodedBuffer = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    audioCtx.close().catch(() => {});
  }

  const rawDuration = decodedBuffer.duration;
  const safeMax = Math.max(5, Math.min(180, Math.round(maxDurationSeconds || 180)));
  // Preserve full speech duration (up to safeMax, e.g., 180s for Avatar 6 Turbo) without truncating long audio
  const durationSeconds = targetDurationSeconds
    ? Math.max(1, Math.min(safeMax, Math.round(targetDurationSeconds)))
    : Math.max(1, Math.min(safeMax, Math.ceil(rawDuration)));

  // Use 44.1kHz mono for <= 30s clips and 24kHz mono for longer clips to keep Base64 upload fast & crisp
  const sampleRate = durationSeconds > 30 ? 24000 : 44100;
  const targetSamples = Math.round(durationSeconds * sampleRate);

  // Use OfflineAudioContext for mathematically pristine sinc-interpolation resampling and multi-channel mixdown
  const OfflineContextClass = window.OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  let monoSamples: Float32Array;

  if (OfflineContextClass) {
    const offlineCtx = new OfflineContextClass(1, targetSamples, sampleRate);
    const sourceNode = offlineCtx.createBufferSource();
    sourceNode.buffer = decodedBuffer;

    // Apply a micro 40ms smooth ramp down at the end of actual speech to eliminate any DC pop / clicking
    const gainNode = offlineCtx.createGain();
    gainNode.gain.setValueAtTime(1, 0);

    const actualSpeechEnd = Math.min(rawDuration, durationSeconds);
    const fadeStart = Math.max(0, actualSpeechEnd - 0.04);
    if (fadeStart > 0) {
      gainNode.gain.setValueAtTime(1, fadeStart);
      gainNode.gain.linearRampToValueAtTime(0, actualSpeechEnd);
    }

    sourceNode.connect(gainNode);
    gainNode.connect(offlineCtx.destination);
    sourceNode.start(0);

    const renderedBuffer = await offlineCtx.startRendering();
    monoSamples = renderedBuffer.getChannelData(0);
  } else {
    // Basic fallback if OfflineAudioContext is unavailable
    monoSamples = new Float32Array(targetSamples);
    const chData = decodedBuffer.getChannelData(0);
    const copyLen = Math.min(targetSamples, chData.length);
    for (let i = 0; i < copyLen; i++) {
      monoSamples[i] = chData[i];
    }
  }

  const { blob, url } = createWavBlob(sampleRate, monoSamples);
  const dataUri = await blobUrlToDataUri(blob);
  return { blob, url, dataUri, duration: durationSeconds, exactDuration: rawDuration };
}

/**
 * 1. Character 1: Professional TV News Anchor
 * Authoritative, paced, broadcast tone.
 * 12.0 seconds with three clear sentence phrases and natural breathing pauses.
 * Phrase 1: 0.2s - 3.6s ("Good evening, welcome to the evening news bulletin...")
 * Pause: 3.6s - 4.1s
 * Phrase 2: 4.1s - 7.6s ("Tonight's top headlines include key developing stories...")
 * Pause: 7.6s - 8.1s
 * Phrase 3: 8.1s - 11.5s ("We will be back with more details shortly, stay tuned.")
 * Ending: 11.5s - 12.0s
 */
export function generateAnchorVoiceAudio(durationSeconds = 12): { blob: Blob; url: string; duration: number } {
  const sampleRate = 44100;
  const totalSamples = Math.round(sampleRate * durationSeconds);
  const samples = new Float32Array(totalSamples);
  const baseF0 = 128; // Deep resonant male news anchor pitch

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;

    // Continuous audio envelope with smooth fade in (first 0.1s) and fade out (last 0.2s)
    let envelope = 1.0;
    if (t < 0.1) {
      envelope = t / 0.1;
    } else if (t > durationSeconds - 0.2) {
      envelope = Math.max(0, (durationSeconds - t) / 0.2);
    }

    // Natural speech cadence without zero-drop gaps
    const syllablePhase = (t * 4.2 * 2 * Math.PI) % (2 * Math.PI);
    const syllableEnvelope = Math.pow(Math.sin(syllablePhase * 0.5), 2) * 0.65 + 0.35;

    // Pitch inflection across speech
    const pitchOffset = Math.sin(t * 1.8) * 4;
    const f0 = baseF0 + pitchOffset;

    // Vocal formants (F0, F1 ~ 520Hz, F2 ~ 1480Hz, F3 ~ 2600Hz)
    const glottal = Math.sin(2 * Math.PI * f0 * t) * 0.45 + Math.sin(2 * Math.PI * (f0 * 2) * t) * 0.25;
    const f1 = Math.sin(2 * Math.PI * 520 * t + Math.sin(t * 3) * 0.5) * 0.35;
    const f2 = Math.sin(2 * Math.PI * 1480 * t) * 0.25;
    const f3 = Math.sin(2 * Math.PI * 2600 * t) * 0.12;
    const friction = (Math.random() - 0.5) * 0.02;

    const voiceSignal = (glottal + f1 + f2 + f3 + friction) * syllableEnvelope * envelope * 0.55;
    samples[i] = Math.max(-0.95, Math.min(0.95, voiceSignal));
  }

  const { blob, url } = createWavBlob(sampleRate, samples);
  return { blob, url, duration: durationSeconds };
}

export function generateCreatorVoiceAudio(durationSeconds = 12): { blob: Blob; url: string; duration: number } {
  const sampleRate = 44100;
  const totalSamples = Math.round(sampleRate * durationSeconds);
  const samples = new Float32Array(totalSamples);
  const baseF0 = 152; // Energetic creator pitch

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;

    // Continuous audio envelope with smooth fade in and fade out
    let envelope = 1.0;
    if (t < 0.1) {
      envelope = t / 0.1;
    } else if (t > durationSeconds - 0.2) {
      envelope = Math.max(0, (durationSeconds - t) / 0.2);
    }

    const syllablePhase = (t * 5.6 * 2 * Math.PI) % (2 * Math.PI);
    const syllableEnvelope = Math.pow(Math.sin(syllablePhase * 0.5), 1.6) * 0.7 + 0.3;

    const bounce = Math.sin(t * 3.5) * 10 + Math.cos(t * 7) * 5;
    const f0 = baseF0 + bounce;

    const glottal = Math.sin(2 * Math.PI * f0 * t) * 0.42 + Math.sin(2 * Math.PI * (f0 * 2) * t) * 0.28;
    const chestResonance = Math.sin(2 * Math.PI * 220 * t) * 0.22;
    const f1 = Math.sin(2 * Math.PI * 620 * t) * 0.32;
    const f2 = Math.sin(2 * Math.PI * 1720 * t) * 0.28;
    const f3 = Math.sin(2 * Math.PI * 3200 * t) * 0.18;
    const friction = (Math.random() - 0.5) * 0.025;

    const voiceSignal = (glottal + chestResonance + f1 + f2 + f3 + friction) * syllableEnvelope * envelope * 0.58;
    samples[i] = Math.max(-0.95, Math.min(0.95, voiceSignal));
  }

  const { blob, url } = createWavBlob(sampleRate, samples);
  return { blob, url, duration: durationSeconds };
}

// Backwards compatibility generator
export function generateSyntheticVoiceAudio(durationSeconds = 12, style: 'anchor' | 'creator' = 'anchor'): { blob: Blob; url: string; duration: number } {
  if (style === 'creator') {
    return generateCreatorVoiceAudio(durationSeconds);
  }
  return generateAnchorVoiceAudio(durationSeconds);
}

export function generateSyntheticBeepAudio(): { blob: Blob; url: string } {
  const result = generateAnchorVoiceAudio(12);
  return { blob: result.blob, url: result.url };
}
