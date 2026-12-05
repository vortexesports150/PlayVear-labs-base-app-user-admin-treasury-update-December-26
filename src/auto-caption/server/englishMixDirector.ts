import { Groq } from 'groq-sdk';
import { WordItem } from '../types';
import { getGroqKeys } from './aiCaptionDirector';

const MIX_MODELS_TO_TRY = [
  'openai/gpt-oss-20b',
  'llama-3.3-70b-versatile',
  'meta-llama/llama-4-scout-17b-16e-instruct',
];

const LOCAL_BENGALI_TO_ENGLISH: Record<string, string> = {
  'এআই': 'AI',
  'ভিডিও': 'Video',
  'ভিডিওর': 'Video-র',
  'ভিডিওতে': 'Video-তে',
  'ভিডিওগুলো': 'Video-গুলো',
  'অডিও': 'Audio',
  'ইউটিউব': 'YouTube',
  'ইউটিউবে': 'YouTube-এ',
  'ফেসবুক': 'Facebook',
  'ফেসবুকে': 'Facebook-এ',
  'ইনস্টাগ্রাম': 'Instagram',
  'টিকটক': 'TikTok',
  'রিলস': 'Reels',
  'শর্টস': 'Shorts',
  'ক্যাপশন': 'Caption',
  'সাবটাইটেল': 'Subtitle',
  'ব্যাকগ্রাউন্ড': 'Background',
  'ক্যারেক্টার': 'Character',
  'ভাইরাল': 'Viral',
  'মোবাইল': 'Mobile',
  'মোবাইলে': 'Mobile-এ',
  'মোবাইলের': 'Mobile-এর',
  'ফোন': 'Phone',
  'ফোনে': 'Phone-এ',
  'অ্যাপ': 'App',
  'অ্যাপস': 'Apps',
  'অ্যাপে': 'App-এ',
  'ওয়েবসাইট': 'Website',
  'ওয়েবসাইট': 'Website',
  'ওয়েবসাইটে': 'Website-এ',
  'ওয়েবসাইটে': 'Website-এ',
  'ইন্টারনেট': 'Internet',
  'চ্যানেল': 'Channel',
  'সাবস্ক্রাইব': 'Subscribe',
  'ফলো': 'Follow',
  'লাইক': 'Like',
  'কমেন্ট': 'Comment',
  'শেয়ার': 'Share',
  'শেয়ার': 'Share',
  'লিংক': 'Link',
  'লিঙ্ক': 'Link',
  'টিপস': 'Tips',
  'ট্রিকস': 'Tricks',
  'আইডিয়া': 'Idea',
  'আইডিয়া': 'Idea',
  'প্রবলেম': 'Problem',
  'সলিউশন': 'Solution',
  'টাইম': 'Time',
  'ফ্রি': 'Free',
  'ফ্রিতে': 'Free-তে',
  'ক্রেডিট': 'Credit',
  'ফিচার': 'Feature',
  'ফিচার্স': 'Features',
  'আপডেট': 'Update',
  'সফটওয়্যার': 'Software',
  'সফটওয়্যার': 'Software',
  'এডিট': 'Edit',
  'এডিটিং': 'Editing',
  'গুগল': 'Google',
  'চ্যাটজিপিটি': 'ChatGPT',
  'হ্যালো': 'Hello',
  'ওয়েলকাম': 'Welcome',
  'ওয়েলকাম': 'Welcome',
  'গাইজ': 'Guys',
  'ওকে': 'OK',
  'থ্যাংকস': 'Thanks',
  'কোয়ালিটি': 'Quality',
  'কোয়ালিটি': 'Quality',
  'স্টেপ': 'Step',
  'সিস্টেম': 'System',
  'প্রসেস': 'Process',
  'রেজাল্ট': 'Result',
  'অর্ডার': 'Order',
  'অফার': 'Offer',
  'ডিসকাউন্ট': 'Discount',
  'সাপোর্ট': 'Support',
  'ক্লায়েন্ট': 'Client',
  'ক্লায়েন্ট': 'Client',
  'বিজনেস': 'Business',
  'মার্কেটিং': 'Marketing',
  'অনলাইন': 'Online',
  'অনলাইনে': 'Online-এ',
  'প্যাসিভ': 'Passive',
  'ইনকাম': 'Income',
};

