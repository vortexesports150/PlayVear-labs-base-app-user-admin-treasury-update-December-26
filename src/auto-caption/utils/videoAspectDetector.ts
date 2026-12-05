export interface VideoMetadata {
  width: number;
  height: number;
  duration: number;
  aspectRatio: number; // width / height
  aspectRatioType: '9:16' | '16:9' | '1:1' | '4:5' | 'custom';
  aspectRatioLabel: string;
}

export function buildVideoMetadata(width: number, height: number, duration: number): VideoMetadata {
  const aspectRatio = width / (height || 1);
  let aspectRatioType: '9:16' | '16:9' | '1:1' | '4:5' | 'custom' = '9:16';
  let aspectRatioLabel = '9:16 Vertical';

  if (Math.abs(aspectRatio - 9 / 16) < 0.08) {
    aspectRatioType = '9:16';
    aspectRatioLabel = '9:16 Vertical (Reels / Shorts / TikTok)';
  } else if (Math.abs(aspectRatio - 16 / 9) < 0.08) {
    aspectRatioType = '16:9';
    aspectRatioLabel = '16:9 Landscape (YouTube / Video)';
  } else if (Math.abs(aspectRatio - 1) < 0.1) {
    aspectRatioType = '1:1';
    aspectRatioLabel = '1:1 Square (Feed / Posts)';
  } else if (Math.abs(aspectRatio - 4 / 5) < 0.1) {
    aspectRatioType = '4:5';
    aspectRatioLabel = '4:5 Portrait (Facebook / Instagram Feed)';
  } else if (aspectRatio < 1) {
    aspectRatioType = '9:16';
    aspectRatioLabel = `Portrait (${width}x${height})`;
  } else {
    aspectRatioType = '16:9';
    aspectRatioLabel = `Landscape (${width}x${height})`;
  }

  return {
    width,
    height,
    duration,
    aspectRatio,
    aspectRatioType,
    aspectRatioLabel,
  };
}

/**
 * Calculates optimal subtitle defaults based on detected aspect ratio
 */
export function getRecommendedStyleForAspectRatio(metadata: VideoMetadata) {
  const isLandscape = metadata.aspectRatio > 1.2; // e.g. 16:9 (1.77)
  const isSquare = metadata.aspectRatio >= 0.9 && metadata.aspectRatio <= 1.2; // e.g. 1:1
  const isFeed45 =
    metadata.aspectRatioType === '4:5' ||
    (metadata.aspectRatio >= 0.72 && metadata.aspectRatio < 0.9); // e.g. 4:5 (0.80)

  if (isLandscape) {
    // 16:9 Landscape Video (e.g. YouTube, TV, Desktop)
    return {
      fontSize: 26, // Smaller base font so lines fit horizontally without taking over video
      wordsPerScreen: 4, // 4 words per screen fit comfortably
      position: 'bottom' as const,
      wordsPerLineMax: 5,
    };
  } else if (isSquare) {
    // 1:1 Square Feed Video (e.g. Instagram Post, Facebook Feed)
    return {
      fontSize: 34,
      wordsPerScreen: 3,
      position: 'bottom' as const,
      wordsPerLineMax: 4,
    };
  } else if (isFeed45) {
    // 4:5 Portrait Video (Facebook Feed Full View / Instagram Feed)
    return {
      fontSize: 36,
      wordsPerScreen: 3,
      position: 'bottom' as const,
      wordsPerLineMax: 4,
    };
  } else {
    // 9:16 Vertical Video (e.g. TikTok, Reels, Shorts)
    return {
      fontSize: 44, // Bold large font for vertical reels
      wordsPerScreen: 3,
      position: 'bottom' as const,
      wordsPerLineMax: 3,
    };
  }
}

/**
 * Fast client-side metadata detection from Video File or Blob URL
 */
export async function detectVideoMetadata(source: File | Blob | string): Promise<VideoMetadata> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let objectUrl = '';
    if (typeof source === 'string') {
      video.src = source;
    } else {
      objectUrl = URL.createObjectURL(source);
      video.src = objectUrl;
    }

    const cleanup = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      video.remove();
    };

    const handleLoaded = () => {
      const width = video.videoWidth || 720;
      const height = video.videoHeight || 1280;
      const duration = video.duration || 15;
      const aspectRatio = width / height;

      let aspectRatioType: VideoMetadata['aspectRatioType'] = 'custom';
      let aspectRatioLabel = `${width}x${height}`;

      if (Math.abs(aspectRatio - 9 / 16) < 0.1) {
        aspectRatioType = '9:16';
        aspectRatioLabel = '9:16 Vertical (Reels / Shorts / TikTok)';
      } else if (Math.abs(aspectRatio - 16 / 9) < 0.1) {
        aspectRatioType = '16:9';
        aspectRatioLabel = '16:9 Landscape (YouTube / Video)';
      } else if (Math.abs(aspectRatio - 1) < 0.1) {
        aspectRatioType = '1:1';
        aspectRatioLabel = '1:1 Square (Feed / Posts)';
      } else if (Math.abs(aspectRatio - 4 / 5) < 0.1) {
        aspectRatioType = '4:5';
        aspectRatioLabel = '4:5 Portrait (Facebook / Instagram Feed)';
      } else if (aspectRatio < 1) {
        aspectRatioType = '9:16';
        aspectRatioLabel = `Portrait (${width}x${height})`;
      } else {
        aspectRatioType = '16:9';
        aspectRatioLabel = `Landscape (${width}x${height})`;
      }

      cleanup();
      resolve({
        width,
        height,
        duration,
        aspectRatio,
        aspectRatioType,
        aspectRatioLabel,
      });
    };

    video.onloadedmetadata = handleLoaded;
    video.onerror = () => {
      cleanup();
      // Default fallback if metadata fails to load in browser
      resolve({
        width: 720,
        height: 1280,
        duration: 15,
        aspectRatio: 0.5625,
        aspectRatioType: '9:16',
        aspectRatioLabel: '9:16 Vertical (Default)',
      });
    };

    video.load();
  });
}

/**
 * Manually overrides aspect ratio metadata
 */
export function overrideVideoAspect(
  current: VideoMetadata | null,
  targetType: '9:16' | '16:9' | '1:1' | '4:5'
): VideoMetadata {
  const duration = current?.duration || 15;
  if (targetType === '16:9') {
    return {
      width: 1920,
      height: 1080,
      duration,
      aspectRatio: 16 / 9,
      aspectRatioType: '16:9',
      aspectRatioLabel: '16:9 Landscape (YouTube / Video)',
    };
  } else if (targetType === '1:1') {
    return {
      width: 1080,
      height: 1080,
      duration,
      aspectRatio: 1.0,
      aspectRatioType: '1:1',
      aspectRatioLabel: '1:1 Square (Instagram / Feed)',
    };
  } else if (targetType === '4:5') {
    return {
      width: 1080,
      height: 1350,
      duration,
      aspectRatio: 4 / 5,
      aspectRatioType: '4:5',
      aspectRatioLabel: '4:5 Portrait (Facebook / Instagram Feed)',
    };
  } else {
    return {
      width: 1080,
      height: 1920,
      duration,
      aspectRatio: 9 / 16,
      aspectRatioType: '9:16',
      aspectRatioLabel: '9:16 Vertical (Reels / Shorts / TikTok)',
    };
  }
}

