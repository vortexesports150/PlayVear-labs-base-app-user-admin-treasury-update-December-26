import React, { useEffect, useRef, useState } from 'react';
import { WordItem, SubtitleStyle } from '../types';
import { DualScriptText } from './DualScriptText';

interface TireRingPreviewProps {
  sampleWords: WordItem[];
  activeWordIndex: number;
  style: SubtitleStyle;
  isPlaying: boolean;
}

/**
 * Live 3-Word 3D Rotating Ring Subtitle Preview (Exclusive to 9:16 Vertical Format)
 * - Ring ribs rotate continuously Left -> Right at 60 deg/sec
 * - 3 words visible simultaneously on the ring:
 *   1. Left rising: Upcoming word (sampleWords[idx + 1]) rising up along left curve
 *   2. Center (Big): Current word (sampleWords[idx]) pinned prominently at user's chosen font size
 *   3. Right dipping: Previous word (sampleWords[idx - 1]) curving down & fading out on right side
 */
export const TireRingPreview: React.FC<TireRingPreviewProps> = ({
  sampleWords,
  activeWordIndex,
  style,
  isPlaying,
}) => {
  const [phaseDeg, setPhaseDeg] = useState(0);
  const [animWordProgress, setAnimWordProgress] = useState(1);
  const activeWordIndexRef = useRef(activeWordIndex);
  activeWordIndexRef.current = activeWordIndex;

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTime = performance.now();
    let lastSeenWordIdx = activeWordIndexRef.current;

    const tick = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;
      // Rotate 60 deg/sec Left -> Right across front ring face
      setPhaseDeg((prev) => (prev + dt * 60) % 360);
      if (activeWordIndexRef.current !== lastSeenWordIdx) {
        lastSeenWordIdx = activeWordIndexRef.current;
        setAnimWordProgress(0);
      } else {
        setAnimWordProgress((prev) => (prev >= 1 ? prev : Math.min(1, prev + dt / 0.45)));
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const wordProgress = isPlaying ? animWordProgress : 1;

  const ringColor = style.ringColor || '#00f5d4';
  const textColor = style.activeColor || '#00f5d4';
  const sideColor = style.baseColor || '#CBD5E1';

  const count = sampleWords.length || 1;
  const curIdx = ((activeWordIndex % count) + count) % count;
  const prevWord = count > 1 ? sampleWords[(curIdx - 1 + count) % count] : null;
  const activeWord = sampleWords[curIdx];
  const nextWord = count > 1 ? sampleWords[(curIdx + 1) % count] : null;

  // SVG front-facing cylindrical ring geometry (viewBox 0 0 260 72)
  const cx = 130;
  const cy = 36;
  const halfW = 122;
  const halfHCenter = 26;
  const halfHEdge = 15;
  const phaseRad = (phaseDeg * Math.PI) / 180;

  const bandHalfH = (nx: number) =>
    halfHCenter - (halfHCenter - halfHEdge) * Math.pow(Math.min(1, Math.abs(nx)), 1.85);

  const steps = 28;
  const topPts: string[] = [];
  const botPts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const nx = -1 + (2 * i) / steps;
    const x = cx + nx * halfW;
    const hh = bandHalfH(nx);
    topPts.push(`${x.toFixed(1)},${(cy - hh).toFixed(1)}`);
    botPts.unshift(`${x.toFixed(1)},${(cy + hh).toFixed(1)}`);
  }
  const bandPath = `M ${topPts.join(' L ')} L ${botPts.join(' L ')} Z`;
  const topRailPath = `M ${topPts.join(' L ')}`;
  const botRailPath = `M ${[...botPts].reverse().join(' L ')}`;

  // 24 cylindrical ring ribs rotating Left -> Right
  const numTreads = 24;
  const stepAngle = (Math.PI * 2) / numTreads;
  const ribs = Array.from({ length: numTreads }, (_, t) => {
    const raw = (((phaseRad + t * stepAngle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const signed = raw > Math.PI ? raw - Math.PI * 2 : raw;
    if (Math.abs(signed) >= Math.PI / 2 - 0.1) return null;

    const sinT = Math.sin(signed);
    const cosT = Math.cos(signed);
    const x = cx + halfW * 0.96 * sinT;
    const nx = (x - cx) / halfW;
    const hh = bandHalfH(nx);
    const fade = Math.abs(nx) > 0.74 ? Math.max(0, 1 - (Math.abs(nx) - 0.74) / 0.26) : 1;

    return { key: t, x, hh, cosT, fade };
  }).filter(Boolean) as Array<{ key: number; x: number; hh: number; cosT: number; fade: number }>;

  // Dynamic font size matching slider (24..72px -> 14..42px inside preview ring)
  const sliderSize = Math.min(76, Math.max(20, style.fontSize || 56));
  const rawPreviewPx = Math.round((sliderSize / 72) * 42);
  const fitPx = (txt: string, maxW: number, base: number) => {
    const est = txt.length * base * 0.54;
    return est > maxW ? Math.max(12, Math.round((base * maxW) / est)) : base;
  };

  // Smooth settle & side motion across wordProgress (0..1)
  const settle = Math.min(1, wordProgress / 0.35);
  const curThetaDeg = -18 * (1 - settle); // glides quickly from -18 deg -> 0 deg center
  const curX = Math.sin((curThetaDeg * Math.PI) / 180) * 84;
  const curY = (1 - Math.cos((curThetaDeg * Math.PI) / 180)) * 3;
  const curScale = 0.84 + 0.16 * settle;

  // Upcoming word on Left (-64 -> -44 deg) rising into view
  const nextThetaDeg = -64 + wordProgress * 20;
  const nextX = Math.sin((nextThetaDeg * Math.PI) / 180) * 86;
  const nextY = 5 - wordProgress * 2.5;
  const nextScale = 0.54 + wordProgress * 0.14;
  const nextOpacity = 0.28 + wordProgress * 0.44;

  // Previous word on Right (+44 -> +66 deg) dipping & fading out
  const prevThetaDeg = 44 + wordProgress * 22;
  const prevX = Math.sin((prevThetaDeg * Math.PI) / 180) * 86;
  const prevY = 2.5 + wordProgress * 3.5;
  const prevScale = 0.68 - wordProgress * 0.18;
  const prevOpacity = Math.max(0.05, 0.72 - wordProgress * 0.67);

  const curText = activeWord?.word || '';
  const nextText = nextWord?.word || '';
  const prevText = prevWord?.word || '';

  return (
    <div className="w-full mt-auto mb-3 relative select-none overflow-hidden">
      <div className="relative w-full aspect-[260/72]">
        <svg viewBox="0 0 260 72" className="w-full h-full block overflow-visible">
          <defs>
            <linearGradient id="ringEdgeMaskGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="white" stopOpacity="0" />
              <stop offset="14%" stopColor="white" stopOpacity="1" />
              <stop offset="86%" stopColor="white" stopOpacity="1" />
              <stop offset="100%" stopColor="white" stopOpacity="0" />
            </linearGradient>
            <mask id="ringFadeMask">
              <rect x="0" y="0" width="260" height="72" fill="url(#ringEdgeMaskGrad)" />
            </mask>
            <linearGradient id="ringSurfaceGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#080d17" stopOpacity="0.95" />
              <stop offset="50%" stopColor="#141e33" stopOpacity="0.96" />
              <stop offset="100%" stopColor="#080d17" stopOpacity="0.95" />
            </linearGradient>
            <filter id="ringRailGlow" x="-20%" y="-30%" width="140%" height="160%">
              <feGaussianBlur stdDeviation="2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <g mask="url(#ringFadeMask)">
            <path d={bandPath} fill="url(#ringSurfaceGrad)" />
            <path d={bandPath} fill={ringColor} fillOpacity="0.08" />

            {ribs.map((rb) => (
              <g key={rb.key} opacity={rb.fade}>
                <line
                  x1={rb.x}
                  y1={cy - rb.hh + 2}
                  x2={rb.x}
                  y2={cy - rb.hh + 7}
                  stroke={ringColor}
                  strokeWidth={0.9 + rb.cosT * 0.8}
                  strokeOpacity={0.35 + rb.cosT * 0.5}
                  strokeLinecap="round"
                />
                <line
                  x1={rb.x}
                  y1={cy + rb.hh - 7}
                  x2={rb.x}
                  y2={cy + rb.hh - 2}
                  stroke={ringColor}
                  strokeWidth={0.9 + rb.cosT * 0.8}
                  strokeOpacity={0.35 + rb.cosT * 0.5}
                  strokeLinecap="round"
                />
                <line
                  x1={rb.x}
                  y1={cy - rb.hh + 8}
                  x2={rb.x}
                  y2={cy + rb.hh - 8}
                  stroke={ringColor}
                  strokeWidth={0.7 + rb.cosT * 0.4}
                  strokeOpacity={0.1 * rb.cosT}
                />
              </g>
            ))}

            <path
              d={topRailPath}
              fill="none"
              stroke={ringColor}
              strokeWidth="2.1"
              filter="url(#ringRailGlow)"
              opacity="0.95"
            />
            <path
              d={botRailPath}
              fill="none"
              stroke={ringColor}
              strokeWidth="2.1"
              filter="url(#ringRailGlow)"
              opacity="0.95"
            />
          </g>
        </svg>

        {/* 3 Simultaneous Words on Ring: Upcoming (Left rising), Current (Center Big), Previous (Right fading) */}
        <div
          className="absolute inset-0 flex items-center justify-center pointer-events-none"
          style={{ fontFamily: `"${style.fontFamily}", sans-serif` }}
        >
          {nextText && (
            <span
              className="absolute font-bold whitespace-nowrap leading-none"
              style={{
                fontSize: `${fitPx(nextText, 84, rawPreviewPx)}px`,
                color: sideColor,
                opacity: nextOpacity,
                transform: `translate(${nextX.toFixed(1)}px, ${nextY.toFixed(1)}px) perspective(200px) rotateY(${nextThetaDeg.toFixed(1)}deg) scale(${nextScale.toFixed(3)})`,
                WebkitTextStroke: '0.5px #070b14',
              }}
              >
              <DualScriptText text={nextText} bengaliFont={style.fontFamily} />
            </span>
          )}

          <span
            className="relative z-10 font-extrabold tracking-wide whitespace-nowrap inline-block leading-none"
            style={{
              fontSize: `${fitPx(curText, 118, rawPreviewPx)}px`,
              color: textColor,
              opacity: 0.78 + 0.22 * settle,
              transform: `translate(${curX.toFixed(1)}px, ${curY.toFixed(1)}px) perspective(200px) rotateY(${curThetaDeg.toFixed(1)}deg) scale(${curScale.toFixed(3)})`,
              WebkitTextStroke: '0.6px #070b14',
            }}
          >
            <DualScriptText text={curText} bengaliFont={style.fontFamily} />
          </span>

          {prevText && (
            <span
              className="absolute font-bold whitespace-nowrap leading-none"
              style={{
                fontSize: `${fitPx(prevText, 84, rawPreviewPx)}px`,
                color: sideColor,
                opacity: prevOpacity,
                transform: `translate(${prevX.toFixed(1)}px, ${prevY.toFixed(1)}px) perspective(200px) rotateY(${prevThetaDeg.toFixed(1)}deg) scale(${prevScale.toFixed(3)})`,
                WebkitTextStroke: '0.5px #070b14',
              }}
            >
              <DualScriptText text={prevText} bengaliFont={style.fontFamily} />
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
