import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Film, Music2, X } from 'lucide-react';
import { HistoryVoiceItem } from '../../services/historyStorage';
import { parseSrtToWordTimestamps } from '../../utils/subtitleGenerator';
import { useBackButton } from '../../utils/backHandler';

export type HistoryVoicePickMode = 'use_saved_srt' | 'sync_via_whisper';

interface HistoryVoicePickerModalProps {
  isOpen: boolean;
  file: File | null;
  isAudioFile: boolean;
  detectedDuration: number;
  voices: HistoryVoiceItem[];
  onSelectVoice: (voice: HistoryVoiceItem, mode: HistoryVoicePickMode) => void;
  onSkipToWhisper: () => void;
  onCancel: () => void;
}

function getFirstLineThreeWords(script?: string): string {
  const firstLine =
    String(script || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) || '';
  const words = firstLine.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'Untitled';
  return words.length > 3 ? `${words.slice(0, 3).join(' ')}...` : words.join(' ');
}

function resolveVoiceDurationSec(item: HistoryVoiceItem): number {
  if (typeof item.duration === 'number' && item.duration > 0) {
    return item.duration;
  }
  if (Array.isArray(item.wordTimestamps) && item.wordTimestamps.length > 0) {
    const maxEnd = Math.max(...item.wordTimestamps.map((w) => Number(w.end) || 0));
    if (maxEnd > 0) return maxEnd;
  }
  if (item.srtContent) {
    const parsed = parseSrtToWordTimestamps(item.srtContent);
    if (parsed.length > 0) {
      const maxEnd = Math.max(...parsed.map((w) => Number(w.end) || 0));
      if (maxEnd > 0) return maxEnd;
    }
  }
  const len = (item.script || '').trim().length;
  return len > 0 ? Math.max(2, Math.round(len / 13)) : 0;
}

