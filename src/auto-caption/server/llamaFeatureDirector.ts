import { Groq } from 'groq-sdk';
import { EmojiPopCue, OfferCardCue, PodcastTurn, WordItem } from '../types';
import { getGroqKeys } from './aiCaptionDirector';

// Prioritize Meta Llama models on Groq as requested
export const LLAMA_MODELS_TO_TRY = [
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'llama-3.1-8b-instant',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'llama-3.3-70b-versatile',
];

export const CURATED_EMOJI_CATALOG: Record<string, { emoji: string; hints: string[] }> = {
  '1f525': { emoji: '🔥', hints: ['viral', 'fire', 'সেরা', 'আগুন', 'ভাইরাল', 'দারুণ', 'অসাধারণ', 'ক্রেজি', 'crazy', 'best', 'top', 'amazing', 'super', 'বুম', 'ধামাকা'] },
  '1f4b8': { emoji: '💸', hints: ['টাকা', 'পয়সা', 'পয়সা', 'ইনকাম', 'আয়', 'আয়', 'খরচ', 'মাস', 'income', 'earn', 'earning', 'profit', 'cash', 'taka', 'dollar', 'ডলার'] },
  '1f4b0': { emoji: '💰', hints: ['লক্ষ', 'কোটি', 'হাজার', 'ধনী', 'বড়লোক', 'বড়লোক', 'ব্যবসা', 'বিজনেস', 'money', 'rich', 'business', 'salary', 'wealth', 'million'] },
  '2705': { emoji: '✅', hints: ['সঠিক', 'ঠিক', 'অবশ্যই', 'সহজ', 'সফল', 'হয়েছে', 'হয়েছে', 'গ্যারান্টি', 'done', 'yes', 'right', 'correct', 'easy', 'ready', 'confirmed'] },
  '274c': { emoji: '❌', hints: ['ভুল', 'না', 'কখনোই', 'খারাপ', 'লস', 'লোকসান', 'নষ্ট', 'বন্ধ', 'wrong', 'mistake', 'never', 'stop', 'fail', 'avoid', 'don’t', "don't", 'fake'] },
  '1f680': { emoji: '🚀', hints: ['দ্রুত', 'শুরু', 'গ্রো', 'বাড়বে', 'বাড়বে', 'বুস্ট', 'আপডেট', 'launch', 'boost', 'grow', 'growth', 'fast', 'rocket', 'scale', 'next'] },
  '1f4a1': { emoji: '💡', hints: ['আইডিয়া', 'আইডিয়া', 'টিপস', 'ট্রিক', 'সিক্রেট', 'বুদ্ধি', 'উপায়', 'উপায়', 'কৌশল', 'idea', 'tip', 'tips', 'trick', 'secret', 'hack', 'solution'] },
  '23f0': { emoji: '⏰', hints: ['সময়', 'সময়', 'মিনিট', 'সেকেন্ড', 'ঘন্টা', 'ঘণ্টা', 'দিন', 'তাড়াতাড়ি', 'তাড়াতাড়ি', 'টাইম', 'time', 'minute', 'second', 'hour', 'deadline', 'hurry', 'today'] },
  '26a0': { emoji: '⚠️', hints: ['সতর্ক', 'সাবধান', 'বিপদ', 'সাবধানে', 'জরুরি', 'সতর্কতা', 'warning', 'alert', 'careful', 'danger', 'risk', 'important', 'notice'] },
  '1f3af': { emoji: '🎯', hints: ['লক্ষ্য', 'টার্গেট', 'ফোকাস', 'মেইন', 'আসল', 'সরাসরি', 'goal', 'target', 'focus', 'exact', 'main', 'point', 'result'] },
  '1f4f1': { emoji: '📱', hints: ['মোবাইল', 'ফোন', 'অ্যাপ', 'ফেসবুক', 'ইউটিউব', 'টিকটক', 'রিলস', 'ইনস্টাগ্রাম', 'mobile', 'phone', 'app', 'facebook', 'youtube', 'reels', 'tiktok', 'instagram'] },
  '1f4bb': { emoji: '💻', hints: ['ল্যাপটপ', 'কম্পিউটার', 'সফটওয়্যার', 'ওয়েবসাইট', 'অনলাইন', 'কোডিং', 'laptop', 'computer', 'software', 'website', 'online', 'pc', 'tool', 'capcut'] },
  '1f3a5': { emoji: '🎥', hints: ['ভিডিও', 'ক্যামেরা', 'এডিট', 'এডিটিং', 'শুটিং', 'কন্টেন্ট', 'video', 'camera', 'edit', 'editing', 'shoot', 'content', 'creator'] },
  '1f9e0': { emoji: '🧠', hints: ['এআই', 'মগজ', 'ব্রেইন', 'মাথা', 'বুদ্ধিমান', 'চিন্তা', 'রিয়েল', 'ai', 'brain', 'smart', 'think', 'mind', 'chatgpt', 'gemini'] },
  '26a1': { emoji: '⚡', hints: ['নিমেষেই', 'সাথে', 'তাত্ক্ষণিক', 'ঝটপট', 'পাওয়ার', 'শক্তি', 'স্পিড', 'instant', 'power', 'speed', 'quick', 'flash', 'auto', 'automatic'] },
  '2764': { emoji: '❤️', hints: ['ভালোবাসা', 'পছন্দ', 'প্রিয়', 'প্রিয়', 'ধন্যবাদ', 'লাভ', 'love', 'like', 'favorite', 'heart', 'thanks', 'thank'] },
  '1f62d': { emoji: '😭', hints: ['কষ্ট', 'দুঃখ', 'সমস্যা', 'প্রবলেম', 'কান্না', 'বিপদে', 'হতাশ', 'sad', 'cry', 'problem', 'issue', 'pain', 'hard', 'struggle'] },
  '1f92f': { emoji: '🤯', hints: ['অবাক', 'আশ্চর্য', 'বিশ্বাস', 'মাথা', 'শকড', 'ভয়ংকর', 'ভয়ংকর', 'wow', 'shock', 'unbelievable', 'mindblown', 'insane', 'incredible'] },
  '1f440': { emoji: '👀', hints: ['দেখুন', 'তাকান', 'খেয়াল', 'খেয়াল', 'নজর', 'লুকিয়ে', 'দেখো', 'look', 'watch', 'see', 'check', 'secret', 'hidden'] },
  '1f447': { emoji: '👇', hints: ['নিচে', 'কমেন্ট', 'লিংক', 'ফলো', 'সাবস্ক্রাইব', 'বাটন', 'ক্যাপশন', 'below', 'comment', 'link', 'follow', 'subscribe', 'bio', 'description'] },
  '2b50': { emoji: '⭐', hints: ['কোয়ালিটি', 'কোয়ালিটি', 'প্রিমিয়াম', 'প্রিমিয়াম', 'স্ট্যান্ডার্ড', 'রেটিং', 'quality', 'premium', 'star', 'pro', 'studio', 'rating'] },
  '1f4af': { emoji: '💯', hints: ['একশ', '১০০', 'সত্যি', 'রিয়েল', 'রিয়েল', 'আসল', 'পিওর', '100', 'real', 'true', 'pure', 'guarantee', 'authentic', 'exact'] },
  '1f6d2': { emoji: '🛒', hints: ['অর্ডার', 'প্রোডাক্ট', 'কিনুন', 'কেনা', 'শপ', 'দোকান', 'ডেলিভারি', 'পার্সেল', 'order', 'buy', 'product', 'shop', 'store', 'delivery', 'cart'] },
  '1f381': { emoji: '🎁', hints: ['ফ্রি', 'বিনামূল্যে', 'অফার', 'ডিসকাউন্ট', 'ছাড়', 'ছাড়', 'গিফট', 'বোনাস', 'free', 'offer', 'discount', 'gift', 'bonus', 'deal', 'promo'] },
};

