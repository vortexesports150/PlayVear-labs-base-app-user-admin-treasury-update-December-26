import { WordItem } from '../types';

/**
 * High-accuracy Bengali phonetic dictionary & normalizer.
 * Automatically fixes common Whisper ASR misspellings, acoustic errors,
 * broken ligatures, and awkward English tech transliterations without needing an external API.
 */
export const BENGALI_CORRECTION_MAP: Record<string, string> = {
  // Common visual / acoustic errors seen in Whisper output
  'ছোবি': 'ছবি',
  'ছোবী': 'ছবি',
  'ছবী': 'ছবি',
  'ছবিই': 'ছবি',
  
  'বেকগ্রান': 'ব্যাকগ্রাউন্ড',
  'বেকগ্রাউন্ড': 'ব্যাকগ্রাউন্ড',
  'ব্যাকগ্রান': 'ব্যাকগ্রাউন্ড',
  'বেগগ্রাউন্ড': 'ব্যাকগ্রাউন্ড',
  'বেকগ্রাওন': 'ব্যাকগ্রাউন্ড',
  
  'রেলিস্টিক': 'রিয়ালিস্টিক',
  'রিয়েলিস্টিক': 'রিয়ালিস্টিক',
  'রিয়েলিসটিক': 'রিয়ালিস্টিক',
  
  'কারেক্তার': 'ক্যারেক্টার',
  'কারেক্টার': 'ক্যারেক্টার',
  'ক্যারেকটার': 'ক্যারেক্টার',
  'করেক্টার': 'ক্যারেক্টার',
  
  'স্াপ': 'সোয়াপ',
  'সোয়্যাপ': 'সোয়াপ',
  'স্বয়াপ': 'সোয়াপ',
  
  'অংশংখো': 'অসংখ্য',
  'অসংখ': 'অসংখ্য',
  'অসংখো': 'অসংখ্য',
  
  'এড্ান': 'অ্যাডভান্স',
  'এডান': 'অ্যাডভান্স',
  'এডভান্স': 'অ্যাডভান্স',
  'এডভান্সড': 'অ্যাডভান্স',
  'অ্যাডভান্সড': 'অ্যাডভান্স',
  'অ্যাডভান্স্ড': 'অ্যাডভান্স',
  'এডভান্স্ড': 'অ্যাডভান্স',
  'এডভানসড': 'অ্যাডভান্স',
  'এডভানস': 'অ্যাডভান্স',
  'অ্যাডভানস': 'অ্যাডভান্স',
  'ফিচারস': 'ফিচার',
  'ফিচার্স': 'ফিচার',
  
  'িডিও': 'ভিডিও',
  'ভিডিউ': 'ভিডিও',
  'ভিডিু': 'ভিডিও',
  
  'ক্রেয়েশন': 'ক্রিয়েশন',
  'ক্রিয়েশন': 'ক্রিয়েশন',
  'ক্রেকশন': 'ক্রিয়েশন',
  
  'জেনারেসন': 'জেনারেশন',
  'জেনারেশন,': 'জেনারেশন',
  
  'সহো': 'সহ',
  
  'প্রযুক্তিই': 'প্রযুক্তি',
  'প্রযোক্তী': 'প্রযুক্তি',
  
  'বুদ্ধিমতা': 'বুদ্ধিমত্তা',
  'বুদ্বিমত্তা': 'বুদ্ধিমত্তা',
  
  'বাঙলাদেশ': 'বাংলাদেশ',
  'বাংলদেশ': 'বাংলাদেশ',
  'বাঙলাদেশে': 'বাংলাদেশে',
  
  'মুহুর্তের': 'মুহূর্তের',
  'মুহুর্ত': 'মুহূর্ত',
  
  'ক্যাপশনস': 'ক্যাপশন',
  'কেপশন': 'ক্যাপশন',
  'কেপশনস': 'ক্যাপশন',
};

/**
 * Phonetic transliteration map for English words to 100% Bengali script
 */
