/**
 * Client-side biometric verification helpers.
 * Compresses images (including blob: URLs) to compact JPEG Data URIs and calls
 * strict fail-closed server endpoints for live selfie and face-match verification.
 */

import { getFirebaseIdToken } from '../lib/firebase';

export interface FaceMatchVerificationResult {
  verified: boolean;
  biometricProofToken?: string;
  similarityScore?: number;
  failedIndex?: number;
  reason: string;
}

export interface VerifyAndStoreAvatarResult {
  verified: boolean;
  url?: string;
  verifiedToken?: string;
  faceRefHash?: string;
  similarityScore?: number;
  verifiedAt?: string;
  reason: string;
}

export interface LiveSelfieValidationResult {
  valid: boolean;
  reason: string;
}

export interface VoiceChallengeVerificationResult {
  matched: boolean;
  transcript: string;
  matchedFlags: boolean[];
  detectedDigits?: number[];
  reason: string;
}

/**
 * Loads any image URL (data:, blob:, /src/..., or https://) and returns a compact
 * JPEG Data URI resized to at most maxDim pixels on its longest edge.
 */
export async function compressImageForVerification(
  imageUrl: string,
  maxDim = 768
): Promise<string> {
  if (!imageUrl) {
    throw new Error('Missing image for verification.');
  }

  // If it's a relative app path (not blob/data), still try canvas first; if tainted, return original URL
  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
    };

    img.onload = () => {
      try {
        const naturalW = img.naturalWidth || img.width || 512;
        const naturalH = img.naturalHeight || img.height || 512;
        const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
        const targetW = Math.max(64, Math.round(naturalW * scale));
        const targetH = Math.max(64, Math.round(naturalH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup();
          resolve(imageUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.80);
        cleanup();
        resolve(dataUrl);
      } catch {
        // Cross-origin canvas taint fallback: let server fetch remote URL if non-blob
        cleanup();
        if (imageUrl.startsWith('blob:')) {
          reject(new Error('Could not read selected image file for face verification.'));
        } else {
          resolve(imageUrl);
        }
      }
    };

    img.onerror = () => {
      cleanup();
      if (imageUrl.startsWith('blob:')) {
        reject(new Error('Could not load selected image for face verification.'));
      } else {
        resolve(imageUrl);
      }
    };

    img.src = imageUrl;
  });
}

/**
 * Validates that a freshly captured live camera frame contains a clear, genuine human face
 * (and is not a blank frame, obscured face, or photo of another screen).
 * Strictly fail-closed.
 */
