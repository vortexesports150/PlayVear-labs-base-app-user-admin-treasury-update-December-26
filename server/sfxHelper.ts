import fs from 'fs';
import path from 'path';

export const SFX_TYPES = [
  'pop',
  'click',
  'whoosh',
  'swish_fast',
  'impact',
  'sub_drop',
  'ding',
  'chime',
  'sparkle',
  'snap',
  'camera_shutter',
  'typewriter',
  'riser',
  'alert_ping',
  'glitch',
] as const;

export type SfxType = (typeof SFX_TYPES)[number];

export interface SfxTimelineEvent {
  time: number; // in seconds
  type: SfxType;
  volume?: number;
}

const SAMPLE_RATE = 48000;
const NUM_CHANNELS = 2; // Stereo

function biquadBandpass(
  input: number,
  centerFreq: number,
  Q: number,
  state: { x1: number; x2: number; y1: number; y2: number }
): number {
  const safeFreq = Math.max(40, Math.min(SAMPLE_RATE * 0.42, centerFreq));
  const w0 = (2 * Math.PI * safeFreq) / SAMPLE_RATE;
  const alpha = Math.sin(w0) / (2 * Q);
  const b0 = alpha;
  const b1 = 0;
  const b2 = -alpha;
  const a0 = 1 + alpha;
  const a1 = -2 * Math.cos(w0);
  const a2 = 1 - alpha;

  const out = (b0 * input + b1 * state.x1 + b2 * state.x2 - a1 * state.y1 - a2 * state.y2) / a0;
  state.x2 = state.x1;
  state.x1 = input;
  state.y2 = state.y1;
  state.y1 = out;
  return out;
}

/**
 * Generates pristine 48kHz 16-bit stereo PCM for 15 distinct studio sound effects.
 * Uses phase-accurate oscillators, musical harmonics, and resonant bandpass filtering
 * (zero raw white-noise static).
 */