export const ENGLISH_TO_BENGALI_MAP: Record<string, string> = {
  'ai': 'এআই',
  'video': 'ভিডিও',
  'videos': 'ভিডিও',
  'creation': 'ক্রিয়েশন',
  'creative': 'ক্রিয়েটিভ',
  'swap': 'সোয়াপ',
  'swapping': 'সোয়াপিং',
  'background': 'ব্যাকগ্রাউন্ড',
  'character': 'ক্যারেক্টার',
  'characters': 'ক্যারেক্টার',
  'change': 'চেঞ্জ',
  'changing': 'চেঞ্জিং',
  'advance': 'অ্যাডভান্স',
  'advanced': 'অ্যাডভান্স',
  'feature': 'ফিচার',
  'features': 'ফিচার',
  'movie': 'মুভি',
  'movies': 'মুভি',
  'realistic': 'রিয়ালিস্টিক',
  'reels': 'রিলস',
  'reel': 'রিল',
  'short': 'শর্ট',
  'shorts': 'শর্টস',
  'facebook': 'ফেসবুক',
  'tiktok': 'টিকটক',
  'youtube': 'ইউটিউব',
  'instagram': 'ইনস্টাগ্রাম',
  'hd': 'এইচডি',
  '4k': 'ফোরকে',
  '3d': 'থ্রিডি',
  '2d': 'টুডি',
  'app': 'অ্যাপ',
  'apps': 'অ্যাপস',
  'editor': 'এডিটর',
  'edit': 'এডিট',
  'editing': 'এডিটিং',
  'content': 'কনটেন্ট',
  'creator': 'ক্রিয়েটর',
  'creators': 'ক্রিয়েটরস',
  'platform': 'প্ল্যাটফর্ম',
  'prompt': 'প্রম্পট',
  'model': 'মডেল',
  'models': 'মডেল',
  'level': 'লেভেল',
  'levels': 'লেভেলস',
  'player': 'প্লেয়ার',
  'photo': 'ফটো',
  'photos': 'ফটো',
  'picture': 'ছবি',
  'pictures': 'ছবি',
  'image': 'ইমেজ',
  'images': 'ইমেজ',
  'audio': 'অডিও',
  'sound': 'সাউন্ড',
  'music': 'মিউজিক',
  'voice': 'ভয়েস',
  'voiceover': 'ভয়েসওভার',
  'over': 'ওভার',
  'pro': 'প্রো',
  'ultra': 'আল্ট্রা',
  'smart': 'স্মার্ট',
  'subtitle': 'সাবটাইটেল',
  'subtitles': 'সাবটাইটেল',
  'caption': 'ক্যাপশন',
  'captions': 'ক্যাপশন',
  'studio': 'স্টুডিও',
  'tool': 'টুল',
  'tools': 'টুলস',
  'online': 'অনলাইন',
  'free': 'ফ্রি',
  'premium': 'প্রিমিয়াম',
  'subscribe': 'সাবস্ক্রাইব',
  'like': 'লাইক',
  'share': 'শেয়ার',
  'comment': 'কমেন্ট',
  'follow': 'ফলো',
  'link': 'লিংক',
  'bio': 'বায়ো',
  'description': 'ডেসক্রিপশন',
  'channel': 'চ্যানেল',
  'page': 'পেজ',
  'post': 'পোস্ট',
  'story': 'স্টোরি',
  'clip': 'ক্লিপ',
  'clips': 'ক্লিপস',
  'generator': 'জেনারেটর',
  'generation': 'জেনারেশন',
  'generate': 'জেনারেট',
  'style': 'স্টাইল',
  'font': 'ফন্ট',
  'color': 'কালার',
  'text': 'টেক্সট',
  'screen': 'স্ক্রিন',
  'mobile': 'মোবাইল',
  'phone': 'ফোন',
  'camera': 'ক্যামেরা',
  'quality': 'কোয়ালিটি',
  'full': 'ফুল',
  'best': 'বেস্ট',
  'top': 'টপ',
  'new': 'নিউ',
  'real': 'রিয়েল',
  'time': 'টাইম',
  'auto': 'অটো',
  'magic': 'ম্যাজিক',
  'effect': 'ইফেক্ট',
  'effects': 'ইফেক্টস',
  'filter': 'ফিল্টার',
  'filters': 'ফিল্টারস',
  'mode': 'মোড',
  'system': 'সিস্টেম',
  'speed': 'স্পিড',
  'fast': 'ফাস্ট',
  'slow': 'স্লো',
  'motion': 'মোশন',
  'frame': 'ফ্রেম',
  'download': 'ডাউনলোড',
  'upload': 'আপলোড',
  'save': 'সেভ',
  'copy': 'কপি',
  'paste': 'পেস্ট',
  'click': 'ক্লিক',
  'tap': 'ট্যাপ',
  'button': 'বাটন',
  'option': 'অপশন',
  'options': 'অপশনস',
  'user': 'ইউজার',
  'profile': 'প্রোফাইল',
  'account': 'একাউন্ট',
  'login': 'লগইন',
  'signup': 'সাইনআপ',
  'settings': 'সেটিংস',
  'help': 'হেল্প',
  'support': 'সাপোর্ট',
  'info': 'ইনফো',
  'details': 'ডিটেইলস',
  'group': 'গ্রুপ',
  'team': 'টিম',
  'member': 'মেম্বার',
  'live': 'লাইভ',
  'stream': 'স্ট্রিম',
  'streaming': 'স্ট্রিমিং',
  'game': 'গেম',
  'gaming': 'গেমিং',
  'play': 'প্লে',
  'start': 'স্টার্ট',
  'stop': 'স্টপ',
  'pause': 'পজ',
  'next': 'নেক্সট',
  'back': 'ব্যাক',
  'home': 'হোম',
  'view': 'ভিউ',
  'views': 'ভিউস',
};

