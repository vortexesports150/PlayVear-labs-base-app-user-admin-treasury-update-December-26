import { Groq } from 'groq-sdk';
import { WordItem } from '../types';
import { getGroqKeys } from './aiCaptionDirector';

export type AiZoomType = 'punch_in' | 'slow_push';

export interface AiZoomSegment {
  start: number;
  end: number;
  type: AiZoomType;
  peakScale: number;
  reason?: string;
}

interface RawZoomResponse {
  segments?: Array<{
    start?: number;
    end?: number;
    type?: string;
    peakScale?: number;
    reason?: string;
  }>;
}

const ZOOM_MODELS_TO_TRY = [
  'openai/gpt-oss-20b',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'llama-3.3-70b-versatile',
];

function overlapsAnyOverlay(
  start: number,
  end: number,
  overlays: Array<{ start: number; end: number }>,
  margin = 0.2
): boolean {
  for (const ov of overlays) {
    const os = Math.max(0, Number(ov.start) - margin);
    const oe = Number(ov.end) + margin;
    if (start < oe && end > os) {
      return true;
    }
  }
  return false;
}

function normalizeZoomSegments(
  rawSegments: RawZoomResponse['segments'],
  videoDuration: number,
  overlays: Array<{ start: number; end: number }>
): AiZoomSegment[] {
  if (!Array.isArray(rawSegments) || rawSegments.length === 0 || videoDuration < 2) {
    return [];
  }

  const maxEnd = Math.max(2, videoDuration - 0.15);
  const candidates: AiZoomSegment[] = [];

  for (const item of rawSegments) {
    if (!item) continue;
    let start = Number(item.start);
    let end = Number(item.end);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;

    start = Math.max(0.05, Math.min(maxEnd - 1.2, start));
    end = Math.min(maxEnd, Math.max(start + 1.4, end));
    if (end - start > 3.6) {
      end = start + 3.6;
    }
    if (end - start < 1.25) continue;

    if (overlapsAnyOverlay(start, end, overlays, 0.18)) continue;

    const type: AiZoomType = item.type === 'slow_push' ? 'slow_push' : 'punch_in';
    const defaultPeak = type === 'slow_push' ? 1.11 : 1.15;
    const rawScale = Number(item.peakScale);
    const peakScale = Number.isFinite(rawScale)
      ? Math.max(1.08, Math.min(1.2, rawScale))
      : defaultPeak;

    candidates.push({
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      type,
      peakScale: Number(peakScale.toFixed(3)),
      reason: typeof item.reason === 'string' ? item.reason.slice(0, 60) : undefined,
    });
  }

  candidates.sort((a, b) => a.start - b.start);

  const accepted: AiZoomSegment[] = [];
  const minCooldown = 2.0;
  const maxSegments = Math.max(2, Math.min(12, Math.ceil(videoDuration / 5.5)));

  for (const seg of candidates) {
    if (accepted.length >= maxSegments) break;
    const prev = accepted[accepted.length - 1];
    if (prev && seg.start < prev.end + minCooldown) {
      continue;
    }
    accepted.push(seg);
  }

  return accepted;
}

function buildHeuristicZoomFallback(
  words: WordItem[],
  videoDuration: number,
  overlays: Array<{ start: number; end: number }>
): AiZoomSegment[] {
  const dur = Math.max(
    videoDuration || 0,
    words.length > 0 ? Number(words[words.length - 1]?.end) || 0 : 0
  );
  if (dur < 2.2) return [];

  const raw: NonNullable<RawZoomResponse['segments']> = [];

  // 1. Hook punch-in right at the start if clear of overlays
  raw.push({
    start: 0.15,
    end: Math.min(2.4, dur - 0.3),
    type: 'punch_in',
    peakScale: 1.14,
    reason: 'opening_hook',
  });

  // 2. Scan transcript for sentence boundaries, questions, numbers, or spaced beats
  const sentenceRe = /[।?!.,]$|\d|[০-৯]/;
  let lastPickedEnd = 2.4;

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const ws = Number(w.start) || 0;
    const we = Number(w.end) || ws + 0.4;
    if (ws < lastPickedEnd + 3.2) continue;

    const text = (w.word || '').trim();
    const nextW = words[i + 1];
    const gapAfter = nextW ? (Number(nextW.start) || we) - we : 0;
    const isStrongCue = sentenceRe.test(text) || gapAfter >= 0.35 || ws - lastPickedEnd >= 6.5;

    if (isStrongCue) {
      const segStart = Math.max(0.2, ws - 0.15);
      const segEnd = Math.min(dur - 0.25, segStart + (raw.length % 2 === 1 ? 2.6 : 1.9));
      if (segEnd - segStart >= 1.35 && !overlapsAnyOverlay(segStart, segEnd, overlays, 0.2)) {
        raw.push({
          start: segStart,
          end: segEnd,
          type: raw.length % 2 === 1 ? 'slow_push' : 'punch_in',
          peakScale: raw.length % 2 === 1 ? 1.11 : 1.15,
          reason: 'emphasis_beat',
        });
        lastPickedEnd = segEnd;
      }
    }
  }

  return normalizeZoomSegments(raw, dur, overlays);
}

