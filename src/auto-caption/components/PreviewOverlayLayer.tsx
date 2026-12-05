import React from 'react';
import { PreviewOverlayThumbItem } from '../types';
import { computeOverlayBox } from '../utils/overlayHelper';

interface PreviewOverlayLayerProps {
  overlays?: PreviewOverlayThumbItem[];
  currentTime: number;
  aspectType: '9:16' | '16:9' | '1:1' | '4:5';
  zIndexClass?: string;
}

/**
 * Renders ultra-lightweight (~3-4 KB) static overlay thumbnails synced to the preview clock.
 * Never mounts or plays <video> elements so Live Preview stays 100% smooth and hang-free.
 */
export const PreviewOverlayLayer: React.FC<PreviewOverlayLayerProps> = ({
  overlays,
  currentTime,
  aspectType,
  zIndexClass = 'z-[5]',
}) => {
  if (!overlays || overlays.length === 0) return null;

  const activeItems = overlays.filter(
    (ov) => ov.thumbUrl && currentTime >= ov.start && currentTime <= ov.end
  );
  if (activeItems.length === 0) return null;

  const virtualW = aspectType === '16:9' ? 1920 : 1080;
  const virtualH =
    aspectType === '9:16'
      ? 1920
      : aspectType === '4:5'
      ? 1350
      : 1080;

  return (
    <>
      {activeItems.map((ov) => {
        const box = computeOverlayBox(
          virtualW,
          virtualH,
          ov.width,
          ov.height,
          ov.size,
          ov.position
        );
        const leftPct = (box.x / virtualW) * 100;
        const topPct = (box.y / virtualH) * 100;
        const widthPct = (box.w / virtualW) * 100;
        const heightPct = (box.h / virtualH) * 100;

        const dur = Math.max(0.15, ov.end - ov.start);
        const inDur = Math.min(0.22, dur * 0.3);
        const outDur = Math.min(0.2, dur * 0.28);
        const elapsed = Math.max(0, currentTime - ov.start);
        const remaining = Math.max(0, ov.end - currentTime);

        const inP = inDur > 0.01 ? Math.min(1, elapsed / inDur) : 1;
        const outP = outDur > 0.01 ? Math.min(1, remaining / outDur) : 1;
        const ease = Math.min(inP, outP);

        let opacity = 1;
        let tx = 0;
        let ty = 0;
        let sc = 1;

        switch (ov.animation) {
          case 'fade':
            opacity = ease;
            break;
          case 'zoom':
            opacity = ease;
            sc = 0.82 + 0.18 * ease;
            break;
          case 'slide_up':
            opacity = ease;
            ty = (1 - ease) * 16;
            break;
          case 'slide_down':
            opacity = ease;
            ty = -(1 - ease) * 16;
            break;
          case 'slide_left':
            opacity = ease;
            tx = (1 - ease) * 18;
            break;
          case 'slide_right':
            opacity = ease;
            tx = -(1 - ease) * 18;
            break;
          default:
            break;
        }

        return (
          <div
            key={ov.id}
            className={`pointer-events-none select-none absolute overflow-hidden ${
              box.isCover ? '' : 'rounded-lg shadow-lg'
            } ${zIndexClass}`}
            style={{
              left: `${leftPct.toFixed(2)}%`,
              top: `${topPct.toFixed(2)}%`,
              width: `${widthPct.toFixed(2)}%`,
              height: `${heightPct.toFixed(2)}%`,
              opacity,
              transform:
                tx !== 0 || ty !== 0 || sc !== 1
                  ? `translate3d(${tx.toFixed(1)}%, ${ty.toFixed(1)}%, 0) scale(${sc.toFixed(3)})`
                  : undefined,
            }}
          >
            <img
              src={ov.thumbUrl}
              alt=""
              decoding="async"
              draggable={false}
              className={`w-full h-full ${box.isCover ? 'object-cover' : 'object-contain'}`}
            />
          </div>
        );
      })}
    </>
  );
};
