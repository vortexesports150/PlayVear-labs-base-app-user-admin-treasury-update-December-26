/**
 * Prepares video audio payload for full-duration Groq Whisper transcription.
 * Passes the complete video file directly so native server FFmpeg extracts
 * 100% of the full 16kHz mono audio track without browser decodeAudioData truncations.
 */

export async function extractAudioFromVideo(videoFile: File): Promise<{ blob: Blob; dataUrl: string; duration: number }> {
  const dataUrl = await blobToDataUrl(videoFile);
  return {
    blob: videoFile,
    dataUrl,
    duration: 0,
  };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