function safeParseZoomJson(text: string): RawZoomResponse | null {
  if (!text) return null;
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const direct = JSON.parse(cleaned);
    if (direct && Array.isArray(direct.segments)) return direct as RawZoomResponse;
  } catch {}
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const obj = JSON.parse(match[0].replace(/,\s*([\]}])/g, '$1'));
      if (obj && Array.isArray(obj.segments)) return obj as RawZoomResponse;
    } catch {}
  }
  return null;
}

export async function generateAiZoomPlan(params: {
  words: WordItem[];
  videoDuration: number;
  overlays?: Array<{ start: number; end: number }>;
  userKey?: string;
}): Promise<AiZoomSegment[]> {
  const { words, videoDuration, userKey } = params;
  const overlays = Array.isArray(params.overlays) ? params.overlays : [];

  const cleanWords = (words || [])
    .map((w, idx) => ({
      id: w.id || `w_${idx}`,
      word: (w.word || '').replace(/\uFFFD/g, '').trim(),
      start: Number((Number(w.start) || 0).toFixed(2)),
      end: Number((Number(w.end) || (Number(w.start) || 0) + 0.35).toFixed(2)),
    }))
    .filter((w) => w.word.length > 0);

  const effectiveDuration = Math.max(
    Number(videoDuration) || 0,
    cleanWords.length > 0 ? cleanWords[cleanWords.length - 1].end : 0
  );

  if (effectiveDuration < 2.0) return [];
  if (cleanWords.length < 3) {
    return buildHeuristicZoomFallback(cleanWords, effectiveDuration, overlays);
  }

  let keyPool: string[] = [];
  try {
    keyPool = getGroqKeys(userKey);
  } catch {
    return buildHeuristicZoomFallback(cleanWords, effectiveDuration, overlays);
  }

  const transcriptLines = cleanWords
    .slice(0, 350)
    .map((w) => `"${w.word}" (${w.start}s-${w.end}s)`)
    .join(' ');

  const overlayLines =
    overlays.length > 0
      ? `\nACTIVE OVERLAYS (STRICTLY DO NOT ZOOM DURING THESE TIMES): ${overlays
          .map((o) => `[${o.start.toFixed(2)}s-${o.end.toFixed(2)}s]`)
          .join(', ')}`
      : '';

  const targetCountMin = Math.max(2, Math.floor(effectiveDuration / 9));
  const targetCountMax = Math.max(targetCountMin + 1, Math.min(10, Math.ceil(effectiveDuration / 5.5)));

  const systemInstruction = `You are a viral short-form video editor (Reels / TikTok / YouTube Shorts).
Select the best semantic camera zoom moments for a talking-head video based on the spoken Bengali/English transcript.

ZOOM SELECTION RULES:
1. Choose ${targetCountMin} to ${targetCountMax} zoom moments across the ${effectiveDuration.toFixed(1)}s video.
2. Zoom ONLY on high-retention moments:
   - Opening hook (first 0.1s–2.5s if strong hook statement)
   - Key numbers, statistics, percentages, money amounts, dates
   - Questions, surprising revelations, warnings, "secret/trick" reveals
   - Strong emotional emphasis, comparisons, or Call-To-Action (CTA)
3. Each segment duration MUST be between 1.4s and 3.4s.
4. Leave AT LEAST 2.2s gap (cooldown) between the end of one zoom and the start of the next zoom so the video feels natural, never dizzy.
5. NEVER overlap with any ACTIVE OVERLAYS interval.
6. Types:
   - "punch_in": snappy zoom-in (peakScale 1.13 to 1.18) for hooks, numbers, punchlines, questions.
   - "slow_push": gradual tension push-in (peakScale 1.09 to 1.13) for storytelling buildup or CTA.

Return ONLY valid JSON matching:
{
  "segments": [
    { "start": number, "end": number, "type": "punch_in" | "slow_push", "peakScale": number, "reason": "short_tag" }
  ]
}`;

  const prompt = `Video duration: ${effectiveDuration.toFixed(2)}s.${overlayLines}\nTimestamped transcript:\n${transcriptLines}`;

  for (const apiKey of keyPool) {
    const groq = new Groq({ apiKey });
    let candidateModels = [...ZOOM_MODELS_TO_TRY];
    try {
      const listed = await groq.models.list();
      const activeIds = (listed.data || [])
        .map((m: any) => String(m?.id || ''))
        .filter((id) => id && !/whisper|tts|guard|playai|orpheus|safeguard|prompt-guard/i.test(id));
      if (activeIds.length > 0) {
        const pref = ZOOM_MODELS_TO_TRY.filter((id) => activeIds.includes(id));
        const extra = activeIds.filter((id) => !ZOOM_MODELS_TO_TRY.includes(id)).slice(0, 3);
        const merged = [...pref, ...extra];
        if (merged.length > 0) candidateModels = merged;
      }
    } catch {}

    for (const model of candidateModels) {
      try {
        const isGptOss = model.startsWith('openai/gpt-oss');
        const msgs = [
          { role: 'system' as const, content: systemInstruction },
          { role: 'user' as const, content: prompt },
        ];
        let rawText = '';
        try {
          const completion = await groq.chat.completions.create({
            model,
            messages: msgs,
            response_format: { type: 'json_object' },
            temperature: 0.2,
            max_tokens: 2048,
            ...(isGptOss ? { reasoning_effort: 'low' as any } : {}),
          });
          rawText = (completion.choices[0]?.message?.content ?? '').trim();
        } catch (innerErr: any) {
          const st = innerErr?.status || innerErr?.statusCode;
          const code = innerErr?.error?.code || innerErr?.code;
          if (st === 400 && code !== 'model_not_found') {
            const retryCompletion = await groq.chat.completions.create({
              model,
              messages: msgs,
              temperature: 0.2,
              max_tokens: 2048,
            });
            rawText = (retryCompletion.choices[0]?.message?.content ?? '').trim();
          } else {
            throw innerErr;
          }
        }
        const parsed = safeParseZoomJson(rawText);
        if (parsed?.segments) {
          const normalized = normalizeZoomSegments(parsed.segments, effectiveDuration, overlays);
          if (normalized.length > 0) {
            return normalized;
          }
        }
      } catch (err: any) {
        const status = err?.status || err?.statusCode;
        if (status === 429 || status === 401) {
          break; // Switch to next Groq API key
        }
      }
    }
  }

  return buildHeuristicZoomFallback(cleanWords, effectiveDuration, overlays);
}

