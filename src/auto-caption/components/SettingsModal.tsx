import React, { useState } from 'react';
import { X, Key, Check, AlertCircle, RefreshCw, Zap } from 'lucide-react';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  hasEnvKey: boolean;
  sessionKey: string;
  sessionKey2?: string;
  onSaveSessionKeys: (key1: string, key2: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  hasEnvKey,
  sessionKey,
  sessionKey2 = '',
  onSaveSessionKeys,
}) => {
  const [key1, setKey1] = useState(sessionKey);
  const [key2, setKey2] = useState(sessionKey2);
  const [savedSuccess, setSavedSuccess] = useState(false);

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSessionKeys(key1.trim(), key2.trim());
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      onClose();
    }, 700);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-md rounded-2xl bg-[#0d131f] border border-slate-800 p-6 shadow-2xl relative glow-cyan-sm">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-[#00f5d4]/10 border border-[#00f5d4]/30 flex items-center justify-center text-[#00f5d4]">
            <Zap className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white">PlayVear Labs API Settings</h3>
            <p className="text-xs text-slate-400 font-mono">Speech Recognition &amp; Caption Engine</p>
          </div>
        </div>

        {/* Environment Status Badge */}
        <div className="p-3 rounded-xl border border-slate-800 bg-slate-900/60 mb-5 text-xs">
          <div className="flex items-center justify-between mb-1">
            <span className="text-slate-400">Server API Configuration:</span>
            {hasEnvKey ? (
              <span className="inline-flex items-center gap-1 text-[#00f5d4] font-medium font-mono text-[11px]">
                <Check className="w-3.5 h-3.5" />
                Active
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-amber-400 font-medium font-mono text-[11px]">
                <AlertCircle className="w-3.5 h-3.5" />
                Not Configured
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-[#00f5d4] mt-2 font-medium">
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Dual Key Failover Active</span>
          </div>
          <p className="text-[11px] text-slate-500 leading-normal mt-1">
            Supports Groq keys (gsk_...) and Gemini Free Tier keys (AIza...). Providing a Gemini key activates high-aesthetic Vox/Kurzgesagt Motion Explainer designs.
          </p>
        </div>

        {/* Dual Key Inputs */}
        <form onSubmit={handleSave} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1 flex items-center justify-between">
              <span>Primary API Key</span>
              <span className="text-[10px] text-[#00f5d4] font-mono">Groq / Gemini Free</span>
            </label>
            <input
              type="password"
              placeholder="gsk_... or AIzaSy..."
              value={key1}
              onChange={(e) => setKey1(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-750 text-white text-xs font-mono outline-none focus:border-[#00f5d4] transition-colors"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1 flex items-center justify-between">
              <span>Backup API Key (Failover)</span>
              <span className="text-[10px] text-amber-400 font-mono">Key #2 (Backup)</span>
            </label>
            <input
              type="password"
              placeholder="Backup key (gsk_... or AIzaSy...)"
              value={key2}
              onChange={(e) => setKey2(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-750 text-white text-xs font-mono outline-none focus:border-[#00f5d4] transition-colors"
            />
            <span className="text-[10px] text-slate-500 mt-1 block">
              If Key #1 is unavailable or rate limited, requests seamlessly fail over to Key #2.
            </span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-[#00f5d4] hover:bg-[#00e5ff] text-slate-950 transition-all cursor-pointer glow-cyan-sm"
            >
              {savedSuccess ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Saved!</span>
                </>
              ) : (
                <span>Save API Keys</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