function generateSfxSamples(type: SfxType): Int16Array {
  let durationSec = 0.20;
  switch (type) {
    case 'click':
      durationSec = 0.08;
      break;
    case 'pop':
      durationSec = 0.16;
      break;
    case 'snap':
      durationSec = 0.14;
      break;
    case 'typewriter':
      durationSec = 0.12;
      break;
    case 'swish_fast':
      durationSec = 0.19;
      break;
    case 'camera_shutter':
      durationSec = 0.22;
      break;
    case 'glitch':
      durationSec = 0.22;
      break;
    case 'whoosh':
      durationSec = 0.34;
      break;
    case 'alert_ping':
      durationSec = 0.36;
      break;
    case 'riser':
      durationSec = 0.42;
      break;
    case 'impact':
      durationSec = 0.46;
      break;
    case 'sub_drop':
      durationSec = 0.56;
      break;
    case 'ding':
      durationSec = 0.55;
      break;
    case 'chime':
      durationSec = 0.62;
      break;
    case 'sparkle':
      durationSec = 0.68;
      break;
  }

  const numFrames = Math.floor(SAMPLE_RATE * durationSec);
  const floatL = new Float32Array(numFrames);
  const floatR = new Float32Array(numFrames);

  let phase1 = 0;
  let phase2 = 0;
  let phase3 = 0;
  let lp1 = 0;
  const bpState = { x1: 0, x2: 0, y1: 0, y2: 0 };

  for (let i = 0; i < numFrames; i++) {
    const t = i / SAMPLE_RATE;
    const progress = t / durationSec;
    let left = 0;
    let right = 0;

    if (type === 'pop') {
      // 1. Juicy TikTok bubble POP (340Hz -> 920Hz -> 170Hz)
      const attack = Math.min(1, t / 0.004);
      const env = attack * Math.exp(-t * 24);
      const instFreq =
        t < 0.025
          ? 340 + (t / 0.025) * 580
          : 920 * Math.exp(-(t - 0.025) * 28) + 170;
      phase1 += (2 * Math.PI * instFreq) / SAMPLE_RATE;
      phase2 += (2 * Math.PI * instFreq * 2.0) / SAMPLE_RATE;
      const body = Math.sin(phase1) * 0.85 + Math.sin(phase2) * 0.22 * Math.exp(-t * 45);
      const sample = Math.tanh(body * 1.6) * env * 0.92;
      left = sample;
      right = sample;
    } else if (type === 'click') {
      // 2. Crisp mechanical UI / option tap
      const attack = Math.min(1, t / 0.0015);
      const env = attack * Math.exp(-t * 65);
      const f1 = 1650 * Math.exp(-t * 55) + 420;
      const f2 = 2900 * Math.exp(-t * 75) + 800;
      phase1 += (2 * Math.PI * f1) / SAMPLE_RATE;
      phase2 += (2 * Math.PI * f2) / SAMPLE_RATE;
      const sample = Math.tanh((Math.sin(phase1) * 0.65 + Math.sin(phase2) * 0.35) * 1.8) * env * 0.9;
      left = sample;
      right = sample;
    } else if (type === 'whoosh') {
      // 3. Smooth airy resonant bandpass swoosh (260Hz -> 1350Hz -> 240Hz)
      const rawNoise = Math.random() * 2 - 1;
      const centerFreq = 260 + 1100 * Math.pow(Math.sin(progress * Math.PI), 1.4);
      const bp = biquadBandpass(rawNoise, centerFreq, 2.8, bpState);
      lp1 = lp1 * 0.72 + bp * 0.28;
      const windFreq = 110 + 140 * Math.sin(progress * Math.PI);
      phase1 += (2 * Math.PI * windFreq) / SAMPLE_RATE;
      const env = Math.pow(Math.sin(progress * Math.PI), 1.8);
      const panL = 0.65 + 0.35 * Math.cos(progress * Math.PI);
      const panR = 0.65 - 0.35 * Math.cos(progress * Math.PI);
      const core = (lp1 * 2.1 + Math.sin(phase1) * 0.14) * env * 0.64;
      left = Math.tanh(core * panL);
      right = Math.tanh(core * panR);
    } else if (type === 'swish_fast') {
      // 4. Snappy rapid whip-swish for fast slide_left / slide_right captions
      const rawNoise = Math.random() * 2 - 1;
      const centerFreq = 450 + 1750 * Math.sin(progress * Math.PI);
      const bp = biquadBandpass(rawNoise, centerFreq, 3.4, bpState);
      const zipFreq = 280 + 520 * Math.sin(progress * Math.PI);
      phase1 += (2 * Math.PI * zipFreq) / SAMPLE_RATE;
      const env = Math.pow(Math.sin(progress * Math.PI), 1.5);
      const panL = 0.55 + 0.45 * Math.cos(progress * Math.PI);
      const panR = 0.55 - 0.45 * Math.cos(progress * Math.PI);
      const core = (bp * 1.9 + Math.sin(phase1) * 0.22) * env * 0.62;
      left = Math.tanh(core * panL);
      right = Math.tanh(core * panR);
    } else if (type === 'impact') {
      // 5. Deep punchy cinematic chest thud (185Hz -> 54Hz + slap transient)
      const attack = Math.min(1, t / 0.004);
      const subFreq = 185 * Math.exp(-t * 14) + 54;
      phase1 += (2 * Math.PI * subFreq) / SAMPLE_RATE;
      phase2 += (2 * Math.PI * (subFreq * 2.0)) / SAMPLE_RATE;
      const subEnv = attack * Math.exp(-t * 7.5);
      const subTone = Math.sin(phase1) * 0.8 + Math.sin(phase2) * 0.35 * Math.exp(-t * 14);
      const transientFreq = 420 * Math.exp(-t * 45) + 120;
      phase3 += (2 * Math.PI * transientFreq) / SAMPLE_RATE;
      const transient = Math.sin(phase3) * Math.exp(-t * 42) * 0.48;
      const sample = Math.tanh((subTone * subEnv + transient) * 1.45) * 0.92;
      left = sample;
      right = sample;
    } else if (type === 'sub_drop') {
      // 6. Viral 808 sub bass drop (145Hz -> 40Hz smooth long glide + warm saturation)
      const attack = Math.min(1, t / 0.006);
      const glideFreq = 110 * Math.exp(-t * 6.0) + 42;
      phase1 += (2 * Math.PI * glideFreq) / SAMPLE_RATE;
      phase2 += (2 * Math.PI * (glideFreq * 2.0)) / SAMPLE_RATE; // Harmonics for phone speaker audibility
      const env = attack * Math.exp(-t * 4.5);
      const core = Math.sin(phase1) * 0.78 + Math.sin(phase2) * 0.38 * Math.exp(-t * 6.5);
      const punch = Math.sin(2 * Math.PI * 260 * t) * Math.exp(-t * 50) * 0.35;
      const sample = Math.tanh((core * env + punch) * 1.55) * 0.94;
      left = sample;
      right = sample;
    } else if (type === 'ding') {
      // 7. Bright crystal bell ding (C6 + G6 + C7)
      const attack = Math.min(1, t / 0.004);
      phase1 += (2 * Math.PI * 1046.5) / SAMPLE_RATE;
      phase2 += (2 * Math.PI * 1568.0) / SAMPLE_RATE;
      phase3 += (2 * Math.PI * 2093.0) / SAMPLE_RATE;
      const tone =
        Math.sin(phase1) * 0.62 * attack * Math.exp(-t * 6.5) +
        Math.sin(phase2) * 0.28 * attack * Math.exp(-t * 10.5) +
        Math.sin(phase3) * 0.14 * attack * Math.exp(-t * 16);
      const sample = Math.tanh(tone * 1.25) * 0.88;
      left = sample;
      right = sample;
    } else if (type === 'chime') {
      // 8. Rising two-note question/reveal chime (E6 -> B6)
      const n1 = Math.sin(2 * Math.PI * 1318.5 * t) * Math.min(1, t / 0.005) * Math.exp(-t * 7.5) * 0.55;
      const t2 = Math.max(0, t - 0.085);
      const n2 =
        t >= 0.085
          ? Math.sin(2 * Math.PI * 1975.5 * t2) * Math.min(1, t2 / 0.005) * Math.exp(-t2 * 6.5) * 0.58
          : 0;
      const sample = Math.tanh((n1 + n2) * 1.2) * 0.88;
      left = sample * 0.96;
      right = sample;
    } else if (type === 'sparkle') {
      // 9. Magical 4-note ascending success shimmer (C6 -> E6 -> G6 -> C7)
      const notes = [
        { freq: 1046.5, start: 0.0 },
        { freq: 1318.5, start: 0.055 },
        { freq: 1568.0, start: 0.11 },
        { freq: 2093.0, start: 0.165 },
      ];
      let mixL = 0;
      let mixR = 0;
      for (let n = 0; n < notes.length; n++) {
        const dt = t - notes[n].start;
        if (dt >= 0) {
          const env = Math.min(1, dt / 0.005) * Math.exp(-dt * 7.2);
          const osc = Math.sin(2 * Math.PI * notes[n].freq * dt) * env * 0.36;
          mixL += osc * (n % 2 === 0 ? 1.0 : 0.8);
          mixR += osc * (n % 2 === 1 ? 1.0 : 0.8);
        }
      }
      left = Math.tanh(mixL * 1.2) * 0.9;
      right = Math.tanh(mixR * 1.2) * 0.9;
    } else if (type === 'snap') {
      // 10. Crisp finger-snap crack (bandpass woody snap 1850Hz + tight 260Hz body pop)
      const rawNoise = Math.random() * 2 - 1;
      const snapBand = biquadBandpass(rawNoise, 1950, 3.2, bpState) * Math.exp(-t * 58) * 1.8;
      const snapFreq = 320 * Math.exp(-t * 40) + 140;
      phase1 += (2 * Math.PI * snapFreq) / SAMPLE_RATE;
      const woodBody = Math.sin(phase1) * Math.exp(-t * 42) * 0.6;
      const attack = Math.min(1, t / 0.0012);
      const sample = Math.tanh((snapBand + woodBody) * attack * 1.5) * 0.92;
      left = sample;
      right = sample;
    } else if (type === 'camera_shutter') {
      // 11. Authentic double-click mechanical DSLR camera shutter (pulse1 @0ms + pulse2 @52ms)
      const rawNoise = Math.random() * 2 - 1;
      const bp = biquadBandpass(rawNoise, 2400, 2.2, bpState);
      const pulse1 = Math.exp(-t * 95) * (bp * 1.6 + Math.sin(2 * Math.PI * 1950 * t) * 0.55);
      const t2 = Math.max(0, t - 0.052);
      const pulse2 =
        t >= 0.052
          ? Math.exp(-t2 * 85) * (bp * 1.4 + Math.sin(2 * Math.PI * 1550 * t2) * 0.5)
          : 0;
      const sample = Math.tanh((pulse1 + pulse2 * 0.9) * 1.65) * 0.9;
      left = sample;
      right = sample;
    } else if (type === 'typewriter') {
      // 12. Crisp mechanical typewriter key strike (dry hammer clack + metallic ring)
      const rawNoise = Math.random() * 2 - 1;
      const clack = biquadBandpass(rawNoise, 3100, 2.8, bpState) * Math.exp(-t * 90) * 1.5;
      const metalRing =
        Math.sin(2 * Math.PI * 2450 * t) * Math.exp(-t * 55) * 0.35 +
        Math.sin(2 * Math.PI * 920 * t) * Math.exp(-t * 70) * 0.45;
      const sample = Math.tanh((clack + metalRing) * Math.min(1, t / 0.001) * 1.6) * 0.88;
      left = sample;
      right = sample;
    } else if (type === 'riser') {
      // 13. Tight tension buildup sweep (200Hz -> 820Hz rising pitch + airy bandpass sweep)
      const rawNoise = Math.random() * 2 - 1;
      const airFreq = 320 + Math.pow(progress, 1.8) * 1900;
      const bpAir = biquadBandpass(rawNoise, airFreq, 3.6, bpState);
      const synthFreq = 190 + Math.pow(progress, 2.0) * 620;
      phase1 += (2 * Math.PI * synthFreq) / SAMPLE_RATE;
      phase2 += (2 * Math.PI * (synthFreq * 1.5)) / SAMPLE_RATE;
      const env = Math.pow(progress, 1.6) * (progress > 0.9 ? (1 - progress) / 0.1 : 1);
      const core = (bpAir * 1.6 + Math.sin(phase1) * 0.45 + Math.sin(phase2) * 0.2) * env;
      const sample = Math.tanh(core * 1.35) * 0.86;
      left = sample * (0.85 + 0.15 * Math.cos(progress * Math.PI));
      right = sample * (0.85 + 0.15 * Math.sin(progress * Math.PI));
    } else if (type === 'alert_ping') {
      // 14. Sharp urgent double-tone alert notification ping (F#6 1480Hz -> A6 1760Hz)
      const p1 = Math.sin(2 * Math.PI * 1480 * t) * Math.min(1, t / 0.003) * Math.exp(-t * 14) * 0.58;
      const t2 = Math.max(0, t - 0.075);
      const p2 =
        t >= 0.075
          ? Math.sin(2 * Math.PI * 1760 * t2) * Math.min(1, t2 / 0.003) * Math.exp(-t2 * 9.5) * 0.65
          : 0;
      const sample = Math.tanh((p1 + p2) * 1.25) * 0.88;
      left = sample;
      right = sample;
    } else if (type === 'glitch') {
      // 15. Crisp 3-step cyber-digital tech blip
      const stepFreq = progress < 0.35 ? 1150 : progress < 0.65 ? 740 : 1480;
      phase1 += (2 * Math.PI * stepFreq) / SAMPLE_RATE;
      phase2 += (2 * Math.PI * (stepFreq * 1.5)) / SAMPLE_RATE;
      const gate = Math.sin(progress * Math.PI * 6) > -0.2 ? 1 : 0.15;
      const env = Math.min(1, t / 0.003) * Math.exp(-t * 11) * gate;
      const sample = Math.tanh((Math.sin(phase1) * 0.7 + Math.sin(phase2) * 0.3) * 1.5) * env * 0.86;
      left = sample;
      right = sample * 0.92;
    }

    floatL[i] = left;
    floatR[i] = right;
  }

  // Smooth fade-out on final 6ms to guarantee zero end-click
  const fadeFrames = Math.min(numFrames, Math.floor(SAMPLE_RATE * 0.006));
  for (let k = 0; k < fadeFrames; k++) {
    const idx = numFrames - 1 - k;
    const g = k / fadeFrames;
    floatL[idx] *= g;
    floatR[idx] *= g;
  }

  const samples = new Int16Array(numFrames * NUM_CHANNELS);
  for (let i = 0; i < numFrames; i++) {
    const intL = Math.max(-32768, Math.min(32767, Math.round(floatL[i] * 25000)));
    const intR = Math.max(-32768, Math.min(32767, Math.round(floatR[i] * 25000)));
    samples[i * 2] = intL;
    samples[i * 2 + 1] = intR;
  }

  return samples;
}

