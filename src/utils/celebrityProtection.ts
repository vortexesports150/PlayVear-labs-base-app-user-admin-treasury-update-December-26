/**
 * Celebrity Protection & Ethical Consent Verification for PlayVear AI Voice Cloning.
 * Protects public figures, national leaders, celebrities, athletes, and media personalities
 * against unauthorized deepfakes and non-consensual voice cloning.
 */

export interface CelebrityMatchResult {
  isBlocked: boolean;
  celebrityName?: string;
  category?: 'political' | 'cultural' | 'sports' | 'media' | 'musician';
  warningMessage?: string;
}

interface CelebrityEntry {
  canonicalNameBn: string;
  canonicalNameEn: string;
  category: 'political' | 'cultural' | 'sports' | 'media' | 'musician';
  keywords: string[];
}

const CELEBRITY_REGISTRY: CelebrityEntry[] = [
  // Political & National Figures
  {
    canonicalNameBn: 'শেখ হাসিনা',
    canonicalNameEn: 'Sheikh Hasina',
    category: 'political',
    keywords: ['sheikh hasina', 'hasina', 'শেখ হাসিনা', 'হাসিনা', 'শেখ মুজিব', 'sheikh mujib', 'mujibur rahman'],
  },
  {
    canonicalNameBn: 'খালেদা জিয়া',
    canonicalNameEn: 'Khaleda Zia',
    category: 'political',
    keywords: ['khaleda zia', 'khaleda', 'খালেদা জিয়া', 'খালেদা', 'তারেক রহমান', 'tarique rahman', 'tarique zia'],
  },
  {
    canonicalNameBn: 'মুহাম্মদ ইউনূস',
    canonicalNameEn: 'Muhammad Yunus',
    category: 'political',
    keywords: ['muhammad yunus', 'dr yunus', 'ড. ইউনূস', 'মুহাম্মদ ইউনূস', 'ইউনূস'],
  },
  {
    canonicalNameBn: 'ওবায়দুল কাদের',
    canonicalNameEn: 'Obaidul Quader',
    category: 'political',
    keywords: ['obaidul quader', 'quader', 'ওবায়দুল কাদের', 'কাদের ভাই'],
  },
  {
    canonicalNameBn: 'মির্জা ফখরুল',
    canonicalNameEn: 'Mirza Fakhrul',
    category: 'political',
    keywords: ['mirza fakhrul', 'মির্জা ফখরুল', 'fakhrul islam alamgir'],
  },
  // Film & Drama Celebrities
  {
    canonicalNameBn: 'শাকিব খান',
    canonicalNameEn: 'Shakib Khan',
    category: 'cultural',
    keywords: ['shakib khan', 'sakib khan', 'শাকিব খান', 'কিং খান', 'king khan'],
  },
  {
    canonicalNameBn: 'হিরো আলম',
    canonicalNameEn: 'Hero Alom',
    category: 'cultural',
    keywords: ['hero alom', 'hero alam', 'ashraful alom', 'হিরো আলম', 'আশরাফুল আলম'],
  },
  {
    canonicalNameBn: 'আফরান নিশো',
    canonicalNameEn: 'Afran Nisho',
    category: 'cultural',
    keywords: ['afran nisho', 'nisho', 'আফরান নিশো', 'নিশো'],
  },
  {
    canonicalNameBn: 'মেহজাবীন চৌধুরী',
    canonicalNameEn: 'Mehazabien Chowdhury',
    category: 'cultural',
    keywords: ['mehazabien', 'mehazabeen', 'মেহজাবীন', 'মেহজাবিন', 'মেহজাবীন চৌধুরী'],
  },
  {
    canonicalNameBn: 'চঞ্চল চৌধুরী',
    canonicalNameEn: 'Chanchal Chowdhury',
    category: 'cultural',
    keywords: ['chanchal chowdhury', 'chanchal', 'চঞ্চল চৌধুরী'],
  },
  {
    canonicalNameBn: 'মোশাররফ করিম',
    canonicalNameEn: 'Mosharraf Karim',
    category: 'cultural',
    keywords: ['mosharraf karim', 'mosharrof', 'মোশাররফ করিম', 'মোশারফ করিম'],
  },
  {
    canonicalNameBn: 'জিয়াউল ফারুক অপূর্ব',
    canonicalNameEn: 'Ziaul Faruq Apurba',
    category: 'cultural',
    keywords: ['apurba', 'ziaul faruq apurba', 'অপূর্ব'],
  },
  {
    canonicalNameBn: 'পরী মনি',
    canonicalNameEn: 'Pori Moni',
    category: 'cultural',
    keywords: ['pori moni', 'porimoni', 'পরী মনি', 'পরীমনী'],
  },
  // Sports Icons
  {
    canonicalNameBn: 'শাকিব আল হাসান',
    canonicalNameEn: 'Shakib Al Hasan',
    category: 'sports',
    keywords: ['shakib al hasan', 'shakib alhasan', 'শাকিব আল হাসান', 'সাকিব আল হাসান', 'shakib75'],
  },
  {
    canonicalNameBn: 'তামিম ইকবাল',
    canonicalNameEn: 'Tamim Iqbal',
    category: 'sports',
    keywords: ['tamim iqbal', 'তামিম ইকবাল', 'tamim'],
  },
  {
    canonicalNameBn: 'মাশরাফি বিন মুর্তজা',
    canonicalNameEn: 'Mashrafe Mortaza',
    category: 'sports',
    keywords: ['mashrafe', 'mashrafe mortaza', 'মাশরাফি', 'মাশরাফী'],
  },
  {
    canonicalNameBn: 'মুশফিকুর রহিম',
    canonicalNameEn: 'Mushfiqur Rahim',
    category: 'sports',
    keywords: ['mushfiqur rahim', 'mushfiq', 'মুশফিকুর রহিম', 'মুশফিক'],
  },
  // Music & Singers
  {
    canonicalNameBn: 'জেমস (নগর বাউল)',
    canonicalNameEn: 'James (Nagar Baul)',
    category: 'musician',
    keywords: ['james', 'nagar baul', 'জেমস', 'নগর বাউল', 'গুরু জেমস'],
  },
  {
    canonicalNameBn: 'আইয়ুব বাচ্চু',
    canonicalNameEn: 'Ayub Bachchu',
    category: 'musician',
    keywords: ['ayub bachchu', 'ayub bacchu', 'আইয়ুব বাচ্চু', 'এলআরবি', 'lrb'],
  },
  {
    canonicalNameBn: 'তাহসান খান',
    canonicalNameEn: 'Tahsan Khan',
    category: 'musician',
    keywords: ['tahsan', 'tahsan khan', 'তাহসান'],
  },
  // Media & TV Anchors
  {
    canonicalNameBn: 'হানিফ সংকেত',
    canonicalNameEn: 'Hanif Sanket',
    category: 'media',
    keywords: ['hanif sanket', 'ittyadi', 'হানিফ সংকেত', 'ইত্যাদি'],
  },
  {
    canonicalNameBn: 'মীর আফসার আলী',
    canonicalNameEn: 'Mir Afsar Ali',
    category: 'media',
    keywords: ['mir afsar ali', 'sunday suspense', 'মীর আফসার আলী', 'সানডে সাসপেন্স'],
  },
  {
    canonicalNameBn: 'সালমান মুক্তাদির / তৌহিদ আফ্রিদি / আয়মান সাদিক',
    canonicalNameEn: 'Popular Influencer',
    category: 'media',
    keywords: ['salman muqtadir', 'tawhid afridi', 'ayman sadiq', 'সালমান মুক্তাদির', 'তৌহিদ আফ্রিদি', 'আয়মান সাদিক', 'munzereen'],
  },
];

