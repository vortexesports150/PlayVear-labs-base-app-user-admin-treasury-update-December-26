import express from 'express';
import path from 'path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { Groq, toFile } from 'groq-sdk';
import { fal } from '@fal-ai/client';
import busboy from 'busboy';
import {
  generateAssSubtitles,
  generateParagraphAssSubtitles,
  generateTopHeadlineAssSubtitles,
  generateGreenScreenAssSubtitles,
} from '../src/auto-caption/server/assGenerator';
import {
  generateTireRingSpriteLoop,
  generateRingAssSubtitles,
  RING_SPRITE_W,
  RING_SPRITE_H,
  RING_OVERLAY_X,
  RING_OVERLAY_Y,
} from '../src/auto-caption/server/ringVideoRenderer';
import { generateNoteAssSubtitles } from '../src/auto-caption/server/noteVideoRenderer';
import { computeOverlayBox } from '../src/auto-caption/utils/overlayHelper';
import { alignTimedWordsToScript } from '../src/auto-caption/utils/scriptAlignment';
import { generateAiCaptionPlan } from '../src/auto-caption/server/aiCaptionDirector';
import { generateAiZoomPlan, buildDynamicZoomFilter } from '../src/auto-caption/server/aiZoomDirector';
import { convertWordsToMixedBanglaEnglish } from '../src/auto-caption/server/englishMixDirector';
import {
  generateEmojiPopPlan,
  generateEcommerceOfferPlan,
  generatePodcastSpeakerPlan,
} from '../src/auto-caption/server/llamaFeatureDirector';
import { generateEcommerceAssSubtitles } from '../src/auto-caption/server/ecommerceRenderer';
import { generatePodcastAssSubtitles } from '../src/auto-caption/server/podcastRenderer';
import { generateAiAnimatedAssSubtitles } from '../src/auto-caption/server/aiAssGenerator';
import {
  generateMotionExplainerPlan,
  getOpenRouterKeyPool,
} from '../src/auto-caption/server/motionExplainerDirector';
import {
  generateMotionExplainerAss,
  collectMotionExplainerIconOverlays,
  PreparedExplainerIconOverlay,
  writeRoundedRectMaskPgm,
} from '../src/auto-caption/server/motionExplainerRenderer';
import {
  prepareCodedMotionOverlays,
  PreparedCodedMotionOverlay,
} from '../src/auto-caption/server/codedMotionRenderer';
import {
  resolveExplainerDirectorConfig,
  resolveSceneDirectorFrame,
  getCanonicalCanvasSize,
  getPipFrameSizeForCanvas,
  inferAspectRatioFromDimensions,
} from '../src/auto-caption/utils/motionExplainerLayout';
import type { MotionExplainerPresenterAnim } from '../src/auto-caption/types';
import { ensureSfxAssets, buildSfxTimelineWav, SfxTimelineEvent, SFX_TYPES, SfxType } from './sfxHelper';
import {
  isR2Configured,
  validateOwnedR2Key,
  downloadR2ObjectToFile,
  downloadR2ObjectToBuffer,
  uploadFileToR2,
  getR2ObjectRangeStream,
  deleteR2Object,
  MAX_R2_VIDEO_BYTES,
  MAX_R2_VIDEO_MB,
} from './r2Storage';

const sfxDir = ensureSfxAssets();

const execFileAsync = promisify(execFile);

async function runFfmpegRender(
  ffmpegArgs: string[],
  options?: {
    timeoutMs?: number;
    durationSec?: number;
    onProgress?: (pct: number) => void;
  }
): Promise<void> {
  const timeoutMs = options?.timeoutMs ?? 660000;
  const durationSec = Math.max(1, Number(options?.durationSec) || 15);
  const onProgress = options?.onProgress;

  await new Promise<void>((resolve, reject) => {
    const argsWithProgress = ['-progress', 'pipe:1', ...ffmpegArgs];
    const child = spawn('ffmpeg', argsWithProgress, {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderrTail = '';
    let stdoutBuf = '';
    let lastReportedPct = 55;
    let lastReportAt = 0;
    let settled = false;
    let timedOut = false;

    const killTimer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGTERM');
      } catch {}
      setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {}
      }, 3000);
    }, timeoutMs);

    const finishError = (err: Error & { code?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(killTimer);
      reject(err);
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split('\n');
      stdoutBuf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('out_time_us=') || trimmed.startsWith('out_time_ms=')) {
          const val = Number(trimmed.split('=')[1]);
          if (Number.isFinite(val) && val >= 0) {
            const renderedSec = val / 1_000_000;
            const pct = Math.min(
              91,
              Math.max(55, Math.round(55 + (renderedSec / durationSec) * 36))
            );
            const now = Date.now();
            if (onProgress && (pct > lastReportedPct || now - lastReportAt >= 2000)) {
              lastReportedPct = pct;
              lastReportAt = now;
              onProgress(pct);
            }
          }
        }
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-6000);
    });

    child.on('error', (err: any) => {
      const wrapped = new Error(`FFmpeg render failed: ${err?.message || 'spawn error'}`) as Error & {
        code?: string;
      };
      wrapped.code = err?.code || 'AC_FFMPEG_RENDER_FAILED';
      finishError(wrapped);
    });

    child.on('close', (code, signal) => {
      if (settled) return;
      clearTimeout(killTimer);
      if (code === 0 && !timedOut) {
        settled = true;
        resolve();
        return;
      }
      const stderrClean = stderrTail.trim();
      const tailStderr = timedOut
        ? `FFmpeg timed out after ${Math.round(timeoutMs / 1000)}s (${signal || 'SIGTERM'})`
        : stderrClean
        ? stderrClean.split('\n').slice(-8).join(' | ')
        : `FFmpeg exited with code ${code ?? 'null'} (${signal || 'unknown'})`;
      console.error('[FFmpeg Render Failure]', tailStderr);
      const wrapped = new Error(`FFmpeg render failed: ${tailStderr}`) as Error & { code?: string };
      wrapped.code = timedOut ? 'AC_FFMPEG_TIMEOUT' : 'AC_FFMPEG_RENDER_FAILED';
      settled = true;
      reject(wrapped);
    });
  });
}

const RENDER_FONTS_DIR = path.join(os.tmpdir(), 'playvear_render_fonts');

function ensureSystemFonts(): string {
  try {
    if (!fs.existsSync(RENDER_FONTS_DIR)) {
      fs.mkdirSync(RENDER_FONTS_DIR, { recursive: true });
    }

    const fontSources = [
      path.resolve(process.cwd(), 'fonts'),
      path.resolve(process.cwd(), 'public', 'fonts'),
      path.resolve(process.cwd(), 'dist', 'fonts'),
    ];

    const systemFontsDir = path.resolve(process.env.HOME || '/root', '.local/share/fonts');
    let canWriteSystemDir = false;
    try {
      if (!fs.existsSync(systemFontsDir)) {
        fs.mkdirSync(systemFontsDir, { recursive: true });
      }
      canWriteSystemDir = fs.existsSync(systemFontsDir);
    } catch {
      canWriteSystemDir = false;
    }

    let copiedToSystem = false;
    for (const fontsSrc of fontSources) {
      if (!fs.existsSync(fontsSrc)) continue;
      const files = fs.readdirSync(fontsSrc);
      for (const file of files) {
        const lower = file.toLowerCase();
        if (!lower.endsWith('.ttf') && !lower.endsWith('.otf')) continue;
        const srcPath = path.join(fontsSrc, file);
        const srcStat = fs.statSync(srcPath);
        if (!srcStat.isFile()) continue;

        const renderDestPath = path.join(RENDER_FONTS_DIR, file);
        if (!fs.existsSync(renderDestPath) || fs.statSync(renderDestPath).size !== srcStat.size) {
          fs.copyFileSync(srcPath, renderDestPath);
        }

        if (canWriteSystemDir) {
          try {
            const sysDestPath = path.join(systemFontsDir, file);
            if (!fs.existsSync(sysDestPath) || fs.statSync(sysDestPath).size !== srcStat.size) {
              fs.copyFileSync(srcPath, sysDestPath);
              copiedToSystem = true;
            }
          } catch {
            // Ignore non-writable $HOME paths (RENDER_FONTS_DIR is passed explicitly via :fontsdir)
          }
        }
      }
    }

    if (copiedToSystem && canWriteSystemDir) {
      execFile('fc-cache', ['-f', systemFontsDir], () => {});
    }
  } catch (err) {
    console.warn('ensureSystemFonts warning:', err);
  }
  return RENDER_FONTS_DIR;
}

ensureSystemFonts();

// ==========================================
// TEMP FILE CLEANUP & RETENTION
// ==========================================
const tempFileCleanupTimers = new Map<string, ReturnType<typeof setTimeout>>();

// Schedule automatic cleanup of tmp video/audio files (cancels any earlier timer for the same path)
function scheduleFileCleanup(filePath: string, delayMs = 30 * 60 * 1000) {
  if (!filePath) return;
  const existing = tempFileCleanupTimers.get(filePath);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    tempFileCleanupTimers.delete(filePath);
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        console.log(`[AutoCleanup] Successfully deleted expired temp file: ${filePath}`);
      }
    } catch (err) {
      console.warn(`[AutoCleanup] Failed to delete temp file ${filePath}:`, err);
    }
  }, delayMs);
  tempFileCleanupTimers.set(filePath, timer);
}


/**
 * Streams video file with HTTP 206 Range request support for smooth mobile preview
 * and optional Content-Disposition attachment for native downloads.
 * Falls back to Cloudflare R2 if a rendered output is requested from another container instance.
 */
async function streamVideoFile(
  filePath: string,
  req: any,
  res: any,
  isAttachment = false,
  downloadName = 'video.mp4',
  cleanId = ''
) {
  try {
    const safeAttachmentName = path.basename(downloadName || 'video.mp4').replace(/[^a-zA-Z0-9._-]/g, '_') || 'video.mp4';
    const existingCorsOrigin = res.getHeader?.('Access-Control-Allow-Origin');
    const baseHeaders: Record<string, string | number> = {
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': existingCorsOrigin ? String(existingCorsOrigin) : '*',
      'Cache-Control': 'no-store',
    };
    if (isAttachment) {
      baseHeaders['Content-Disposition'] = `attachment; filename="${safeAttachmentName}"`;
    }

    if (!fs.existsSync(filePath)) {
      if (isR2Configured() && cleanId && cleanId.startsWith('rendered_')) {
        const r2Res = await getR2ObjectRangeStream(`rendered/${cleanId}.mp4`, req.headers.range);
        if (r2Res) {
          if (req.method === 'HEAD') {
            res.writeHead(200, { ...baseHeaders, 'Content-Length': r2Res.totalSize });
            try { r2Res.stream.destroy(); } catch {}
            res.end();
            return;
          }
          if (r2Res.isRange) {
            const chunkSize = r2Res.end - r2Res.start + 1;
            res.writeHead(206, {
              ...baseHeaders,
              'Content-Range': `bytes ${r2Res.start}-${r2Res.end}/${r2Res.totalSize}`,
              'Content-Length': chunkSize,
            });
          } else {
            res.writeHead(200, {
              ...baseHeaders,
              'Content-Length': r2Res.totalSize,
            });
          }
          r2Res.stream.on('error', (streamErr) => {
            console.error('streamVideoFile R2 stream error:', streamErr);
            if (!res.writableEnded) res.end();
          });
          res.on('close', () => {
            try { r2Res.stream.destroy(); } catch {}
          });
          r2Res.stream.pipe(res);
          return;
        }
      }

      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Video file not found on server' }));
      return;
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const range = req.headers.range;

    if (req.method === 'HEAD') {
      baseHeaders['Content-Length'] = fileSize;
      res.writeHead(200, baseHeaders);
      res.end();
      return;
    }

    if (range && typeof range === 'string') {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const rawEnd = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const end = Number.isFinite(rawEnd) ? Math.min(fileSize - 1, rawEnd) : fileSize - 1;

      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= fileSize || end < start) {
        res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
        res.end();
        return;
      }

      const chunksize = end - start + 1;
      const file = fs.createReadStream(filePath, { start, end });
      file.on('error', (streamErr) => {
        console.error('streamVideoFile range stream error:', streamErr);
        if (!res.writableEnded) res.end();
      });
      res.on('close', () => {
        try { file.destroy(); } catch {}
      });

      baseHeaders['Content-Range'] = `bytes ${start}-${end}/${fileSize}`;
      baseHeaders['Content-Length'] = chunksize;

      res.writeHead(206, baseHeaders);
      file.pipe(res);
    } else {
      baseHeaders['Content-Length'] = fileSize;
      res.writeHead(200, baseHeaders);
      const file = fs.createReadStream(filePath);
      file.on('error', (streamErr) => {
        console.error('streamVideoFile full stream error:', streamErr);
        if (!res.writableEnded) res.end();
      });
      res.on('close', () => {
        try { file.destroy(); } catch {}
      });
      file.pipe(res);
    }
  } catch (err) {
    console.error('streamVideoFile error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Internal server error while streaming video' }));
    }
  }
}

function getGroqKeyPool(reqKey1?: string, reqKey2?: string): string[] {
  const pool: string[] = [];
  const add = (k?: unknown) => {
    if (typeof k === 'string') {
      const t = k.trim();
      if (t && !pool.includes(t)) pool.push(t);
    }
  };

  add(reqKey1);
  add(reqKey2);
  add(process.env.GROQ_API_KEY);
  add(process.env.GROQ_API_KEY_2);
  add(process.env.GROQ_API_KEY_BACKUP);
  add(process.env.GROQ_KEY);

  return pool;
}

function preConsolidateBengaliTokens(
  tokens: Array<{ id: string; word: string; start: number; end: number }>
): Array<{ id: string; word: string; start: number; end: number }> {
  if (!tokens || tokens.length <= 1) return tokens;

  const BENGALI_DIACRITICS = /^[\u09BE-\u09CD\u09D7\u0981-\u0983]/;
  const PURE_PUNCT = /^[.,?!।;:]+$/;

  const merged: typeof tokens = [];
  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i];
    const cleanWord = (cur.word || '').replace(/\uFFFD/g, '').trim();
    if (!cleanWord) continue;
    const prev = merged[merged.length - 1];

    if (
      prev &&
      (BENGALI_DIACRITICS.test(cleanWord) ||
        /\u09CD$/.test(prev.word) ||
        PURE_PUNCT.test(cleanWord))
    ) {
      prev.word = prev.word + cleanWord;
      prev.end = Math.max(prev.end, cur.end);
    } else {
      merged.push({ ...cur, word: cleanWord });
    }
  }
  return merged;
}

function alignWordsToVideoDuration(
  words: Array<{ id: string; word: string; start: number; end: number }>,
  videoDuration?: number
): Array<{ id: string; word: string; start: number; end: number }> {
  if (!words || words.length === 0) return [];

  const cleaned = words
    .map((w, idx) => ({
      id: w.id || `w-${idx}-${Date.now()}`,
      word: (w.word || '').replace(/\uFFFD/g, '').trim(),
      start: Math.max(0, Number(w.start) || 0),
      end: Math.max(0.12, Number(w.end) || (Number(w.start) || 0) + 0.35),
    }))
    .filter((w) => w.word.length > 0)
    .sort((a, b) => a.start - b.start);

  if (cleaned.length === 0) return [];

  const maxDur = videoDuration && videoDuration > 0.5 ? videoDuration : 0;

  if (maxDur > 0) {
    const firstStart = cleaned[0].start;
    const lastEnd = cleaned[cleaned.length - 1].end;
    if (lastEnd > maxDur + 0.5 && lastEnd > firstStart + 0.5) {
      const targetSpan = Math.max(0.4, maxDur - 0.05 - Math.min(firstStart, maxDur * 0.1));
      const origSpan = lastEnd - firstStart;
      const baseStart = Math.min(firstStart, maxDur * 0.1);
      for (const item of cleaned) {
        const relS = (item.start - firstStart) / origSpan;
        const relE = (item.end - firstStart) / origSpan;
        item.start = Math.round((baseStart + relS * targetSpan) * 100) / 100;
        item.end = Math.round((baseStart + relE * targetSpan) * 100) / 100;
      }
    }
  }

  const aligned: typeof cleaned = [];
  for (let i = 0; i < cleaned.length; i++) {
    const cur = cleaned[i];
    const prev = aligned[aligned.length - 1];

    let start = Math.max(0, cur.start);
    let end = Math.max(start + 0.12, cur.end);

    if (prev && start < prev.end) {
      start = Math.round(prev.end * 100) / 100;
      end = Math.max(start + 0.12, end);
    }

    if (maxDur > 0) {
      if (start >= maxDur - 0.08) {
        start = Math.max(prev ? prev.end : 0, maxDur - 0.12);
      }
      end = Math.min(maxDur, Math.max(start + 0.08, end));
    }

    if (prev && prev.word === cur.word && Math.abs(start - prev.start) < 0.3) {
      prev.end = Math.max(prev.end, end);
      continue;
    }

    aligned.push({
      id: cur.id,
      word: cur.word,
      start: Math.round(start * 100) / 100,
      end: Math.round(end * 100) / 100,
    });
  }

  return aligned;
}

async function refineBengaliWordsWithGroqLLM(
  rawWords: Array<{ id: string; word: string; start: number; end: number }>,
  rawText: string,
  keyPool: string[],
  videoDuration?: number
): Promise<Array<{ id: string; word: string; start: number; end: number }>> {
  if (!rawWords || rawWords.length === 0) return rawWords;

  const words = alignWordsToVideoDuration(preConsolidateBengaliTokens(rawWords), videoDuration);

  const BENGALI_COMMON_FIXES: Record<string, string> = {
    'ছোবি': 'ছবি', 'ছোবী': 'ছবি', 'ছবী': 'ছবি',
    'বেকগ্রান': 'ব্যাকগ্রাউন্ড', 'বেকগ্রাউন্ড': 'ব্যাকগ্রাউন্ড', 'ব্যাকগ্রান': 'ব্যাকগ্রাউন্ড', 'বেকগ্রাওন': 'ব্যাকগ্রাউন্ড',
    'রেলিস্টিক': 'রিয়ালিস্টিক', 'রিয়েলিস্টিক': 'রিয়ালিস্টিক',
    'কারেক্তার': 'ক্যারেক্টার', 'কারেক্টার': 'ক্যারেক্টার',
    'স্াপ': 'সোয়াপ', 'সোয়্যাপ': 'সোয়াপ',
    'অংশংখো': 'অসংখ্য', 'অসংখ': 'অসংখ্য',
    'এড্ান': 'অ্যাডভান্স', 'এডান': 'অ্যাডভান্স',
    'িডিও': 'ভিডিও', 'ভিডিউ': 'ভিডিও',
    'ক্রেয়েশন': 'ক্রিয়েশন', 'ক্রিয়েশন': 'ক্রিয়েশন',
    'সহো': 'সহ', 'প্রযুক্তিই': 'প্রযুক্তি', 'বুদ্ধিমতা': 'বুদ্ধিমত্তা',
    'বাঙলাদেশ': 'বাংলাদেশ', 'বাঙলাদেশে': 'বাংলাদেশে', 'মুহুর্তের': 'মুহূর্তের',
  };

  const applyLocalFixes = (list: typeof words) => {
    return list.map((item) => {
      let w = (item.word || '').replace(/\uFFFD/g, '').trim();
      let punct = '';
      if (/[,.?!।]$/.test(w)) {
        punct = w.slice(-1);
        w = w.slice(0, -1);
      }
      if (BENGALI_COMMON_FIXES[w]) {
        w = BENGALI_COMMON_FIXES[w];
      } else if (w.toLowerCase() === 'ai') {
        w = 'এআই';
      } else if (w.toLowerCase() === 'video') {
        w = 'ভিডিও';
      }
      return {
        ...item,
        word: w + punct,
      };
    });
  };

  if (keyPool.length === 0) {
    return alignWordsToVideoDuration(applyLocalFixes(words), videoDuration);
  }

  const GROQ_LLM_MODELS = [
    'openai/gpt-oss-120b',
    'openai/gpt-oss-20b',
    'meta-llama/llama-4-scout-17b-16e-instruct',
    'llama-3.3-70b-versatile',
  ];

  const sentenceContext = (rawText || words.map((w) => w.word).join(' ')).trim();
  const BATCH_SIZE = 35;
  const allRefined: Array<{ id: string; word: string; start: number; end: number }> = [];

  for (let bStart = 0; bStart < words.length; bStart += BATCH_SIZE) {
    const chunk = words.slice(bStart, bStart + BATCH_SIZE);
    const indexedInput = chunk.map((w, idx) => ({
      i: idx,
      w: w.word,
    }));

    const prompt = `You are a strict Bengali ASR (Whisper) transcript proofreader.
These word tokens were recognized by Whisper from spoken Bengali audio${videoDuration ? ` (${videoDuration.toFixed(1)}s)` : ''}.

Full Whisper Context:
"${sentenceContext}"

Batch Tokens (indices 0 to ${chunk.length - 1}):
${JSON.stringify(indexedInput)}

STRICT 1-TO-1 RULES:
1. Return an item with exact index "i" for EVERY token 0 to ${chunk.length - 1} in ascending order so word timestamps remain 100% locked!
2. ONLY fix clear Whisper spelling/phonetic/character errors (e.g., "আস্সালামু"->"আসসালামু", "জায়"->"যায়", "বেরে"->"বেড়ে", "জাবে"->"যাবে", "বেবহার"->"ব্যবহার", "পর্জন্ত"->"পর্যন্ত", "নে঵া"->"নেওয়া", "বাংগলা"->"বাংলা", "সাপ্তাইটল"->"সাবটাইটেল", "ফেস্বুক"->"ফেসবুক", "যুট্যুব"->"ইউটিউব", "শার্ট্স"->"শর্টস", "আপনাদে"->"আপনাদের") and transliterate English loanwords into natural Bengali script.
3. NEVER replace a valid spoken word with a different word, synonym, or wrong pronoun/tense! Keep exact spoken words including colloquial Bengali ("করছি", "করতেছি", "হইছে", "খাইতেছি", "দেখাবো", "দিয়েই", "ভাই", "একদম").
4. If two adjacent tokens (i and i+1) are genuinely broken halves of ONE word (e.g. "ব্যাক"+"গ্রাউন্ড"), put the combined word on "i" and set "w": "" on "i+1" (or keep "w" on each if they are separate words). NEVER skip or omit any index!
5. Output ONLY valid JSON:
{
  "items": [
    { "i": 0, "w": "শব্দ" }
  ]
}`;

    let chunkResult: Array<{ id: string; word: string; start: number; end: number }> | null = null;

    keyLoop: for (let k = 0; k < keyPool.length; k++) {
      const currentKey = keyPool[k];
      const groq = new Groq({ apiKey: currentKey });

      for (const modelName of GROQ_LLM_MODELS) {
        try {
          let outputText = '';
          try {
            const completion = await groq.chat.completions.create({
              model: modelName,
              messages: [
                {
                  role: 'system',
                  content: 'You are a strict 1-to-1 Bengali ASR spelling fixer. Output valid JSON {"items":[{"i":0,"w":"..."}]} covering every index 0..N-1 in exact order.',
                },
                { role: 'user', content: prompt },
              ],
              temperature: 0.05,
              max_tokens: 4096,
              response_format: { type: 'json_object' },
            });
            outputText = completion.choices[0]?.message?.content || '';
          } catch (innerErr: any) {
            const st = innerErr?.status || innerErr?.statusCode;
            const code = innerErr?.error?.code || innerErr?.code;
            if (st === 400 && code !== 'model_not_found') {
              const retryCompletion = await groq.chat.completions.create({
                model: modelName,
                messages: [
                  {
                    role: 'system',
                    content: 'You are a strict 1-to-1 Bengali ASR spelling fixer. Output ONLY valid JSON {"items":[{"i":0,"w":"..."}]} covering every index 0..N-1 in exact order.',
                  },
                  { role: 'user', content: prompt },
                ],
                temperature: 0.05,
                max_tokens: 4096,
              });
              outputText = retryCompletion.choices[0]?.message?.content || '';
            } else {
              throw innerErr;
            }
          }
          let parsed: any = null;
          try {
            parsed = JSON.parse(outputText);
          } catch {
            const match = outputText.match(/\{[\s\S]*\}/);
            if (match) parsed = JSON.parse(match[0]);
          }

          const rawItems: any[] | null = Array.isArray(parsed?.items)
            ? parsed.items
            : Array.isArray(parsed?.words)
            ? parsed.words
            : null;
          if (!rawItems || rawItems.length === 0) continue;

          const byIndex = new Map<number, string>();
          for (let j = 0; j < rawItems.length; j++) {
            const it = rawItems[j];
            if (typeof it === 'string') {
              if (j < chunk.length) byIndex.set(j, it.trim());
              continue;
            }
            const idx = typeof it?.i === 'number'
              ? Math.round(it.i)
              : typeof it?.from === 'number'
              ? Math.round(it.from)
              : j;
            if (idx >= 0 && idx < chunk.length) {
              const text = typeof it?.w === 'string'
                ? it.w.trim()
                : typeof it?.word === 'string'
                ? it.word.trim()
                : '';
              byIndex.set(idx, text);
            }
          }

          if (byIndex.size < chunk.length * 0.88) {
            console.warn(`[LLM Refine] Model ${modelName} covered only ${byIndex.size}/${chunk.length} indices; retrying next model...`);
            continue;
          }

          const mappedBatch: Array<{ id: string; word: string; start: number; end: number }> = [];
          for (let c = 0; c < chunk.length; c++) {
            const orig = chunk[c];
            if (!byIndex.has(c)) {
              mappedBatch.push({ ...orig });
              continue;
            }
            const corrected = byIndex.get(c)!;
            if (corrected === '') {
              const prev = mappedBatch[mappedBatch.length - 1];
              if (prev) prev.end = Math.max(prev.end, orig.end);
              continue;
            }
            const parts = corrected.split(/\s+/).filter(Boolean);
            if (parts.length <= 1) {
              mappedBatch.push({
                id: orig.id,
                word: corrected,
                start: orig.start,
                end: orig.end,
              });
            } else {
              const totalChars = Math.max(1, parts.reduce((acc, p) => acc + p.length, 0));
              let cursor = orig.start;
              const dur = Math.max(0.15, orig.end - orig.start);
              parts.forEach((p, pIdx) => {
                const frac = p.length / totalChars;
                const pEnd = pIdx === parts.length - 1 ? orig.end : Math.min(orig.end, cursor + Math.max(0.08, dur * frac));
                mappedBatch.push({
                  id: `${orig.id}_p${pIdx}`,
                  word: p,
                  start: Math.round(cursor * 100) / 100,
                  end: Math.round(Math.max(cursor + 0.08, pEnd) * 100) / 100,
                });
                cursor = pEnd;
              });
            }
          }

          console.log(`[LLM Refine] Batch ${bStart}-${bStart + chunk.length - 1} refined with ${modelName} (Key #${k + 1}, covered ${byIndex.size}/${chunk.length})`);
          chunkResult = mappedBatch;
          break keyLoop;
        } catch (apiErr: any) {
          const status = apiErr?.status || apiErr?.statusCode;
          const errCode = apiErr?.error?.code || apiErr?.code;
          if (status === 404 || errCode === 'model_not_found') {
            continue;
          }
          if (status === 429 || status === 401 || errCode === 'rate_limit_exceeded') {
            console.log(`Groq Key #${k + 1} quota/auth reached, switching to backup key...`);
            break;
          }
          continue;
        }
      }
    }

    allRefined.push(...(chunkResult || chunk));
  }

  return alignWordsToVideoDuration(applyLocalFixes(allRefined), videoDuration);
}

export type AutoCaptionAccessMode =
  | 'free_caption'
  | 'paid_only'
  | '1_month'
  | '3_months'
  | '6_months';

export interface AutoCaptionAccessResult {
  uid: string;
  email?: string;
  plan?: string;
  tierRank?: number;
  expiresAtMs: number;
  viaFreeTier?: boolean;
}

export type AccessPassGuard = (
  req: express.Request,
  res: express.Response,
  mode?: AutoCaptionAccessMode
) => Promise<AutoCaptionAccessResult | null>;

