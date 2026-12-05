import React, { useEffect, useRef } from 'react';

interface ChatGPTDotMatrixProps {
  progress: number;
  label?: string;
}

export const ChatGPTDotMatrix: React.FC<ChatGPTDotMatrixProps> = ({
  progress,
  label = 'Processing...',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const clampedProgress = Math.max(0, Math.min(100, Math.round(progress)));
  const progressRef = useRef(clampedProgress);
  progressRef.current = clampedProgress;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;
    const startTime = performance.now();

    const updateSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(rect.width * dpr);
      canvas.height = Math.floor(rect.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    updateSize();

    const cols = 15;
    const rows = 22;

    const render = (now: number) => {
      const elapsed = (now - startTime) * 0.0018;
      const rect = canvas.getBoundingClientRect();
      const width = rect.width;
      const height = rect.height;

      if (width <= 0 || height <= 0) {
        animationFrameId = requestAnimationFrame(render);
        return;
      }

      ctx.clearRect(0, 0, width, height);

      const paddingX = Math.max(10, width * 0.08);
      const paddingY = Math.max(10, height * 0.075);
      const stepX = (width - paddingX * 2) / (cols - 1);
      const stepY = (height - paddingY * 2) / (rows - 1);
      const dotScale = Math.max(0.45, Math.min(1, width / 280));

      const pctNorm = progressRef.current / 100;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = paddingX + c * stepX;
          const y = paddingY + r * stepY;

          const nx = c / (cols - 1);
          const ny = r / (rows - 1);

          const wave1 = Math.sin(nx * 4.0 - ny * 3.2 + elapsed * 2.6);
          const wave2 = Math.cos(nx * 3.2 + ny * 4.0 - elapsed * 2.0);
          const wave3 = Math.sin((nx + ny) * 4.8 - elapsed * 3.0);
          const fluidVal = (wave1 + wave2 + wave3 + 3) / 6;

          const waveFront = pctNorm * 1.25 - 0.12;
          const distToFront = Math.abs(ny * 0.75 + nx * 0.25 - waveFront);
          const progressIntensity = Math.max(0, 1 - distToFront * 2.4);

          const intensity = Math.min(
            1,
            Math.max(0, fluidVal * 0.72 + progressIntensity * 0.55)
          );

          const isMagenta = ((c * 7 + r * 13) % 10) >= 8;

          ctx.beginPath();

          if (intensity > 0.44) {
            const glowStrength = (intensity - 0.44) / 0.56;
            const radius = (2.2 + glowStrength * 1.4) * dotScale;

            ctx.shadowBlur = Math.round(9 * glowStrength * dotScale);
            ctx.shadowColor = isMagenta
              ? 'rgba(247, 37, 133, 0.9)'
              : 'rgba(0, 245, 212, 0.9)';

            if (glowStrength > 0.75) {
              ctx.fillStyle = '#ffffff';
            } else if (isMagenta) {
              ctx.fillStyle = `rgba(247, 37, 133, ${0.45 + glowStrength * 0.55})`;
            } else {
              ctx.fillStyle = `rgba(0, 245, 212, ${0.45 + glowStrength * 0.55})`;
            }

            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.shadowBlur = 0;
            ctx.shadowColor = 'transparent';
            ctx.fillStyle = 'rgba(65, 85, 120, 0.28)';
            ctx.arc(x, y, 1.85 * dotScale, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      animationFrameId = requestAnimationFrame(render);
    };

    animationFrameId = requestAnimationFrame(render);

    const handleResize = () => {
      updateSize();
    };

    window.addEventListener('resize', handleResize);
    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return (
    <div className="flex flex-col items-center justify-center w-full px-4 animate-in fade-in duration-300">
      <div className="w-full max-w-[140px] sm:max-w-[152px] mb-2">
        <p className="text-xs font-medium text-zinc-400 tracking-tight text-center truncate">
          {label}
        </p>
      </div>

      {/* Compact Half-Size Processor Matrix Card */}
      <div className="relative w-full max-w-[140px] sm:max-w-[152px] aspect-[3/4] rounded-xl overflow-hidden bg-[#050811] border border-white/10 shadow-xl">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(0,245,212,0.04)_0%,transparent_75%)] pointer-events-none" />

        <canvas
          ref={canvasRef}
          className="w-full h-full block"
        />

        <div className="absolute bottom-2 right-2 z-10 pointer-events-none">
          <div className="px-1.5 py-0.5 rounded-md bg-zinc-900/90 backdrop-blur-md border border-white/10 text-[11px] font-mono font-medium text-zinc-200 tabular-nums">
            {clampedProgress}%
          </div>
        </div>
      </div>
    </div>
  );
};

