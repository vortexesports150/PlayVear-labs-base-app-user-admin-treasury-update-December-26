/**
 * Image upload helper:
 * - Strictly preserves 100% original quality (NO compression, NO canvas resizing).
 * - Enforces a strict 10 MB max file size limit per image.
 * - Displays clear English notices when file size exceeds 10 MB.
 */

export const MAX_IMAGE_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB limit

export function validateImageSize(file: File): { valid: boolean; error?: string } {
  if (file.size > MAX_IMAGE_FILE_SIZE_BYTES) {
    const sizeInMb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `Image size exceeds the 10 MB limit. Your file size is ${sizeInMb} MB. Please select an image up to 10 MB.`,
    };
  }
  return { valid: true };
}

/**
 * Reads user's image as raw base64 data URL with 100% original quality without any lossy compression.
 */
export function readOriginalImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const check = validateImageSize(file);
    if (!check.valid) {
      return reject(new Error(check.error));
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image file. Please try again.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file. Please try again.'));
    reader.readAsDataURL(file);
  });
}