/**
 * Checks text against celebrity registry and returns whether it is blocked
 */
export function checkCelebrityProtection(text: string): CelebrityMatchResult {
  if (!text || text.trim().length === 0) {
    return { isBlocked: false };
  }

  const normalized = text.toLowerCase().trim();

  for (const entry of CELEBRITY_REGISTRY) {
    for (const kw of entry.keywords) {
      const kwLower = kw.toLowerCase();
      // Exact substring or regex boundary match
      if (normalized.includes(kwLower)) {
        return {
          isBlocked: true,
          celebrityName: `${entry.canonicalNameBn} (${entry.canonicalNameEn})`,
          category: entry.category,
          warningMessage: `⚠️ Ethics & Legal Safeguard: Cloning the voice of "${entry.canonicalNameEn}" or any public figure/celebrity without explicit written authorization is strictly prohibited. You may only clone your own authentic voice or voices with verified written authorization.`,
        };
      }
    }
  }

  return { isBlocked: false };
}

/**
 * Mandatory Consent Agreement Text for Voice Cloning
 */
export const VOICE_CLONING_CONSENT_DECLARATION = {
  title: 'Voice Ownership & Ethical Consent Agreement',
  shortDeclaration: 'I verify and declare that this is my own authentic voice or I have verified written permission from the voice owner. I will not impersonate any public figure, celebrity, or third party.',
  verificationPhrase: 'I willingly and consciously grant full authorization to clone my voice on the platform.',
  rules: [
    '1. You may only clone your authentic voice or voices you have explicit permission to use.',
    '2. Cloning voices of political leaders, celebrities, athletes, or public figures without written consent is strictly prohibited.',
    '3. Any deepfake manipulation, unauthorized impersonation, or malicious use carries full individual legal liability.',
    '4. Your cloned voice is encrypted and securely accessible only within your authenticated account.',
  ],
};