const sfxCache = new Map<string, Int16Array>();

function getCachedSfxSamples(type: SfxType): Int16Array {
  const safeType: SfxType = (SFX_TYPES as readonly string[]).includes(type) ? type : 'pop';
  let cached = sfxCache.get(safeType);
  if (!cached) {
    cached = generateSfxSamples(safeType);
    sfxCache.set(safeType, cached);
  }
  return cached;
}

/**
 * Builds a single complete stereo 48kHz WAV audio file for the entire video timeline
 * placing sound effects at their exact timestamps with smooth soft-clipping mix.
 */
export function buildSfxTimelineWav(
  events: SfxTimelineEvent[],
  durationSec: number,
  outputPath: string
): boolean {
  if (!events || events.length === 0) return false;

  const validDur = Math.max(1, durationSec || 15);
  const totalFrames = Math.ceil(validDur * SAMPLE_RATE);
  const totalSamples = totalFrames * NUM_CHANNELS;
  const masterFloat = new Float32Array(totalSamples);

  let addedCount = 0;
  for (const ev of events) {
    if (typeof ev.time !== 'number' || isNaN(ev.time) || ev.time < 0) continue;
    const startFrame = Math.floor(ev.time * SAMPLE_RATE);
    if (startFrame >= totalFrames) continue;

    const sfxSamples = getCachedSfxSamples(ev.type);
    const vol = typeof ev.volume === 'number' && ev.volume > 0 ? Math.min(1.2, ev.volume) : 0.95;

    for (let i = 0; i < sfxSamples.length; i += 2) {
      const destIndex = startFrame * 2 + i;
      if (destIndex + 1 >= masterFloat.length) break;

      masterFloat[destIndex] += (sfxSamples[i] / 32768) * vol;
      masterFloat[destIndex + 1] += (sfxSamples[i + 1] / 32768) * vol;
    }
    addedCount++;
  }

  if (addedCount === 0) return false;

  const master = new Int16Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    const val = Math.tanh(masterFloat[i]);
    master[i] = Math.max(-32768, Math.min(32767, Math.round(val * 30000)));
  }

  const dataSize = totalSamples * 2;
  const wavBuf = Buffer.alloc(44 + dataSize);

  wavBuf.write('RIFF', 0);
  wavBuf.writeUInt32LE(36 + dataSize, 4);
  wavBuf.write('WAVE', 8);

  wavBuf.write('fmt ', 12);
  wavBuf.writeUInt32LE(16, 16);
  wavBuf.writeUInt16LE(1, 20);
  wavBuf.writeUInt16LE(NUM_CHANNELS, 22);
  wavBuf.writeUInt32LE(SAMPLE_RATE, 24);
  wavBuf.writeUInt32LE(SAMPLE_RATE * NUM_CHANNELS * 2, 28);
  wavBuf.writeUInt16LE(NUM_CHANNELS * 2, 32);
  wavBuf.writeUInt16LE(16, 34);

  wavBuf.write('data', 36);
  wavBuf.writeUInt32LE(dataSize, 40);

  const uint8View = new Uint8Array(master.buffer, master.byteOffset, master.byteLength);
  wavBuf.set(uint8View, 44);

  fs.writeFileSync(outputPath, wavBuf);
  return true;
}