/**
 * Generates an FFmpeg filter chain performing smooth frame-evaluated dynamic zoom & upper-center face-safe crop.
 * Must be placed AFTER base scaleFilter/fps=30/yuv420p and BEFORE overlays/ring/subtitles.
 */
export function buildDynamicZoomFilter(
  segments: AiZoomSegment[],
  tw: number,
  th: number,
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:5' = '9:16'
): string {
  if (!Array.isArray(segments) || segments.length === 0) {
    return '';
  }

  // Nest from last segment to first: if(between(t,s,e), segZoomExpr, fallback)
  let expr = '0';
  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i];
    const s = seg.start;
    const e = seg.end;
    const span = e - s;
    if (span < 0.8) continue;

    const bonus = Math.max(0.06, Math.min(0.22, seg.peakScale - 1));
    const bonusStr = bonus.toFixed(4);
    const sStr = s.toFixed(2);
    const eStr = e.toFixed(2);

    let segBonusExpr = '0';
    if (seg.type === 'slow_push') {
      const outDur = Math.min(0.38, span * 0.26);
      const pushDur = Math.max(0.4, span - outDur);
      const pushEndStr = (s + pushDur).toFixed(3);
      const pushDurStr = pushDur.toFixed(3);
      const outDurStr = outDur.toFixed(3);

      // Smooth cosine ease-in across the push phase, then smooth cosine ease-out
      segBonusExpr =
        `if(lt(t,${pushEndStr}),` +
        `${bonusStr}*0.5*(1-cos(PI*(t-${sStr})/${pushDurStr})),` +
        `${bonusStr}*0.5*(1+cos(PI*(t-${pushEndStr})/${outDurStr})))`;
    } else {
      const inDur = Math.min(0.24, span * 0.22);
      const outDur = Math.min(0.32, span * 0.28);
      const midDur = Math.max(0.2, span - inDur - outDur);
      const inEndStr = (s + inDur).toFixed(3);
      const outStartStr = (e - outDur).toFixed(3);
      const inDurStr = inDur.toFixed(3);
      const midDurStr = midDur.toFixed(3);
      const outDurStr = outDur.toFixed(3);

      // Punch-in: snappy cosine ease-in to 90% peak, subtle live creep to 100%, smooth cosine ease-out
      segBonusExpr =
        `if(lt(t,${inEndStr}),` +
        `${bonusStr}*0.90*0.5*(1-cos(PI*(t-${sStr})/${inDurStr})),` +
        `if(lt(t,${outStartStr}),` +
        `${bonusStr}*(0.90+0.10*(t-${inEndStr})/${midDurStr}),` +
        `${bonusStr}*0.5*(1+cos(PI*(t-${outStartStr})/${outDurStr}))))`;
    }

    expr = `if(between(t,${sStr},${eStr}),${segBonusExpr},${expr})`;
  }

  if (expr === '0') return '';

  const yRatio = aspectRatio === '16:9' ? '0.35' : '0.32';
  return `scale=w='trunc(iw*(1+${expr})/2)*2':h='trunc(ih*(1+${expr})/2)*2':eval=frame:flags=bicubic+accurate_rnd+full_chroma_int,crop=${tw}:${th}:'(iw-${tw})/2':'(ih-${th})*${yRatio}'`;
}