function applyLocalEnglishLoanwordFallback(words: WordItem[]): WordItem[] {
  return words.map((item) => {
    const raw = (item.word || '').trim();
    if (!raw) return item;
    let body = raw;
    let trailingPunct = '';
    const punctMatch = body.match(/([,?!।.]+)$/);
    if (punctMatch) {
      trailingPunct = punctMatch[1];
      body = body.slice(0, body.length - trailingPunct.length);
    }
    const mapped = LOCAL_BENGALI_TO_ENGLISH[body];
    if (mapped) {
      return { ...item, word: `${mapped}${trailingPunct}` };
    }
    return item;
  });
}

function safeParseMixJson(text: string): Array<{ i: number; w: string }> | null {
  if (!text) return null;
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const tryObj = (s: string) => {
    try {
      const obj = JSON.parse(s);
      if (obj && Array.isArray(obj.items)) return obj.items;
      if (Array.isArray(obj)) return obj;
    } catch {}
    return null;
  };

  let res = tryObj(cleaned);
  if (res) return res;

  const match = cleaned.match(/\{[\s\S]*\}/);
  if (match) {
    res = tryObj(match[0].replace(/,\s*([\]}])/g, '$1'));
    if (res) return res;
  }
  return null;
}

/**
 * Converts spoken English words & transliterated English loanwords in a Bengali
 * transcript into clean English alphabet while keeping all Bengali words in Bengali
 * and preserving 1-to-1 word indices and timestamps.
 */
