import React from 'react';
import {
  Sparkles,
  Flame,
  Zap,
  FileText,
  Wand2,
  Video,
  Mic,
  ShoppingBag,
  AlignLeft,
  Check,
  Lock,
  Box,
} from 'lucide-react';
import { SubtitleStyle, MotionExplainerAutoDirectorConfig } from '../types';

interface QuickStylePresetsGridProps {
  currentStyle: SubtitleStyle;
  onStyleChange: (newStyle: SubtitleStyle) => void;
  explainerDirector?: MotionExplainerAutoDirectorConfig;
  onGenerateOfferCards?: () => void;
  onSplitPodcast?: () => void;
  onAspectSelect?: (ratio: '9:16' | '4:5' | '16:9' | '1:1') => void;
  isVertical916?: boolean;
  canUse3Months?: boolean;
  canUse6MonthsVip?: boolean;
  onOpenAccessPass?: () => void;
}

interface QuickPresetCard {
  id: string;
  name: string;
  badge: string;
  badgeClass: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  colors: {
    base: string;
    active: string;
    accent?: string;
  };
  isActive: boolean;
  lockedLabel?: string;
  apply: () => void;
}

export const QuickStylePresetsGrid: React.FC<QuickStylePresetsGridProps> = ({
  currentStyle,
  onStyleChange,
  explainerDirector,
  onGenerateOfferCards,
  onSplitPodcast,
  onAspectSelect,
  isVertical916 = true,
  canUse3Months = true,
  canUse6MonthsVip = true,
  onOpenAccessPass,
}) => {
  const isHormozi =
    (!currentStyle.animationMode || currentStyle.animationMode === 'standard') &&
    currentStyle.activeColor === '#ffe600' &&
    !currentStyle.useGreenScreen &&
    !currentStyle.noCaptions;

  const isNeon =
    (!currentStyle.animationMode || currentStyle.animationMode === 'standard') &&
    currentStyle.activeColor === '#00f5d4' &&
    !currentStyle.useGreenScreen &&
    !currentStyle.noCaptions;

  const isNote = isVertical916 && currentStyle.animationMode === 'note';
  const isExplainer = currentStyle.animationMode === 'motion_explainer';
  const isGreenScreen =
    currentStyle.animationMode === 'green_screen' ||
    (Boolean(currentStyle.useGreenScreen) && !isExplainer);
  const isText3d = currentStyle.animationMode === 'text_3d' && !currentStyle.useGreenScreen;
  const isPodcast = currentStyle.animationMode === 'podcast';
  const isOffer = currentStyle.animationMode === 'ecommerce';
  const isParagraph = currentStyle.animationMode === 'paragraph';

  const cards: QuickPresetCard[] = [
    {
      id: 'hormozi',
      name: 'Viral Shorts (Hormozi)',
      badge: 'Trending',
      badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
      description: 'Bold yellow pop with thick dark outline for maximum retention & viral reach',
      icon: Flame,
      colors: { base: '#ffffff', active: '#ffe600', accent: '#05070d' },
      isActive: isHormozi,
      apply: () =>
        onStyleChange({
          ...currentStyle,
          animationMode: 'standard',
          useGreenScreen: false,
          noCaptions: false,
          fontFamily: 'Anek Bangla',
          activeColor: '#ffe600',
          baseColor: '#ffffff',
          outlineColor: '#05070d',
          outlineWidth: 5,
          glowColor: '#ffe600',
          glowSize: 0,
          highlightStyle: 'pop',
          glowEffect: 'stroke',
          wordsPerScreen: 2,
        }),
    },
    {
      id: 'neon',
      name: 'Neon Cyber Glow',
      badge: 'Popular',
      badgeClass: 'bg-[#00f5d4]/20 text-[#00f5d4] border-[#00f5d4]/40',
      description: 'Signature glowing cyan typography for tech, modern, and high-energy videos',
      icon: Zap,
      colors: { base: '#ffffff', active: '#00f5d4', accent: '#00f5d4' },
      isActive: isNeon,
      apply: () =>
        onStyleChange({
          ...currentStyle,
          animationMode: 'standard',
          useGreenScreen: false,
          noCaptions: false,
          fontFamily: 'Hind Siliguri',
          activeColor: '#00f5d4',
          baseColor: '#ffffff',
          outlineColor: '#05070d',
          outlineWidth: 5,
          glowColor: '#00f5d4',
          glowSize: 16,
          glowEffect: 'neon',
          highlightStyle: 'pop',
          wordsPerScreen: 3,
        }),
    },
    {
      id: 'note',
      name: 'Aesthetic Note Paper',
      badge: 'Aesthetic',
      badgeClass: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
      description: 'Realistic pinned paper roll banner with authentic tactile paper feel (9:16)',
      icon: FileText,
      colors: { base: '#475569', active: '#0f172a', accent: '#fef08a' },
      isActive: isNote,
      lockedLabel: !canUse3Months ? '3M+' : undefined,
      apply: () => {
        if (!canUse3Months) {
          onOpenAccessPass?.();
          return;
        }
        if (!isVertical916) {
          onAspectSelect?.('9:16');
        }
        onStyleChange({
          ...currentStyle,
          animationMode: 'note',
          useGreenScreen: false,
          noCaptions: false,
          position: 'bottom',
          notePaperColor: currentStyle.notePaperColor || 'wooden',
          noteExitStyle: currentStyle.noteExitStyle || 'roll',
          wordsPerScreen: 2,
          fontFamily: currentStyle.fontFamily || 'Anek Bangla',
          fontSize: 34,
        });
      },
    },
    {
      id: 'explainer',
      name: 'Claude Motion Graphics',
      badge: 'Pro Agency',
      badgeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/40',
      description: '2D agency-grade coded motion explainer with visual scenes and icon storyboard',
      icon: Wand2,
      colors: { base: '#e2e8f0', active: '#c084fc', accent: '#38bdf8' },
      isActive: isExplainer,
      lockedLabel: !canUse6MonthsVip ? 'VIP' : undefined,
      apply: () => {
        if (!canUse6MonthsVip) {
          onOpenAccessPass?.();
          return;
        }
        onStyleChange({
          ...currentStyle,
          animationMode: 'motion_explainer',
          noCaptions: false,
          motionExplainerTheme: currentStyle.motionExplainerTheme || 'glass_dark',
          motionExplainerDirector: explainerDirector
            ? {
                ...explainerDirector,
                claudeCodedMotion: true,
                videoPipeline: currentStyle.useGreenScreen ? 'green_screen' : 'normal',
              }
            : currentStyle.motionExplainerDirector,
        });
      },
    },
    {
      id: 'text_3d',
      name: '3D Animated Text (All Videos)',
      badge: '3D Pop',
      badgeClass: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
      description: 'Bold 80px+ 4-layer 3D glowing captions that work on any normal video without green screen',
      icon: Box,
      colors: { base: '#ffffff', active: '#ffe600', accent: '#00f5d4' },
      isActive: isText3d,
      apply: () =>
        onStyleChange({
          ...currentStyle,
          useGreenScreen: false,
          animationMode: 'text_3d',
          noCaptions: false,
          fontFamily: currentStyle.fontFamily || 'Anek Bangla',
          fontSize: 88,
          baseColor: '#ffffff',
          activeColor: '#ffe600',
          outlineColor: currentStyle.outlineColor || '#05070d',
          outlineWidth: 6,
          glowColor: currentStyle.glowColor || '#00f5d4',
          glowSize: 18,
          greenScreenYPercent:
            currentStyle.greenScreenYPercent === undefined || currentStyle.greenScreenYPercent === 36
              ? 68
              : currentStyle.greenScreenYPercent,
          greenScreenTextXPercent: currentStyle.greenScreenTextXPercent ?? 50,
        }),
    },
    {
      id: 'greenscreen',
      name: 'Studio BG 3D (Behind Person)',
      badge: '3D Studio',
      badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
      description: 'Cuts out speaker with bold 80px+ 3D text placed behind the presenter',
      icon: Video,
      colors: { base: '#ffffff', active: '#ffe600', accent: '#10b981' },
      isActive: isGreenScreen,
      apply: () =>
        onStyleChange({
          ...currentStyle,
          useGreenScreen: true,
          animationMode: 'green_screen',
          noCaptions: false,
          fontFamily: currentStyle.fontFamily || 'Anek Bangla',
          fontSize: 88,
          baseColor: '#ffffff',
          activeColor: '#ffe600',
          outlineColor: currentStyle.outlineColor || '#05070d',
          outlineWidth: 6,
          glowColor: currentStyle.glowColor || '#00f5d4',
          glowSize: 18,
          greenScreenBgType: currentStyle.greenScreenBgType || 'gradient',
          greenScreenBgColor: currentStyle.greenScreenBgColor || '#0f172a',
          greenScreenBgColor2: currentStyle.greenScreenBgColor2 || '#1e1b4b',
          greenScreenKeyColor: currentStyle.greenScreenKeyColor || 'auto',
          greenScreenSimilarity: currentStyle.greenScreenSimilarity ?? 0.08,
          greenScreenBlend: currentStyle.greenScreenBlend ?? 0.08,
        }),
    },
    {
      id: 'podcast',
      name: 'Podcast Dual-Speaker',
      badge: 'Interview',
      badgeClass: 'bg-pink-500/20 text-pink-300 border-pink-500/40',
      description: 'Color-coded dual speaker turns for talk shows, interviews, and discussions',
      icon: Mic,
      colors: { base: '#00f5d4', active: '#f72585', accent: '#38bdf8' },
      isActive: isPodcast,
      lockedLabel: !canUse3Months ? '3M+' : undefined,
      apply: () => {
        if (!canUse3Months) {
          onOpenAccessPass?.();
          return;
        }
        onStyleChange({
          ...currentStyle,
          useGreenScreen: false,
          animationMode: 'podcast',
          noCaptions: false,
          position: 'bottom',
          fontFamily: currentStyle.fontFamily || 'Anek Bangla',
          podcastSpeaker1Name: currentStyle.podcastSpeaker1Name || 'Host',
          podcastSpeaker2Name: currentStyle.podcastSpeaker2Name || 'Guest',
          podcastSpeaker1Color: '#00f5d4',
          podcastSpeaker2Color: '#f72585',
          fontSize: 40,
        });
        if (!currentStyle.podcastTurns || currentStyle.podcastTurns.length === 0) {
          onSplitPodcast?.();
        }
      },
    },
    {
      id: 'offer',
      name: 'Flash Sale & Offer Card',
      badge: 'High CTR',
      badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
      description: 'Dynamic product discount & offer card badges that pop during key words',
      icon: ShoppingBag,
      colors: { base: '#ffffff', active: '#f4243f', accent: '#ffd700' },
      isActive: isOffer,
      lockedLabel: !canUse3Months ? '3M+' : undefined,
      apply: () => {
        if (!canUse3Months) {
          onOpenAccessPass?.();
          return;
        }
        onStyleChange({
          ...currentStyle,
          useGreenScreen: false,
          animationMode: 'ecommerce',
          noCaptions: false,
          position: 'bottom',
          offerCardTheme: currentStyle.offerCardTheme || 'ruby',
          fontFamily: currentStyle.fontFamily || 'Anek Bangla',
          fontSize: 38,
        });
        if (!currentStyle.offerCues || currentStyle.offerCues.length === 0) {
          onGenerateOfferCards?.();
        }
      },
    },
    {
      id: 'paragraph',
      name: 'Minimal Reading Flow',
      badge: 'Minimalist',
      badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
      description: 'Soft sentence-by-sentence subtitle flow for calm, narrative, or documentary audio',
      icon: AlignLeft,
      colors: { base: '#ffffff', active: '#38bdf8', accent: '#0284c7' },
      isActive: isParagraph,
      apply: () =>
        onStyleChange({
          ...currentStyle,
          useGreenScreen: false,
          animationMode: 'paragraph',
          noCaptions: false,
          position: 'bottom',
          paragraphReveal: 'fade',
          paragraphAlign: 'center',
          fontFamily: 'Noto Sans Bengali',
          activeColor: '#38bdf8',
          baseColor: '#ffffff',
          fontSize: 36,
        }),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#00f5d4]" />
            <span>Select Ready-Made Style</span>
          </h4>
          <p className="text-[11px] text-slate-400 mt-0.5">
            1-Click applies matched fonts, animation, outline, and color harmony
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.id}
              type="button"
              onClick={card.apply}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer relative overflow-hidden flex flex-col justify-between gap-2 ${
                card.isActive
                  ? 'border-[#00f5d4] bg-gradient-to-br from-[#00f5d4]/15 via-slate-900/90 to-slate-950 shadow-lg shadow-[#00f5d4]/10 ring-1 ring-[#00f5d4]/50'
                  : 'border-slate-800 bg-slate-900/60 hover:bg-slate-850 hover:border-slate-700/80'
              }`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                      card.isActive
                        ? 'bg-[#00f5d4]/20 text-[#00f5d4]'
                        : 'bg-slate-800/80 text-slate-400'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[11px] font-bold text-white block leading-tight truncate">
                      {card.name}
                    </span>
                    <span
                      className={`inline-block mt-0.5 px-1.5 py-0 rounded text-[9px] font-mono font-semibold border ${card.badgeClass}`}
                    >
                      {card.badge}
                    </span>
                  </div>
                </div>

                {card.isActive ? (
                  <div className="w-4 h-4 rounded-full bg-[#00f5d4] text-slate-950 flex items-center justify-center shrink-0 shadow-sm">
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </div>
                ) : card.lockedLabel ? (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-fuchsia-500/15 text-fuchsia-300 font-mono text-[9px] font-bold border border-fuchsia-500/35 shrink-0">
                    <Lock className="w-2.5 h-2.5" />
                    {card.lockedLabel}
                  </span>
                ) : null}
              </div>

              <p className="text-[10px] text-slate-400 leading-snug line-clamp-2">
                {card.description}
              </p>

              <div className="flex items-center justify-between pt-1.5 border-t border-slate-800/80 text-[9.5px] font-mono text-slate-400">
                <div className="flex items-center gap-1">
                  <span
                    className="w-2 h-2 rounded-full border border-black/40"
                    style={{ backgroundColor: card.colors.base }}
                    title="Base Text"
                  />
                  <span
                    className="w-2 h-2 rounded-full border border-black/40"
                    style={{ backgroundColor: card.colors.active }}
                    title="Active Highlight"
                  />
                  {card.colors.accent && (
                    <span
                      className="w-2 h-2 rounded-full border border-black/40"
                      style={{ backgroundColor: card.colors.accent }}
                      title="Accent"
                    />
                  )}
                </div>
                <span className={card.isActive ? 'text-[#00f5d4] font-bold' : 'text-slate-500'}>
                  {card.isActive ? 'Active' : 'Apply'}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
