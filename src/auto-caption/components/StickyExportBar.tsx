import React from 'react';
import { Video, Lock, Loader2, PlusCircle, Check } from 'lucide-react';

interface StickyExportBarProps {
  durationSec: number;
  resolution: string;
  onSelectResolution: (res: '720p' | '1080p') => void;
  canUse1Month: boolean;
  onOpenAccessPass?: () => void;
  totalCharge: number;
  hasEnoughCredits: boolean;
  onOpenAddCredits?: () => void;
  isFreeEligible: boolean;
  freeRemaining: number;
  isGenerating: boolean;
  generateButtonText: string;
  onStartRender: () => void;
  disabled: boolean;
}

export const StickyExportBar: React.FC<StickyExportBarProps> = ({
  durationSec,
  resolution,
  onSelectResolution,
  canUse1Month,
  onOpenAccessPass,
  totalCharge,
  hasEnoughCredits,
  onOpenAddCredits,
  isFreeEligible,
  freeRemaining,
  isGenerating,
  generateButtonText,
  onStartRender,
  disabled,
}) => {
  const displaySecs = Math.round(durationSec);

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 bg-slate-950/95 backdrop-blur-md border-t border-slate-800/90 px-3 sm:px-6 py-2.5 shadow-[0_-8px_30px_rgba(0,0,0,0.7)] animate-in slide-in-from-bottom-2 duration-300">
      <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2.5 sm:gap-4">
        {/* Left Stats & Resolution Toggle */}
        <div className="w-full sm:w-auto flex items-center justify-between sm:justify-start gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-slate-400">
              <strong className="text-white">{displaySecs}s</strong> video
            </span>
            <span className="text-slate-600 hidden sm:inline">•</span>
            {totalCharge <= 0 ? (
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 font-mono text-[10px] font-bold border border-emerald-500/30">
                {isFreeEligible ? `FREE (${freeRemaining}/2)` : 'FREE'}
              </span>
            ) : (
              <div className="flex items-center gap-1.5 font-mono">
                <span
                  className={`font-bold text-[11px] ${
                    hasEnoughCredits ? 'text-[#00f5d4]' : 'text-rose-400'
                  }`}
                >
                  {totalCharge.toFixed(2)} Credits
                </span>
                {!hasEnoughCredits && onOpenAddCredits && (
                  <button
                    type="button"
                    onClick={onOpenAddCredits}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-[10px] font-semibold border border-rose-500/40 cursor-pointer"
                  >
                    <PlusCircle className="w-2.5 h-2.5" />
                    <span>Add</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Compact Resolution Pill */}
          <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => onSelectResolution('720p')}
              className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-all cursor-pointer ${
                resolution === '720p' || !canUse1Month
                  ? 'bg-[#00f5d4]/20 text-[#00f5d4] font-bold shadow-xs'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              720p
            </button>
            <button
              type="button"
              onClick={() => {
                if (!canUse1Month) {
                  onOpenAccessPass?.();
                  return;
                }
                onSelectResolution('1080p');
              }}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold transition-all cursor-pointer ${
                canUse1Month && resolution === '1080p'
                  ? 'bg-[#00f5d4]/20 text-[#00f5d4] font-bold shadow-xs'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {!canUse1Month && <Lock className="w-2.5 h-2.5 text-cyan-400 shrink-0" />}
              <span>1080p</span>
            </button>
          </div>
        </div>

        {/* Right Action Button */}
        <div className="w-full sm:w-auto flex items-center justify-end">
          <button
            type="button"
            onClick={onStartRender}
            disabled={disabled}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm bg-gradient-to-r from-[#00f5d4] to-[#00e5ff] hover:brightness-110 active:scale-98 disabled:opacity-50 text-slate-950 shadow-lg glow-cyan flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            {isGenerating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Video className="w-4 h-4" />
            )}
            <span className="truncate max-w-[260px] sm:max-w-none">
              {generateButtonText}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