function safeParseJson<T>(text: string): T | null {
  if (!text) return null;
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {}
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      return JSON.parse(match[0].replace(/,\s*([\]}])/g, '$1')) as T;
    } catch {}
  }
  return null;
}

function overlapsOverlay(
  start: number,
  end: number,
  overlays: Array<{ start: number; end: number }>,
  margin = 0.15
): boolean {
  for (const ov of overlays) {
    if (start < ov.end + margin && end > ov.start - margin) {
      return true;
    }
  }
  return false;
}

function getPool(userKey?: string, userKey2?: string): string[] {
  try {
    const base = getGroqKeys(userKey);
    if (userKey2 && userKey2.trim() && !base.includes(userKey2.trim())) {
      base.splice(1, 0, userKey2.trim());
    }
    return base;
  } catch {
    return [];
  }
}

async function runLlamaJson<T>(
  keyPool: string[],
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 2048
): Promise<T | null> {
  const effectiveTokens = Math.max(2048, maxTokens);
  const tryModel = async (groq: Groq, model: string): Promise<T | null> => {
    const isGptOss = model.startsWith('openai/gpt-oss');
    try {
      const res = await groq.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        response_format: { type: 'json_object' },
        temperature: 0.15,
        max_tokens: effectiveTokens,
        ...(isGptOss ? { reasoning_effort: 'low' as any } : {}),
      });
      const raw = (res.choices[0]?.message?.content ?? '').trim();
      return safeParseJson<T>(raw);
    } catch (err: any) {
      const status = err?.status || err?.statusCode;
      const code = err?.error?.code || err?.code;
      if (status === 400 && code !== 'model_not_found') {
        const retryRes = await groq.chat.completions.create({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.15,
          max_tokens: effectiveTokens,
        });
        const raw = (retryRes.choices[0]?.message?.content ?? '').trim();
        return safeParseJson<T>(raw);
      }
      throw err;
    }
  };

  for (const apiKey of keyPool) {
    const groq = new Groq({ apiKey });
    let models = [...LLAMA_MODELS_TO_TRY];
    try {
      const listed = await groq.models.list();
      const activeIds = (listed.data || [])
        .map((m: any) => String(m?.id || ''))
        .filter((id) => id && !/whisper|tts|guard|playai|orpheus|safeguard|prompt-guard/i.test(id));
      if (activeIds.length > 0) {
        const pref = LLAMA_MODELS_TO_TRY.filter((id) => activeIds.includes(id));
        const extra = activeIds.filter((id) => !LLAMA_MODELS_TO_TRY.includes(id)).slice(0, 3);
        const merged = [...pref, ...extra];
        if (merged.length > 0) models = merged;
      }
    } catch {}

    for (const model of models) {
      try {
        const parsed = await tryModel(groq, model);
        if (parsed) return parsed;
      } catch (err: any) {
        const status = err?.status || err?.statusCode;
        if (status === 429 || status === 401) {
          break;
        }
      }
    }
  }
  return null;
}