export function registerAutoCaptionRoutes(
  app: express.Express,
  requireActiveAccessPass?: AccessPassGuard
) {
  const checkAccessPass = async (
    req: express.Request,
    res: express.Response,
    mode: AutoCaptionAccessMode = 'free_caption'
  ): Promise<AutoCaptionAccessResult | null> => {
    if (!requireActiveAccessPass) {
      return { uid: 'dev', tierRank: 3, expiresAtMs: Date.now() + 86400000 };
    }
    req.pause();
    const pass = await requireActiveAccessPass(req, res, mode);
    req.resume();
    return pass;
  };
  // Status / keep-alive heartbeat endpoint
  app.all('/api/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (req.method !== 'GET') {
      res.statusCode = 405;
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    const keys = getGroqKeyPool();
    const hasGroqKey = keys.length > 0;
    const openrouterKeys = getOpenRouterKeyPool();
    const hasOpenRouterKey = openrouterKeys.length > 0;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      status: 'ok',
      provider: hasOpenRouterKey ? 'openrouter+groq' : 'groq',
      hasGroqKey,
      hasOpenRouterKey,
      keyCount: keys.length,
      openrouterKeyCount: openrouterKeys.length,
      environment: process.env.NODE_ENV || 'development',
    }));
  });

  const transcribeJobs = new Map<string, { stage: 'transcribing' | 'refining' | 'done'; progress: number; updatedAt: number }>();
  const setTranscribeJob = (jobId: string, data: { stage: 'transcribing' | 'refining' | 'done'; progress: number }) => {
    if (!jobId) return;
    const entry = { ...data, updatedAt: Date.now() };
    transcribeJobs.set(jobId, entry);
    if (transcribeJobs.size > 40) {
      const cutoff = Date.now() - 15 * 60 * 1000;
      for (const [k, v] of transcribeJobs.entries()) {
        if (v.updatedAt < cutoff) transcribeJobs.delete(k);
      }
    }
  };

  app.all('/api/transcribe-status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (req.method !== 'GET') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }
    const urlObj = new URL(req.url || '', 'http://localhost');
    const jobId = (urlObj.searchParams.get('jobId') || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const job = transcribeJobs.get(jobId);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(job || { stage: 'transcribing', progress: 42 }));
  });

  // Transcribe endpoint with automatic Key Rotation
  app.all('/api/transcribe', async (req, res) => {
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    if (!(await checkAccessPass(req, res))) return;

    try {
      const buffers: Buffer[] = [];
      for await (const chunk of req) {
        buffers.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      }
      const bodyStr = Buffer.concat(buffers).toString('utf-8');
      const body = JSON.parse(bodyStr || '{}');
      const transcribeJobId = typeof body.jobId === 'string'
        ? body.jobId.replace(/[^a-zA-Z0-9_-]/g, '')
        : '';
      const scriptHint = typeof body.scriptHint === 'string' ? body.scriptHint.trim() : '';
      const whisperPromptHint = scriptHint ? scriptHint.slice(0, 450) : undefined;
      setTranscribeJob(transcribeJobId, { stage: 'transcribing', progress: 42 });

      const keyPool = getGroqKeyPool(body.userKey, body.userKey2);

      if (keyPool.length === 0) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          success: false,
          errorCode: 'AC_GROQ_KEY_MISSING',
          error: 'API key is not configured. Please configure your API key in environment secrets or enter it in Settings.',
          requiresKey: true,
        }));
        return;
      }

      let finalWavBuffer: Buffer | null = null;
      let wavFilePathForTail = '';
      let measuredDuration = typeof body.duration === 'number' && body.duration > 0 ? body.duration : 15;

      let videoHasAudioStream = true;
      if (body.videoId) {
        const cleanId = String(body.videoId).replace(/[^a-zA-Z0-9_-]/g, '');
        const directWav = path.join(os.tmpdir(), `audio_${cleanId}.wav`);
        const directVideo = path.join(os.tmpdir(), `video_${cleanId}.mp4`);

        let videoDur = 0;
        if (fs.existsSync(directVideo)) {
          try {
            const { stdout: durOut } = await execFileAsync('ffprobe', [
              '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', directVideo
            ]);
            const d = parseFloat(durOut.trim());
            if (!isNaN(d) && d > 0.2) {
              videoDur = d;
              measuredDuration = d;
            }
          } catch {}
        }

        let wavDur = 0;
        if (fs.existsSync(directWav) && fs.statSync(directWav).size > 44) {
          try {
            const { stdout: wOut } = await execFileAsync('ffprobe', [
              '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', directWav
            ]);
            const wd = parseFloat(wOut.trim());
            if (!isNaN(wd) && wd > 0.2) wavDur = wd;
          } catch {}
        }

        const needsReExtract =
          !fs.existsSync(directWav) ||
          fs.statSync(directWav).size <= 44 ||
          (videoDur > 2 && wavDur > 0 && wavDur < videoDur - 1.5);

        if (!needsReExtract && fs.existsSync(directWav) && fs.statSync(directWav).size > 44) {
          finalWavBuffer = fs.readFileSync(directWav);
          wavFilePathForTail = directWav;
          if (videoDur <= 0 && wavDur > 0) measuredDuration = wavDur;
        } else if (fs.existsSync(directVideo)) {
          try {
            const { stdout: aProbe } = await execFileAsync('ffprobe', [
              '-v', 'error', '-select_streams', 'a:0',
              '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', directVideo
            ]);
            videoHasAudioStream = aProbe.trim().length > 0;
          } catch {}

          if (videoHasAudioStream) {
            try {
              await execFileAsync('ffmpeg', [
                '-y', '-nostats', '-loglevel', 'error', '-err_detect', 'ignore_err', '-i', directVideo,
                '-vn', '-map', '0:a:0', '-af', 'highpass=f=75',
                '-ac', '1', '-ar', '16000', '-acodec', 'pcm_s16le', directWav
              ], { timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
            } catch {}

            let newWavDur = 0;
            if (fs.existsSync(directWav) && fs.statSync(directWav).size > 44) {
              try {
                const { stdout: nwOut } = await execFileAsync('ffprobe', [
                  '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', directWav
                ]);
                newWavDur = parseFloat(nwOut.trim()) || 0;
              } catch {}
            }
            if (newWavDur <= 0 || (videoDur > 2 && newWavDur < videoDur - 1.5)) {
              try {
                await execFileAsync('ffmpeg', [
                  '-y', '-nostats', '-loglevel', 'error', '-err_detect', 'ignore_err', '-i', directVideo,
                  '-vn', '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-acodec', 'pcm_s16le', directWav
                ], { timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
              } catch (extractErr) {
                console.warn('Audio extraction from MP4 notice:', extractErr);
              }
            }
            if (fs.existsSync(directWav) && fs.statSync(directWav).size > 44) {
              finalWavBuffer = fs.readFileSync(directWav);
              wavFilePathForTail = directWav;
            }
          }
        }

        if (!finalWavBuffer) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            success: false,
            noAudio: true,
            errorCode: !videoHasAudioStream ? 'AC_NO_AUDIO_STREAM' : 'AC_AUDIO_EXTRACT_FAILED',
            error: !videoHasAudioStream
              ? 'This video has no audio track. Please upload a video with speech/audio to generate subtitles, or click "+ Add Word" to add captions manually.'
              : 'Could not extract audio from this video. Please try another video, or click "+ Add Word" to add captions manually.',
          }));
          return;
        }
      }

      if (!finalWavBuffer) {
        const raw = body.audioDataUrl || '';
        let base64Part = raw;
        if (raw.startsWith('data:')) {
          base64Part = raw.split(',')[1] || raw;
        }
        const audioBuffer = Buffer.from(base64Part, 'base64');

        if (audioBuffer.length === 0) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            success: false,
            errorCode: 'AC_EMPTY_AUDIO_DATA',
            error: 'Audio data is empty or invalid.',
          }));
          return;
        }

        const MAX_SIZE_BYTES = MAX_R2_VIDEO_BYTES;
        if (audioBuffer.length > MAX_SIZE_BYTES) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            success: false,
            errorCode: 'AC_FILE_TOO_LARGE',
            error: `Size limit exceeded: File is more than ${MAX_R2_VIDEO_MB} MB. Please select a video under ${MAX_R2_VIDEO_MB} MB.`,
          }));
          return;
        }

        const tmpDir = os.tmpdir();
        const tmpInput = path.join(tmpDir, `input_${Date.now()}_${Math.random().toString(36).substring(7)}`);
        const tmpWav = path.join(tmpDir, `audio_${Date.now()}.wav`);

        fs.writeFileSync(tmpInput, audioBuffer);
        finalWavBuffer = audioBuffer;

        try {
          await execFileAsync('ffmpeg', [
            '-y', '-nostats', '-loglevel', 'error', '-i', tmpInput,
            '-vn', '-acodec', 'pcm_s16le', '-ar', '16000', '-ac', '1', tmpWav,
          ], { timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
          if (fs.existsSync(tmpWav) && fs.statSync(tmpWav).size > 44) {
            finalWavBuffer = fs.readFileSync(tmpWav);
          }
        } catch (ffmpegErr) {
          console.warn('Server FFmpeg audio extraction notice:', ffmpegErr);
        } finally {
          try { if (fs.existsSync(tmpInput)) fs.unlinkSync(tmpInput); } catch {}
          try { if (fs.existsSync(tmpWav)) fs.unlinkSync(tmpWav); } catch {}
        }
      }

      if (measuredDuration > 61) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          success: false,
          errorCode: 'AC_DURATION_OVER_60S',
          error: `Maximum video duration is 1 minute (60 seconds). Your video is about ${Math.floor(measuredDuration / 60)}m ${Math.round(measuredDuration % 60)}s long.`,
        }));
        return;
      }

      const parseGroqWhisperResult = (gRes: any, clipSpan: number, timeOffset = 0) => {
        const text = (gRes?.text || '').trim();
        const fromSegments: Array<{ id: string; word: string; start: number; end: number }> = [];
        if (Array.isArray(gRes?.segments) && gRes.segments.length > 0) {
          let wc = 0;
          gRes.segments.forEach((seg: any) => {
            const segStart = Math.max(0, typeof seg.start === 'number' ? seg.start : 0) + timeOffset;
            const rawSegEnd = typeof seg.end === 'number' ? seg.end : (segStart - timeOffset + 2);
            const segEnd = Math.min(timeOffset + clipSpan, Math.max(segStart + 0.2, rawSegEnd + timeOffset));

            if (Array.isArray(seg.words) && seg.words.length > 0) {
              seg.words.forEach((w: { word?: string; start?: number; end?: number }) => {
                const word = (w.word || '').trim();
                if (word) {
                  let s = Math.max(segStart, (typeof w.start === 'number' ? w.start : segStart - timeOffset) + timeOffset);
                  let e = Math.min(segEnd, (typeof w.end === 'number' ? w.end : s - timeOffset + 0.32) + timeOffset);
                  if (e - s > 1.5) s = Math.max(s, e - 0.85);
                  fromSegments.push({
                    id: `ws-${wc++}-${Date.now()}-${Math.round(timeOffset * 10)}`,
                    word,
                    start: Math.round(s * 100) / 100,
                    end: Math.round(Math.max(s + 0.12, e) * 100) / 100,
                  });
                }
              });
            } else if (typeof seg.text === 'string' && seg.text.trim()) {
              const sub = seg.text.trim().split(/\s+/).filter(Boolean);
              const totalChars = Math.max(1, sub.reduce((acc: number, s: string) => acc + s.length, 0));
              let cursor = segStart;
              sub.forEach((sw: string, sIdx: number) => {
                const frac = sw.length / totalChars;
                const sEnd = sIdx === sub.length - 1 ? segEnd : cursor + Math.max(0.1, (segEnd - segStart) * frac);
                fromSegments.push({
                  id: `ws-${wc++}-${Date.now()}-${Math.round(timeOffset * 10)}`,
                  word: sw,
                  start: Math.round(cursor * 100) / 100,
                  end: Math.round(Math.max(cursor + 0.1, sEnd) * 100) / 100,
                });
                cursor = sEnd;
              });
            }
          });
        }

        const fromRootWords: Array<{ id: string; word: string; start: number; end: number }> = [];
        if (Array.isArray(gRes?.words) && gRes.words.length > 0) {
          gRes.words.forEach((w: { word?: string; start?: number; end?: number }, idx: number) => {
            const word = (w.word || '').trim();
            if (word) {
              let s = Math.max(timeOffset, (typeof w.start === 'number' ? w.start : idx * 0.4) + timeOffset);
              let e = Math.min(timeOffset + clipSpan, (typeof w.end === 'number' ? w.end : s - timeOffset + 0.32) + timeOffset);
              if (e - s > 1.5) s = Math.max(s, e - 0.85);
              fromRootWords.push({
                id: `wr-${idx}-${Date.now()}-${Math.round(timeOffset * 10)}`,
                word,
                start: Math.round(s * 100) / 100,
                end: Math.round(Math.max(s + 0.12, e) * 100) / 100,
              });
            }
          });
        }

        const segSpan = fromSegments.length > 0 ? fromSegments[fromSegments.length - 1].end - fromSegments[0].start : 0;
        const rootSpan = fromRootWords.length > 0 ? fromRootWords[fromRootWords.length - 1].end - fromRootWords[0].start : 0;

        const chosen =
          fromRootWords.length > 0 &&
          (fromSegments.length === 0 ||
            (fromRootWords.length >= fromSegments.length && rootSpan >= segSpan * 0.85))
            ? fromRootWords
            : fromSegments;

        if (chosen.length === 0 && text) {
          const split = text.split(/\s+/).filter(Boolean);
          const totalChars = Math.max(1, split.reduce((acc: number, s: string) => acc + s.length, 0));
          let cursor = timeOffset + 0.06;
          const usableDur = Math.max(0.4, clipSpan - 0.12);
          split.forEach((sw: string, idx: number) => {
            const wEnd = idx === split.length - 1 ? timeOffset + clipSpan - 0.06 : cursor + usableDur * (sw.length / totalChars);
            chosen.push({
              id: `wt-${idx}-${Date.now()}-${Math.round(timeOffset * 10)}`,
              word: sw,
              start: Math.round(cursor * 100) / 100,
              end: Math.round(Math.max(cursor + 0.12, wEnd) * 100) / 100,
            });
            cursor = wEnd;
          });
        }

        if (text && chosen.length > 0) {
          const fullTextTokens = text.split(/\s+/).filter(Boolean);
          const joinedWordsNorm = chosen.map((w) => w.word).join(' ').replace(/\s+/g, '');
          const fullTextNorm = fullTextTokens.join('').replace(/\s+/g, '');
          if (fullTextNorm.length > joinedWordsNorm.length * 1.15 && fullTextTokens.length > chosen.length + 1) {
            const lastMatched = chosen[chosen.length - 1];
            const clipEnd = timeOffset + clipSpan;
            const tailStart = Math.min(clipEnd - 0.35, lastMatched.end + 0.08);
            const tailTokens = fullTextTokens.slice(
              Math.max(1, Math.floor((joinedWordsNorm.length / fullTextNorm.length) * fullTextTokens.length))
            );
            if (tailTokens.length > 0 && clipEnd - tailStart > 0.25) {
              const tailSpan = clipEnd - 0.08 - tailStart;
              const step = tailSpan / tailTokens.length;
              tailTokens.forEach((tw: string, tIdx: number) => {
                const s = tailStart + tIdx * step;
                const e = tailStart + (tIdx + 1) * step;
                chosen.push({
                  id: `wtail-${tIdx}-${Date.now()}-${Math.round(timeOffset * 10)}`,
                  word: tw,
                  start: Math.round(s * 100) / 100,
                  end: Math.round(Math.max(s + 0.12, e) * 100) / 100,
                });
              });
            }
          }
        }

        return {
          text,
          words: chosen,
          segmentsCount: Array.isArray(gRes?.segments) ? gRes.segments.length : 0,
          rootWordsCount: Array.isArray(gRes?.words) ? gRes.words.length : 0,
          lastEnd: chosen.length > 0 ? chosen[chosen.length - 1].end : timeOffset,
        };
      };

      let usedKeyIndex = -1;
      let lastError: any = null;
      const runWhisper = async (
        wavBuf: Buffer,
        model: 'whisper-large-v3' | 'whisper-large-v3-turbo',
        temperature: number,
        promptHint?: string
      ) => {
        for (let i = 0; i < keyPool.length; i++) {
          try {
            const groq = new Groq({ apiKey: keyPool[i] });
            const audioFile = await toFile(wavBuf, 'audio.wav', { type: 'audio/wav' });
            const resJson = await groq.audio.transcriptions.create({
              file: audioFile,
              model,
              language: 'bn',
              ...(promptHint ? { prompt: promptHint } : {}),
              response_format: 'verbose_json',
              timestamp_granularities: ['word', 'segment'],
              temperature,
            });
            usedKeyIndex = i;
            return resJson;
          } catch (apiErr: any) {
            lastError = apiErr;
            const status = apiErr?.status || apiErr?.statusCode;
            if (status === 429 || status === 401) {
              console.warn(`Groq Key #${i + 1} quota/auth limit, rotating key...`);
              continue;
            }
            console.warn(`Groq Key #${i + 1} (${model}) attempt failed:`, apiErr?.message || String(apiErr));
          }
        }
        return null;
      };

      let tempCleanupWav = '';
      if (!wavFilePathForTail && finalWavBuffer) {
        tempCleanupWav = path.join(os.tmpdir(), `asr_full_${Date.now()}.wav`);
        fs.writeFileSync(tempCleanupWav, finalWavBuffer);
        wavFilePathForTail = tempCleanupWav;
      }

      const getUniformGainFilter = async (inputFile: string, ss?: number, t?: number): Promise<{ silent: boolean; filter?: string }> => {
        try {
          const probeArgs = ss !== undefined && t !== undefined
            ? ['-nostats', '-ss', String(ss), '-t', String(t), '-i', inputFile, '-af', 'volumedetect', '-f', 'null', '-']
            : ['-nostats', '-i', inputFile, '-af', 'volumedetect', '-f', 'null', '-'];
          const { stderr: volLog } = await execFileAsync('ffmpeg', probeArgs, { timeout: 10000, maxBuffer: 16 * 1024 * 1024 });
          const mv = volLog.match(/max_volume:\s*([-\d.]+)\s*dB/);
          if (mv) {
            const maxDb = parseFloat(mv[1]);
            if (!isNaN(maxDb) && maxDb < -48) return { silent: true };
            if (!isNaN(maxDb) && maxDb < -14) {
              const boostDb = Math.min(18, Math.round((-4 - maxDb) * 10) / 10);
              if (boostDb >= 2) return { silent: false, filter: `volume=${boostDb}dB` };
            }
          }
        } catch {}
        return { silent: false };
      };

      const transcribeSingleSlice = async (sliceStart: number, sliceEnd: number, sliceTag: string, prevPrompt?: string) => {
        const sliceLen = Math.max(0.4, sliceEnd - sliceStart);
        const segWavPath = path.join(os.tmpdir(), `asr_seg_${Date.now()}_${sliceTag}.wav`);
        try {
          const gainCheck = await getUniformGainFilter(wavFilePathForTail, sliceStart, sliceLen);
          if (gainCheck.silent) {
            return { text: '', words: [] as Array<{ id: string; word: string; start: number; end: number }>, segmentsCount: 0, rootWordsCount: 0, lastEnd: sliceStart };
          }
          const ffArgs = ['-y', '-nostats', '-loglevel', 'error', '-ss', String(sliceStart), '-t', String(sliceLen), '-i', wavFilePathForTail];
          if (gainCheck.filter) {
            ffArgs.push('-af', gainCheck.filter);
          }
          ffArgs.push('-ac', '1', '-ar', '16000', '-acodec', 'pcm_s16le', segWavPath);
          await execFileAsync('ffmpeg', ffArgs, { timeout: 15000, maxBuffer: 16 * 1024 * 1024 });

          if (!fs.existsSync(segWavPath) || fs.statSync(segWavPath).size <= 1000) {
            return { text: '', words: [] as Array<{ id: string; word: string; start: number; end: number }>, segmentsCount: 0, rootWordsCount: 0, lastEnd: sliceStart };
          }

          const segBuf = fs.readFileSync(segWavPath);
          let gRes = await runWhisper(segBuf, 'whisper-large-v3', 0.0, prevPrompt);
          let parsed = gRes ? parseGroqWhisperResult(gRes, sliceLen, sliceStart) : { text: '', words: [], segmentsCount: 0, rootWordsCount: 0, lastEnd: sliceStart };

          if (sliceLen >= 2.0 && parsed.words.length < 2) {
            const tRes = await runWhisper(segBuf, 'whisper-large-v3-turbo', 0.2, prevPrompt);
            if (tRes) {
              const parsedT = parseGroqWhisperResult(tRes, sliceLen, sliceStart);
              if (parsedT.words.length > parsed.words.length) parsed = parsedT;
            }
          }
          return parsed;
        } catch (segErr) {
          console.warn(`Slice ${sliceTag} transcription error:`, segErr);
          return { text: '', words: [] as Array<{ id: string; word: string; start: number; end: number }>, segmentsCount: 0, rootWordsCount: 0, lastEnd: sliceStart };
        } finally {
          try { if (fs.existsSync(segWavPath)) fs.unlinkSync(segWavPath); } catch {}
        }
      };

      // Single-pass whole-audio Whisper transcription (no mid-speech split so words & context stay intact)
      console.log(`[Transcribe] Running single-pass whole-audio transcription (${measuredDuration.toFixed(2)}s, ${((finalWavBuffer?.length || 0) / 1024).toFixed(0)} KB)...`);
      setTranscribeJob(transcribeJobId, { stage: 'transcribing', progress: 50 });

      let singlePassBuf = finalWavBuffer!;
      let normalizedTempWav = '';
      if (wavFilePathForTail && fs.existsSync(wavFilePathForTail)) {
        const wholeGain = await getUniformGainFilter(wavFilePathForTail);
        if (!wholeGain.silent && wholeGain.filter) {
          normalizedTempWav = path.join(os.tmpdir(), `asr_norm_${Date.now()}.wav`);
          try {
            await execFileAsync('ffmpeg', [
              '-y', '-nostats', '-loglevel', 'error', '-i', wavFilePathForTail,
              '-af', wholeGain.filter,
              '-ac', '1', '-ar', '16000', '-acodec', 'pcm_s16le', normalizedTempWav
            ], { timeout: 15000, maxBuffer: 16 * 1024 * 1024 });
            if (fs.existsSync(normalizedTempWav) && fs.statSync(normalizedTempWav).size > 1000) {
              singlePassBuf = fs.readFileSync(normalizedTempWav);
            }
          } catch {}
        }
      }

      let primaryRaw = await runWhisper(singlePassBuf, 'whisper-large-v3', 0.0, whisperPromptHint);
      let primaryParsed = primaryRaw
        ? parseGroqWhisperResult(primaryRaw, measuredDuration, 0)
        : { text: '', words: [], segmentsCount: 0, rootWordsCount: 0, lastEnd: 0 };

      if (measuredDuration >= 2.0 && primaryParsed.words.length < 2) {
        const turboRaw = await runWhisper(singlePassBuf, 'whisper-large-v3-turbo', 0.2, whisperPromptHint);
        if (turboRaw) {
          const turboParsed = parseGroqWhisperResult(turboRaw, measuredDuration, 0);
          if (turboParsed.words.length > primaryParsed.words.length) {
            primaryParsed = turboParsed;
          }
        }
      }

      if (normalizedTempWav) {
        try { if (fs.existsSync(normalizedTempWav)) fs.unlinkSync(normalizedTempWav); } catch {}
      }

      setTranscribeJob(transcribeJobId, { stage: 'transcribing', progress: 74 });

      const rawWords: Array<{ id: string; word: string; start: number; end: number }> = [...primaryParsed.words];
      const textParts: string[] = primaryParsed.text ? [primaryParsed.text] : [];
      let totalSegsCount = primaryParsed.segmentsCount;
      let totalRootCount = primaryParsed.rootWordsCount;
      let coveredUntil = primaryParsed.words.length > 0 ? primaryParsed.lastEnd : 0;

      // Tail watchdog: ONLY recover if Whisper stopped > 2.5s before end and audio is non-silent
      if (wavFilePathForTail && fs.existsSync(wavFilePathForTail) && measuredDuration - coveredUntil > 2.5) {
        const probeStart = Math.max(0, Math.min(measuredDuration - 0.5, coveredUntil + 0.1));
        if (measuredDuration - probeStart >= 1.0) {
          const tailGain = await getUniformGainFilter(wavFilePathForTail, probeStart, measuredDuration - probeStart);
          if (!tailGain.silent) {
            const chainPrompt = textParts.join(' ').trim().split(/\s+/).slice(-18).join(' ') || undefined;
            console.log(`[Transcribe Watchdog] Recovering uncovered tail ${probeStart.toFixed(2)}-${measuredDuration.toFixed(2)}s...`);
            const tailRes = await transcribeSingleSlice(probeStart, measuredDuration, 'tail', chainPrompt);
            if (tailRes.words.length > 0) {
              rawWords.push(...tailRes.words);
              if (tailRes.text) textParts.push(tailRes.text);
              totalSegsCount += tailRes.segmentsCount;
              totalRootCount += tailRes.rootWordsCount;
            }
          }
        }
      }

      if (tempCleanupWav) {
        try { if (fs.existsSync(tempCleanupWav)) fs.unlinkSync(tempCleanupWav); } catch {}
      }

      const rawText = textParts.join(' ').trim();

      if (usedKeyIndex === -1 && rawWords.length === 0 && lastError) {
        throw new Error(
          lastError?.message
            ? `All API keys failed. Last error: ${lastError.message}`
            : 'Speech transcription failed with all provided keys.'
        );
      }

      const words = alignWordsToVideoDuration(rawWords, measuredDuration);

      setTranscribeJob(transcribeJobId, { stage: 'refining', progress: 82 });
      console.log(`[Transcribe] Passing ${words.length} words (single-pass ${measuredDuration.toFixed(2)}s) through text refinement...`);
      const refinedWords = await refineBengaliWordsWithGroqLLM(words, rawText, keyPool, measuredDuration);
      const dedupedWords = scriptHint
        ? alignWordsToVideoDuration(
            alignTimedWordsToScript(refinedWords, scriptHint, measuredDuration),
            measuredDuration
          )
        : refinedWords;
      setTranscribeJob(transcribeJobId, { stage: 'done', progress: 100 });

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: true,
        provider: 'groq',
        usedKeyIndex,
        totalKeys: keyPool.length,
        duration: Math.round(measuredDuration * 100) / 100,
        asrStats: {
          speechSegments: 1,
          segmentsCount: totalSegsCount,
          rootWordsCount: totalRootCount,
        },
        rawText,
        words: dedupedWords,
      }));
    } catch (err: any) {
      console.error('Groq Whisper transcription error:', err);
      const errStatus = err?.status || err?.statusCode;
      const errCode = errStatus ? `AC_GROQ_HTTP_${errStatus}` : (err?.code || 'AC_TRANSCRIBE_SERVER_ERROR');
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: false,
        errorCode: String(errCode),
        error: err instanceof Error ? err.message : 'Transcription failed',
      }));
    }
  });

  // AI Bengali Spelling & Grammar Correction endpoint using Groq LLM
  app.all('/api/ai-correct', async (req, res) => {
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    if (!(await checkAccessPass(req, res))) return;

    let words: Array<{ id: string; word: string; start: number; end: number }> = [];
    let reqBody: Record<string, unknown> = {};

    try {
      const buffers: Buffer[] = [];
      for await (const chunk of req) {
        buffers.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      }
      const bodyStr = Buffer.concat(buffers).toString('utf-8');
      reqBody = JSON.parse(bodyStr || '{}');
      words = Array.isArray(reqBody.words) ? reqBody.words : [];

      if (words.length === 0) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: 'No words provided' }));
        return;
      }

      const keyPool = getGroqKeyPool(reqBody.userKey as string, reqBody.userKey2 as string);
      const rawText = typeof reqBody.rawText === 'string' ? reqBody.rawText : '';
      const reqDuration = typeof reqBody.duration === 'number' && reqBody.duration > 0 ? reqBody.duration : undefined;

      const refinedWords = await refineBengaliWordsWithGroqLLM(words, rawText, keyPool, reqDuration);

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: true,
        words: refinedWords,
        source: 'groq-llm',
      }));
    } catch (err) {
      console.error('AI correction error:', err);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: true,
        words: words,
      }));
    }
  });

  // Auto Banglish / Mixed English Words endpoint (keeps timestamps & Bengali words locked 1-to-1)
  app.all('/api/mix-english-words', async (req, res) => {
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    if (!(await checkAccessPass(req, res, '1_month'))) return;

    let words: Array<{ id: string; word: string; start: number; end: number }> = [];
    try {
      const buffers: Buffer[] = [];
      for await (const chunk of req) {
        buffers.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      }
      const reqBody = JSON.parse(Buffer.concat(buffers).toString('utf-8') || '{}');
      words = Array.isArray(reqBody.words) ? reqBody.words : [];

      if (words.length === 0) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: 'No words provided' }));
        return;
      }

      const mixedWords = await convertWordsToMixedBanglaEnglish({
        words,
        userKey: typeof reqBody.userKey === 'string' ? reqBody.userKey : undefined,
        userKey2: typeof reqBody.userKey2 === 'string' ? reqBody.userKey2 : undefined,
      });

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: true,
        words: mixedWords,
      }));
    } catch (err) {
      console.error('Mix English words error:', err);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: false,
        error: err instanceof Error ? err.message : 'Failed to convert English words.',
      }));
    }
  });

  // Auto Emoji Pop Plan endpoint (Groq Meta Llama + Bengali/English keyword fallback)
  app.all('/api/ai-emoji-plan', async (req, res) => {
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    if (!(await checkAccessPass(req, res, '3_months'))) return;

    try {
      const buffers: Buffer[] = [];
      for await (const chunk of req) {
        buffers.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      }
      const reqBody = JSON.parse(Buffer.concat(buffers).toString('utf-8') || '{}');
      const words = Array.isArray(reqBody.words) ? reqBody.words : [];
      if (words.length === 0) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: 'No words provided' }));
        return;
      }

      const cues = await generateEmojiPopPlan({
        words,
        overlays: Array.isArray(reqBody.overlays) ? reqBody.overlays : undefined,
        userKey: typeof reqBody.userKey === 'string' ? reqBody.userKey : undefined,
        userKey2: typeof reqBody.userKey2 === 'string' ? reqBody.userKey2 : undefined,
      });

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, cues }));
    } catch (err) {
      console.error('AI emoji plan error:', err);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: false,
        error: err instanceof Error ? err.message : 'Failed to analyze emoji pops.',
      }));
    }
  });

  // E-Commerce Offer Card Plan endpoint (Groq Meta Llama + currency/promo fallback)
  app.all('/api/ai-ecommerce-offers', async (req, res) => {
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    if (!(await checkAccessPass(req, res, '3_months'))) return;

    try {
      const buffers: Buffer[] = [];
      for await (const chunk of req) {
        buffers.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      }
      const reqBody = JSON.parse(Buffer.concat(buffers).toString('utf-8') || '{}');
      const words = Array.isArray(reqBody.words) ? reqBody.words : [];
      if (words.length === 0) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: 'No words provided' }));
        return;
      }

      const offers = await generateEcommerceOfferPlan({
        words,
        duration: typeof reqBody.duration === 'number' ? reqBody.duration : undefined,
        userKey: typeof reqBody.userKey === 'string' ? reqBody.userKey : undefined,
        userKey2: typeof reqBody.userKey2 === 'string' ? reqBody.userKey2 : undefined,
      });

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, offers }));
    } catch (err) {
      console.error('AI ecommerce offer plan error:', err);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: false,
        error: err instanceof Error ? err.message : 'Failed to detect offer cards.',
      }));
    }
  });

  // Dual-Speaker Podcast / Interview Turn Splitter endpoint (Groq Meta Llama + fallback)
  app.all('/api/ai-podcast-split', async (req, res) => {
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    if (!(await checkAccessPass(req, res, '3_months'))) return;

    try {
      const buffers: Buffer[] = [];
      for await (const chunk of req) {
        buffers.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      }
      const reqBody = JSON.parse(Buffer.concat(buffers).toString('utf-8') || '{}');
      const words = Array.isArray(reqBody.words) ? reqBody.words : [];
      if (words.length === 0) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: 'No words provided' }));
        return;
      }

      const turns = await generatePodcastSpeakerPlan({
        words,
        userKey: typeof reqBody.userKey === 'string' ? reqBody.userKey : undefined,
        userKey2: typeof reqBody.userKey2 === 'string' ? reqBody.userKey2 : undefined,
      });

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, turns }));
    } catch (err) {
      console.error('AI podcast split error:', err);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: false,
        error: err instanceof Error ? err.message : 'Failed to split podcast speakers.',
      }));
    }
  });

  const uploadJobs = new Map<string, {
    status: 'converting' | 'extracting_audio' | 'done' | 'error';
    progress: number;
    stageMessage: string;
    result?: Record<string, any>;
    error?: string;
    updatedAt: number;
  }>();

  const setUploadJob = (
    uploadId: string,
    jobData: {
      status: 'converting' | 'extracting_audio' | 'done' | 'error';
      progress: number;
      stageMessage: string;
      result?: Record<string, any>;
      error?: string;
      updatedAt: number;
    }
  ) => {
    uploadJobs.set(uploadId, jobData);
    try {
      fs.writeFileSync(path.join(os.tmpdir(), `job_${uploadId}.json`), JSON.stringify(jobData), 'utf-8');
    } catch {}
  };

  const getUploadJob = (uploadId: string) => {
    const mem = uploadJobs.get(uploadId);
    if (mem) return mem;
    try {
      const p = path.join(os.tmpdir(), `job_${uploadId}.json`);
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
        uploadJobs.set(uploadId, parsed);
        return parsed;
      }
    } catch {}
    return undefined;
  };

  // Poll endpoint for background video compression + audio extraction jobs
  app.all('/api/upload-status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (req.method !== 'GET') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    const urlObj = new URL(req.url || '', 'http://localhost');
    const uploadId = (urlObj.searchParams.get('uploadId') || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const job = getUploadJob(uploadId);

    res.setHeader('Content-Type', 'application/json');
    if (!job) {
      res.statusCode = 404;
      res.end(JSON.stringify({ success: false, status: 'not_found', error: 'Upload job not found.' }));
      return;
    }

    res.end(JSON.stringify({
      success: job.status !== 'error',
      status: job.status,
      progress: job.progress,
      stageMessage: job.stageMessage,
      ...(job.status === 'done' && job.result ? job.result : {}),
      ...(job.status === 'error' ? { error: job.error || 'Video optimization failed' } : {}),
    }));
  });

  const MAX_UPLOAD_BYTES = MAX_R2_VIDEO_BYTES;

  async function generateAiVideoMetadata(words: Array<{word: string}>, keyPool: string[]): Promise<{ title: string; tags: string; hashtags: string }> {
    const fullText = words.map(w => w.word).join(' ').trim();
    const fallbackTitle = fullText.length > 5 ? fullText.slice(0, 50) + '...' : 'Trending Shorts Video';
    const fallbackTags = 'shorts, viral, trending, bangla shorts, reels, facebook reels';
    const fallbackHashtags = '#shorts #trending #viral #banglareels #foryou';

    if (!fullText || keyPool.length === 0) {
      return { title: fallbackTitle, tags: fallbackTags, hashtags: fallbackHashtags };
    }

    const PRESET_METADATA_MODELS = [
      'openai/gpt-oss-20b',
      'openai/gpt-oss-120b',
      'llama-3.1-8b-instant',
      'qwen/qwen3-32b',
    ];

    const sysMsg = 'You are an expert social media strategist and YouTube/TikTok SEO growth expert for Bengali creators. Generate a catchy YouTube title in Bengali, comma-separated YouTube tags (mix of Bangla and English), and space-separated TikTok/Facebook hashtags (#shorts #trending etc.). Return ONLY valid JSON with keys: title, tags, hashtags.';
    const usrMsg = `Video Transcript: "${fullText.slice(0, 1000)}"\n\nReturn ONLY a raw JSON object (no markdown fences): {"title": string, "tags": string, "hashtags": string}`;

    const parseMetaJson = (rawText: string) => {
      const cleaned = (rawText || '')
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      if (!cleaned) return null;
      let parsed: any = null;
      try {
        parsed = JSON.parse(cleaned);
      } catch {
        const match = cleaned.match(/\{[\s\S]*\}/);
        if (match) {
          try {
            parsed = JSON.parse(match[0].replace(/,\s*([\]}])/g, '$1'));
          } catch {}
        }
      }
      if (parsed && parsed.title && parsed.tags && parsed.hashtags) {
        return {
          title: String(parsed.title),
          tags: String(parsed.tags),
          hashtags: String(parsed.hashtags),
        };
      }
      return null;
    };

    const callModel = async (groq: Groq, modelName: string) => {
      const isGptOss = modelName.startsWith('openai/gpt-oss');
      const baseMessages = [
        { role: 'system' as const, content: sysMsg },
        { role: 'user' as const, content: usrMsg },
      ];
      try {
        const completion: any = await groq.chat.completions.create({
          model: modelName,
          messages: baseMessages,
          temperature: 0.4,
          response_format: { type: 'json_object' },
          max_completion_tokens: 2048,
          ...(isGptOss ? { reasoning_effort: 'low' as any } : {}),
        });
        const parsed = parseMetaJson(completion.choices?.[0]?.message?.content || '');
        if (parsed) return parsed;
      } catch (err: any) {
        const status = err?.status || err?.statusCode;
        const code = err?.error?.code || err?.code;
        if (status === 400 && code !== 'model_not_found') {
          const retryCompletion: any = await groq.chat.completions.create({
            model: modelName,
            messages: baseMessages,
            temperature: 0.4,
            max_completion_tokens: 2048,
          });
          const parsed = parseMetaJson(retryCompletion.choices?.[0]?.message?.content || '');
          if (parsed) return parsed;
        } else {
          throw err;
        }
      }
      return null;
    };

    for (const apiKey of keyPool) {
      const groq = new Groq({ apiKey, maxRetries: 0 });
      let candidateModels = [...PRESET_METADATA_MODELS];
      try {
        const listed = await groq.models.list();
        const availableIds = (listed.data || [])
          .map((m: any) => String(m?.id || ''))
          .filter(
            (id) =>
              id &&
              !/whisper|tts|guard|playai|orpheus|safeguard|prompt-guard/i.test(id)
          );
        if (availableIds.length > 0) {
          const preferredAvailable = PRESET_METADATA_MODELS.filter((id) => availableIds.includes(id));
          const extraAvailable = availableIds.filter((id) => !PRESET_METADATA_MODELS.includes(id)).slice(0, 3);
          const merged = [...preferredAvailable, ...extraAvailable];
          if (merged.length > 0) {
            candidateModels = merged;
          }
        }
      } catch {}

      for (const modelName of candidateModels) {
        try {
          const resMeta = await callModel(groq, modelName);
          if (resMeta) return resMeta;
        } catch (err: any) {
          const status = err?.status || err?.statusCode;
          if (status === 401 || status === 429) {
            break;
          }
        }
      }
    }

    return { title: fallbackTitle, tags: fallbackTags, hashtags: fallbackHashtags };
  }

  const processAndOptimizeServerVideo = async (
    combinedPath: string,
    uploadId: string,
    origFilename: string,
    res: any
  ) => {
    const outputPath = path.join(os.tmpdir(), `video_${uploadId}.mp4`);
    const wavPath = path.join(os.tmpdir(), `audio_${uploadId}.wav`);

    const fileSizeBytes = fs.existsSync(combinedPath) ? fs.statSync(combinedPath).size : 0;
    const originalSizeMB = Math.round((fileSizeBytes / (1024 * 1024)) * 10) / 10;

    if (fileSizeBytes > MAX_UPLOAD_BYTES) {
      try { if (fs.existsSync(combinedPath)) fs.unlinkSync(combinedPath); } catch {}
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: false,
        error: `Size limit exceeded: Video file is more than ${MAX_R2_VIDEO_MB} MB (${originalSizeMB} MB). Please select a video under ${MAX_R2_VIDEO_MB} MB.`,
      }));
      return;
    }

    let width = 1080, height = 1920, duration = 15;
    let hasAudioStream = true;
    let isAudioOnly = false;
    let rawRot = 0;
    let codecName = 'h264';
    let fps = 30;
    let isRawCameraMeta = false;
    let isNonMp4Container = /\.(mov|webm|mkv|avi|3gp|m4v)$/.test(origFilename);

    try {
      const { stdout: probeJson } = await execFileAsync('ffprobe', [
        '-v', 'error',
        '-show_streams', '-show_format',
        '-of', 'json', combinedPath
      ]);
      const parsed = JSON.parse(probeJson || '{}');
      const streams: any[] = parsed.streams || [];
      const vStream = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
      const aStream = streams.find((s) => s.codec_type === 'audio');
      hasAudioStream = Boolean(aStream);
      isAudioOnly = !vStream && hasAudioStream;

      if (vStream?.width && vStream?.height) {
        width = Number(vStream.width);
        height = Number(vStream.height);
        rawRot = Number(
          vStream.tags?.rotate ??
          vStream.side_data_list?.find((sd: any) => sd.rotation !== undefined)?.rotation ??
          0
        );
        if (Math.abs(rawRot) === 90 || Math.abs(rawRot) === 270) {
          [width, height] = [height, width];
        }
      }

      codecName = String(vStream?.codec_name || '').toLowerCase();
      const fpsStr = String(vStream?.avg_frame_rate || vStream?.r_frame_rate || '30/1');
      if (fpsStr.includes('/')) {
        const [num, den] = fpsStr.split('/').map(Number);
        if (den > 0 && num > 0) fps = num / den;
      } else if (Number(fpsStr) > 0) {
        fps = Number(fpsStr);
      }

      const dur = parseFloat(vStream?.duration || aStream?.duration || parsed.format?.duration || '0');
      if (!isNaN(dur) && dur > 0) duration = dur;

      const fmtTags = parsed.format?.tags || {};
      const tagKeys = Object.keys(fmtTags).map((k) => k.toLowerCase());
      const majorBrand = String(fmtTags.major_brand || '').trim().toLowerCase();
      const hasCameraTags = tagKeys.some((k) =>
        k.includes('quicktime') || k.includes('android') || k.includes('com.apple') || k.includes('xiaomi') || k.includes('samsung')
      );
      const hasTimecodeTrack = streams.some((s) => s.codec_name === 'tmcd' || s.codec_type === 'data');
      const fmtName = String(parsed.format?.format_name || '').toLowerCase();

      if (hasCameraTags || hasTimecodeTrack || majorBrand === 'qt') {
        isRawCameraMeta = true;
      }
      if (!isAudioOnly && fmtName && !fmtName.includes('mp4') && !fmtName.includes('isom')) {
        isNonMp4Container = true;
      }
      if (!vStream && !hasAudioStream) {
        try { if (fs.existsSync(combinedPath)) fs.unlinkSync(combinedPath); } catch {}
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          success: false,
          error: 'Unsupported or empty media file. Please upload a valid video or audio file.',
        }));
        return;
      }
    } catch (e) {
      console.warn('Probe error on uploaded media:', e);
    }

    if (duration > 61) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: false,
        error: `Maximum duration is 1 minute (60 seconds). Your file is about ${Math.floor(duration / 60)}m ${Math.round(duration % 60)}s long.`,
      }));
      try { fs.unlinkSync(combinedPath); } catch {}
      return;
    }

    const extractAudioFromVideo = async (srcVideoPath: string, fallbackPath?: string) => {
      if (!hasAudioStream) return;
      const sources = fallbackPath && fallbackPath !== srcVideoPath ? [srcVideoPath, fallbackPath] : [srcVideoPath];
      for (const src of sources) {
        if (!fs.existsSync(src)) continue;
        try {
          await execFileAsync('ffmpeg', [
            '-y', '-nostats', '-loglevel', 'error', '-err_detect', 'ignore_err', '-i', src,
            '-vn', '-map', '0:a:0', '-af', 'highpass=f=75',
            '-ac', '1', '-ar', '16000', '-acodec', 'pcm_s16le', wavPath
          ], { timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
          if (fs.existsSync(wavPath) && fs.statSync(wavPath).size > 44) return;
        } catch {}
        try {
          await execFileAsync('ffmpeg', [
            '-y', '-nostats', '-loglevel', 'error', '-i', src,
            '-vn', '-ac', '1', '-ar', '16000', '-acodec', 'pcm_s16le', wavPath
          ], { timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
          if (fs.existsSync(wavPath) && fs.statSync(wavPath).size > 44) return;
        } catch {}
      }
    };

    if (isAudioOnly) {
      await execFileAsync('ffmpeg', [
        '-y', '-nostats', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'color=c=#0f172a:s=1080x1920:r=30',
        '-i', combinedPath,
        '-map', '0:v:0', '-map', '1:a:0',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'stillimage',
        '-pix_fmt', 'yuv420p', '-g', '60',
        '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
        '-shortest', '-movflags', '+faststart',
        outputPath,
      ], { timeout: 90000, maxBuffer: 16 * 1024 * 1024 });

      await extractAudioFromVideo(combinedPath, outputPath);
      try { if (fs.existsSync(combinedPath)) fs.unlinkSync(combinedPath); } catch {}
      scheduleFileCleanup(outputPath, 90 * 60 * 1000);

      const finalSizeBytes = fs.statSync(outputPath).size;
      const finalSizeMB = Math.round((finalSizeBytes / (1024 * 1024)) * 10) / 10;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: true,
        videoId: uploadId,
        duration: Math.round(duration * 10) / 10,
        width: 1080,
        height: 1920,
        isLandscape: false,
        isAudioSource: true,
        compressed: true,
        originalSizeMB,
        finalSizeBytes,
        finalSizeMB,
        previewUrl: `/api/video?id=video_${uploadId}`,
      }));
      return;
    }

    const compressionReasons: string[] = [];
    // Preserve original frames losslessly via stream copy (-c copy) unless resolution > 1080p (4K would spike 4GB RAM / 300s render timeout)
    // or codec/container cannot play in browser HTML5 <video> preview (e.g., HEVC/H.265, VP9 in MKV, 3GP, AVI).
    if (Math.max(width, height) > 1920 || Math.min(width, height) > 1080) {
      compressionReasons.push(`high-res (${width}x${height})`);
    }
    if (codecName && codecName !== 'h264') {
      compressionReasons.push(`codec-${codecName}`);
    }
    if (isNonMp4Container && !/\.(mov)$/.test(origFilename)) {
      compressionReasons.push('non-mp4-container');
    }

    const needsCompression = compressionReasons.length > 0;

    let targetW = width || 1080;
    let targetH = height || 1920;
    const longSide = Math.max(targetW, targetH);
    const shortSide = Math.min(targetW, targetH);
    if (longSide > 1920 || shortSide > 1080) {
      const ratio = Math.min(1920 / longSide, 1080 / shortSide);
      targetW = Math.round(targetW * ratio);
      targetH = Math.round(targetH * ratio);
    }
    targetW = Math.max(2, Math.floor(targetW / 2) * 2);
    targetH = Math.max(2, Math.floor(targetH / 2) * 2);
    const isLandscape = targetW > targetH;

    if (!needsCompression) {
      let copySuccess = false;
      try {
        await execFileAsync('ffmpeg', [
          '-y', '-nostats', '-loglevel', 'error', '-i', combinedPath,
          '-map', '0:v:0', '-map', '0:a:0?',
          '-c', 'copy',
          '-movflags', '+faststart',
          outputPath
        ], { timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
        copySuccess = fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0;
      } catch {}

      if (!copySuccess) {
        try {
          await execFileAsync('ffmpeg', [
            '-y', '-nostats', '-loglevel', 'error', '-i', combinedPath,
            '-map', '0:v:0', '-map', '0:a:0?',
            '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
            '-movflags', '+faststart',
            outputPath
          ], { timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
          copySuccess = fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0;
        } catch {}
      }

      if (!copySuccess) {
        fs.copyFileSync(combinedPath, outputPath);
      }

      await extractAudioFromVideo(outputPath, combinedPath);
      try { if (fs.existsSync(combinedPath)) fs.unlinkSync(combinedPath); } catch {}
      scheduleFileCleanup(outputPath, 90 * 60 * 1000);

      const finalSizeBytes = fs.statSync(outputPath).size;
      const finalSizeMB = Math.round((finalSizeBytes / (1024 * 1024)) * 10) / 10;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: true,
        videoId: uploadId,
        duration: Math.round(duration * 10) / 10,
        width: targetW,
        height: targetH,
        isLandscape,
        compressed: false,
        originalSizeMB,
        finalSizeBytes,
        finalSizeMB,
        previewUrl: `/api/video?id=video_${uploadId}`,
      }));
      return;
    }

    console.log(`[Upload Optimize] Raw/heavy video detected (${originalSizeMB} MB, ${duration.toFixed(1)}s, reasons: ${compressionReasons.join(', ')}). Converting -> ${targetW}x${targetH} MP4...`);
    setUploadJob(uploadId, {
      status: 'converting',
      progress: 35,
      stageMessage: 'Processing',
      updatedAt: Date.now(),
    });

    (async () => {
      try {
        const vfChain = (targetW === width && targetH === height)
          ? 'scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p'
          : `scale=${targetW}:${targetH}:out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p`;

        let convertedOk = false;
        let compressionError = '';
        try {
          await execFileAsync('ffmpeg', [
            '-y', '-nostats', '-loglevel', 'error', '-err_detect', 'ignore_err', '-i', combinedPath,
            '-map', '0:v:0', '-map', '0:a:0?',
            '-sws_flags', 'lanczos+accurate_rnd+full_chroma_int',
            '-vf', vfChain,
            '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.1',
            '-preset', 'veryfast', '-crf', '14', '-aq-mode', '2',
            '-maxrate', '20000k', '-bufsize', '40000k',
            '-g', '60',
            '-pix_fmt', 'yuv420p',
            '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
            '-metadata:s:v:0', 'rotate=0',
            '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
            '-movflags', '+faststart',
            outputPath
          ], { timeout: 180000, maxBuffer: 32 * 1024 * 1024 });
          convertedOk = fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0;
        } catch (convErr: any) {
          compressionError = String(convErr?.stderr || convErr?.message || convErr).slice(-400);
          console.warn('1080p MP4 compression fallback to stream copy:', compressionError);
        }

        if (!convertedOk) {
          try {
            await execFileAsync('ffmpeg', [
              '-y', '-nostats', '-loglevel', 'error', '-i', combinedPath,
              '-map', '0:v:0', '-map', '0:a:0?',
              '-c', 'copy', '-movflags', '+faststart',
              outputPath
            ], { timeout: 45000, maxBuffer: 16 * 1024 * 1024 });
            convertedOk = fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0;
          } catch {}
        }

        if (!convertedOk) {
          fs.copyFileSync(combinedPath, outputPath);
        }

        let finalDuration = duration;
        let finalW = targetW;
        let finalH = targetH;
        try {
          const { stdout: finalProbe } = await execFileAsync('ffprobe', [
            '-v', 'error', '-show_streams', '-show_format', '-of', 'json', outputPath
          ]);
          const fp = JSON.parse(finalProbe || '{}');
          const fv = (fp.streams || []).find((s: any) => s.codec_type === 'video');
          if (fv?.width && fv?.height) {
            finalW = Number(fv.width);
            finalH = Number(fv.height);
          }
          const fd = parseFloat(fv?.duration || fp.format?.duration || '0');
          if (!isNaN(fd) && fd > 0.2) finalDuration = fd;
        } catch {}

        const finalSizeBytes = fs.statSync(outputPath).size;
        const finalSizeMB = Math.round((finalSizeBytes / (1024 * 1024)) * 10) / 10;
        console.log(`[Upload Optimize] MP4 ready: ${originalSizeMB} MB -> ${finalSizeMB} MB (${finalW}x${finalH}, ${finalDuration.toFixed(1)}s). Decoding audio...`);

        scheduleFileCleanup(outputPath, 90 * 60 * 1000);

        setUploadJob(uploadId, {
          status: 'extracting_audio',
          progress: 85,
          stageMessage: 'Processing',
          updatedAt: Date.now(),
        });

        await extractAudioFromVideo(outputPath, combinedPath);
        try { if (fs.existsSync(combinedPath)) fs.unlinkSync(combinedPath); } catch {}

        setUploadJob(uploadId, {
          status: 'done',
          progress: 100,
          stageMessage: 'Processing',
          updatedAt: Date.now(),
          result: {
            success: true,
            videoId: uploadId,
            duration: Math.round(finalDuration * 10) / 10,
            width: finalW,
            height: finalH,
            isLandscape: finalW > finalH,
            compressed: true,
            originalSizeMB,
            finalSizeBytes,
            finalSizeMB,
            compressionReasons,
            ...(compressionError ? { compressionError } : {}),
            previewUrl: `/api/video?id=video_${uploadId}`,
          },
        });
      } catch (jobErr: any) {
        console.error('Background optimize job failed:', jobErr);
        try { if (fs.existsSync(combinedPath)) fs.unlinkSync(combinedPath); } catch {}
        setUploadJob(uploadId, {
          status: 'error',
          progress: 0,
          stageMessage: 'Video processing failed.',
          error: jobErr?.message || 'Unable to convert video file.',
          updatedAt: Date.now(),
        });
      }
    })();

    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      success: true,
      processing: true,
      videoId: uploadId,
      compressed: true,
      originalSizeMB,
      compressionReasons,
      stageMessage: 'Processing',
    }));
  };

  // Async R2 video download + probe + 1080p optimization + WAV extraction pipeline
  const runAsyncR2VideoPrepare = (
    r2Key: string,
    uploadId: string,
    origFilename: string,
    inputPath: string
  ) => {
    const outputPath = path.join(os.tmpdir(), `video_${uploadId}.mp4`);
    const wavPath = path.join(os.tmpdir(), `audio_${uploadId}.wav`);

    setUploadJob(uploadId, {
      status: 'converting',
      progress: 12,
      stageMessage: 'Downloading video from cloud storage...',
      updatedAt: Date.now(),
    });

    (async () => {
      try {
        const downloadedBytes = await downloadR2ObjectToFile(r2Key, inputPath, MAX_UPLOAD_BYTES);
        const originalSizeMB = Math.round((downloadedBytes / (1024 * 1024)) * 10) / 10;

        setUploadJob(uploadId, {
          status: 'converting',
          progress: 28,
          stageMessage: 'Analyzing & optimizing video...',
          updatedAt: Date.now(),
        });

        let width = 1080, height = 1920, duration = 15;
        let hasAudioStream = true;
        let isAudioOnly = false;
        let codecName = 'h264';
        let isNonMp4Container = /\.(mov|webm|mkv|avi|3gp|m4v)$/.test(origFilename);

        try {
          const { stdout: probeJson } = await execFileAsync('ffprobe', [
            '-v', 'error', '-show_streams', '-show_format', '-of', 'json', inputPath,
          ]);
          const parsed = JSON.parse(probeJson || '{}');
          const streams: any[] = parsed.streams || [];
          const vStream = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
          const aStream = streams.find((s) => s.codec_type === 'audio');
          hasAudioStream = Boolean(aStream);
          isAudioOnly = !vStream && hasAudioStream;

          if (vStream?.width && vStream?.height) {
            width = Number(vStream.width);
            height = Number(vStream.height);
            const rawRot = Number(
              vStream.tags?.rotate ??
              vStream.side_data_list?.find((sd: any) => sd.rotation !== undefined)?.rotation ??
              0
            );
            if (Math.abs(rawRot) === 90 || Math.abs(rawRot) === 270) {
              [width, height] = [height, width];
            }
          }
          codecName = String(vStream?.codec_name || '').toLowerCase();
          const dur = parseFloat(vStream?.duration || aStream?.duration || parsed.format?.duration || '0');
          if (!isNaN(dur) && dur > 0) duration = dur;
          const fmtName = String(parsed.format?.format_name || '').toLowerCase();
          if (!isAudioOnly && fmtName && !fmtName.includes('mp4') && !fmtName.includes('isom')) {
            isNonMp4Container = true;
          }
          if (!vStream && !hasAudioStream) {
            setUploadJob(uploadId, {
              status: 'error',
              progress: 0,
              stageMessage: 'Unsupported media file.',
              error: 'Unsupported or empty media file. Please upload a valid video or audio file.',
              updatedAt: Date.now(),
            });
            return;
          }
        } catch (e) {
          console.warn('Probe error on R2 media:', e);
        }

        if (duration > 61) {
          setUploadJob(uploadId, {
            status: 'error',
            progress: 0,
            stageMessage: 'Duration limit exceeded.',
            error: `Maximum duration is 1 minute (60 seconds). Your file is about ${Math.floor(duration / 60)}m ${Math.round(duration % 60)}s long.`,
            updatedAt: Date.now(),
          });
          return;
        }

        const compressionReasons: string[] = [];
        if (isAudioOnly) {
          compressionReasons.push('audio-to-canvas');
        } else {
          if (Math.max(width, height) > 1920 || Math.min(width, height) > 1080) {
            compressionReasons.push(`high-res (${width}x${height})`);
          }
          if (codecName && codecName !== 'h264') {
            compressionReasons.push(`codec-${codecName}`);
          }
          if (isNonMp4Container && !/\.(mov)$/.test(origFilename)) {
            compressionReasons.push('non-mp4-container');
          }
        }

        let targetW = width || 1080;
        let targetH = height || 1920;
        const longSide = Math.max(targetW, targetH);
        const shortSide = Math.min(targetW, targetH);
        if (longSide > 1920 || shortSide > 1080) {
          const ratio = Math.min(1920 / longSide, 1080 / shortSide);
          targetW = Math.round(targetW * ratio);
          targetH = Math.round(targetH * ratio);
        }
        targetW = Math.max(2, Math.floor(targetW / 2) * 2);
        targetH = Math.max(2, Math.floor(targetH / 2) * 2);

        const needsCompression = compressionReasons.length > 0;
        let compressionError = '';

        if (isAudioOnly) {
          setUploadJob(uploadId, {
            status: 'converting',
            progress: 48,
            stageMessage: 'Preparing audio studio canvas...',
            updatedAt: Date.now(),
          });
          await execFileAsync('ffmpeg', [
            '-y', '-nostats', '-loglevel', 'error',
            '-f', 'lavfi', '-i', 'color=c=#0f172a:s=1080x1920:r=30',
            '-i', inputPath,
            '-map', '0:v:0', '-map', '1:a:0',
            '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'stillimage',
            '-pix_fmt', 'yuv420p', '-g', '60',
            '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
            '-shortest', '-movflags', '+faststart',
            outputPath,
          ], { timeout: 90000, maxBuffer: 16 * 1024 * 1024 });
        } else if (!needsCompression) {
          let copySuccess = false;
          try {
            await execFileAsync('ffmpeg', [
              '-y', '-nostats', '-loglevel', 'error', '-i', inputPath,
              '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-movflags', '+faststart', outputPath,
            ], { timeout: 45000, maxBuffer: 16 * 1024 * 1024 });
            copySuccess = fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0;
          } catch {}
          if (!copySuccess) {
            try {
              await execFileAsync('ffmpeg', [
                '-y', '-nostats', '-loglevel', 'error', '-i', inputPath,
                '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', outputPath,
              ], { timeout: 45000, maxBuffer: 16 * 1024 * 1024 });
              copySuccess = fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0;
            } catch {}
          }
          if (!copySuccess) {
            fs.copyFileSync(inputPath, outputPath);
          }
        } else {
          setUploadJob(uploadId, {
            status: 'converting',
            progress: 48,
            stageMessage: 'Optimizing video to 1080p MP4...',
            updatedAt: Date.now(),
          });
          const vfChain = (targetW === width && targetH === height)
            ? 'scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p'
            : `scale=${targetW}:${targetH}:out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p`;

          let convertedOk = false;
          try {
            await execFileAsync('ffmpeg', [
              '-y', '-nostats', '-loglevel', 'error', '-err_detect', 'ignore_err', '-i', inputPath,
              '-map', '0:v:0', '-map', '0:a:0?',
              '-sws_flags', 'lanczos+accurate_rnd+full_chroma_int',
              '-vf', vfChain,
              '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.1',
              '-preset', 'veryfast', '-crf', '14', '-aq-mode', '2',
              '-maxrate', '20000k', '-bufsize', '40000k',
              '-g', '60', '-pix_fmt', 'yuv420p',
              '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
              '-metadata:s:v:0', 'rotate=0',
              '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', outputPath,
            ], { timeout: 240000, maxBuffer: 32 * 1024 * 1024 });
            convertedOk = fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0;
          } catch (convErr: any) {
            compressionError = String(convErr?.stderr || convErr?.message || convErr).slice(-400);
          }
          if (!convertedOk) {
            try {
              await execFileAsync('ffmpeg', [
                '-y', '-nostats', '-loglevel', 'error', '-i', inputPath,
                '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-movflags', '+faststart', outputPath,
              ], { timeout: 45000, maxBuffer: 16 * 1024 * 1024 });
              convertedOk = fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0;
            } catch {}
          }
          if (!convertedOk) {
            fs.copyFileSync(inputPath, outputPath);
          }
        }

        let finalDuration = duration;
        let finalW = isAudioOnly ? 1080 : targetW;
        let finalH = isAudioOnly ? 1920 : targetH;
        try {
          const { stdout: finalProbe } = await execFileAsync('ffprobe', [
            '-v', 'error', '-show_streams', '-show_format', '-of', 'json', outputPath,
          ]);
          const fp = JSON.parse(finalProbe || '{}');
          const fv = (fp.streams || []).find((s: any) => s.codec_type === 'video');
          if (!isAudioOnly && fv?.width && fv?.height) {
            finalW = Number(fv.width);
            finalH = Number(fv.height);
          }
          const fd = parseFloat(fv?.duration || fp.format?.duration || '0');
          if (!isNaN(fd) && fd > 0.2) finalDuration = fd;
        } catch {}

        const finalSizeBytes = fs.statSync(outputPath).size;
        const finalSizeMB = Math.round((finalSizeBytes / (1024 * 1024)) * 10) / 10;
        scheduleFileCleanup(outputPath, 90 * 60 * 1000);

        setUploadJob(uploadId, {
          status: 'extracting_audio',
          progress: 85,
          stageMessage: 'Extracting audio track...',
          updatedAt: Date.now(),
        });

        if (hasAudioStream) {
          for (const src of (isAudioOnly ? [inputPath, outputPath] : [outputPath, inputPath])) {
            if (!fs.existsSync(src)) continue;
            try {
              await execFileAsync('ffmpeg', [
                '-y', '-nostats', '-loglevel', 'error', '-err_detect', 'ignore_err', '-i', src,
                '-vn', '-map', '0:a:0', '-af', 'highpass=f=75',
                '-ac', '1', '-ar', '16000', '-acodec', 'pcm_s16le', wavPath,
              ], { timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
              if (fs.existsSync(wavPath) && fs.statSync(wavPath).size > 44) break;
            } catch {}
            try {
              await execFileAsync('ffmpeg', [
                '-y', '-nostats', '-loglevel', 'error', '-i', src,
                '-vn', '-ac', '1', '-ar', '16000', '-acodec', 'pcm_s16le', wavPath,
              ], { timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
              if (fs.existsSync(wavPath) && fs.statSync(wavPath).size > 44) break;
            } catch {}
          }
        }

        console.log(`[R2 Prepare] Ready: ${originalSizeMB} MB -> ${finalSizeMB} MB (${finalW}x${finalH}, ${finalDuration.toFixed(1)}s, audioOnly=${isAudioOnly})`);
        setUploadJob(uploadId, {
          status: 'done',
          progress: 100,
          stageMessage: 'Ready',
          updatedAt: Date.now(),
          result: {
            success: true,
            videoId: uploadId,
            duration: Math.round(finalDuration * 10) / 10,
            width: finalW,
            height: finalH,
            isLandscape: finalW > finalH,
            isAudioSource: isAudioOnly,
            compressed: needsCompression,
            originalSizeMB,
            finalSizeBytes,
            finalSizeMB,
            compressionReasons,
            ...(compressionError ? { compressionError } : {}),
            previewUrl: `/api/video?id=video_${uploadId}`,
          },
        });
      } catch (jobErr: any) {
        console.error('[R2 Prepare] Background job failed:', jobErr);
        setUploadJob(uploadId, {
          status: 'error',
          progress: 0,
          stageMessage: 'Video processing failed.',
          error: jobErr?.message || 'Unable to download and process video from cloud storage.',
          updatedAt: Date.now(),
        });
      } finally {
        try { if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath); } catch {}
        await deleteR2Object(r2Key);
      }
    })();
  };

  // Direct R2 JSON or single-request video upload handler
  app.all('/api/prepare-video', async (req, res) => {
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    const access = await checkAccessPass(req, res);
    if (!access) return;

    const urlObj = new URL(req.url || '', 'http://localhost');
    const origFilename = (urlObj.searchParams.get('filename') || 'video.mp4').toLowerCase();
    const id = 'up_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    const inputPath = path.join(os.tmpdir(), `prep_in_${id}`);

    try {
      const contentType = String(req.headers['content-type'] || '').toLowerCase();

      if (contentType.includes('application/json')) {
        const jsonBufs: Buffer[] = [];
        let jsonLen = 0;
        for await (const chunk of req) {
          const b = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
          jsonLen += b.length;
          if (jsonLen > 64 * 1024) {
            res.statusCode = 413;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Payload too large.' }));
            return;
          }
          jsonBufs.push(b);
        }
        let body: any = {};
        try {
          body = JSON.parse(Buffer.concat(jsonBufs).toString('utf8') || '{}');
        } catch {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Invalid JSON request body.' }));
          return;
        }
        if (!isR2Configured()) {
          res.statusCode = 503;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Cloud storage is not configured.' }));
          return;
        }
        const validR2Key = validateOwnedR2Key(body.r2Key, access.uid);
        if (!validR2Key) {
          res.statusCode = 403;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Invalid or unauthorized cloud video key.' }));
          return;
        }
        const r2Filename = String(body.filename || origFilename || 'video.mp4').toLowerCase();
        runAsyncR2VideoPrepare(validR2Key, id, r2Filename, inputPath);

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          success: true,
          processing: true,
          videoId: id,
          stageMessage: 'Downloading video from cloud storage...',
        }));
        return;
      }

      let fileTruncated = false;

      if (contentType.includes('multipart/form-data')) {
        const bb = busboy({ headers: req.headers, limits: { fileSize: MAX_UPLOAD_BYTES } });
        let fileReceived = false;

        await new Promise<void>((resolve, reject) => {
          let pendingWrites = 0;
          let reqClosed = false;

          bb.on('file', (name, file) => {
            if (name === 'video') {
              fileReceived = true;
              pendingWrites++;
              const ws = fs.createWriteStream(inputPath);
              file.on('limit', () => {
                fileTruncated = true;
              });
              file.pipe(ws);
              file.on('error', reject);
              ws.on('finish', () => {
                pendingWrites--;
                if (reqClosed && pendingWrites === 0) resolve();
              });
              ws.on('error', reject);
            } else {
              file.resume();
            }
          });
          bb.on('close', () => {
            reqClosed = true;
            if (pendingWrites === 0) {
              if (fileReceived) resolve();
              else reject(new Error('No video file received'));
            }
          });
          bb.on('error', reject);
          req.on('error', reject);
          req.pipe(bb);
        });
      } else {
        await new Promise<void>((resolve, reject) => {
          let receivedBytes = 0;
          let settled = false;
          let reqEnded = false;
          let wsFinished = false;
          const ws = fs.createWriteStream(inputPath);

          const maybeResolve = () => {
            if (!settled && reqEnded && wsFinished) {
              settled = true;
              if (receivedBytes > 0) resolve();
              else reject(new Error('No video data received'));
            }
          };

          req.on('data', (chunk: Buffer) => {
            receivedBytes += chunk.length;
            if (receivedBytes > MAX_UPLOAD_BYTES) {
              if (!fileTruncated) {
                fileTruncated = true;
                ws.end();
              }
              return;
            }
            ws.write(chunk);
          });
          req.on('end', () => {
            reqEnded = true;
            if (!fileTruncated) ws.end();
            maybeResolve();
          });
          ws.on('finish', () => {
            wsFinished = true;
            maybeResolve();
          });
          req.on('error', (e) => {
            if (!settled) { settled = true; reject(e); }
          });
          ws.on('error', (e) => {
            if (!settled) { settled = true; reject(e); }
          });
        });
      }

      if (fileTruncated) {
        try { if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath); } catch {}
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          success: false,
          error: `Size limit exceeded: Video file is more than ${MAX_R2_VIDEO_MB} MB. Please select a video under ${MAX_R2_VIDEO_MB} MB.`,
        }));
        return;
      }

      await processAndOptimizeServerVideo(inputPath, id, origFilename, res);
    } catch (err: any) {
      console.error('Prepare-video error:', err);
      try { if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath); } catch {}
      if (!res.writableEnded) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err?.message || String(err) }));
      }
    }
  });

  // Stream video with HTTP 206 Range support for smooth mobile preview
  app.all('/api/video', async (req, res) => {
    const urlObj = new URL(req.url || '', 'http://localhost');
    const rawId = urlObj.searchParams.get('id') || '';
    const cleanId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
    const filePath = path.join(os.tmpdir(), `${cleanId}.mp4`);
    await streamVideoFile(filePath, req, res, false, 'video.mp4', cleanId);
  });

  // Direct download with Content-Disposition
  app.all('/api/download', async (req, res) => {
    const urlObj = new URL(req.url || '', 'http://localhost');
    const rawId = urlObj.searchParams.get('id') || '';
    const name = urlObj.searchParams.get('name') || `playvear_labs_${Date.now()}.mp4`;
    const cleanId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
    const filePath = path.join(os.tmpdir(), `${cleanId}.mp4`);
    await streamVideoFile(filePath, req, res, true, name, cleanId);
  });

  // Light-weight Mobile Hardware Optimizer
  app.all('/api/fix-video-metadata', async (req, res) => {
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    if (!(await checkAccessPass(req, res, 'free_caption'))) return;

    const id = Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    const inputPath = path.join(os.tmpdir(), `fix_in_${id}.webm`);
    const outputPath = path.join(os.tmpdir(), `fix_out_${id}.mp4`);

    try {
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      for await (const chunk of req) {
        const b = Buffer.from(chunk);
        totalBytes += b.length;
        if (totalBytes > MAX_R2_VIDEO_BYTES) {
          res.statusCode = 413;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: `Size limit exceeded: max ${MAX_R2_VIDEO_MB} MB.` }));
          return;
        }
        chunks.push(b);
      }
      const body = Buffer.concat(chunks);
      if (body.length === 0) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: 'Empty video payload.' }));
        return;
      }
      fs.writeFileSync(inputPath, body);

      let w = 720, h = 1280;
      try {
        const probe = await execFileAsync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=s=x:p=0', inputPath]);
        const dims = probe.stdout.trim().split('x').map(Number);
        if (dims[0] && dims[1]) { w = dims[0]; h = dims[1]; }
      } catch {}

      const isLandscape = w > h;
      const isSquare = Math.abs(w - h) <= Math.max(w, h) * 0.12;
      const isFeed45 = !isLandscape && !isSquare && w / Math.max(1, h) >= 0.72 && w / Math.max(1, h) < 0.9;
      const scaleFilter = isLandscape
        ? 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2'
        : isSquare
        ? 'scale=1080:1080:force_original_aspect_ratio=decrease,pad=1080:1080:(ow-iw)/2:(oh-ih)/2'
        : isFeed45
        ? 'scale=1080:1350:force_original_aspect_ratio=decrease,pad=1080:1350:(ow-iw)/2:(oh-ih)/2'
        : 'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2';

      await execFileAsync('ffmpeg', [
        '-y', '-nostats', '-loglevel', 'error', '-i', inputPath,
        '-vf', `${scaleFilter},format=yuv420p`,
        '-c:v', 'libx264', '-profile:v', 'main', '-level:v', '4.0',
        '-preset', 'ultrafast', '-crf', '23', '-r', '30', '-g', '60',
        '-c:a', 'aac', '-b:a', '128k', '-ar', '44100',
        '-movflags', '+faststart',
        outputPath
      ], { timeout: 120000, maxBuffer: 32 * 1024 * 1024 });

      const stat = fs.statSync(outputPath);
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Length', stat.size);
      const rs = fs.createReadStream(outputPath);
      rs.on('error', (streamErr) => {
        console.error('Fix-up stream error:', streamErr);
        if (!res.writableEnded) res.end();
      });
      res.on('close', () => {
        try { rs.destroy(); } catch {}
      });
      rs.pipe(res);
      rs.on('close', () => {
        try { if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath); } catch {}
        try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch {}
      });
    } catch (err) {
      console.error('Fix-up error:', err);
      try { if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath); } catch {}
      try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch {}
      res.statusCode = 500;
      res.end(JSON.stringify({ error: String(err) }));
    }
  });

  // Overlay Video Clip Uploader (max 4 MB raw, max 3s, muted & downscaled for fast multi-overlay rendering)
  app.all('/api/upload-overlay-video', async (req, res) => {
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: false, error: 'Method not allowed' }));
      return;
    }

    if (!(await checkAccessPass(req, res, 'free_caption'))) return;

    const MAX_OVERLAY_VIDEO_UPLOAD_BYTES = Math.round(4.1 * 1024 * 1024);
    const ovVidId = 'ovv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    const inPath = path.join(os.tmpdir(), `ovvid_in_${ovVidId}`);
    const outPath = path.join(os.tmpdir(), `ovvid_${ovVidId}.mp4`);

    try {
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      let fileTruncated = false;

      if (contentType.includes('multipart/form-data')) {
        const bb = busboy({ headers: req.headers, limits: { fileSize: MAX_OVERLAY_VIDEO_UPLOAD_BYTES } });
        let fileReceived = false;

        await new Promise<void>((resolve, reject) => {
          let pendingWrites = 0;
          let reqClosed = false;
          let doneSettled = false;

          const maybeDone = () => {
            if (reqClosed && pendingWrites === 0 && !doneSettled) {
              doneSettled = true;
              if (fileReceived) resolve();
              else reject(new Error('No video file received'));
            }
          };

          bb.on('file', (_name, file) => {
            fileReceived = true;
            pendingWrites++;
            const ws = fs.createWriteStream(inPath);
            file.on('limit', () => {
              fileTruncated = true;
            });
            file.pipe(ws);
            file.on('error', (err) => {
              if (!doneSettled) { doneSettled = true; reject(err); }
            });
            ws.on('finish', () => {
              pendingWrites--;
              maybeDone();
            });
            ws.on('error', (err) => {
              if (!doneSettled) { doneSettled = true; reject(err); }
            });
          });
          bb.on('close', () => {
            reqClosed = true;
            maybeDone();
          });
          bb.on('finish', () => {
            reqClosed = true;
            maybeDone();
          });
          bb.on('error', (err) => {
            if (!doneSettled) { doneSettled = true; reject(err); }
          });
          req.on('error', (err) => {
            if (!doneSettled) { doneSettled = true; reject(err); }
          });
          req.pipe(bb);
        });
      } else {
        await new Promise<void>((resolve, reject) => {
          let receivedBytes = 0;
          let settled = false;
          let reqEnded = false;
          let wsFinished = false;
          const ws = fs.createWriteStream(inPath);

          const maybeResolve = () => {
            if (!settled && reqEnded && wsFinished) {
              settled = true;
              if (receivedBytes > 0) resolve();
              else reject(new Error('No video data received'));
            }
          };

          req.on('data', (chunk: Buffer) => {
            receivedBytes += chunk.length;
            if (receivedBytes > MAX_OVERLAY_VIDEO_UPLOAD_BYTES) {
              if (!fileTruncated) {
                fileTruncated = true;
                ws.end();
              }
              return;
            }
            ws.write(chunk);
          });
          req.on('end', () => {
            reqEnded = true;
            if (!fileTruncated) ws.end();
            maybeResolve();
          });
          ws.on('finish', () => {
            wsFinished = true;
            maybeResolve();
          });
          req.on('error', (e) => {
            if (!settled) { settled = true; reject(e); }
          });
          ws.on('error', (e) => {
            if (!settled) { settled = true; reject(e); }
          });
        });
      }

      if (fileTruncated) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          success: false,
          error: 'Size limit exceeded: Each video overlay clip must be 4.0 MB or smaller.',
        }));
        return;
      }

      if (!fs.existsSync(inPath) || fs.statSync(inPath).size === 0) {
        throw new Error('Uploaded overlay video clip is empty.');
      }

      // Probe input clip duration and verify valid video stream
      const inProbe = await execFileAsync('ffprobe', [
        '-v', 'error', '-show_streams', '-show_format', '-of', 'json', inPath,
      ]);
      const parsedIn = JSON.parse(inProbe.stdout || '{}');
      const vStream = (parsedIn.streams || []).find((s: any) => s.codec_type === 'video');
      if (!vStream) {
        throw new Error('No video stream found in uploaded overlay clip.');
      }
      const inDur = parseFloat(vStream?.duration || parsedIn.format?.duration || '0');
      if (!isNaN(inDur) && inDur > 3.6) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          success: false,
          error: `Duration limit exceeded: Overlay video clips must be 3 seconds or less (detected: ${inDur.toFixed(1)}s).`,
        }));
        return;
      }

      // Keep original video overlay quality and pixel dimensions 100% losslessly (stream copy + mute audio + 3s trim).
      // Only transcode (at exact original resolution) if stream copy fails on non-MP4/non-H.264 containers.
      let ovCopyOk = false;

      try {
        await execFileAsync('ffmpeg', [
          '-y', '-nostats', '-loglevel', 'error', '-i', inPath, '-t', '3', '-an', '-c:v', 'copy', '-movflags', '+faststart', outPath,
        ], { timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
        ovCopyOk = fs.existsSync(outPath) && fs.statSync(outPath).size > 0;
      } catch {}

      if (!ovCopyOk) {
        await execFileAsync('ffmpeg', [
          '-y',
          '-nostats',
          '-loglevel', 'error',
          '-i', inPath,
          '-t', '3',
          '-an',
          '-sws_flags', 'lanczos+accurate_rnd+full_chroma_int',
          '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2:out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p',
          '-c:v', 'libx264',
          '-profile:v', 'high',
          '-level:v', '4.1',
          '-preset', 'veryfast',
          '-crf', '14',
          '-aq-mode', '2',
          '-pix_fmt', 'yuv420p',
          '-colorspace', 'bt709',
          '-color_primaries', 'bt709',
          '-color_trc', 'bt709',
          '-color_range', 'tv',
          '-movflags', '+faststart',
          outPath,
        ], { timeout: 120000, maxBuffer: 32 * 1024 * 1024 });
      }

      if (!fs.existsSync(outPath) || fs.statSync(outPath).size === 0) {
        throw new Error('Failed to optimize overlay video clip.');
      }

      const compressedSizeBytes = fs.statSync(outPath).size;
      let outWidth = 480;
      let outHeight = 480;
      let outDuration = Math.min(3, inDur > 0 ? inDur : 3);

      try {
        const outProbe = await execFileAsync('ffprobe', [
          '-v', 'error', '-show_streams', '-show_format', '-of', 'json', outPath,
        ]);
        const parsedOut = JSON.parse(outProbe.stdout || '{}');
        const outV = (parsedOut.streams || []).find((s: any) => s.codec_type === 'video');
        if (outV?.width && outV?.height) {
          outWidth = Number(outV.width) || 480;
          outHeight = Number(outV.height) || 480;
        }
        const parsedOutDur = parseFloat(outV?.duration || parsedOut.format?.duration || '0');
        if (!isNaN(parsedOutDur) && parsedOutDur > 0) {
          outDuration = Math.min(3, Math.round(parsedOutDur * 100) / 100);
        }
      } catch {}

      scheduleFileCleanup(outPath, 90 * 60 * 1000);

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: true,
        overlayVideoId: ovVidId,
        compressedSizeBytes,
        duration: outDuration,
        width: outWidth,
        height: outHeight,
      }));
    } catch (err: any) {
      console.error('Upload overlay video error:', err);
      try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch {}
      if (!res.writableEnded) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err?.message || String(err) }));
      }
    } finally {
      try { if (fs.existsSync(inPath)) fs.unlinkSync(inPath); } catch {}
    }
  });

  // Stream Overlay / Background Video Clip for preview playback with byte-range support
  app.get('/api/overlay-video/:id', (req, res) => {
    const cleanId = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanId) {
      res.statusCode = 400;
      res.end('Invalid video id');
      return;
    }
    const filePath = path.join(os.tmpdir(), `ovvid_${cleanId}.mp4`);
    const inPath = path.join(os.tmpdir(), `ovvid_in_${cleanId}`);
    const resolvedPath = fs.existsSync(filePath) ? filePath : fs.existsSync(inPath) ? inPath : null;

    if (!resolvedPath) {
      res.statusCode = 404;
      res.end('Overlay video not found');
      return;
    }

    try {
      const stat = fs.statSync(resolvedPath);
      const fileSize = stat.size;
      const range = req.headers.range;

      if (range) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        if (start >= fileSize || end >= fileSize) {
          res.status(416).set('Content-Range', `bytes */${fileSize}`).end();
          return;
        }
        const chunksize = end - start + 1;
        const fileStream = fs.createReadStream(resolvedPath, { start, end });
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunksize,
          'Content-Type': 'video/mp4',
        });
        fileStream.pipe(res);
      } else {
        res.writeHead(200, {
          'Content-Length': fileSize,
          'Content-Type': 'video/mp4',
          'Accept-Ranges': 'bytes',
        });
        fs.createReadStream(resolvedPath).pipe(res);
      }
    } catch (err: any) {
      console.warn('Overlay video streaming error:', err);
      if (!res.writableEnded) {
        res.statusCode = 500;
        res.end('Video stream error');
      }
    }
  });

  // AI Kinetic Typography Director Blueprint Endpoint (Gemini LLM)
  app.post('/api/ai-caption-plan', async (req, res) => {
    try {
      if (!(await checkAccessPass(req, res, '6_months'))) return;
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = JSON.parse(Buffer.concat(chunks).toString('utf-8') || '{}');

      const words = Array.isArray(body.words) ? body.words : [];
      const aspectRatio: '9:16' | '16:9' | '1:1' | '4:5' =
        body.aspectRatio === '16:9' || body.aspectRatio === '1:1' || body.aspectRatio === '4:5'
          ? body.aspectRatio
          : '9:16';
      const format: 'small' | 'medium' | 'large' =
        body.format === 'medium' || body.format === 'large' ? body.format : 'small';
      const popMode: 'auto' | 'single_line' | '1' | '2' | '3' =
        body.popMode === 'single_line' ||
        body.popMode === '1' ||
        body.popMode === '2' ||
        body.popMode === '3'
          ? body.popMode
          : 'auto';
      const duration = typeof body.duration === 'number' && body.duration > 0 ? body.duration : undefined;

      if (words.length === 0) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: 'No transcript words found to analyze.' }));
        return;
      }

      const plan = await generateAiCaptionPlan({
        words,
        aspectRatio,
        duration,
        format,
        popMode,
        userKey: typeof body.userKey === 'string' ? body.userKey : undefined,
        overlays: Array.isArray(body.overlays) ? body.overlays : undefined,
      });
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, plan }));
    } catch (err: any) {
      console.error('AI caption plan error:', err);
      const msg = err instanceof Error ? err.message : String(err);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: false, error: msg }));
    }
  });

  // AI Motion Graphics Explainer Blueprint Endpoint (6 Months VIP Exclusive, $0 surcharge)
  app.post('/api/motion-explainer-plan', async (req, res) => {
    try {
      if (!(await checkAccessPass(req, res, '6_months'))) return;
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = JSON.parse(Buffer.concat(chunks).toString('utf-8') || '{}');

      const words = Array.isArray(body.words) ? body.words : [];
      const aspectRatio: '9:16' | '16:9' | '1:1' | '4:5' =
        body.aspectRatio === '16:9' || body.aspectRatio === '1:1' || body.aspectRatio === '4:5'
          ? body.aspectRatio
          : '9:16';
      const duration = typeof body.duration === 'number' && body.duration > 0 ? body.duration : undefined;

      if (words.length === 0) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: 'No transcript words found to analyze.' }));
        return;
      }

      const plan = await generateMotionExplainerPlan({
        words,
        aspectRatio,
        duration,
        userKey: typeof body.userKey === 'string' ? body.userKey : undefined,
        userKey2: typeof body.userKey2 === 'string' ? body.userKey2 : undefined,
        box: typeof body.box === 'object' && body.box !== null ? body.box : undefined,
        isRegenerate: Boolean(body.isRegenerate),
        variationSeed:
          typeof body.variationSeed === 'number' && Number.isFinite(body.variationSeed)
            ? body.variationSeed
            : undefined,
        previousPlan:
          typeof body.previousPlan === 'object' && body.previousPlan !== null
            ? body.previousPlan
            : undefined,
        directorConfig:
          typeof body.directorConfig === 'object' && body.directorConfig !== null
            ? {
                ...body.directorConfig,
                ...(body.isAudioSource ? { audioOnly: true } : {}),
              }
            : body.isAudioSource
            ? { audioOnly: true }
            : undefined,
        useGreenScreen: Boolean(body.useGreenScreen),
        preservedSlotHints: Array.isArray(body.preservedSlotHints)
          ? body.preservedSlotHints.slice(0, 15)
          : undefined,
      });
      const {
        modelUsed: _omittedModel,
        generationSource: _omittedSource,
        billing,
        ...publicPlan
      } = plan;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, plan: publicPlan, billing }));
    } catch (err: any) {
      console.error('Motion explainer plan error:', err);
      const msg = err instanceof Error ? err.message : String(err);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: false, error: msg }));
    }
  });

  // AI Motion Graphics Icon & Image Generator via Fal.ai OpenAI GPT-Image-1-Mini (quality: low)
  const getActiveFalKeyForExplainer = () =>
    (
      process.env.CLEAN_BEFORE_KEY ||
      process.env.FAL_KEY ||
      process.env.FAL_API_KEY ||
      process.env.FALAI_API_KEY ||
      process.env.FAL_AI_KEY ||
      process.env.fal_key ||
      process.env.AI_STUDIO_SECRET_FAL_KEY ||
      ''
    ).trim();

  const isTrustedFalImageUrl = (rawUrl: string): boolean => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      if (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '0.0.0.0' ||
        host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        host.startsWith('169.254.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host)
      ) {
        return false;
      }
      return (
        host === 'fal.media' ||
        host.endsWith('.fal.media') ||
        host === 'fal.ai' ||
        host.endsWith('.fal.ai') ||
        host === 'storage.googleapis.com'
      );
    } catch {
      return false;
    }
  };

  app.post('/api/generate-explainer-asset', async (req, res) => {
    try {
      if (!(await checkAccessPass(req, res, '6_months'))) return;

      const falKey = getActiveFalKeyForExplainer();
      if (!falKey || falKey.length < 6) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            success: false,
            errorCode: 'FAL_KEY_MISSING',
            error: 'Fal.ai API key is not configured on the server.',
          })
        );
        return;
      }

      const chunks: Buffer[] = [];
      let totalBytes = 0;
      for await (const chunk of req) {
        const buf = Buffer.from(chunk);
        totalBytes += buf.length;
        if (totalBytes > 64 * 1024) {
          res.statusCode = 413;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Prompt payload too large.' }));
          return;
        }
        chunks.push(buf);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf-8') || '{}');

      const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 2600) : '';
      if (!prompt) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: 'Prompt is required.' }));
        return;
      }

      const isLarge = body.isLarge !== false;
      const widthPx = Number(body.widthPx) || 0;
      const heightPx = Number(body.heightPx) || 0;
      const aspectRatio = typeof body.aspectRatio === 'string' ? body.aspectRatio.trim() : '1:1';

      let imageSize: '1024x1024' | '1536x1024' | '1024x1536' = '1024x1024';
      if (widthPx > 0 && heightPx > 0) {
        if (widthPx > heightPx * 1.15) imageSize = '1536x1024';
        else if (heightPx > widthPx * 1.15) imageSize = '1024x1536';
      } else if (aspectRatio === '16:9') {
        imageSize = '1536x1024';
      } else if (aspectRatio === '9:16' || aspectRatio === '4:5') {
        imageSize = '1024x1536';
      }

      const wantsTransparent =
        !isLarge || /100%\s*pure\s*transparent\s*alpha\s*background/i.test(prompt);
      const background: 'transparent' | 'auto' = wantsTransparent ? 'transparent' : 'auto';

      fal.config({ credentials: falKey });

      const result: any = await fal.subscribe('fal-ai/gpt-image-1-mini', {
        input: {
          prompt,
          quality: 'low',
          image_size: imageSize,
          background,
          output_format: 'png',
          num_images: 1,
        },
      });

      const imageUrl: string | undefined =
        result?.data?.images?.[0]?.url || result?.images?.[0]?.url;

      if (!imageUrl || !isTrustedFalImageUrl(imageUrl)) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            success: false,
            error: 'Image generator did not return a valid image URL.',
          })
        );
        return;
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 25000);
      let imgResp: globalThis.Response;
      try {
        imgResp = await fetch(imageUrl, { signal: controller.signal });
      } finally {
        clearTimeout(timeoutId);
      }

      if (!imgResp.ok) {
        throw new Error(`Failed to fetch generated image (${imgResp.status})`);
      }

      const arrayBuf = await imgResp.arrayBuffer();
      if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > 15 * 1024 * 1024) {
        throw new Error('Generated image size out of bounds.');
      }

      const contentType = (imgResp.headers.get('content-type') || 'image/png').split(';')[0].trim();
      const safeMime = contentType === 'image/webp' || contentType === 'image/jpeg' ? contentType : 'image/png';
      const base64 = Buffer.from(arrayBuf).toString('base64');
      const dataUrl = `data:${safeMime};base64,${base64}`;

      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          success: true,
          dataUrl,
          model: 'fal-ai/gpt-image-1-mini',
          quality: 'low',
          imageSize,
          background,
        })
      );
    } catch (err: any) {
      console.error('Generate explainer asset error:', err);
      const msg = err instanceof Error ? err.message : String(err);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: false, error: msg || 'Image generation failed.' }));
    }
  });

  interface RenderJobEntry {
    jobId: string;
    status: 'processing' | 'waiting' | 'queued' | 'rendering' | 'completed' | 'failed';
    progress: number;
    stage: string;
    stageMessage: string;
    queuePosition: number;
    uid: string;
    createdAt: number;
    updatedAt: number;
    result?: {
      success: true;
      videoId: string;
      filename: string;
      downloadUrl: string;
      previewUrl: string;
      metadata: any;
    };
    errorCode?: string;
    error?: string;
  }

  class StrictSingleRenderQueue {
    private queue: string[] = [];
    private activeJobId: string | null = null;
    private jobMap = new Map<string, RenderJobEntry>();
    private runners = new Map<string, () => Promise<void>>();

    public registerJob(entry: RenderJobEntry) {
      this.jobMap.set(entry.jobId, entry);
    }

    public getJob(jobId: string): RenderJobEntry | undefined {
      return this.jobMap.get(jobId);
    }

    public updateJob(jobId: string, patch: Partial<RenderJobEntry>) {
      const prev = this.jobMap.get(jobId);
      if (!prev) return;
      const updated: RenderJobEntry = { ...prev, ...patch, updatedAt: Date.now() };

      if (!patch.stageMessage) {
        if (updated.status === 'completed') {
          updated.stageMessage = 'Video rendering completed successfully!';
        } else if (updated.status === 'failed') {
          updated.stageMessage = updated.error || 'Video rendering failed.';
        } else if (updated.status === 'queued') {
          updated.stageMessage = updated.queuePosition === 1
            ? 'In Queue: Position #1 (Next in line)...'
            : `In Queue: Position #${updated.queuePosition} (Waiting for active render)...`;
        } else if (updated.status === 'waiting') {
          updated.stageMessage = 'Waiting for queue slot...';
        } else if (updated.status === 'rendering') {
          const pct = Math.round(updated.progress || 0);
          if (updated.stage === 'preparing_media') {
            updated.stageMessage = 'Preparing audio & motion graphics...';
          } else if (updated.stage === 'finalizing') {
            updated.stageMessage = 'Finalizing and encoding high-quality MP4...';
          } else {
            updated.stageMessage = `Rendering video (${pct}%)...`;
          }
        }
      }

      this.jobMap.set(jobId, updated);
    }

    public enqueueAsync(jobId: string, runner: () => Promise<void>) {
      this.runners.set(jobId, runner);

      if (!this.activeJobId && this.queue.length === 0) {
        this.activeJobId = jobId;
        this.updateJob(jobId, {
          status: 'rendering',
          stage: 'rendering',
          stageMessage: 'Rendering video...',
          queuePosition: 0,
          progress: Math.max(25, this.jobMap.get(jobId)?.progress || 25),
        });
        void this.executeJob(jobId, runner);
      } else {
        this.queue.push(jobId);
        this.refreshQueuePositions();
      }
    }

    public async enqueueSync(jobId: string, runner: () => Promise<void>): Promise<void> {
      return new Promise<void>((resolve, reject) => {
        const wrappedRunner = async () => {
          try {
            await runner();
            resolve();
          } catch (err) {
            reject(err);
          }
        };

        this.enqueueAsync(jobId, wrappedRunner);
      });
    }

    private refreshQueuePositions() {
      for (let i = 0; i < this.queue.length; i++) {
        const qId = this.queue[i];
        const pos = i + 1;
        const entry = this.jobMap.get(qId);
        if (entry && entry.status !== 'completed' && entry.status !== 'failed' && entry.status !== 'rendering') {
          const msg = pos === 1
            ? 'In Queue: Position #1 (Next in line)...'
            : `In Queue: Position #${pos} (Waiting for previous render)...`;
          this.jobMap.set(qId, {
            ...entry,
            status: 'queued',
            stage: 'queued',
            queuePosition: pos,
            stageMessage: msg,
            progress: Math.max(entry.progress, Math.min(26, 20 - (pos - 1) * 2)),
            updatedAt: Date.now(),
          });
        }
      }
    }

    private async executeJob(jobId: string, runner: () => Promise<void>) {
      try {
        await runner();
      } catch (err: any) {
        console.error(`[RenderQueue] Error executing job ${jobId}:`, err);
        const entry = this.jobMap.get(jobId);
        if (entry && entry.status !== 'completed' && entry.status !== 'failed') {
          this.updateJob(jobId, {
            status: 'failed',
            stage: 'failed',
            error: err instanceof Error ? err.message : String(err),
            errorCode: 'AC_FFMPEG_RENDER_FAILED',
          });
        }
      } finally {
        this.runners.delete(jobId);
        this.activeJobId = null;
        this.refreshQueuePositions();

        if (this.queue.length > 0) {
          const nextJobId = this.queue.shift()!;
          const nextRunner = this.runners.get(nextJobId);
          if (nextRunner) {
            this.activeJobId = nextJobId;
            this.refreshQueuePositions();
            this.updateJob(nextJobId, {
              status: 'rendering',
              stage: 'rendering',
              stageMessage: 'Rendering video...',
              queuePosition: 0,
              progress: 28,
            });
            void this.executeJob(nextJobId, nextRunner);
          } else {
            this.refreshQueuePositions();
          }
        }
      }
    }

    public pruneOldJobs() {
      if (this.jobMap.size <= 50) return;
      const cutoff = Date.now() - 60 * 60 * 1000;
      for (const [k, v] of this.jobMap.entries()) {
        if (v.updatedAt < cutoff && this.activeJobId !== k && !this.queue.includes(k)) {
          this.jobMap.delete(k);
          this.runners.delete(k);
        }
      }
    }
  }

  const singleRenderQueue = new StrictSingleRenderQueue();
  const updateRenderJob = (jobId: string, patch: Partial<RenderJobEntry>) => {
    if (!jobId) return;
    singleRenderQueue.updateJob(jobId, patch);
  };
  const pruneOldRenderJobs = () => {
    singleRenderQueue.pruneOldJobs();
  };

  app.all('/api/render-status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (req.method !== 'GET') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: false, error: 'Method not allowed' }));
      return;
    }

    const accessPass = await checkAccessPass(req, res, 'free_caption');
    if (!accessPass) return;

    const urlObj = new URL(req.url || '', 'http://localhost');
    const jobId = (urlObj.searchParams.get('jobId') || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const job = singleRenderQueue.getJob(jobId);

    if (!job || (job.uid && accessPass.uid && job.uid !== accessPass.uid && accessPass.uid !== 'dev')) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: false, errorCode: 'AC_RENDER_JOB_NOT_FOUND', error: 'Render job not found or expired.' }));
      return;
    }

    res.setHeader('Content-Type', 'application/json');
    if (job.status === 'completed' && job.result) {
      res.end(JSON.stringify({
        ...job.result,
        status: 'completed',
        progress: 100,
        stage: 'completed',
        stageMessage: 'Video rendering completed successfully!',
        queuePosition: 0,
      }));
      return;
    }
    if (job.status === 'failed') {
      res.end(JSON.stringify({
        success: false,
        status: 'failed',
        progress: job.progress,
        stage: 'failed',
        stageMessage: job.stageMessage || job.error || 'Video rendering failed on server.',
        queuePosition: 0,
        errorCode: job.errorCode || 'AC_FFMPEG_RENDER_FAILED',
        error: job.error || 'Video rendering failed on server.',
      }));
      return;
    }
    res.end(JSON.stringify({
      success: true,
      status: job.status,
      progress: job.progress,
      stage: job.stage,
      stageMessage: job.stageMessage || (job.status === 'queued' ? `In Queue: Position #${job.queuePosition}` : 'Rendering video...'),
      queuePosition: job.queuePosition || 0,
    }));
  });

  // Server-Side Subtitle Renderer
  app.all('/api/render-subtitles', async (req, res) => {
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    const accessPass = await checkAccessPass(req, res, 'free_caption');
    if (!accessPass) return;

    const renderId = Date.now() + '_' + crypto.randomBytes(6).toString('hex');
    const assPath = path.join(os.tmpdir(), `sub_${renderId}.ass`);
    const outputPath = path.join(os.tmpdir(), `rendered_${renderId}.mp4`);
    const tempOverlayPaths: string[] = [];
    const tempBgPaths: string[] = [];
    let tempUploadPath = '';
    let responseSent = false;

    try {
      const contentType = req.headers['content-type'] || '';
      let words: any[] = [];
      let style: any = {};
      let rawOverlays: any[] = [];
      let rawBgClips: any[] = [];
      let reqAspectRatio = '';
      let reqResolution = '';
      let inputPath = '';
      let wantsAsync = false;

      if (contentType.includes('application/json')) {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        let body: any = {};
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf-8') || '{}');
        } catch {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Invalid JSON request body.' }));
          return;
        }

        if (typeof body.renderPayloadR2Key === 'string' && body.renderPayloadR2Key.trim()) {
          if (!isR2Configured()) {
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Cloud storage is not configured.' }));
            return;
          }
          const validKey = validateOwnedR2Key(body.renderPayloadR2Key, accessPass.uid);
          if (!validKey) {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Invalid or unauthorized render payload key.' }));
            return;
          }
          try {
            const r2Buf = await downloadR2ObjectToBuffer(validKey, MAX_R2_VIDEO_BYTES);
            body = JSON.parse(r2Buf.toString('utf-8') || '{}');
          } finally {
            await deleteR2Object(validKey);
          }
        }

        words = body.words || [];
        style = body.style || {};
        rawOverlays = Array.isArray(body.overlays) ? body.overlays : [];
        rawBgClips = Array.isArray(body.greenScreenBgClips) ? body.greenScreenBgClips : [];
        reqAspectRatio = body.aspectRatio || '';
        reqResolution = body.resolution || style?.resolution || '';
        wantsAsync = Boolean(body.asyncMode);
        const cleanId = String(body.videoId || '').replace(/[^a-zA-Z0-9_-]/g, '');
        inputPath = path.join(os.tmpdir(), `video_${cleanId}.mp4`);
        if (!fs.existsSync(inputPath)) {
          inputPath = path.join(os.tmpdir(), `${cleanId}.mp4`);
        }
      } else {
        tempUploadPath = path.join(os.tmpdir(), `u_in_${renderId}.mp4`);
        inputPath = tempUploadPath;
        const bb = busboy({ headers: req.headers });

        await new Promise<void>((resolve, reject) => {
          let pendingWrites = 0;
          let bbClosed = false;
          const maybeDone = () => {
            if (bbClosed && pendingWrites === 0) resolve();
          };
          bb.on('file', (name, file) => {
            if (name === 'video') {
              pendingWrites++;
              const ws = fs.createWriteStream(tempUploadPath);
              file.pipe(ws);
              file.on('error', reject);
              ws.on('finish', () => {
                pendingWrites--;
                maybeDone();
              });
              ws.on('error', reject);
            } else {
              file.resume();
            }
          });
          bb.on('field', (name, val) => {
            if (name === 'words') try { words = JSON.parse(val); } catch {}
            if (name === 'style') try { style = JSON.parse(val); } catch {}
            if (name === 'overlays') try { const parsed = JSON.parse(val); if (Array.isArray(parsed)) rawOverlays = parsed; } catch {}
            if (name === 'greenScreenBgClips') try { const parsed = JSON.parse(val); if (Array.isArray(parsed)) rawBgClips = parsed; } catch {}
            if (name === 'aspectRatio') reqAspectRatio = val;
            if (name === 'resolution') reqResolution = val;
            if (name === 'asyncMode') wantsAsync = val === 'true' || val === '1';
            if (name === 'videoId') {
              const cleanId = String(val).replace(/[^a-zA-Z0-9_-]/g, '');
              const existing = path.join(os.tmpdir(), `video_${cleanId}.mp4`);
              if (fs.existsSync(existing)) inputPath = existing;
            }
          });
          bb.on('close', () => {
            bbClosed = true;
            maybeDone();
          });
          bb.on('error', reject);
          req.on('error', reject);
          req.pipe(bb);
        });
      }

      const renderResNorm = String(reqResolution || style?.resolution || '1080p').toLowerCase();
      const isMotionExplainerSelected =
        style?.animationMode === 'motion_explainer' && !Boolean(style?.noCaptions);
      if (isMotionExplainerSelected) {
        rawOverlays = [];
      }
      const isGsStyleSelected =
        (style?.animationMode === 'green_screen' || Boolean(style?.useGreenScreen)) &&
        !Boolean(style?.noCaptions);
      const activeRawBgClips = isGsStyleSelected ? rawBgClips : [];
      const hasFgVideoOverlay =
        Array.isArray(rawOverlays) && rawOverlays.some((ov: any) => ov?.mediaType === 'video');
      const hasImageOverlay =
        (Array.isArray(rawOverlays) &&
          rawOverlays.some((ov: any) => ov && ov.mediaType !== 'video')) ||
        (Array.isArray(activeRawBgClips) && activeRawBgClips.length > 0);
      const requiredTierRank =
        style?.animationMode === 'ai_animated' ||
        style?.animationMode === 'motion_explainer' ||
        Boolean(style?.autoDynamicZoom)
          ? 3
          : style?.animationMode === 'ring' ||
            style?.animationMode === 'note' ||
            style?.animationMode === 'ecommerce' ||
            style?.animationMode === 'podcast' ||
            Boolean(style?.useSoundEffects) ||
            Boolean(style?.autoEmojiPop) ||
            hasFgVideoOverlay
          ? 2
          : renderResNorm === '1080p' ||
            style?.animationMode === 'top_headline' ||
            Boolean(style?.highlighterMarker) ||
            Boolean(style?.autoMixEnglish) ||
            Boolean(style?.noCaptions) ||
            hasImageOverlay
          ? 1
          : 0;
      const callerTierRank =
        typeof accessPass.tierRank === 'number'
          ? accessPass.tierRank
          : accessPass.viaFreeTier
          ? 0
          : 1;

      if (callerTierRank < requiredTierRank) {
        if (tempUploadPath) try { if (fs.existsSync(tempUploadPath)) fs.unlinkSync(tempUploadPath); } catch {}
        const reqLabel =
          requiredTierRank >= 3
            ? '6 Months VIP Access Pass'
            : requiredTierRank === 2
            ? '3 Months Access Pass'
            : '1 Month Access Pass';
        res.statusCode = 403;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            success: false,
            errorCode: callerTierRank === 0 ? 'ACCESS_PASS_REQUIRED' : 'ACCESS_PASS_UPGRADE_REQUIRED',
            error: `Your selected style, overlay, or 1080p export requires the ${reqLabel}.`,
          })
        );
        return;
      }

      if (!inputPath || !fs.existsSync(inputPath) || fs.statSync(inputPath).size === 0) {
        console.warn(`[Render] Missing server source file for renderId=${renderId}: ${inputPath || '(empty)'}`);
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          success: false,
          errorCode: 'AC_RENDER_SOURCE_MISSING',
          error: 'Video source file not found on server. Please upload the video again.',
        }));
        return;
      }

      // Refresh retention timer while user is actively rendering with this source file
      if (!tempUploadPath) {
        scheduleFileCleanup(inputPath, 90 * 60 * 1000);
      }

      const asyncJobId = wantsAsync ? `rnd_${renderId}` : '';
      if (asyncJobId) {
        pruneOldRenderJobs();
        singleRenderQueue.registerJob({
          jobId: asyncJobId,
          status: 'processing',
          stage: 'processing',
          stageMessage: 'Processing video & preparing assets...',
          progress: 15,
          queuePosition: 0,
          uid: accessPass.uid || '',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
        responseSent = true;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            success: true,
            async: true,
            jobId: asyncJobId,
            status: 'processing',
            stage: 'processing',
            stageMessage: 'Processing video & preparing assets...',
            queuePosition: 0,
            progress: 15,
          })
        );
      }

      const executeRenderPipeline = async () => {
        try {
          if (asyncJobId) {
            updateRenderJob(asyncJobId, { progress: 22, stage: 'preparing_media' });
          }

      // Prepare up to 12 images and 8 videos independently for foreground overlays and for green screen BG clips
      type OverlayAnimType = 'none' | 'fade' | 'zoom' | 'slide_up' | 'slide_down' | 'slide_left' | 'slide_right';
      const VALID_ANIMS = new Set<OverlayAnimType>(['none', 'fade', 'zoom', 'slide_up', 'slide_down', 'slide_left', 'slide_right']);

      interface PreparedOverlay {
        kind: 'image' | 'video';
        filePath: string;
        size: 'medium' | 'large' | 'fullscreen';
        position: 'top' | 'center' | 'bottom';
        animation: OverlayAnimType;
        start: number;
        end: number;
        width: number;
        height: number;
        clipDuration?: number;
        customX?: number;
        customY?: number;
        customScale?: number;
        removeGreenScreen?: boolean;
        greenKeyHex?: string;
        greenScreenSensitivity?: number;
      }

      const detectOverlayVideoGreenKeyHex = async (
        srcVideo: string,
        clipDur: number
      ): Promise<string | null> => {
        try {
          const ssSec = clipDur > 0.35 ? Math.min(0.25, clipDur * 0.2).toFixed(2) : '0';
          const { stdout } = await execFileAsync(
            'ffmpeg',
            [
              '-y',
              '-nostats',
              '-loglevel',
              'error',
              '-ss',
              ssSec,
              '-i',
              srcVideo,
              '-frames:v',
              '1',
              '-vf',
              'scale=16:16',
              '-f',
              'rawvideo',
              '-pix_fmt',
              'rgb24',
              '-',
            ],
            { encoding: 'buffer' as any, timeout: 10000, maxBuffer: 1024 * 1024 }
          );
          const buf = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout || '');
          if (buf.length < 16 * 16 * 3) return null;

          // First inspect the 4 corners of the 16x16 frame
          const cornerOffsets = [0, 15, 15 * 16, 15 * 16 + 15];
          let cSumR = 0;
          let cSumG = 0;
          let cSumB = 0;
          let cCount = 0;
          for (const pxIdx of cornerOffsets) {
            const o = pxIdx * 3;
            const r = buf[o];
            const g = buf[o + 1];
            const b = buf[o + 2];
            if (g > r + 20 && g > b + 18 && g > 65) {
              cSumR += r;
              cSumG += g;
              cSumB += b;
              cCount++;
            }
          }
          if (cCount > 0) {
            const r = Math.round(cSumR / cCount);
            const g = Math.round(cSumG / cCount);
            const b = Math.round(cSumB / cCount);
            return (
              r.toString(16).padStart(2, '0') +
              g.toString(16).padStart(2, '0') +
              b.toString(16).padStart(2, '0')
            ).toUpperCase();
          }

          // Fallback: scan all 256 pixels for bright chroma-green regions
          let gSumR = 0;
          let gSumG = 0;
          let gSumB = 0;
          let gCount = 0;
          for (let px = 0; px < 256; px++) {
            const o = px * 3;
            const r = buf[o];
            const g = buf[o + 1];
            const b = buf[o + 2];
            if (g > r + 35 && g > b + 35 && g > 85) {
              gSumR += r;
              gSumG += g;
              gSumB += b;
              gCount++;
            }
          }
          if (gCount >= 6) {
            const r = Math.round(gSumR / gCount);
            const g = Math.round(gSumG / gCount);
            const b = Math.round(gSumB / gCount);
            return (
              r.toString(16).padStart(2, '0') +
              g.toString(16).padStart(2, '0') +
              b.toString(16).padStart(2, '0')
            ).toUpperCase();
          }
        } catch (err) {
          console.warn('[OverlayGreenScreen] Corner sample failed, skipping key:', err);
        }
        return null;
      };

      const prepareOverlayList = async (
        sourceList: any[],
        options: { forceFullscreen?: boolean; tempPaths: string[]; filePrefix: string }
      ): Promise<PreparedOverlay[]> => {
        const result: PreparedOverlay[] = [];
        let imageCount = 0;
        let videoCount = 0;
        for (let i = 0; i < sourceList.length; i++) {
          const ov = sourceList[i];
          if (!ov) continue;

          const start = Math.max(0, Number(ov.start) || 0);
          const end = Math.max(start + 0.12, Number(ov.end) || start + 0.5);
          const size: 'medium' | 'large' | 'fullscreen' = options.forceFullscreen
            ? 'fullscreen'
            : ov.size === 'large' || ov.size === 'fullscreen'
            ? ov.size
            : 'medium';
          const position: 'top' | 'center' | 'bottom' = options.forceFullscreen
            ? 'center'
            : ov.position === 'top' || ov.position === 'bottom'
            ? ov.position
            : 'center';
          const animation: OverlayAnimType = VALID_ANIMS.has(ov.animation) ? ov.animation : 'none';

          if (ov.mediaType === 'video') {
            if (videoCount >= 8) continue;
            const cleanOvVidId = String(ov.overlayVideoId || '').replace(/[^a-zA-Z0-9_-]/g, '');
            if (!cleanOvVidId) continue;
            const ovVidPath = path.join(os.tmpdir(), `ovvid_${cleanOvVidId}.mp4`);
            if (!fs.existsSync(ovVidPath) || fs.statSync(ovVidPath).size === 0) continue;

            let clipDuration = Math.min(3, Math.max(0.1, Number(ov.duration) || 3));
            try {
              const ovProbe = await execFileAsync('ffprobe', [
                '-v', 'error', '-show_streams', '-show_format', '-of', 'json', ovVidPath,
              ]);
              const parsedOv = JSON.parse(ovProbe.stdout || '{}');
              const ovV = (parsedOv.streams || []).find((s: any) => s.codec_type === 'video');
              const probedDur = parseFloat(ovV?.duration || parsedOv.format?.duration || '0');
              if (!isNaN(probedDur) && probedDur > 0.05) {
                clipDuration = probedDur;
              }
            } catch {}

            const customX = typeof ov.customX === 'number' && Number.isFinite(ov.customX) ? ov.customX : undefined;
            const customY = typeof ov.customY === 'number' && Number.isFinite(ov.customY) ? ov.customY : undefined;
            const customScale = typeof ov.customScale === 'number' && Number.isFinite(ov.customScale) ? ov.customScale : undefined;
            const wantsGreenKey = Boolean(ov.removeGreenScreen);
            const greenSimVal = Math.max(
              0.02,
              Math.min(0.45, Number(ov.greenScreenSensitivity ?? 0.08))
            );
            const detectedGreenHex = wantsGreenKey
              ? await detectOverlayVideoGreenKeyHex(ovVidPath, clipDuration)
              : null;

            result.push({
              kind: 'video',
              filePath: ovVidPath,
              size,
              position,
              animation,
              start,
              end,
              width: Math.max(16, Number(ov.width) || 480),
              height: Math.max(16, Number(ov.height) || 480),
              clipDuration,
              customX,
              customY,
              customScale,
              removeGreenScreen: Boolean(wantsGreenKey && detectedGreenHex),
              greenKeyHex: detectedGreenHex || undefined,
              greenScreenSensitivity: greenSimVal,
            });
            videoCount++;
          } else {
            if (imageCount >= 12) continue;
            if (typeof ov.dataUrl !== 'string') continue;
            const match = ov.dataUrl.match(/^data:image\/(webp|png|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/i);
            if (!match) continue;
            const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
            const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
            if (buf.length === 0) continue;

            const ovPath = path.join(os.tmpdir(), `${options.filePrefix}_${renderId}_${i}.${ext}`);
            fs.writeFileSync(ovPath, buf);
            options.tempPaths.push(ovPath);

            // Validate & normalize image overlays (converts WebP/non-standard images to single-frame lossless PNG
            // and skips corrupted/un-decodable files so FFmpeg -loop 1 never hits decoder spam or maxBuffer crash)
            let usableOvPath = ovPath;
            try {
              if (ext === 'webp') {
                const cleanPngPath = path.join(os.tmpdir(), `${options.filePrefix}_${renderId}_${i}_clean.png`);
                await execFileAsync('ffmpeg', [
                  '-y', '-nostats', '-loglevel', 'error', '-i', ovPath, '-frames:v', '1', '-c:v', 'png', cleanPngPath,
                ], { timeout: 15000, maxBuffer: 8 * 1024 * 1024 });
                if (fs.existsSync(cleanPngPath) && fs.statSync(cleanPngPath).size > 0) {
                  options.tempPaths.push(cleanPngPath);
                  usableOvPath = cleanPngPath;
                } else {
                  continue;
                }
              } else {
                await execFileAsync('ffmpeg', [
                  '-y', '-nostats', '-loglevel', 'error', '-i', ovPath, '-frames:v', '1', '-f', 'null', '-',
                ], { timeout: 15000, maxBuffer: 8 * 1024 * 1024 });
              }
            } catch (imgCheckErr) {
              console.warn(`[Render] Skipping invalid/corrupted ${options.filePrefix} image #${i}:`, imgCheckErr);
              continue;
            }

            const customX = typeof ov.customX === 'number' && Number.isFinite(ov.customX) ? ov.customX : undefined;
            const customY = typeof ov.customY === 'number' && Number.isFinite(ov.customY) ? ov.customY : undefined;
            const customScale = typeof ov.customScale === 'number' && Number.isFinite(ov.customScale) ? ov.customScale : undefined;

            result.push({
              kind: 'image',
              filePath: usableOvPath,
              size,
              position,
              animation,
              start,
              end,
              width: Math.max(16, Number(ov.width) || 720),
              height: Math.max(16, Number(ov.height) || 720),
              customX,
              customY,
              customScale,
            });
            imageCount++;
          }
        }
        return result;
      };

      const preparedOverlays = await prepareOverlayList(rawOverlays, {
        forceFullscreen: false,
        tempPaths: tempOverlayPaths,
        filePrefix: 'ov',
      });
      const preparedBgClips = (
        await prepareOverlayList(activeRawBgClips, {
          forceFullscreen: true,
          tempPaths: tempBgPaths,
          filePrefix: 'gsbg',
        })
      ).sort((a, b) => a.start - b.start);

      // Enforce strictly non-overlapping boundaries between background clips so adjacent BG images & BG videos never collide at frame handoffs
      for (let i = 1; i < preparedBgClips.length; i++) {
        const prev = preparedBgClips[i - 1];
        const curr = preparedBgClips[i];
        if (prev.end >= curr.start) {
          const safeBoundary = Math.max(prev.start + 0.12, curr.start);
          prev.end = Number(Math.max(prev.start + 0.1, safeBoundary - 0.03).toFixed(2));
          if (curr.start < prev.end + 0.03) {
            curr.start = Number((prev.end + 0.03).toFixed(2));
          }
          if (curr.end <= curr.start) {
            curr.end = Number((curr.start + 0.12).toFixed(2));
          }
        }
      }

      let w = 1080, h = 1920, videoDuration = 0, hasSourceAudio = false;
      try {
        const probe = await execFileAsync('ffprobe', [
          '-v', 'error', '-show_streams', '-show_format', '-of', 'json', inputPath
        ]);
        const parsedProbe = JSON.parse(probe.stdout || '{}');
        const vStream = (parsedProbe.streams || []).find((s: any) => s.codec_type === 'video');
        const aStream = (parsedProbe.streams || []).find((s: any) => s.codec_type === 'audio');
        if (aStream) hasSourceAudio = true;
        if (vStream?.width && vStream?.height) {
          w = vStream.width;
          h = vStream.height;
          const rawRot = Number(
            vStream.tags?.rotate ??
            vStream.side_data_list?.find((sd: any) => sd.rotation !== undefined)?.rotation ??
            0
          );
          if (Math.abs(rawRot) === 90 || Math.abs(rawRot) === 270) {
            [w, h] = [h, w];
          }
        }
        const parsedDur = parseFloat(vStream?.duration || parsedProbe.format?.duration || '0');
        if (!isNaN(parsedDur) && parsedDur > 0) videoDuration = parsedDur;
      } catch {}

      if (!videoDuration || videoDuration <= 0) {
        const lastWordEnd = words.length > 0 ? Number(words[words.length - 1].end) || 0 : 0;
        const lastOvEnd = Math.max(
          0,
          ...rawOverlays.map((o: any) => Number(o.end) || 0),
          ...activeRawBgClips.map((o: any) => Number(o.end) || 0)
        );
        videoDuration = Math.max(lastWordEnd, lastOvEnd, 10);
      }

      const requestedAspect =
        reqAspectRatio || inferAspectRatioFromDimensions(w, h);
      const requestedRes = String(reqResolution || style?.resolution || '1080p').toLowerCase();
      const is720p = requestedRes === '720p' || requestedRes === '720';
      const shortPx = is720p ? 720 : 1080;
      const longPx = is720p ? 1280 : 1920;

      let tw = shortPx, th = longPx;
      let scaleFilter = '';

      if (requestedAspect === '16:9') {
        tw = longPx;
        th = shortPx;
        scaleFilter = `scale=${tw}:${th}:force_original_aspect_ratio=decrease:flags=lanczos+accurate_rnd+full_chroma_int:out_color_matrix=bt709:out_range=tv,pad=${tw}:${th}:(ow-iw)/2:(oh-ih)/2`;
      } else if (requestedAspect === '1:1') {
        tw = shortPx;
        th = shortPx;
        scaleFilter = `scale=${tw}:${th}:force_original_aspect_ratio=decrease:flags=lanczos+accurate_rnd+full_chroma_int:out_color_matrix=bt709:out_range=tv,pad=${tw}:${th}:(ow-iw)/2:(oh-ih)/2`;
      } else if (requestedAspect === '4:5') {
        tw = shortPx;
        th = is720p ? 900 : 1350;
        scaleFilter = `scale=${tw}:${th}:force_original_aspect_ratio=decrease:flags=lanczos+accurate_rnd+full_chroma_int:out_color_matrix=bt709:out_range=tv,pad=${tw}:${th}:(ow-iw)/2:(oh-ih)/2`;
      } else {
        tw = shortPx;
        th = longPx;
        scaleFilter = `scale=${tw}:${th}:force_original_aspect_ratio=decrease:flags=lanczos+accurate_rnd+full_chroma_int:out_color_matrix=bt709:out_range=tv,pad=${tw}:${th}:(ow-iw)/2:(oh-ih)/2`;
      }

      const buildOverlayFilterChain = (
        baseLabel: string,
        startInputIdx = 1,
        items: PreparedOverlay[] = preparedOverlays,
        labelPrefix = 'ov'
      ): { parts: string[]; lastLabel: string } => {
        const parts: string[] = [];
        let curLabel = baseLabel;
        items.forEach((ov, idx) => {
          const inputIdx = startInputIdx + idx;
          const box = computeOverlayBox(
            tw,
            th,
            ov.width,
            ov.height,
            ov.size,
            ov.position,
            ov.customX,
            ov.customY,
            ov.customScale
          );
          const ovLabel = `${labelPrefix}_${idx}`;
          const nextLabel = `v_${labelPrefix}_${idx}`;
          const startStr = ov.start.toFixed(2);
          const endStr = ov.end.toFixed(2);
          const span = Math.max(0.12, ov.end - ov.start);
          const animD = Math.min(0.28, span * 0.35);
          const animDStr = animD.toFixed(3);
          const inEndStr = (ov.start + animD).toFixed(3);
          const outStartStr = (ov.end - animD).toFixed(3);
          const fadeD = Math.min(0.16, animD * 0.6);
          const fadeDStr = fadeD.toFixed(3);
          const fadeOutStartStr = (ov.end - fadeD).toFixed(3);

          let ptsPrefix = '';
          const trimDurStr = (span + 0.35).toFixed(3);
          if (ov.kind === 'video') {
            const targetDur = Math.max(0.12, ov.end - ov.start);
            const clipDur = Math.max(0.1, ov.clipDuration || 3);
            if (targetDur < clipDur - 0.01) {
              const ptsScale = Math.max(0.02, targetDur / clipDur);
              ptsPrefix = `setpts=(PTS-STARTPTS)*${ptsScale.toFixed(6)},fps=30,trim=start=0:duration=${trimDurStr},setpts=PTS+(${startStr}/TB),`;
            } else {
              ptsPrefix = `setpts=PTS-STARTPTS,fps=30,trim=start=0:duration=${trimDurStr},setpts=PTS+(${startStr}/TB),`;
            }
          }

          const targetW = box.isCover ? tw : box.w;
          const targetH = box.isCover ? th : box.h;
          const isOpaqueStaticVideo =
            ov.kind === 'video' && ov.animation === 'none' && !ov.removeGreenScreen;
          const sarNorm = `scale='max(2,trunc(iw*sar/2)*2)':'max(2,trunc(ih/2)*2)':flags=lanczos+accurate_rnd+full_chroma_int,setsar=1`;
          const baseScale = box.isCover
            ? isOpaqueStaticVideo
              ? `${sarNorm},scale=${tw}:${th}:force_original_aspect_ratio=increase:flags=lanczos+accurate_rnd+full_chroma_int,crop=${tw}:${th},setsar=1,scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv444p`
              : `${sarNorm},scale=${tw}:${th}:force_original_aspect_ratio=increase:flags=lanczos+accurate_rnd+full_chroma_int,crop=${tw}:${th},setsar=1,format=rgba`
            : isOpaqueStaticVideo
            ? `${sarNorm},scale=${box.w}:${box.h}:flags=lanczos+accurate_rnd+full_chroma_int,setsar=1,scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv444p`
            : `${sarNorm},scale=${box.w}:${box.h}:flags=lanczos+accurate_rnd+full_chroma_int,setsar=1,format=rgba`;
          const ovSimStr = Math.max(
            0.02,
            Math.min(0.45, Number(ov.greenScreenSensitivity ?? 0.08))
          ).toFixed(2);
          const chromaKeyStage =
            ov.kind === 'video' && ov.removeGreenScreen && ov.greenKeyHex
              ? `,format=yuva444p,chromakey=color=0x${ov.greenKeyHex}:similarity=${ovSimStr}:blend=0.08,format=rgba,despill=type=green:mix=0.16:expand=0`
              : '';
          const staticLoopStage =
            ov.kind === 'image' && ov.animation !== 'none'
              ? `,loop=loop=-1:size=1:start=0,fps=30,trim=duration=${trimDurStr},setpts=PTS-STARTPTS+(${startStr}/TB)`
              : '';

          let animFilter = '';
          let posExpr = `${box.x}:${box.y}`;

          if (ov.animation === 'fade') {
            animFilter = `,fade=t=in:st=${startStr}:d=${animDStr}:alpha=1,fade=t=out:st=${outStartStr}:d=${animDStr}:alpha=1`;
          } else if (ov.animation === 'zoom') {
            const zExpr = `if(lt(t,${inEndStr}),0.6+0.4*sin((t-${startStr})/${animDStr}*PI/2),if(gt(t,${outStartStr}),0.6+0.4*sin((${endStr}-t)/${animDStr}*PI/2),1))`;
            animFilter = `,scale=w='max(16,trunc(${targetW}*${zExpr}/2)*2)':h='max(16,trunc(${targetH}*${zExpr}/2)*2)':eval=frame:flags=bicubic+accurate_rnd+full_chroma_int,fade=t=in:st=${startStr}:d=${animDStr}:alpha=1,fade=t=out:st=${outStartStr}:d=${animDStr}:alpha=1`;
            posExpr = `x='${box.x}+(${targetW}-w)/2':y='${box.y}+(${targetH}-h)/2'`;
          } else if (ov.animation === 'slide_left') {
            animFilter = `,fade=t=in:st=${startStr}:d=${fadeDStr}:alpha=1,fade=t=out:st=${fadeOutStartStr}:d=${fadeDStr}:alpha=1`;
            posExpr = `x='${box.x}+if(lt(t,${inEndStr}),(W-${box.x})*pow(1-clip((t-${startStr})/${animDStr},0,1),2),if(gt(t,${outStartStr}),-(${box.x}+w)*pow(clip((t-${outStartStr})/${animDStr},0,1),2),0))':y='${box.y}'`;
          } else if (ov.animation === 'slide_right') {
            animFilter = `,fade=t=in:st=${startStr}:d=${fadeDStr}:alpha=1,fade=t=out:st=${fadeOutStartStr}:d=${fadeDStr}:alpha=1`;
            posExpr = `x='${box.x}+if(lt(t,${inEndStr}),-(${box.x}+w)*pow(1-clip((t-${startStr})/${animDStr},0,1),2),if(gt(t,${outStartStr}),(W-${box.x})*pow(clip((t-${outStartStr})/${animDStr},0,1),2),0))':y='${box.y}'`;
          } else if (ov.animation === 'slide_up') {
            animFilter = `,fade=t=in:st=${startStr}:d=${fadeDStr}:alpha=1,fade=t=out:st=${fadeOutStartStr}:d=${fadeDStr}:alpha=1`;
            posExpr = `x='${box.x}':y='${box.y}+if(lt(t,${inEndStr}),(H-${box.y})*pow(1-clip((t-${startStr})/${animDStr},0,1),2),if(gt(t,${outStartStr}),-(${box.y}+h)*pow(clip((t-${outStartStr})/${animDStr},0,1),2),0))'`;
          } else if (ov.animation === 'slide_down') {
            animFilter = `,fade=t=in:st=${startStr}:d=${fadeDStr}:alpha=1,fade=t=out:st=${fadeOutStartStr}:d=${fadeDStr}:alpha=1`;
            posExpr = `x='${box.x}':y='${box.y}+if(lt(t,${inEndStr}),-(${box.y}+h)*pow(1-clip((t-${startStr})/${animDStr},0,1),2),if(gt(t,${outStartStr}),(H-${box.y})*pow(clip((t-${outStartStr})/${animDStr},0,1),2),0))'`;
          }

          const bt709YuvStage = isOpaqueStaticVideo
            ? ''
            : ',scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuva444p';
          parts.push(`[${inputIdx}:v]${ptsPrefix}${baseScale}${chromaKeyStage}${staticLoopStage}${animFilter}${bt709YuvStage}[${ovLabel}]`);
          const eofMode = ov.kind === 'video' || ov.animation !== 'none' ? 'pass' : 'repeat';
          parts.push(
            `[${curLabel}][${ovLabel}]overlay=${posExpr}:enable='between(t,${startStr},${endStr})':eof_action=${eofMode}:shortest=0:format=yuv444[${nextLabel}]`
          );
          curLabel = nextLabel;
        });
        return { parts, lastLabel: curLabel };
      };

      const isRingMode = style?.animationMode === 'ring' && tw < th;
      const ringRgbaPath = isRingMode
        ? path.join(os.tmpdir(), `ring_${renderId}.rgba`)
        : '';
      const sfxWavPath = path.join(os.tmpdir(), `sfx_${renderId}.wav`);
      const tempExplainerPaths: string[] = [];
      let hasSfx = false;

      try {
        ensureSystemFonts();

        const isAiAnimatedMode = style?.animationMode === 'ai_animated';
        const isMotionExplainerMode = style?.animationMode === 'motion_explainer' && !Boolean(style?.noCaptions);
        const isTopHeadlineMode = style?.animationMode === 'top_headline';
        const isParagraphMode = style?.animationMode === 'paragraph';
        const isNoteMode = style?.animationMode === 'note' && tw < th;
        const isEcommerceMode = style?.animationMode === 'ecommerce';
        const isPodcastMode = style?.animationMode === 'podcast';
        const isText3dMode = style?.animationMode === 'text_3d';
        const noCaptions = Boolean(style?.noCaptions);
        const isAudioOnlyRender =
          Boolean(style?.isAudioSource) || Boolean(style?.motionExplainerDirector?.audioOnly);
        const isGreenScreenMode =
          (style?.animationMode === 'green_screen' || Boolean(style?.useGreenScreen)) &&
          !noCaptions;
        const explainerDirector = {
          ...resolveExplainerDirectorConfig(
            style?.motionExplainerDirector,
            isGreenScreenMode
          ),
          audioOnly: isAudioOnlyRender,
        };
        const useSfx = Boolean(style?.useSoundEffects);
        const useDynamicZoom =
          !isAudioOnlyRender &&
          Boolean(style?.autoDynamicZoom) &&
          !(isMotionExplainerMode && (isGreenScreenMode || (explainerDirector.enabled && explainerDirector.autoCameraShots)));
        const useEmojiPop = Boolean(style?.autoEmojiPop) && !noCaptions;
        const zoomAspectRatio: '9:16' | '16:9' | '1:1' | '4:5' =
          inferAspectRatioFromDimensions(tw, th);

        let zoomFilter = '';
        if (useDynamicZoom) {
          try {
            const zoomSegments = await generateAiZoomPlan({
              words,
              videoDuration,
              overlays: preparedOverlays.map((o) => ({ start: o.start, end: o.end })),
              userKey: typeof style?.userKey === 'string' ? style.userKey : undefined,
            });
            zoomFilter = buildDynamicZoomFilter(zoomSegments, tw, th, zoomAspectRatio);
          } catch (zoomErr) {
            console.warn('[AutoCaption] AI Dynamic Zoom analysis skipped:', zoomErr);
          }
        }
        const zoomStage = zoomFilter ? `,${zoomFilter}` : '';

        // Prepare Twemoji PNG overlays when Auto Emoji Pop (AI) is enabled
        interface PreparedEmoji {
          filePath: string;
          start: number;
          end: number;
        }
        const preparedEmojis: PreparedEmoji[] = [];
        if (useEmojiPop) {
          try {
            const ovIntervals = preparedOverlays.map((o) => ({ start: o.start, end: o.end }));
            const rawEmojiCues =
              Array.isArray(style?.emojiCues) && style.emojiCues.length > 0
                ? style.emojiCues
                : await generateEmojiPopPlan({
                    words,
                    overlays: ovIntervals,
                    userKey: typeof style?.userKey === 'string' ? style.userKey : undefined,
                  });

            for (const cue of (rawEmojiCues || []).slice(0, 12)) {
              const cleanCode = String(cue?.code || '').replace(/[^a-f0-9]/gi, '').toLowerCase();
              if (!cleanCode) continue;
              const pngPath = path.resolve(process.cwd(), 'public', 'emojis', `${cleanCode}.png`);
              if (!fs.existsSync(pngPath)) continue;
              const s = Math.max(0, Number(cue.start) || 0);
              const e = Math.min(videoDuration + 0.1, Math.max(s + 0.5, Number(cue.end) || s + 1.3));
              if (e <= s) continue;
              const overlapsUserOv = ovIntervals.some((ov) => s < ov.end + 0.12 && e > ov.start - 0.12);
              if (overlapsUserOv) continue;
              preparedEmojis.push({ filePath: pngPath, start: s, end: e });
            }
          } catch (emojiErr) {
            console.warn('[AutoCaption] Auto Emoji Pop skipped:', emojiErr);
          }
        }

        const emojiPx = Math.max(48, Math.round((shortPx * 0.105) / 2) * 2);
        const emojiX = Math.round((tw - emojiPx) / 2);
        const emojiY = isRingMode
          ? Math.max(24, Math.round(th * 0.56))
          : style?.position === 'top'
          ? Math.round(th * 0.25)
          : style?.position === 'center'
          ? Math.round(th * 0.34)
          : Math.round(th * (tw > th ? 0.65 : 0.67));

        const buildEmojiOverlayChain = (
          baseLabel: string,
          startInputIdx: number
        ): { parts: string[]; lastLabel: string } => {
          const parts: string[] = [];
          let curLabel = baseLabel;
          preparedEmojis.forEach((em, idx) => {
            const inputIdx = startInputIdx + idx;
            const emLabel = `em_${idx}`;
            const nextLabel = `v_em_${idx}`;
            const s = em.start;
            const e = em.end;
            const span = Math.max(0.25, e - s);
            const popD = Math.min(0.22, span * 0.3);
            const outD = Math.min(0.18, span * 0.25);
            const sStr = s.toFixed(3);
            const eStr = e.toFixed(3);
            const inEndStr = (s + popD).toFixed(3);
            const outStartStr = Math.max(s + popD, e - outD).toFixed(3);
            const zExpr = `if(lt(t,${inEndStr}),0.45+0.68*sin((t-${sStr})/${popD.toFixed(3)}*PI/2),if(gt(t,${outStartStr}),0.6+0.4*sin((${eStr}-t)/${outD.toFixed(3)}*PI/2),1))`;

            const emTrimDur = (span + 0.35).toFixed(3);
            parts.push(
              `[${inputIdx}:v]format=rgba,scale=${emojiPx}:${emojiPx}:flags=lanczos+accurate_rnd+full_chroma_int,loop=loop=-1:size=1:start=0,fps=30,trim=duration=${emTrimDur},setpts=PTS-STARTPTS+(${sStr}/TB),scale=w='max(16,trunc(${emojiPx}*${zExpr}/2)*2)':h='max(16,trunc(${emojiPx}*${zExpr}/2)*2)':eval=frame:flags=bicubic+accurate_rnd+full_chroma_int,fade=t=in:st=${sStr}:d=${(popD * 0.6).toFixed(3)}:alpha=1,fade=t=out:st=${outStartStr}:d=${outD.toFixed(3)}:alpha=1,scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuva444p[${emLabel}]`
            );
            parts.push(
              `[${curLabel}][${emLabel}]overlay=x='${emojiX}+(${emojiPx}-w)/2':y='${emojiY}+(${emojiPx}-h)/2':enable='between(t,${sStr},${eStr})':eof_action=pass:shortest=0:format=yuv444[${nextLabel}]`
            );
            curLabel = nextLabel;
          });
          return { parts, lastLabel: curLabel };
        };

        // Pre-build subtitle script
        let ass = '';
        let aiPlan: any = null;
        let preparedExplainerIcons: PreparedExplainerIconOverlay[] = [];
        let preparedCodedOverlays: PreparedCodedMotionOverlay[] = [];
        const ovIntervals = preparedOverlays.map((o) => ({ start: o.start, end: o.end }));

        let pipMaskPath: string | null = null;
        const explainerDirectorMeta: {
          closeupSegments: Array<{ start: number; end: number; zoom: number }>;
          presenterAnimSegments: Array<{
            start: number;
            end: number;
            anim: MotionExplainerPresenterAnim;
            zoom: number;
          }>;
          pipIntervals: Array<{
            start: number;
            end: number;
            x: number;
            y: number;
            corner: string;
          }>;
          mainPresenterIntervals: Array<{ start: number; end: number }>;
          hasHiddenPresenter: boolean;
          pipSize: { w: number; h: number; r: number };
        } = {
          closeupSegments: [],
          presenterAnimSegments: [],
          pipIntervals: [],
          mainPresenterIntervals: [],
          hasHiddenPresenter: false,
          pipSize: getPipFrameSizeForCanvas(tw, th, isGreenScreenMode),
        };

        if (isMotionExplainerMode) {
          const behindPresenterFlag = Boolean(style?.motionExplainerBehindPresenter);
          if (
            !style?.motionExplainerPlan ||
            !Array.isArray(style.motionExplainerPlan.scenes) ||
            style.motionExplainerPlan.scenes.length === 0
          ) {
            throw new Error(
              'Please click "Generate AI Motion Graphics" after selecting your settings before rendering the video.'
            );
          }
          const explainerPlan = style.motionExplainerPlan;
          const codedRes = await prepareCodedMotionOverlays({
            plan: explainerPlan,
            box: style?.motionExplainerBox,
            videoWidth: tw,
            videoHeight: th,
            videoDuration: videoDuration || 0,
            tempPaths: tempExplainerPaths,
            renderId,
            directorConfig: explainerDirector,
            useGreenScreen: isGreenScreenMode,
            behindPresenter: behindPresenterFlag,
          });
          preparedCodedOverlays = codedRes.overlays;
          ass = generateMotionExplainerAss(
            explainerPlan,
            style?.motionExplainerBox,
            style?.motionExplainerTheme,
            style?.fontFamily || 'Hind Siliguri',
            tw,
            th,
            videoDuration || undefined,
            explainerDirector,
            isGreenScreenMode,
            behindPresenterFlag,
            codedRes.renderedSceneIds,
            noCaptions
          );
          preparedExplainerIcons = await collectMotionExplainerIconOverlays(
            explainerPlan,
            style?.motionExplainerBox,
            tw,
            th,
            videoDuration,
            tempExplainerPaths,
            renderId,
            explainerDirector,
            isGreenScreenMode,
            behindPresenterFlag,
            codedRes.renderedSceneIds
          );

          const maxDur =
            videoDuration && videoDuration > 0.5
              ? videoDuration
              : Math.max(3, ...explainerPlan.scenes.map((s: any) => Number(s.end) || 0));
          const canonical = getCanonicalCanvasSize(inferAspectRatioFromDimensions(tw, th));

          for (const sc of explainerPlan.scenes) {
            const sSec = Math.max(0, Math.min(maxDur - 0.15, Number(sc.start) || 0));
            const eSec = Math.min(maxDur, Math.max(sSec + 0.3, Number(sc.end) || sSec + 2.5));
            const frame = resolveSceneDirectorFrame({
              scene: sc,
              fallbackBox: style?.motionExplainerBox,
              director: explainerDirector,
              useGreenScreen: isGreenScreenMode,
              behindPresenter: behindPresenterFlag,
              canvasW: canonical.w,
              canvasH: canonical.h,
            });

            const isStaticLocked = Boolean(explainerDirector.lockStaticPresenter);
            const rawPresAnim = sc.presenterAnim as MotionExplainerPresenterAnim | undefined;
            let effectivePresAnim: MotionExplainerPresenterAnim = isStaticLocked
              ? 'none'
              : rawPresAnim && rawPresAnim !== 'none'
              ? rawPresAnim
              : !isGreenScreenMode &&
                explainerDirector.enabled &&
                (frame.shotMode === 'presenter_closeup' || frame.shotMode === 'presenter_half')
              ? 'zoom_in'
              : 'none';
            // Strictly never allow zoom_in on Green Screen presenter
            if (!isStaticLocked && isGreenScreenMode && effectivePresAnim === 'zoom_in') {
              effectivePresAnim = 'pop_up';
            }

            if (!isAudioOnlyRender && !isStaticLocked && effectivePresAnim !== 'none' && !frame.hidePresenter && frame.shotMode !== 'presenter_pip') {
              explainerDirectorMeta.presenterAnimSegments.push({
                start: sSec,
                end: eSec,
                anim: effectivePresAnim,
                zoom: isGreenScreenMode ? 1.0 : Math.max(1.12, frame.presenterZoom || 1.24),
              });
            }

            if (!isAudioOnlyRender && explainerDirector.enabled && !isStaticLocked) {
              if (
                !isGreenScreenMode &&
                (frame.shotMode === 'presenter_closeup' || frame.shotMode === 'presenter_half') &&
                frame.presenterZoom > 1.02
              ) {
                explainerDirectorMeta.closeupSegments.push({
                  start: sSec,
                  end: eSec,
                  zoom: frame.presenterZoom,
                });
              }
              if (frame.shotMode === 'presenter_pip' && frame.pipRect) {
                const px = Math.max(
                  0,
                  Math.min(tw - explainerDirectorMeta.pipSize.w, Math.round((frame.pipRect.x / canonical.w) * tw))
                );
                const py = Math.max(
                  0,
                  Math.min(th - explainerDirectorMeta.pipSize.h, Math.round((frame.pipRect.y / canonical.h) * th))
                );
                explainerDirectorMeta.pipIntervals.push({
                  start: sSec,
                  end: eSec,
                  x: px,
                  y: py,
                  corner: frame.pipCorner,
                });
              }
              if (frame.hidePresenter || frame.shotMode === 'presenter_pip') {
                explainerDirectorMeta.hasHiddenPresenter = true;
              } else {
                explainerDirectorMeta.mainPresenterIntervals.push({ start: sSec, end: eSec });
              }
            }
          }

          if (!isAudioOnlyRender && explainerDirector.enabled && !explainerDirector.lockStaticPresenter && explainerDirectorMeta.pipIntervals.length > 0 && !isGreenScreenMode) {
            pipMaskPath = path.join(os.tmpdir(), `exp_pip_mask_${renderId}.pgm`);
            writeRoundedRectMaskPgm(
              pipMaskPath,
              explainerDirectorMeta.pipSize.w,
              explainerDirectorMeta.pipSize.h,
              explainerDirectorMeta.pipSize.r
            );
            tempExplainerPaths.push(pipMaskPath);
          }
        } else if (isGreenScreenMode) {
          ass = generateGreenScreenAssSubtitles(
            words,
            style,
            tw,
            th,
            videoDuration || undefined
          );
        } else if (isRingMode) {
          generateTireRingSpriteLoop(ringRgbaPath, style?.ringColor || '#00f5d4');
          ass = generateRingAssSubtitles(
            words,
            style,
            tw,
            th,
            videoDuration || undefined
          );
        } else if (noCaptions) {
          ass = `[Script Info]\nScriptType: v4.00+\nPlayResX: ${tw}\nPlayResY: ${th}\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
        } else if (isEcommerceMode) {
          const offerCues =
            Array.isArray(style?.offerCues) && style.offerCues.length > 0
              ? style.offerCues
              : await generateEcommerceOfferPlan({
                  words,
                  duration: videoDuration || undefined,
                  userKey: typeof style?.userKey === 'string' ? style.userKey : undefined,
                });
          ass = generateEcommerceAssSubtitles(
            words,
            style,
            offerCues,
            tw,
            th,
            videoDuration || undefined,
            ovIntervals
          );
        } else if (isPodcastMode) {
          const podcastTurns =
            Array.isArray(style?.podcastTurns) && style.podcastTurns.length > 0
              ? style.podcastTurns
              : await generatePodcastSpeakerPlan({
                  words,
                  userKey: typeof style?.userKey === 'string' ? style.userKey : undefined,
                });
          ass = generatePodcastAssSubtitles(
            words,
            style,
            podcastTurns,
            tw,
            th,
            videoDuration || undefined,
            ovIntervals
          );
        } else if (isAiAnimatedMode) {
          const aspectRatioType: '9:16' | '16:9' | '1:1' | '4:5' =
            inferAspectRatioFromDimensions(tw, th);
          const aiFormat: 'small' | 'medium' | 'large' =
            style?.aiCaptionFormat === 'medium' || style?.aiCaptionFormat === 'large'
              ? style.aiCaptionFormat
              : 'small';
          const aiPopMode: 'auto' | 'single_line' | '1' | '2' | '3' =
            style?.aiPopMode === 'single_line' ||
            style?.aiPopMode === '1' ||
            style?.aiPopMode === '2' ||
            style?.aiPopMode === '3'
              ? style.aiPopMode
              : 'auto';
          const hasMatchingPlan =
            style?.aiCaptionPlan &&
            Array.isArray(style.aiCaptionPlan.blocks) &&
            style.aiCaptionPlan.blocks.length > 0 &&
            (style.aiCaptionPlan.format || 'small') === aiFormat &&
            (style.aiCaptionPlan.popMode || 'auto') === aiPopMode;
          aiPlan = hasMatchingPlan
            ? style.aiCaptionPlan
            : await generateAiCaptionPlan({
                words,
                aspectRatio: aspectRatioType,
                duration: videoDuration || undefined,
                format: aiFormat,
                popMode: aiPopMode,
                overlays: ovIntervals,
              });
          ass = generateAiAnimatedAssSubtitles(
            aiPlan,
            tw,
            th,
            videoDuration || undefined,
            Boolean(style?.aiUseLighting)
          );
        } else {
          ass = isText3dMode
            ? generateGreenScreenAssSubtitles(
                words,
                style,
                tw,
                th,
                videoDuration || undefined
              )
            : isNoteMode
            ? generateNoteAssSubtitles(words, style, tw, th, videoDuration || undefined)
            : isParagraphMode
            ? generateParagraphAssSubtitles(words, style, tw, th, videoDuration || undefined)
            : isTopHeadlineMode
            ? generateTopHeadlineAssSubtitles(words, style, tw, th, videoDuration || undefined)
            : generateAssSubtitles(
                words,
                style,
                tw,
                th,
                videoDuration || undefined,
                ovIntervals
              );
        }
        fs.writeFileSync(assPath, ass, 'utf-8');

        // Sound Effects (SFX) Track Generation & Timeline Mixing
        if (useSfx) {
          const sfxTriggers: SfxTimelineEvent[] = [];

          const getSfxVolume = (sfxType: SfxType): number => {
            switch (sfxType) {
              case 'impact':
              case 'sub_drop':
                return 0.98;
              case 'chime':
              case 'sparkle':
              case 'ding':
              case 'alert_ping':
                return 0.94;
              case 'camera_shutter':
              case 'snap':
              case 'pop':
              case 'glitch':
                return 0.90;
              case 'click':
              case 'typewriter':
                return 0.84;
              case 'whoosh':
              case 'swish_fast':
              case 'riser':
                return 0.80;
            }
          };

          // Sound Effects (SFX) Track Generation for Overlays (Entry & Exit based on animation style) & LLM Context
          preparedOverlays.forEach((ov, ovIdx) => {
            const anim = ov.animation || 'none';
            let entrySfx: SfxType = 'pop';
            let exitSfx: SfxType = 'click';

            if (anim === 'zoom' || anim === 'slide_up') {
              entrySfx = 'whoosh';
              exitSfx = 'snap';
            } else if (anim === 'slide_down') {
              entrySfx = 'riser';
              exitSfx = 'impact';
            } else if (anim === 'slide_left' || anim === 'slide_right') {
              entrySfx = 'swish_fast';
              exitSfx = 'whoosh';
            } else if (anim === 'fade') {
              entrySfx = 'sparkle';
              exitSfx = 'click';
            } else {
              entrySfx = ov.kind === 'image' ? (ovIdx % 2 === 0 ? 'camera_shutter' : 'chime') : 'pop';
              exitSfx = 'click';
            }

            sfxTriggers.push({ time: Math.max(0, ov.start), type: entrySfx, volume: getSfxVolume(entrySfx) });

            if (ov.end > ov.start + 0.35) {
              sfxTriggers.push({ time: Math.max(0, ov.end - 0.12), type: exitSfx, volume: 0.65 });
            }
          });

          // Also incorporate AI/LLM caption block SFX triggers based on script meaning & emphasis
          if (Array.isArray(aiPlan?.blocks)) {
            aiPlan.blocks.forEach((block: any) => {
              if (block && typeof block.sfx === 'string' && block.startIdx >= 0 && block.startIdx < words.length) {
                const targetWord = words[block.startIdx];
                if (targetWord && typeof targetWord.start === 'number') {
                  const sfxType = (SFX_TYPES as readonly string[]).includes(block.sfx) ? block.sfx : 'pop';
                  sfxTriggers.push({
                    time: Math.max(0, targetWord.start),
                    type: sfxType,
                    volume: getSfxVolume(sfxType),
                  });
                }
              }
            });
          }

          // Sort and enforce minimum 0.12s gap to prevent audio clutter
          sfxTriggers.sort((a, b) => a.time - b.time);
          const filteredTriggers: SfxTimelineEvent[] = [];
          let prevTime = -1;
          for (const trig of sfxTriggers) {
            if (trig.time >= videoDuration + 0.5) continue;
            if (prevTime < 0 || trig.time - prevTime >= 0.12) {
              filteredTriggers.push(trig);
              prevTime = trig.time;
            }
          }

          if (filteredTriggers.length > 0) {
            const ok = buildSfxTimelineWav(filteredTriggers, videoDuration + 0.5, sfxWavPath);
            if (ok && fs.existsSync(sfxWavPath) && fs.statSync(sfxWavPath).size > 44) {
              hasSfx = true;
            }
          }
        }

        const renderFontsDir = ensureSystemFonts();
        const escapedAss = assPath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "'\\''");
        const escapedFontsDir = renderFontsDir.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "'\\''");
        const assFilterSpec = `ass='${escapedAss}':fontsdir='${escapedFontsDir}'`;
        const activeBgClips = isGreenScreenMode ? preparedBgClips : [];
        const bgClipStartInputIdx = 2;
        const overlayStartInputIdx = isGreenScreenMode ? 2 + activeBgClips.length : 1;
        const emojiStartInputIdx = overlayStartInputIdx + preparedOverlays.length;
        const explainerIconStartInputIdx = emojiStartInputIdx + preparedEmojis.length;

        const buildExplainerIconChain = (
          baseLabel: string,
          startInputIdx: number
        ): { parts: string[]; lastLabel: string } => {
          const parts: string[] = [];
          let curLabel = baseLabel;
          preparedExplainerIcons.forEach((ic, idx) => {
            const inputIdx = startInputIdx + idx;
            const icLabel = `expic_${idx}`;
            const nextLabel = `v_expic_${idx}`;
            const s = Math.max(0, ic.start);
            const e = Math.max(s + 0.15, ic.end);
            const span = e - s;
            const motion = ic.motion || 'pop_bounce';
            const inD = Math.min(0.04, span * 0.15);
            const motionD =
              motion === 'draw_wipe'
                ? Math.min(0.08, span * 0.25)
                : Math.min(0.06, span * 0.22);
            const outD = Math.min(0.04, span * 0.15);
            const sStr = s.toFixed(3);
            const eStr = e.toFixed(3);
            const inDStr = inD.toFixed(3);
            const motionDStr = motionD.toFixed(3);
            const motionEndStr = (s + motionD).toFixed(3);
            const outStartStr = Math.max(s + motionD, e - outD).toFixed(3);

            const wPx = Math.max(16, Math.round((ic.widthPx || ic.sizePx) / 2) * 2);
            const hPx = Math.max(16, Math.round((ic.heightPx || ic.sizePx) / 2) * 2);
            const icTrimDur = (span + 0.3).toFixed(3);
            const scaleExpr = ic.coverFill
              ? `scale=${wPx}:${hPx}:force_original_aspect_ratio=increase:force_divisible_by=2:flags=lanczos+accurate_rnd+full_chroma_int,crop=${wPx}:${hPx}`
              : `scale=${wPx}:${hPx}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos+accurate_rnd+full_chroma_int,pad=${wPx}:${hPx}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`;

            parts.push(
              `[${inputIdx}:v]format=rgba,${scaleExpr},loop=loop=-1:size=1:start=0,fps=30,trim=duration=${icTrimDur},setpts=PTS-STARTPTS+(${sStr}/TB),fade=t=in:st=${sStr}:d=${inDStr}:alpha=1,fade=t=out:st=${outStartStr}:d=${outD.toFixed(3)}:alpha=1,scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuva444p[${icLabel}]`
            );

            let xExpr = `${ic.x}`;
            let yExpr = `${ic.y}`;
            const easeOutExpr = `pow(max(0\\,1-(t-${sStr})/${motionDStr})\\,2)`;
            if (motion === 'float_drift') {
              yExpr = `${ic.y}+if(lt(t,${motionEndStr}),round(48*${easeOutExpr}),0)+round(12*sin((t-${sStr})*2.6))`;
            } else if (motion === 'slide_in') {
              xExpr = `${ic.x}+if(lt(t,${motionEndStr}),round(75*${easeOutExpr}),0)`;
            } else if (motion === 'pulse_glow') {
              yExpr = `${ic.y}+round(8*sin((t-${sStr})*3.8))`;
            } else if (motion === 'spin_settle') {
              yExpr = `${ic.y}+if(lt(t,${motionEndStr}),round(-36*sin(((t-${sStr})/${motionDStr})*3.1416)),0)`;
              xExpr = `${ic.x}+if(lt(t,${motionEndStr}),round(24*${easeOutExpr}),0)`;
            } else if (motion === 'draw_wipe') {
              xExpr = `${ic.x}-if(lt(t,${motionEndStr}),round(52*${easeOutExpr}),0)`;
            } else {
              // pop_bounce default
              yExpr = `${ic.y}+if(lt(t,${motionEndStr}),round(54*${easeOutExpr}-12*sin(((t-${sStr})/${motionDStr})*6.28)),0)`;
            }

            parts.push(
              `[${curLabel}][${icLabel}]overlay=x='${xExpr}':y='${yExpr}':enable='between(t,${sStr},${eStr})':eof_action=pass:shortest=0:format=yuv444[${nextLabel}]`
            );
            curLabel = nextLabel;
          });

          const codedBaseInputIdx = startInputIdx + preparedExplainerIcons.length;
          preparedCodedOverlays.forEach((cm, idx) => {
            const inputIdx = codedBaseInputIdx + idx;
            const cmLabel = `expcm_${idx}`;
            const nextLabel = `v_expcm_${idx}`;
            const s = Math.max(0, cm.start);
            const e = Math.max(s + 0.15, cm.end);
            const sStr = s.toFixed(3);
            const eStr = e.toFixed(3);
            const wPx = Math.max(32, Math.round(cm.widthPx / 2) * 2);
            const hPx = Math.max(32, Math.round(cm.heightPx / 2) * 2);

            parts.push(
              `[${inputIdx}:v]fps=30,scale=${wPx}:${hPx}:flags=lanczos+accurate_rnd+full_chroma_int,format=rgba,setpts=PTS-STARTPTS+(${sStr}/TB),scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuva444p[${cmLabel}]`
            );
            parts.push(
              `[${curLabel}][${cmLabel}]overlay=x=${cm.x}:y=${cm.y}:enable='between(t,${sStr},${eStr})':eof_action=pass:shortest=0:format=yuv444[${nextLabel}]`
            );
            curLabel = nextLabel;
          });
          return { parts, lastLabel: curLabel };
        };

        if (isGreenScreenMode) {
          // Helper: sample corner pixel for auto green/blue chroma key detection
          const sampleCornerKeyHex = async (
            srcVideo: string,
            keyMode: string
          ): Promise<{ hex: string; despillType: 'green' | 'blue' }> => {
            if (keyMode === 'green') return { hex: '00FF00', despillType: 'green' };
            if (keyMode === 'blue') return { hex: '0046FF', despillType: 'blue' };
            try {
              const ssSec = videoDuration > 0.4 ? '0.25' : '0';
              const { stdout } = await execFileAsync(
                'ffmpeg',
                [
                  '-y',
                  '-nostats',
                  '-loglevel',
                  'error',
                  '-ss',
                  ssSec,
                  '-i',
                  srcVideo,
                  '-frames:v',
                  '1',
                  '-vf',
                  'crop=16:16:6:6,scale=1:1',
                  '-f',
                  'rawvideo',
                  '-pix_fmt',
                  'rgb24',
                  '-',
                ],
                { encoding: 'buffer' as any, timeout: 10000, maxBuffer: 1024 * 1024 }
              );
              const buf = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout || '');
              if (buf.length >= 3) {
                const r = buf[0];
                const g = buf[1];
                const b = buf[2];
                const isGreen = g > r + 20 && g > b + 18;
                const isBlue = b > r + 20 && b > g + 15;
                if (isGreen || isBlue) {
                  const hex =
                    r.toString(16).padStart(2, '0') +
                    g.toString(16).padStart(2, '0') +
                    b.toString(16).padStart(2, '0');
                  return {
                    hex: hex.toUpperCase(),
                    despillType: isBlue ? 'blue' : 'green',
                  };
                }
              }
            } catch (sampleErr) {
              console.warn('[GreenScreen] Auto corner sample skipped, using #00FF00:', sampleErr);
            }
            return { hex: '00FF00', despillType: 'green' };
          };

          const parseHexRgb = (hex: string, fallback: [number, number, number]): [number, number, number] => {
            const clean = String(hex || '').replace('#', '').trim();
            if (/^[0-9a-fA-F]{6}$/.test(clean)) {
              return [
                parseInt(clean.slice(0, 2), 16),
                parseInt(clean.slice(2, 4), 16),
                parseInt(clean.slice(4, 6), 16),
              ];
            }
            return fallback;
          };

          const writeGradientPpm = (
            filePath: string,
            width: number,
            height: number,
            hex1: string,
            hex2: string,
            isGradient: boolean
          ) => {
            const [r1, g1, b1] = parseHexRgb(hex1, [15, 23, 42]);
            const [r2, g2, b2] = parseHexRgb(hex2, [30, 27, 75]);
            const header = Buffer.from(`P6\n${width} ${height}\n255\n`, 'ascii');
            const pixels = Buffer.allocUnsafe(width * height * 3);

            if (!isGradient) {
              for (let p = 0; p < pixels.length; p += 3) {
                pixels[p] = r1;
                pixels[p + 1] = g1;
                pixels[p + 2] = b1;
              }
            } else {
              const cx = width * 0.5;
              const cy = height * 0.35;
              const maxDist = Math.sqrt(cx * cx + Math.max(cy, height - cy) ** 2) * 0.92;
              let idx = 0;
              for (let y = 0; y < height; y++) {
                const dy2 = (y - cy) * (y - cy);
                for (let x = 0; x < width; x++) {
                  const dist = Math.sqrt((x - cx) * (x - cx) + dy2);
                  const t = Math.min(1, dist / Math.max(1, maxDist));
                  const blend = 1 - t * t; // smooth radial studio spotlight
                  pixels[idx++] = Math.max(0, Math.min(255, Math.round(r1 + (r2 - r1) * blend)));
                  pixels[idx++] = Math.max(0, Math.min(255, Math.round(g1 + (g2 - g1) * blend)));
                  pixels[idx++] = Math.max(0, Math.min(255, Math.round(b1 + (b2 - b1) * blend)));
                }
              }
            }
            fs.writeFileSync(filePath, Buffer.concat([header, pixels]));
          };

          const bgType = style?.greenScreenBgType || 'gradient';
          let bgAssetPath = '';
          if (bgType === 'image' && typeof style?.greenScreenBgImage === 'string') {
            const match = style.greenScreenBgImage.match(
              /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i
            );
            if (match) {
              const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
              const rawBgPath = path.join(os.tmpdir(), `bg_raw_${renderId}.${ext}`);
              const normBgPath = path.join(os.tmpdir(), `bg_norm_${renderId}.png`);
              fs.writeFileSync(rawBgPath, Buffer.from(match[2].replace(/\s+/g, ''), 'base64'));
              tempBgPaths.push(rawBgPath, normBgPath);
              try {
                const rawBgBlurPct = Math.max(
                  0,
                  Math.min(100, Number(style?.greenScreenBgBlur ?? 0))
                );
                let bgVf = `scale=${tw}:${th}:force_original_aspect_ratio=increase:flags=lanczos+accurate_rnd+full_chroma_int,crop=${tw}:${th},format=rgb24`;
                if (rawBgBlurPct > 0) {
                  const sigma = Math.max(
                    0.8,
                    Math.min(48, (rawBgBlurPct / 100) * 28 * (Math.min(tw, th) / 1080))
                  ).toFixed(2);
                  // Pad slightly before blur then center-crop back to tw:th so edges stay bright with zero vignette
                  const margin = Math.max(8, Math.round(Math.min(tw, th) * 0.04));
                  const padW = tw + margin * 2;
                  const padH = th + margin * 2;
                  bgVf = `scale=${padW}:${padH}:force_original_aspect_ratio=increase:flags=lanczos+accurate_rnd+full_chroma_int,crop=${padW}:${padH},gblur=sigma=${sigma}:steps=2,crop=${tw}:${th},format=rgb24`;
                }
                await execFileAsync(
                  'ffmpeg',
                  [
                    '-y',
                    '-nostats',
                    '-loglevel',
                    'error',
                    '-i',
                    rawBgPath,
                    '-vf',
                    bgVf,
                    '-frames:v',
                    '1',
                    normBgPath,
                  ],
                  { timeout: 15000, maxBuffer: 8 * 1024 * 1024 }
                );
                if (fs.existsSync(normBgPath) && fs.statSync(normBgPath).size > 0) {
                  bgAssetPath = normBgPath;
                }
              } catch (bgImgErr) {
                console.warn('[GreenScreen] Custom BG normalize failed, falling back to gradient:', bgImgErr);
              }
            }
          }

          if (!bgAssetPath) {
            const ppmPath = path.join(os.tmpdir(), `bg_${renderId}.ppm`);
            tempBgPaths.push(ppmPath);
            writeGradientPpm(
              ppmPath,
              tw,
              th,
              style?.greenScreenBgColor || '#0f172a',
              style?.greenScreenBgColor2 || '#1e1b4b',
              bgType !== 'solid'
            );
            bgAssetPath = ppmPath;
          }

          const { hex: keyHex, despillType } = isAudioOnlyRender
            ? { hex: '00FF00', despillType: 'green' as const }
            : await sampleCornerKeyHex(inputPath, style?.greenScreenKeyColor || 'auto');
          const simVal = Math.max(0.02, Math.min(0.45, Number(style?.greenScreenSimilarity ?? 0.08))).toFixed(2);
          const blendVal = Math.max(0.02, Math.min(0.22, Number(style?.greenScreenBlend ?? 0.08))).toFixed(2);

          // Foreground Transform: Scale (Resize) & Left/Right (X) / Up/Down (Y) Positioning
          // Canonical reference matches live preview (1920x1080 for 16:9, 1080x1080 for 1:1, 1080x1350 for 4:5, 1080x1920 for 9:16)
          const fgScale = Math.max(0.35, Math.min(2.5, Number(style?.greenScreenScale ?? 1.0)));
          const rawOffX = Number(style?.greenScreenOffsetX ?? 0);
          const rawOffY = Number(style?.greenScreenOffsetY ?? 0);
          const refBaseW = requestedAspect === '16:9' ? 1920 : 1080;
          const refBaseH =
            requestedAspect === '16:9'
              ? 1080
              : requestedAspect === '1:1'
              ? 1080
              : requestedAspect === '4:5'
              ? 1350
              : 1920;
          const fgOffX = Math.round(rawOffX * (tw / refBaseW));
          const fgOffY = Math.round(rawOffY * (th / refBaseH));

          const targetW = Math.max(16, Math.round((tw * fgScale) / 2) * 2);
          const targetH = Math.max(16, Math.round((th * fgScale) / 2) * 2);

          if (asyncJobId) {
            updateRenderJob(asyncJobId, { progress: 55, stage: 'rendering_video' });
          }
          // Normalize [0:v:0] SAR, chroma-key in full-resolution YUVA444P, restrict despill strictly to green/blue spill (expand=0), then convert cleanly to BT.709 YUVA444P
          const fgKeyedChain = `[0:v:0]scale='max(2,trunc(iw*sar/2)*2)':'max(2,trunc(ih/2)*2)':flags=lanczos+accurate_rnd+full_chroma_int,setsar=1,scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos+accurate_rnd+full_chroma_int,format=yuva444p,chromakey=color=0x${keyHex}:similarity=${simVal}:blend=${blendVal},format=rgba,despill=type=${despillType}:mix=0.16:expand=0,scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuva444p,fps=30,setsar=1[fg_keyed]`;

          const bgLoopDurStr = (Math.max(1, videoDuration) + 1.0).toFixed(2);
          // 4-Layer Behind-Person Composition:
          // Layer 1: Base Studio Background + Timestamp-triggered Background Clips (Video/Image)
          // Layer 2: Behind-Person 3D Animated Lighting ASS Subtitles
          // Layer 3: Chroma-Keyed + Despilled Presenter scaled & positioned IN FRONT of text & background
          // Layer 4: Foreground Overlays + Emojis
          const filterParts: string[] = [
            `[1:v]setsar=1,scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv444p,loop=loop=-1:size=1:start=0,fps=30,trim=duration=${bgLoopDurStr},setpts=PTS-STARTPTS[bg_base]`,
          ];
          const { parts: bgClipParts, lastLabel: bgClipsLastLabel } = buildOverlayFilterChain(
            'bg_base',
            bgClipStartInputIdx,
            activeBgClips,
            'gsbg'
          );
          filterParts.push(...bgClipParts);

          // Helpers for LLM-driven Presenter Animations (Green Screen Scale, Slide X/Y, and Alpha Fade)
          const buildGsPresenterScaleExpr = (
            animSegs: typeof explainerDirectorMeta.presenterAnimSegments,
            closeupSegs: typeof explainerDirectorMeta.closeupSegments
          ): string => {
            const source =
              animSegs.length > 0
                ? animSegs
                : closeupSegs.map((c) => ({
                    start: c.start,
                    end: c.end,
                    anim: 'zoom_in' as MotionExplainerPresenterAnim,
                    zoom: c.zoom,
                  }));
            if (source.length === 0) return '0';
            let expr = '0';
            for (let i = source.length - 1; i >= 0; i--) {
              const seg = source[i];
              const s = seg.start;
              const e = seg.end;
              const span = e - s;
              if (span < 0.3) continue;
              const sStr = s.toFixed(3);
              const eStr = e.toFixed(3);
              const inD = Math.min(0.42, span * 0.28);
              const inEndStr = (s + inD).toFixed(3);
              const inDStr = inD.toFixed(3);

              let segExpr = '0';
              // CRITICAL for Green Screen: NEVER produce positive (>0) scale (no zoom_in, never crop to chest)
              // Note: breathe_float is handled smoothly via gsYOffsetExpr inside overlay to avoid per-frame SwsContext re-init
              if (seg.anim === 'zoom_out') {
                const holdD = Math.max(0.25, span * 0.72).toFixed(3);
                segExpr = `-0.16*0.5*(1-cos(PI*min(1,(t-${sStr})/${holdD})))`;
              } else if (seg.anim === 'pop_up' || seg.anim === 'zoom_in') {
                segExpr = `if(lt(t,${inEndStr}),-0.34*0.5*(1+cos(PI*(t-${sStr})/${inDStr})),0)`;
              } else if (seg.anim === 'elastic_pop') {
                segExpr = `if(lt(t,${inEndStr}),-0.36*0.5*(1+cos(PI*(t-${sStr})/${inDStr})),0)`;
              }
              if (segExpr !== '0') {
                expr = `if(between(t,${sStr},${eStr}),${segExpr},${expr})`;
              }
            }
            return expr;
          };

          const buildGsPresenterXExpr = (
            segs: typeof explainerDirectorMeta.presenterAnimSegments
          ): string => {
            let expr = '0';
            for (let i = segs.length - 1; i >= 0; i--) {
              const seg = segs[i];
              const span = seg.end - seg.start;
              if (span < 0.3) continue;
              const inD = Math.min(0.46, span * 0.32);
              const sStr = seg.start.toFixed(3);
              const inEndStr = (seg.start + inD).toFixed(3);
              const inDStr = inD.toFixed(3);
              if (seg.anim === 'slide_left') {
                expr = `if(between(t,${sStr},${inEndStr}),round(W*0.42*0.5*(1+cos(PI*(t-${sStr})/${inDStr}))),${expr})`;
              } else if (seg.anim === 'slide_right') {
                expr = `if(between(t,${sStr},${inEndStr}),round(-W*0.42*0.5*(1+cos(PI*(t-${sStr})/${inDStr}))),${expr})`;
              }
            }
            return expr;
          };

          const buildGsPresenterYOffsetExpr = (
            segs: typeof explainerDirectorMeta.presenterAnimSegments
          ): string => {
            let expr = '0';
            for (let i = segs.length - 1; i >= 0; i--) {
              const seg = segs[i];
              const span = seg.end - seg.start;
              if (span < 0.3) continue;
              const inD = Math.min(0.46, span * 0.32);
              const sStr = seg.start.toFixed(3);
              const eStr = seg.end.toFixed(3);
              const inEndStr = (seg.start + inD).toFixed(3);
              const inDStr = inD.toFixed(3);
              if (seg.anim === 'slide_up') {
                expr = `if(between(t,${sStr},${inEndStr}),round(H*0.28*0.5*(1+cos(PI*(t-${sStr})/${inDStr}))),${expr})`;
              } else if (seg.anim === 'pop_up' || seg.anim === 'elastic_pop') {
                expr = `if(between(t,${sStr},${inEndStr}),round(H*0.14*0.5*(1+cos(PI*(t-${sStr})/${inDStr}))),${expr})`;
              } else if (seg.anim === 'breathe_float') {
                expr = `if(between(t,${sStr},${eStr}),round(5*sin((t-${sStr})*2.0)),${expr})`;
              }
            }
            return expr;
          };

          const buildGsPresenterAlphaExpr = (
            segs: typeof explainerDirectorMeta.presenterAnimSegments
          ): string => {
            let expr = '1';
            for (let i = segs.length - 1; i >= 0; i--) {
              const seg = segs[i];
              const span = seg.end - seg.start;
              if (span < 0.3) continue;
              const sStr = seg.start.toFixed(3);
              const eStr = seg.end.toFixed(3);
              const inD = Math.min(0.42, span * 0.28);
              const outD = Math.min(0.36, span * 0.25);
              const inEndStr = (seg.start + inD).toFixed(3);
              const outStartStr = Math.max(seg.start + inD, seg.end - outD).toFixed(3);
              const inDStr = inD.toFixed(3);
              const outDStr = outD.toFixed(3);

              let segExpr = '1';
              if (seg.anim === 'fade_in') {
                segExpr = `if(lt(t,${inEndStr}),0.12+0.88*(t-${sStr})/${inDStr},1)`;
              } else if (seg.anim === 'fade_out') {
                segExpr = `if(gt(t,${outStartStr}),0.12+0.88*(${eStr}-t)/${outDStr},1)`;
              } else if (seg.anim === 'fade_in_out') {
                segExpr = `if(lt(t,${inEndStr}),0.12+0.88*(t-${sStr})/${inDStr},if(gt(t,${outStartStr}),0.12+0.88*(${eStr}-t)/${outDStr},1))`;
              }
              if (segExpr !== '1') {
                expr = `if(between(t,${sStr},${eStr}),${segExpr},${expr})`;
              }
            }
            return expr;
          };

          const isPresenterStaticLocked =
            isMotionExplainerMode && Boolean(explainerDirector.lockStaticPresenter);
          const useExplainerDirectorGs =
            isMotionExplainerMode && explainerDirector.enabled && !isPresenterStaticLocked;
          const hasPresenterAnimGs =
            isMotionExplainerMode &&
            !isPresenterStaticLocked &&
            explainerDirectorMeta.presenterAnimSegments.length > 0;
          const gsHasPip =
            useExplainerDirectorGs && explainerDirectorMeta.pipIntervals.length > 0;
          const gsMainEnable =
            useExplainerDirectorGs && explainerDirectorMeta.hasHiddenPresenter
              ? explainerDirectorMeta.mainPresenterIntervals.length > 0
                ? explainerDirectorMeta.mainPresenterIntervals
                    .map((iv) => `between(t,${iv.start.toFixed(3)},${iv.end.toFixed(3)})`)
                    .join('+')
                : '0'
              : '';
          const gsCloseupExpr =
            useExplainerDirectorGs || hasPresenterAnimGs
              ? buildGsPresenterScaleExpr(
                  explainerDirectorMeta.presenterAnimSegments,
                  explainerDirectorMeta.closeupSegments
                )
              : '0';
          const gsScaleExpr =
            gsCloseupExpr !== '0' ? gsCloseupExpr : '0';
          const gsXOffsetExpr =
            useExplainerDirectorGs || hasPresenterAnimGs
              ? buildGsPresenterXExpr(explainerDirectorMeta.presenterAnimSegments)
              : '0';
          const gsYOffsetExpr =
            useExplainerDirectorGs || hasPresenterAnimGs
              ? buildGsPresenterYOffsetExpr(explainerDirectorMeta.presenterAnimSegments)
              : '0';
          const gsAlphaExpr =
            useExplainerDirectorGs || hasPresenterAnimGs
              ? buildGsPresenterAlphaExpr(explainerDirectorMeta.presenterAnimSegments)
              : '1';

          const appendGsMainPresenter = (baseStream: string, outStream: string) => {
            let curMain = 'fg_main';
            if (gsAlphaExpr !== '1') {
              const alphaDur = Math.max(2, Number(videoDuration) || 15).toFixed(2);
              const geqAlphaExpr = gsAlphaExpr.replace(/\bt\b/g, 'T');
              filterParts.push(
                `color=c=white:s=16x16:d=${alphaDur},fps=30,format=gray,geq=lum='round(255*(${geqAlphaExpr}))'[fg_a_tiny]`,
                `[${curMain}]format=rgba,split=2[fg_main_rgb][fg_main_alpha_src]`,
                `[fg_main_alpha_src]alphaextract,format=gray[fg_a_ext]`,
                `[fg_a_tiny][fg_a_ext]scale2ref[fg_a_mask][fg_a_ext_ref]`,
                `[fg_a_ext_ref][fg_a_mask]blend=all_mode=multiply[fg_a_mod]`,
                `[fg_main_rgb][fg_a_mod]alphamerge,scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuva444p[fg_main_fade]`
              );
              curMain = 'fg_main_fade';
            }
            if (gsScaleExpr !== '0') {
              filterParts.push(
                `[${curMain}]scale=w='max(16,trunc(iw*(1+(${gsScaleExpr}))/2)*2)':h='max(16,trunc(ih*(1+(${gsScaleExpr}))/2)*2)':eval=frame:flags=bicubic+accurate_rnd+full_chroma_int[fg_main_z]`
              );
              curMain = 'fg_main_z';
            }
            const enableClause = gsMainEnable ? `:enable='${gsMainEnable}'` : '';
            const xExpr =
              gsXOffsetExpr !== '0'
                ? `(W-w)/2+(${fgOffX})+(${gsXOffsetExpr})`
                : `(W-w)/2+(${fgOffX})`;
            const yBaseExpr = `(H-h)+(${fgOffY})`;
            const yExpr =
              gsYOffsetExpr !== '0' ? `(${yBaseExpr})+(${gsYOffsetExpr})` : yBaseExpr;
            const postZoom =
              gsScaleExpr === '0' && !isPresenterStaticLocked ? zoomStage : '';
            filterParts.push(
              `[${baseStream}][${curMain}]overlay=x='${xExpr}':y='${yExpr}'${enableClause}:shortest=1:format=yuv444${postZoom}[${outStream}]`
            );
          };

          const appendGsPipPresenter = (baseStream: string, outStream: string) => {
            if (!gsHasPip) {
              filterParts.push(`[${baseStream}]format=yuv444p[${outStream}]`);
              return;
            }
            const ps = explainerDirectorMeta.pipSize;
            const ivs = explainerDirectorMeta.pipIntervals;
            const pipEnable = ivs
              .map((iv) => `between(t,${iv.start.toFixed(3)},${iv.end.toFixed(3)})`)
              .join('+');
            let pipXExpr = String(ivs[ivs.length - 1].x);
            let pipYExpr = String(ivs[ivs.length - 1].y);
            for (let i = ivs.length - 2; i >= 0; i--) {
              const sStr = ivs[i].start.toFixed(3);
              const eStr = ivs[i].end.toFixed(3);
              pipXExpr = `if(between(t,${sStr},${eStr}),${ivs[i].x},${pipXExpr})`;
              pipYExpr = `if(between(t,${sStr},${eStr}),${ivs[i].y},${pipYExpr})`;
            }
            // Keep full background-removed cutout silhouette intact (no chest/face slice!),
            // scaled cleanly to fit any Top/Bottom/Side position over transparent alpha.
            const allTopPip = ivs.every((iv) => iv.corner.startsWith('top_'));
            const gsPipPrep = allTopPip
              ? `[fg_pip]crop=iw:'max(16,trunc(ih*0.76/2)*2)':0:0,format=rgba,scale=${ps.w}:${ps.h}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos+accurate_rnd+full_chroma_int,pad=${ps.w}:${ps.h}:(ow-iw)/2:(oh-ih):color=0x00000000,scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuva444p[fg_pip_fit]`
              : `[fg_pip]format=rgba,scale=${ps.w}:${ps.h}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos+accurate_rnd+full_chroma_int,pad=${ps.w}:${ps.h}:(ow-iw)/2:(oh-ih):color=0x00000000,scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuva444p[fg_pip_fit]`;
            filterParts.push(
              gsPipPrep,
              `[${baseStream}][fg_pip_fit]overlay=x='${pipXExpr}':y='${pipYExpr}':enable='${pipEnable}':eof_action=pass:shortest=0:format=yuv444[${outStream}]`
            );
          };

          if (isAudioOnlyRender) {
            // Audio-only source: render clean Studio Background + Background Clips + Motion Graphics / Captions directly with zero presenter chroma-keying
            if (isMotionExplainerMode) {
              filterParts.push(`[${bgClipsLastLabel}]format=yuv444p,${assFilterSpec}[bg_ass]`);
              const { parts: expParts, lastLabel: expLastLabel } = buildExplainerIconChain(
                'bg_ass',
                explainerIconStartInputIdx
              );
              filterParts.push(...expParts);
              filterParts.push(`[${expLastLabel}]format=yuv444p[gs_base]`);
            } else {
              filterParts.push(`[${bgClipsLastLabel}]format=yuv444p,${assFilterSpec}[gs_base]`);
            }
          } else if (isMotionExplainerMode && Boolean(style?.motionExplainerBehindPresenter)) {
            filterParts.push(`[${bgClipsLastLabel}]format=yuv444p,${assFilterSpec}[bg_ass]`);
            const { parts: expParts, lastLabel: expLastLabel } = buildExplainerIconChain(
              'bg_ass',
              explainerIconStartInputIdx
            );
            filterParts.push(...expParts);
            if (gsHasPip) {
              filterParts.push(fgKeyedChain, `[fg_keyed]split=2[fg_main][fg_pip]`);
            } else {
              filterParts.push(fgKeyedChain.replace('[fg_keyed]', '[fg_main]'));
            }
            appendGsMainPresenter(expLastLabel, 'gs_main_done');
            appendGsPipPresenter('gs_main_done', 'gs_base');
          } else if (isMotionExplainerMode) {
            if (gsHasPip) {
              filterParts.push(fgKeyedChain, `[fg_keyed]split=2[fg_main][fg_pip]`);
            } else {
              filterParts.push(fgKeyedChain.replace('[fg_keyed]', '[fg_main]'));
            }
            appendGsMainPresenter(bgClipsLastLabel, 'gs_with_main');
            filterParts.push(`[gs_with_main]format=yuv444p,${assFilterSpec}[gs_ass]`);
            const { parts: expParts, lastLabel: expLastLabel } = buildExplainerIconChain(
              'gs_ass',
              explainerIconStartInputIdx
            );
            filterParts.push(...expParts);
            appendGsPipPresenter(expLastLabel, 'gs_base');
          } else {
            filterParts.push(
              `[${bgClipsLastLabel}]format=yuv444p,${assFilterSpec}[bg_lit]`,
              fgKeyedChain,
              `[bg_lit][fg_keyed]overlay=x='(W-w)/2+(${fgOffX})':y='(H-h)+(${fgOffY})':shortest=1:format=yuv444${zoomStage}[gs_base]`
            );
          }

          const { parts: ovParts, lastLabel: ovLastLabel } = buildOverlayFilterChain(
            'gs_base',
            overlayStartInputIdx,
            preparedOverlays,
            'ov'
          );
          filterParts.push(...ovParts);
          const { parts: emParts, lastLabel: emLastLabel } = buildEmojiOverlayChain(
            ovLastLabel,
            emojiStartInputIdx
          );
          filterParts.push(...emParts);
          filterParts.push(
            `[${emLastLabel}]scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p[vout]`
          );

          const ffmpegArgs: string[] = [
            '-y',
            '-nostats',
            '-loglevel',
            'error',
            '-i',
            inputPath,
            '-threads',
            '1',
            '-i',
            bgAssetPath,
          ];

          activeBgClips.forEach((bg) => {
            if (bg.kind === 'video') {
              ffmpegArgs.push('-threads', '1', '-stream_loop', '-1', '-i', bg.filePath);
            } else {
              ffmpegArgs.push('-threads', '1', '-i', bg.filePath);
            }
          });
          preparedOverlays.forEach((ov) => {
            if (ov.kind === 'video') {
              ffmpegArgs.push('-threads', '1', '-stream_loop', '-1', '-i', ov.filePath);
            } else {
              ffmpegArgs.push('-threads', '1', '-i', ov.filePath);
            }
          });
          preparedEmojis.forEach((em) => {
            ffmpegArgs.push('-threads', '1', '-i', em.filePath);
          });
          preparedExplainerIcons.forEach((ic) => {
            ffmpegArgs.push('-threads', '1', '-i', ic.filePath);
          });
          preparedCodedOverlays.forEach((cm) => {
            ffmpegArgs.push('-threads', '1', '-i', cm.filePath);
          });

          if (hasSfx) {
            const sfxInputIdx =
              explainerIconStartInputIdx +
              preparedExplainerIcons.length +
              preparedCodedOverlays.length;
            ffmpegArgs.push('-i', sfxWavPath);
            if (hasSourceAudio) {
              filterParts.push(
                `[0:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a0]`,
                `[${sfxInputIdx}:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a1]`,
                `[a0][a1]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`
              );
            } else {
              filterParts.push(
                `[${sfxInputIdx}:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[aout]`
              );
            }
          }

          const audioMaps = hasSfx
            ? ['-map', '[aout]']
            : (hasSourceAudio ? ['-map', '0:a:0'] : ['-map', '0:a:0?']);

          ffmpegArgs.push(
            '-filter_complex', filterParts.join(';'),
            '-map', '[vout]', ...audioMaps,
            '-sws_flags', 'lanczos+accurate_rnd+full_chroma_int',
            '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.1',
            '-preset', 'veryfast', '-crf', '15', '-aq-mode', '2', '-threads', '0', '-r', '30', '-g', '60',
            '-pix_fmt', 'yuv420p',
            '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
            '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
            '-shortest',
            '-movflags', '+faststart',
            outputPath
          );

          await runFfmpegRender(ffmpegArgs, {
            durationSec: videoDuration,
            onProgress: (pct) => {
              if (asyncJobId) updateRenderJob(asyncJobId, { progress: pct, stage: 'rendering_video' });
            },
          });
        } else if (isRingMode) {
          const ringScale = tw / 1080;
          const ringW = Math.round((RING_SPRITE_W * ringScale) / 2) * 2;
          const ringH = Math.round((RING_SPRITE_H * ringScale) / 2) * 2;
          const ringX = Math.round((tw - ringW) / 2);
          const ringY = Math.round(RING_OVERLAY_Y * ringScale);

          const filterParts: string[] = [`[0:v:0]${scaleFilter},fps=30,format=yuv444p${zoomStage}[vbase]`];
          const { parts: ovParts, lastLabel: ovLastLabel } = buildOverlayFilterChain('vbase');
          filterParts.push(...ovParts);

          const { parts: emParts, lastLabel: emLastLabel } = buildEmojiOverlayChain(
            ovLastLabel,
            emojiStartInputIdx
          );
          filterParts.push(...emParts);

          const ringInputIdx = 1 + preparedOverlays.length + preparedEmojis.length;
          if (ringW === RING_SPRITE_W && ringH === RING_SPRITE_H) {
            filterParts.push(
              `[${ringInputIdx}:v]scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuva444p[vring]`,
              `[${emLastLabel}][vring]overlay=${RING_OVERLAY_X}:${RING_OVERLAY_Y}:shortest=1:format=yuv444,${assFilterSpec},scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p[vout]`
            );
          } else {
            filterParts.push(
              `[${ringInputIdx}:v]scale=${ringW}:${ringH}:out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuva444p[vring]`
            );
            filterParts.push(
              `[${emLastLabel}][vring]overlay=${ringX}:${ringY}:shortest=1:format=yuv444,${assFilterSpec},scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p[vout]`
            );
          }

          const ffmpegArgs: string[] = ['-y', '-nostats', '-loglevel', 'error', '-i', inputPath];
          preparedOverlays.forEach((ov) => {
            if (ov.kind === 'video') {
              ffmpegArgs.push('-stream_loop', '-1', '-i', ov.filePath);
            } else {
              ffmpegArgs.push('-threads', '1', '-i', ov.filePath);
            }
          });
          preparedEmojis.forEach((em) => {
            ffmpegArgs.push('-threads', '1', '-i', em.filePath);
          });
          ffmpegArgs.push(
            '-stream_loop', '-1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${RING_SPRITE_W}x${RING_SPRITE_H}`, '-r', '30', '-i', ringRgbaPath
          );

          if (hasSfx) {
            const sfxInputIdx = ringInputIdx + 1;
            ffmpegArgs.push('-i', sfxWavPath);
            if (hasSourceAudio) {
              filterParts.push(
                `[0:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a0]`,
                `[${sfxInputIdx}:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a1]`,
                `[a0][a1]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`
              );
            } else {
              filterParts.push(
                `[${sfxInputIdx}:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[aout]`
              );
            }
          }

          const audioMaps = hasSfx
            ? ['-map', '[aout]']
            : (hasSourceAudio ? ['-map', '0:a:0'] : ['-map', '0:a:0?']);

          ffmpegArgs.push(
            '-filter_complex', filterParts.join(';'),
            '-map', '[vout]', ...audioMaps,
            '-sws_flags', 'lanczos+accurate_rnd+full_chroma_int',
            '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.1',
            '-preset', 'veryfast', '-crf', '15', '-aq-mode', '2', '-threads', '0', '-r', '30', '-g', '60',
            '-pix_fmt', 'yuv420p',
            '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
            '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
            '-shortest',
            '-movflags', '+faststart',
            outputPath
          );

          if (asyncJobId) {
            updateRenderJob(asyncJobId, { progress: 55, stage: 'rendering_video' });
          }
          await runFfmpegRender(ffmpegArgs, {
            durationSec: videoDuration,
            onProgress: (pct) => {
              if (asyncJobId) updateRenderJob(asyncJobId, { progress: pct, stage: 'rendering_video' });
            },
          });
        } else {
          // Standard / AI Animated / Motion Explainer / Paragraph / Note / Offer Card / Podcast rendering mode
          const filterParts: string[] = [];
          const ffmpegArgs: string[] = ['-y', '-nostats', '-loglevel', 'error', '-i', inputPath];

          const isNormalPresenterStaticLocked =
            isMotionExplainerMode && Boolean(explainerDirector.lockStaticPresenter);
          const useNormalDirector =
            isMotionExplainerMode && explainerDirector.enabled && !isNormalPresenterStaticLocked;
          const hasNormalPresenterAnim =
            isMotionExplainerMode &&
            !isNormalPresenterStaticLocked &&
            explainerDirectorMeta.presenterAnimSegments.length > 0;
          const normalHasCloseup =
            !isNormalPresenterStaticLocked &&
            ((useNormalDirector && explainerDirectorMeta.closeupSegments.length > 0) ||
              hasNormalPresenterAnim);
          const normalHasPip =
            useNormalDirector &&
            explainerDirectorMeta.pipIntervals.length > 0 &&
            Boolean(pipMaskPath);

          let normalCloseupStage = '';
          if (normalHasCloseup) {
            const animSegs = explainerDirectorMeta.presenterAnimSegments;
            const segs =
              animSegs.length > 0
                ? animSegs
                : explainerDirectorMeta.closeupSegments.map((c) => ({
                    start: c.start,
                    end: c.end,
                    anim: 'zoom_in' as MotionExplainerPresenterAnim,
                    zoom: c.zoom,
                  }));
            let expr = '0';
            for (let i = segs.length - 1; i >= 0; i--) {
              const seg = segs[i];
              const s = seg.start;
              const e = seg.end;
              const span = e - s;
              if (span < 0.3) continue;
              const bonus = Math.max(0.10, Math.min(0.48, seg.zoom - 1));
              const bonusStr = bonus.toFixed(4);
              const sStr = s.toFixed(3);
              const eStr = e.toFixed(3);
              const inD = Math.min(0.32, span * 0.26);
              const outD = Math.min(0.28, span * 0.22);
              const inEndStr = (s + inD).toFixed(3);
              const outStartStr = Math.max(s + inD, e - outD).toFixed(3);
              const inDStr = inD.toFixed(3);
              const outDStr = outD.toFixed(3);

              let segExpr = '0';
              if (seg.anim === 'zoom_out') {
                const holdD = Math.max(0.25, span * 0.72).toFixed(3);
                segExpr = `${bonusStr}*0.5*(1+cos(PI*min(1,(t-${sStr})/${holdD})))`;
              } else if (seg.anim === 'pop_up' || seg.anim === 'elastic_pop') {
                // On normal non-cutout video, scale >= 1.0 always so crop(tw,th) never underflows
                segExpr = `if(lt(t,${inEndStr}),0.18*sin(PI*(t-${sStr})/${inDStr}),0.03)`;
              } else if (seg.anim === 'breathe_float') {
                segExpr = `0.02+0.02*sin((t-${sStr})*2.2)`;
              } else if (seg.anim === 'slide_left' || seg.anim === 'slide_right' || seg.anim === 'slide_up') {
                // Slight push-in + subtle smooth pan headroom
                segExpr = `if(lt(t,${inEndStr}),0.12*0.5*(1-cos(PI*(t-${sStr})/${inDStr})),0.06)`;
              } else {
                segExpr =
                  `if(lt(t,${inEndStr}),${bonusStr}*0.5*(1-cos(PI*(t-${sStr})/${inDStr})),` +
                  `if(lt(t,${outStartStr}),${bonusStr},${bonusStr}*0.5*(1+cos(PI*(t-${outStartStr})/${outDStr}))))`;
              }
              if (segExpr !== '0') {
                expr = `if(between(t,${sStr},${eStr}),${segExpr},${expr})`;
              }
            }
            if (expr !== '0') {
              const yRatio = zoomAspectRatio === '16:9' ? '0.04' : '0.02';
              normalCloseupStage = `,scale=w='trunc(iw*(1+(${expr}))/2)*2':h='trunc(ih*(1+(${expr}))/2)*2':eval=frame:flags=bicubic+accurate_rnd+full_chroma_int,crop=${tw}:${th}:'(iw-${tw})/2':'(ih-${th})*${yRatio}'`;
            }
          }
          const activeNormalZoom = isNormalPresenterStaticLocked
            ? ''
            : normalCloseupStage || zoomStage;

          if (
            preparedOverlays.length > 0 ||
            preparedEmojis.length > 0 ||
            preparedExplainerIcons.length > 0 ||
            preparedCodedOverlays.length > 0 ||
            Boolean(normalCloseupStage) ||
            normalHasPip
          ) {
            if (normalHasPip) {
              filterParts.push(
                `[0:v:0]${scaleFilter},fps=30,format=yuv444p[v_norm]`,
                `[v_norm]split=2[v_main_raw][v_pip_raw]`,
                `[v_main_raw]format=yuv444p${activeNormalZoom}[vbase]`
              );
            } else {
              filterParts.push(`[0:v:0]${scaleFilter},fps=30,format=yuv444p${activeNormalZoom}[vbase]`);
            }

            const { parts: ovParts, lastLabel: ovLastLabel } = buildOverlayFilterChain('vbase');
            filterParts.push(...ovParts);
            const { parts: emParts, lastLabel: emLastLabel } = buildEmojiOverlayChain(
              ovLastLabel,
              emojiStartInputIdx
            );
            filterParts.push(...emParts);

            let postAssLabel = 'v_ass';
            if (preparedExplainerIcons.length > 0 || preparedCodedOverlays.length > 0) {
              filterParts.push(`[${emLastLabel}]format=yuv444p,${assFilterSpec}[v_ass]`);
              const { parts: expParts, lastLabel: expLastLabel } = buildExplainerIconChain(
                'v_ass',
                explainerIconStartInputIdx
              );
              filterParts.push(...expParts);
              postAssLabel = expLastLabel;
            } else {
              filterParts.push(`[${emLastLabel}]format=yuv444p,${assFilterSpec}[v_ass]`);
              postAssLabel = 'v_ass';
            }

            if (normalHasPip) {
              const ps = explainerDirectorMeta.pipSize;
              const ivs = explainerDirectorMeta.pipIntervals;
              const rawCropH = Math.round((th * 0.36) / 2) * 2;
              let cropW = Math.round((rawCropH * (ps.w / Math.max(1, ps.h))) / 2) * 2;
              let cropH = rawCropH;
              if (cropW > tw) {
                cropW = Math.max(32, Math.round((tw * 0.85) / 2) * 2);
                cropH = Math.min(
                  th,
                  Math.max(32, Math.round((cropW * (ps.h / Math.max(1, ps.w))) / 2) * 2)
                );
              }
              const cropX = Math.max(0, Math.round((tw - cropW) / 2));
              const cropY = Math.max(0, Math.min(th - cropH, Math.round(th * 0.02)));

              const pipMaskInputIdx =
                explainerIconStartInputIdx +
                preparedExplainerIcons.length +
                preparedCodedOverlays.length;
              const pipEnable = ivs
                .map((iv) => `between(t,${iv.start.toFixed(3)},${iv.end.toFixed(3)})`)
                .join('+');
              let pipXExpr = String(ivs[ivs.length - 1].x);
              let pipYExpr = String(ivs[ivs.length - 1].y);
              for (let i = ivs.length - 2; i >= 0; i--) {
                const sStr = ivs[i].start.toFixed(3);
                const eStr = ivs[i].end.toFixed(3);
                pipXExpr = `if(between(t,${sStr},${eStr}),${ivs[i].x},${pipXExpr})`;
                pipYExpr = `if(between(t,${sStr},${eStr}),${ivs[i].y},${pipYExpr})`;
              }

              const pipMaskDurStr = (Math.max(1, videoDuration) + 1.0).toFixed(2);
              filterParts.push(
                `[${pipMaskInputIdx}:v]format=gray,loop=loop=-1:size=1:start=0,fps=30,trim=duration=${pipMaskDurStr},setpts=PTS-STARTPTS[pip_mask]`,
                `[v_pip_raw]crop=${cropW}:${cropH}:${cropX}:${cropY},scale=${ps.w}:${ps.h}:flags=lanczos+accurate_rnd+full_chroma_int,format=rgba[v_pip_sq]`,
                `[v_pip_sq][pip_mask]alphamerge,scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuva444p[v_pip]`,
                `[${postAssLabel}][v_pip]overlay=x='${pipXExpr}':y='${pipYExpr}':enable='${pipEnable}':eof_action=pass:shortest=0:format=yuv444,scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p[vout]`
              );
            } else {
              filterParts.push(
                `[${postAssLabel}]scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p[vout]`
              );
            }

            preparedOverlays.forEach((ov) => {
              if (ov.kind === 'video') {
                ffmpegArgs.push('-stream_loop', '-1', '-i', ov.filePath);
              } else {
                ffmpegArgs.push('-threads', '1', '-i', ov.filePath);
              }
            });
            preparedEmojis.forEach((em) => {
              ffmpegArgs.push('-threads', '1', '-i', em.filePath);
            });
            preparedExplainerIcons.forEach((ic) => {
              ffmpegArgs.push('-threads', '1', '-i', ic.filePath);
            });
            preparedCodedOverlays.forEach((cm) => {
              ffmpegArgs.push('-threads', '1', '-i', cm.filePath);
            });
            if (normalHasPip && pipMaskPath) {
              ffmpegArgs.push('-threads', '1', '-i', pipMaskPath);
            }
          } else {
            const fpsPrefix = activeNormalZoom ? ',fps=30' : '';
            filterParts.push(
              `[0:v:0]${scaleFilter}${fpsPrefix},format=yuv444p${activeNormalZoom},${assFilterSpec},scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p[vout]`
            );
          }

          if (hasSfx) {
            const sfxInputIdx =
              explainerIconStartInputIdx +
              preparedExplainerIcons.length +
              preparedCodedOverlays.length +
              (normalHasPip ? 1 : 0);
            ffmpegArgs.push('-i', sfxWavPath);
            if (hasSourceAudio) {
              filterParts.push(
                `[0:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a0]`,
                `[${sfxInputIdx}:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a1]`,
                `[a0][a1]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`
              );
            } else {
              filterParts.push(
                `[${sfxInputIdx}:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[aout]`
              );
            }
          }

          const audioMaps = hasSfx
            ? ['-map', '[aout]']
            : (hasSourceAudio ? ['-map', '0:a:0'] : ['-map', '0:a:0?']);

          ffmpegArgs.push(
            '-filter_complex', filterParts.join(';'),
            '-map', '[vout]', ...audioMaps,
            '-sws_flags', 'lanczos+accurate_rnd+full_chroma_int',
            '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.1',
            '-preset', 'veryfast', '-crf', '15', '-aq-mode', '2', '-threads', '0', '-r', '30', '-g', '60',
            '-pix_fmt', 'yuv420p',
            '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
            '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
            '-shortest',
            '-movflags', '+faststart',
            outputPath
          );

          if (asyncJobId) {
            updateRenderJob(asyncJobId, { progress: 55, stage: 'rendering_video' });
          }
          await runFfmpegRender(ffmpegArgs, {
            durationSec: videoDuration,
            onProgress: (pct) => {
              if (asyncJobId) updateRenderJob(asyncJobId, { progress: pct, stage: 'rendering_video' });
            },
          });
        }
      } finally {
        if (ringRgbaPath) try { if (fs.existsSync(ringRgbaPath)) fs.unlinkSync(ringRgbaPath); } catch {}
        for (const ovPath of tempOverlayPaths) {
          try { if (fs.existsSync(ovPath)) fs.unlinkSync(ovPath); } catch {}
        }
        for (const bgPath of tempBgPaths) {
          try { if (fs.existsSync(bgPath)) fs.unlinkSync(bgPath); } catch {}
        }
        for (const expPath of tempExplainerPaths) {
          try { if (fs.existsSync(expPath)) fs.unlinkSync(expPath); } catch {}
        }
        if (sfxWavPath) try { if (fs.existsSync(sfxWavPath)) fs.unlinkSync(sfxWavPath); } catch {}
      }

      try { fs.unlinkSync(assPath); } catch {}
      if (tempUploadPath) try { fs.unlinkSync(tempUploadPath); } catch {}

      if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size === 0) {
        throw new Error('Video rendering failed on server.');
      }

      scheduleFileCleanup(outputPath, 30 * 60 * 1000);

      // Back up rendered output to Cloudflare R2 (when configured) so downloads succeed across multi-instance Cloud Run requests
      if (isR2Configured()) {
        const r2RenderedKey = `rendered/rendered_${renderId}.mp4`;
        try {
          await uploadFileToR2(outputPath, r2RenderedKey, 'video/mp4');
          setTimeout(() => {
            void deleteR2Object(r2RenderedKey);
          }, 60 * 60 * 1000);
        } catch (r2UploadErr: any) {
          console.warn('[R2] Rendered output backup failed (non-fatal):', r2UploadErr?.message || r2UploadErr);
        }
      }

      if (asyncJobId) {
        updateRenderJob(asyncJobId, { progress: 92, stage: 'finalizing' });
      }
      const keyPool = getGroqKeyPool();
      const aiMetadata = await generateAiVideoMetadata(words, keyPool);

      const fileTs = Date.now();
      const outFilename = `playvear_labs_${fileTs}.mp4`;
      const finalPayload = {
        success: true as const,
        videoId: `rendered_${renderId}`,
        filename: outFilename,
        downloadUrl: `/api/download?id=rendered_${renderId}&name=${outFilename}`,
        previewUrl: `/api/video?id=rendered_${renderId}`,
        metadata: aiMetadata,
      };
      if (asyncJobId) {
        updateRenderJob(asyncJobId, {
          status: 'completed',
          progress: 100,
          stage: 'completed',
          result: finalPayload,
        });
      } else {
        responseSent = true;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(finalPayload));
      }
        } catch (pipeErr: any) {
          console.error('Render pipeline error:', pipeErr);
          try { if (fs.existsSync(assPath)) fs.unlinkSync(assPath); } catch {}
          try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch {}
          if (tempUploadPath) try { if (fs.existsSync(tempUploadPath)) fs.unlinkSync(tempUploadPath); } catch {}
          const msg = pipeErr instanceof Error ? pipeErr.message : String(pipeErr);
          const code = msg.includes('not found')
            ? 'AC_RENDER_SOURCE_MISSING'
            : pipeErr?.code || 'AC_FFMPEG_RENDER_FAILED';
          if (asyncJobId) {
            updateRenderJob(asyncJobId, {
              status: 'failed',
              stage: 'failed',
              errorCode: String(code),
              error: msg,
            });
          } else {
            throw pipeErr;
          }
        }
      };

      if (asyncJobId) {
        singleRenderQueue.enqueueAsync(asyncJobId, executeRenderPipeline);
        return;
      }
      await singleRenderQueue.enqueueSync(`sync_${renderId}`, executeRenderPipeline);
    } catch (err: any) {
      console.error('Render error:', err);
      try { if (fs.existsSync(assPath)) fs.unlinkSync(assPath); } catch {}
      try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch {}
      if (tempUploadPath) try { if (fs.existsSync(tempUploadPath)) fs.unlinkSync(tempUploadPath); } catch {}
      const msg = err instanceof Error ? err.message : String(err);
      const code = msg.includes('not found')
        ? 'AC_RENDER_SOURCE_MISSING'
        : err?.code || 'AC_FFMPEG_RENDER_FAILED';
      if (!responseSent && !res.writableEnded) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, errorCode: String(code), error: msg }));
      }
    }
  });
}
