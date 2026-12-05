import React from 'react';
import { PodcastTurn, SubtitleStyle, WordItem } from '../types';
import { splitWordsIntoLines } from '../utils/wordSplitter';
import { DualScriptText } from './DualScriptText';
import { Loader2, Mic } from 'lucide-react';

interface PodcastPreviewProps {
  sampleWords: WordItem[];
  activeWordIndex: number;
  style: SubtitleStyle;
  aspectType: '9:16' | '16:9' | '1:1' | '4:5';
  isAnalyzing?: boolean;
}

export const PodcastPreview: React.FC<PodcastPreviewProps> = ({
  sampleWords,
  activeWordIndex,
  style,
  aspectType,
  isAnalyzing = false,
}) => {
  const safeIdx = Math.min(Math.max(0, activeWordIndex), Math.max(0, sampleWords.length - 1));
  const activeWord = sampleWords[safeIdx];

  const turns: PodcastTurn[] = Array.isArray(style.podcastTurns) ? style.podcastTurns : [];
  const activeTurn =
    (activeWord && turns.find((t) => t.wordIds?.includes(activeWord.id))) || null;

  // Fallback alternation for live preview before server turns arrive
  const speakerNum: 1 | 2 = activeTurn
    ? activeTurn.speaker
    : Math.floor(safeIdx / 4) % 2 === 0
    ? 1
    : 2;
  const isSpeaker1 = speakerNum === 1;

  const sp1Name = (style.podcastSpeaker1Name || 'Host').trim() || 'Host';
  const sp2Name = (style.podcastSpeaker2Name || 'Guest').trim() || 'Guest';
  const sp1Color = style.podcastSpeaker1Color || '#00f5d4';
  const sp2Color = style.podcastSpeaker2Color || '#f72585';
  const accentColor = isSpeaker1 ? sp1Color : sp2Color;
  const speakerLabel = isSpeaker1 ? sp1Name : sp2Name;

  const wordsPerScreen = Math.max(2, Math.min(4, style.wordsPerScreen || 3));
  const chunkWordsSource = activeTurn && activeTurn.words.length > 0 ? activeTurn.words : sampleWords;
  const idxInSource = activeWord
    ? Math.max(0, chunkWordsSource.findIndex((w) => w.id === activeWord.id))
    : 0;
  const chunkIdx = Math.floor(idxInSource / wordsPerScreen);
  const screenWords = chunkWordsSource.slice(
    chunkIdx * wordsPerScreen,
    (chunkIdx + 1) * wordsPerScreen
  );
  const lines = screenWords.length <= 2 ? [screenWords] : splitWordsIntoLines(screenWords);

  const isLandscape = aspectType === '16:9';
  const previewFontSize = isLandscape
    ? Math.round((style.fontSize || 42) * 0.48)
    : Math.round((style.fontSize || 42) * 0.54);
  const useMarker = Boolean(style.highlighterMarker);

  return (
    <div
      className={`flex-1 w-full flex flex-col px-2 ${
        style.position === 'top'
          ? 'justify-start pt-3'
          : style.position === 'center'
          ? 'justify-center'
          : 'justify-end pb-3'
      }`}
    >
      {isAnalyzing ? (
        <div className="mx-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/90 border border-[#00f5d4]/40 text-[10px] text-[#00f5d4] font-medium">
          <Loader2 className="w-3 h-3 animate-spin" />
          <span>Splitting Podcast Speakers (AI)...</span>
        </div>
      ) : (
        <div
          className={`w-full flex flex-col gap-1.5 transition-all duration-200 ${
            isSpeaker1 ? 'items-start text-left pl-1 pr-6' : 'items-end text-right pr-1 pl-6'
          }`}
        >
          {/* Speaker Pill Badge */}
          <span
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider shadow-md"
            style={{
              backgroundColor: accentColor,
              color: '#050811',
              fontFamily: '"Poppins", sans-serif',
            }}
          >
            <Mic className="w-2.5 h-2.5" />
            {speakerLabel}
          </span>

          {/* Active Speaker Phrase */}
          <div
            className={`flex flex-col gap-1 ${isSpeaker1 ? 'items-start' : 'items-end'}`}
            style={{ fontFamily: `"${style.fontFamily}", sans-serif` }}
          >
            {lines.map((ln, lIdx) => (
              <div
                key={lIdx}
                className={`flex flex-wrap items-center gap-1.5 ${
                  isSpeaker1 ? 'justify-start' : 'justify-end'
                }`}
              >
                {ln.map((w) => {
                  const isActive = activeWord && w.id === activeWord.id;
                  return (
                    <span
                      key={w.id}
                      className="inline-block font-bold transition-all duration-150"
                      style={{
                        fontSize: `${previewFontSize}px`,
                        color: isActive ? accentColor : style.baseColor,
                        backgroundColor:
                          isActive && useMarker ? `${accentColor}30` : 'transparent',
                        padding: isActive && useMarker ? '1px 6px' : '0px 2px',
                        borderRadius: '5px',
                        borderBottom:
                          isActive && useMarker ? `2px solid ${accentColor}` : 'none',
                        textShadow:
                          isActive && !useMarker
                            ? `0 0 12px ${accentColor}, 0 2px 4px rgba(0,0,0,0.9)`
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
      )}
    </div>
  );
};