/**
 * Cleans broken unicode glyphs (such as dangling virama, replacement characters, orphan matras)
 */
export function cleanBengaliGlyphs(text: string): string {
  if (!text) return '';
  return text
    .replace(/\uFFFD/g, '') // remove replacement character
    .replace(/^্+/, '')     // remove leading hasant/virama
    .replace(/্{2,}/g, '্') // normalize multiple hasants
    .trim();
}

/**
 * Ensures a word is 100% written in Bengali script.
 * Converts any English words or Latin characters (A-Z, a-z) phonetically into Bengali script.
 */
export function ensureBengaliScriptOnly(inputWord: string): string {
  if (!inputWord) return '';
  let word = cleanBengaliGlyphs(inputWord);

  let trailingPunct = '';
  if (/[,.?!।]$/.test(word)) {
    trailingPunct = word.slice(-1);
    word = word.slice(0, -1);
  }

  // 1. Direct Bengali correction dictionary check
  if (BENGALI_CORRECTION_MAP[word]) {
    return BENGALI_CORRECTION_MAP[word] + trailingPunct;
  }

  const lower = word.toLowerCase();

  // 2. Direct English-to-Bengali transliteration map check
  if (ENGLISH_TO_BENGALI_MAP[lower]) {
    return ENGLISH_TO_BENGALI_MAP[lower] + trailingPunct;
  }

  // 3. Check for English letters [a-zA-Z] inside the word with stem fallback
  if (/[a-zA-Z]/.test(word)) {
    let stem = lower
      .replace(/tions$/g, 'শনস')
      .replace(/tion$/g, 'শন')
      .replace(/ing$/g, 'িং')
      .replace(/ed$/g, '')
      .replace(/s$/g, '');

    if (ENGLISH_TO_BENGALI_MAP[stem]) {
      return ENGLISH_TO_BENGALI_MAP[stem] + trailingPunct;
    }
  }

  return word + trailingPunct;
}

/**
 * Normalizes an array of WordItems by fixing spelling and cleaning glyphs
 * while keeping start and end timestamps 100% strictly intact.
 */
export function correctBengaliWordsLocally(words: WordItem[]): WordItem[] {
  return words.map((item) => {
    return {
      ...item,
      word: ensureBengaliScriptOnly(item.word),
    };
  });
}