export async function convertWordsToMixedBanglaEnglish(params: {
  words: WordItem[];
  userKey?: string;
  userKey2?: string;
}): Promise<WordItem[]> {
  const { words, userKey, userKey2 } = params;
  if (!Array.isArray(words) || words.length === 0) return words;

  let keyPool: string[] = [];
  try {
    const k1 = getGroqKeys(userKey);
    keyPool = [...k1];
    if (userKey2 && userKey2.trim() && !keyPool.includes(userKey2.trim())) {
      keyPool.splice(1, 0, userKey2.trim());
    }
  } catch {
    return applyLocalEnglishLoanwordFallback(words);
  }

  const fullContext = words.map((w) => w.word).join(' ').trim();
  const BATCH_SIZE = 45;
  const output: WordItem[] = [];

  for (let bStart = 0; bStart < words.length; bStart += BATCH_SIZE) {
    const chunk = words.slice(bStart, bStart + BATCH_SIZE);
    const indexedInput = chunk.map((w, idx) => ({
      i: idx,
      w: (w.word || '').trim(),
    }));

    const prompt = `You are a bilingual Bengali + English short-form video subtitle formatter.
Convert ALL spoken English words and English loanwords (currently written in Bengali script) into crisp English alphabet, while keeping ALL genuine Bengali words in Bengali script!

Full sentence context:
"${fullContext}"

Batch tokens (indices 0 to ${chunk.length - 1}):
${JSON.stringify(indexedInput)}

STRICT 1-TO-1 RULES:
1. Return an item with exact index "i" for EVERY token 0 to ${chunk.length - 1} in ascending order so word timestamps remain 100% locked! NEVER drop, merge, or add tokens.
2. Convert EVERY spoken English word or English loanword written in Bengali into proper English spelling with natural capitalization:
   - Examples: "এআই"->"AI", "ভিডিও"->"Video", "ইউটিউব"->"YouTube", "ফেসবুক"->"Facebook", "ভাইরাল"->"Viral", "মোবাইল"->"Mobile", "ফোন"->"Phone", "টাইম"->"Time", "প্রবলেম"->"Problem", "সলিউশন"->"Solution", "আইডিয়া"->"Idea", "টিপস"->"Tips", "ফ্রি"->"Free", "অ্যাপ"->"App", "অ্যাপস"->"Apps", "এডিটিং"->"Editing", "ব্যাকগ্রাউন্ড"->"Background", "কোয়ালিটি"->"Quality", "ইনকাম"->"Income", "বিজনেস"->"Business", "অনলাইন"->"Online", "চ্যানেল"->"Channel", "সাবস্ক্রাইব"->"Subscribe", "কমেন্ট"->"Comment", "লাইক"->"Like", "শেয়ার"->"Share", "গাইজ"->"Guys", "হ্যালো"->"Hello", "ওয়েলকাম"->"Welcome", "নেক্সট"->"Next", "বেস্ট"->"Best", "টপ"->"Top", "স্কুল"->"School", "অফিস"->"Office", "সাপোর্ট"->"Support", "ক্লায়েন্ট"->"Client", "টুল"->"Tool", "সফটওয়্যার"->"Software", "রেজাল্ট"->"Result", "সিস্টেম"->"System", "প্রসেস"->"Process".
3. If an English word has a Bengali suffix attached (e.g. "ভিডিওতে", "ইউটিউবে", "মোবাইলের", "অনলাইনে", "ফ্রিতে"), format it cleanly with a hyphen like "Video-তে", "YouTube-এ", "Mobile-এর", "Online-এ", "Free-তে". English plurals like "অ্যাপস", "টুলস", "ফিচার্স" become "Apps", "Tools", "Features".
4. If two adjacent Bengali tokens are halves of ONE English compound word (like "চ্যাট" + "জিপিটি", or "ইউ" + "টিউব"), put the clean English word on the first token and the second part or keep both natural without dropping index "i".
5. Keep ALL native Bengali words (nouns, verbs, pronouns, adjectives, connectors like "আজকে", "আমরা", "বানাবো", "দেখুন", "খুব", "সহজ", "কিন্তু", "একদম", "টাকা", "মানুষ", "কাজ") 100% unchanged in Bengali script!
6. Keep original trailing punctuation (, ? ! । .) intact.

Return ONLY valid JSON:
{
  "items": [
    { "i": 0, "w": "word" }
  ]
}`;

    let chunkOutput: WordItem[] | null = null;

    keyLoop: for (const apiKey of keyPool) {
      const groq = new Groq({ apiKey });
      let candidateModels = [...MIX_MODELS_TO_TRY];
      try {
        const listed = await groq.models.list();
        const activeIds = (listed.data || [])
          .map((m: any) => String(m?.id || ''))
          .filter((id) => id && !/whisper|tts|guard|playai|orpheus|safeguard|prompt-guard/i.test(id));
        if (activeIds.length > 0) {
          const pref = MIX_MODELS_TO_TRY.filter((id) => activeIds.includes(id));
          const extra = activeIds.filter((id) => !MIX_MODELS_TO_TRY.includes(id)).slice(0, 3);
          const merged = [...pref, ...extra];
          if (merged.length > 0) candidateModels = merged;
        }
      } catch {}

      for (const model of candidateModels) {
        try {
          const isGptOss = model.startsWith('openai/gpt-oss');
          const msgs = [
            {
              role: 'system' as const,
              content:
                'You convert Bengali-transliterated English loanwords into natural English alphabet while keeping all Bengali words intact. Output strict 1-to-1 JSON only.',
            },
            { role: 'user' as const, content: prompt },
          ];
          let rawText = '';
          try {
            const completion = await groq.chat.completions.create({
              model,
              messages: msgs,
              response_format: { type: 'json_object' },
              temperature: 0.1,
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
                temperature: 0.1,
                max_tokens: 2048,
              });
              rawText = (retryCompletion.choices[0]?.message?.content ?? '').trim();
            } else {
              throw innerErr;
            }
          }
          const parsed = safeParseMixJson(rawText);
          if (parsed && parsed.length === chunk.length) {
            const byIndex = new Map<number, string>();
            for (const entry of parsed) {
              if (typeof entry?.i === 'number' && typeof entry?.w === 'string') {
                byIndex.set(entry.i, entry.w.trim());
              }
            }
            if (byIndex.size === chunk.length) {
              chunkOutput = chunk.map((orig, idx) => {
                const converted = byIndex.get(idx);
                return {
                  ...orig,
                  word: converted && converted.length > 0 ? converted : orig.word,
                };
              });
              break keyLoop;
            }
          }
        } catch (err: any) {
          const status = err?.status || err?.statusCode;
          if (status === 429 || status === 401) {
            break;
          }
        }
      }
    }

    output.push(...(chunkOutput || applyLocalEnglishLoanwordFallback(chunk)));
  }

  return output;
}
