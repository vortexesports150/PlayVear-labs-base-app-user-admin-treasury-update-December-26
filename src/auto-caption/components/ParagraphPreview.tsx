import React, { useMemo } from 'react';
import { SubtitleStyle, WordItem } from '../types';
import { paginateWordsIntoParagraphs } from '../utils/paragraphLayout';
import { DualScriptText } from './DualScriptText';

interface ParagraphPreviewProps {
  sampleWords: WordItem[];
  activeWordIndex: number;
  style: SubtitleStyle;
  aspectType: '9:16' | '16:9' | '1:1' | '4:5';
  isPlaying: boolean;
}

export const ParagraphPreview: React.FC<ParagraphPreviewProps> = ({
  sampleWords,
  activeWordIndex,
  style,
  aspectType,
  isPlaying,
}) => {
  const virtualW = aspectType === '16:9' ? 1920 : 1080;
  const virtualH = aspectType === '9:16' ? 1920 : aspectType === '4:5' ? 1350 : 1080;

  const { geom, pages } = useMemo(
    () => paginateWordsIntoParagraphs(sampleWords, virtualW, virtualH, style.fontSize),
    [sampleWords, virtualW, virtualH, style.fontSize]
  );

  const safeIdx = Math.min(Math.max(0, activeWordIndex), Math.max(0, sampleWords.length - 1));
  const activeWord = sampleWords[safeIdx];

  // Locate which paragraph page contains the currently playing word
  const currentPage = useMemo(() => {
    if (!activeWord || pages.length === 0) return pages[0] || null;
    return (
      pages.find((p) => p.flatWords.some((w) => w.id === activeWord.id)) ||
      pages[0]
    );
  }, [activeWord, pages]);

  const activeIndexInPage = useMemo(() => {
    if (!currentPage || !activeWord) return 0;
    const found = currentPage.flatWords.findIndex((w) => w.id === activeWord.id);
    return found >= 0 ? found : 0;
  }, [currentPage, activeWord]);

  const idToPageIdx = useMemo(() => {
    const map = new Map<string, number>();
    currentPage?.flatWords.forEach((w, idx) => map.set(w.id, idx));
    return map;
  }, [currentPage]);

  const revealStyle = style.paragraphReveal || 'fade';
  const align = style.paragraphAlign === 'left' ? 'left' : 'center';
  const showBackdrop = Boolean(style.paragraphBackdrop);

  // Map 1080p video pixel fontSize proportionally to the mockup preview card size
  const previewScale =
    aspectType === '16:9'
      ? 332 / 1920
      : aspectType === '1:1'
      ? 272 / 1080
      : aspectType === '4:5'
      ? 242 / 1080
      : 232 / 1080;
  const previewFontPx = Math.max(9, Math.round(geom.fontSize * previewScale));
  const previewLineH = Math.round(previewFontPx * 1.24);

  const visibleLines = useMemo(() => {
    if (!currentPage) return [];
    return currentPage.lines.filter((line) =>
      line.some((w) => (idToPageIdx.get(w.id) ?? 9999) <= activeIndexInPage)
    );
  }, [currentPage, idToPageIdx, activeIndexInPage]);

  const getGlowTextShadow = (isActive: boolean) => {
    if (style.glowEffect === 'neon') {
      return isActive
        ? `0 0 12px ${style.activeColor}, 0 0 4px ${style.activeColor}, 0 1px 3px rgba(0,0,0,0.95)`
        : '0 1px 3px rgba(0,0,0,0.9)';
    }
    if (style.glowEffect === 'stroke') {
      return '0 0 2px #000, 0 0 2px #000, 1px 1px 0 #000, -1px -1px 0 #000';
    }
    if (style.glowEffect === 'shadow') {
      return '0 2px 6px rgba(0,0,0,0.95)';
    }
    return '0 1px 2px rgba(0,0,0,0.75)';
  };

  return (
    <div className="relative flex-1 w-full flex flex-col justify-end overflow-hidden">
      {/* Upper scene spacer */}
      <div className="flex-1 pointer-events-none select-none" />

      {/* Bottom 30% Paragraph Text Box Zone */}
      <div
        className={`relative w-full h-[30%] rounded-xl border border-dashed border-[#00f5d4]/35 px-3 py-2 flex flex-col justify-start overflow-hidden transition-colors duration-200 ${
          showBackdrop ? 'bg-black/60 backdrop-blur-[2px]' : 'bg-transparent'
        }`}
      >

        <div
          className={`w-full flex flex-col gap-0.5 ${
            align === 'center' ? 'items-center text-center' : 'items-start text-left'
          }`}
          style={{
            fontFamily: `"${style.fontFamily}", sans-serif`,
            lineHeight: `${previewLineH}px`,
          }}
        >
          {visibleLines.map((line, lIdx) => (
            <div
              key={lIdx}
              className={`flex flex-wrap items-baseline gap-x-1 ${
                align === 'center' ? 'justify-center' : 'justify-start'
              }`}
            >
              {line.map((w) => {
                const pIdx = idToPageIdx.get(w.id) ?? 9999;
                const isActive = pIdx === activeIndexInPage;
                const isSpoken = pIdx < activeIndexInPage;
                const keepFixedSpace = align === 'center' && revealStyle === 'fade' && pIdx > activeIndexInPage;

                if (!isSpoken && !isActive && !keepFixedSpace) return null;

                return (
                  <span
                    key={w.id}
                    className={`inline-block font-bold ${
                      isActive && revealStyle === 'fade'
                        ? 'animate-in fade-in duration-200'
                        : ''
                    }`}
                    style={{
                      fontSize: `${previewFontPx}px`,
                      color: isActive ? style.activeColor : style.baseColor,
                      opacity: keepFixedSpace ? 0 : 1,
                      textShadow: keepFixedSpace ? 'none' : getGlowTextShadow(isActive),
                    }}
                  >
                    <DualScriptText text={w.word} bengaliFont={style.fontFamily} />
                    {isActive && revealStyle === 'typewriter' && (
                      <span
                        className={`inline-block ml-0.5 font-normal ${isPlaying ? 'animate-pulse' : ''}`}
                        style={{ color: style.activeColor }}
                      >
                        |
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