export async function validateLiveSelfieWithServer(
  selfieDataUrl: string
): Promise<LiveSelfieValidationResult> {
  try {
    const idToken = await getFirebaseIdToken().catch(() => null);
    const compactSelfie = await compressImageForVerification(selfieDataUrl, 768);
    const res = await fetch('/api/verify-live-selfie', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({ selfieImageUrl: compactSelfie }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      return {
        valid: false,
        reason:
          data?.reason ||
          data?.message ||
          'Live selfie verification service could not validate your camera frame. Please try again.',
      };
    }

    return {
      valid: data.valid === true,
      reason:
        data.reason ||
        (data.valid === true
          ? 'Live face verified.'
          : 'Please position your real face clearly in front of the camera in good lighting.'),
    };
  } catch (err: any) {
    return {
      valid: false,
      reason: err?.message || 'Unable to reach face verification service. Please try again.',
    };
  }
}

/**
 * Verifies one or more candidate avatar photos against the user's biometrically verified live face.
 * Strictly fail-closed: any network error, HTTP error, or mismatch returns verified: false.
 */
export async function verifyFacesWithServer(
  verifiedFaceOrUrls: string | string[],
  candidateImageUrls: string[]
): Promise<FaceMatchVerificationResult> {
  const rawRefs = Array.isArray(verifiedFaceOrUrls)
    ? verifiedFaceOrUrls.filter((u) => typeof u === 'string' && u.length > 0).slice(0, 3)
    : verifiedFaceOrUrls
    ? [verifiedFaceOrUrls]
    : [];

  if (!rawRefs.length || !candidateImageUrls.length) {
    return {
      verified: false,
      reason: 'Biometric reference face and candidate photo are required for verification.',
    };
  }

  try {
    const idToken = await getFirebaseIdToken().catch(() => null);
    const compactRefs = await Promise.all(
      rawRefs.map((url, idx) => compressImageForVerification(url, idx === 0 ? 448 : 384))
    );
    const compactCandidates = await Promise.all(
      candidateImageUrls.map((url) => compressImageForVerification(url, 448))
    );

    const res = await fetch('/api/verify-face-match', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({
        verifiedImageUrl: compactRefs[0],
        verifiedReferenceUrls: compactRefs,
        candidateImageUrls: compactCandidates,
      }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      return {
        verified: false,
        reason:
          data?.reason ||
          data?.message ||
          'Face verification could not be completed. Video generation was stopped to protect identity.',
      };
    }

    if (data.verified === true && typeof data.biometricProofToken === 'string' && data.biometricProofToken.length > 10) {
      return {
        verified: true,
        biometricProofToken: data.biometricProofToken,
        similarityScore: typeof data.similarityScore === 'number' ? data.similarityScore : undefined,
        reason: data.reason || 'Facial identity matched.',
      };
    }

    return {
      verified: false,
      failedIndex: typeof data.failedIndex === 'number' ? data.failedIndex : undefined,
      similarityScore: typeof data.similarityScore === 'number' ? data.similarityScore : undefined,
      reason:
        data.reason ||
        'Biometric Mismatch: could be a different person or lookalike',
    };
  } catch (err: any) {
    return {
      verified: false,
      reason:
        err?.message ||
        'Face verification failed due to a connection error. Please try again.',
    };
  }
}

/**
 * Sends a short microphone audio clip recorded during Step 3 of Live Liveness Verification
 * to the server (Groq Whisper primary + Gemini audio fallback) to verify spoken digits
 * in English or Bangla. Works reliably inside iframes and across all modern browsers.
 */
export async function verifyVoiceChallengeWithServer(
  audioDataUrl: string,
  expectedDigits: number[]
): Promise<VoiceChallengeVerificationResult> {
  const emptyFlags = expectedDigits.map(() => false);
  if (!audioDataUrl || !expectedDigits.length) {
    return {
      matched: false,
      transcript: '',
      matchedFlags: emptyFlags,
      reason: 'Missing recorded voice clip. Please tap Speak Numbers and try again.',
    };
  }

  try {
    const idToken = await getFirebaseIdToken().catch(() => null);
    const res = await fetch('/api/verify-voice-challenge', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({
        audioDataUrl,
        expectedDigits,
      }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      return {
        matched: false,
        transcript: '',
        matchedFlags: emptyFlags,
        reason:
          data?.reason ||
          'Could not verify spoken numbers right now. Please tap Speak Numbers and try again.',
      };
    }

    const flags = Array.isArray(data.matchedFlags)
      ? expectedDigits.map((_, i) => Boolean(data.matchedFlags[i]))
      : emptyFlags;

    return {
      matched: data.matched === true && flags.every(Boolean),
      transcript: typeof data.transcript === 'string' ? data.transcript : '',
      matchedFlags: flags,
      detectedDigits: Array.isArray(data.detectedDigits) ? data.detectedDigits : [],
      reason:
        typeof data.reason === 'string' && data.reason
          ? data.reason
          : data.matched === true
          ? 'Spoken code verified!'
          : 'Could not match all 4 numbers. Please say the remaining numbers clearly.',
    };
  } catch (err: any) {
    return {
      matched: false,
      transcript: '',
      matchedFlags: emptyFlags,
      reason:
        err?.message ||
        'Connection error while checking spoken numbers. Please try again.',
    };
  }
}

export interface ConsentVideoVerificationResult {
  verified: boolean;
  videoCheckPassed: boolean;
  lightingOk: boolean;
  liveMotionOk: boolean;
  antiSpoofOk: boolean;
  consentSpoken: boolean;
  codeMatched: boolean;
  matchedFlags: boolean[];
  detectedDigits: number[];
  rawTranscript: string;
  refinedTranscript: string;
  bestFrameIndex: number;
  provider?: string;
  reason: string;
}

/**
 * HeyGen / Google-style Avatar Live Consent Video Verification.
 * Sends sequential video frames + recorded live audio + dynamic 4-digit code to
 * /api/verify-consent-video (Groq Vision multi-frame liveness/anti-spoof +
 * Groq Whisper STT + Groq LLM blind refinement). Strictly fail-closed.
 */
export async function verifyConsentVideoWithServer(
  videoFrames: string[],
  audioDataUrl: string,
  expectedDigits: number[],
  language: 'bn' | 'en' = 'bn',
  captureMode: '3_angle' | 'frontal' = '3_angle'
): Promise<ConsentVideoVerificationResult> {
  const emptyFlags = expectedDigits.map(() => false);
  const failResult = (reason: string): ConsentVideoVerificationResult => ({
    verified: false,
    videoCheckPassed: false,
    lightingOk: false,
    liveMotionOk: false,
    antiSpoofOk: false,
    consentSpoken: false,
    codeMatched: false,
    matchedFlags: emptyFlags,
    detectedDigits: [],
    rawTranscript: '',
    refinedTranscript: '',
    bestFrameIndex: 0,
    reason,
  });

  if (!videoFrames.length || !audioDataUrl || !expectedDigits.length) {
    return failResult('ভিডিও ফ্রেম বা অডিও পাওয়া যায়নি। আবার রেকর্ড করুন।');
  }

  try {
    const idToken = await getFirebaseIdToken().catch(() => null);
    const res = await fetch('/api/verify-consent-video', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({
        videoFrames,
        audioDataUrl,
        expectedDigits,
        language,
        captureMode,
      }),
    });

    const data = await res.json().catch(() => null);
    if (!data) {
      return failResult('সার্ভার থেকে সঠিক উত্তর পাওয়া যায়নি। আবার চেষ্টা করুন।');
    }

    const flags = Array.isArray(data.matchedFlags)
      ? expectedDigits.map((_, i) => Boolean(data.matchedFlags[i]))
      : emptyFlags;

    return {
      verified: res.ok && data.verified === true,
      videoCheckPassed: data.videoCheckPassed === true,
      lightingOk: data.lightingOk === true,
      liveMotionOk: data.liveMotionOk === true,
      antiSpoofOk: data.antiSpoofOk === true,
      consentSpoken: data.consentSpoken === true,
      codeMatched: data.codeMatched === true,
      matchedFlags: flags,
      detectedDigits: Array.isArray(data.detectedDigits) ? data.detectedDigits : [],
      rawTranscript: typeof data.rawTranscript === 'string' ? data.rawTranscript : '',
      refinedTranscript: typeof data.refinedTranscript === 'string' ? data.refinedTranscript : '',
      bestFrameIndex:
        typeof data.bestFrameIndex === 'number' &&
        data.bestFrameIndex >= 0 &&
        data.bestFrameIndex < videoFrames.length
          ? data.bestFrameIndex
          : videoFrames.length - 1,
      provider: typeof data.provider === 'string' ? data.provider : undefined,
      reason:
        typeof data.reason === 'string' && data.reason
          ? data.reason
          : data.verified === true
          ? 'অ্যাভাতার কনসেন্ট ভেরিফিকেশন সফল হয়েছে।'
          : 'ভেরিফিকেশন সম্পন্ন হয়নি। আবার চেষ্টা করুন।',
    };
  } catch (err: any) {
    return failResult(
      err?.message || 'নেটওয়ার্ক সমস্যার কারণে যাচাই করা যায়নি। আবার চেষ্টা করুন।'
    );
  }
}

/**
 * Uploads any image (base64 data URI or public URL) to ImgBB cloud storage via backend proxy
 */
export async function uploadImageToImgBB(imageBase64OrUrl: string): Promise<string> {
  if (!imageBase64OrUrl) {
    throw new Error('No image provided for ImgBB upload.');
  }
  if (imageBase64OrUrl.startsWith('http') && !imageBase64OrUrl.includes('localhost') && !imageBase64OrUrl.startsWith('blob:')) {
    return imageBase64OrUrl;
  }

  const idToken = await getFirebaseIdToken().catch(() => null);
  const res = await fetch('/api/upload-imgbb', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify({
      imageBase64: imageBase64OrUrl.startsWith('data:') ? imageBase64OrUrl : undefined,
      imageUrl: !imageBase64OrUrl.startsWith('data:') ? imageBase64OrUrl : undefined,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success || !data?.url) {
    throw new Error(data?.error || 'Failed to upload image to ImgBB.');
  }
  return data.url;
}

/**
 * Computes a deterministic 16-char lowercase SHA-256 hex prefix matching the server's reference hash.
 */
export async function computeSha256HexPrefix(input: string): Promise<string> {
  const trimmed = (input || '').trim();
  if (!trimmed || typeof crypto === 'undefined' || !crypto.subtle) return '';
  try {
    const bytes = new TextEncoder().encode(trimmed);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 16);
  } catch {
    return '';
  }
}

/**
 * Verifies a newly uploaded gallery portrait ONCE against the user's 3-angle verified live face,
 * uploads the 100% original uncompressed image to ImgBB Cloud Storage on the server,
 * and returns the persistent ImgBB CDN URL + server-signed HMAC certificate.
 */
export async function verifyAndStoreAvatarWithServer(params: {
  userId: string;
  verifiedReferenceUrls: string[];
  imageBase64: string;
  faceRefHash?: string;
}): Promise<VerifyAndStoreAvatarResult> {
  const { userId, verifiedReferenceUrls, imageBase64, faceRefHash } = params;
  if (!userId || !verifiedReferenceUrls.length || !imageBase64) {
    return {
      verified: false,
      reason: 'Signed-in account, verified face profile, and gallery photo are required.',
    };
  }

  try {
    const idToken = await getFirebaseIdToken();
    if (!idToken) {
      return {
        verified: false,
        reason: 'Please sign in with your Google account first to verify and save photos.',
      };
    }

    // Compress reference frames cleanly while sending the exact uncompressed gallery photo for ImgBB + verification
    const compactRefs = await Promise.all(
      verifiedReferenceUrls
        .filter((u) => typeof u === 'string' && u.length > 0)
        .slice(0, 3)
        .map((url, idx) => compressImageForVerification(url, idx === 0 ? 448 : 384))
    );

    const res = await fetch('/api/verify-and-store-avatar', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        userId,
        verifiedReferenceUrls: compactRefs,
        imageBase64,
        faceRefHash,
      }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      return {
        verified: false,
        reason:
          data?.reason ||
          data?.error ||
          'Could not verify and save photo to cloud storage. Please try again.',
      };
    }

    if (
      data.verified === true &&
      typeof data.url === 'string' &&
      data.url.startsWith('https://') &&
      typeof data.verifiedToken === 'string' &&
      data.verifiedToken.length > 20
    ) {
      return {
        verified: true,
        url: data.url,
        verifiedToken: data.verifiedToken,
        faceRefHash: typeof data.faceRefHash === 'string' ? data.faceRefHash : faceRefHash,
        similarityScore: typeof data.similarityScore === 'number' ? data.similarityScore : undefined,
        verifiedAt: typeof data.verifiedAt === 'string' ? data.verifiedAt : new Date().toISOString(),
        reason: data.reason || 'Face verified and photo saved to cloud storage.',
      };
    }

    return {
      verified: false,
      similarityScore: typeof data.similarityScore === 'number' ? data.similarityScore : undefined,
      reason:
        data.reason ||
        'Biometric Mismatch: could be a different person or lookalike',
    };
  } catch (err: any) {
    return {
      verified: false,
      reason:
        err?.message ||
        'Connection error while verifying photo. Please try again.',
    };
  }
}

