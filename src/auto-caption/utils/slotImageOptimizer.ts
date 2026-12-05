export function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Invalid image data URL');
  }
  const meta = dataUrl.slice(0, commaIdx);
  const mimeMatch = /data:([^;]+);/i.exec(meta);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const base64 = dataUrl.slice(commaIdx + 1);
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

async function loadImageSource(file: File | Blob): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, dx: number, dy: number, dw: number, dh: number) => void;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, dx, dy, dw, dh) => ctx.drawImage(bitmap, dx, dy, dw, dh),
        cleanup: () => {
          try {
            bitmap.close();
          } catch {}
        },
      };
    } catch {
      // Fall through to object URL
    }
  }

  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      const objUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = (e) => reject(e);
        image.src = objUrl;
      });
      return {
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, dx, dy, dw, dh) => ctx.drawImage(img, dx, dy, dw, dh),
        cleanup: () => {
          try {
            URL.revokeObjectURL(objUrl);
          } catch {}
        },
      };
    } catch {
      // Fall through to FileReader
    }
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode image data URL'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  const isBlobUrl = dataUrl.startsWith('blob:');
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Invalid image format'));
    image.src = dataUrl;
  });

  return {
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    draw: (ctx, dx, dy, dw, dh) => ctx.drawImage(img, dx, dy, dw, dh),
    cleanup: () => {
      if (isBlobUrl) {
        try {
          URL.revokeObjectURL(dataUrl);
        } catch {}
      }
    },
  };
}

export async function compressCustomSlotPng(
  source: File | Blob | string,
  maxSide = 1080
): Promise<{ dataUrl: string; width: number; height: number }> {
  const fileOrBlob = typeof source === 'string' ? dataUrlToBlob(source) : source;
  const loaded = await loadImageSource(fileOrBlob);
  try {
    const rawW = Math.max(1, loaded.width || 1);
    const rawH = Math.max(1, loaded.height || 1);
    const sc = Math.min(1, maxSide / Math.max(rawW, rawH));
    const cw = Math.max(32, Math.round(rawW * sc));
    const ch = Math.max(32, Math.round(rawH * sc));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Canvas unavailable');
    }
    ctx.clearRect(0, 0, cw, ch);
    loaded.draw(ctx, 0, 0, cw, ch);

    let outCanvas = canvas;
    let finalW = cw;
    let finalH = ch;

    try {
      const pixels = ctx.getImageData(0, 0, cw, ch).data;
      let minX = cw;
      let minY = ch;
      let maxX = -1;
      let maxY = -1;
      let hasTransparent = false;

      for (let py = 0; py < ch; py++) {
        const rowOff = py * cw * 4;
        for (let px = 0; px < cw; px++) {
          const a = pixels[rowOff + px * 4 + 3];
          if (a < 245) hasTransparent = true;
          if (a > 12) {
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
          }
        }
      }

      if (hasTransparent && maxX > minX + 8 && maxY > minY + 8) {
        const rawCropW = maxX - minX + 1;
        const rawCropH = maxY - minY + 1;
        if (rawCropW < cw * 0.96 || rawCropH < ch * 0.96) {
          const pad = Math.max(2, Math.round(Math.max(rawCropW, rawCropH) * 0.015));
          const sx = Math.max(0, minX - pad);
          const sy = Math.max(0, minY - pad);
          const ex = Math.min(cw, maxX + 1 + pad);
          const ey = Math.min(ch, maxY + 1 + pad);
          const cropW = Math.max(16, ex - sx);
          const cropH = Math.max(16, ey - sy);

          const cropped = document.createElement('canvas');
          cropped.width = cropW;
          cropped.height = cropH;
          const cCtx = cropped.getContext('2d');
          if (cCtx) {
            cCtx.clearRect(0, 0, cropW, cropH);
            cCtx.drawImage(canvas, sx, sy, cropW, cropH, 0, 0, cropW, cropH);
            outCanvas = cropped;
            finalW = cropW;
            finalH = cropH;
          }
        }
      }
    } catch {}

    const webpUrl = outCanvas.toDataURL('image/webp', 0.9);
    if (webpUrl && webpUrl.startsWith('data:image/webp')) {
      return { dataUrl: webpUrl, width: finalW, height: finalH };
    }
    return { dataUrl: outCanvas.toDataURL('image/png'), width: finalW, height: finalH };
  } finally {
    loaded.cleanup();
  }
}
