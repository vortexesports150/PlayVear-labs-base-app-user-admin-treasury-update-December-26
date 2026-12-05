import React from 'react';
import {
  X,
  Film,
  Lightbulb,
  Camera,
  FileCheck2,
} from 'lucide-react';

interface VideoHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const VideoHelpModal: React.FC<VideoHelpModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto">
      <div className="relative w-full max-w-lg bg-[#080d16] border border-cyan-500/40 rounded-3xl p-5 sm:p-6 text-slate-100 shadow-[0_0_50px_rgba(0,240,255,0.2)] space-y-4 my-auto animate-in zoom-in-95 duration-200">
        
        {/* Clean Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-cyan-900/40">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-cyan-950 border border-cyan-400/70 flex items-center justify-center text-cyan-400 shadow-[0_0_12px_rgba(0,240,255,0.25)] shrink-0">
              <Film className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2">
                Video Reference Guidelines
              </h2>
              <p className="text-[11px] text-neutral-400">
                Best practices for using reference videos effectively
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-full bg-neutral-900 hover:bg-cyan-950 border border-neutral-700 hover:border-cyan-400 text-slate-400 hover:text-white flex items-center justify-center transition-all cursor-pointer shrink-0"
            title="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body - Ultra Clean 3 Step Layout */}
        <div className="space-y-3.5 text-xs max-h-[70vh] overflow-y-auto pr-1">
          
          {/* STEP 1: Main Clarification */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-cyan-950/40 via-[#0a1215] to-[#0a0f18] border border-cyan-500/50 space-y-2 shadow-[0_0_18px_rgba(0,240,255,0.1)]">
            <div className="flex items-center gap-2 text-cyan-300 font-bold text-xs sm:text-sm">
              <Lightbulb className="h-4.5 w-4.5 text-cyan-400 shrink-0" />
              <span>1. Why and how to use a reference video?</span>
            </div>

            <div className="text-slate-200 leading-relaxed text-[11.5px] space-y-2">
              <p>
                To make your avatar video dynamic, you can provide an optional reference video. 
                <strong>This is completely optional.</strong> You can also generate great videos with just photos and audio.
              </p>
              <div className="bg-cyan-950/40 p-2.5 rounded-xl border border-cyan-500/30">
                <p><strong>How it works:</strong> The AI transfers head tilts, natural smiles, and gestures from the reference video onto your photo avatar seamlessly.</p>
              </div>
            </div>
          </div>

          {/* STEP 2: Studio Best Practices */}
          <div className="p-4 rounded-2xl bg-[#0d1422] border border-cyan-500/30 space-y-2.5">
            <div className="flex items-center gap-2 text-cyan-300 font-bold text-xs sm:text-sm">
              <Camera className="h-4 w-4 text-cyan-400 shrink-0" />
              <span>2. Best practices for optimal output</span>
            </div>

            <div className="space-y-2 text-[11px] pt-0.5">
              <p className="text-slate-300">
                For highest fidelity results, record your reference video in a clean, stable setting:
              </p>
              <ul className="list-disc list-inside text-slate-300 space-y-1">
                <li>Keep the presenter posture and position consistent with the portrait photo.</li>
                <li>Match lighting and camera angle between your photo and video reference.</li>
                <li>Avoid extreme movement (e.g. running or jumping while presenting).</li>
              </ul>
            </div>
          </div>

          {/* STEP 3: Simple Summary */}
          <div className="p-4 rounded-2xl bg-neutral-900/50 border border-neutral-700 space-y-2">
            <p className="text-[11px] text-slate-300">
              ✅ <strong>Photo & Audio Only:</strong> If you don't need motion guidance, you do not need to attach a video. Image and voice track are all you need.
            </p>
          </div>

          {/* STEP 4: Upload Limits */}
          <div className="p-4 rounded-2xl bg-[#0d1422] border border-cyan-500/30 space-y-2">
            <div className="flex items-center gap-2 text-cyan-300 font-bold text-xs sm:text-sm">
              <FileCheck2 className="h-4 w-4 text-cyan-400 shrink-0" />
              <span>3. File Size & Rules</span>
            </div>

            <ul className="space-y-1.5 text-[11px] text-slate-300 list-disc list-inside leading-relaxed pl-1">
              <li>
                <strong className="text-white">File Size:</strong> Maximum reference video size is <strong className="text-cyan-300 font-mono">15 MB</strong> (MP4 / WebM).
              </li>
              <li>
                <strong className="text-white">Max Duration:</strong> Maximum reference video length is <strong className="text-cyan-300 font-mono">15 seconds</strong>.
              </li>
              <li>
                <strong className="text-white">Photo + Video:</strong> The photo sets facial likeness, and the optional video guides gestures and cadence.
              </li>
            </ul>
          </div>

        </div>

        {/* Clean Footer */}
        <div className="pt-3 border-t border-cyan-900/40 flex items-center justify-between">
          <span className="text-[10px] text-neutral-500 font-mono">PlayVear Labs</span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-full bg-gradient-to-r from-cyan-400 to-cyan-500 hover:from-cyan-300 hover:to-cyan-400 text-black text-xs font-bold shadow-[0_0_18px_rgba(0,240,255,0.35)] transition-all cursor-pointer active:scale-95"
          >
            Understood
          </button>
        </div>

      </div>
    </div>
  );
};
