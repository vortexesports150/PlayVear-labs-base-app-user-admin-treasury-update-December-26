import React from 'react';
import { EcommerceCardTheme, OfferCardCue, SubtitleStyle, WordItem } from '../types';
import { splitWordsIntoLines } from '../utils/wordSplitter';
import { DualScriptText } from './DualScriptText';
import { Loader2, Tag } from 'lucide-react';

interface EcommercePreviewProps {
  sampleWords: WordItem[];
  activeWordIndex: number;
  style: SubtitleStyle;
  aspectType: '9:16' | '16:9' | '1:1' | '4:5';
  isAnalyzing?: boolean;
}

const CARD_THEME_STYLES: Record<
  EcommerceCardTheme,
  { cardBg: string; cardBorder: string; badgeBg: string; badgeText: string }
> = {
  ruby: {
    cardBg: 'linear-gradient(135deg, rgba(46,20,24,0.95), rgba(20,10,16,0.95))',
    cardBorder: '#ff864f',
    badgeBg: '#f4243f',
    badgeText: '#ffffff',
  },
  gold: {
    cardBg: 'linear-gradient(135deg, rgba(34,22,11,0.96), rgba(14,10,6,0.96))',
    cardBorder: '#ffe638',
    badgeBg: '#ffd700',
    badgeText: '#080d16',
  },
  emerald: {
    cardBg: 'linear-gradient(135deg, rgba(13,36,22,0.96), rgba(6,18,12,0.96))',
    cardBorder: '#00f5d4',
    badgeBg: '#10b981',
    badgeText: '#05120a',
  },
};

export const EcommercePreview: React.FC<EcommercePreviewProps> = ({
  sampleWords,
  activeWordIndex,
  style,
  aspectType,
  isAnalyzing = false,
}) => {
  const safeIdx = Math.min(Math.max(0, activeWordIndex), Math.max(0, sampleWords.length - 1));
  const activeWord = sampleWords[safeIdx];
  const wordsPerScreen = Math.max(1, Math.min(4, style.wordsPerScreen || 3));
  const chunkIdx = Math.floor(safeIdx / wordsPerScreen);
  const screenWords = sampleWords.slice(chunkIdx * wordsPerScreen, (chunkIdx + 1) * wordsPerScreen);
  const lines = screenWords.length <= 2 ? [screenWords] : splitWordsIntoLines(screenWords);

  const offerCues: OfferCardCue[] = Array.isArray(style.offerCues) ? style.offerCues : [];
  const sampleIds = new Set(sampleWords.map((w) => w.id));
  const anyCueInSample = offerCues.some((c) => c.wordIds?.some((id) => sampleIds.has(id)));

  let activeCard: OfferCardCue | null = null;
  if (activeWord && offerCues.length > 0) {
    if (anyCueInSample) {
      activeCard =
        offerCues.find(
          (c) =>
            c.wordIds?.includes(activeWord.id) ||
            (activeWord.start >= c.start - 0.1 && activeWord.start <= c.end + 0.1)
        ) || null;
    } else {
      activeCard = offerCues[Math.floor(safeIdx / 4) % offerCues.length] || null;
    }
  } else if (!isAnalyzing && offerCues.length === 0) {
    activeCard = {
      id: 'demo_offer',
      tag: 'PRICE',
      headline: 'ONLY $19 TODAY!',
      start: 0,
      end: 3,
      wordIds: [],
    };
  }

  const theme = CARD_THEME_STYLES[style.offerCardTheme || 'ruby'] || CARD_THEME_STYLES.ruby;
  const isLandscape = aspectType === '16:9';
  const previewFontSize = isLandscape
    ? Math.round((style.fontSize || 42) * 0.5)
    : Math.round((style.fontSize || 42) * 0.56);

  const cardAtBottom = style.position === 'top';

  const offerCardElement = (
    <div className="w-full flex justify-center px-2">
      {isAnalyzing ? (
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/90 border border-amber-400/40 text-[10px] text-amber-300 font-medium shadow-lg">
          <Loader2 className="w-3 h-3 animate-spin" />
          <span>Detecting Offer Cards (AI)...</span>
        </div>
      ) : activeCard ? (
        <div
          key={activeCard.id}
          className="relative px-4 pt-3 pb-2 rounded-xl shadow-2xl border-2 text-center min-w-[155px] max-w-[92%] animate-in fade-in zoom-in-95 duration-200"
          style={{
            background: theme.cardBg,
            borderColor: theme.cardBorder,
          }}
        >
          <span
            className="absolute -top-2.5 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-md text-[9px] font-extrabold tracking-wider uppercase shadow-sm inline-flex items-center gap-1"
            style={{
              backgroundColor: theme.badgeBg,
              color: theme.badgeText,
              fontFamily: '"Poppins", sans-serif',
            }}
          >
            <Tag className="w-2.5 h-2.5" />
            {activeCard.tag}
          </span>
          <div
            className="text-white font-bold leading-snug tracking-tight"
            style={{
              fontFamily: `"${style.fontFamily}", sans-serif`,
              fontSize: isLandscape ? '13px' : '15px',
            }}
          >
            <DualScriptText text={activeCard.headline} bengaliFont={style.fontFamily} />
          </div>
          {activeCard.subline && (
            <div className="text-[9px] text-slate-300 mt-0.5 truncate">{activeCard.subline}</div>
          )}
        </div>
      ) : (
        <div className="h-[52px]" />
      )}
    </div>
  );

  const subtitleElement = (
    <div
      className="w-full text-center px-2"
      style={{ fontFamily: `"${style.fontFamily}", sans-serif` }}
    >
      <div className="flex flex-col items-center justify-center gap-1">
        {lines.map((ln, lIdx) => (
          <div key={lIdx} className="flex flex-wrap items-center justify-center gap-1.5">
            {ln.map((w) => {
              const isActive = activeWord && w.id === activeWord.id;
              const useMarker = Boolean(style.highlighterMarker);
              const markerBg =
                (style.activeColor || '#00f5d4').toLowerCase() === '#ffe600'
                  ? 'rgba(255, 230, 0, 0.28)'
                  : 'rgba(0, 245, 212, 0.26)';
              return (
                <span
                  key={w.id}
                  className="inline-block font-bold transition-all duration-150"
                  style={{
                    fontSize: `${previewFontSize}px`,
                    color: isActive ? style.activeColor : style.baseColor,
                    backgroundColor: isActive && useMarker ? markerBg : 'transparent',
                    padding: isActive && useMarker ? '1px 6px' : '0px 2px',
                    borderRadius: useMarker ? '5px' : '4px',
                    borderBottom:
                      isActive && useMarker ? `2px solid ${style.activeColor}` : 'none',
                    textShadow:
                      isActive && !useMarker
                        ? `0 0 12px ${style.activeColor}, 0 2px 4px rgba(0,0,0,0.9)`
                        : '0 2px 6px rgba(0,0,0,0.9)',
                    transform: isActive ? 'scale(1.08)' : 'scale(1)',
                  }}
                >
                  <DualScriptText text={w.word} bengaliFont={style.fontFamily} />
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="flex-1 w-full flex flex-col justify-between py-2">
      {cardAtBottom ? (
        <>
          <div className="mt-1">{subtitleElement}</div>
          <div className="mt-auto mb-2">{offerCardElement}</div>
        </>
      ) : (
        <>
          <div className="mt-1">{offerCardElement}</div>
          <div
            className={
              style.position === 'center' ? 'my-auto' : 'mt-auto mb-2'
            }
          >
            {subtitleElement}
          </div>
        </>
      )}
    </div>
  );
};
