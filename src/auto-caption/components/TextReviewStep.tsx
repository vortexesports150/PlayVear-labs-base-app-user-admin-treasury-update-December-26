import React, { useState } from 'react';
import {
  ImageOverlayItem,
  WordItem,
} from '../types';
import {
  FileText,
  ArrowRight,
  Clock,
  SlidersHorizontal,
  X,
  Check,
  Trash2,
  Edit3,
  AlertTriangle,
} from 'lucide-react';
import { flattenToSingleWords } from '../utils/wordSplitter';
import { useBackButton } from '../../utils/backHandler';

interface TextReviewStepProps {
  words: WordItem[];
  videoDuration?: number;
  videoFileSizeBytes?: number;
  overlays: ImageOverlayItem[];
  greenScreenBgClips?: ImageOverlayItem[];
  overlayRate?: number;
  videoOverlayRate?: number;
  accessPassTierRank?: number;
  onOpenAccessPass?: () => void;
  onUpdateWords: (updatedWords: WordItem[]) => void;
  onUpdateOverlays: (updatedOverlays: ImageOverlayItem[]) => void;
  onUpdateGreenScreenBgClips?: (updatedClips: ImageOverlayItem[]) => void;
  onProceedToStyle: () => void;
}

const EMPTY_BG_CLIPS: ImageOverlayItem[] = [];