// ============================================================================
// #1 AUTO EMOJI POP DIRECTOR (Groq Meta Llama + Bengali/English Fallback)
// ============================================================================

function heuristicEmojiFallback(
  words: WordItem[],
  overlays: Array<{ start: number; end: number }>
): EmojiPopCue[] {
  const cues: EmojiPopCue[] = [];
  let lastEnd = -10;

  for (const w of words) {
    if (cues.length >= 12) break;
    const ws = Number(w.start) || 0;
    if (ws < lastEnd + 2.4) continue;

    const clean = (w.word || '').toLowerCase().replace(/[,?!।.\-_'"]/g, '');
    if (!clean) continue;

    let matchedCode: string | null = null;
    for (const [code, entry] of Object.entries(CURATED_EMOJI_CATALOG)) {
      if (entry.hints.some((h) => clean === h || (h.length >= 4 && clean.includes(h)))) {
        matchedCode = code;
        break;
      }
    }
    if (!matchedCode && /\d|[০-৯]/.test(clean)) {
      matchedCode = '1f3af';
    }
    if (!matchedCode) continue;

    const start = Math.max(0, ws - 0.05);
    const end = Math.max(start + 1.15, Math.min(start + 1.85, (Number(w.end) || ws + 0.4) + 0.85));
    if (overlapsOverlay(start, end, overlays, 0.15)) continue;

    cues.push({
      wordId: w.id,
      code: matchedCode,
      emoji: CURATED_EMOJI_CATALOG[matchedCode].emoji,
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
    });
    lastEnd = end;
  }

  return cues;
}

export async function generateEmojiPopPlan(params: {
  words: WordItem[];
  overlays?: Array<{ start: number; end: number }>;
  userKey?: string;
  userKey2?: string;
}): Promise<EmojiPopCue[]> {
  const { words, userKey, userKey2 } = params;
  const overlays = Array.isArray(params.overlays) ? params.overlays : [];
  if (!Array.isArray(words) || words.length === 0) return [];

  const keyPool = getPool(userKey, userKey2);
  if (keyPool.length === 0) {
    return heuristicEmojiFallback(words, overlays);
  }

  const catalogList = Object.entries(CURATED_EMOJI_CATALOG)
    .map(([code, v]) => `"${code}"=${v.emoji} (${v.hints.slice(0, 5).join(', ')})`)
    .join('\n');

  const indexedWords = words
    .slice(0, 260)
    .map((w, idx) => `[${idx}] "${w.word}" (${Number(w.start).toFixed(2)}s-${Number(w.end).toFixed(2)}s)`)
    .join('\n');

  const maxWanted = Math.max(2, Math.min(11, Math.ceil(words.length / 10)));
  const sys = `You are a viral Bengali Reels & Shorts Emoji Reaction Director.
Pick ${Math.min(maxWanted, words.length)} high-impact moments to pop a single expressive emoji above the captions.

AVAILABLE EMOJI CODES ONLY (strictly choose from these exact hex codes):
${catalogList}

RULES:
1. Return up to ${maxWanted} cues spaced cleanly (at least 2.4 seconds apart so emojis never overlap or spam the screen).
2. Match the emoji semantically to the spoken Bengali or English word at index "idx".
3. Output ONLY valid JSON:
{
  "cues": [
    { "idx": number, "code": "exact_hex_code_from_list" }
  ]
}`;

  const parsed = await runLlamaJson<{ cues?: Array<{ idx?: number; code?: string }> }>(
    keyPool,
    sys,
    `Transcript:\n${indexedWords}`,
    1200
  );

  if (parsed?.cues && Array.isArray(parsed.cues)) {
    const cues: EmojiPopCue[] = [];
    let lastEnd = -10;
    const sorted = [...parsed.cues].sort((a, b) => (a.idx ?? 0) - (b.idx ?? 0));

    for (const item of sorted) {
      if (cues.length >= 12) break;
      const idx = Number(item?.idx);
      const code = String(item?.code || '').trim().toLowerCase();
      if (!Number.isInteger(idx) || idx < 0 || idx >= words.length) continue;
      if (!CURATED_EMOJI_CATALOG[code]) continue;

      const w = words[idx];
      const ws = Number(w.start) || 0;
      if (ws < lastEnd + 2.2) continue;

      const start = Math.max(0, ws - 0.05);
      const end = Math.max(start + 1.15, Math.min(start + 1.9, (Number(w.end) || ws + 0.4) + 0.85));
      if (overlapsOverlay(start, end, overlays, 0.15)) continue;

      cues.push({
        wordId: w.id,
        code,
        emoji: CURATED_EMOJI_CATALOG[code].emoji,
        start: Number(start.toFixed(2)),
        end: Number(end.toFixed(2)),
      });
      lastEnd = end;
    }

    if (cues.length > 0) return cues;
  }

  return heuristicEmojiFallback(words, overlays);
}

// ============================================================================
// #4 F-COMMERCE PRICE & OFFER CARD DIRECTOR (Groq Meta Llama + Fallback)
// ============================================================================

function heuristicEcommerceOffers(words: WordItem[], duration?: number): OfferCardCue[] {
  const cues: OfferCardCue[] = [];
  const priceOrOfferRe =
    /(\d|[০-৯]|৳|টাকা|taka|পয়সা|ডিসকাউন্ট|ছাড়|ছাড়|অফার|ফ্রি|অর্ডার|ডেলিভারি|ক্যাশ|ইনবক্স|দাম|মাত্র|free|offer|discount|order|delivery|cash|inbox|price|off|deal|bogo)/i;

  let i = 0;
  let prevEnd = -10;
  while (i < words.length && cues.length < 8) {
    const w = words[i];
    const txt = (w.word || '').trim();
    if (!priceOrOfferRe.test(txt) || (Number(w.start) || 0) < prevEnd + 1.2) {
      i++;
      continue;
    }

    // Grab up to 3 contiguous words forming the offer phrase
    const slice = words.slice(Math.max(0, i), Math.min(words.length, i + 3));
    const headline = slice.map((s) => s.word).join(' ').replace(/[।.]+$/, '').trim();
    const start = Math.max(0, (Number(slice[0].start) || 0) - 0.08);
    const rawEnd = Number(slice[slice.length - 1].end) || start + 1.2;
    const end = Math.min(
      duration && duration > 0 ? duration : rawEnd + 2,
      Math.max(start + 1.8, rawEnd + 0.9)
    );

    let tag: OfferCardCue['tag'] = 'OFFER';
    if (/(\d|[০-৯]|৳|টাকা|দাম|price)/i.test(headline)) tag = 'PRICE';
    else if (/(%|ছাড়|ছাড়|discount|off)/i.test(headline)) tag = 'DISCOUNT';
    else if (/(অর্ডার|ইনবক্স|order|inbox|buy|কিনুন)/i.test(headline)) tag = 'ORDER';
    else if (/(ফ্রি|free|গিফট|gift|bonus|ডেলিভারি)/i.test(headline)) tag = 'BONUS';

    cues.push({
      id: `offer_${cues.length + 1}`,
      tag,
      headline: headline.slice(0, 32),
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      wordIds: slice.map((s) => s.id),
    });

    prevEnd = end;
    i += slice.length;
  }

  return cues;
}

export async function generateEcommerceOfferPlan(params: {
  words: WordItem[];
  duration?: number;
  userKey?: string;
  userKey2?: string;
}): Promise<OfferCardCue[]> {
  const { words, duration, userKey, userKey2 } = params;
  if (!Array.isArray(words) || words.length === 0) return [];

  const keyPool = getPool(userKey, userKey2);
  if (keyPool.length === 0) {
    return heuristicEcommerceOffers(words, duration);
  }

  const indexed = words
    .slice(0, 260)
    .map((w, idx) => `[${idx}] "${w.word}" (${Number(w.start).toFixed(2)}s)`)
    .join(' ');

  const sys = `You are an E-Commerce / F-Commerce Video Promo Card Director for Bangladeshi Facebook Shops.
Find every spoken Price, Discount, Bonus/Free Delivery, Special Offer, or Order Call-To-Action in the Bengali/English transcript.

RULES:
1. Reference contiguous word ranges [startIdx..endIdx] (1 to 4 words max per card) that contain price, discount, free delivery, bonus, promo offer, or order CTA.
2. Create a punchy short card "headline" (2 to 5 words max, keeping exact currency/numbers like "মাত্র ৪৯৯ টাকা!", "50% OFF", "Free Delivery", "এখনই Order করুন") and pick "tag": "PRICE" | "DISCOUNT" | "OFFER" | "ORDER" | "BONUS".
3. Cards must NOT overlap in time. Up to 8 cards max.
4. Output ONLY valid JSON:
{
  "offers": [
    { "startIdx": number, "endIdx": number, "tag": "PRICE"|"DISCOUNT"|"OFFER"|"ORDER"|"BONUS", "headline": "string", "subline": "optional short tag" }
  ]
}`;

  const parsed = await runLlamaJson<{
    offers?: Array<{
      startIdx?: number;
      endIdx?: number;
      tag?: string;
      headline?: string;
      subline?: string;
    }>;
  }>(keyPool, sys, `Transcript:\n${indexed}`, 1200);

  if (parsed?.offers && Array.isArray(parsed.offers) && parsed.offers.length > 0) {
    const validTags = new Set(['PRICE', 'DISCOUNT', 'OFFER', 'ORDER', 'BONUS']);
    const cues: OfferCardCue[] = [];
    let prevEnd = -1;

    const sorted = [...parsed.offers].sort((a, b) => (a.startIdx ?? 0) - (b.startIdx ?? 0));
    for (const item of sorted) {
      if (cues.length >= 8) break;
      const sIdx = Math.max(0, Math.min(words.length - 1, Number(item.startIdx)));
      const eIdx = Math.max(sIdx, Math.min(words.length - 1, Number(item.endIdx ?? sIdx)));
      if (!Number.isInteger(sIdx) || !Number.isInteger(eIdx)) continue;

      const slice = words.slice(sIdx, eIdx + 1);
      if (slice.length === 0) continue;

      const start = Math.max(0, (Number(slice[0].start) || 0) - 0.08);
      if (start < prevEnd + 0.25) continue;

      const lastEnd = Number(slice[slice.length - 1].end) || start + 1.0;
      const nextWordStart =
        eIdx + 1 < words.length ? Number(words[eIdx + 1].start) || lastEnd + 2 : lastEnd + 2;
      const end = Math.min(
        nextWordStart - 0.05,
        duration && duration > 0 ? duration : lastEnd + 2.5,
        Math.max(start + 1.7, lastEnd + 1.0)
      );
      if (end <= start + 0.5) continue;

      const headline = String(item.headline || slice.map((w) => w.word).join(' '))
        .trim()
        .slice(0, 34);
      if (!headline) continue;

      const rawTag = String(item.tag || 'OFFER').toUpperCase();
      const tag = (validTags.has(rawTag) ? rawTag : 'OFFER') as OfferCardCue['tag'];

      cues.push({
        id: `offer_${cues.length + 1}`,
        tag,
        headline,
        subline: typeof item.subline === 'string' ? item.subline.trim().slice(0, 26) : undefined,
        start: Number(start.toFixed(2)),
        end: Number(end.toFixed(2)),
        wordIds: slice.map((w) => w.id),
      });
      prevEnd = end;
    }

    if (cues.length > 0) return cues;
  }

  return heuristicEcommerceOffers(words, duration);
}

// ============================================================================
// #5 DUAL-SPEAKER PODCAST / INTERVIEW TURN SPLITTER (Groq Meta Llama + Fallback)
// ============================================================================

export function heuristicPodcastTurns(words: WordItem[]): PodcastTurn[] {
  if (!Array.isArray(words) || words.length === 0) return [];
  const turns: PodcastTurn[] = [];
  let curSpeaker: 1 | 2 = 1;
  let curBucket: WordItem[] = [];

  const pushBucket = () => {
    if (curBucket.length === 0) return;
    turns.push({
      id: `turn_${turns.length + 1}`,
      speaker: curSpeaker,
      wordIds: curBucket.map((w) => w.id),
      words: curBucket,
      start: Number(curBucket[0].start) || 0,
      end: Number(curBucket[curBucket.length - 1].end) || (Number(curBucket[0].start) || 0) + 0.5,
    });
    curBucket = [];
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = i > 0 ? words[i - 1] : null;
    const gap = prev ? (Number(w.start) || 0) - (Number(prev.end) || 0) : 0;
    const prevEndedSentence = prev ? /[।?!]$/.test((prev.word || '').trim()) : false;

    if (curBucket.length >= 3 && (gap >= 0.42 || (prevEndedSentence && (curBucket.length >= 6 || /\?$/.test(prev?.word || ''))))) {
      pushBucket();
      curSpeaker = curSpeaker === 1 ? 2 : 1;
    } else if (curBucket.length >= 14) {
      pushBucket();
      curSpeaker = curSpeaker === 1 ? 2 : 1;
    }
    curBucket.push(w);
  }
  pushBucket();

  return turns;
}

export async function generatePodcastSpeakerPlan(params: {
  words: WordItem[];
  userKey?: string;
  userKey2?: string;
}): Promise<PodcastTurn[]> {
  const { words, userKey, userKey2 } = params;
  if (!Array.isArray(words) || words.length === 0) return [];

  const keyPool = getPool(userKey, userKey2);
  if (keyPool.length === 0) {
    return heuristicPodcastTurns(words);
  }

  const indexed = words
    .slice(0, 320)
    .map((w, idx) => `[${idx}] "${w.word}" (${Number(w.start).toFixed(2)}s-${Number(w.end).toFixed(2)}s)`)
    .join('\n');

  const sys = `You are a Bilingual Podcast & Street Interview Dialogue Segmenter.
Split this spoken Bengali/English transcript into alternating turns between Speaker 1 (Host/Interviewer) and Speaker 2 (Guest/Respondent).

RULES:
1. Cover word indices 0 to ${words.length - 1} contiguously with ZERO gaps and ZERO overlaps!
2. Detect conversational shifts: questions, interviewer prompts ("আচ্ছা", "ভাই", "আপনি কি মনে করেন?"), answers ("হ্যাঁ", "আসলে", "আমার মতে", "ধন্যবাদ"), and pauses between sentences.
3. Each turn has "startIdx", "endIdx", and "speaker" (1 or 2).
4. Return ONLY valid JSON:
{
  "turns": [
    { "speaker": 1, "startIdx": 0, "endIdx": 5 },
    { "speaker": 2, "startIdx": 6, "endIdx": 14 }
  ]
}`;

  const parsed = await runLlamaJson<{
    turns?: Array<{ speaker?: number; startIdx?: number; endIdx?: number }>;
  }>(keyPool, sys, `Transcript:\n${indexed}`, 1600);

  if (parsed?.turns && Array.isArray(parsed.turns) && parsed.turns.length > 0) {
    const turns: PodcastTurn[] = [];
    let cursor = 0;

    const sorted = [...parsed.turns].sort((a, b) => (a.startIdx ?? 0) - (b.startIdx ?? 0));
    for (const t of sorted) {
      if (cursor >= words.length) break;
      const endIdx = Math.max(cursor, Math.min(words.length - 1, Number(t.endIdx ?? cursor)));
      const slice = words.slice(cursor, endIdx + 1);
      if (slice.length === 0) continue;

      const spk: 1 | 2 = t.speaker === 2 ? 2 : 1;
      turns.push({
        id: `turn_${turns.length + 1}`,
        speaker: spk,
        wordIds: slice.map((w) => w.id),
        words: slice,
        start: Number(slice[0].start) || 0,
        end: Number(slice[slice.length - 1].end) || (Number(slice[0].start) || 0) + 0.5,
      });
      cursor = endIdx + 1;
    }

    if (cursor < words.length && turns.length > 0) {
      const rest = words.slice(cursor);
      const last = turns[turns.length - 1];
      last.wordIds.push(...rest.map((w) => w.id));
      last.words.push(...rest);
      last.end = Number(rest[rest.length - 1].end) || last.end;
    }

    if (turns.length > 0) return turns;
  }

  return heuristicPodcastTurns(words);
}
