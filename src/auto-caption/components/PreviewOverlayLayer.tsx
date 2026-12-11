import React, { useEffect, useRef, useState } from 'react';
import { PreviewOverlayThumbItem } from '../types';
import { chromaKeyGreenThumbnail, computeOverlayBox } from '../utils/overlayHelper';

export interface OverlayTransformPatch {
  customX?: number;
  customY?: number;
  customScale?: number;
}

interface PreviewOverlayLayerProps {
  overlays?: PreviewOverlayThumbItem[];
  currentTime: number;
  aspectType: '9:16' | '16:9' | '1:1' | '4:5';
  zIndexClass?: string;
  variant?: 'overlay' | 'bg';
  renderMode?: 'full' | 'media' | 'controls';
  onTransformChange?: (id: string, patch: OverlayTransformPatch) => void;
  onInteractionStart?: () => void;
}

type DragSession = {
  id: string;
  mode: 'move' | 'resize';
  startClientX: number;
  startClientY: number;
  stageW: number;
  stageH: number;
  stageLeft: number;
  stageTop: number;
  startCenterX: number;
  startCenterY: number;
  startScale: number;
  startDist: number;
  lastX: number;
  lastY: number;
  lastScale: number;
};

/**
 * Renders ultra-lightweight (~5-6 KB) static overlay / BG thumbnails synced to the preview clock.
 * Preserves natural aspect ratio (never forcibly zooms/crops) and provides a visible border
 * with drag-to-move and 4-corner proportional resize handles for mobile & desktop.
 */