export const TextReviewStep: React.FC<TextReviewStepProps> = ({
  words,
  videoDuration,
  overlays,
  greenScreenBgClips = EMPTY_BG_CLIPS,
  onUpdateWords,
  onUpdateOverlays,
  onUpdateGreenScreenBgClips,
  onProceedToStyle,
}) => {
  // Modal state for editing a single word safely
  const [selectedWord, setSelectedWord] = useState<WordItem | null>(null);
  const [editWordText, setEditWordText] = useState('');
  const [editStartTime, setEditStartTime] = useState<number>(0);

  // Banner / warning feedback
  const [statusBanner, setStatusBanner] = useState<{
    type: 'info' | 'warning';
    text: string;
  } | null>(null);

  useBackButton(Boolean(selectedWord), () => setSelectedWord(null), 40);

  const showBanner = (text: string, type: 'info' | 'warning' = 'info') => {
    setStatusBanner({ text, type });
    setTimeout(() => {
      setStatusBanner((cur) => (cur?.text === text ? null : cur));
    }, 4500);
  };

  const handleProceed = () => {
    // Flatten any multi-word edits into single words while remapping overlay & BG clip wordIds
    const normalized: WordItem[] = [];
    const idRemap = new Map<string, string[]>();

    words.forEach((item) => {
      const splitItems = flattenToSingleWords([item]);
      splitItems.forEach((s) => normalized.push(s));
      idRemap.set(
        item.id,
        splitItems.map((s) => s.id)
      );
    });

    const remappedOverlays = overlays
      .map((ov) => ({
        ...ov,
        wordIds: ov.wordIds.flatMap((wid) => idRemap.get(wid) || []),
      }))
      .filter((ov) => ov.wordIds.length > 0);

    if (onUpdateGreenScreenBgClips && greenScreenBgClips.length > 0) {
      const remappedBgClips = greenScreenBgClips
        .map((bg) => ({
          ...bg,
          wordIds: bg.wordIds.flatMap((wid) => idRemap.get(wid) || []),
        }))
        .filter((bg) => bg.wordIds.length > 0);
      onUpdateGreenScreenBgClips(remappedBgClips);
    }

    onUpdateWords(normalized);
    onUpdateOverlays(remappedOverlays);
    onProceedToStyle();
  };

  // Open modal for editing word
  const openEditModal = (word: WordItem) => {
    setSelectedWord(word);
    setEditWordText(word.word);
    setEditStartTime(word.start);
  };

  // Save changes from modal
  const handleSaveModal = () => {
    if (!selectedWord) return;
    const trimmed = editWordText.trim();
    if (!trimmed) {
      return;
    }

    const duration = Math.max(0.2, selectedWord.end - selectedWord.start);
    const updatedWord: WordItem = {
      ...selectedWord,
      word: trimmed,
      start: Math.round(editStartTime * 100) / 100,
      end: Math.round((editStartTime + duration) * 100) / 100,
    };

    const exists = words.some((w) => w.id === selectedWord.id);
    let newWordsList: WordItem[] = [];

    if (exists) {
      newWordsList = words.map((w) => (w.id === selectedWord.id ? updatedWord : w));
    } else {
      newWordsList = [...words, updatedWord].sort((a, b) => a.start - b.start);
    }

    onUpdateWords(newWordsList);
    setSelectedWord(null);
  };

  // Delete word deliberately from inside modal (also clean any overlay / BG clip reference)
  const handleDeleteFromModal = () => {
    if (!selectedWord) return;
    const deletedId = selectedWord.id;
    onUpdateWords(words.filter((w) => w.id !== deletedId));
    if (overlays.some((ov) => ov.wordIds.includes(deletedId))) {
      onUpdateOverlays(
        overlays
          .map((ov) => ({
            ...ov,
            wordIds: ov.wordIds.filter((id) => id !== deletedId),
          }))
          .filter((ov) => ov.wordIds.length > 0)
      );
    }
    if (onUpdateGreenScreenBgClips && greenScreenBgClips.some((bg) => bg.wordIds.includes(deletedId))) {
      onUpdateGreenScreenBgClips(
        greenScreenBgClips
          .map((bg) => ({
            ...bg,
            wordIds: bg.wordIds.filter((id) => id !== deletedId),
          }))
          .filter((bg) => bg.wordIds.length > 0)
      );
    }
    setSelectedWord(null);
  };

  // Auto-align timestamps cleanly without erasing natural speech pauses
  const autoAlignTimestamps = () => {
    if (words.length === 0) return;
    const maxDur = videoDuration && videoDuration > 0.5 ? videoDuration : 0;
    const sorted = [...words].sort((a, b) => a.start - b.start);
    const aligned: WordItem[] = [];

    for (let i = 0; i < sorted.length; i++) {
      const cur = sorted[i];
      const prev = aligned[aligned.length - 1];
      let start = Math.max(0, Number(cur.start) || 0);
      let end = Math.max(start + 0.14, Number(cur.end) || start + 0.35);

      if (prev && start < prev.end) {
        start = Math.round(prev.end * 100) / 100;
        end = Math.max(start + 0.14, end);
      }

      if (maxDur > 0) {
        if (start >= maxDur - 0.08) {
          start = Math.max(prev ? prev.end : 0, maxDur - 0.12);
        }
        end = Math.min(maxDur, Math.max(start + 0.08, end));
      }

      aligned.push({
        ...cur,
        start: Math.round(start * 100) / 100,
        end: Math.round(end * 100) / 100,
      });
    }
    onUpdateWords(aligned);
    showBanner('Timestamps aligned cleanly to video duration!', 'info');
  };

  const duration =
    videoDuration && videoDuration > 0
      ? videoDuration.toFixed(1)
      : words.length > 0
      ? words[words.length - 1].end.toFixed(1)
      : '15.0';

  return (
    <div className="w-full max-w-3xl mx-auto py-6 px-4 animate-in fade-in duration-300">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-xl font-bold text-white">Review & Edit Subtitles</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Tap any word chip below to edit spelling, fix timing, or add a missing word.
          </p>
        </div>

        {/* Word count & duration badges */}
        <div className="flex items-center gap-2">
          <div className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-300 font-mono flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-[#00f5d4]" />
            <span>{words.length} words</span>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-300 font-mono flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#f72585]" />
            <span>{duration}s</span>
          </div>
        </div>
      </div>

      {/* Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3 mb-4">
        <div className="text-[11px] text-slate-400">
          <span>Tap any word chip to edit text or timing</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const lastEnd = words.length > 0 ? words[words.length - 1].end : 0;
              const newWordObj: WordItem = {
                id: `w-user-${Date.now()}`,
                word: '',
                start: Math.round((lastEnd + 0.3) * 100) / 100,
                end: Math.round((lastEnd + 0.8) * 100) / 100,
              };
              setSelectedWord(newWordObj);
              setEditWordText('');
              setEditStartTime(newWordObj.start);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#00f5d4] hover:bg-[#00f5d4]/10 rounded-lg border border-[#00f5d4]/30 transition-all cursor-pointer"
            title="Manually add a new word and timestamp"
          >
            <Edit3 className="w-3 h-3" />
            <span>+ Add Word</span>
          </button>

          <button
            type="button"
            onClick={autoAlignTimestamps}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-[#00f5d4] hover:bg-[#00f5d4]/10 rounded-lg border border-[#00f5d4]/30 transition-all cursor-pointer"
            title="Auto-fix timestamp gaps"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Auto-Align Times</span>
          </button>
        </div>
      </div>

      {/* Status / Warning Banner */}
      {statusBanner && (
        <div
          className={`mb-4 p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 animate-in fade-in ${
            statusBanner.type === 'warning'
              ? 'bg-amber-500/10 border-amber-500/35 text-amber-200'
              : 'bg-[#00f5d4]/10 border-[#00f5d4]/30 text-[#00f5d4]'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusBanner.type === 'warning' && (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
            )}
            <span>{statusBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Content Area: Words Chips Grid */}
      <div className="p-5 sm:p-6 rounded-2xl bg-slate-900/60 border border-slate-800/90 shadow-inner min-h-[220px]">
        <div className="flex items-center justify-between mb-3">
          <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
            Subtitles
          </span>
        </div>
        <div className="flex flex-wrap gap-2.5 items-center">
          {words.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => openEditModal(item)}
              className="group inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-750 active:bg-slate-700 border border-slate-700/80 hover:border-[#00f5d4]/60 transition-all cursor-pointer text-left shadow-sm"
            >
              <span className="font-hind text-base sm:text-lg text-slate-100 group-hover:text-[#00f5d4] transition-colors">
                {item.word}
              </span>
              <span className="text-[10px] font-mono text-slate-400 group-hover:text-slate-300 bg-slate-900/80 px-1.5 py-0.5 rounded border border-slate-800">
                {item.start}s
              </span>
              <Edit3 className="w-3 h-3 text-slate-500 group-hover:text-[#00f5d4] transition-colors shrink-0" />
            </button>
          ))}
        </div>
      </div>

      {/* Action Footer */}
      <div className="mt-8 flex items-center justify-end pt-4 border-t border-slate-800/80">
        <button
          type="button"
          onClick={handleProceed}
          className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#00f5d4] hover:bg-[#00e5ff] text-slate-950 glow-cyan transition-all cursor-pointer whitespace-nowrap"
        >
          <span>Next</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Safe Dedicated Word Edit Modal (Prevents accidental deletion & layout jumps) */}
      {selectedWord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-sm rounded-2xl bg-[#0d131f] border border-slate-800 p-6 shadow-2xl relative glow-cyan-sm">
            <button
              type="button"
              onClick={() => setSelectedWord(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="text-base font-bold text-white mb-1">Edit Word</h3>
            <p className="text-xs text-slate-400 mb-4 font-mono">
              Original timing: {selectedWord.start}s – {selectedWord.end}s
            </p>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Word Text
                </label>
                <input
                  type="text"
                  autoFocus
                  value={editWordText}
                  onChange={(e) => setEditWordText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSaveModal()}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-750 text-white font-hind text-lg font-medium outline-none focus:border-[#00f5d4] transition-colors"
                  placeholder="Enter word..."
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Start Time (seconds)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max={Math.ceil(videoDuration || 65)}
                    value={editStartTime}
                    onChange={(e) => setEditStartTime(parseFloat(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-750 text-[#00f5d4] font-mono text-sm outline-none focus:border-[#00f5d4] transition-colors"
                  />
                  <span className="text-xs text-slate-400 font-mono">sec</span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={handleDeleteFromModal}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded-xl transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Word</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedWord(null)}
                    className="px-3.5 py-2 text-xs text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveModal}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-[#00f5d4] hover:bg-[#00e5ff] text-slate-950 transition-all cursor-pointer glow-cyan-sm"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Save</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