export function ensureSfxAssets(): string {
  const sfxDir = path.resolve(process.cwd(), 'public', 'sfx');
  try {
    if (!fs.existsSync(sfxDir)) {
      fs.mkdirSync(sfxDir, { recursive: true });
    }

    for (const stype of SFX_TYPES) {
      const filePath = path.join(sfxDir, `${stype}.wav`);
      const samples = getCachedSfxSamples(stype);
      const dataSize = samples.length * 2;
      const wavBuf = Buffer.alloc(44 + dataSize);

      wavBuf.write('RIFF', 0);
      wavBuf.writeUInt32LE(36 + dataSize, 4);
      wavBuf.write('WAVE', 8);
      wavBuf.write('fmt ', 12);
      wavBuf.writeUInt32LE(16, 16);
      wavBuf.writeUInt16LE(1, 20);
      wavBuf.writeUInt16LE(NUM_CHANNELS, 22);
      wavBuf.writeUInt32LE(SAMPLE_RATE, 24);
      wavBuf.writeUInt32LE(SAMPLE_RATE * NUM_CHANNELS * 2, 28);
      wavBuf.writeUInt16LE(NUM_CHANNELS * 2, 32);
      wavBuf.writeUInt16LE(16, 34);
      wavBuf.write('data', 36);
      wavBuf.writeUInt32LE(dataSize, 40);

      const uint8View = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
      wavBuf.set(uint8View, 44);
      fs.writeFileSync(filePath, wavBuf);
    }
  } catch (err) {
    console.warn('ensureSfxAssets warning:', err);
  }
  return sfxDir;
}
