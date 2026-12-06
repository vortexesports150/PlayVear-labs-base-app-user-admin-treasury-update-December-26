import React, { useRef, useState } from 'react';
import { UploadCloud, FileVideo } from 'lucide-react';

interface UploadStepProps {
  onFileSelected: (file: File) => void;
  freeRemaining?: number;
  ratePerSec?: number;
  userCredits?: number;
  onOpenAddCredits?: () => void;
}

export const UploadStep: React.FC<UploadStepProps> = ({
  onFileSelected,
  freeRemaining = 2,
  ratePerSec = 0.15,
  userCredits = 0,
  onOpenAddCredits,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      if (
        file.type.startsWith('video/') ||
        file.type.startsWith('audio/') ||
        /\.(mp4|mov|webm|mkv|m4v|3gp|avi|mp3|wav|m4a|aac|ogg|opus|flac)$/i.test(file.name || '')
      ) {
        onFileSelected(file);
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      onFileSelected(e.target.files[0]);
      e.target.value = '';
    }
  };

  return (
    <div className="w-full max-w-xl mx-auto py-8 px-4 animate-in fade-in duration-300 space-y-4">
      {/* Upload Zone */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        className={`relative rounded-2xl border-2 border-dashed p-10 sm:p-14 text-center transition-all cursor-pointer group ${
          isDragging
            ? 'border-[#00f5d4] bg-[#00f5d4]/5 glow-cyan'
            : 'border-slate-800 hover:border-[#00f5d4]/60 bg-slate-900/40 hover:bg-slate-900/70'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/*,audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/m4a,audio/aac,audio/ogg,audio/webm,audio/*,.mp3,.wav,.m4a,.aac,.ogg"
          className="hidden"
          onChange={handleFileChange}
        />

        <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-slate-800/80 border border-slate-700/80 flex items-center justify-center text-slate-400 group-hover:text-[#00f5d4] group-hover:border-[#00f5d4]/50 group-hover:bg-[#00f5d4]/10 transition-all glow-cyan-sm">
          <UploadCloud className="w-8 h-8" />
        </div>

        <h3 className="text-base font-semibold text-white mb-1">
          Drop your video or audio file here
        </h3>
        <p className="text-xs text-slate-400 mb-5">
          Supports MP4, MOV, WebM, MP3, WAV, M4A • Max 160 MB • Max 1 Minute
        </p>

        <button
          type="button"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#00f5d4] text-slate-950 hover:bg-[#00e5ff] shadow-sm transition-all pointer-events-none"
        >
          <FileVideo className="w-3.5 h-3.5" />
          <span>Select Video or Audio</span>
        </button>
      </div>
    </div>
  );
};