export const PreviewOverlayLayer: React.FC<PreviewOverlayLayerProps> = ({
  overlays,
  currentTime,
  aspectType,
  zIndexClass = 'z-[5]',
  variant = 'overlay',
  renderMode = 'full',
  onTransformChange,
  onInteractionStart,
}) => {
  const dragRef = useRef<DragSession | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const pendingPatchRef = useRef<{ id: string; patch: OverlayTransformPatch } | null>(null);
  const onTransformChangeRef = useRef(onTransformChange);
  onTransformChangeRef.current = onTransformChange;
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [keyedThumbs, setKeyedThumbs] = useState<Record<string, string>>({});
  const overlaysRef = useRef(overlays);
  overlaysRef.current = overlays;

  const keyTargetSig = (overlays || [])
    .filter((ov) => ov.mediaType === 'video' && ov.removeGreenScreen && ov.thumbUrl)
    .map((ov) => {
      const simPct = Math.round((ov.greenScreenSensitivity ?? 0.08) * 100);
      return `${ov.id}:${simPct}:${ov.thumbUrl.length}:${ov.thumbUrl.slice(-16)}`;
    })
    .join('|');

  useEffect(() => {
    if (!keyTargetSig) return;
    let cancelled = false;
    const targets = (overlaysRef.current || []).filter(
      (ov) => ov.mediaType === 'video' && ov.removeGreenScreen && ov.thumbUrl
    );
    const uniquePairs = new Map<string, { url: string; sim: number }>();
    for (const t of targets) {
      const sim = Math.max(0.02, Math.min(0.45, Number(t.greenScreenSensitivity ?? 0.08)));
      const simPct = Math.round(sim * 100);
      const cacheKey = `${t.thumbUrl}::${simPct}`;
      if (!uniquePairs.has(cacheKey)) {
        uniquePairs.set(cacheKey, { url: t.thumbUrl, sim });
      }
    }
    const pairEntries = Array.from(uniquePairs.entries());
    if (pairEntries.length === 0) return;

    Promise.all(
      pairEntries.map(async ([cacheKey, { url, sim }]) => {
        const keyed = await chromaKeyGreenThumbnail(url, sim);
        return [cacheKey, keyed] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      setKeyedThumbs((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const [cacheKey, keyedUrl] of entries) {
          if (next[cacheKey] !== keyedUrl) {
            next[cacheKey] = keyedUrl;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [keyTargetSig]);

  const flushPendingTransform = () => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    const pending = pendingPatchRef.current;
    if (pending && onTransformChangeRef.current) {
      pendingPatchRef.current = null;
      onTransformChangeRef.current(pending.id, pending.patch);
    }
  };

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      pendingPatchRef.current = null;
      dragRef.current = null;
    };
  }, []);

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

  const showMedia = renderMode === 'full' || renderMode === 'media';
  const showControls = Boolean(onTransformChange) && (renderMode === 'full' || renderMode === 'controls');

  const isBg = variant === 'bg';
  const borderIdleClass = isBg ? 'border-emerald-400/90' : 'border-[#00f5d4]/90';
  const borderActiveClass = isBg ? 'border-emerald-300 shadow-[0_0_0_2px_rgba(52,211,153,0.45)]' : 'border-cyan-200 shadow-[0_0_0_2px_rgba(0,245,212,0.45)]';
  const handleBgClass = isBg ? 'bg-emerald-400 hover:bg-emerald-300' : 'bg-[#00f5d4] hover:bg-cyan-200';

  const getStageRect = (el: HTMLElement | null) => {
    const parent = el?.offsetParent as HTMLElement | null;
    if (parent) return parent.getBoundingClientRect();
    return el?.parentElement?.getBoundingClientRect() || null;
  };

  const scheduleTransform = (id: string, patch: OverlayTransformPatch) => {
    pendingPatchRef.current = { id, patch };
    if (rafIdRef.current === null) {
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        const pending = pendingPatchRef.current;
        if (pending && onTransformChangeRef.current) {
          pendingPatchRef.current = null;
          onTransformChangeRef.current(pending.id, pending.patch);
        }
      });
    }
  };

  const handleMovePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    ov: PreviewOverlayThumbItem,
    centerXNorm: number,
    centerYNorm: number
  ) => {
    if (!onTransformChange) return;
    e.stopPropagation();
    onInteractionStart?.();
    const stageRect = getStageRect(e.currentTarget);
    if (!stageRect || stageRect.width <= 0 || stageRect.height <= 0) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}

    const initScale =
      typeof ov.customScale === 'number' && Number.isFinite(ov.customScale) ? ov.customScale : 1.0;

    dragRef.current = {
      id: ov.id,
      mode: 'move',
      startClientX: e.clientX,
      startClientY: e.clientY,
      stageW: stageRect.width,
      stageH: stageRect.height,
      stageLeft: stageRect.left,
      stageTop: stageRect.top,
      startCenterX: centerXNorm,
      startCenterY: centerYNorm,
      startScale: initScale,
      startDist: 1,
      lastX: Number(centerXNorm.toFixed(4)),
      lastY: Number(centerYNorm.toFixed(4)),
      lastScale: initScale,
    };
    setActiveDragId(ov.id);
  };

  const handleResizePointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    ov: PreviewOverlayThumbItem,
    centerXNorm: number,
    centerYNorm: number
  ) => {
    if (!onTransformChange) return;
    e.stopPropagation();
    onInteractionStart?.();
    const boxEl = e.currentTarget.parentElement;
    const stageRect = getStageRect(boxEl);
    if (!stageRect || stageRect.width <= 0 || stageRect.height <= 0) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}

    const cxPx = stageRect.left + centerXNorm * stageRect.width;
    const cyPx = stageRect.top + centerYNorm * stageRect.height;
    const startDist = Math.max(14, Math.hypot(e.clientX - cxPx, e.clientY - cyPx));
    const initScale =
      typeof ov.customScale === 'number' && Number.isFinite(ov.customScale) ? ov.customScale : 1.0;

    dragRef.current = {
      id: ov.id,
      mode: 'resize',
      startClientX: e.clientX,
      startClientY: e.clientY,
      stageW: stageRect.width,
      stageH: stageRect.height,
      stageLeft: stageRect.left,
      stageTop: stageRect.top,
      startCenterX: centerXNorm,
      startCenterY: centerYNorm,
      startScale: initScale,
      startDist,
      lastX: Number(centerXNorm.toFixed(4)),
      lastY: Number(centerYNorm.toFixed(4)),
      lastScale: initScale,
    };
    setActiveDragId(ov.id);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const sess = dragRef.current;
    if (!sess || !onTransformChange) return;
    e.stopPropagation();

    if (sess.mode === 'move') {
      const dx = (e.clientX - sess.startClientX) / sess.stageW;
      const dy = (e.clientY - sess.startClientY) / sess.stageH;
      const nextX = Math.max(0.0, Math.min(1.0, Number((sess.startCenterX + dx).toFixed(4))));
      const nextY = Math.max(0.0, Math.min(1.0, Number((sess.startCenterY + dy).toFixed(4))));
      if (nextX === sess.lastX && nextY === sess.lastY) return;
      sess.lastX = nextX;
      sess.lastY = nextY;
      scheduleTransform(sess.id, {
        customX: nextX,
        customY: nextY,
        customScale: sess.startScale,
      });
    } else {
      const cxPx = sess.stageLeft + sess.startCenterX * sess.stageW;
      const cyPx = sess.stageTop + sess.startCenterY * sess.stageH;
      const curDist = Math.max(8, Math.hypot(e.clientX - cxPx, e.clientY - cyPx));
      const ratio = curDist / sess.startDist;
      const nextScale = Math.max(0.15, Math.min(2.5, Number((sess.startScale * ratio).toFixed(3))));
      if (nextScale === sess.lastScale) return;
      sess.lastScale = nextScale;
      scheduleTransform(sess.id, {
        customX: sess.startCenterX,
        customY: sess.startCenterY,
        customScale: nextScale,
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    flushPendingTransform();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    dragRef.current = null;
    setActiveDragId((prev) => (prev === null ? prev : null));
  };

  return (
    <>
      {activeItems.map((ov) => {
        const box = computeOverlayBox(
          virtualW,
          virtualH,
          ov.width,
          ov.height,
          ov.size,
          ov.position,
          ov.customX,
          ov.customY,
          ov.customScale
        );
        const leftPct = (box.x / virtualW) * 100;
        const topPct = (box.y / virtualH) * 100;
        const widthPct = (box.w / virtualW) * 100;
        const heightPct = (box.h / virtualH) * 100;
        const centerXNorm = (box.x + box.w / 2) / virtualW;
        const centerYNorm = (box.y + box.h / 2) / virtualH;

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

        const isDraggingThis = activeDragId === ov.id;
        if (!isDraggingThis) {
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
        }

        const labelText = isBg
          ? ov.mediaType === 'video'
            ? 'BG Vid'
            : 'BG Img'
          : ov.mediaType === 'video'
          ? 'OV Vid'
          : 'OV Img';

        return (
          <div
            key={`${renderMode}-${ov.id}`}
            onPointerDown={
              showControls
                ? (e) => handleMovePointerDown(e, ov, centerXNorm, centerYNorm)
                : undefined
            }
            onPointerMove={showControls ? handlePointerMove : undefined}
            onPointerUp={showControls ? handlePointerUp : undefined}
            onPointerCancel={showControls ? handlePointerUp : undefined}
            className={`absolute select-none ${zIndexClass} ${
              showControls
                ? `pointer-events-auto cursor-grab active:cursor-grabbing border-2 rounded-md ${
                    isDraggingThis ? borderActiveClass : borderIdleClass
                  }`
                : 'pointer-events-none'
            }`}
            style={{
              left: `${leftPct.toFixed(2)}%`,
              top: `${topPct.toFixed(2)}%`,
              width: `${widthPct.toFixed(2)}%`,
              height: `${heightPct.toFixed(2)}%`,
              opacity,
              touchAction: showControls ? 'none' : undefined,
              transform:
                tx !== 0 || ty !== 0 || sc !== 1
                  ? `translate3d(${tx.toFixed(1)}%, ${ty.toFixed(1)}%, 0) scale(${sc.toFixed(3)})`
                  : undefined,
            }}
            title={showControls ? 'Drag to move · Drag corners to resize' : undefined}
          >
            {showMedia && (
              <img
                src={
                  ov.mediaType === 'video' && ov.removeGreenScreen
                    ? keyedThumbs[
                        `${ov.thumbUrl}::${Math.round(
                          Math.max(0.02, Math.min(0.45, Number(ov.greenScreenSensitivity ?? 0.08))) *
                            100
                        )}`
                      ] || ov.thumbUrl
                    : ov.thumbUrl
                }
                alt=""
                decoding="async"
                draggable={false}
                className="w-full h-full object-contain pointer-events-none select-none rounded-[4px]"
              />
            )}

            {showControls && (
              <>
                {/* 4 Corner Proportional Resize Handles */}
                {(
                  [
                    { key: 'tl', pos: '-top-2 -left-2 cursor-nwse-resize' },
                    { key: 'tr', pos: '-top-2 -right-2 cursor-nesw-resize' },
                    { key: 'bl', pos: '-bottom-2 -left-2 cursor-nesw-resize' },
                    { key: 'br', pos: '-bottom-2 -right-2 cursor-nwse-resize' },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    aria-label={`Resize ${labelText}`}
                    title="Drag corner to resize"
                    onPointerDown={(e) =>
                      handleResizePointerDown(e, ov, centerXNorm, centerYNorm)
                    }
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    style={{ touchAction: 'none' }}
                    className={`absolute ${c.pos} w-4 h-4 rounded-full ${handleBgClass} border-2 border-slate-950 shadow-md`}
                  />
                ))}
              </>
            )}
          </div>
        );
      })}
    </>
  );
};