export const HistoryVoicePickerModal: React.FC<HistoryVoicePickerModalProps> = ({
  isOpen,
  file,
  isAudioFile,
  detectedDuration,
  voices,
  onSelectVoice,
  onSkipToWhisper,
  onCancel,
}) => {
  const [videoMode, setVideoMode] = useState<HistoryVoicePickMode>('use_saved_srt');
  const voicesRef = React.useRef(voices);
  voicesRef.current = voices;

  useBackButton(isOpen, onCancel, 35);

  useEffect(() => {
    if (!isOpen) return;

    const currentVoices = voicesRef.current;
    if (isAudioFile) {
      setVideoMode('use_saved_srt');
    } else if (detectedDuration > 0 && currentVoices.length > 0) {
      const hasUncutMatch = currentVoices.some((v) => {
        const dur = resolveVoiceDurationSec(v);
        return dur > 0 && Math.abs(dur - detectedDuration) <= 1.0;
      });
      setVideoMode(hasUncutMatch ? 'use_saved_srt' : 'sync_via_whisper');
    } else {
      setVideoMode('use_saved_srt');
    }
  }, [isOpen, isAudioFile, detectedDuration]);

  const sortedVoices = useMemo(() => {
    return [...voices]
      .map((item) => {
        const vDur = resolveVoiceDurationSec(item);
        const diff =
          detectedDuration > 0 && vDur > 0 ? Math.abs(vDur - detectedDuration) : Number.POSITIVE_INFINITY;
        const isBestMatch = detectedDuration > 0 && vDur > 0 && diff <= 1.2;
        return { item, diff, isBestMatch };
      })
      .sort((a, b) => {
        if (a.isBestMatch !== b.isBestMatch) return a.isBestMatch ? -1 : 1;
        if (a.isBestMatch && b.isBestMatch && Math.abs(a.diff - b.diff) > 0.05) {
          return a.diff - b.diff;
        }
        return (b.item.createdAt || 0) - (a.item.createdAt || 0);
      });
  }, [voices, detectedDuration]);

  if (!isOpen || !file) return null;

  const activeMode: HistoryVoicePickMode = isAudioFile ? 'use_saved_srt' : videoMode;
  const isCutMode = !isAudioFile && activeMode === 'sync_via_whisper';

  const content = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-4 animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-srt-picker-title"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md max-h-[86vh] flex flex-col rounded-2xl bg-[#0c121e] border border-cyan-500/30 shadow-[0_24px_80px_rgba(6,182,212,0.2)] overflow-hidden text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Colorful Header */}
        <div className="relative px-5 pt-5 pb-4 bg-gradient-to-br from-cyan-500/20 via-teal-500/10 to-indigo-500/20 border-b border-white/10">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-lg ${
                  isAudioFile
                    ? 'bg-gradient-to-br from-[#00f5d4] to-cyan-500 text-slate-950'
                    : 'bg-gradient-to-br from-cyan-400 to-indigo-500 text-slate-950'
                }`}
              >
                {isAudioFile ? <Music2 className="w-5 h-5" /> : <Film className="w-5 h-5" />}
              </div>
              <h2
                id="history-srt-picker-title"
                className="text-base sm:text-lg font-bold text-white leading-snug text-balance"
              >
                {isAudioFile
                  ? 'Match a script for this audio?'
                  : 'Match a script for this video?'}
              </h2>
            </div>

            <button
              type="button"
              onClick={onCancel}
              className="p-1.5 rounded-lg text-slate-300/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Minimal 2-word mode switch for video only */}
          {!isAudioFile && (
            <div className="mt-3.5 grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950/70 border border-white/10">
              <button
                type="button"
                onClick={() => setVideoMode('use_saved_srt')}
                className={`py-1.5 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  !isCutMode
                    ? 'bg-gradient-to-r from-[#00f5d4] to-cyan-400 text-slate-950 shadow-sm'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Full Video
              </button>
              <button
                type="button"
                onClick={() => setVideoMode('sync_via_whisper')}
                className={`py-1.5 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  isCutMode
                    ? 'bg-gradient-to-r from-amber-400 to-orange-400 text-slate-950 shadow-sm'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Edited Cut
              </button>
            </div>
          )}
        </div>

        {/* Script 3-word Cards */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[#0b101b]">
          {sortedVoices.map(({ item, isBestMatch }) => {
            const threeWordsTitle = getFirstLineThreeWords(item.script);

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectVoice(item, activeMode)}
                className={`w-full text-left group flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border transition-all duration-150 cursor-pointer select-none ${
                  isBestMatch
                    ? 'bg-gradient-to-r from-cyan-950/70 via-[#102030] to-teal-950/60 border-[#00f5d4]/60 hover:border-[#00f5d4] shadow-[0_0_20px_rgba(0,245,212,0.12)]'
                    : 'bg-gradient-to-r from-slate-900/95 to-[#121a2a] border-slate-800 hover:border-cyan-400/60 hover:from-[#132033] hover:to-[#162238]'
                }`}
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span className="text-sm sm:text-[15px] font-semibold text-white truncate">
                    {threeWordsTitle}
                  </span>
                  {isBestMatch && (
                    <span className="text-[11px] font-bold text-[#00f5d4] shrink-0">
                      · Match
                    </span>
                  )}
                </div>

                <span
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 transition-transform group-hover:translate-x-0.5 ${
                    isCutMode
                      ? 'bg-gradient-to-r from-amber-400 to-orange-400 text-slate-950'
                      : 'bg-gradient-to-r from-[#00f5d4] to-cyan-400 text-slate-950'
                  }`}
                >
                  Select
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </button>
            );
          })}
        </div>

        {/* Big Prominent Skip Button */}
        <div className="p-4 bg-gradient-to-t from-[#090d16] to-[#0d1422] border-t border-white/10">
          <button
            type="button"
            onClick={onSkipToWhisper}
            className="w-full py-3.5 px-6 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 hover:from-indigo-500 hover:via-violet-500 hover:to-fuchsia-500 text-white text-base sm:text-lg font-extrabold tracking-wide shadow-lg shadow-violet-600/25 transition-all cursor-pointer active:scale-[0.99]"
          >
            SKIP
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};
