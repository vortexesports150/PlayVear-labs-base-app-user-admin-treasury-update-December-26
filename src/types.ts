export type CharacterId =
  | 'news_anchor'
  | 'attitude_boy'
  | 'nature_poet'
  | 'mystery_teller'
  | 'horror_thriller'
  | 'geopolitics_analyst'
  | 'election_campaigner'
  | 'islamic_storyteller'
  | 'village_food'
  | 'bounty'
  | 'hype_streamer'
  | 'reviewer'
  | 'caster'
  | 'pro_analyst'
  | 'comic_roaster'
  | 'vear';

export interface CharacterOption {
  id: CharacterId;
  name: string;
  role: string;
  category: string;
}

export const CHARACTERS: CharacterOption[] = [
  {
    id: 'news_anchor',
    name: '1. The TV News Anchor',
    role: 'Professional broadcast news delivery, headlines, and breaking news anchor',
    category: 'TV News Anchor & Breaking News Bulletin',
  },
  {
    id: 'attitude_boy',
    name: '2. Attitude Boy',
    role: 'High-emotion attitude and viral storytelling dialogues for TikTok and Reels',
    category: 'TikTok, Reels & Shorts Attitude Dialogue',
  },
  {
    id: 'nature_poet',
    name: '3. The Nature Poet',
    role: 'Poetic, evocative storytelling about wildlife, nature, and scenic landscapes',
    category: 'Chitra Media Nature & Folk Poetry',
  },
  {
    id: 'mystery_teller',
    name: '4. The Mystery Teller',
    role: 'Unsolved mysteries, dark facts, ancient enigmas, and cinematic suspense',
    category: 'Mayajaal Suspense & Documentary',
  },
  {
    id: 'horror_thriller',
    name: '5. Sunday Suspense',
    role: 'Spine-chilling horror stories, suspense thrillers, and immersive audio theatre',
    category: 'Horror Thriller & Sunday Suspense',
  },
  {
    id: 'geopolitics_analyst',
    name: '6. The Defense & Geopolitics Analyst',
    role: 'Global geopolitics, warfare strategy, military equipment, and defense analysis',
    category: 'Geopolitics & Military Analysis',
  },
  {
    id: 'election_campaigner',
    name: '7. Election Campaigner',
    role: 'High-energy campaign announcements, slogans, and loudspeaker delivery',
    category: 'Desi Election Miking & Loudspeaker Campaign',
  },
  {
    id: 'islamic_storyteller',
    name: '8. The Islamic & Spiritual Storyteller',
    role: 'Gentle, reflective spiritual storytelling, historical narrations, and moral insights',
    category: 'Islamic History & Spiritual Story',
  },
  {
    id: 'village_food',
    name: '9. The Village Food & Lifestyle Vlogger',
    role: 'Warm, cheerful culinary traditions, cooking, and authentic lifestyle vlogging',
    category: 'Village Cooking & Folk Lifestyle',
  },
  {
    id: 'bounty',
    name: '10. Bounty (Emotional Narrator)',
    role: 'Commanding low baritone voice with dynamic emotional control and crisp articulation',
    category: 'Cartesia Cloned Storyteller & Emotional Narrator',
  },
  {
    id: 'hype_streamer',
    name: '11. Rafi (Hype Streamer)',
    role: 'Energetic gaming live streaming, clutch adrenaline, and dynamic hype',
    category: 'Live Gaming & Hype Streamer',
  },
  {
    id: 'reviewer',
    name: '12. Alex (Social Video Reviewer)',
    role: 'Short-form social review voiceover for TikTok, Reels, and YouTube Shorts',
    category: 'Gaming & Social Media Video Review',
  },
  {
    id: 'caster',
    name: '13. Marcus (Tournament Caster)',
    role: 'High-octane esports tournament shoutcasting, live play-by-plays, and clutch shouts',
    category: 'High-Energy Esports Live Commentary',
  },
  {
    id: 'pro_analyst',
    name: '14. Tanvir (Pro Analyst)',
    role: 'Tech & gadget reviews, PC builds, game optimization, and tutorials',
    category: 'Tech Guru & Pro Gaming Analyst',
  },
  {
    id: 'comic_roaster',
    name: '15. Shuvo (Comic Roaster)',
    role: 'Satirical comedy, meme breakdowns, gameplay roasts, and entertainment commentary',
    category: 'Meme Review & Comic Satire',
  },
  {
    id: 'vear',
    name: '16. Vear (TikTok & Shorts Fast Voice)',
    role: 'High-speed, non-stop energetic voiceover for TikTok, Reels, and short videos',
    category: 'TikTok, Reels & Shorts Fast Voiceover',
  },
];

export interface VoiceGenerationResponse {
  audioBase64: string;
  mimeType: string;
  format: 'mp3' | 'wav';
  character: CharacterId;
  error?: string;
}

export type EngineMode = 'v2' | 'v3' | 'v4';

