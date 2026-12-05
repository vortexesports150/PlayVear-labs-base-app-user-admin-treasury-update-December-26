import React from 'react';

export default function ComingSoonOverlay() {
  return (
    <div
      id="coming-soon-transparent-shield"
      className="fixed inset-0 z-[9999999] pointer-events-auto bg-transparent select-none flex items-center justify-center p-4"
      style={{ cursor: 'not-allowed' }}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onTouchStart={(e) => {
        e.stopPropagation();
      }}
    >
      {/* Centered Minimal Animated 'Coming Soon' Text - Permanent Lock, Clicks Do Nothing */}
      <div className="flex flex-col items-center justify-center select-none pointer-events-none">
        <h1 className="text-4xl sm:text-6xl md:text-7xl font-black uppercase tracking-widest bg-gradient-to-r from-cyan-400 via-[#00f3ff] to-fuchsia-500 bg-clip-text text-transparent drop-shadow-[0_0_35px_rgba(0,240,255,0.9)] animate-pulse text-center select-none font-sans">
          Coming Soon
        </h1>
      </div>
    </div>
  );
}
