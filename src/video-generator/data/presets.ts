import { PresetPresenter } from '../types';

export const PRESET_PRESENTERS: PresetPresenter[] = [
  {
    id: 'bd-tv-anchor',
    name: 'Rakib Hasan',
    banglaName: 'Rakib Hasan',
    title: 'TV Presenter',
    role: 'TV News Anchor',
    imagePath: '/presets/bd-tv-anchor.webp',
    recommendedPrompt:
      'Keep the reference photo subject, face, teeth, smile, clothing, and background 100% identical and unchanged. Maintain natural speech cadence, subtle eye blinks, clean mouth articulation, and realistic head motion with perfect audio lip-sync.',
    audioName: 'TV Presenter Bulletin (12s)',
    audioStyle: 'anchor',
    duration: 12,
  },
  {
    id: 'bd-keynote-speaker',
    name: 'Sharmin Akter',
    banglaName: 'Sharmin Akter',
    title: 'Keynote Speaker',
    role: 'Summit Keynote Speaker',
    imagePath: '/presets/bd-keynote-speaker.webp',
    recommendedPrompt:
      'Preserve the subject facial features, teeth, warm smile, and clothing exactly as shown in the reference image. Deliver a compelling, realistic keynote presentation with authentic head movements, natural blinks, and flawless lip-sync.',
    audioName: 'Keynote Speaker Speech (12s)',
    audioStyle: 'anchor',
    duration: 12,
  },
  {
    id: 'bd-tech-reviewer',
    name: 'Taniya Rahman',
    banglaName: 'Taniya Rahman',
    title: 'Tech Reviewer',
    role: 'Tech Host & Reviewer',
    imagePath: '/presets/bd-tech-reviewer.webp',
    recommendedPrompt:
      'Maintain 100% consistency with the reference image face, hair, outfit, and background. Present an engaging, high-energy tech review with vivid facial expressions, natural gestures, and crisp lip-sync matching the audio.',
    audioName: 'Tech Reviewer Podcast (12s)',
    audioStyle: 'creator',
    duration: 12,
  },
  {
    id: 'us-street-creator',
    name: 'Marcus Vance',
    banglaName: 'Marcus Vance',
    title: 'Street Creator',
    role: 'US Street Vlogger',
    imagePath: '/presets/us-street-creator.webp',
    recommendedPrompt:
      'Keep the creator, facial expressions, outfit, lapel mic, phone setup, and American city sidewalk background 100% consistent with the reference image. Deliver an engaging on-the-street vlog monologue with natural eye contact, expressive mouth movement, and accurate audio lip-sync.',
    audioName: 'Street Vlog Narration (12s)',
    audioStyle: 'creator',
    duration: 12,
  },
  {
    id: 'bd-greenscreen-boy',
    name: 'Arafat Rahman',
    banglaName: 'Arafat Rahman',
    title: 'Green Screen',
    role: 'Green Screen Presenter',
    imagePath: '/presets/bd-greenscreen-boy.webp',
    recommendedPrompt:
      'Keep the young presenter face, hair, expression, dark polo shirt, and solid green screen studio background 100% identical and distortion-free. Deliver natural spoken narration with steady eye contact, subtle head motion, natural blinks, and accurate audio lip-sync.',
    audioName: 'Green Screen Vlog (12s)',
    audioStyle: 'creator',
    duration: 12,
  },
];

export const STUDIO_BACKDROP = '/presets/studio-backdrop.webp';

export const PROMPT_PRESETS = [
  {
    label: 'TV News Bulletin',
    bangla: 'TV News Bulletin',
    prompt:
      'Keep the reference subject face, clothes, and studio setting 100% identical and distortion-free. Deliver an articulate, professional news bulletin with steady eye contact, natural blinks, and precise audio lip-sync.',
  },
  {
    label: 'Creator Studio & Podcast',
    bangla: 'Creator Podcast',
    prompt:
      'Preserve the core character facial structure, outfit, and studio backdrop completely. Produce an engaging podcast host video with warm facial expressions, conversational cadence, and fluid lip-sync.',
  },
  {
    label: 'Corporate Product Review',
    bangla: 'Product Review',
    prompt:
      'Maintain exact facial likeness, apparel, and background. Deliver a confident product review with an inviting smile, dynamic head tilts, and realistic speech articulation aligned with the audio.',
  },
];

export const SUPPORTED_MODELS = [
  {
    id: 'heygen/heygen-video/reference-to-video',
    name: 'PlayVear AI Presenter Video',
    badge: 'Recommended · Gold Standard',
    costPerSec768p: 0.02,
    costPerSec1080p: 0.06,
    description: 'Best-in-class character preservation, lip-sync, and facial emotion for business and news presenters.',
  },
  {
    id: 'minimax/h3-max-turbo/image-to-video',
    name: 'MiniMax H3 Max Turbo',
    badge: 'Fast & Cinematic',
    costPerSec768p: 0.026,
    costPerSec1080p: 0.052,
    description: 'High-speed cinematic motion and lighting dynamics with rich physical simulation.',
  },
  {
    id: 'bytedance/seedance-2.5/us/reference-to-video',
    name: 'ByteDance Seedance 2.5',
    badge: 'Multi-Reference Pro',
    costPerSec768p: 0.5676,
    costPerSec1080p: 1.396,
    description: 'Supports up to 30 images and 10 audio references for deep complex scene composition.',
  },
];
