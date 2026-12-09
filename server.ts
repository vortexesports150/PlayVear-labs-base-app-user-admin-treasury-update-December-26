import express from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import dotenv from 'dotenv';
import multer from 'multer';
import { fal } from '@fal-ai/client';

const execFileAsync = promisify(execFile);
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Modality, Type, ThinkingLevel } from '@google/genai';
import { Groq, toFile } from 'groq-sdk';
import { normalizeVoiceAudioToMp3, pcmToMp3, pcmToWav } from './server/audioHelper';
import { cartesiaRotator } from './src/server/cartesiaKeyRotator';
import { convertNumbersAndDatesToBanglaWords } from './src/utils/banglaNumberDateConverter';
import { checkCelebrityProtection } from './src/utils/celebrityProtection';
import { registerAutoCaptionRoutes } from './server/autoCaptionRoutes';
import { buildWordTimestampsFromCartesia } from './src/auto-caption/utils/scriptAlignment';
import {
  isR2Configured,
  createPresignedUploadUrl,
  createPresignedGetUrl,
  validateOwnedR2Key,
  MAX_R2_VIDEO_BYTES,
  R2UploadScope,
} from './server/r2Storage';

dotenv.config();

let aiClient: GoogleGenAI | null = null;
let decisionsAiClient: GoogleGenAI | null = null;

function hasValidGeminiKey(): boolean {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  return Boolean(
    apiKey &&
      !apiKey.startsWith('MY_') &&
      !apiKey.startsWith('YOUR_')
  );
}

function getAi(): GoogleGenAI {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY environment variable is missing.');
    }
    aiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

function getDecisionsAi(): GoogleGenAI {
  if (!decisionsAiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY environment variable is missing.');
    }
    decisionsAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return decisionsAiClient;
}

const GROQ_CONSENT_VISION_MODELS = [
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'qwen/qwen3.8-27b',
] as const;
const GROQ_FACE_MATCH_MODELS = [
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'qwen/qwen3.8-27b',
] as const;
const GROQ_VOICE_CHALLENGE_MODELS = [
  'whisper-large-v3',
  'whisper-large-v3-turbo',
] as const;
const GROQ_VOICE_REFINE_MODELS = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'meta-llama/llama-4-scout-17b-16e-instruct',
] as const;
const groqKeyCooldownUntil = new Map<string, number>();

// Single-use server-side biometric proof token store (HMAC-signed, 5-minute TTL)
// Prevents ANY video generation with custom photos unless /api/verify-face-match passed on this server.
const BIOMETRIC_TOKEN_SECRET = process.env.BIOMETRIC_TOKEN_SECRET?.trim()
  ? crypto.createHash('sha256').update(process.env.BIOMETRIC_TOKEN_SECRET.trim()).digest()
  : crypto.randomBytes(32);
const BIOMETRIC_PROOF_TTL_MS = 5 * 60 * 1000;
const biometricProofStore = new Map<
  string,
  { candidateCount: number; expiresAt: number; used: boolean }
>();

// Persistent Avatar Certificate secret (deterministic across server restarts when secrets exist)
const AVATAR_CERT_SECRET = crypto
  .createHash('sha256')
  .update(
    String(
      process.env.AVATAR_CERT_SECRET ||
        process.env.IMGBB_API_KEY ||
        process.env.FAL_KEY ||
        BIOMETRIC_TOKEN_SECRET.toString('hex')
    )
  )
  .digest();

const FIREBASE_PROJECT_ID: string = (() => {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (parsed?.projectId) return String(parsed.projectId);
    }
  } catch {}
  return 'gen-lang-client-0987317215';
})();

const FIREBASE_DATABASE_ID: string = (() => {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (parsed?.firestoreDatabaseId) return String(parsed.firestoreDatabaseId);
    }
  } catch {}
  return 'ai-studio-b026bd1e-839f-47ac-adb7-87b7cfb1efa2';
})();

let firebasePublicCertsCache: { certs: Record<string, string>; expiresAt: number } = {
  certs: {},
  expiresAt: 0,
};

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (Date.now() < firebasePublicCertsCache.expiresAt && Object.keys(firebasePublicCertsCache.certs).length > 0) {
    return firebasePublicCertsCache.certs;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(
      'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
      { signal: controller.signal }
    );
    if (!res.ok) {
      throw new Error(`Failed to fetch Firebase public certs (${res.status})`);
    }
    const certs = (await res.json()) as Record<string, string>;
    const cc = res.headers.get('cache-control') || '';
    const maxAgeMatch = cc.match(/max-age=(\d+)/i);
    const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 3600;
    firebasePublicCertsCache = {
      certs,
      expiresAt: Date.now() + maxAgeSec * 1000,
    };
    return certs;
  } finally {
    clearTimeout(timer);
  }
}

async function verifyFirebaseIdTokenFromRequest(
  req: express.Request
): Promise<{ uid: string; email?: string; emailVerified: boolean } | null> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));

    if (header?.alg !== 'RS256' || typeof header?.kid !== 'string') return null;
    const certs = await getFirebasePublicCerts();
    const pem = certs[header.kid];
    if (!pem) return null;

    const pubKey = crypto.createPublicKey(pem);
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    const sigValid = verifier.verify(pubKey, Buffer.from(sigB64, 'base64url'));
    if (!sigValid) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload?.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload?.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (typeof payload?.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload?.iat !== 'number' || payload.iat > nowSec + 300) return null;
    if (typeof payload?.sub !== 'string' || !payload.sub || payload.sub.length > 128) return null;

    return {
      uid: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      emailVerified: payload.email_verified === true,
    };
  } catch (err: any) {
    console.warn('[Auth] Firebase ID token verification failed:', err?.message || err);
    return null;
  }
}

const ADMIN_EMAIL = 'vortexesports150@gmail.com';

async function requireSignedInUser(
  req: express.Request,
  res: express.Response
): Promise<{ uid: string; email?: string; emailVerified: boolean } | null> {
  const authUser = await verifyFirebaseIdTokenFromRequest(req);
  if (!authUser?.uid) {
    res.status(401).json({
      success: false,
      error: 'AUTH_REQUIRED',
      message: 'Sign-in required. Please sign in with your Google account.',
    });
    return null;
  }
  return authUser;
}

async function requireAdmin(
  req: express.Request,
  res: express.Response
): Promise<{ uid: string; email: string; emailVerified: boolean } | null> {
  const authUser = await verifyFirebaseIdTokenFromRequest(req);
  if (!authUser?.uid) {
    res.status(401).json({
      success: false,
      error: 'AUTH_REQUIRED',
      message: 'Admin sign-in required.',
    });
    return null;
  }
  if (!authUser.emailVerified || authUser.email?.toLowerCase() !== ADMIN_EMAIL) {
    res.status(403).json({
      success: false,
      error: 'ADMIN_REQUIRED',
      message: 'Admin privileges required for this action.',
    });
    return null;
  }
  return { uid: authUser.uid, email: authUser.email, emailVerified: true };
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }

  // IPv4 literal check
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, aStr, bStr] = ipv4Match;
    const a = Number(aStr);
    const b = Number(bStr);
    if (a === 127 || a === 10 || a === 0) return true; // loopback, 10/8, 0/8
    if (a === 169 && b === 254) return true; // link-local / cloud metadata 169.254.169.254
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12
    if (a === 192 && b === 168) return true; // 192.168/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
  }

  // IPv6 ULA / link-local / loopback / v4-mapped
  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80') ||
      host.startsWith('::ffff:127.') ||
      host.startsWith('::ffff:10.') ||
      host.startsWith('::ffff:169.254.') ||
      host.startsWith('::ffff:192.168.')
    ) {
      return true;
    }
  }

  return false;
}

function assertSafePublicHttpsUrl(rawUrl: string): URL | null {
  try {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (isPrivateOrLocalHostname(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function resolveSafeWorkspaceAssetPath(inputUrl: string): string | null {
  if (!inputUrl || typeof inputUrl !== 'string') return null;
  const cleanRel = inputUrl.split('?')[0].replace(/^\/+/, '');
  if (!cleanRel.startsWith('src/') && !cleanRel.startsWith('public/')) return null;

  const cwdRoot = path.resolve(process.cwd());
  const allowedSrcDir = path.resolve(cwdRoot, 'src');
  const allowedPublicDir = path.resolve(cwdRoot, 'public');
  const resolved = path.resolve(cwdRoot, cleanRel);

  const insideSrc = resolved.startsWith(allowedSrcDir + path.sep);
  const insidePublic = resolved.startsWith(allowedPublicDir + path.sep);
  if (!insideSrc && !insidePublic) return null;
  return fs.existsSync(resolved) ? resolved : null;
}

function getClientIp(req: express.Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || req.ip || 'unknown';
}

function createRateLimiter(options: { maxHits: number; windowMs: number; name: string }) {
  const hits = new Map<string, number[]>();
  const { maxHits, windowMs, name } = options;

  // Periodic cleanup to keep memory bounded
  setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of hits.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) hits.delete(key);
      else hits.set(key, fresh);
    }
  }, Math.max(60000, windowMs)).unref();

  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const authHeader = req.headers.authorization;
    const tokenSuffix =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? crypto.createHash('sha256').update(authHeader.slice(7, 64)).digest('hex').slice(0, 12)
        : '';
    const key = `${name}:${getClientIp(req)}:${tokenSuffix}`;
    const now = Date.now();
    const cutoff = now - windowMs;
    const prev = (hits.get(key) || []).filter((t) => t > cutoff);

    if (prev.length >= maxHits) {
      const retrySec = Math.max(1, Math.ceil((prev[0] + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({
        success: false,
        error: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please wait a few moments before trying again.',
        retryAfterSeconds: retrySec,
      });
    }

    prev.push(now);
    hits.set(key, prev);
    return next();
  };
}

type AccessPolicy =
  | 'paid_only'
  | '1_month'
  | '3_months'
  | '6_months'
  | 'free_voice'
  | 'free_caption';

type ServerPlanId = 'free' | '1_month' | '3_months' | '6_months';

function getServerPlanTierRank(plan: unknown): number {
  if (plan === '6_months') return 3;
  if (plan === '3_months') return 2;
  if (plan === '1_month') return 1;
  return 0;
}

function getRequiredTierRankForPolicy(policy: AccessPolicy): number {
  if (policy === '6_months') return 3;
  if (policy === '3_months') return 2;
  if (policy === '1_month' || policy === 'paid_only') return 1;
  return 0;
}

interface VerifiedAccessResult {
  uid: string;
  email?: string;
  plan: ServerPlanId | 'free';
  tierRank: number;
  expiresAtMs: number;
  viaFreeTier?: boolean;
}

interface AccessPassCacheEntry {
  result: VerifiedAccessResult;
  cachedAt: number;
}
const accessPassCache = new Map<string, AccessPassCacheEntry>();
const ACCESS_PASS_CACHE_TTL_MS = 60 * 1000; // 60 seconds TTL

// Clean up expired entries every 5 minutes
const cachePruneTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of accessPassCache.entries()) {
    if (now - entry.cachedAt > 5 * 60 * 1000) {
      accessPassCache.delete(key);
    }
  }
}, 5 * 60 * 1000);
if (cachePruneTimer.unref) cachePruneTimer.unref();

async function verifyAccessWithPolicy(
  req: express.Request,
  res: express.Response,
  policy: AccessPolicy = 'paid_only'
): Promise<VerifiedAccessResult | null> {
  const sendJsonError = (status: number, errorCode: string, error: string) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ success: false, errorCode, error, message: error }));
    return null;
  };

  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const authUser = await verifyFirebaseIdTokenFromRequest(req);
  if (!authUser?.uid || !token) {
    return sendJsonError(
      401,
      'AUTH_REQUIRED',
      'Sign-in required. Please sign in with Google to use this tool.'
    );
  }

  const cacheKey = `${authUser.uid}:${policy}`;
  const cached = accessPassCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < ACCESS_PASS_CACHE_TTL_MS) {
    return cached.result;
  }

  const storeAndReturn = (resVal: VerifiedAccessResult): VerifiedAccessResult => {
    accessPassCache.set(cacheKey, { result: resVal, cachedAt: Date.now() });
    return resVal;
  };

  try {
    const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_PROJECT_ID
    )}/databases/${encodeURIComponent(
      FIREBASE_DATABASE_ID
    )}/documents/users/${encodeURIComponent(authUser.uid)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let resp: globalThis.Response;
    try {
      resp = await fetch(firestoreUrl, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (resp.status === 404) {
      if (policy === 'free_voice' || policy === 'free_caption') {
        return storeAndReturn({
          uid: authUser.uid,
          email: authUser.email,
          plan: 'free',
          tierRank: 0,
          expiresAtMs: 0,
          viaFreeTier: true,
        });
      }
      return sendJsonError(
        403,
        'ACCESS_PASS_REQUIRED',
        'Active Access Pass required. Please activate an Access Pass to use this tool.'
      );
    }

    if (!resp.ok) {
      console.warn(`[AccessPass] Firestore lookup failed (${resp.status}) for uid=${authUser.uid}`);
      // Stale cache fallback if Firestore throttles or returns rate exceeded
      if (cached) {
        return cached.result;
      }
      if (policy === 'free_voice' || policy === 'free_caption') {
        return storeAndReturn({
          uid: authUser.uid,
          email: authUser.email,
          plan: 'free',
          tierRank: 0,
          expiresAtMs: 0,
          viaFreeTier: true,
        });
      }
      return sendJsonError(
        403,
        'ACCESS_PASS_REQUIRED',
        'Active Access Pass required. Please verify your Access Pass and try again.'
      );
    }

    const docJson = (await resp.json()) as any;
    const fields = docJson?.fields || {};
    if (fields?.isBlocked?.booleanValue === true) {
      return sendJsonError(
        403,
        'ACCOUNT_BLOCKED',
        'Your account has been suspended. Please contact support.'
      );
    }

    const rawExpiresAt =
      fields?.accessPassExpiresAt?.stringValue ||
      fields?.accessPassExpiresAt?.timestampValue ||
      '';
    const expiresAtMs = rawExpiresAt ? new Date(rawExpiresAt).getTime() : 0;
    const rawPlan = fields?.accessPassPlan?.stringValue;
    const isPaidPlan =
      rawPlan === '6_months' || rawPlan === '3_months' || rawPlan === '1_month';
    if (isPaidPlan && Number.isFinite(expiresAtMs) && expiresAtMs > Date.now()) {
      const plan: ServerPlanId = rawPlan;
      const tierRank = getServerPlanTierRank(plan);
      const requiredRank = getRequiredTierRankForPolicy(policy);
      if (tierRank < requiredRank) {
        const requiredLabel =
          requiredRank >= 3
            ? '6 Months VIP Access Pass'
            : requiredRank === 2
            ? '3 Months Access Pass'
            : '1 Month Access Pass';
        return sendJsonError(
          403,
          'ACCESS_PASS_UPGRADE_REQUIRED',
          `${requiredLabel} required for this feature.`
        );
      }
      return storeAndReturn({
        uid: authUser.uid,
        email: authUser.email,
        plan,
        tierRank,
        expiresAtMs,
      });
    }

    if (policy === 'free_voice') {
      return storeAndReturn({
        uid: authUser.uid,
        email: authUser.email,
        plan: 'free',
        tierRank: 0,
        expiresAtMs: 0,
        viaFreeTier: true,
      });
    }

    if (policy === 'free_caption') {
      return storeAndReturn({
        uid: authUser.uid,
        email: authUser.email,
        plan: 'free',
        tierRank: 0,
        expiresAtMs: 0,
        viaFreeTier: true,
      });
    }

    return sendJsonError(
      403,
      'ACCESS_PASS_REQUIRED',
      'Active Access Pass required. Please activate an Access Pass to use this tool.'
    );
  } catch (err: any) {
    console.error('[AccessPass] Verification error:', err?.message || err);
    if (cached) {
      return cached.result;
    }
    if (policy === 'free_voice' || policy === 'free_caption') {
      return storeAndReturn({
        uid: authUser.uid,
        email: authUser.email,
        plan: 'free',
        tierRank: 0,
        expiresAtMs: 0,
        viaFreeTier: true,
      });
    }
    return sendJsonError(
      503,
      'ACCESS_PASS_CHECK_FAILED',
      'Unable to verify Access Pass status right now. Please try again shortly.'
    );
  }
}

async function requireActiveAccessPass(
  req: express.Request,
  res: express.Response
): Promise<VerifiedAccessResult | null> {
  return verifyAccessWithPolicy(req, res, 'paid_only');
}

function computeFaceReferenceHash(faceDataUrl: string): string {
  return crypto.createHash('sha256').update(faceDataUrl.trim()).digest('hex').slice(0, 16);
}

function mintAvatarCertificate(params: { uid: string; url: string; refHash: string }): string {
  const payloadObj = {
    v: 1,
    u: params.uid,
    url: params.url,
    ref: params.refHash,
    iat: Date.now(),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sigHex = crypto
    .createHmac('sha256', AVATAR_CERT_SECRET)
    .update(payloadB64)
    .digest('hex');
  return `v1.${payloadB64}.${sigHex}`;
}

function verifyAvatarCertificate(
  token: unknown,
  expectedUid: string,
  expectedUrl: string,
  expectedRefHash?: string
): boolean {
  if (typeof token !== 'string' || !expectedUid || !expectedUrl) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  const [, payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return false;

  const expectedSig = crypto
    .createHmac('sha256', AVATAR_CERT_SECRET)
    .update(payloadB64)
    .digest('hex');
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return false;
  }

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (payload?.v !== 1) return false;
    if (payload?.u !== expectedUid) return false;
    if (payload?.url !== expectedUrl) return false;
    if (expectedRefHash && payload?.ref && payload.ref !== expectedRefHash) return false;
    return true;
  } catch {
    return false;
  }
}

const PRESET_VIDEO_IMAGE_PATHS = new Set<string>([
  '/presets/bd-tv-anchor.webp',
  '/presets/bd-keynote-speaker.webp',
  '/presets/bd-tech-reviewer.webp',
  '/presets/us-street-creator.webp',
  '/presets/bd-greenscreen-boy.webp',
  '/presets/studio-backdrop.webp',
  '/src/assets/images/bd_tv_anchor_presenter_1792633346511.webp',
  '/src/assets/images/sample_presenter_female_1792623750052.webp',
  '/src/assets/images/bd_content_creator_presenter_1792633348521.webp',
  '/src/assets/images/us_street_creator_1794826215564.webp',
]);

function isAllowlistedPresetImage(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  // Data URIs, remote HTTPS URLs, and blob URLs are NEVER built-in presets
  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:')
  ) {
    return false;
  }
  const cleanPath = trimmed.split('?')[0];
  if (PRESET_VIDEO_IMAGE_PATHS.has(cleanPath)) return true;
  // Character Replace built-in demo slots (dev path or Vite bundled /assets/ path)
  if (
    /^\/(?:src\/character-replace\/assets\/images|assets)\/char_(?:full_front|side_left|side_right|smile)(?:-[A-Za-z0-9_-]+)?\.webp$/i.test(
      cleanPath
    )
  ) {
    return true;
  }
  return false;
}

function pruneExpiredBiometricTokens(): void {
  const now = Date.now();
  for (const [nonce, entry] of biometricProofStore.entries()) {
    if (entry.used || entry.expiresAt <= now) {
      biometricProofStore.delete(nonce);
    }
  }
}

function mintBiometricProofToken(candidateCount: number): string {
  pruneExpiredBiometricTokens();
  const nonce = crypto.randomBytes(24).toString('hex');
  const sig = crypto
    .createHmac('sha256', BIOMETRIC_TOKEN_SECRET)
    .update(nonce)
    .digest('hex');
  biometricProofStore.set(nonce, {
    candidateCount: Math.max(1, candidateCount),
    expiresAt: Date.now() + BIOMETRIC_PROOF_TTL_MS,
    used: false,
  });
  return `${nonce}.${sig}`;
}

function consumeBiometricProofToken(
  token: unknown,
  requiredCustomCount: number
): { valid: boolean; reason?: string } {
  pruneExpiredBiometricTokens();
  if (typeof token !== 'string' || !token.includes('.')) {
    return {
      valid: false,
      reason:
        'Biometric face matching is required before generating videos with custom photos.',
    };
  }
  const [nonce, providedSig] = token.split('.');
  if (!nonce || !providedSig) {
    return {
      valid: false,
      reason: 'Invalid biometric verification token. Please verify your face again.',
    };
  }
  const expectedSig = crypto
    .createHmac('sha256', BIOMETRIC_TOKEN_SECRET)
    .update(nonce)
    .digest('hex');
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return {
      valid: false,
      reason: 'Biometric verification token signature mismatch. Please try again.',
    };
  }

  const entry = biometricProofStore.get(nonce);
  if (!entry || entry.used || entry.expiresAt <= Date.now()) {
    biometricProofStore.delete(nonce);
    return {
      valid: false,
      reason: 'Biometric verification session expired or already used. Please try again.',
    };
  }
  if (entry.candidateCount < requiredCustomCount) {
    return {
      valid: false,
      reason: 'Not all uploaded photos passed biometric face verification.',
    };
  }

  // Strictly single-use
  entry.used = true;
  biometricProofStore.delete(nonce);
  return { valid: true };
}

// Bilingual (English + Bangla + Romanized Bangla) spoken digit extraction for Step 3 Voice Challenge
const SPOKEN_DIGIT_WORD_MAP: Record<string, number[]> = {
  // English 0-9 + common Whisper homophones
  zero: [0],
  oh: [0],
  o: [0],
  one: [1],
  won: [1],
  want: [1],
  two: [2],
  to: [2],
  too: [2],
  tu: [2],
  three: [3],
  tree: [3],
  free: [3],
  four: [4],
  for: [4],
  fore: [4],
  far: [4],
  five: [5],
  hive: [5],
  six: [6],
  sex: [6],
  sicks: [6],
  seven: [7],
  eight: [8],
  ate: [8],
  aid: [8],
  nine: [9],
  nein: [9],
  line: [9],
  // English teens & tens (in case user reads pairs like "forty-eight twenty-nine")
  ten: [1, 0],
  eleven: [1, 1],
  twelve: [1, 2],
  thirteen: [1, 3],
  fourteen: [1, 4],
  fifteen: [1, 5],
  sixteen: [1, 6],
  seventeen: [1, 7],
  eighteen: [1, 8],
  nineteen: [1, 9],
  twenty: [2],
  thirty: [3],
  forty: [4],
  fourty: [4],
  fifty: [5],
  sixty: [6],
  seventy: [7],
  eighty: [8],
  ninety: [9],
  // Bangla script words (including common Whisper phonetic variants)
  'শূন্য': [0],
  'শুণ্য': [0],
  'শুন্য': [0],
  'জিরো': [0],
  'জীরো': [0],
  'এক': [1],
  'একটা': [1],
  'অ্যাক': [1],
  'ওয়ান': [1],
  'ওয়ান': [1],
  'উয়ান': [1],
  'উয়ান': [1],
  'দুই': [2],
  'দুইটা': [2],
  'দই': [2],
  'দু': [2],
  'টু': [2],
  'তিন': [3],
  'তিনটা': [3],
  'টিন': [3],
  'থ্রি': [3],
  'থ্রী': [3],
  'চার': [4],
  'চারটা': [4],
  'ছার': [4],
  'চাইর': [4],
  'ফোর': [4],
  'ফর': [4],
  'পাঁচ': [5],
  'পাঁচটা': [5],
  'পাচ': [5],
  'পাচটা': [5],
  'পাস': [5],
  'ফাইভ': [5],
  'ফাইব': [5],
  'ছয়': [6],
  'ছয়': [6],
  'ছয়টা': [6],
  'ছয়টা': [6],
  'ছই': [6],
  'সয়': [6],
  'সয়': [6],
  'সিক্স': [6],
  'সাত': [7],
  'সাতটা': [7],
  'শাত': [7],
  'সাথ': [7],
  'সেভেন': [7],
  'সেভন': [7],
  'আট': [8],
  'আটটা': [8],
  'আঠ': [8],
  'এইট': [8],
  'এট': [8],
  'নয়': [9],
  'নয়': [9],
  'নয়টা': [9],
  'নয়টা': [9],
  'নই': [9],
  'নাইন': [9],
  // Hindi / Devanagari words (in case Whisper outputs Devanagari)
  'शून्य': [0],
  'एक': [1],
  'दो': [2],
  'तीन': [3],
  'चार': [4],
  'पांच': [5],
  'पाँच': [5],
  'छह': [6],
  'छे': [6],
  'सात': [7],
  'आठ': [8],
  'नौ': [9],
  // Romanized Bangla (including common Whisper phonetic transcriptions)
  shunno: [0],
  shunyo: [0],
  shunya: [0],
  shuno: [0],
  ek: [1],
  eck: [1],
  ak: [1],
  dui: [2],
  duy: [2],
  doy: [2],
  doi: [2],
  doee: [2],
  duyi: [2],
  tin: [3],
  teen: [3],
  theen: [3],
  char: [4],
  chaar: [4],
  chhar: [4],
  pach: [5],
  paach: [5],
  panch: [5],
  paanch: [5],
  punch: [5],
  choy: [6],
  choi: [6],
  chhoy: [6],
  chhoi: [6],
  soy: [6],
  soi: [6],
  sat: [7],
  saat: [7],
  shat: [7],
  shaat: [7],
  aat: [8],
  at: [8],
  ath: [8],
  aath: [8],
  noy: [9],
  noi: [9],
  nay: [9],
  nai: [9],
};

function extractSpokenDigitsFromTranscript(transcript: string): number[] {
  if (!transcript || typeof transcript !== 'string') return [];
  // Normalize Bangla (০-৯) and Devanagari (०-९) Unicode digits to ASCII 0-9
  const banglaDigits = '০১২৩৪৫৬৭৮৯';
  const devanagariDigits = '०१२३४५६७८९';
  let normalized = transcript.toLowerCase();
  for (let d = 0; d < 10; d++) {
    normalized = normalized.split(banglaDigits[d]).join(String(d));
    normalized = normalized.split(devanagariDigits[d]).join(String(d));
  }

  const digits: number[] = [];
  // Split into digit runs or word runs (supporting Latin, Bengali, and Devanagari scripts)
  const tokens = normalized.match(/\d+|[a-z]+|[\u0980-\u09ff]+|[\u0900-\u097f]+/g) || [];
  for (const tok of tokens) {
    if (/^\d+$/.test(tok)) {
      for (const ch of tok) {
        const val = Number(ch);
        if (Number.isInteger(val) && val >= 0 && val <= 9) {
          digits.push(val);
        }
      }
    } else if (SPOKEN_DIGIT_WORD_MAP[tok]) {
      digits.push(...SPOKEN_DIGIT_WORD_MAP[tok]);
    }
  }
  return digits;
}

function matchExpectedSpokenDigits(
  expectedDigits: number[],
  detectedDigits: number[]
): { matchedFlags: boolean[]; allMatched: boolean } {
  // Multiset matching: each detected digit consumes one matching expected slot (handles repeated digits accurately)
  const remainingCounts = new Map<number, number>();
  for (const d of detectedDigits) {
    remainingCounts.set(d, (remainingCounts.get(d) || 0) + 1);
  }
  const matchedFlags = expectedDigits.map((exp) => {
    const avail = remainingCounts.get(exp) || 0;
    if (avail > 0) {
      remainingCounts.set(exp, avail - 1);
      return true;
    }
    return false;
  });
  return {
    matchedFlags,
    allMatched: matchedFlags.length > 0 && matchedFlags.every(Boolean),
  };
}

/**
 * Checks whether expectedDigits appear in exact chronological order inside detectedDigits
 * (allows a speaker to restart or say extra contextual words, while strictly rejecting
 * wrong digits or reversed/out-of-order digits).
 */
function matchExpectedDigitsInOrder(
  expectedDigits: number[],
  detectedDigits: number[]
): { matchedFlags: boolean[]; allMatched: boolean } {
  if (!expectedDigits.length) {
    return { matchedFlags: [], allMatched: false };
  }
  const matchedFlags = expectedDigits.map(() => false);
  let cursor = 0;
  for (let i = 0; i < expectedDigits.length; i++) {
    const target = expectedDigits[i];
    const foundAt = detectedDigits.indexOf(target, cursor);
    if (foundAt !== -1) {
      matchedFlags[i] = true;
      cursor = foundAt + 1;
    }
  }
  return {
    matchedFlags,
    allMatched: matchedFlags.every(Boolean),
  };
}

function hasConsentStatementKeywords(text: string): boolean {
  if (!text) return false;
  const normalized = text.toLowerCase();
  return /অনুমতি|চেহারা|অ্যাভাতার|অ্যাভাটার|এভাটার|ভিডিও|নিজের|তৈরি|ব্যবহার|সম্মতি|স্বীকার|authorize|authorise|consent|permission|avatar|likeness|my face|my own|create|video|allow|onumoti|chehara|nijer|bebohar/i.test(
    normalized
  );
}

function getBiometricGroqKeys(): string[] {
  const keys: string[] = [];
  const add = (k?: string) => {
    const trimmed = (k || '').trim();
    if (
      trimmed &&
      !trimmed.startsWith('MY_') &&
      !trimmed.startsWith('YOUR_') &&
      !keys.includes(trimmed)
    ) {
      keys.push(trimmed);
    }
  };
  add(process.env.GROQ_API_KEY);
  add(process.env.GROQ_API_KEY_2);
  add(process.env.GROQ_API_KEY_BACKUP);
  add(process.env.GROQ_KEY);
  return keys;
}

function parseJsonFromLlmText(rawText: string): any | null {
  if (!rawText) return null;
  const cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callGroqQwenVisionJson(
  images: Array<{ base64: string; mimeType: string }>,
  systemPrompt: string,
  userPrompt: string,
  timeoutMs = 12000,
  reasoningEffort: 'low' | 'medium' = 'low',
  modelOrder: readonly string[] = GROQ_CONSENT_VISION_MODELS
): Promise<{ parsed: any; latencyMs: number; model: string } | null> {
  const keys = getBiometricGroqKeys();
  if (keys.length === 0) {
    return null;
  }

  const now = Date.now();
  for (const modelName of modelOrder) {
    const supportsReasoning = modelName.startsWith('qwen/');
    // qwen/qwen3.8-27b on Groq accepts max 3 input images; Llama 4 Scout accepts up to 5.
    // When falling back to Qwen with >3 images (e.g. 3 ref angles + 1 candidate), preserve Front + 1 Side + Final Candidate.
    const modelImages =
      supportsReasoning && images.length > 3
        ? [images[0], images[1], images[images.length - 1]]
        : images;
    const contentParts: any[] = [{ type: 'text', text: userPrompt }];
    for (const img of modelImages) {
      contentParts.push({
        type: 'image_url',
        image_url: {
          url: `data:${img.mimeType};base64,${img.base64}`,
        },
      });
    }

    for (let kIdx = 0; kIdx < keys.length; kIdx++) {
      const apiKey = keys[kIdx];
      const cooldownKey = `${apiKey}::${modelName}`;
      const cooldownUntil = groqKeyCooldownUntil.get(cooldownKey) || 0;
      if (cooldownUntil > now) {
        continue;
      }

      // maxRetries: 0 prevents groq-sdk from silently sleeping 15-60s on 429 rate limits
      const groq = new Groq({ apiKey, maxRetries: 0 });
      const startedAt = Date.now();

      const runRequest = async (useReasoningParams: boolean, useJsonFormat: boolean) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const body: Record<string, any> = {
            model: modelName,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: contentParts },
            ],
            temperature: 0,
            max_completion_tokens: reasoningEffort === 'medium' ? 3072 : 2048,
          };
          if (useJsonFormat) {
            body.response_format = { type: 'json_object' };
          }
          if (useReasoningParams && supportsReasoning) {
            body.reasoning_effort = reasoningEffort;
            body.reasoning_format = 'hidden';
          }
          const completion = await Promise.race([
            groq.chat.completions.create(body as any, { signal: controller.signal }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('GROQ_BIOMETRIC_TIMEOUT')), timeoutMs)
            ),
          ]);
          clearTimeout(timer);
          return completion;
        } catch (err) {
          clearTimeout(timer);
          throw err;
        }
      };

      try {
        let completion: any = null;
        let recoveredParsed: any = null;
        try {
          completion = await runRequest(supportsReasoning, true);
        } catch (firstErr: any) {
          const status = firstErr?.status || firstErr?.statusCode;
          const errCode = String(firstErr?.error?.code || firstErr?.code || '');
          const msg = String(firstErr?.message || '');
          const failedGen =
            typeof firstErr?.error?.failed_generation === 'string'
              ? firstErr.error.failed_generation
              : '';
          if (failedGen) {
            const recovered = parseJsonFromLlmText(failedGen);
            if (recovered && typeof recovered === 'object') {
              recoveredParsed = recovered;
            }
          }
          if (
            !recoveredParsed &&
            status === 400 &&
            (errCode === 'json_validate_failed' ||
              /reasoning_effort|reasoning_format|response_format|json_object|json_validate_failed|validate json/i.test(
                msg
              ))
          ) {
            const disableJson =
              errCode === 'json_validate_failed' ||
              /response_format|json_object|json_validate_failed|validate json/i.test(msg);
            const disableReasoning = /reasoning_effort|reasoning_format/i.test(msg);
            completion = await runRequest(
              supportsReasoning && !disableReasoning,
              !disableJson
            );
          } else if (!recoveredParsed) {
            throw firstErr;
          }
        }

        const rawContent = completion?.choices?.[0]?.message?.content;
        const textContent =
          typeof rawContent === 'string'
            ? rawContent
            : Array.isArray(rawContent)
            ? rawContent.map((p: any) => p?.text || '').join('\n')
            : '';
        const parsed = recoveredParsed || parseJsonFromLlmText(textContent);
        if (parsed && typeof parsed === 'object') {
          const latencyMs = Date.now() - startedAt;
          console.log(
            `[Biometric Vision] Groq ${modelName} (${supportsReasoning ? reasoningEffort : 'standard'}, key #${kIdx + 1}) responded in ${latencyMs}ms`
          );
          return { parsed, latencyMs, model: modelName };
        }
        console.warn(
          `[Biometric Vision] Groq ${modelName} (key #${kIdx + 1}) returned non-JSON output.`
        );
      } catch (err: any) {
        const status = err?.status || err?.statusCode;
        if (status === 404) {
          console.warn(
            `[Biometric Vision] Groq ${modelName} unavailable (404); skipping remaining keys for this model.`
          );
          break;
        }
        if (status === 429 || status === 413) {
          const retryAfterRaw =
            err?.headers?.get?.('retry-after') || err?.headers?.['retry-after'];
          const retrySec = Number(retryAfterRaw);
          const cooldownMs =
            status === 413
              ? 30000
              : Number.isFinite(retrySec) && retrySec > 0
              ? Math.min(60000, Math.ceil(retrySec * 1000))
              : 15000;
          groqKeyCooldownUntil.set(cooldownKey, Date.now() + cooldownMs);
          console.warn(
            `[Biometric Vision] Groq ${modelName} (key #${kIdx + 1}) hit ${status} token/rate limit; cooling down ${Math.round(cooldownMs / 1000)}s and rotating.`
          );
        } else {
          console.warn(
            `[Biometric Vision] Groq ${modelName} (key #${kIdx + 1}) failed after ${Date.now() - startedAt}ms:`,
            err?.message || err
          );
        }
      }
    }
  }

  return null;
}

/**
 * Blind Groq LLM Transcript Refiner for Whisper STT output.
 * Receives ONLY the raw Whisper transcript (zero leakage of expected digits) and
 * intelligently resolves Bengali/English/Romanized/Devanagari phonetic spellings,
 * compound numbers (e.g. "তেতাল্লিশ" -> [4,3], "forty-eight" -> [4,8]), and consent intent.
 */
async function refineSpokenTranscriptWithGroqLlm(
  rawTranscript: string,
  mode: 'consent_video' | 'digits_only' | 'bangla_script' = 'consent_video'
): Promise<{
  refinedTranscript: string;
  spokenDigits: number[];
  hasConsentStatement: boolean;
  model: string;
  latencyMs: number;
} | null> {
  const cleanedRaw = (rawTranscript || '').trim();
  if (!cleanedRaw) return null;

  const keys = getBiometricGroqKeys();
  if (keys.length === 0) return null;

  const systemPrompt =
    mode === 'consent_video'
      ? `You are an expert multilingual ASR post-processor specializing in Bengali (Bangla) and English live avatar identity consent verification.
Your job is to refine noisy speech-to-text transcripts produced by Whisper and extract the EXACT numbers spoken by the user plus determine whether the user spoke a consent authorization phrase.
Respond ONLY with a valid JSON object.`
      : mode === 'bangla_script'
      ? `You are an expert Bengali (Bangla) ASR post-processor.
Your job is to refine noisy Bengali speech-to-text transcripts produced by Whisper—fixing phonetic spelling distortions, broken conjuncts/matras, and wrongly split Bengali words—while staying 100% faithful to ONLY what was spoken.
NEVER invent or add words not present in the raw transcript.
Respond ONLY with a valid JSON object.`
      : `You are an expert multilingual ASR post-processor specializing in Bengali (Bangla) and English spoken number verification.
Your job is to refine noisy speech-to-text transcripts produced by Whisper and extract the EXACT single digits (0-9) spoken by the user in chronological order.
Respond ONLY with a valid JSON object.`;

  const userPrompt =
    mode === 'consent_video'
      ? `Raw Whisper ASR transcript from a live avatar consent video:
"""
${cleanedRaw}
"""

Tasks:
1. Refine the transcript into clean, natural Bengali or English text ("refinedTranscript"), correcting obvious Whisper ASR phonetic/spelling distortions while staying strictly faithful to what was actually said.
2. Extract EVERY number/digit spoken by the user in chronological order into "spokenDigits" as an array of individual single digits 0-9:
   - Single Bangla digits: শূন্য/জিরো=0, এক/একটা/অ্যাক=1, দুই/দই/দু/দুইটা=2, তিন/টিন/তিনটা=3, চার/ছার/চাইর/চারটা=4, পাঁচ/পাচ/পাস/পাঁচটা=5, ছয়/ছয়/ছই/সয়/ছয়টা=6, সাত/শাত/সাথ/সাতটা=7, আট/আঠ/আটটা=8, নয়/নয়/নই/নয়টা=9.
   - English digits written in Bengali script (very common in Bangladeshi speech!): জিরো=0, ওয়ান/ওয়ান=1, টু=2, থ্রি/থ্রী=3, ফোর/ফর=4, ফাইভ/ফাইব=5, সিক্স=6, সেভেন/সেভন=7, এইট/এট=8, নাইন=9.
   - Compound Bangla numbers (10-99) MUST be expanded into their individual digits (e.g. বারো=[1,2], তেইশ=[2,3], চৌত্রিশ=[3,4], তেতাল্লিশ=[4,3], বায়ান্ন=[5,2], পঁয়ষট্টি=[6,5], বাহাত্তর=[7,2], চুরাশি=[8,4], ছিয়ানব্বই=[9,6]).
   - Compound English numbers MUST be expanded into individual digits (e.g. "forty-eight twenty-nine" -> [4,8,2,9], "five two eight four" -> [5,2,8,4]).
   - Handle Romanized Bangla (shunno, ek, dui, tin, char, pach/panch, choy, sat/shat, aat, noy), Devanagari/Hindi (शून्य=0, एक=1, दो=2, तीन=3, चार=4, पांच=5, छह=6, सात=7, आठ=8, नौ=9), and obvious phonetic Whisper distortions of digits.
   - IMPORTANT: NEVER invent or hallucinate digits that are not in the raw transcript. If no digits were spoken, return [].
3. Set "hasConsentStatement" to true ONLY if the speaker verbally expressed permission/authorization/consent regarding their face, identity, avatar, or video (in Bengali or English, e.g. "আমি অ্যাভাতার তৈরির অনুমতি দিচ্ছি", "আমি আমার নিজের চেহারা দিয়ে অ্যাভাতার তৈরির অনুমতি দিচ্ছি", "I authorize my avatar", or "I authorize creating an avatar with my face", even with minor ASR errors). Set false if they only read numbers without consent words or spoke unrelated text.

Return exact JSON:
{
  "refinedTranscript": string,
  "spokenDigits": number[],
  "hasConsentStatement": boolean
}`
      : mode === 'bangla_script'
      ? `Raw Whisper Bengali ASR transcript:
"""
${cleanedRaw}
"""

Tasks:
1. Refine the Bengali transcript ("refinedTranscript") by correcting obvious Whisper phonetic typos, broken matras/nukta, and split compound Bengali words into natural, standard Bengali spelling.
2. Stay strictly faithful to the exact words and meaning present in the raw transcript. NEVER guess or add words that were not spoken.
3. If the raw transcript is empty or meaningless noise, return "".

Return exact JSON:
{
  "refinedTranscript": string
}`
      : `Raw Whisper ASR transcript of spoken challenge numbers:
"""
${cleanedRaw}
"""

Tasks:
1. Refine the transcript ("refinedTranscript") fixing minor Bengali/English ASR typos.
2. Extract EVERY spoken number/digit in chronological order into "spokenDigits" as individual single digits 0-9 (expanding compound Bengali numbers 10-99 like তেতাল্লিশ->[4,3] and compound English numbers like forty-three->[4,3], plus handling single Bengali/English/Romanized/Devanagari digits).
3. NEVER invent digits not supported by the raw transcript.

Return exact JSON:
{
  "refinedTranscript": string,
  "spokenDigits": number[]
}`;

  const now = Date.now();
  for (const modelName of GROQ_VOICE_REFINE_MODELS) {
    const isGptOss = modelName.startsWith('openai/gpt-oss');
    const isQwen = modelName.startsWith('qwen/');
    const supportsReasoning = isGptOss || isQwen;

    for (let kIdx = 0; kIdx < keys.length; kIdx++) {
      const apiKey = keys[kIdx];
      const cooldownKey = `${apiKey}::${modelName}`;
      if ((groqKeyCooldownUntil.get(cooldownKey) || 0) > now) continue;

      const groq = new Groq({ apiKey, maxRetries: 0 });
      const startedAt = Date.now();
      const timeoutMs = 10000;

      const runRefineRequest = async (useReasoningParams: boolean, useJsonFormat: boolean) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const body: Record<string, any> = {
            model: modelName,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            temperature: 0,
            // Reasoning models (gpt-oss / qwen) share max_completion_tokens between internal thinking and final JSON output.
            // Giving 2048 tokens with reasoning_effort='low' prevents empty failed_generation JSON errors.
            max_completion_tokens: supportsReasoning ? 2048 : 512,
          };
          if (useJsonFormat) {
            body.response_format = { type: 'json_object' };
          }
          if (useReasoningParams && isGptOss) {
            body.reasoning_effort = 'low';
          } else if (useReasoningParams && isQwen) {
            body.reasoning_effort = 'low';
            body.reasoning_format = 'hidden';
          }

          const completion: any = await Promise.race([
            groq.chat.completions.create(body as any, { signal: controller.signal }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('GROQ_REFINE_TIMEOUT')), timeoutMs)
            ),
          ]);
          clearTimeout(timer);
          return completion;
        } catch (err) {
          clearTimeout(timer);
          throw err;
        }
      };

      try {
        let completion: any = null;
        let recoveredParsed: any = null;
        try {
          completion = await runRefineRequest(supportsReasoning, true);
        } catch (firstErr: any) {
          const status = firstErr?.status || firstErr?.statusCode;
          const errCode = String(firstErr?.error?.code || firstErr?.code || '');
          const msg = String(firstErr?.message || '');
          const failedGen =
            typeof firstErr?.error?.failed_generation === 'string'
              ? firstErr.error.failed_generation
              : '';
          if (failedGen) {
            const recovered = parseJsonFromLlmText(failedGen);
            if (recovered && typeof recovered === 'object') {
              recoveredParsed = recovered;
            }
          }
          if (
            !recoveredParsed &&
            status === 400 &&
            (errCode === 'json_validate_failed' ||
              /reasoning_effort|reasoning_format|response_format|json_object|json_validate_failed|validate json/i.test(
                msg
              ))
          ) {
            const disableJson =
              errCode === 'json_validate_failed' ||
              /response_format|json_object|json_validate_failed|validate json/i.test(msg);
            const disableReasoning = /reasoning_effort|reasoning_format/i.test(msg);
            completion = await runRefineRequest(
              supportsReasoning && !disableReasoning,
              !disableJson
            );
          } else if (!recoveredParsed) {
            throw firstErr;
          }
        }

        const rawContent = String(completion?.choices?.[0]?.message?.content || '');
        const parsed = recoveredParsed || parseJsonFromLlmText(rawContent);
        if (parsed && typeof parsed === 'object') {
          const spokenDigits = Array.isArray(parsed.spokenDigits)
            ? parsed.spokenDigits
                .flatMap((d: any) => {
                  const s = String(d ?? '').replace(/[^\d]/g, '');
                  return s ? s.split('').map(Number) : [];
                })
                .filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 9)
            : [];
          const refinedTranscript =
            typeof parsed.refinedTranscript === 'string' && parsed.refinedTranscript.trim()
              ? parsed.refinedTranscript.trim()
              : cleanedRaw;
          const hasConsentStatement =
            parsed.hasConsentStatement === true ||
            hasConsentStatementKeywords(refinedTranscript) ||
            hasConsentStatementKeywords(cleanedRaw);
          const latencyMs = Date.now() - startedAt;
          console.log(
            `[Voice Refine] Groq ${modelName} (${latencyMs}ms) | raw="${cleanedRaw}" -> refined="${refinedTranscript}" | digits=${JSON.stringify(spokenDigits)} | consent=${hasConsentStatement}`
          );
          return {
            refinedTranscript,
            spokenDigits,
            hasConsentStatement,
            model: modelName,
            latencyMs,
          };
        }
      } catch (err: any) {
        const status = err?.status || err?.statusCode;
        if (status === 404) {
          console.warn(
            `[Voice Refine] Groq ${modelName} unavailable (404); skipping remaining keys for this model.`
          );
          break;
        }
        if (status === 429) {
          const retryAfterRaw =
            err?.headers?.get?.('retry-after') || err?.headers?.['retry-after'];
          const retrySec = Number(retryAfterRaw);
          const cooldownMs =
            Number.isFinite(retrySec) && retrySec > 0
              ? Math.min(60000, Math.ceil(retrySec * 1000))
              : 15000;
          groqKeyCooldownUntil.set(cooldownKey, Date.now() + cooldownMs);
        }
        console.warn(
          `[Voice Refine] Groq ${modelName} (key #${kIdx + 1}) failed:`,
          err?.message || err
        );
      }
    }
  }

  return null;
}

// Centralized Output Category & Style Profile System
export type ValidCharId =
  | 'news_anchor'
  | 'attitude_boy'
  | 'reviewer'
  | 'caster'
  | 'bounty'
  | 'mystery_teller'
  | 'nature_poet'
  | 'horror_thriller'
  | 'geopolitics_analyst'
  | 'village_food'
  | 'islamic_storyteller'
  | 'hype_streamer'
  | 'pro_analyst'
  | 'comic_roaster'
  | 'election_campaigner'
  | 'vear';

export const VALID_CHARACTERS: ValidCharId[] = [
  'news_anchor',
  'attitude_boy',
  'reviewer',
  'caster',
  'bounty',
  'mystery_teller',
  'nature_poet',
  'horror_thriller',
  'geopolitics_analyst',
  'village_food',
  'islamic_storyteller',
  'hype_streamer',
  'pro_analyst',
  'comic_roaster',
  'election_campaigner',
  'vear',
];

export interface CategoryProfile {
  id: ValidCharId;
  label: string;
  categoryRole: string;
  voiceName: string;
  cartesiaVoiceId: string;
  speed: number;
  emotions: string[];
  style: string;
  fallbackPrompt: (text: string, voiceName?: string) => string;
  formatTranscript: (text: string) => string;
}

const cleanPunctuation = (text: string) => text.trim().replace(/\s+/g, ' ');

const formatHorrorTranscript = (text: string) => {
  return text
    .trim()
    .replace(/([।!?])\s*/g, '$1... ')
    .replace(/(হঠাৎ|একটু পর|অন্ধকারে|পিছনে ফিরে|রক্তাক্ত|ভয়ানক|মৃত্যু|লাশ)/g, '... $1')
    .replace(/\.{4,}/g, '...')
    .replace(/\s+/g, ' ');
};

const formatMysteryTranscript = (text: string) => {
  return text
    .trim()
    .replace(/([?।])\s*/g, '$1... ')
    .replace(/(কিন্তু কেন|রহস্য|অবিশ্বাস্য হলেও সত্যি|বিজ্ঞানীরা আজও|যার উত্তর)/g, '... $1')
    .replace(/\.{4,}/g, '...')
    .replace(/\s+/g, ' ');
};

const formatNatureTranscript = (text: string) => {
  return text
    .trim()
    .replace(/([।])\s*/g, '।... ')
    .replace(/\.{4,}/g, '...')
    .replace(/\s+/g, ' ');
};

const formatAttitudeTranscript = (text: string) => {
  return text
    .trim()
    .replace(/([।!])\s*/g, '$1... ')
    .replace(/\.{4,}/g, '...')
    .replace(/\s+/g, ' ');
};

const formatFastTranscript = (text: string) => {
  return text
    .trim()
    .replace(/\.{2,}/g, ',')
    .replace(/\s*([,।!])\s*/g, '$1 ')
    .replace(/\s+/g, ' ');
};

const formatCasterTranscript = (text: string) => {
  return text
    .trim()
    .replace(/\.{2,}/g, '!')
    .replace(/([।])\s*/g, '! ')
    .replace(/\s+/g, ' ');
};

export const CATEGORY_PROFILES: Record<ValidCharId, CategoryProfile> = {
  news_anchor: {
    id: 'news_anchor',
    label: 'The TV News Anchor',
    categoryRole: 'Professional broadcast news delivery, headlines, and breaking news anchor',
    voiceName: 'Fenrir',
    cartesiaVoiceId: 'ddf9ec71-3337-4a8a-a318-9a42f72433e2', // Rupam
    speed: 0.98,
    emotions: ['positivity:low'],
    style:
      'Top-tier 35-year-old professional male TV news anchor, authoritative, crystal-clear, articulate, formal, and perfectly paced broadcast cadence with sharp diction.',
    fallbackPrompt: (text, vName) =>
      `You are ${vName || 'a top-tier, 35-year-old professional TV news presenter'} in leading news television channels. Your voice is authoritative, crystal-clear, articulate, formal, and perfectly paced. Deliver headlines and studio bulletins with professional gravity and sharp diction.\n\n` +
      `Read the following TV news bulletin script with complete professional news anchor authenticity:\n${text.trim()}`,
    formatTranscript: cleanPunctuation,
  },
  attitude_boy: {
    id: 'attitude_boy',
    label: 'Attitude Boy',
    categoryRole: 'High-emotion attitude and viral storytelling dialogues for TikTok and Reels',
    voiceName: 'Puck',
    cartesiaVoiceId: '2ba861ea-7cdc-43d1-8608-4045b5a41de5', // Rubel
    speed: 0.94,
    emotions: ['sadness:medium', 'anger:low'],
    style:
      'Authentic 14-year-old young schoolboy delivering emotional heartbreak and viral attitude dialogues for TikTok and Reels, youthful higher pitch, emotional yet confident teen attitude with raw sadness and swagger.',
    fallbackPrompt: (text, vName) =>
      `You are ${vName || 'an authentic 14-year-old young teenage boy'} delivering viral emotional, heartbroken, yet fiercely confident attitude dialogues for TikTok, Facebook Reels, and YouTube Shorts.\n` +
      `- VOICE PITCH & AGE: Exactly 14 years old. Youthful, lighter in pitch, fresh, and slightly broken teen swagger.\n` +
      `- TONE & MOOD: Emotional, hurt, slightly broken young voice yet full of raw teen swag and attitude.\n` +
      `Deliver the following script with authentic teen heartbreak and attitude:\n${text.trim()}`,
    formatTranscript: formatAttitudeTranscript,
  },
  nature_poet: {
    id: 'nature_poet',
    label: 'The Nature Poet',
    categoryRole: 'Poetic, evocative storytelling about wildlife, nature, and scenic landscapes',
    voiceName: 'Charon',
    cartesiaVoiceId: '314be1d2-3d14-468d-be40-08a1af7df49d', // Kian
    speed: 0.82,
    emotions: ['positivity:lowest'],
    style:
      'Iconic narrator of rural nature documentaries, very slow, relaxed, unhurried, gentle, peaceful, no hype, contemplative and soulful voice.',
    fallbackPrompt: (text, vName) =>
      `You are ${vName || 'the iconic middle-aged voice artist'} of rural nature documentaries. Very slow, relaxed, unhurried, and peaceful. Deep, grounded, soft-spoken, tender, and contemplative.\n\n` +
      `Narrate the following script slowly, softly, and peacefully with authentic calm storytelling cadence:\n${text.trim()}`,
    formatTranscript: formatNatureTranscript,
  },
  mystery_teller: {
    id: 'mystery_teller',
    label: 'The Mystery Teller',
    categoryRole: 'Unsolved mysteries, dark facts, ancient enigmas, and cinematic suspense',
    voiceName: 'Orus',
    cartesiaVoiceId: '314be1d2-3d14-468d-be40-08a1af7df49d', // Kian
    speed: 0.88,
    emotions: ['curiosity:high'],
    style:
      'Iconic male narrator of mystery and documentary channels, deep, calm, mysterious, atmospheric, and gripping suspense with measured deliberate pacing and intense curiosity.',
    fallbackPrompt: (text, vName) =>
      `You are ${vName || 'the iconic narrator'} of famous mystery and documentary channels. Deep, calm, mysterious, atmospheric, and full of gripping suspense. You speak with measured, deliberate pacing, pausing naturally before shocking revelations or mind-bending facts in standard, elegant delivery.\n\n` +
      `Narrate the following documentary script with classic mystery, suspense, and curiosity:\n${text.trim()}`,
    formatTranscript: formatMysteryTranscript,
  },
  horror_thriller: {
    id: 'horror_thriller',
    label: 'Sunday Suspense (Horror Thriller)',
    categoryRole: 'Spine-chilling horror stories, suspense thrillers, and immersive audio theatre',
    voiceName: 'Charon',
    cartesiaVoiceId: '2ba861ea-7cdc-43d1-8608-4045b5a41de5', // Rubel
    speed: 0.84,
    emotions: ['anger:low', 'sadness:low'],
    style:
      'Master horror storyteller and dramatic narrator inspired by classic radio thrillers, deep ominous male voice, dark, intense, spine-chilling, and deeply theatrical horror suspense.',
    fallbackPrompt: (text, vName) =>
      `You are ${vName || 'a master horror storyteller and dramatic narrator'} inspired by legendary radio thrillers. Deep ominous voice, dark, intense, spine-chilling, and deeply theatrical.\n\n` +
      `Narrate the following horror thriller script with chilling theatrical suspense:\n${text.trim()}`,
    formatTranscript: formatHorrorTranscript,
  },
  geopolitics_analyst: {
    id: 'geopolitics_analyst',
    label: 'The Defense & Geopolitics Analyst',
    categoryRole: 'Global geopolitics, warfare strategy, military equipment, and defense analysis',
    voiceName: 'Fenrir',
    cartesiaVoiceId: 'ddf9ec71-3337-4a8a-a318-9a42f72433e2', // Rupam
    speed: 0.98,
    emotions: ['positivity:low'],
    style:
      'Commanding, authoritative adult male international geopolitics, military defense, and strategic war affairs analyst, articulate, intellectual, and decisive.',
    fallbackPrompt: (text, vName) =>
      `You are ${vName || 'an authoritative adult international geopolitics, military defense, and strategic war affairs analyst'}. Tone is commanding, articulate, grave, highly intellectual, and decisive.\n\n` +
      `Deliver the following strategic geopolitics and defense analysis with commanding authority and sharp precision:\n${text.trim()}`,
    formatTranscript: cleanPunctuation,
  },
  election_campaigner: {
    id: 'election_campaigner',
    label: 'Election Campaigner',
    categoryRole: 'High-energy campaign announcements, slogans, and street loudspeaker delivery',
    voiceName: 'Fenrir',
    cartesiaVoiceId: '2ba861ea-7cdc-43d1-8608-4045b5a41de5', // Rubel
    speed: 1.06,
    emotions: ['positivity:high'],
    style:
      'Passionate rural election loudspeaker campaign announcer, loud, theatrical slogan chanting, high energy.',
    fallbackPrompt: (text, vName) =>
      `You are ${vName || 'an authentic, loud, and passionate rural election loudspeaker campaign announcer'}. Announcing from loudspeakers. High energy!\n\n` +
      `Deliver the following election campaign announcement with full miking passion, loud projection, and theatrical cadence:\n${text.trim()}`,
    formatTranscript: (t) => t.replace(/([।])\s*/g, '! ').trim(),
  },
  islamic_storyteller: {
    id: 'islamic_storyteller',
    label: 'The Islamic & Spiritual Storyteller',
    categoryRole: 'Gentle, reflective spiritual storytelling, historical narrations, and moral insights',
    voiceName: 'Orus',
    cartesiaVoiceId: '314be1d2-3d14-468d-be40-08a1af7df49d', // Kian
    speed: 0.88,
    emotions: ['positivity:lowest'],
    style:
      'Revered, gentle, serene, and reflective male Islamic storyteller, calm, noble, compassionate, and spiritually resonant.',
    fallbackPrompt: (text, vName) =>
      `You are ${vName || 'a deeply revered, gentle, and reflective Islamic and spiritual storyteller'}. Exceptionally calm, noble, compassionate, and resonant with sincere spiritual emotion.\n\n` +
      `Narrate the following Islamic and spiritual story with serenity, devotion, and profound grace:\n${text.trim()}`,
    formatTranscript: (t) => t.replace(/([।])\s+/g, '।... ').trim(),
  },
  village_food: {
    id: 'village_food',
    label: 'The Village Food & Lifestyle Vlogger',
    categoryRole: 'Warm, cheerful culinary traditions, village cooking, and authentic lifestyle vlogging',
    voiceName: 'Puck',
    cartesiaVoiceId: '2ba861ea-7cdc-43d1-8608-4045b5a41de5', // Rubel
    speed: 1.02,
    emotions: ['positivity:high'],
    style:
      'Warmhearted, friendly, and cheerful rural male food and village vlogger, hospitality, smiles, warmth, and folk charm.',
    fallbackPrompt: (text, vName) =>
      `You are ${vName || 'a friendly, warmhearted, and cheerful rural food and village lifestyle vlogger'}. Full of authentic hospitality, smiles, warmth, and down-to-earth charm.\n\n` +
      `Share the following village food and lifestyle story with heartfelt hospitality, warmth, and joy:\n${text.trim()}`,
    formatTranscript: cleanPunctuation,
  },
  bounty: {
    id: 'bounty',
    label: 'Bounty (Emotional Narrator)',
    categoryRole: 'Commanding low baritone voice with dynamic emotional control and crisp articulation',
    voiceName: 'Charon',
    cartesiaVoiceId: '314be1d2-3d14-468d-be40-08a1af7df49d', // Kian
    speed: 0.92,
    emotions: ['curiosity:low'],
    style:
      'Deep-voiced, punchy, crisp, resonant low baritone voice artist with masterful dynamic emotional control and powerful delivery in authentic Bengali.',
    fallbackPrompt: (text, vName) =>
      `You are ${vName || 'a deep-voiced, punchy, crisp, and commanding voice artist'} inspired by ElevenLabs iconic bounty punchy crisp style. Thick, resonant low baritone voice with masterful dynamic emotional control, crisp articulate pronunciation, and powerful delivery in authentic Bengali.\n\n` +
      `Deliver the following script with deep voice, punchy crisp cadence, and controlled emotion:\n${text.trim()}`,
    formatTranscript: cleanPunctuation,
  },
  hype_streamer: {
    id: 'hype_streamer',
    label: 'Rafi (Hype Streamer)',
    categoryRole: 'Exciting PUBG/Free Fire live streams, clutch clips, and funny reactions',
    voiceName: 'Orus',
    cartesiaVoiceId: '2ba861ea-7cdc-43d1-8608-4045b5a41de5', // Rubel
    speed: 1.15,
    emotions: ['positivity:high', 'surprise:low'],
    style:
      'Energetic 21-year-old live gamer, clutch adrenaline, rapid tempo, sudden humorous exclamations, peak gamer excitement.',
    fallbackPrompt: (text, vName) =>
      `You are ${vName || 'Rafi, a wildly energetic and hilarious 21-year-old gaming live streamer'} playing Free Fire and PUBG Mobile. Full of gamer hype, clutch adrenaline, sudden humorous exclamations, punchy tempo, and natural gamer emotion.\n\n` +
      `Deliver the following script with peak gamer hype, passion, and streamer flair:\n${text.trim()}`,
    formatTranscript: formatFastTranscript,
  },
  reviewer: {
    id: 'reviewer',
    label: 'Alex (Social Video Reviewer)',
    categoryRole: 'TikTok, Reels, Shorts & gaming short video reviews and voiceovers',
    voiceName: 'Puck',
    cartesiaVoiceId: '2ba861ea-7cdc-43d1-8608-4045b5a41de5', // Rubel
    speed: 1.08,
    emotions: ['positivity:medium'],
    style:
      'Energetic, trendy 22-year-old young male voiceover artist doing TikTok and gaming reviews, conversational, crisp, engaging, and fast tempo.',
    fallbackPrompt: (text, vName) =>
      `You are ${vName || 'an energetic, trendy 22-year-old voiceover artist'} doing short videos, TikTok, and Reels reviews for Free Fire & PUBG esports tournaments, gaming platforms, and esports apps. Conversational, crisp, and engaging for social media.\n\n` +
      `Read the following script naturally:\n${text.trim()}`,
    formatTranscript: cleanPunctuation,
  },
  caster: {
    id: 'caster',
    label: 'Marcus (Tournament Caster)',
    categoryRole: 'High-octane tournament shoutcaster delivering electrifying clutch play commentary',
    voiceName: 'Puck',
    cartesiaVoiceId: '2ba861ea-7cdc-43d1-8608-4045b5a41de5', // Rubel
    speed: 1.22,
    emotions: ['positivity:high', 'surprise:high'],
    style:
      'Hyper-energetic 20-year-old young esports live tournament shoutcaster for Free Fire, PUBG Mobile, and Valorant championships. Extremely hyped, loud, explosive vocal adrenaline, rapid clutch commentary, shouting excitement, and roaring tournament broadcast energy!',
    fallbackPrompt: (text, vName) =>
      `You are ${vName || 'an intensely hyped, 20-year-old esports tournament shoutcaster'} commentating the grand finals of Free Fire and PUBG Mobile. Your voice is exploding with raw adrenaline, intense excitement, fast-paced clutch play-by-plays, and electrifying esports shouting energy! Speak with high adrenaline, shouting cadence, and rapid-fire excitement!\n\n` +
      `Read the following live casting script with full tournament shoutcaster adrenaline and roaring hype:\n${text.trim()}`,
    formatTranscript: formatCasterTranscript,
  },
  pro_analyst: {
    id: 'pro_analyst',
    label: 'Tanvir (Pro Analyst)',
    categoryRole: 'Tech and gadget reviews, PC builds, game optimizations and tutorials',
    voiceName: 'Puck',
    cartesiaVoiceId: 'ddf9ec71-3337-4a8a-a318-9a42f72433e2', // Rupam
    speed: 1.00,
    emotions: ['positivity:low'],
    style:
      'Polished male tech specialist, gadget reviewer, and esports analyst, clear, articulate, trustworthy, and confident pacing.',
    fallbackPrompt: (text, vName) =>
      `You are ${vName || 'Tanvir, a polished male tech specialist, gadget reviewer, and esports analyst'}. Clear, articulate, trustworthy, polished, and confident.\n\n` +
      `Deliver the following tech analysis and tutorial script with clarity, confidence, and authority:\n${text.trim()}`,
    formatTranscript: cleanPunctuation,
  },
  comic_roaster: {
    id: 'comic_roaster',
    label: 'Shuvo (Comic Roaster)',
    categoryRole: 'Comedy, satire, meme reviews, troll gameplay, and viral roasting',
    voiceName: 'Zephyr',
    cartesiaVoiceId: '2ba861ea-7cdc-43d1-8608-4045b5a41de5', // Rubel
    speed: 1.06,
    emotions: ['positivity:high'],
    style:
      'Witty, comedic male meme reviewer and satirist, comedic timing, subtle sarcasm, playful mockery, and lively delivery.',
    fallbackPrompt: (text, vName) =>
      `You are ${vName || 'Shuvo, a sharp-witted, comedic meme reviewer, roaster, and content satirist'}. Witty comedic timing, subtle sarcasm, playful mockery, and lively expressions.\n\n` +
      `Deliver the following comedy and roasting script with funny timing, playful sarcasm, and charm:\n${text.trim()}`,
    formatTranscript: cleanPunctuation,
  },
  vear: {
    id: 'vear',
    label: 'Vear (TikTok & Shorts Fast Voice)',
    categoryRole: 'High-speed nonstop energetic voiceover for TikTok, Reels, and Shorts',
    voiceName: 'Puck',
    cartesiaVoiceId: '2ba861ea-7cdc-43d1-8608-4045b5a41de5', // Rubel
    speed: 1.20,
    emotions: ['positivity:high'],
    style:
      'Fast-paced, continuous, punchy TikTok and Reels narrator with rapid tempo and youthful enthusiasm.',
    fallbackPrompt: (text, vName) =>
      `You are ${vName || 'Vear, a high-speed, dynamic, and punchy content creator and voice artist'} specializing in viral TikTok, YouTube Shorts, and Instagram Reels voiceovers. Fast, continuous, energetic, and engaging.\n\n` +
      `Deliver the following fast-paced TikTok/Reels script with high speed, punchy delivery, and tight continuous pacing:\n${text.trim()}`,
    formatTranscript: formatFastTranscript,
  },
};

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Cross-Origin Resource Sharing (CORS) for hybrid Vercel frontend + OVH VPS backend
  const extraAllowedOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      let isAllowedOrigin = extraAllowedOrigins.includes(origin);
      if (!isAllowedOrigin) {
        try {
          const parsedOrigin = new URL(origin);
          const host = parsedOrigin.hostname.toLowerCase();
          if (
            host === 'playvear.com' ||
            host === 'www.playvear.com' ||
            host.endsWith('.playvear.com') ||
            host.endsWith('.vercel.app') ||
            host.endsWith('.run.app') ||
            host === 'localhost' ||
            host === '127.0.0.1'
          ) {
            isAllowedOrigin = true;
          }
        } catch {}
      }

      if (isAllowedOrigin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, X-Requested-With, Range, Accept'
        );
        res.setHeader(
          'Access-Control-Expose-Headers',
          'Content-Range, Content-Length, Content-Disposition'
        );
      }
    }

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }
    next();
  });

  // Baseline security headers (omitting X-Frame-Options so AI Studio iframe embed works)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Permissions-Policy', 'camera=*, microphone=*, geolocation=()');
    if (
      (req.method === 'GET' || req.method === 'HEAD') &&
      (req.path.startsWith('/fonts/') ||
        req.path.startsWith('/explainer-svg/') ||
        req.path.startsWith('/explainer-icons/'))
    ) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    next();
  });

  // Production rate limiters for expensive AI, verification, and upload routes
  const verifyLimiter = createRateLimiter({ maxHits: 30, windowMs: 5 * 60 * 1000, name: 'verify' });
  const aiGenLimiter = createRateLimiter({ maxHits: 35, windowMs: 5 * 60 * 1000, name: 'aigen' });
  const explainerAssetLimiter = createRateLimiter({ maxHits: 80, windowMs: 5 * 60 * 1000, name: 'explainer-asset' });
  const uploadLimiter = createRateLimiter({ maxHits: 60, windowMs: 5 * 60 * 1000, name: 'upload' });
  const adminLimiter = createRateLimiter({ maxHits: 60, windowMs: 5 * 60 * 1000, name: 'admin' });

  app.use(['/api/verify-live-selfie', '/api/verify-face-match', '/api/verify-voice-challenge', '/api/verify-consent-video', '/api/verify-and-store-avatar'], verifyLimiter);
  app.use(['/api/generate-voice', '/api/cartesia-generate', '/api/cartesia-clone-voice', '/api/generate-video', '/api/fal/character-replace', '/api/ai-caption-plan'], aiGenLimiter);
  app.use('/api/generate-explainer-asset', explainerAssetLimiter);
  app.use(['/api/upload', '/api/upload-imgbb', '/api/fal/storage/upload', '/api/fal/storage/upload-binary', '/api/fal/storage/chunk', '/api/r2/presign-upload', '/api/r2/signed-read-url'], uploadLimiter);
  app.use(['/api/cartesia-rotator', '/api/fal/config', '/api/fal/test-subscribe'], adminLimiter);

  const portArgIdx = process.argv.indexOf('--port');
  const portFromArg = portArgIdx !== -1 && process.argv[portArgIdx + 1] ? Number(process.argv[portArgIdx + 1]) : null;
  const PORT = Number(process.env.PORT) || portFromArg || 3000;

  const hostArgIdx = process.argv.indexOf('--host');
  const hostFromArg = hostArgIdx !== -1 && process.argv[hostArgIdx + 1] ? process.argv[hostArgIdx + 1] : null;
  const HOST = process.env.HOST || hostFromArg || '0.0.0.0';

  // Auto Caption API routes (must run before express.json so raw streams & busboy remain intact)
  registerAutoCaptionRoutes(app, (req, res, mode) =>
    verifyAccessWithPolicy(req, res, mode || 'free_caption')
  );

  // Raw body parsers MUST be mounted BEFORE json/urlencoded for binary stream & chunk routes
  app.use('/api/fal/storage/chunk', express.raw({ type: '*/*', limit: '15mb' }));
  app.use('/api/fal/storage/upload-binary', express.raw({ type: '*/*', limit: '250mb' }));

  app.use(express.json({ limit: '100mb' }));
  app.use(express.urlencoded({ extended: true, limit: '100mb' }));

  // Serve MediaPipe FaceLandmarker WASM locally so live 3D head-pose tracking loads offline/iframe-safe without CDN issues
  const mediapipeWasmDir = path.resolve(process.cwd(), 'node_modules/@mediapipe/tasks-vision/wasm');
  if (fs.existsSync(mediapipeWasmDir)) {
    app.use('/mediapipe/wasm', express.static(mediapipeWasmDir));
  }

  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      hasApiKey: Boolean(process.env.GEMINI_API_KEY),
      hasGroqKey: getBiometricGroqKeys().length > 0,
      hasOpenRouterKey: Boolean(
        (process.env.OPENROUTER_API_KEY || '').trim() &&
          !/^(MY_|YOUR_)/i.test((process.env.OPENROUTER_API_KEY || '').trim().replace(/^["']|["']$/g, ''))
      ),
      hasCartesiaPaidKey: Boolean(
        process.env.PAID_CARTESIA_API ||
        process.env.PAID_CARTESIA_API_KEY ||
        process.env.CARTESIA_PAID_API_KEY ||
        process.env.CARTESIA_PAID_API ||
        process.env.CARTESIA_PAID_KEY ||
        cartesiaRotator.getPaidKey()
      ),
      hasR2Storage: isR2Configured(),
    });
  });

  const MAX_V2_DAILY_LIMIT = 1;
  const v2DailyUsageCache = new Map<string, number>();
  const v2DailyInFlight = new Set<string>();

  app.post('/api/generate-voice', async (req, res) => {
    let usageLockKey = '';
    let lockAcquired = false;
    try {
      const access = await verifyAccessWithPolicy(req, res, 'free_voice');
      if (!access) return;
      const { text, character, voiceName } = req.body;

      if (!text || typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ error: 'Please provide script text.' });
      }

      const todayStr = new Date().toISOString().split('T')[0];
      usageLockKey = `${access.uid}_${todayStr}`;
      if (v2DailyInFlight.has(usageLockKey)) {
        return res.status(429).json({
          error: 'Daily generation limit reached. Model V2 allows 1 voice generation per day.',
          errorCode: 'V2_DAILY_LIMIT_REACHED',
        });
      }

      const authToken = req.headers.authorization?.slice(7).trim() || '';
      const userDocUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        FIREBASE_PROJECT_ID
      )}/databases/${encodeURIComponent(
        FIREBASE_DATABASE_ID
      )}/documents/users/${encodeURIComponent(access.uid)}`;

      let existingV2Fields: Record<string, any> = {};
      let firestoreCount = 0;
      let userDocExists = false;
      try {
        const fsResp = await fetch(userDocUrl, {
          method: 'GET',
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (fsResp.ok) {
          userDocExists = true;
          const fsJson = (await fsResp.json()) as any;
          existingV2Fields = fsJson?.fields?.v2Usage?.mapValue?.fields || {};
          firestoreCount = Number(
            existingV2Fields?.[todayStr]?.integerValue ??
              existingV2Fields?.[todayStr]?.doubleValue ??
              0
          );
        }
      } catch (v2CheckErr) {
        console.warn('[V2 Limit] Firestore pre-check skipped:', v2CheckErr);
      }

      const effectiveV2Used = Math.max(
        Number.isFinite(firestoreCount) ? firestoreCount : 0,
        v2DailyUsageCache.get(usageLockKey) || 0
      );
      if (effectiveV2Used >= MAX_V2_DAILY_LIMIT) {
        return res.status(429).json({
          error: 'Daily generation limit reached. Model V2 allows 1 voice generation per day.',
          errorCode: 'V2_DAILY_LIMIT_REACHED',
        });
      }
      v2DailyInFlight.add(usageLockKey);
      lockAcquired = true;

      let charId: ValidCharId = 'news_anchor';
      if (character && VALID_CHARACTERS.includes(character as ValidCharId)) {
        charId = character as ValidCharId;
      }

      const profile = CATEGORY_PROFILES[charId] || CATEGORY_PROFILES.news_anchor;
      const scriptText = convertNumbersAndDatesToBanglaWords(text.trim());
      const formattedScript = profile.formatTranscript(scriptText);

      const ai = hasValidGeminiKey() ? getAi() : null;
      let rawBuffer: Buffer | null = null;
      let mimeType = 'audio/pcm;rate=24000';
      let generationSource = 'gemini';

      const styleInstruction = voiceName
        ? `Voice Persona: "${voiceName}". Output Category: "${profile.label}". ${profile.style}`
        : profile.style;

      // Tier 1: Try gemini-3.8-flash-lite-tts (Official standard for general TTS tasks)
      if (ai) {
        try {
          console.log(`[TTS] Attempting Tier 1 (gemini-3.8-flash-lite-tts) for ${charId} (${profile.label})...`);
          const response = await ai.models.generateContent({
            model: 'gemini-3.8-flash-lite-tts',
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: formattedScript,
                    speechMetadata: {
                      style: styleInstruction,
                    },
                  },
                ],
              },
            ],
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: profile.voiceName },
                },
              },
            },
          });

          const audioPart = response.candidates?.[0]?.content?.parts?.find((p: any) => Boolean(p?.inlineData?.data));
          if (audioPart?.inlineData?.data) {
            rawBuffer = Buffer.from(audioPart.inlineData.data, 'base64');
            mimeType = audioPart.inlineData.mimeType || 'audio/wav';
            generationSource = 'gemini-3.8-flash-lite-tts';
          }
        } catch (tier1Err: any) {
          console.warn('[TTS] Tier 1 failed:', tier1Err?.message || tier1Err);
        }
      }

      // Tier 2: If Tier 1 failed, try gemini-3.8-flash-tts
      if (ai && !rawBuffer) {
        try {
          console.log(`[TTS] Attempting Tier 2 (gemini-3.8-flash-tts) for ${charId} (${profile.label})...`);
          const response = await ai.models.generateContent({
            model: 'gemini-3.8-flash-tts',
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: formattedScript,
                    speechMetadata: {
                      style: styleInstruction,
                    },
                  },
                ],
              },
            ],
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: profile.voiceName },
                },
              },
            },
          });

          const audioPart = response.candidates?.[0]?.content?.parts?.find((p: any) => Boolean(p?.inlineData?.data));
          if (audioPart?.inlineData?.data) {
            rawBuffer = Buffer.from(audioPart.inlineData.data, 'base64');
            mimeType = audioPart.inlineData.mimeType || 'audio/wav';
            generationSource = 'gemini-3.8-flash-tts';
          }
        } catch (tier2Err: any) {
          console.warn('[TTS] Tier 2 failed:', tier2Err?.message || tier2Err);
        }
      }

      // Tier 3: If Tier 2 failed, try gemini-3.1-flash-tts-preview
      if (ai && !rawBuffer) {
        try {
          console.log(`[TTS] Attempting Tier 3 (gemini-3.1-flash-tts-preview) for ${charId} (${profile.label})...`);
          const fallbackPromptText = profile.fallbackPrompt(formattedScript, voiceName);
          const response = await ai.models.generateContent({
            model: 'gemini-3.1-flash-tts-preview',
            contents: [{ parts: [{ text: fallbackPromptText }] }],
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: profile.voiceName },
                },
              },
            },
          });

          const audioPart = response.candidates?.[0]?.content?.parts?.find((p: any) => Boolean(p?.inlineData?.data));
          if (audioPart?.inlineData?.data) {
            rawBuffer = Buffer.from(audioPart.inlineData.data, 'base64');
            mimeType = audioPart.inlineData.mimeType || 'audio/pcm;rate=24000';
            generationSource = 'gemini-3.1-flash-tts-preview';
          }
        } catch (tier3Err: any) {
          console.warn('[TTS] Tier 3 failed:', tier3Err?.message || tier3Err);
        }
      }

      if (!rawBuffer || rawBuffer.length === 0) {
        throw new Error('Failed to generate voice audio. Please try again in a few moments.');
      }

      let sampleRate = 24000;
      const rateMatch = mimeType.match(/rate=(\d+)/i);
      if (rateMatch && rateMatch[1]) {
        sampleRate = parseInt(rateMatch[1], 10);
      } else if (mimeType.includes('44100')) {
        sampleRate = 44100;
      }

      const normalizedAudio = await normalizeVoiceAudioToMp3(rawBuffer, mimeType, sampleRate);
      const audioBase64 = normalizedAudio.audioBase64;
      const returnMimeType = normalizedAudio.mimeType;
      const format = normalizedAudio.format;

      const nextV2Count = effectiveV2Used + 1;
      v2DailyUsageCache.set(usageLockKey, nextV2Count);

      let v2UsagePersisted = false;
      if (userDocExists && authToken) {
        try {
          const patchResp = await fetch(`${userDocUrl}?updateMask.fieldPaths=v2Usage`, {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${authToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              fields: {
                v2Usage: {
                  mapValue: {
                    fields: {
                      ...existingV2Fields,
                      [todayStr]: { integerValue: String(nextV2Count) },
                    },
                  },
                },
              },
            }),
          });
          v2UsagePersisted = patchResp.ok;
          if (!patchResp.ok) {
            console.warn('[V2 Limit] Firestore PATCH returned', patchResp.status);
          }
        } catch (v2SaveErr) {
          console.warn('[V2 Limit] Firestore PATCH error:', v2SaveErr);
        }
      }

      return res.json({
        audioBase64,
        mimeType: returnMimeType,
        format,
        duration: normalizedAudio.duration,
        character: charId,
        categoryLabel: profile.label,
        engine: generationSource,
        v2TodayCount: nextV2Count,
        v2UsagePersisted,
      });
    } catch (err: any) {
      console.error('TTS Generation error:', err);
      return res.status(500).json({ error: 'Something error' });
    } finally {
      if (lockAcquired && usageLockKey) v2DailyInFlight.delete(usageLockKey);
    }
  });

  // Helper function to sanitize API keys from env or user input
  const cleanApiKey = (rawKey?: string): string => {
    if (!rawKey) return '';
    return rawKey.replace(/^["']|["']$/g, '').trim();
  };

  // Cartesia Key Rotator Status Endpoint (Admin-only)
  app.get('/api/cartesia-rotator/status', async (req, res) => {
    if (!(await requireAdmin(req, res))) return;
    try {
      res.json(cartesiaRotator.getStatusPayload());
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to get rotator status' });
    }
  });

  // Reset Paid Key usage counter endpoint (Admin-only)
  app.post('/api/cartesia-rotator/reset', async (req, res) => {
    if (!(await requireAdmin(req, res))) return;
    await cartesiaRotator.resetKeyUsage('paid');
    res.json({ success: true, status: cartesiaRotator.getStatusPayload() });
  });

  // Dedicated Paid Cartesia API Key endpoint (Admin-only)
  app.post('/api/cartesia-rotator/set-paid-key', async (req, res) => {
    if (!(await requireAdmin(req, res))) return;
    try {
      const { key } = req.body;
      cartesiaRotator.setCustomPaidKey(key);
      res.json({ success: true, status: cartesiaRotator.getStatusPayload() });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to set paid API key' });
    }
  });

  // Update Cartesia Account Details (Email / Notes) for Paid key (Admin-only)
  app.post('/api/cartesia-rotator/update-account', async (req, res) => {
    if (!(await requireAdmin(req, res))) return;
    try {
      const { accountEmail, accountDetails } = req.body;
      cartesiaRotator.updateKeyAccount('paid', accountEmail, accountDetails);
      res.json({ success: true, status: cartesiaRotator.getStatusPayload() });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to update account details' });
    }
  });

  // Refresh voice counts for Paid Cartesia account (Admin-only)
  app.post('/api/cartesia-rotator/refresh-voices', async (req, res) => {
    if (!(await requireAdmin(req, res))) return;
    try {
      await cartesiaRotator.refreshVoiceCounts();
      res.json({ success: true, status: cartesiaRotator.getStatusPayload() });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to refresh voice counts' });
    }
  });

  // Check Cartesia Paid Key remaining credits / usage endpoint (Admin-only)
  app.post('/api/cartesia-rotator/check-credits', async (req, res) => {
    if (!(await requireAdmin(req, res))) return;
    try {
      const { adminKey } = req.body;
      const savedAdmin = cartesiaRotator.getAdminKey('paid');
      const paidObj = cartesiaRotator.getPaidKey();
      const isPaid = true;
      const keyIndex = 'paid';

      let apiKeyToUse = cleanApiKey(adminKey) || savedAdmin;
      if (!apiKeyToUse && paidObj?.rawKey) {
        apiKeyToUse = paidObj.rawKey;
      }
      if (!apiKeyToUse) {
        apiKeyToUse = cleanApiKey(
          process.env.PAID_CARTESIA_API ||
          process.env.PAID_CARTESIA_API_KEY ||
          process.env.CARTESIA_PAID_API_KEY ||
          process.env.CARTESIA_PAID_API ||
          process.env.CARTESIA_PAID_KEY
        );
      }

      if (!apiKeyToUse) {
        return res.status(400).json({ error: 'No Paid API key available for checking credits' });
      }

      const now = new Date();
      const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
      const endOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59)).toISOString();
      const usageUrl = `https://api.cartesia.ai/usage/credits?start_ts=${encodeURIComponent(startOfMonth)}&end_ts=${encodeURIComponent(endOfMonth)}`;

      const authHeader = apiKeyToUse.startsWith('Bearer ') ? apiKeyToUse : `Bearer ${apiKeyToUse}`;
      const headers: Record<string, string> = {
        'Authorization': authHeader,
        'X-API-Key': apiKeyToUse.replace(/^Bearer\s+/i, ''),
        'Cartesia-Version': '2024-06-10',
      };

      const cartesiaRes = await fetch(usageUrl, { headers });

      if (cartesiaRes.ok) {
        const creditData: any = await cartesiaRes.json();
        let totalUsedCredits = 0;
        if (Array.isArray(creditData?.data)) {
          totalUsedCredits = creditData.data.reduce((sum: number, b: any) => sum + (Number(b?.credits) || 0), 0);
        } else if (typeof creditData?.credits === 'number') {
          totalUsedCredits = creditData.credits;
        }

        const monthName = now.toLocaleString('en-US', { month: 'short', year: 'numeric' });
        const maxAllotment = isPaid ? 1000000 : 20000;
        const quotaHeader = cartesiaRes.headers.get('x-quota-remaining');
        const parsedQuotaHeader = quotaHeader ? Number(quotaHeader) : null;
        const remainingCredits = parsedQuotaHeader !== null && !isNaN(parsedQuotaHeader)
          ? parsedQuotaHeader
          : Math.max(0, maxAllotment - totalUsedCredits);

        const remainingPercent = Math.max(0, Math.min(100, Math.round((remainingCredits / maxAllotment) * 100)));

        const creditSummary = {
          totalUsedCredits,
          credits: totalUsedCredits,
          remainingCredits,
          maxAllotment,
          remainingPercent,
          remaining: `${remainingCredits.toLocaleString()} credits remaining`,
          used: `${totalUsedCredits.toLocaleString()} credits used (${monthName})`,
          text: `${remainingCredits.toLocaleString()} credits remaining`,
          allotment: isPaid ? '1,000,000 monthly limit (Pro)' : '20,000 monthly limit (Free)',
          month: monthName,
          isAdminKey: true,
          raw: creditData,
        };

        cartesiaRotator.setAdminKey(isPaid ? 'paid' : keyIndex, apiKeyToUse, creditSummary);

        return res.json({
          success: true,
          data: creditSummary,
          status: cartesiaRotator.getStatusPayload(),
        });
      }

      // If /usage/credits returns 401 or error, test if this key is a valid generation key via /voices
      const voiceCheck = await fetch('https://api.cartesia.ai/voices', {
        headers: {
          'X-API-Key': apiKeyToUse.replace(/^Bearer\s+/i, ''),
          'Cartesia-Version': '2024-06-10',
        },
      });

      if (voiceCheck.ok) {
        const voicesList: any[] = await voiceCheck.json();
        const customCount = Array.isArray(voicesList)
          ? voicesList.filter((v) => v && (v.is_public === false || v.owner_id)).length
          : 0;

        const maxAllotment = isPaid ? 1000000 : 20000;
        const standardKeySummary = {
          credits: 'Active',
          remainingCredits: maxAllotment,
          remaining: isPaid ? '1,000,000 credits (Pro Plan)' : '20,000 credits (Free Pool)',
          used: `Valid Generation Key (${customCount} Characters)`,
          text: isPaid ? '1,000,000 credits (Pro Plan)' : '20,000 credits (Free Pool)',
          isStandardKey: true,
          customVoicesCount: customCount,
        };

        cartesiaRotator.setAdminKey(isPaid ? 'paid' : keyIndex, apiKeyToUse, standardKeySummary);

        return res.json({
          success: true,
          data: standardKeySummary,
          status: cartesiaRotator.getStatusPayload(),
        });
      }

      const errText = await cartesiaRes.text();
      return res.status(cartesiaRes.status).json({
        requiresAdminKey: cartesiaRes.status === 401,
        error: cartesiaRes.status === 401
          ? 'Admin API Key invalid or expired (Cartesia Admin Key starts with sk_car_admin_...)'
          : `Cartesia API error: ${cartesiaRes.status}`,
        details: errText,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to check credits' });
    }
  });

  // Bangla Number and Date Auto-Converter Endpoint
  app.post('/api/convert-bangla-text', (req, res) => {
    try {
      const { text } = req.body;
      if (!text || typeof text !== 'string') {
        return res.status(400).json({ error: 'Text is required' });
      }
      const convertedText = convertNumbersAndDatesToBanglaWords(text);
      res.json({ originalText: text, convertedText });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Conversion failed' });
    }
  });

  // Cartesia AI Pro Model V4 TTS Endpoint (Paid Key Exclusive; V3 free Cartesia pool removed)
  app.post('/api/cartesia-generate', async (req, res) => {
    try {
      const isModelV4 = Boolean(req.body?.isV4);
      if (!isModelV4) {
        return res.status(400).json({ error: 'Model V3 is currently unavailable.' });
      }
      if (!(await verifyAccessWithPolicy(req, res, '1_month'))) return;
      const { text, character, voiceId, emotion, speed, paidApiKey, voiceName } = req.body;

      if (!text || typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ error: 'Please provide script text.' });
      }

      const normalizedScript = convertNumbersAndDatesToBanglaWords(text.trim());

      let charId: ValidCharId = 'news_anchor';
      if (character && VALID_CHARACTERS.includes(character as ValidCharId)) {
        charId = character as ValidCharId;
      }
      const profile = CATEGORY_PROFILES[charId] || CATEGORY_PROFILES.news_anchor;
      const formattedTranscript = profile.formatTranscript(normalizedScript);

      let effectiveSpeed = profile.speed;
      if (speed) {
        const val = parseFloat(String(speed).replace('x', ''));
        if (!isNaN(val) && val >= 0.6 && val <= 1.5 && Math.abs(val - 1.0) > 0.05) {
          effectiveSpeed = val;
        }
      }

      let effectiveEmotions: string[] = profile.emotions;
      if (Array.isArray(emotion) && emotion.length > 0 && emotion[0] !== 'neutral') {
        effectiveEmotions = emotion;
      } else if (typeof emotion === 'string' && emotion && emotion !== 'neutral' && emotion.includes(':')) {
        effectiveEmotions = [emotion];
      }

      const paidKeyObj = cartesiaRotator.getPaidKey();
      const effectiveApiKey =
        cleanApiKey(paidApiKey) ||
        paidKeyObj?.rawKey ||
        cleanApiKey(process.env.PAID_CARTESIA_API) ||
        cleanApiKey(process.env.PAID_CARTESIA_API_KEY) ||
        cleanApiKey(process.env.CARTESIA_PAID_API_KEY) ||
        cleanApiKey(process.env.CARTESIA_PAID_API) ||
        cleanApiKey(process.env.CARTESIA_PAID_KEY);

      if (!effectiveApiKey) {
        console.error('[Cartesia V4 Paid TTS] Paid API key missing.');
        return res.status(500).json({ error: 'Something error' });
      }

      const targetVoiceId = typeof voiceId === 'string' ? voiceId.trim() : '';
      if (!targetVoiceId || targetVoiceId === 'no_character' || targetVoiceId === 'null' || targetVoiceId === 'undefined') {
        console.warn('[Cartesia TTS] Missing or invalid voiceId:', targetVoiceId);
        return res.status(400).json({ error: 'Something error' });
      }

      const baseCartesiaPayload: any = {
        model_id: 'sonic-3.6',
        transcript: formattedTranscript,
        voice: {
          mode: 'id',
          id: targetVoiceId,
        },
        language: 'bn',
        generation_config: { speed: effectiveSpeed },
        ...(effectiveEmotions && effectiveEmotions.length > 0 ? { emotion: effectiveEmotions } : {}),
      };

      let rawCartesiaBuffer: Buffer | null = null;
      let rawInputMime = 'audio/wav';
      let rawSampleRate = 44100;
      const sseWords: string[] = [];
      const sseStart: number[] = [];
      const sseEnd: number[] = [];

      // Attempt Cartesia /tts/sse first with add_timestamps: true so Step 3 skips transcription
      try {
        const sseResponse = await fetch('https://api.cartesia.ai/tts/sse', {
          method: 'POST',
          headers: {
            'X-API-Key': effectiveApiKey,
            'Cartesia-Version': '2025-04-16',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            ...baseCartesiaPayload,
            output_format: {
              container: 'raw',
              encoding: 'pcm_s16le',
              sample_rate: 44100,
            },
            add_timestamps: true,
            use_normalized_timestamps: true,
          }),
        });

        if (sseResponse.ok && sseResponse.body) {
          const pcmChunks: Buffer[] = [];
          const reader = sseResponse.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let sseBuffer = '';

          const handleSseLine = (rawLine: string) => {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) return;
            const jsonPart = line.slice(5).trim();
            if (!jsonPart || jsonPart === '[DONE]') return;
            try {
              const evt = JSON.parse(jsonPart);
              if (evt.type === 'chunk' && typeof evt.data === 'string' && evt.data) {
                pcmChunks.push(Buffer.from(evt.data, 'base64'));
              } else if (evt.type === 'timestamps' && evt.word_timestamps) {
                const wt = evt.word_timestamps;
                if (Array.isArray(wt.words)) {
                  sseWords.push(...wt.words.map((w: any) => String(w ?? '')));
                }
                if (Array.isArray(wt.start)) {
                  sseStart.push(...wt.start.map((n: any) => Number(n)));
                }
                if (Array.isArray(wt.end)) {
                  sseEnd.push(...wt.end.map((n: any) => Number(n)));
                }
              }
            } catch {
              // Ignore malformed partial SSE frame
            }
          };

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            sseBuffer += decoder.decode(value, { stream: true });
            let nlIdx: number;
            while ((nlIdx = sseBuffer.indexOf('\n')) !== -1) {
              handleSseLine(sseBuffer.slice(0, nlIdx));
              sseBuffer = sseBuffer.slice(nlIdx + 1);
            }
          }
          sseBuffer += decoder.decode();
          if (sseBuffer.trim()) {
            for (const rem of sseBuffer.split('\n')) {
              handleSseLine(rem);
            }
          }

          if (pcmChunks.length > 0) {
            rawCartesiaBuffer = Buffer.concat(pcmChunks);
            rawInputMime = 'audio/pcm;rate=44100';
            rawSampleRate = 44100;
          }
        } else {
          const sseErrTxt = await sseResponse.text().catch(() => '');
          console.warn(
            `[Cartesia V4 SSE] Falling back to /tts/bytes (${sseResponse.status}): ${sseErrTxt.slice(0, 160)}`
          );
        }
      } catch (sseErr: any) {
        console.warn('[Cartesia V4 SSE] Stream fallback to /tts/bytes:', sseErr?.message || sseErr);
      }

      // Reliable fallback to /tts/bytes if SSE returned empty or rejected parameters
      if (!rawCartesiaBuffer || rawCartesiaBuffer.length === 0) {
        const response = await fetch('https://api.cartesia.ai/tts/bytes', {
          method: 'POST',
          headers: {
            'X-API-Key': effectiveApiKey,
            'Cartesia-Version': '2024-06-10',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            ...baseCartesiaPayload,
            output_format: {
              container: 'wav',
              encoding: 'pcm_s16le',
              sample_rate: 44100,
            },
          }),
        });

        if (!response.ok) {
          const errTxt = await response.text().catch(() => '');
          console.error('[Cartesia V4 Paid TTS] API error:', response.status, errTxt.slice(0, 200));
          return res.status(500).json({ error: 'Something error' });
        }

        const audioArrayBuffer = await response.arrayBuffer();
        rawCartesiaBuffer = Buffer.from(audioArrayBuffer);
        rawInputMime = 'audio/wav';
        rawSampleRate = 44100;
      }

      const normalizedCartesia = await normalizeVoiceAudioToMp3(
        rawCartesiaBuffer,
        rawInputMime,
        rawSampleRate
      );
      const audioBase64 = normalizedCartesia.audioBase64;

      const wordTimestamps =
        sseWords.length > 0 && sseStart.length > 0 && sseEnd.length > 0
          ? buildWordTimestampsFromCartesia(
              sseWords,
              sseStart,
              sseEnd,
              normalizedScript,
              normalizedCartesia.duration
            )
          : undefined;

      cartesiaRotator.recordUsage(formattedTranscript.length, true);

      return res.json({
        audioBase64,
        mimeType: normalizedCartesia.mimeType,
        format: normalizedCartesia.format,
        duration: normalizedCartesia.duration,
        character: charId,
        categoryLabel: profile.label,
        voiceName: voiceName || targetVoiceId,
        effectiveSpeed,
        effectiveEmotions,
        isV4: true,
        engine: 'Cartesia AI Pro (Model V4 Paid)',
        processedScript: formattedTranscript,
        ...(wordTimestamps && wordTimestamps.length > 0 ? { wordTimestamps } : {}),
      });
    } catch (err: any) {
      console.error('Cartesia generation server error:', err);
      return res.status(500).json({ error: 'Something error' });
    }
  });

  // AI Speech-to-Text Transcription & Strict Script Verification Endpoint (80%+ match required)
  app.post('/api/transcribe-voice', async (req, res) => {
    const normalizeBanglaText = (text: string): string => {
      return text
        .normalize('NFC')
        .replace(/\u09AF\u09BC/g, 'য়')
        .replace(/\u09A1\u09BC/g, 'ড়')
        .replace(/\u09A2\u09BC/g, 'ঢ়')
        .replace(/\u09C7\u09BE/g, 'ো')
        .replace(/\u09C7\u09D7/g, 'ৌ')
        .toLowerCase()
        .replace(/[।,!?"'“”‘’;:—\-_\.\(\)\[\]]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    };

    const wordSimilarity = (a: string, b: string): number => {
      if (a === b) return 1;
      const lenA = a.length;
      const lenB = b.length;
      if (lenA === 0 || lenB === 0) return 0;
      const dp: number[] = Array.from({ length: lenB + 1 }, (_, i) => i);
      for (let i = 1; i <= lenA; i++) {
        let prev = i - 1;
        dp[0] = i;
        for (let j = 1; j <= lenB; j++) {
          const temp = dp[j];
          if (a[i - 1] === b[j - 1]) {
            dp[j] = prev;
          } else {
            dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
          }
          prev = temp;
        }
      }
      const dist = dp[lenB];
      return 1 - dist / Math.max(lenA, lenB);
    };

    try {
      if (!(await verifyAccessWithPolicy(req, res, '1_month'))) return;
      const { audioBase64, mimeType, script } = req.body;
      if (!audioBase64 || typeof audioBase64 !== 'string') {
        return res.status(400).json({
          transcript: '',
          accuracy: 0,
          isVerified: false,
          error: 'Audio data is required',
        });
      }

      const audioBuffer = Buffer.from(audioBase64, 'base64');
      if (audioBuffer.length < 1500) {
        return res.json({
          transcript: '',
          accuracy: 0,
          isVerified: false,
          reason: 'Recording was too short or silent.',
        });
      }

      const normalizedMime = (mimeType || 'audio/webm').split(';')[0].toLowerCase().trim();
      const ext = normalizedMime.includes('wav')
        ? 'wav'
        : normalizedMime.includes('mp4') || normalizedMime.includes('m4a')
        ? 'mp4'
        : normalizedMime.includes('ogg')
        ? 'ogg'
        : normalizedMime.includes('mpeg') || normalizedMime.includes('mp3')
        ? 'mp3'
        : 'webm';
      let transcript = '';

      // PRIMARY: Groq Whisper (no expected script prompt leaked so Whisper never hallucinates target text)
      const groqKeys = getBiometricGroqKeys();
      const now = Date.now();
      groqTranscribeLoop: for (const whisperModel of GROQ_VOICE_CHALLENGE_MODELS) {
        for (const apiKey of groqKeys) {
          const cooldownKey = `${apiKey}::${whisperModel}`;
          if ((groqKeyCooldownUntil.get(cooldownKey) || 0) > now) continue;
          try {
            const groq = new Groq({ apiKey, maxRetries: 0 });
            const audioFile = await toFile(audioBuffer, `voice_sample.${ext}`, {
              type: normalizedMime,
            });
            const transcription: any = await Promise.race([
              groq.audio.transcriptions.create({
                file: audioFile,
                model: whisperModel,
                language: 'bn',
                temperature: 0,
              }),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('GROQ_TRANSCRIBE_TIMEOUT')), 12000)
              ),
            ]);
            const textOut = String(transcription?.text || '').trim();
            if (textOut) {
              transcript = textOut;
              break groqTranscribeLoop;
            }
          } catch (groqErr: any) {
            const status = groqErr?.status || groqErr?.statusCode;
            if (status === 429) {
              groqKeyCooldownUntil.set(cooldownKey, Date.now() + 15000);
            }
            console.warn(`[Transcription] Groq Whisper (${whisperModel}) failed:`, groqErr?.message || groqErr);
          }
        }
      }

      // FALLBACK ONLY: Gemini STT (only if Groq Whisper returned nothing and GEMINI_API_KEY is available)
      if (!transcript && hasValidGeminiKey()) {
        const ai = getAi();
        const prompt = `You are a high-precision Bengali speech-to-text transcriber. Listen carefully to the attached audio recording and transcribe ONLY the exact Bengali words spoken by the user.
Important rules:
1. Output ONLY the exact transcribed Bengali text.
2. Do NOT add any introductory text, explanation, translation, quotes, or notes.
3. If no speech is present or the audio is silent/noise, reply with an empty string.`;

        const generateSTT = async () => {
          try {
            const response = await ai.models.generateContent({
              model: 'gemini-3.5-flash-lite',
              contents: [
                {
                  role: 'user',
                  parts: [
                    {
                      inlineData: {
                        data: audioBase64,
                        mimeType: normalizedMime,
                      },
                    },
                    { text: prompt },
                  ],
                },
              ],
            });
            return response.text ? response.text.trim().replace(/^["']|["']$/g, '').trim() : '';
          } catch (err: any) {
            console.warn('[Transcription] Gemini fallback STT error:', err?.message || err);
            return '';
          }
        };

        const timeoutPromise = new Promise<string>((resolve) => {
          setTimeout(() => {
            resolve('');
          }, 8000);
        });

        transcript = await Promise.race([generateSTT(), timeoutPromise]);
      }

      // LLM REFINE STEP (Blind: never sees target script, fixes Whisper Bengali phonetic typos)
      let refinedTranscript = transcript;
      if (transcript) {
        const refinedResult = await refineSpokenTranscriptWithGroqLlm(
          transcript,
          'bangla_script'
        ).catch(() => null);
        if (refinedResult?.refinedTranscript) {
          refinedTranscript = refinedResult.refinedTranscript;
        }
      }

      const computeScriptMatchScore = (expected: string, spoken: string): number => {
        const normScript = normalizeBanglaText(expected);
        const normSpoken = normalizeBanglaText(spoken);
        const scriptWords = normScript.split(/\s+/).filter((w) => w.length >= 1);
        const spokenWords = normSpoken.split(/\s+/).filter((w) => w.length >= 1);
        const collapsedSpoken = normSpoken.replace(/\s+/g, '');

        if (scriptWords.length === 0 || spokenWords.length === 0) return 0;

        let matchedScore = 0;
        for (const targetWord of scriptWords) {
          if (
            spokenWords.includes(targetWord) ||
            (targetWord.length >= 3 && collapsedSpoken.includes(targetWord))
          ) {
            matchedScore += 1;
            continue;
          }
          let bestSim = 0;
          for (const sw of spokenWords) {
            const sim = wordSimilarity(targetWord, sw);
            if (sim > bestSim) bestSim = sim;
          }
          if (bestSim >= 0.75) {
            matchedScore += 1;
          } else if (bestSim >= 0.6) {
            matchedScore += 0.5;
          }
        }
        return Math.min(100, Math.round((matchedScore / scriptWords.length) * 100));
      };

      // Strictly calculate word match accuracy against reference script (65%+ required)
      // Score both raw and LLM-refined transcript and take the higher verified score
      let accuracy = 0;
      let isVerified = false;

      if (script && (transcript || refinedTranscript)) {
        const rawScore = transcript ? computeScriptMatchScore(String(script), transcript) : 0;
        const refinedScore =
          refinedTranscript && refinedTranscript !== transcript
            ? computeScriptMatchScore(String(script), refinedTranscript)
            : rawScore;
        accuracy = Math.max(rawScore, refinedScore);
        isVerified = accuracy >= 65;
        console.log(
          `[Voice Clone Verify] rawScore=${rawScore}% | refinedScore=${refinedScore}% | final=${accuracy}% | verified=${isVerified}`
        );
      }

      return res.json({
        transcript: refinedTranscript || transcript,
        accuracy,
        isVerified,
      });
    } catch (err: any) {
      console.error('Transcription endpoint error:', err);
      return res.status(500).json({
        transcript: '',
        accuracy: 0,
        isVerified: false,
        error: 'Speech verification failed. Please record again.',
      });
    }
  });

  const MAX_CLONED_VOICES_PER_USER = 3;

  // Cartesia AI Voice Cloning Endpoint with Celebrity, Ethics & 3-Slot Per-User Limit
  app.post('/api/cartesia-clone-voice', async (req, res) => {
    try {
      const access = await verifyAccessWithPolicy(req, res, '1_month');
      if (!access) return;

      const authHeader = req.headers.authorization;
      const bearerToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

      // Enforce per-user limit of 3 cloned voices via Firestore
      try {
        const queryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          FIREBASE_PROJECT_ID
        )}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents:runQuery`;
        const qResp = await fetch(queryUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${bearerToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: 'voice_clones' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'userId' },
                  op: 'EQUAL',
                  value: { stringValue: access.uid },
                },
              },
              select: { fields: [{ fieldPath: '__name__' }] },
              limit: MAX_CLONED_VOICES_PER_USER + 1,
            },
          }),
        });

        if (!qResp.ok) {
          console.warn(`[Voice Clone Limit Check] Firestore query failed (${qResp.status})`);
          return res.status(503).json({
            error: 'Could not verify your current cloned voice count. Please try again.',
          });
        }

        const qJson = (await qResp.json()) as any[];
        const currentCount = Array.isArray(qJson)
          ? qJson.filter((row) => Boolean(row?.document?.name)).length
          : 0;

        if (currentCount >= MAX_CLONED_VOICES_PER_USER) {
          return res.status(403).json({
            error: `Maximum limit reached (${currentCount}/${MAX_CLONED_VOICES_PER_USER} cloned voices). Please delete a previous cloned voice to create a new one.`,
            errorCode: 'VOICE_CLONE_LIMIT_REACHED',
            maxLimit: MAX_CLONED_VOICES_PER_USER,
            currentCount,
          });
        }
      } catch (limitErr) {
        console.warn('[Voice Clone Limit Check] Error:', limitErr);
        return res.status(503).json({
          error: 'Could not verify your current cloned voice count. Please try again.',
        });
      }

      const { name, description, audioBase64, mimeType, apiKey, paidApiKey, category } = req.body;
      const voiceName = name?.trim() || `Cloned Voice ${Date.now()}`;
      const charId = category && VALID_CHARACTERS.includes(category as ValidCharId) ? (category as ValidCharId) : 'news_anchor';
      const profile = CATEGORY_PROFILES[charId] || CATEGORY_PROFILES.news_anchor;
      const voiceDesc = description?.trim() || `Cloned voice for output category: ${profile.label} - ${profile.categoryRole}`;

      // 1. Mandatory Celebrity Protection & Ethical Safeguard Check
      const celebNameCheck = checkCelebrityProtection(voiceName);
      const celebDescCheck = checkCelebrityProtection(voiceDesc);
      if (celebNameCheck.isBlocked || celebDescCheck.isBlocked) {
        const warn = celebNameCheck.warningMessage || celebDescCheck.warningMessage;
        console.warn(`[Voice Clone Blocked] Celebrity detected:`, celebNameCheck.celebrityName || celebDescCheck.celebrityName);
        return res.status(403).json({
          error: warn,
          isCelebrityBlocked: true,
          celebrityName: celebNameCheck.celebrityName || celebDescCheck.celebrityName,
        });
      }

      // Model V4 Exclusive: Voice Cloning strictly requires Cartesia Paid Subscription Key
      const paidKeyObj = cartesiaRotator.getPaidKey();
      const cartesiaApiKey =
        cleanApiKey(paidApiKey) ||
        paidKeyObj?.rawKey ||
        cleanApiKey(process.env.PAID_CARTESIA_API) ||
        cleanApiKey(process.env.PAID_CARTESIA_API_KEY) ||
        cleanApiKey(process.env.CARTESIA_PAID_API_KEY) ||
        cleanApiKey(process.env.CARTESIA_PAID_API) ||
        cleanApiKey(process.env.CARTESIA_PAID_KEY);

      if (!cartesiaApiKey) {
        return res.status(401).json({
          error: 'The voice cloning feature requires Model V4 and a Cartesia paid subscription API key (PAID_CARTESIA_API). Please select Model V4 and provide your paid API key.',
          isPaidKeyMissing: true,
          model: 'v4',
        });
      }

      if (!audioBase64) {
        return res.status(400).json({ error: 'Audio sample is required for voice cloning.' });
      }

      const audioBuffer = Buffer.from(audioBase64, 'base64');

      const formData = new FormData();
      const audioBlob = new Blob([audioBuffer], { type: mimeType || 'audio/wav' });
      formData.append('clip', audioBlob, 'sample.wav');
      formData.append('name', voiceName);
      formData.append('description', voiceDesc);
      formData.append('language', 'bn');

      let response = await fetch('https://api.cartesia.ai/voices/clone', {
        method: 'POST',
        headers: {
          'X-API-Key': cartesiaApiKey,
          'Cartesia-Version': '2024-06-10',
        },
        body: formData,
      });

      if (!response.ok) {
        const firstErr = await response.clone().text();
        console.warn('First clone attempt status:', response.status, firstErr);

        // Retry with /voices/clone/clip
        const altResponse = await fetch('https://api.cartesia.ai/voices/clone/clip', {
          method: 'POST',
          headers: {
            'X-API-Key': cartesiaApiKey,
            'Cartesia-Version': '2024-06-10',
          },
          body: formData,
        });

        if (altResponse.ok) {
          response = altResponse;
        } else {
          const altResponse2 = await fetch('https://api.cartesia.ai/voices', {
            method: 'POST',
            headers: {
              'X-API-Key': cartesiaApiKey,
              'Cartesia-Version': '2024-06-10',
            },
            body: formData,
          });
          if (altResponse2.ok) {
            response = altResponse2;
          }
        }
      }

      if (!response.ok) {
        const errText = await response.text();
        console.error('Cartesia Voice Clone API error:', response.status, errText);
        let msg = 'Failed to clone voice via Cartesia AI.';
        if (response.status === 401) {
          msg = 'Invalid or missing Cartesia API Key. Please verify your API key.';
          return res.status(401).json({ error: msg, isApiKeyMissing: true });
        } else if (response.status === 402 || errText.includes('free tier') || errText.includes('subscription')) {
          msg = 'Direct API voice cloning from audio files requires a paid Cartesia tier. You can still create unlimited customized characters using the Character Builder without a subscription.';
          return res.status(402).json({
            error: msg,
            isTierRestricted: true,
            tierDetails: 'Cartesia requires a paid subscription tier to use the instant voice clone API endpoint.'
          });
        } else if (response.status === 400 || response.status === 422) {
          msg = 'Audio sample too short or invalid audio format (minimum 5-10 seconds recommended).';
        }
        return res.status(response.status).json({ error: msg });
      }

      const resData = await response.json();
      return res.json({
        success: true,
        id: resData.id,
        name: resData.name || voiceName,
        description: resData.description || voiceDesc,
        createdAt: new Date().toISOString(),
        isPaidCloned: true,
      });
    } catch (err: any) {
      console.error('Cartesia clone server error:', err);
      return res.status(500).json({ error: err?.message || 'Failed to process voice cloning.' });
    }
  });

  // Delete a user's cloned voice from Cartesia AI (after verifying ownership in Firestore)
  app.post('/api/cartesia-delete-voice', async (req, res) => {
    try {
      const access = await verifyAccessWithPolicy(req, res, '1_month');
      if (!access) return;

      const { voiceId } = req.body || {};
      if (typeof voiceId !== 'string' || !/^[a-zA-Z0-9_-]{4,128}$/.test(voiceId)) {
        return res.status(400).json({ error: 'Invalid voice ID.' });
      }

      const authHeader = req.headers.authorization;
      const bearerToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

      // Verify ownership via Firestore before calling Cartesia delete
      const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        FIREBASE_PROJECT_ID
      )}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents/voice_clones/${encodeURIComponent(
        voiceId
      )}`;
      const docResp = await fetch(docUrl, {
        method: 'GET',
        headers: { Authorization: `Bearer ${bearerToken}` },
      });

      if (docResp.status === 403) {
        return res.status(403).json({ error: 'You do not have permission to delete this voice.' });
      }
      if (docResp.ok) {
        const docJson = (await docResp.json()) as any;
        const ownerId = docJson?.fields?.userId?.stringValue;
        if (ownerId && ownerId !== access.uid) {
          return res.status(403).json({ error: 'You do not have permission to delete this voice.' });
        }
      }

      const paidKeyObj = cartesiaRotator.getPaidKey();
      const cartesiaApiKey =
        paidKeyObj?.rawKey ||
        cleanApiKey(process.env.PAID_CARTESIA_API) ||
        cleanApiKey(process.env.PAID_CARTESIA_API_KEY) ||
        cleanApiKey(process.env.CARTESIA_PAID_API_KEY) ||
        cleanApiKey(process.env.CARTESIA_PAID_API) ||
        cleanApiKey(process.env.CARTESIA_PAID_KEY);

      if (cartesiaApiKey) {
        try {
          const delResp = await fetch(`https://api.cartesia.ai/voices/${encodeURIComponent(voiceId)}`, {
            method: 'DELETE',
            headers: {
              'X-API-Key': cartesiaApiKey,
              'Cartesia-Version': '2024-06-10',
            },
          });
          if (!delResp.ok && delResp.status !== 404) {
            console.warn(`[Cartesia Delete Voice] Status ${delResp.status} for ${voiceId}`);
          }
        } catch (cartesiaDelErr) {
          console.warn('[Cartesia Delete Voice] Request error:', cartesiaDelErr);
        }
      }

      return res.json({ success: true });
    } catch (err: any) {
      console.error('Cartesia delete voice error:', err);
      return res.status(500).json({ error: 'Failed to delete voice.' });
    }
  });

  // Cartesia Paid Voice Status Endpoint (Model V4 Paid Clone only; V3 free Cartesia removed)
  app.get('/api/cartesia-voices', async (req, res) => {
    try {
      const isModelV4 = req.query.model === 'v4';
      if (!isModelV4) {
        return res.json({
          model: 'v3',
          isV4: false,
          clonedVoices: [],
          voices: [],
        });
      }

      const paidKeyObj = cartesiaRotator.getPaidKey();
      const paidApiKey =
        cleanApiKey(req.query.paidApiKey as string) ||
        paidKeyObj?.rawKey ||
        cleanApiKey(process.env.PAID_CARTESIA_API) ||
        cleanApiKey(process.env.PAID_CARTESIA_API_KEY) ||
        cleanApiKey(process.env.CARTESIA_PAID_API_KEY) ||
        cleanApiKey(process.env.CARTESIA_PAID_KEY);

      return res.json({
        model: 'v4',
        isV4: true,
        hasPaidKey: Boolean(paidApiKey),
        clonedVoices: [],
        voices: [],
      });
    } catch (err: any) {
      console.error('Cartesia list voices error:', err);
      return res.status(500).json({ error: err?.message || 'Failed to list voices.' });
    }
  });



  // Google Official OAuth Popup URL Endpoint
  app.get('/api/auth/google/url', (req, res) => {
    let fallbackClientId = '';
    try {
      const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
      if (fs.existsSync(configPath)) {
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        fallbackClientId = parsed.oAuthClientId || '';
      }
    } catch (_) {}

    const rawClientId = process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || fallbackClientId;
    const clientId = rawClientId.replace(/^["']|["']$/g, '').trim();
    const appUrl = (process.env.APP_URL || 'https://ais-pre-dcyr5phbh345tjqayrne3w-688703543487.europe-west2.run.app').replace(/\/$/, '');
    const redirectUri = `${appUrl}/auth/callback`;

    if (!clientId) {
      return res.status(400).json({
        hasClientId: false,
        redirectUri,
        message: 'Google Client ID is missing.',
      });
    }

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email',
      prompt: 'select_account',
      access_type: 'offline',
    });

    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    res.json({ hasClientId: true, url: authUrl, redirectUri, clientId });
  });

  // OAuth Callback Route for Popup window
  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const rawCode = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    if (rawCode && rawCode.length <= 2048) {
      const safeCodeJson = JSON.stringify(rawCode).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
      res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'");
      return res.send(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>Google Sign-In Successful</title>
            <style>
              body { background: #090b0e; color: #38bdf8; font-family: sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; text-align: center; }
            </style>
          </head>
          <body>
            <div>
              <h2>Authentication Successful</h2>
              <p>Signing in to PlayVear... This window will close automatically.</p>
            </div>
            <script>
              if (window.opener) {
                window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS', code: ${safeCodeJson} }, window.location.origin);
                window.close();
              } else {
                window.location.href = '/';
              }
            </script>
          </body>
        </html>
      `);
    }
    return res.redirect('/');
  });

  // ==============================================================================
  // STEP 2: VIDEO GENERATOR BACKEND SERVICES & APIS (Fal.ai / HeyGen)
  // ==============================================================================

  // Multer in-memory storage for handling video generator uploads (images & audio)
  const videoUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 30 * 1024 * 1024, // 30 MB max
    },
  });

  // Configure fal client with FAL_KEY
  const getFalKey = () =>
    process.env.FAL_KEY?.trim() ||
    process.env.FAL_API_KEY?.trim() ||
    process.env.FALAI_API_KEY?.trim() ||
    process.env.FAL_AI_KEY?.trim() ||
    process.env.fal_key?.trim() ||
    process.env.AI_STUDIO_SECRET_FAL_KEY?.trim() ||
    '';

  // Helper for persisting video generation history
  const VIDEO_HISTORY_FILE = path.resolve(process.cwd(), 'data', 'video_history.json');

  const getStoredVideoHistory = (): any[] => {
    try {
      if (fs.existsSync(VIDEO_HISTORY_FILE)) {
        const data = fs.readFileSync(VIDEO_HISTORY_FILE, 'utf-8');
        return JSON.parse(data);
      }
    } catch (e) {
      console.warn('Failed to read video_history.json:', e);
    }
    return [];
  };

  const saveStoredVideoHistory = (history: any[]) => {
    try {
      const dir = path.dirname(VIDEO_HISTORY_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(VIDEO_HISTORY_FILE, JSON.stringify(history, null, 2), 'utf-8');
    } catch (e) {
      console.warn('Failed to write video_history.json:', e);
    }
  };

  // 1. Health & Config Status endpoint (never expose key characters)
  app.get('/api/config-status', (_req, res) => {
    const falKey = getFalKey();
    res.json({
      configured: Boolean(falKey && falKey.length > 5),
      model: 'playvear-video-engine',
    });
  });

  // Video History Persistence Endpoints (Authenticated & owner-scoped)
  app.get('/api/history', async (req, res) => {
    const authUser = await requireSignedInUser(req, res);
    if (!authUser) return;
    try {
      const ownerEmail = (authUser.email || authUser.uid).toLowerCase();
      const allHistory = getStoredVideoHistory();
      const userHistory = allHistory.filter((item) => (item.userEmail || '').toLowerCase() === ownerEmail);
      res.json({ success: true, videos: userHistory });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/history', async (req, res) => {
    const authUser = await requireSignedInUser(req, res);
    if (!authUser) return;
    try {
      const { videoItem } = req.body;
      if (!videoItem || !videoItem.videoUrl) {
        return res.status(400).json({ error: 'Invalid video item' });
      }
      const ownerEmail = (authUser.email || authUser.uid).toLowerCase();
      const allHistory = getStoredVideoHistory();
      const cleanItem = {
        ...videoItem,
        userEmail: ownerEmail,
        imageUrl: videoItem.imageUrl?.startsWith('data:') ? undefined : videoItem.imageUrl,
      };
      const updated = [cleanItem, ...allHistory.filter((item) => item.id !== cleanItem.id)];
      saveStoredVideoHistory(updated);
      res.json({ success: true, video: cleanItem });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/history/:id', async (req, res) => {
    const authUser = await requireSignedInUser(req, res);
    if (!authUser) return;
    try {
      const id = req.params.id;
      const ownerEmail = (authUser.email || authUser.uid).toLowerCase();
      const allHistory = getStoredVideoHistory();
      const updated = allHistory.filter(
        (item) => !(item.id === id && (item.userEmail || '').toLowerCase() === ownerEmail)
      );
      saveStoredVideoHistory(updated);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/history', async (req, res) => {
    const authUser = await requireSignedInUser(req, res);
    if (!authUser) return;
    try {
      const ownerEmail = (authUser.email || authUser.uid).toLowerCase();
      const allHistory = getStoredVideoHistory();
      const updated = allHistory.filter((item) => (item.userEmail || '').toLowerCase() !== ownerEmail);
      saveStoredVideoHistory(updated);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 2. Direct File Upload Endpoint (Authenticated, converts uploaded file to fal.storage URL or Data URI)
  app.post('/api/upload', videoUpload.single('file'), async (req: any, res) => {
    if (!(await requireSignedInUser(req, res))) return;
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded' });
      }
      const falKey = getFalKey();
      const mimeType = req.file.mimetype;
      const base64Data = req.file.buffer.toString('base64');
      const dataUri = `data:${mimeType};base64,${base64Data}`;

      // If FAL_KEY is configured, try uploading to Fal storage for cleaner CDN URL
      if (falKey) {
        try {
          fal.config({ credentials: falKey });
          const blob = new Blob([new Uint8Array(req.file.buffer)], { type: mimeType });
          const storageUrl = await fal.storage.upload(blob);
          return res.json({
            url: storageUrl,
            type: mimeType.startsWith('image/') ? 'image' : 'audio',
            size: req.file.size,
            name: req.file.originalname,
          });
        } catch (storageErr) {
          console.warn('Fal storage upload fallback to Data URI:', storageErr);
        }
      }

      res.json({
        url: dataUri,
        type: mimeType.startsWith('image/') ? 'image' : 'audio',
        size: req.file.size,
        name: req.file.originalname,
      });
    } catch (error: any) {
      console.error('Upload error:', error);
      res.status(500).json({ error: error.message || 'File upload failed' });
    }
  });

  // Download Video Direct Attachment Proxy (SSRF-hardened HTTPS-only public fetch)
  app.get('/api/download-video', async (req, res) => {
    try {
      const videoUrl = req.query.url as string;
      const rawFileName = (req.query.name as string) || 'playvear_portrait_video.mp4';
      const cleanFileName = path.basename(rawFileName).replace(/[^a-zA-Z0-9._-]/g, '_') || 'playvear_portrait_video.mp4';
      const safeUrl = assertSafePublicHttpsUrl(videoUrl);
      if (!safeUrl) {
        return res.status(400).send('A valid public HTTPS url parameter is required');
      }

      const response = await fetch(safeUrl.toString(), { redirect: 'error' });
      if (!response.ok) {
        return res.status(response.status).send('Failed to fetch remote video file');
      }

      const contentType = response.headers.get('content-type') || 'video/mp4';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${cleanFileName}"`);
      res.setHeader('Cache-Control', 'public, max-age=3600');

      const arrayBuffer = await response.arrayBuffer();
      res.send(Buffer.from(arrayBuffer));
    } catch (err: any) {
      console.error('Download proxy error:', err);
      res.status(500).send('Video download proxy failed');
    }
  });

  // Helper to resolve Data URI, safe public HTTPS URL, or confined workspace asset file into base64 + mimeType
  const resolveBiometricImageBuffer = async (
    inputUrl: string
  ): Promise<{ base64: string; mimeType: string } | null> => {
    if (!inputUrl || typeof inputUrl !== 'string') return null;
    if (inputUrl.startsWith('data:')) {
      const match = inputUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (match && match[2] && match[2].length > 64) {
        return { mimeType: match[1], base64: match[2] };
      }
      return null;
    }
    if (inputUrl.startsWith('https://')) {
      const safeUrl = assertSafePublicHttpsUrl(inputUrl);
      if (!safeUrl) return null;
      const remoteRes = await fetch(safeUrl.toString(), { redirect: 'error' });
      if (remoteRes.ok) {
        const arrayBuf = await remoteRes.arrayBuffer();
        if (arrayBuf.byteLength > 64) {
          const mime = (remoteRes.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
          return { base64: Buffer.from(arrayBuf).toString('base64'), mimeType: mime };
        }
      }
      return null;
    }
    const absPath = resolveSafeWorkspaceAssetPath(inputUrl);
    if (absPath) {
      const buf = fs.readFileSync(absPath);
      const ext = path.extname(absPath).toLowerCase();
      const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      return { base64: buf.toString('base64'), mimeType: mime };
    }
    return null;
  };

  // Helper to invoke Gemini Vision with strict JSON schema and per-attempt timeout (fallback verifier)
  const callBiometricVisionModel = async (
    parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }>,
    responseSchema: Record<string, any>
  ): Promise<{ text: string; model: string }> => {
    const ai = getAi();
    const attempts: Array<{ model: string; timeoutMs: number; config: Record<string, any> }> = [
      {
        model: 'gemini-3.1-flash-lite',
        timeoutMs: 18000,
        config: {
          responseMimeType: 'application/json',
          responseSchema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      },
      {
        model: 'gemini-4-hydrogen',
        timeoutMs: 22000,
        config: {
          responseMimeType: 'application/json',
          responseSchema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      },
    ];

    let lastErr: any = null;
    for (const attempt of attempts) {
      const startedAt = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), attempt.timeoutMs);
      try {
        const response = await ai.models.generateContent({
          model: attempt.model,
          contents: [{ role: 'user', parts }],
          config: {
            ...attempt.config,
            abortSignal: controller.signal,
          },
        });
        clearTimeout(timer);
        const text = response.text?.trim();
        if (text) {
          console.log(
            `[Biometric Vision] ${attempt.model} responded in ${Date.now() - startedAt}ms`
          );
          return { text, model: attempt.model };
        }
      } catch (err: any) {
        clearTimeout(timer);
        lastErr = err;
        console.warn(
          `[Biometric Vision] Model ${attempt.model} failed after ${Date.now() - startedAt}ms:`,
          err?.message || err
        );
      }
    }
    throw lastErr || new Error('Biometric vision model returned empty response.');
  };

  // Live Selfie Anti-Spoof & Face Quality Validation Endpoint (strictly fail-closed, auth-required)
  app.post('/api/verify-live-selfie', async (req, res) => {
    if (!(await requireSignedInUser(req, res))) return;
    try {
      const { selfieImageUrl } = req.body;
      const img = await resolveBiometricImageBuffer(selfieImageUrl);

      if (!img) {
        return res.status(400).json({
          valid: false,
          reason: 'Could not read your camera snapshot. Please retry camera verification.',
        });
      }

      // PRIMARY: Groq qwen/qwen3.8-27b native multimodal vision verifier
      try {
        const groqRes = await callGroqQwenVisionJson(
          [img],
          'You are a strict live biometric selfie onboarding verifier. Respond ONLY with a valid JSON object matching the requested schema.',
          `Inspect this camera snapshot carefully and return JSON with exact keys:
{
  "hasClearSingleHumanFace": boolean,
  "isScreenOrPrintSpoof": boolean,
  "reason": string
}
Rules:
1. "hasClearSingleHumanFace": true ONLY if there is exactly ONE clearly visible, brightly and well-lit, sharp, unobstructed human face looking directly toward the camera with clearly recognizable eyes, eyebrows, nose, and mouth (STRICTLY FALSE if frame is dark, dim, underexposed, shadowy, silhouette, blank, blurry, too distant, masked/covered, cartoon, or multiple people).
2. "isScreenOrPrintSpoof": true if you see phone/tablet/monitor bezels, screen pixel grid/glare, or a printed photo held up to the camera; false if it appears to be a direct camera capture of a person.
3. "reason": concise 1-sentence explanation.`,
          10000,
          'low'
        );

        if (
          groqRes?.parsed &&
          typeof groqRes.parsed.hasClearSingleHumanFace === 'boolean' &&
          typeof groqRes.parsed.isScreenOrPrintSpoof === 'boolean'
        ) {
          const hasClearFace = groqRes.parsed.hasClearSingleHumanFace === true;
          const isSpoof = groqRes.parsed.isScreenOrPrintSpoof === true;
          const isValid = hasClearFace && !isSpoof;
          console.log(
            `[Biometric Live Selfie] (Groq ${groqRes.model} ${groqRes.latencyMs}ms) Valid: ${isValid} | clearFace=${hasClearFace} | spoof=${isSpoof} | Reason: ${groqRes.parsed.reason}`
          );
          return res.json({
            valid: isValid,
            provider: `groq:${groqRes.model}`,
            reason: isValid
              ? 'Live face verified successfully.'
              : String(
                  groqRes.parsed.reason ||
                    (!hasClearFace
                      ? 'Lighting is too dark or face is not clearly visible. Please position your face in good lighting and try again.'
                      : 'Spoof detected: Please show your real live face directly to the camera (no phone screens or printed photos).')
                ),
          });
        }
      } catch (groqErr: any) {
        console.warn('[Biometric Live Selfie] Groq primary failed:', groqErr?.message || groqErr);
      }

      if (!hasValidGeminiKey()) {
        return res.status(503).json({
          valid: false,
          reason: 'Live face verification service (Groq Vision) is temporarily busy. Please try again in a moment.',
        });
      }

      // FALLBACK 2: Gemini Vision JSON schema
      const schema = {
        type: Type.OBJECT,
        properties: {
          hasClearSingleHumanFace: { type: Type.BOOLEAN },
          appearsLiveNotScreenOrPrint: { type: Type.BOOLEAN },
          reason: { type: Type.STRING },
        },
        required: ['hasClearSingleHumanFace', 'appearsLiveNotScreenOrPrint', 'reason'],
      };

      const prompt = `You are a strict live selfie biometric onboarding verifier.
Inspect this camera snapshot carefully:
1. hasClearSingleHumanFace: true ONLY if there is one clearly visible, well-lit, unobstructed real human face facing the camera with visible eyes, nose, and mouth (not blank, too dark, blurry, covered, cartoon, or multiple faces).
2. appearsLiveNotScreenOrPrint: true ONLY if the person appears physically present in front of the webcam — set to FALSE if you see phone/tablet/laptop bezels, screen glare/pixel moire, a printed photo held up to the camera, or a flat picture of a picture.
3. reason: short 1-sentence explanation.`;

      const { text: rawText } = await callBiometricVisionModel(
        [
          { inlineData: { mimeType: img.mimeType, data: img.base64 } },
          { text: prompt },
        ],
        schema
      );

      let parsed: any = null;
      try {
        const match = rawText.match(/\{[\s\S]*\}/);
        if (match) parsed = JSON.parse(match[0]);
      } catch {
        parsed = null;
      }

      if (!parsed) {
        return res.status(502).json({
          valid: false,
          reason: 'Could not verify your live selfie. Please ensure your face is well-lit and try again.',
        });
      }

      const isValid =
        parsed.hasClearSingleHumanFace === true &&
        parsed.appearsLiveNotScreenOrPrint === true;

      console.log(
        `[Biometric Live Selfie] (Fallback) Valid: ${isValid}, ClearFace: ${parsed.hasClearSingleHumanFace}, Live: ${parsed.appearsLiveNotScreenOrPrint}, Reason: ${parsed.reason}`
      );

      return res.json({
        valid: isValid,
        reason: isValid
          ? 'Live face verified successfully.'
          : String(
              parsed.reason ||
                'Please show your real, unobstructed face directly in front of the camera (no phone screens or printed photos).'
            ),
      });
    } catch (err: any) {
      console.error('[Biometric Live Selfie] Error:', err?.message || err);
      return res.status(503).json({
        valid: false,
        reason: 'Live face verification service is temporarily unavailable. Please try again in a moment.',
      });
    }
  });

  // Spoken Number Challenge Verification Endpoint (Groq Whisper Primary + Gemini Audio Fallback, auth-required)
  app.post('/api/verify-voice-challenge', async (req, res) => {
    if (!(await requireSignedInUser(req, res))) return;
    try {
      const { audioDataUrl, expectedDigits } = req.body || {};

      if (
        !Array.isArray(expectedDigits) ||
        expectedDigits.length === 0 ||
        expectedDigits.length > 6 ||
        !expectedDigits.every((d: any) => Number.isInteger(Number(d)) && Number(d) >= 0 && Number(d) <= 9)
      ) {
        return res.status(400).json({
          matched: false,
          transcript: '',
          matchedFlags: [],
          reason: 'Invalid expected challenge digits.',
        });
      }

      const cleanExpected = expectedDigits.map((d: any) => Number(d));
      if (typeof audioDataUrl !== 'string' || !audioDataUrl.startsWith('data:')) {
        return res.status(400).json({
          matched: false,
          transcript: '',
          matchedFlags: cleanExpected.map(() => false),
          reason: 'No microphone audio was recorded. Please speak clearly and try again.',
        });
      }

      const dataMatch = audioDataUrl.match(/^data:([^;]+)(?:;[^,]+)?,(.+)$/);
      if (!dataMatch || !dataMatch[2]) {
        return res.status(400).json({
          matched: false,
          transcript: '',
          matchedFlags: cleanExpected.map(() => false),
          reason: 'Recorded audio format could not be read. Please try again.',
        });
      }

      const rawMime = dataMatch[1].toLowerCase().trim();
      const base64Audio = dataMatch[2];
      const audioBuffer = Buffer.from(base64Audio, 'base64');

      if (audioBuffer.length < 800) {
        return res.status(400).json({
          matched: false,
          transcript: '',
          matchedFlags: cleanExpected.map(() => false),
          reason: 'Recording was too short or silent. Tap Speak Numbers and read all 4 digits clearly.',
        });
      }

      const ext = rawMime.includes('wav')
        ? 'wav'
        : rawMime.includes('mp4') || rawMime.includes('m4a')
        ? 'mp4'
        : rawMime.includes('ogg')
        ? 'ogg'
        : rawMime.includes('mpeg') || rawMime.includes('mp3')
        ? 'mp3'
        : 'webm';
      const cleanMime =
        ext === 'wav'
          ? 'audio/wav'
          : ext === 'mp4'
          ? 'audio/mp4'
          : ext === 'ogg'
          ? 'audio/ogg'
          : ext === 'mp3'
          ? 'audio/mpeg'
          : 'audio/webm';

      let transcript = '';
      let detectedDigits: number[] = [];
      let provider = 'unknown';
      let groqMatch = {
        matchedFlags: cleanExpected.map(() => false),
        allMatched: false,
      };

      // PRIMARY: Groq Whisper (whisper-large-v3-turbo -> whisper-large-v3 across all Groq keys)
      const groqKeys = getBiometricGroqKeys();
      const now = Date.now();
      groqVoiceLoop: for (const whisperModel of GROQ_VOICE_CHALLENGE_MODELS) {
        for (let kIdx = 0; kIdx < groqKeys.length; kIdx++) {
          const apiKey = groqKeys[kIdx];
          const cooldownKey = `${apiKey}::${whisperModel}`;
          if ((groqKeyCooldownUntil.get(cooldownKey) || 0) > now) continue;

          try {
            const startedAt = Date.now();
            const groq = new Groq({ apiKey, maxRetries: 0 });
            const audioFile = await toFile(audioBuffer, `voice_challenge.${ext}`, {
              type: cleanMime,
            });
            const transcription: any = await Promise.race([
              groq.audio.transcriptions.create({
                file: audioFile,
                model: whisperModel,
                temperature: 0,
                prompt:
                  'Single spoken digits: 0, 1, 2, 3, 4, 5, 6, 7, 8, 9. Zero, one, two, three, four, five, six, seven, eight, nine. শূন্য, এক, দুই, তিন, চার, পাঁচ, ছয়, সাত, আট, নয়.',
              }),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('GROQ_WHISPER_TIMEOUT')), 8000)
              ),
            ]);
            const candidateRawTranscript = String(transcription?.text || '').trim();
            let candidateTranscript = candidateRawTranscript;
            let candidateDigits = extractSpokenDigitsFromTranscript(candidateRawTranscript);
            let candidateProvider = `groq:${whisperModel}`;

            // Refine raw Whisper transcript through Groq LLM for exact Bengali/English/compound digit accuracy
            if (candidateRawTranscript) {
              const refined = await refineSpokenTranscriptWithGroqLlm(
                candidateRawTranscript,
                'digits_only'
              );
              if (refined) {
                candidateTranscript = refined.refinedTranscript;
                const llmDigits = refined.spokenDigits;
                const llmMatch = matchExpectedDigitsInOrder(cleanExpected, llmDigits);
                const regexMatch = matchExpectedDigitsInOrder(cleanExpected, candidateDigits);
                if (
                  llmDigits.length > 0 &&
                  (llmMatch.allMatched ||
                    llmMatch.matchedFlags.filter(Boolean).length >=
                      regexMatch.matchedFlags.filter(Boolean).length)
                ) {
                  candidateDigits = llmDigits;
                }
                candidateProvider = `groq:${whisperModel}+${refined.model}`;
              }
            }

            const candidateMatch = matchExpectedDigitsInOrder(cleanExpected, candidateDigits);
            const prevMatchedCount = groqMatch.matchedFlags.filter(Boolean).length;
            const nextMatchedCount = candidateMatch.matchedFlags.filter(Boolean).length;

            if (
              provider === 'unknown' ||
              nextMatchedCount > prevMatchedCount ||
              (nextMatchedCount === prevMatchedCount && candidateTranscript.length > 0 && !transcript)
            ) {
              transcript = candidateTranscript;
              detectedDigits = candidateDigits;
              groqMatch = candidateMatch;
              provider = candidateProvider;
            }

            console.log(
              `[Voice Challenge] ${candidateProvider} (${Date.now() - startedAt}ms) | expected=${cleanExpected.join(' ')} | transcript="${candidateTranscript}" | digits=${JSON.stringify(candidateDigits)} | allMatched=${candidateMatch.allMatched}`
            );
            if (candidateMatch.allMatched) {
              break groqVoiceLoop;
            }
            // Move to next Groq Whisper model if first model didn't achieve full match
            break;
          } catch (groqErr: any) {
            const status = groqErr?.status || groqErr?.statusCode;
            if (status === 429) {
              groqKeyCooldownUntil.set(cooldownKey, Date.now() + 15000);
            }
            console.warn(
              `[Voice Challenge] Groq Whisper (${whisperModel}, key #${kIdx + 1}) failed:`,
              groqErr?.message || groqErr
            );
          }
        }
      }

      // EMERGENCY FALLBACK ONLY: Gemini Multimodal Audio (only if ALL Groq Whisper models failed)
      if (provider === 'unknown') {
        if (!hasValidGeminiKey()) {
          return res.status(503).json({
            matched: false,
            transcript: '',
            matchedFlags: cleanExpected.map(() => false),
            reason: 'Voice verification service (Groq Whisper) is temporarily busy. Please try again.',
          });
        }

        const voiceSchema = {
          type: Type.OBJECT,
          properties: {
            transcript: { type: Type.STRING },
            detectedDigits: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
            },
          },
          required: ['transcript', 'detectedDigits'],
        };

        const ai = getAi();
        const geminiAudioAttempts: Array<{ model: string; thinkingLevel: ThinkingLevel; timeoutMs: number }> = [
          { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 10000 },
          { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 12000 },
        ];
        let geminiSuccess = false;

        for (const attempt of geminiAudioAttempts) {
          const startedAt = Date.now();
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), attempt.timeoutMs);
          try {
            const response = await ai.models.generateContent({
              model: attempt.model,
              contents: [
                {
                  role: 'user',
                  parts: [
                    { inlineData: { mimeType: cleanMime, data: base64Audio } },
                    {
                      text: 'Listen carefully to this short voice recording. The speaker is reading single digits (0-9) aloud in English or Bengali (Bangla: শূন্য=0, এক=1, দুই=2, তিন=3, চার=4, পাঁচ=5, ছয়=6, সাত=7, আট=8, নয়=9). Transcribe the exact words heard into "transcript" using English or Bengali (Bangla) script only (never Hindi/Devanagari), and list ONLY the exact single digits (0-9) actually spoken in order inside "detectedDigits". Do not guess or invent digits that were not spoken. If silent or unintelligible, return empty transcript and empty detectedDigits array.',
                    },
                  ],
                },
              ],
              config: {
                responseMimeType: 'application/json',
                responseSchema: voiceSchema,
                thinkingConfig: { thinkingLevel: attempt.thinkingLevel },
                abortSignal: controller.signal,
              },
            });
            clearTimeout(timer);
            const parsed = parseJsonFromLlmText(response.text || '');
            if (parsed) {
              const gemTranscript = String(parsed.transcript || '').trim();
              const fromModel = Array.isArray(parsed.detectedDigits)
                ? parsed.detectedDigits
                    .map((d: any) => Number(d))
                    .filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 9)
                : [];
              const fromText = extractSpokenDigitsFromTranscript(gemTranscript);
              const gemDigits = fromModel.length >= fromText.length ? fromModel : fromText;
              const gemMatch = matchExpectedSpokenDigits(cleanExpected, gemDigits);

              console.log(
                `[Voice Challenge] Gemini ${attempt.model} (${Date.now() - startedAt}ms) | expected=${cleanExpected.join(' ')} | transcript="${gemTranscript}" | digits=${JSON.stringify(gemDigits)} | allMatched=${gemMatch.allMatched}`
              );

              const groqMatchedCount = groqMatch.matchedFlags.filter(Boolean).length;
              const gemMatchedCount = gemMatch.matchedFlags.filter(Boolean).length;

              if (
                provider === 'unknown' ||
                gemMatchedCount > groqMatchedCount ||
                (gemMatchedCount === groqMatchedCount && gemTranscript.length > 0 && !transcript)
              ) {
                transcript = gemTranscript;
                detectedDigits = gemDigits;
                provider = `gemini:${attempt.model}`;
              }
              geminiSuccess = true;
              break;
            }
          } catch (gemErr: any) {
            clearTimeout(timer);
            console.warn(
              `[Voice Challenge] Gemini audio (${attempt.model}) failed:`,
              gemErr?.message || gemErr
            );
          }
        }

        if (provider === 'unknown' && !geminiSuccess) {
          return res.status(503).json({
            matched: false,
            transcript: '',
            matchedFlags: cleanExpected.map(() => false),
            reason: 'Voice verification service is temporarily unavailable. Please try again.',
          });
        }
      }

      const { matchedFlags, allMatched } = matchExpectedDigitsInOrder(
        cleanExpected,
        detectedDigits
      );

      return res.json({
        matched: allMatched,
        transcript,
        detectedDigits,
        matchedFlags,
        provider,
        reason: allMatched
          ? 'Spoken code verified!'
          : transcript
          ? `Heard "${transcript}". Please clearly say the remaining highlighted numbers.`
          : 'Could not hear clear numbers. Speak closer to your microphone and try again.',
      });
    } catch (err: any) {
      console.error('[Voice Challenge] Error:', err?.message || err);
      return res.status(500).json({
        matched: false,
        transcript: '',
        matchedFlags: [],
        reason: 'Could not process voice challenge. Please try again.',
      });
    }
  });

  // HeyGen / Google-Style Avatar Live Consent Video Verification Endpoint
  // Verifies BOTH:
  //   1. Multi-frame live video sequence (Groq Vision Primary: single well-lit live human face, same person across frames, genuine speaking/facial motion, anti-spoof)
  //   2. Recorded consent speech + dynamic 4-digit code (Groq Whisper Primary -> Groq LLM blind refinement -> deterministic ordered digit match)
  // Strictly fail-closed; ZERO Gemini primary or parallel calls.
  app.post('/api/verify-consent-video', async (req, res) => {
    if (!(await requireSignedInUser(req, res))) return;
    try {
      const { videoFrames, audioDataUrl, expectedDigits, language, captureMode } = req.body;
      const preferredLang: 'bn' | 'en' = language === 'en' ? 'en' : 'bn';
      const isThreeAngleMode = captureMode === '3_angle';

      if (
        !Array.isArray(expectedDigits) ||
        expectedDigits.length < 3 ||
        expectedDigits.length > 6 ||
        !expectedDigits.every((d: any) => Number.isInteger(Number(d)) && Number(d) >= 0 && Number(d) <= 9)
      ) {
        return res.status(400).json({
          verified: false,
          reason: 'ভ্যালিড ভেরিফিকেশন কোড পাওয়া যায়নি। আবার চেষ্টা করুন।',
        });
      }

      const cleanExpected = expectedDigits.map((d: any) => Number(d));
      const emptyFlags = cleanExpected.map(() => false);

      if (!Array.isArray(videoFrames) || videoFrames.length < 2 || videoFrames.length > 5) {
        return res.status(400).json({
          verified: false,
          matchedFlags: emptyFlags,
          reason: 'লাইভ ভিডিও ফ্রেম সঠিকভাবে রেকর্ড হয়নি। কমপক্ষে ৩ সেকেন্ড ক্যামেরার দিকে তাকিয়ে রেকর্ড করুন।',
        });
      }

      const resolvedFrames = (
        await Promise.all(videoFrames.map((f: string) => resolveBiometricImageBuffer(f)))
      ).filter((f): f is { base64: string; mimeType: string } => Boolean(f));

      if (resolvedFrames.length < 2) {
        return res.status(400).json({
          verified: false,
          matchedFlags: emptyFlags,
          reason: 'ক্যামেরার ভিডিও ফ্রেম পড়া যায়নি। অনুগ্রহ করে পুনরায় রেকর্ড করুন।',
        });
      }

      if (typeof audioDataUrl !== 'string' || !audioDataUrl.startsWith('data:')) {
        return res.status(400).json({
          verified: false,
          matchedFlags: emptyFlags,
          reason: 'মাইক্রোফোন অডিও রেকর্ড হয়নি। মাইক্রোফোন চালু করে আবার রেকর্ড করুন।',
        });
      }

      const dataMatch = audioDataUrl.match(/^data:([^;]+)(?:;[^,]+)?,(.+)$/);
      if (!dataMatch || !dataMatch[2]) {
        return res.status(400).json({
          verified: false,
          matchedFlags: emptyFlags,
          reason: 'অডিও ফরম্যাট পড়া যায়নি। আবার চেষ্টা করুন।',
        });
      }

      const rawMime = dataMatch[1].toLowerCase().trim();
      const base64Audio = dataMatch[2];
      const audioBuffer = Buffer.from(base64Audio, 'base64');

      if (audioBuffer.length < 1200) {
        return res.status(400).json({
          verified: false,
          matchedFlags: emptyFlags,
          reason: 'রেকর্ডিং খুবই ছোট বা নিঃশব্দ ছিল। স্পষ্টভাবে অনুমতির বাক্য ও ৪ সংখ্যার কোড বলুন।',
        });
      }

      const ext = rawMime.includes('wav')
        ? 'wav'
        : rawMime.includes('mp4') || rawMime.includes('m4a')
        ? 'mp4'
        : rawMime.includes('ogg')
        ? 'ogg'
        : rawMime.includes('mpeg') || rawMime.includes('mp3')
        ? 'mp3'
        : 'webm';
      const cleanMime =
        ext === 'wav'
          ? 'audio/wav'
          : ext === 'mp4'
          ? 'audio/mp4'
          : ext === 'ogg'
          ? 'audio/ogg'
          : ext === 'mp3'
          ? 'audio/mpeg'
          : 'audio/webm';

      // TRACK 1 (PRIMARY): Multi-Frame Live Consent Video Visual Audit via Groq Vision (Qwen 3.8 primary, max 3 images)
      const runVisualAudit = async () => {
        const framesForVision =
          resolvedFrames.length <= 3
            ? resolvedFrames
            : [
                resolvedFrames[0],
                resolvedFrames[Math.floor(resolvedFrames.length / 2)],
                resolvedFrames[resolvedFrames.length - 1],
              ];

        const systemPrompt =
          'Strict 3-angle live webcam consent verifier. Audit 3 chronological frames (Front, Side turn, Opposite side turn). Return ONLY valid JSON.';
        const userPrompt = isThreeAngleMode && framesForVision.length === 3
          ? `3 chronological frames from live consent recording:
- Frame 0: Front (~0 deg yaw)
- Frame 1: Turned sideways (~15-40 deg)
- Frame 2: Turned to OPPOSITE side (~15-40 deg)

Return strict JSON:
{
  "hasClearSingleHumanFace": boolean,
  "allFramesSamePerson": boolean,
  "isWellLitAndSharp": boolean,
  "showsNaturalLiveMotion": boolean,
  "frame0IsFrontFacing": boolean,
  "frame1HeadTurned": boolean,
  "frame2HeadTurnedOpposite": boolean,
  "isScreenOrPrintSpoof": boolean,
  "bestFrameIndex": integer,
  "reason": string
}
Rules:
1. "hasClearSingleHumanFace": true ONLY if EVERY frame shows ONE unobstructed real human face with visible eyes, nose, mouth (15-40 deg turns are valid).
2. "allFramesSamePerson": true ONLY if all 3 frames show the exact same person.
3. "isWellLitAndSharp": false if dark, dim, or heavily blurred.
4. "frame0IsFrontFacing": true ONLY if Frame 0 faces straight at camera.
5. "frame1HeadTurned": true ONLY if Frame 1 turns noticeably sideways vs Frame 0.
6. "frame2HeadTurnedOpposite": true ONLY if Frame 2 turns noticeably to the OPPOSITE horizontal side vs Frame 1.
7. "showsNaturalLiveMotion": true ONLY if genuine 3D head turn occurred across frames (false if straight in all 3).
8. "isScreenOrPrintSpoof": true if bezel, screen glare/grid, or printed photo appears.
9. "bestFrameIndex": 0, 1, or 2 (clearest frontal frame, normally 0).
10. "reason": 1 short sentence.`
          : `Audit ${framesForVision.length} chronological live consent frames (0..${framesForVision.length - 1}). Return strict JSON:
{
  "hasClearSingleHumanFace": boolean,
  "allFramesSamePerson": boolean,
  "isWellLitAndSharp": boolean,
  "showsNaturalLiveMotion": boolean,
  "isScreenOrPrintSpoof": boolean,
  "bestFrameIndex": integer,
  "reason": string
}
Rules: 1 clear real face per frame, same person across frames, good lighting/sharpness, real live speaking/blink motion (not static photo), no screen/print spoof, best frontal frame index, 1 short reason.`;

        const groqRes = await callGroqQwenVisionJson(
          framesForVision,
          systemPrompt,
          userPrompt,
          15000,
          'low',
          GROQ_CONSENT_VISION_MODELS
        );

        if (
          groqRes?.parsed &&
          typeof groqRes.parsed.hasClearSingleHumanFace === 'boolean' &&
          typeof groqRes.parsed.isScreenOrPrintSpoof === 'boolean'
        ) {
          const p = groqRes.parsed;
          const hasClearFace = p.hasClearSingleHumanFace === true;
          const samePerson = p.allFramesSamePerson === true;
          const wellLit = p.isWellLitAndSharp === true;
          const threeAngleTurnOk =
            isThreeAngleMode && framesForVision.length === 3
              ? p.showsNaturalLiveMotion === true &&
                p.frame0IsFrontFacing === true &&
                p.frame1HeadTurned === true &&
                p.frame2HeadTurnedOpposite === true
              : p.showsNaturalLiveMotion === true;
          const liveMotion = threeAngleTurnOk;
          const isSpoof = p.isScreenOrPrintSpoof === true;
          const bestIdxRaw = Number(p.bestFrameIndex);
          const bestFrameIndex =
            Number.isInteger(bestIdxRaw) && bestIdxRaw >= 0 && bestIdxRaw < resolvedFrames.length
              ? bestIdxRaw
              : 0;
          const passed = hasClearFace && samePerson && wellLit && liveMotion && !isSpoof;

          console.log(
            `[Consent Video Visual] (Groq ${groqRes.model} ${groqRes.latencyMs}ms) Pass=${passed} | clear=${hasClearFace} | same=${samePerson} | lit=${wellLit} | motion=${liveMotion} | f0=${p.frame0IsFrontFacing} f1=${p.frame1HeadTurned} f2=${p.frame2HeadTurnedOpposite} | spoof=${isSpoof} | best=#${bestFrameIndex} | Reason: ${p.reason}`
          );

          return {
            available: true,
            passed,
            hasClearFace,
            samePerson,
            wellLit,
            liveMotion,
            antiSpoofOk: !isSpoof,
            bestFrameIndex,
            provider: `groq:${groqRes.model}`,
            reason: !liveMotion && isThreeAngleMode
              ? '৩টি অ্যাঙ্গেল (সোজা, বাম ও ডান) সঠিকভাবে পাওয়া যায়নি। মাথা বাম ও ডানে ঘুরিয়ে আবার চেষ্টা করুন।'
              : String(p.reason || ''),
          };
        }

        // EMERGENCY FALLBACK ONLY if ALL Groq Vision models failed AND valid Gemini key exists
        if (hasValidGeminiKey()) {
          try {
            const schema = {
              type: Type.OBJECT,
              properties: {
                hasClearSingleHumanFace: { type: Type.BOOLEAN },
                allFramesSamePerson: { type: Type.BOOLEAN },
                isWellLitAndSharp: { type: Type.BOOLEAN },
                showsNaturalLiveMotion: { type: Type.BOOLEAN },
                frame0IsFrontFacing: { type: Type.BOOLEAN },
                frame1HeadTurned: { type: Type.BOOLEAN },
                frame2HeadTurnedOpposite: { type: Type.BOOLEAN },
                isScreenOrPrintSpoof: { type: Type.BOOLEAN },
                bestFrameIndex: { type: Type.INTEGER },
                reason: { type: Type.STRING },
              },
              required: [
                'hasClearSingleHumanFace',
                'allFramesSamePerson',
                'isWellLitAndSharp',
                'showsNaturalLiveMotion',
                'isScreenOrPrintSpoof',
                'bestFrameIndex',
                'reason',
              ],
            };
            const parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }> = [
              { text: userPrompt },
            ];
            for (const f of resolvedFrames) {
              parts.push({ inlineData: { mimeType: f.mimeType, data: f.base64 } });
            }
            const gemRes = await callBiometricVisionModel(parts, schema);
            const p = parseJsonFromLlmText(gemRes.text);
            if (p) {
              const hasClearFace = p.hasClearSingleHumanFace === true;
              const samePerson = p.allFramesSamePerson === true;
              const wellLit = p.isWellLitAndSharp === true;
              const liveMotion =
                isThreeAngleMode && framesForVision.length === 3
                  ? p.showsNaturalLiveMotion === true &&
                    p.frame0IsFrontFacing === true &&
                    p.frame1HeadTurned === true &&
                    p.frame2HeadTurnedOpposite === true
                  : p.showsNaturalLiveMotion === true;
              const isSpoof = p.isScreenOrPrintSpoof === true;
              const bestIdxRaw = Number(p.bestFrameIndex);
              const bestFrameIndex =
                Number.isInteger(bestIdxRaw) && bestIdxRaw >= 0 && bestIdxRaw < resolvedFrames.length
                  ? bestIdxRaw
                  : 0;
              const passed = hasClearFace && samePerson && wellLit && liveMotion && !isSpoof;
              return {
                available: true,
                passed,
                hasClearFace,
                samePerson,
                wellLit,
                liveMotion,
                antiSpoofOk: !isSpoof,
                bestFrameIndex,
                provider: `gemini:${gemRes.model}`,
                reason: !liveMotion && isThreeAngleMode
                  ? '৩টি অ্যাঙ্গেল (সোজা, বাম ও ডান) সঠিকভাবে পাওয়া যায়নি। মাথা বাম ও ডানে ঘুরিয়ে আবার চেষ্টা করুন।'
                  : String(p.reason || ''),
              };
            }
          } catch (gemErr: any) {
            console.warn('[Consent Video Visual] Emergency Gemini fallback failed:', gemErr?.message || gemErr);
          }
        }

        return {
          available: false,
          passed: false,
          hasClearFace: false,
          samePerson: false,
          wellLit: false,
          liveMotion: false,
          antiSpoofOk: false,
          bestFrameIndex: resolvedFrames.length - 1,
          provider: 'unavailable',
          reason: 'ভিডিও ভেরিফিকেশন সার্ভার (Groq Vision) সাময়িকভাবে ব্যস্ত আছে। একটু পর আবার চেষ্টা করুন।',
        };
      };

      // TRACK 2 (PRIMARY): Spoken Consent Statement + 4-Digit Code via Groq Whisper -> Groq LLM Refinement
      const runAudioAudit = async () => {
        let bestRawTranscript = '';
        let bestRefinedTranscript = '';
        let bestDigits: number[] = [];
        let bestConsentSpoken = false;
        let bestMatch = { matchedFlags: emptyFlags, allMatched: false };
        let bestScore = -1;
        let usedProvider = 'unknown';

        const groqKeys = getBiometricGroqKeys();
        const now = Date.now();
        let anyConsentDetected = false;

        // Clean single-language Whisper passes WITHOUT digit-sequence prompts (which poison Whisper into hallucinating/mangling spoken numbers).
        // Pass 1: Selected UI language (e.g. 'bn' for Bangla) on whisper-large-v3.
        // Pass 2 (rescue if any digit missed): Opposite language (handles Bangladeshi users speaking English digits on the Bangla tab, or vice-versa).
        // Pass 3 (final rescue): whisper-large-v3-turbo with auto language detection.
        const whisperAttempts: Array<{
          model: string;
          lang?: 'bn' | 'en';
          prompt: string;
          label: string;
        }> = [
          {
            model: 'whisper-large-v3',
            lang: preferredLang,
            prompt:
              preferredLang === 'bn'
                ? 'আমি অ্যাভাতার তৈরির অনুমতি দিচ্ছি। আমার কোড হলো'
                : 'I authorize creating my avatar. My verification code is',
            label: `whisper-large-v3:${preferredLang}`,
          },
          {
            model: 'whisper-large-v3',
            lang: preferredLang === 'bn' ? 'en' : 'bn',
            prompt:
              preferredLang === 'bn'
                ? 'I authorize my avatar. Code'
                : 'আমি অ্যাভাতার তৈরির অনুমতি দিচ্ছি। কোড',
            label: `whisper-large-v3:${preferredLang === 'bn' ? 'en' : 'bn'}`,
          },
          {
            model: 'whisper-large-v3-turbo',
            lang: undefined,
            prompt:
              preferredLang === 'bn'
                ? 'আমি অ্যাভাতার তৈরির অনুমতি দিচ্ছি।'
                : 'I authorize my avatar.',
            label: 'whisper-large-v3-turbo:auto',
          },
        ];

        groqConsentAudioLoop: for (const attempt of whisperAttempts) {
          for (let kIdx = 0; kIdx < groqKeys.length; kIdx++) {
            const apiKey = groqKeys[kIdx];
            const cooldownKey = `${apiKey}::${attempt.model}`;
            if ((groqKeyCooldownUntil.get(cooldownKey) || 0) > now) continue;

            try {
              const startedAt = Date.now();
              const groq = new Groq({ apiKey, maxRetries: 0 });
              const audioFile = await toFile(audioBuffer, `consent_video.${ext}`, {
                type: cleanMime,
              });
              const whisperPayload: Record<string, any> = {
                file: audioFile,
                model: attempt.model,
                temperature: 0,
                prompt: attempt.prompt,
              };
              if (attempt.lang) {
                whisperPayload.language = attempt.lang;
              }

              const transcription: any = await Promise.race([
                groq.audio.transcriptions.create(whisperPayload as any),
                new Promise<never>((_, reject) =>
                  setTimeout(() => reject(new Error('GROQ_CONSENT_WHISPER_TIMEOUT')), 9000)
                ),
              ]);

              const rawText = String(transcription?.text || '').trim();
              let refinedText = rawText;
              let digits = extractSpokenDigitsFromTranscript(rawText);
              let consentSpoken = hasConsentStatementKeywords(rawText);
              let candidateProvider = `groq:${attempt.label}`;

              // ALWAYS refine raw Whisper transcript through Groq LLM so exact digits & Bengali/English consent are accurately extracted!
              if (rawText) {
                const refined = await refineSpokenTranscriptWithGroqLlm(rawText, 'consent_video');
                if (refined) {
                  refinedText = refined.refinedTranscript;
                  consentSpoken =
                    refined.hasConsentStatement ||
                    hasConsentStatementKeywords(refined.refinedTranscript) ||
                    consentSpoken;
                  const llmMatch = matchExpectedDigitsInOrder(cleanExpected, refined.spokenDigits);
                  const regexMatch = matchExpectedDigitsInOrder(cleanExpected, digits);
                  if (
                    refined.spokenDigits.length > 0 &&
                    (llmMatch.allMatched ||
                      llmMatch.matchedFlags.filter(Boolean).length >=
                        regexMatch.matchedFlags.filter(Boolean).length)
                  ) {
                    digits = refined.spokenDigits;
                  }
                  candidateProvider = `groq:${attempt.label}+${refined.model}`;
                }
              }

              if (consentSpoken) {
                anyConsentDetected = true;
              }
              const effectiveConsent = consentSpoken || anyConsentDetected;
              const match = matchExpectedDigitsInOrder(cleanExpected, digits);
              const score =
                match.matchedFlags.filter(Boolean).length * 3 +
                (effectiveConsent ? 2 : 0) +
                (refinedText.length > 0 ? 1 : 0);

              console.log(
                `[Consent Video Audio] ${candidateProvider} (${Date.now() - startedAt}ms) | expected=${cleanExpected.join(' ')} | raw="${rawText}" | refined="${refinedText}" | digits=${JSON.stringify(digits)} | consent=${effectiveConsent} | codeMatched=${match.allMatched}`
              );

              if (score > bestScore) {
                bestScore = score;
                bestRawTranscript = rawText;
                bestRefinedTranscript = refinedText;
                bestDigits = digits;
                bestConsentSpoken = effectiveConsent;
                bestMatch = match;
                usedProvider = candidateProvider;
              } else if (anyConsentDetected && !bestConsentSpoken) {
                bestConsentSpoken = true;
              }

              if (match.allMatched && effectiveConsent) {
                bestConsentSpoken = true;
                break groqConsentAudioLoop;
              }
              // Move to next language/model attempt for the same audio clip if any digit or consent was missed
              break;
            } catch (groqErr: any) {
              const status = groqErr?.status || groqErr?.statusCode;
              if (status === 429) {
                groqKeyCooldownUntil.set(cooldownKey, Date.now() + 15000);
              }
              console.warn(
                `[Consent Video Audio] Groq Whisper (${attempt.label}, key #${kIdx + 1}) failed:`,
                groqErr?.message || groqErr
              );
            }
          }
        }

        // EMERGENCY FALLBACK ONLY if ALL Groq Whisper models errored out AND valid Gemini key exists
        if (usedProvider === 'unknown' && hasValidGeminiKey()) {
          try {
            const ai = getAi();
            const response = await ai.models.generateContent({
              model: 'gemini-3.1-flash-lite',
              contents: [
                {
                  role: 'user',
                  parts: [
                    { inlineData: { mimeType: cleanMime, data: base64Audio } },
                    {
                      text: 'Listen to this live avatar consent video audio (Bengali or English). Return strict JSON: {"refinedTranscript": string, "spokenDigits": number[], "hasConsentStatement": boolean}. Extract ONLY the exact single digits (0-9) actually spoken in chronological order. Do not guess.',
                    },
                  ],
                },
              ],
              config: {
                responseMimeType: 'application/json',
                thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              },
            });
            const parsed = parseJsonFromLlmText(response.text || '');
            if (parsed) {
              bestRawTranscript = String(parsed.refinedTranscript || '').trim();
              bestRefinedTranscript = bestRawTranscript;
              bestDigits = Array.isArray(parsed.spokenDigits)
                ? parsed.spokenDigits
                    .map(Number)
                    .filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 9)
                : extractSpokenDigitsFromTranscript(bestRawTranscript);
              bestConsentSpoken =
                parsed.hasConsentStatement === true ||
                hasConsentStatementKeywords(bestRawTranscript);
              bestMatch = matchExpectedDigitsInOrder(cleanExpected, bestDigits);
              usedProvider = 'gemini:gemini-3.1-flash-lite';
            }
          } catch (gemErr: any) {
            console.warn('[Consent Video Audio] Emergency Gemini fallback failed:', gemErr?.message || gemErr);
          }
        }

        return {
          available: usedProvider !== 'unknown',
          rawTranscript: bestRawTranscript,
          refinedTranscript: bestRefinedTranscript,
          detectedDigits: bestDigits,
          consentSpoken: bestConsentSpoken,
          codeMatched: bestMatch.allMatched,
          matchedFlags: bestMatch.matchedFlags,
          provider: usedProvider,
        };
      };

      const [visual, audio] = await Promise.all([runVisualAudit(), runAudioAudit()]);

      if (!visual.available || !audio.available) {
        return res.status(503).json({
          verified: false,
          videoCheckPassed: visual.passed,
          lightingOk: visual.wellLit,
          liveMotionOk: visual.liveMotion,
          antiSpoofOk: visual.antiSpoofOk,
          consentSpoken: audio.consentSpoken,
          codeMatched: audio.codeMatched,
          matchedFlags: audio.matchedFlags,
          detectedDigits: audio.detectedDigits,
          rawTranscript: audio.rawTranscript,
          refinedTranscript: audio.refinedTranscript,
          bestFrameIndex: visual.bestFrameIndex,
          provider: `${visual.provider} | ${audio.provider}`,
          reason: !visual.available
            ? visual.reason
            : 'ভয়েস ভেরিফিকেশন সার্ভার (Groq Whisper) সাময়িকভাবে ব্যস্ত আছে। একটু পর আবার চেষ্টা করুন।',
        });
      }

      const verified = visual.passed && audio.consentSpoken && audio.codeMatched;

      let reason = 'অ্যাভাতার কনসেন্ট ও লাইভ ফেস ভেরিফিকেশন সফল হয়েছে।';
      if (!verified) {
        const expectedStr = cleanExpected.join(' ');
        const heardDigitsStr = audio.detectedDigits.length > 0 ? audio.detectedDigits.join(' ') : 'কিছু পাওয়া যায়নি';

        if (!visual.antiSpoofOk) {
          reason =
            'স্ক্রিন বা প্রিন্টেড ছবি শনাক্ত হয়েছে। অনুগ্রহ করে সরাসরি আপনার আসল মুখ ক্যামেরার সামনে এনে রেকর্ড করুন।';
        } else if (!visual.wellLit) {
          reason =
            'আলো খুব কম বা মুখ ঝাপসা। পর্যাপ্ত আলোর সামনে এসে পরিষ্কারভাবে রেকর্ড করুন।';
        } else if (!visual.hasClearFace || !visual.samePerson) {
          reason =
            'পুরো ভিডিও জুড়ে একজন ব্যক্তির পরিষ্কার মুখ দেখা যায়নি। মুখ ফ্রেমের মাঝখানে রেখে সরাসরি ক্যামেরার দিকে তাকান।';
        } else if (!visual.liveMotion) {
          reason =
            'ভিডিওতে কোনো স্বাভাবিক মুখ বা ঠোঁটের নড়াচড়া পাওয়া যায়নি। স্থির ছবির বদলে লাইভ ক্যামেরায় স্পষ্ট করে কথা বলুন।';
        } else if (!audio.codeMatched) {
          reason = `ভেরিফিকেশন কোড মেলেনি। সঠিক কোড ছিল: ${expectedStr} (শোনা গেছে: ${heardDigitsStr})। স্পষ্টভাবে নতুন কোডটি বলুন।`;
        } else if (!audio.consentSpoken) {
          reason =
            'অনুমতির বাক্যটি স্পষ্ট শোনা যায়নি। অনুগ্রহ করে স্ক্রিনে দেখানো বাক্যটি এবং কোড একসাথে স্পষ্টভাবে পড়ে রেকর্ড করুন।';
        }
      }

      return res.json({
        verified,
        videoCheckPassed: visual.passed,
        lightingOk: visual.wellLit && visual.hasClearFace,
        liveMotionOk: visual.liveMotion && visual.samePerson,
        antiSpoofOk: visual.antiSpoofOk,
        consentSpoken: audio.consentSpoken,
        codeMatched: audio.codeMatched,
        matchedFlags: audio.matchedFlags,
        detectedDigits: audio.detectedDigits,
        rawTranscript: audio.rawTranscript,
        refinedTranscript: audio.refinedTranscript,
        bestFrameIndex: visual.bestFrameIndex,
        provider: `${visual.provider} | ${audio.provider}`,
        reason,
      });
    } catch (err: any) {
      console.error('[Consent Video] Error:', err?.message || err);
      return res.status(500).json({
        verified: false,
        reason: 'কনসেন্ট ভিডিও যাচাই করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
      });
    }
  });

  // Shared strict Groq Vision Primary -> Gemini Emergency Fallback face match runner
  const runStrictFaceMatchVerification = async (
    resolvedRefImgs: Array<{ base64: string; mimeType: string }>,
    candidateImgs: Array<{ base64: string; mimeType: string }>
  ): Promise<
    | {
        ok: true;
        lowestScore: number;
        lastReason: string;
        usedProvider: string;
      }
    | {
        ok: false;
        status: number;
        body: Record<string, any>;
      }
  > => {
    const verifiedImg = resolvedRefImgs[0];
    const identityRubric = [
      'Clearly different individuals (different ethnicity, gender, age, or facial features).',
      'Different people of the same ethnicity/gender (e.g., two friends, siblings, or peers) who share skin tone, hair, or age bracket but have different eyes, nose, eyebrows, or jaw shape.',
      'Uncertain or lookalike resemblance — could plausibly be a friend, sibling, or classmate rather than the exact same person.',
      'Same person with minor differences in lighting, camera distance, head angle, clothing, or facial expression.',
      'Unmistakably the exact same individual — matching eye aperture & eyelids, eyebrows, nose bridge & tip, philtrum & lips, cheekbones & jawline, ears, and apparent age.',
    ];

    const runGeminiDecisionsJudge = async (
      candImg: { base64: string; mimeType: string },
      i: number,
      roleLabel: string
    ) => {
      const t0 = Date.now();
      const dec = await Promise.race([
        getDecisionsAi().decisions.create({
          model: 'gemini-decision-1',
          input: [
            {
              type: 'text',
              text: 'BIOMETRIC IDENTITY CHECK: Compare Image 1 (verified live reference selfie) and Image 2 (uploaded photo). Accurately verify whether they depict the EXACT SAME real individual. Account for normal smiling vs neutral expression, 3/4 head turns, lighting, camera distance, and clothing changes for the same person, while strictly rejecting different people — including friends, classmates, or siblings of the same age, gender, ethnicity, skin tone, or hairstyle.\nImage 1:\n',
            },
            {
              type: 'image',
              data: verifiedImg.base64,
              mime_type: verifiedImg.mimeType,
              resolution: 'high',
            },
            { type: 'text', text: '\nImage 2:\n' },
            {
              type: 'image',
              data: candImg.base64,
              mime_type: candImg.mimeType,
              resolution: 'high',
            },
          ],
          questions: {
            ref_has_face: {
              type: 'noul',
              instructions:
                'Does Image 1 contain a clear, recognizable human face with visible eyes, nose, and mouth?',
              criteria: {
                true_description: 'A clearly visible human face is present in Image 1.',
                false_description: 'No human face, blank frame, heavily blurred/obscured face, or non-human image.',
              },
            },
            cand_has_face: {
              type: 'noul',
              instructions:
                'Does Image 2 contain a clear, recognizable human face with visible eyes, nose, and mouth?',
              criteria: {
                true_description: 'A clearly visible human face is present in Image 2.',
                false_description: 'No human face, blank frame, heavily blurred/obscured face, or non-human image.',
              },
            },
            same_person: {
              type: 'noul',
              instructions:
                'Are Image 1 and Image 2 photographs of the EXACT SAME real individual (not a friend, lookalike, or sibling)?',
              criteria: {
                true_description:
                  'Same individual with consistent permanent facial bone structure, nose bridge/tip, eye & eyelid shape, eyebrows, jawline, ears, and age (normal smiling, head rotation, lighting, or outfit differences are expected).',
                false_description:
                  'Two different people — including two friends, classmates, or siblings of the same age, ethnicity, gender, skin tone, or hairstyle.',
              },
            },
            same_bone_structure_and_age: {
              type: 'noul',
              instructions:
                'Do the faces in Image 1 and Image 2 share the same permanent bone structure (eye shape, eyebrows, nose bridge, jawline/chin structure, ears) and apparent age?',
              criteria: {
                true_description: 'Consistent permanent facial anatomy and age bracket (accounting for expression and angle).',
                false_description: 'Noticeable permanent difference in nose architecture, eye/eyelid shape, brow shape, jaw width, chin, ears, or apparent age.',
              },
            },
            is_different_person: {
              type: 'noul',
              instructions:
                'Are the person in Image 1 and the person in Image 2 TWO DIFFERENT individuals?',
              criteria: {
                true_description: 'They are two different individuals (even if they are friends of the same age, ethnicity, gender, skin tone, or hairstyle).',
                false_description: 'They are the exact same individual.',
              },
            },
            could_be_friend_or_sibling: {
              type: 'noul',
              instructions:
                'Based on permanent facial anatomy (eye shape, eyebrows, nose bridge, jawline, ears, apparent age), do Image 1 and Image 2 look like two different friends or siblings rather than the same person?',
              criteria: {
                true_description: 'Yes — genuine permanent anatomical differences in eyes, nose, brows, jaw, facial hair, or age indicate two different friends, siblings, or peers.',
                false_description: 'No — permanent facial landmarks consistently match the exact same individual (accounting for normal smiling, head angle, or lighting).',
              },
            },
            identity_rubric: {
              type: 'score',
              instructions: 'Rate how certainly Image 1 and Image 2 depict the exact same individual.',
              criteria: identityRubric,
            },
          },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('DECISIONS_API_TIMEOUT')), 16000)
        ),
      ]);

      const refAns = dec.answers?.ref_has_face;
      const candAns = dec.answers?.cand_has_face;
      const sameAns = dec.answers?.same_person;
      const boneAns = dec.answers?.same_bone_structure_and_age;
      const diffAns = dec.answers?.is_different_person;
      const friendAns = dec.answers?.could_be_friend_or_sibling;
      const rubricAns = dec.answers?.identity_rubric;

      if (
        refAns?.type !== 'noul' ||
        candAns?.type !== 'noul' ||
        sameAns?.type !== 'noul' ||
        boneAns?.type !== 'noul' ||
        diffAns?.type !== 'noul' ||
        friendAns?.type !== 'noul' ||
        rubricAns?.type !== 'score'
      ) {
        throw new Error('DECISIONS_API_INCOMPLETE');
      }

      const hasClearFaceInReference = refAns.noul >= 0.6;
      const hasClearFaceInCandidate = candAns.noul >= 0.6;
      const rubricNormalized = rubricAns.score / (identityRubric.length - 1);
      const notDifferentProb = 1 - diffAns.noul;
      const notFriendProb = 1 - friendAns.noul;

      const compositeScore = Math.round(
        (sameAns.noul * 0.3 +
          boneAns.noul * 0.22 +
          notDifferentProb * 0.18 +
          notFriendProb * 0.12 +
          rubricNormalized * 0.18) *
          100
      );

      const passed =
        hasClearFaceInReference &&
        hasClearFaceInCandidate &&
        sameAns.noul >= 0.68 &&
        boneAns.noul >= 0.62 &&
        diffAns.noul <= 0.30 &&
        friendAns.noul <= 0.40 &&
        rubricNormalized >= 0.65 &&
        compositeScore >= 68;

      console.log(
        `[Biometric Face Match #${i + 1}/${candidateImgs.length}] (${roleLabel} gemini-decision-1 ${Date.now() - t0}ms) Pass=${passed} | score=${compositeScore}%`
      );

      return {
        passed,
        hasClearFaceInReference,
        hasClearFaceInCandidate,
        score: compositeScore,
        reason: passed
          ? 'Facial identity verified.'
          : !hasClearFaceInReference
          ? 'Your saved live verification selfie is unclear. Re-verify your face clearly.'
          : !hasClearFaceInCandidate
          ? 'Uploaded photo does not show a clear human face.'
          : 'could be a different person or lookalike',
      };
    };

    const runGeminiVisionForensicJudge = async (
      candImg: { base64: string; mimeType: string },
      i: number,
      roleLabel: string
    ) => {
      const matchSchema = {
        type: Type.OBJECT,
        properties: {
          hasClearFaceInReference: { type: Type.BOOLEAN },
          hasClearFaceInCandidate: { type: Type.BOOLEAN },
          eyeAndEyelidMatch: { type: Type.BOOLEAN },
          eyebrowMatch: { type: Type.BOOLEAN },
          noseStructureMatch: { type: Type.BOOLEAN },
          mouthAndChinMatch: { type: Type.BOOLEAN },
          jawAndFaceShapeMatch: { type: Type.BOOLEAN },
          earAndHairlineMatch: { type: Type.BOOLEAN },
          ageAndSkinMatch: { type: Type.BOOLEAN },
          couldBeFriendOrLookalike: { type: Type.BOOLEAN },
          conflictingAnatomicalTraits: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          sameAgeAndIdentity: { type: Type.BOOLEAN },
          samePerson: { type: Type.BOOLEAN },
          similarityScore: { type: Type.NUMBER },
          reason: { type: Type.STRING },
        },
        required: [
          'hasClearFaceInReference',
          'hasClearFaceInCandidate',
          'eyeAndEyelidMatch',
          'eyebrowMatch',
          'noseStructureMatch',
          'mouthAndChinMatch',
          'jawAndFaceShapeMatch',
          'earAndHairlineMatch',
          'ageAndSkinMatch',
          'couldBeFriendOrLookalike',
          'conflictingAnatomicalTraits',
          'sameAgeAndIdentity',
          'samePerson',
          'similarityScore',
          'reason',
        ],
      };

      const refCount = resolvedRefImgs.length;
      const prompt = `You are an expert forensic facial identity verifier.
${
  refCount > 1
    ? `All images BEFORE the final image are the user's VERIFIED live multi-angle reference frames (Front, Slight Left, and/or Slight Right) captured during live consent verification. The FINAL (last) image is the uploaded photo they want to animate. Compare the FINAL image against whichever reference angle(s) match its head pose best.`
    : `Image 1 is the user's VERIFIED live selfie. The FINAL image (Image 2) is an uploaded photo they want to animate.`
}
- ACCURATELY RECOGNIZE THE SAME PERSON across normal expression changes (wide smile widening cheeks/nostrils and stretching lips), left/right 3/4 or profile head turns (leveraging the multi-angle live references!), indoor/outdoor/evening lighting, camera distance, and different outfits.
- STRICTLY REJECT DIFFERENT INDIVIDUALS — including BEST FRIENDS, CLASSMATES, OR SIBLINGS of the same age, gender, ethnicity, skin tone, and hairstyle.
- Independently evaluate ALL 7 permanent anatomical landmarks (accounting for smile/angle/lighting):
  1. eyeAndEyelidMatch 2. eyebrowMatch 3. noseStructureMatch 4. mouthAndChinMatch 5. jawAndFaceShapeMatch 6. earAndHairlineMatch 7. ageAndSkinMatch.
- Set couldBeFriendOrLookalike=true ONLY when permanent anatomical differences indicate they could be two different friends, siblings, or peers.
- Set sameAgeAndIdentity=true and samePerson=true when permanent landmarks consistently belong to the exact same individual.
- similarityScore (0-100): 0-50 for different people/friends, 51-72 for uncertain, 78-100 ONLY when genuinely the exact same individual.`;

      const { text: rawText, model } = await callBiometricVisionModel(
        [
          ...resolvedRefImgs.map((refImg) => ({
            inlineData: { mimeType: refImg.mimeType, data: refImg.base64 },
          })),
          { inlineData: { mimeType: candImg.mimeType, data: candImg.base64 } },
          { text: prompt },
        ],
        matchSchema
      );

      const parsed = parseJsonFromLlmText(rawText);
      if (!parsed) {
        throw new Error('GEMINI_VISION_PARSE_ERROR');
      }

      const hasClearFaceInReference = parsed.hasClearFaceInReference === true;
      const hasClearFaceInCandidate = parsed.hasClearFaceInCandidate === true;
      const landmarks = [
        parsed.eyeAndEyelidMatch === true,
        parsed.eyebrowMatch === true,
        parsed.noseStructureMatch === true,
        parsed.mouthAndChinMatch === true,
        parsed.jawAndFaceShapeMatch === true,
        parsed.earAndHairlineMatch === true,
        parsed.ageAndSkinMatch === true,
      ];
      const passedLandmarks = landmarks.filter(Boolean).length;
      const conflicts = Array.isArray(parsed.conflictingAnatomicalTraits)
        ? parsed.conflictingAnatomicalTraits.filter((c: any) => typeof c === 'string' && c.trim().length > 0)
        : [];
      const score = Number.isFinite(Number(parsed.similarityScore))
        ? Math.max(0, Math.min(100, Math.round(Number(parsed.similarityScore))))
        : 0;

      const passed =
        hasClearFaceInReference &&
        hasClearFaceInCandidate &&
        parsed.sameAgeAndIdentity === true &&
        parsed.samePerson === true &&
        parsed.couldBeFriendOrLookalike === false &&
        parsed.eyeAndEyelidMatch === true &&
        parsed.noseStructureMatch === true &&
        passedLandmarks >= 5 &&
        conflicts.length === 0 &&
        score >= 80;

      console.log(
        `[Biometric Face Match #${i + 1}/${candidateImgs.length}] (${roleLabel} gemini:${model}) Pass=${passed} | score=${score}% | landmarks=${passedLandmarks}/7`
      );

      return {
        passed,
        model,
        hasClearFaceInReference,
        hasClearFaceInCandidate,
        score,
        reason: String(parsed.reason || '').trim() || 'Facial landmarks did not match your verified live identity.',
      };
    };

    const evaluateCandidate = async (
      candImg: { base64: string; mimeType: string },
      i: number
    ) => {
      let groqResult: {
        passed: boolean;
        score: number;
        hasClearRef: boolean;
        hasClearCand: boolean;
        reason: string;
        model: string;
      } | null = null;

      try {
        const refCount = resolvedRefImgs.length;
        const multiAngleContext =
          refCount > 1
            ? `Images before the last are verified live multi-angle references of the owner (Front, Left, Right). Compare the FINAL candidate photo against the matching reference angle(s) to decide if it is the EXACT SAME person.`
            : `Image 1 is the verified live selfie; Image 2 is the candidate photo. Decide if they are the EXACT SAME person.`;

        const groqRes = await callGroqQwenVisionJson(
          [...resolvedRefImgs, candImg],
          'Objective forensic facial biometric verifier. Confirm the exact same person across angles, smiles, and lighting using the provided references, while strictly rejecting different people, friends, or lookalikes. Return ONLY valid JSON.',
          `${multiAngleContext}
Return ONLY JSON with exact keys:
{
  "hasClearFaceInReference": boolean,
  "hasClearFaceInCandidate": boolean,
  "eyeAndEyelidMatch": boolean,
  "eyebrowMatch": boolean,
  "noseStructureMatch": boolean,
  "mouthAndChinMatch": boolean,
  "jawAndFaceShapeMatch": boolean,
  "earAndHairlineMatch": boolean,
  "ageAndSkinMatch": boolean,
  "couldBeFriendOrLookalike": boolean,
  "conflictingAnatomicalTraits": string[],
  "sameAgeAndIdentity": boolean,
  "samePerson": boolean,
  "similarityScore": number,
  "reason": string
}
RULES:
1. Same person across angles/smiles/lighting: match nose bridge, eye fold, jawline, cheekbone, ear against matching reference angle; allow smile/lighting changes.
2. Reject friends/siblings/lookalikes: never match on ethnicity, skin tone, hair, or age alone—audit all 7 permanent anatomical traits.
3. Set "couldBeFriendOrLookalike": true and list real conflicts in "conflictingAnatomicalTraits" only for genuine anatomical differences.
4. "similarityScore" (0-100): <=65 if different person/lookalike, 78-100 only if exact same person.
5. "reason": 1 concise sentence.`,
          16000,
          'medium',
          GROQ_FACE_MATCH_MODELS
        );

        const p = groqRes?.parsed;
        if (
          p &&
          typeof p.hasClearFaceInReference === 'boolean' &&
          typeof p.hasClearFaceInCandidate === 'boolean' &&
          typeof p.samePerson === 'boolean' &&
          typeof p.sameAgeAndIdentity === 'boolean' &&
          typeof p.couldBeFriendOrLookalike === 'boolean'
        ) {
          const groqHasClearRef = p.hasClearFaceInReference === true;
          const groqHasClearCand = p.hasClearFaceInCandidate === true;
          const landmarks = [
            p.eyeAndEyelidMatch === true,
            p.eyebrowMatch === true,
            p.noseStructureMatch === true,
            p.mouthAndChinMatch === true,
            p.jawAndFaceShapeMatch === true,
            p.earAndHairlineMatch === true,
            p.ageAndSkinMatch === true,
          ];
          const passedLandmarks = landmarks.filter(Boolean).length;
          const conflicts = Array.isArray(p.conflictingAnatomicalTraits)
            ? p.conflictingAnatomicalTraits.filter(
                (c: any) => typeof c === 'string' && c.trim().length > 0
              )
            : [];
          const groqScore = Number.isFinite(Number(p.similarityScore))
            ? Math.max(0, Math.min(100, Math.round(Number(p.similarityScore))))
            : 0;
          const groqReason = String(p.reason || '').trim();

          const groqPassed =
            groqHasClearRef &&
            groqHasClearCand &&
            p.sameAgeAndIdentity === true &&
            p.samePerson === true &&
            p.couldBeFriendOrLookalike === false &&
            p.eyeAndEyelidMatch === true &&
            p.noseStructureMatch === true &&
            passedLandmarks >= 5 &&
            conflicts.length === 0 &&
            groqScore >= 78;

          console.log(
            `[Biometric Face Match #${i + 1}/${candidateImgs.length}] (Primary Groq ${groqRes!.model} refs=${refCount} ${groqRes!.latencyMs}ms) Pass=${groqPassed} | score=${groqScore}% | landmarks=${passedLandmarks}/7 | Reason: ${groqReason}`
          );

          groqResult = {
            passed: groqPassed,
            score: groqScore,
            hasClearRef: groqHasClearRef,
            hasClearCand: groqHasClearCand,
            reason: groqReason,
            model: groqRes!.model,
          };
        }
      } catch (groqErr: any) {
        console.warn(
          `[Biometric Face Match #${i + 1}] Groq primary unavailable:`,
          groqErr?.message || groqErr
        );
      }

      if (groqResult) {
        return {
          index: i,
          provider: `groq:${groqResult.model}`,
          parseError: false,
          isImageMatched: groqResult.passed,
          hasClearFaceInReference: groqResult.hasClearRef,
          hasClearFaceInCandidate: groqResult.hasClearCand,
          samePerson: groqResult.passed,
          similarityScore: groqResult.score,
          reason: groqResult.passed
            ? groqResult.reason || 'Facial identity verified by Groq Vision.'
            : groqResult.reason ||
              'The facial features, bone structure, or age do not match your verified live identity.',
        };
      }

      if (!hasValidGeminiKey()) {
        return {
          index: i,
          provider: 'groq:unavailable',
          parseError: true,
          isImageMatched: false,
          hasClearFaceInReference: false,
          hasClearFaceInCandidate: false,
          samePerson: false,
          similarityScore: 0,
          reason:
            'Biometric verification service (Groq Vision) is temporarily busy. Please try again in a moment.',
        };
      }

      console.warn(
        `[Biometric Face Match #${i + 1}] All Groq Vision models unavailable; invoking emergency Gemini fallback.`
      );

      let decisionsResult: Awaited<ReturnType<typeof runGeminiDecisionsJudge>> | null = null;
      try {
        decisionsResult = await runGeminiDecisionsJudge(candImg, i, 'Emergency-Fallback');
      } catch (decErr: any) {
        console.warn(
          `[Biometric Face Match #${i + 1}] Gemini Decisions emergency fallback failed:`,
          decErr?.message || decErr
        );
      }

      if (decisionsResult && !decisionsResult.passed) {
        return {
          index: i,
          provider: 'gemini:gemini-decision-1',
          parseError: false,
          isImageMatched: false,
          hasClearFaceInReference: decisionsResult.hasClearFaceInReference,
          hasClearFaceInCandidate: decisionsResult.hasClearFaceInCandidate,
          samePerson: false,
          similarityScore: decisionsResult.score,
          reason: decisionsResult.reason,
        };
      }

      const visionAudit = await runGeminiVisionForensicJudge(
        candImg,
        i,
        decisionsResult ? 'Emergency-Fallback-Cross-Check' : 'Emergency-Fallback-Primary'
      );

      const fallbackConsensusPassed = decisionsResult
        ? decisionsResult.passed && visionAudit.passed
        : visionAudit.passed;
      const fallbackScore = decisionsResult
        ? Math.min(decisionsResult.score, visionAudit.score)
        : visionAudit.score;

      return {
        index: i,
        provider: decisionsResult
          ? `fallback:gemini-decision-1+gemini:${visionAudit.model}`
          : `fallback:gemini:${visionAudit.model}`,
        parseError: false,
        isImageMatched: fallbackConsensusPassed,
        hasClearFaceInReference:
          (decisionsResult ? decisionsResult.hasClearFaceInReference : true) &&
          visionAudit.hasClearFaceInReference,
        hasClearFaceInCandidate:
          (decisionsResult ? decisionsResult.hasClearFaceInCandidate : true) &&
          visionAudit.hasClearFaceInCandidate,
        samePerson: fallbackConsensusPassed,
        similarityScore: fallbackScore,
        reason: fallbackConsensusPassed
          ? 'Facial identity verified.'
          : visionAudit.reason,
      };
    };

    const evaluations = await Promise.all(
      candidateImgs.map((candImg, i) => evaluateCandidate(candImg, i))
    );

    for (const ev of evaluations) {
      if (ev.parseError) {
        return {
          ok: false,
          status: 502,
          body: {
            verified: false,
            provider: ev.provider,
            failedIndex: ev.index,
            similarityScore: 0,
            reason: ev.reason,
          },
        };
      }
      if (!ev.isImageMatched) {
        let userReason = ev.reason;
        if (!ev.hasClearFaceInReference) {
          userReason =
            'Your saved live verification selfie is unclear. Open the 3-dots menu -> "Change Biometric" to re-verify your face clearly.';
        } else if (!ev.hasClearFaceInCandidate) {
          userReason = `Uploaded photo #${ev.index + 1} does not show a clear human face for identity verification.`;
        } else {
          userReason =
            candidateImgs.length > 1
              ? `Biometric Mismatch on photo #${ev.index + 1}: could be a different person or lookalike`
              : 'Biometric Mismatch: could be a different person or lookalike';
        }
        return {
          ok: false,
          status: 200,
          body: {
            verified: false,
            provider: ev.provider,
            failedIndex: ev.index,
            similarityScore: ev.similarityScore,
            reason: userReason,
          },
        };
      }
    }

    const lowestScore = Math.min(...evaluations.map((e) => e.similarityScore));
    const lastReason = evaluations[evaluations.length - 1]?.reason || 'Facial identity matched.';
    const usedProvider = evaluations[0]?.provider || 'unknown';
    return {
      ok: true,
      lowestScore,
      lastReason,
      usedProvider,
    };
  };

  // Biometric Face Match & Identity Verification Endpoint
  // STRICT GROQ VISION PRIMARY (meta-llama/llama-4-scout-17b-16e-instruct -> qwen/qwen3.8-27b)
  // Mints a single-use server-side biometricProofToken ONLY when EVERY candidate passes verification.
  app.post('/api/verify-face-match', async (req, res) => {
    if (!(await requireSignedInUser(req, res))) return;
    try {
      const {
        verifiedImageUrl,
        verifiedReferenceUrls,
        candidateImageUrl,
        candidateImageUrls,
      } = req.body;

      const rawRefUrls: string[] = Array.isArray(verifiedReferenceUrls)
        ? verifiedReferenceUrls
            .filter((u: any): u is string => typeof u === 'string' && u.length > 0)
            .slice(0, 3)
        : [];
      if (typeof verifiedImageUrl === 'string' && verifiedImageUrl.length > 0) {
        if (!rawRefUrls.includes(verifiedImageUrl)) {
          rawRefUrls.unshift(verifiedImageUrl);
        }
      }
      const cleanRefUrls = rawRefUrls.slice(0, 3);

      const rawCandidates: string[] = Array.isArray(candidateImageUrls)
        ? candidateImageUrls.filter((u: any): u is string => typeof u === 'string' && u.length > 0)
        : typeof candidateImageUrl === 'string' && candidateImageUrl.length > 0
        ? [candidateImageUrl]
        : [];

      if (cleanRefUrls.length === 0 || rawCandidates.length === 0) {
        return res.status(400).json({
          verified: false,
          error: 'MISSING_IMAGES',
          reason: 'Both your verified live face and uploaded photo are required for biometric verification.',
        });
      }

      const resolvedRefImgs = (
        await Promise.all(cleanRefUrls.map((url) => resolveBiometricImageBuffer(url)))
      ).filter((img): img is { base64: string; mimeType: string } => Boolean(img));

      if (!resolvedRefImgs[0]) {
        return res.status(400).json({
          verified: false,
          error: 'INVALID_REFERENCE_FACE',
          reason: 'Your verified biometric face profile could not be read. Please complete 1-time face verification again.',
        });
      }

      const candidateImgs = await Promise.all(
        rawCandidates.map((url) => resolveBiometricImageBuffer(url))
      );

      for (let i = 0; i < candidateImgs.length; i++) {
        if (!candidateImgs[i]) {
          return res.status(400).json({
            verified: false,
            failedIndex: i,
            error: 'INVALID_CANDIDATE_IMAGE',
            reason: `Could not read uploaded photo #${i + 1} for face verification. Please re-upload the image.`,
          });
        }
      }

      const validCandImgs = candidateImgs as Array<{ base64: string; mimeType: string }>;
      const matchRes = await runStrictFaceMatchVerification(resolvedRefImgs, validCandImgs);
      if (!matchRes.ok) {
        return res.status((matchRes as any).status).json((matchRes as any).body);
      }

      const biometricProofToken = mintBiometricProofToken(validCandImgs.length);
      return res.json({
        verified: true,
        biometricProofToken,
        provider: matchRes.usedProvider,
        similarityScore: matchRes.lowestScore,
        reason: matchRes.lastReason,
      });
    } catch (err: any) {
      console.error('[Biometric Face Match] Verification error:', err?.message || err);
      return res.status(503).json({
        verified: false,
        error: 'VERIFICATION_FAILED',
        reason: 'Biometric face verification could not be completed right now. Video generation was blocked for safety. Please try again.',
      });
    }
  });

  // Upload-Time Avatar Face Verification + ImgBB Cloud Storage + Persistent Certificate Minting
  // Runs ONCE when the user confirms a newly uploaded image in the Image Modal, eliminating repeat Vision AI calls!
  app.post('/api/verify-and-store-avatar', async (req, res) => {
    try {
      const authUser = await verifyFirebaseIdTokenFromRequest(req);
      if (!authUser?.uid) {
        return res.status(401).json({
          verified: false,
          error: 'AUTH_REQUIRED',
          reason: 'Please sign in with your Google account before verifying and saving photos.',
        });
      }

      const imgbbApiKey = (process.env.IMGBB_API_KEY || '').trim();
      if (!imgbbApiKey) {
        return res.status(400).json({
          verified: false,
          error: 'IMGBB_KEY_MISSING',
          reason: 'Cloud image storage key (IMGBB_API_KEY) is not configured in server secrets.',
        });
      }

      const {
        userId,
        verifiedReferenceUrls,
        imageBase64,
        faceRefHash: clientFaceRefHash,
      } = req.body;

      if (typeof userId === 'string' && userId.trim() && userId.trim() !== authUser.uid) {
        return res.status(403).json({
          verified: false,
          error: 'UID_MISMATCH',
          reason: 'Account authentication mismatch. Please sign in again.',
        });
      }

      const cleanRefUrls: string[] = Array.isArray(verifiedReferenceUrls)
        ? verifiedReferenceUrls
            .filter((u: any): u is string => typeof u === 'string' && u.length > 0)
            .slice(0, 3)
        : [];

      if (cleanRefUrls.length === 0 || typeof imageBase64 !== 'string' || !imageBase64.startsWith('data:image/')) {
        return res.status(400).json({
          verified: false,
          error: 'MISSING_IMAGES',
          reason: 'Both your verified face profile and selected gallery photo are required.',
        });
      }

      const dataMatch = imageBase64.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,(.+)$/i);
      if (!dataMatch || !dataMatch[2]) {
        return res.status(400).json({
          verified: false,
          error: 'INVALID_IMAGE_FORMAT',
          reason: 'Unsupported image format. Please upload a JPG, PNG, or WebP photo.',
        });
      }

      const mimeType = dataMatch[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : dataMatch[1].toLowerCase();
      const rawBase64Body = dataMatch[2];
      const approxBytes = Math.floor((rawBase64Body.length * 3) / 4);
      if (approxBytes > 10.5 * 1024 * 1024) {
        return res.status(413).json({
          verified: false,
          error: 'IMAGE_TOO_LARGE',
          reason: 'Image size exceeds the 10 MB limit.',
        });
      }

      const resolvedRefImgs = (
        await Promise.all(cleanRefUrls.map((url) => resolveBiometricImageBuffer(url)))
      ).filter((img): img is { base64: string; mimeType: string } => Boolean(img));

      if (!resolvedRefImgs[0]) {
        return res.status(400).json({
          verified: false,
          error: 'INVALID_REFERENCE_FACE',
          reason: 'Your verified biometric face profile could not be read. Please complete 1-time face verification again.',
        });
      }

      const uploadOriginalToImgBB = async (): Promise<{
        url: string;
        mediumUrl: string;
      }> => {
        const formData = new URLSearchParams();
        formData.append('key', imgbbApiKey);
        formData.append('image', rawBase64Body);
        const imgbbRes = await fetch('https://api.imgbb.com/1/upload', {
          method: 'POST',
          body: formData,
        });
        const json = await imgbbRes.json().catch(() => null);
        if (!imgbbRes.ok || !json?.success || !json?.data?.url) {
          throw new Error(json?.error?.message || 'ImgBB cloud upload failed.');
        }
        return {
          url: String(json.data.url),
          mediumUrl: String(json.data?.medium?.url || json.data?.display_url || json.data.url),
        };
      };

      let finalImgbbUrl = '';
      let matchResult:
        | { ok: true; lowestScore: number; lastReason: string; usedProvider: string }
        | { ok: false; status: number; body: Record<string, any> };

      // For tiny photos (<= 300 KB), run face verification BEFORE uploading to ImgBB
      // For standard/high-res photos (300 KB – 10.5 MB), upload original to ImgBB first and inspect ImgBB's compact server-generated medium copy so multi-megapixel pixels never blow Groq Vision token limits.
      if (approxBytes <= 300_000) {
        matchResult = await runStrictFaceMatchVerification(resolvedRefImgs, [
          { base64: rawBase64Body, mimeType },
        ]);
        if (!matchResult.ok) {
          return res.status((matchResult as any).status).json((matchResult as any).body);
        }
        const uploaded = await uploadOriginalToImgBB();
        finalImgbbUrl = uploaded.url;
      } else {
        const uploaded = await uploadOriginalToImgBB();
        const mediumBuf =
          (await resolveBiometricImageBuffer(uploaded.mediumUrl)) ||
          (await resolveBiometricImageBuffer(uploaded.url));
        if (!mediumBuf) {
          return res.status(502).json({
            verified: false,
            error: 'IMGBB_READ_FAILED',
            reason: 'Could not read uploaded photo for verification. Please try again.',
          });
        }
        matchResult = await runStrictFaceMatchVerification(resolvedRefImgs, [mediumBuf]);
        if (!matchResult.ok) {
          return res.status((matchResult as any).status).json((matchResult as any).body);
        }
        finalImgbbUrl = uploaded.url;
      }

      const refHash =
        typeof clientFaceRefHash === 'string' && /^[a-f0-9]{16}$/i.test(clientFaceRefHash.trim())
          ? clientFaceRefHash.trim().toLowerCase()
          : computeFaceReferenceHash(cleanRefUrls[0]);

      const verifiedToken = mintAvatarCertificate({
        uid: authUser.uid,
        url: finalImgbbUrl,
        refHash,
      });

      console.log(
        `[Verified Avatar Stored] uid=${authUser.uid} url=${finalImgbbUrl} score=${matchResult.lowestScore}%`
      );

      return res.json({
        verified: true,
        url: finalImgbbUrl,
        verifiedToken,
        faceRefHash: refHash,
        similarityScore: matchResult.lowestScore,
        provider: matchResult.usedProvider,
        verifiedAt: new Date().toISOString(),
        reason: matchResult.lastReason,
      });
    } catch (err: any) {
      console.error('[Verify & Store Avatar] Error:', err?.message || err);
      return res.status(503).json({
        verified: false,
        error: 'VERIFY_STORE_FAILED',
        reason: err?.message || 'Could not verify and save your photo right now. Please try again.',
      });
    }
  });

  // 3. Generate Video Endpoint (Hybrid Router: 768p -> HeyGen Reference-to-Video, 1080p/2K -> HeyGen Avatar 6 Turbo)
  app.post('/api/generate-video', async (req, res) => {
    let workDir: string | null = null;
    try {
      const requestedVideoRes = String(req.body?.resolution || '768p').toLowerCase();
      const videoTierPolicy: AccessPolicy =
        requestedVideoRes === '2k'
          ? '6_months'
          : requestedVideoRes === '1080p'
          ? '3_months'
          : '1_month';
      if (!(await verifyAccessWithPolicy(req, res, videoTierPolicy))) return;
      const falKey = getFalKey();
      if (!falKey) {
        return res.status(401).json({
          error: 'FAL_KEY_MISSING',
          message: 'FAL_KEY is not configured. Please add your Fal.ai API key in the AI Studio Secrets panel or .env file.',
          instruction: 'Navigate to AI Studio Secrets menu and set your Fal.ai API key as FAL_KEY.',
        });
      }

      const {
        prompt,
        isCustomPrompt = false,
        sceneMode = 'single_scene',
        imageUrl,
        imageUrls,
        audioUrl,
        videoUrl,
        duration = 12,
        resolution = '768p',
        aspectRatio = 'auto',
        biometricProofToken,
        avatarCertificates,
        faceRefHash,
      } = req.body;

      // Collect submitted images and strictly reject missing images OR built-in sample preset images
      const submittedImages = Array.from(
        new Set(
          [
            ...(Array.isArray(imageUrls) ? imageUrls : []),
            ...(typeof imageUrl === 'string' ? [imageUrl] : []),
          ].filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
        )
      );

      if (submittedImages.length === 0) {
        return res.status(400).json({
          error: 'MISSING_IMAGE',
          message: 'Please upload your own verified photo to generate a video.',
        });
      }

      const hasSamplePresetImage = submittedImages.some((u) => {
        const cleanPath = u.trim().split('?')[0];
        return PRESET_VIDEO_IMAGE_PATHS.has(cleanPath);
      });
      if (hasSamplePresetImage) {
        console.warn('[Sample Block] /api/generate-video rejected built-in sample preset image.');
        return res.status(400).json({
          error: 'SAMPLE_IMAGE_NOT_ALLOWED',
          message:
            'Sample preset images cannot be used to generate videos. Please upload your own verified photo.',
        });
      }

      // HARD SERVER-SIDE BIOMETRIC ENFORCEMENT:
      // Every custom user photo MUST either:
      //  (A) Present a valid server-signed persistent Avatar Certificate (from upload-time ImgBB verification, 0 Vision API calls), OR
      //  (B) Present a fresh single-use biometricProofToken minted by /api/verify-face-match.
      const customSubmittedImages = submittedImages.filter((u) => !isAllowlistedPresetImage(u));
      if (customSubmittedImages.length > 0) {
        let verifiedViaCertificates = false;

        if (Array.isArray(avatarCertificates) && avatarCertificates.length > 0) {
          const authUser = await verifyFirebaseIdTokenFromRequest(req);
          if (authUser?.uid) {
            const expectedRefHash =
              typeof faceRefHash === 'string' && /^[a-f0-9]{16}$/i.test(faceRefHash.trim())
                ? faceRefHash.trim().toLowerCase()
                : undefined;

            const allCertified = customSubmittedImages.every((imgUrl) =>
              avatarCertificates.some(
                (cert: any) =>
                  cert &&
                  cert.url === imgUrl &&
                  verifyAvatarCertificate(cert.token, authUser.uid, imgUrl, expectedRefHash)
              )
            );
            if (allCertified) {
              verifiedViaCertificates = true;
              console.log(
                `[Zero-Cost Biometric Pass] Verified ${customSubmittedImages.length} ImgBB avatar cert(s) for uid=${authUser.uid}`
              );
            }
          }
        }

        if (!verifiedViaCertificates) {
          const proofCheck = consumeBiometricProofToken(
            biometricProofToken,
            customSubmittedImages.length
          );
          if (!proofCheck.valid) {
            console.warn(
              `[Security Block] /api/generate-video rejected (${customSubmittedImages.length} custom image(s)): ${proofCheck.reason}`
            );
            return res.status(403).json({
              error: 'BIOMETRIC_VERIFICATION_REQUIRED',
              message:
                proofCheck.reason ||
                'Biometric face verification is required. Please confirm & verify your photo in the Image Modal.',
            });
          }
        }
      }

      // Configure client credentials
      fal.config({ credentials: falKey });

      // Strictly normalize resolution and route to the dedicated hybrid HeyGen model:
      // - 768p         -> heygen/heygen-video/reference-to-video (max 15s, 1–4 photos, optional reference video)
      // - 1080p / 2k   -> heygen/avatar-6/turbo/image-to-video (long audio 1–180s, 1 front photo, motion_prompt)
      const rawResolution = String(resolution || '768p').trim().toLowerCase();
      let cleanResolution: '768p' | '1080p' | '2k' = '768p';
      if (rawResolution === '1080p' || rawResolution === '1080') {
        cleanResolution = '1080p';
      } else if (rawResolution === '2k') {
        cleanResolution = '2k';
      } else {
        cleanResolution = '768p';
      }

      const isTurboTier = cleanResolution === '1080p' || cleanResolution === '2k';
      const activeModel = isTurboTier
        ? 'heygen/avatar-6/turbo/image-to-video'
        : 'heygen/heygen-video/reference-to-video';

      // Normalize duration: 768p Standard = 5..15s; 1080p/2K Avatar 6 Turbo = 1..180s (audio-driven)
      let cleanDuration = isTurboTier
        ? Math.max(1, Math.min(180, Math.round(Number(duration) || 12)))
        : Math.max(5, Math.min(15, Math.round(Number(duration) || 5)));

      const ensureWorkDir = (): string => {
        if (!workDir) {
          workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'playvear-vid-'));
        }
        return workDir;
      };

      const extFromMime = (mime: string, fallbackExt: string): string => {
        const m = (mime || '').toLowerCase();
        if (m.includes('wav')) return '.wav';
        if (m.includes('mpeg') || m.includes('mp3')) return '.mp3';
        if (m.includes('ogg')) return '.ogg';
        if (m.includes('webm')) return '.webm';
        if (m.includes('mp4') || m.includes('m4a')) return fallbackExt === '.mp4' ? '.mp4' : '.m4a';
        return fallbackExt;
      };

      const materializeMediaToTemp = async (
        mediaUrl: string,
        baseName: string,
        defaultExt: string
      ): Promise<string | null> => {
        if (!mediaUrl || typeof mediaUrl !== 'string') return null;
        const dir = ensureWorkDir();
        try {
          if (mediaUrl.startsWith('data:')) {
            const mimeMatch = mediaUrl.match(/^data:([^;]+);base64,/);
            const mime = mimeMatch ? mimeMatch[1] : '';
            const ext = extFromMime(mime, defaultExt);
            const base64Body = mediaUrl.replace(/^data:[^;]+;base64,/, '');
            const outPath = path.join(dir, `${baseName}${ext}`);
            fs.writeFileSync(outPath, Buffer.from(base64Body, 'base64'));
            return outPath;
          }
          if (
            mediaUrl.startsWith('/src/') ||
            mediaUrl.startsWith('src/') ||
            mediaUrl.startsWith('/public/') ||
            mediaUrl.startsWith('public/')
          ) {
            const cleanPath = mediaUrl.replace(/^\//, '');
            const absPath = path.resolve(process.cwd(), cleanPath);
            if (fs.existsSync(absPath)) {
              const ext = path.extname(absPath) || defaultExt;
              const outPath = path.join(dir, `${baseName}${ext}`);
              fs.copyFileSync(absPath, outPath);
              return outPath;
            }
          }
          if (mediaUrl.startsWith('http://') || mediaUrl.startsWith('https://')) {
            const resp = await fetch(mediaUrl);
            if (!resp.ok) return null;
            const contentType = resp.headers.get('content-type') || '';
            let ext = extFromMime(contentType, '');
            if (!ext) {
              try {
                ext = path.extname(new URL(mediaUrl).pathname) || defaultExt;
              } catch {
                ext = defaultExt;
              }
            }
            const arrBuf = await resp.arrayBuffer();
            const outPath = path.join(dir, `${baseName}${ext}`);
            fs.writeFileSync(outPath, Buffer.from(arrBuf));
            return outPath;
          }
        } catch (err) {
          console.warn(`[materializeMediaToTemp] Failed for ${baseName}:`, err);
        }
        return null;
      };

      const probeMediaDurationSec = async (
        filePath: string,
        streamSelector?: 'v:0' | 'a:0'
      ): Promise<number> => {
        try {
          if (streamSelector) {
            const { stdout } = await execFileAsync('ffprobe', [
              '-v', 'error',
              '-select_streams', streamSelector,
              '-show_entries', 'stream=duration',
              '-of', 'default=noprint_wrappers=1:nokey=1',
              filePath,
            ]);
            const parsed = parseFloat(stdout.trim());
            if (Number.isFinite(parsed) && parsed > 0) return parsed;
          }
          const { stdout } = await execFileAsync('ffprobe', [
            '-v', 'error',
            '-show_entries', 'format=duration',
            '-of', 'default=noprint_wrappers=1:nokey=1',
            filePath,
          ]);
          const parsed = parseFloat(stdout.trim());
          return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
        } catch {
          return 0;
        }
      };

      // Helper to resolve local files or data URIs to fal.storage URL
      const resolveMediaUrl = async (url: string, defaultMime = 'image/jpeg'): Promise<string> => {
        if (!url) return url;
        if (url.startsWith('http://') || url.startsWith('https://')) return url;
        try {
          if (url.startsWith('/src/') || url.startsWith('src/') || url.startsWith('/public/') || url.startsWith('public/')) {
            const cleanPath = url.replace(/^\//, '');
            const absPath = path.resolve(process.cwd(), cleanPath);
            if (fs.existsSync(absPath)) {
              const buffer = fs.readFileSync(absPath);
              const ext = path.extname(absPath).toLowerCase();
              const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.wav' ? 'audio/wav' : ext === '.mp3' ? 'audio/mp3' : 'image/jpeg';
              const blob = new Blob([new Uint8Array(buffer)], { type: mime });
              const storageUrl = await fal.storage.upload(blob);
              console.log(`Uploaded local asset ${url} -> ${storageUrl}`);
              return storageUrl;
            }
          }
          if (url.startsWith('data:')) {
            const mimeMatch = url.match(/^data:([^;]+);base64,/);
            const mime = mimeMatch ? mimeMatch[1] : defaultMime;
            const base64Content = url.replace(/^data:[^;]+;base64,/, '');
            const buffer = Buffer.from(base64Content, 'base64');
            const blob = new Blob([new Uint8Array(buffer)], { type: mime });
            const storageUrl = await fal.storage.upload(blob);
            console.log(`Uploaded data URI to fal.storage (${mime}) -> ${storageUrl}`);
            return storageUrl;
          }
        } catch (err) {
          console.warn('Failed to upload media to fal.storage, using original:', err);
        }
        return url;
      };

      // Resolve audio URL first so Avatar 6 Turbo can validate required audio immediately
      let resolvedAudioUrl = audioUrl ? await resolveMediaUrl(audioUrl, 'audio/wav') : null;
      if (isTurboTier && !resolvedAudioUrl) {
        return res.status(400).json({
          error: 'AUDIO_REQUIRED',
          message: 'Audio track is required for 1080p / 2K video generation.',
        });
      }

      // For 768p Standard with custom audio:
      // 1) Measure exact audio duration via ffprobe so `cleanDuration` never cuts off or leaves extra un-padded seconds
      // 2) Silence-pad reference audio to exact `cleanDuration` so reference-to-video never loops/stutters to fill time
      let originalAudioPath: string | null = null;
      let exactAudioSec = 0;
      if (!isTurboTier && audioUrl) {
        const audioTempExt =
          /^data:audio\/mpeg/i.test(audioUrl) || /\.mp3(\?|$)/i.test(audioUrl) ? '.mp3' : '.wav';
        originalAudioPath = await materializeMediaToTemp(audioUrl, 'original_audio', audioTempExt);
        if (originalAudioPath) {
          exactAudioSec = await probeMediaDurationSec(originalAudioPath, 'a:0');
          if (exactAudioSec > 0) {
            const probedCleanDur = Math.max(
              5,
              Math.min(15, Math.ceil(Math.max(0.1, exactAudioSec - 0.05)))
            );
            if (probedCleanDur !== cleanDuration) {
              console.log(
                `[768p Audio Prep] Adjusted duration from ${cleanDuration}s to ${probedCleanDur}s based on exact audio length (${exactAudioSec.toFixed(2)}s)`
              );
              cleanDuration = probedCleanDur;
            }

            try {
              const dir = ensureWorkDir();
              const paddedRefPath = path.join(dir, 'padded_ref_audio.wav');
              const padArgs = ['-y', '-nostats', '-loglevel', 'error', '-i', originalAudioPath];
              if (exactAudioSec > cleanDuration + 0.05) {
                const fadeStart = Math.max(0, cleanDuration - 0.06).toFixed(3);
                padArgs.push(
                  '-af', `afade=t=out:st=${fadeStart}:d=0.06`,
                  '-t', String(cleanDuration)
                );
              } else {
                padArgs.push(
                  '-af', `apad=whole_dur=${cleanDuration}`,
                  '-t', String(cleanDuration)
                );
              }
              padArgs.push('-ac', '1', '-ar', '44100', '-c:a', 'pcm_s16le', paddedRefPath);
              await execFileAsync('ffmpeg', padArgs, { timeout: 30000 });
              if (fs.existsSync(paddedRefPath) && fs.statSync(paddedRefPath).size > 1024) {
                const paddedBuf = fs.readFileSync(paddedRefPath);
                const paddedBlob = new Blob([new Uint8Array(paddedBuf)], { type: 'audio/wav' });
                resolvedAudioUrl = await fal.storage.upload(paddedBlob);
                console.log(
                  `[768p Audio Prep] Uploaded silence-aligned ${cleanDuration}s reference audio (speech=${exactAudioSec.toFixed(2)}s)`
                );
              }
            } catch (padErr) {
              console.warn('[768p Audio Prep] Reference audio padding skipped:', padErr);
            }
          }
        }
      }

      console.log(
        `Starting hybrid video generation -> model: ${activeModel}, res: ${cleanResolution}, duration: ${cleanDuration}s`
      );

      // Enforce image count cap: Avatar 6 Turbo strictly uses 1 main Front photo; 768p respects multi-scene cap
      const getMaxScenesForDuration = (durSec: number): number => {
        const sec = Math.max(1, Math.round(durSec));
        if (sec <= 7) return 1;
        if (sec <= 11) return 2;
        if (sec <= 13) return 3;
        return 4;
      };
      const maxAllowedImages = isTurboTier
        ? 1
        : sceneMode === 'multi_scene'
        ? getMaxScenesForDuration(cleanDuration)
        : 1;

      const rawUserProvidedList =
        Array.isArray(imageUrls) && imageUrls.length > 0
          ? imageUrls.filter((u: any) => typeof u === 'string' && u.trim().length > 0)
          : imageUrl
          ? [imageUrl]
          : [];
      const userProvidedList = rawUserProvidedList.slice(0, maxAllowedImages);

      const resolvedReferenceImages = await Promise.all(
        userProvidedList.map((img: string) => resolveMediaUrl(img, 'image/jpeg'))
      );
      const resolvedImageUrl = resolvedReferenceImages[0];

      let inputPayload: Record<string, any>;

      if (isTurboTier) {
        // ============================================================
        // HEYGEN AVATAR 6 TURBO (1080p / 2K): image-to-video
        // Inputs: image_url, audio_url, resolution ('1080p'|'2k'), motion_prompt (<= 1200 chars)
        // ============================================================
        const basicTurboMotion =
          'Natural presenter speaking smoothly directly into the camera matching the voiceover cadence and audio emotion, using expressive hand gestures and natural body movement with crisp lip-sync. CAMERA INSTRUCTIONS: Static locked camera shot, zero zoom-in, zero zoom-out, fixed camera framing with no camera movement throughout.';
        const rawMotion =
          isCustomPrompt && prompt && prompt.trim().length > 0
            ? `${prompt.trim()} Speak smoothly with zero stuttering, stammering, or repeated words. CAMERA INSTRUCTIONS: Static locked camera shot, zero zoom-in, zero zoom-out, fixed framing.`
            : `${basicTurboMotion} Speak smoothly with zero stuttering, stammering, or repeated words.`;

        const motionPrompt = rawMotion.slice(0, 1180);

        const cleanAspectRatio = aspectRatio && aspectRatio !== 'auto' ? aspectRatio : 'auto';
        inputPayload = {
          image_url: resolvedImageUrl,
          audio_url: resolvedAudioUrl,
          resolution: cleanResolution,
          motion_prompt: motionPrompt,
          aspect_ratio: cleanAspectRatio,
        };
      } else {
        // ============================================================
        // HEYGEN STANDARD (768p ONLY): reference-to-video
        // Supports 1–4 Multi-Scene photos, 5–15s duration, optional reference video
        // ============================================================
        const MAX_REF_VIDEO_BYTES = 15 * 1024 * 1024;
        if (videoUrl && typeof videoUrl === 'string') {
          if (videoUrl.startsWith('data:')) {
            const base64Body = videoUrl.replace(/^data:[^;]+;base64,/, '');
            const approxBytes = Math.floor((base64Body.length * 3) / 4);
            if (approxBytes > MAX_REF_VIDEO_BYTES) {
              return res.status(413).json({
                error: 'VIDEO_TOO_LARGE',
                message: 'Reference video size limit is 15 MB max.',
              });
            }
          } else if (videoUrl.startsWith('http://') || videoUrl.startsWith('https://')) {
            try {
              const headRes = await fetch(videoUrl, { method: 'HEAD' });
              const contentLength = Number(headRes.headers.get('content-length') || 0);
              if (contentLength > MAX_REF_VIDEO_BYTES) {
                return res.status(413).json({
                  error: 'VIDEO_TOO_LARGE',
                  message: 'Reference video size limit is 15 MB max.',
                });
              }
            } catch {
              // Non-blocking if remote server disallows HEAD
            }
          }
        }

        let resolvedVideoUrl = videoUrl ? await resolveMediaUrl(videoUrl, 'video/mp4') : null;
        // Strip audio track from Reference Video when custom audio is provided so Video 1's speech/noise cannot conflict with Audio 1
        if (resolvedVideoUrl && resolvedAudioUrl) {
          try {
            const refVidPath = await materializeMediaToTemp(resolvedVideoUrl, 'ref_video', '.mp4');
            if (refVidPath) {
              const mutedRefVidPath = path.join(ensureWorkDir(), 'ref_video_muted.mp4');
              await execFileAsync(
                'ffmpeg',
                ['-y', '-nostats', '-loglevel', 'error', '-i', refVidPath, '-an', '-c:v', 'copy', mutedRefVidPath],
                { timeout: 30000 }
              );
              if (fs.existsSync(mutedRefVidPath) && fs.statSync(mutedRefVidPath).size > 1024) {
                const mutedBuf = fs.readFileSync(mutedRefVidPath);
                const mutedBlob = new Blob([new Uint8Array(mutedBuf)], { type: 'video/mp4' });
                resolvedVideoUrl = await fal.storage.upload(mutedBlob);
                console.log('[768p Audio Prep] Stripped audio from optional reference video to prevent speech interference.');
              }
            }
          } catch (stripErr) {
            console.warn('[768p Audio Prep] Reference video audio-strip skipped:', stripErr);
          }
        }

        const changeKeywords = [
          'change clothes', 'change dress', 'change outfit', 'change background',
          'different clothes', 'different background', 'replace background', 'swap background',
          'change shirt', 'change suit', 'alter background', 'new background',
          'পোশাক পরিবর্তন', 'পোশাক বদল', 'ব্যাকগ্রাউন্ড পরিবর্তন', 'ব্যাকগ্রাউন্ড বদল',
          'চেঞ্জ', 'বদল', 'পরিবর্তন'
        ];
        const promptLower = (prompt || '').toLowerCase();
        const isExplicitChangeRequested = changeKeywords.some((kw) => promptLower.includes(kw));

        const numImages = resolvedReferenceImages.length;
        const isMultiSceneMode = sceneMode === 'multi_scene' && numImages > 1;
        const sceneListLabel = Array.from({ length: numImages }, (_, idx) => `Image ${idx + 1}`).join(', ');
        const avgSceneDuration = (cleanDuration / Math.max(1, numImages)).toFixed(1);
        let effectivePrompt = '';

        if (isMultiSceneMode && resolvedAudioUrl && resolvedVideoUrl) {
          effectivePrompt = `Generate a dynamic ${cleanDuration}-second multi-scene talking avatar video that progresses smoothly in sequence across all ${numImages} reference scenes (${sceneListLabel}), giving each scene balanced screen time (~${avgSceneDuration}s per scene). Each scene must faithfully match its corresponding reference photo's environment, framing, outfit, and lighting while keeping facial identity consistent. CAMERA INSTRUCTIONS: Static locked camera shot, zero zoom-in, zero zoom-out, fixed framing across all cuts. The presenter speaks continuously across all scenes using Audio 1 with seamless cuts timed naturally. CRITICAL: Zero stuttering, zero stammering, zero word repetition.`;
        } else if (isMultiSceneMode && resolvedAudioUrl) {
          effectivePrompt = `Generate a dynamic ${cleanDuration}-second multi-scene talking avatar video progressing in sequence across all ${numImages} reference scenes (${sceneListLabel}), giving each scene balanced screen time (~${avgSceneDuration}s per scene). Match corresponding photo settings, framing, outfit, and lighting while keeping facial identity consistent. Animate the presenter with expressive hand gestures and natural body movement. CAMERA INSTRUCTIONS: Static locked camera shot, zero zoom-in, zero zoom-out, fixed framing with no camera zoom or panning. The presenter speaks continuously throughout all scenes using Audio 1. CRITICAL: Zero stuttering, zero stammering, zero word repetition.`;
        } else if (isMultiSceneMode && resolvedVideoUrl) {
          effectivePrompt = `Generate a dynamic ${cleanDuration}-second multi-scene talking presenter video progressing in sequence across all ${numImages} reference scenes (${sceneListLabel}), giving each scene balanced pacing (~${avgSceneDuration}s per scene). Match photo backgrounds, framing, and lighting. CAMERA INSTRUCTIONS: Static locked camera shot, zero zoom-in, zero zoom-out, fixed framing. CRITICAL: Zero stuttering, zero stammering, zero word repetition.`;
        } else if (isMultiSceneMode) {
          effectivePrompt = `Generate a dynamic ${cleanDuration}-second multi-scene talking presenter video transitioning in order across all ${numImages} reference scenes (${sceneListLabel}), giving each scene balanced pacing (~${avgSceneDuration}s per scene). Preserve reference photo settings, framing, outfit, and lighting with consistent facial features, expressive hand gestures, and clean lip articulation. CAMERA INSTRUCTIONS: Static locked camera shot, zero zoom-in, zero zoom-out, fixed framing. CRITICAL: Zero stuttering, zero stammering, zero word repetition.`;
        } else if (resolvedAudioUrl && resolvedVideoUrl) {
          effectivePrompt = 'The output video MUST feature the presenter from Image 1. Transfer physical body gestures, hand motion, and natural motion from Video 1 onto the presenter from Image 1 without using the face or identity from Video 1. The presenter speaks exclusively using Audio 1. Keep facial identity, outfit, and environment consistent with Image 1. CAMERA INSTRUCTIONS: Static locked camera shot, zero zoom-in, zero zoom-out, fixed framing with absolutely no camera movement or zooming. CRITICAL: Zero stuttering, zero stammering, zero word repetition.';
        } else if (resolvedAudioUrl) {
          effectivePrompt = 'The presenter from Image 1 speaks directly to the camera using the exact voice, words, and speech track provided in Audio 1. Keep facial identity, hair, outfit, and environment consistent with Image 1. Animate the presenter dynamically with expressive hand gestures and natural body language matching the audio emotion and cadence. CAMERA INSTRUCTIONS: Static locked camera shot, zero zoom-in, zero zoom-out, fixed framing, absolutely no camera zooming or panning throughout the video. CRITICAL: Zero stuttering, zero stammering, zero word repetition.';
        } else if (resolvedVideoUrl) {
          effectivePrompt = 'The output video MUST feature the presenter from Image 1. Transfer physical body gestures and motion from Video 1 onto Image 1 without using the face or identity from Video 1. Keep facial identity, outfit, and environment consistent with Image 1. CAMERA INSTRUCTIONS: Static locked camera shot, zero zoom-in, zero zoom-out, fixed framing. CRITICAL: Zero stuttering, zero stammering, zero word repetition.';
        } else {
          effectivePrompt = 'Animate the presenter from Image 1 speaking directly toward the camera with expressive hand gestures, natural body movement, and clean lip articulation. CAMERA INSTRUCTIONS: Static locked camera shot, zero zoom-in, zero zoom-out, fixed framing with absolutely no camera movement, zooming, or panning. Keep facial identity, hair, outfit, and setting consistent with Image 1. CRITICAL: Zero stuttering, zero stammering, zero word repetition.';
        }

        if (resolvedAudioUrl) {
          effectivePrompt +=
            ' CRITICAL AUDIO SYNCHRONIZATION: Speak smoothly and clearly following Audio 1 word-for-word with flawless lip-sync, natural pacing, zero stuttering, zero stammering, and zero repeated words, syllables, or sounds.';
        }

        // Append user's custom prompt if they typed custom scene direction or explicit visual change
        if (prompt && prompt.trim().length > 0 && (isExplicitChangeRequested || isCustomPrompt)) {
          effectivePrompt += ` Additional visual direction: ${prompt.trim()}`;
        }

        const cleanAspectRatio = aspectRatio && aspectRatio !== 'auto' ? aspectRatio : '9:16';
        inputPayload = {
          prompt: effectivePrompt,
          reference_image_urls: resolvedReferenceImages,
          duration: cleanDuration,
          resolution: '768p',
          aspect_ratio: cleanAspectRatio,
        };
        if (resolvedAudioUrl) {
          inputPayload.reference_audio_urls = [resolvedAudioUrl];
        }
        if (resolvedVideoUrl) {
          inputPayload.reference_video_urls = [resolvedVideoUrl];
        }
      }

      console.log('Sending payload to Fal.ai model:', activeModel, JSON.stringify(inputPayload, null, 2));

      // Subscribe to generation
      let result: any;
      try {
        result = await fal.subscribe(activeModel, {
          input: inputPayload,
          logs: true,
          onQueueUpdate: (update: any) => {
            if (update.status === 'IN_PROGRESS') {
              console.log(`Model progress: ${update.status} - Logs:`, update.logs?.slice(-1));
            }
          },
        });
      } catch (subscribeErr: any) {
        console.error('Fal.ai subscribe error:', subscribeErr);
        throw subscribeErr;
      }

      console.log('Video generation finished successfully:', result.data);

      const videoUrlResult =
        (result.data as any)?.video?.url ||
        (result.data as any)?.url ||
        (result.data as any)?.video_url ||
        null;

      if (!videoUrlResult) {
        return res.status(500).json({
          error: 'GENERATION_FAILED',
          message: 'Video generation completed without a valid output video URL.',
        });
      }

      res.json({
        success: true,
        videoUrl: videoUrlResult,
        data: result.data,
        requestId: result.requestId,
        modelUsed: `playvear-video-${cleanResolution}`,
        duration: cleanDuration,
        resolution: cleanResolution === '2k' ? '2K' : cleanResolution,
      });
    } catch (error: any) {
      console.error('Fal.ai Generation Error:', error);
      const detailMsg = error.body?.detail
        ? Array.isArray(error.body.detail)
          ? error.body.detail.map((d: any) => `${d.loc?.join('.')}: ${d.msg}`).join(', ')
          : JSON.stringify(error.body.detail)
        : error.message || 'An error occurred during video generation.';
      res.status(500).json({
        error: 'GENERATION_FAILED',
        message: detailMsg,
        details: error.body || error,
      });
    } finally {
      if (workDir) {
        try {
          fs.rmSync(workDir, { recursive: true, force: true });
        } catch {}
      }
    }
  });

  // ==========================================
  // PLAYVEAR LABS: CHARACTER REPLACE (FAL.AI)
  // ==========================================

  // In-memory runtime key cache & job storage for Character Replace
  let runtimeFalKey = process.env.CLEAN_BEFORE_KEY || process.env.FAL_KEY || process.env.FAL_API_KEY || '';
  const falJobsStore = new Map<string, any>();

  function getActiveFalKey(): string {
    return (
      runtimeFalKey ||
      process.env.CLEAN_BEFORE_KEY ||
      process.env.FAL_KEY ||
      process.env.FAL_API_KEY ||
      getFalKey() ||
      ''
    ).trim();
  }

  function syncFalConfig() {
    const key = getActiveFalKey();
    if (key && key.trim().length > 5) {
      fal.config({
        credentials: key.trim(),
      });
    }
  }

  // Initial sync
  syncFalConfig();

  // 1. Get Fal.ai API Configuration Status
  app.get('/api/fal/config', (_req, res) => {
    const activeKey = getActiveFalKey();
    const isConfigured = Boolean(activeKey && activeKey.trim().length > 5);

    res.json({
      isConfigured,
      maskedKey: isConfigured ? `${activeKey.slice(0, 4)}••••••••${activeKey.slice(-4)}` : null,
      defaultEndpoint: 'kling/v4/video-to-video/edit',
      availablePipelines: [
        {
          id: 'kling/v4/video-to-video/edit',
          name: 'Kling 4.0 Video-to-Video Edit (Exact Match)',
          description: 'Kling 4.0 edits an input video using text instructions (@Video1) and image references (@Image1).'
        },
        {
          id: 'fal-ai/kling-video/v3/standard/motion-control',
          name: 'Kling Motion Control Video-to-Video',
          description: 'Transfers actor choreography, dance motion, and camera angles from song video onto the new character.'
        },
        {
          id: 'ai-face-swap/faceswapvideo',
          name: 'AI Video Face Swap Pro',
          description: 'Frame-by-frame facial identity replacement keeping actor body, song lyrics & lighting 100% intact.'
        },
        {
          id: 'kling/v4/image-to-video',
          name: 'Kling 4.0 Image to Video (Master 1080p)',
          description: 'Animates starting/ending frames into full 1080p video sequence.'
        }
      ]
    });
  });

  // 2. Set/Update Session API Key (Admin-only)
  app.post('/api/fal/config', async (req, res) => {
    if (!(await requireAdmin(req, res))) return;
    const { falKey } = req.body;
    if (typeof falKey === 'string' && falKey.trim().length > 5) {
      runtimeFalKey = falKey.trim();
      syncFalConfig();
      res.json({ success: true, message: 'Fal.ai API key updated for current session.' });
    } else {
      res.status(400).json({ success: false, error: 'Invalid API key provided.' });
    }
  });

  // 2.5 Quick test endpoint (Admin-only)
  app.post('/api/fal/test-subscribe', async (req, res) => {
    if (!(await requireAdmin(req, res))) return;
    try {
      const { endpoint = 'fal-ai/flux/dev', prompt = 'a red fox in the snow' } = req.body;
      const activeKey = getActiveFalKey();
      if (!activeKey) {
        return res.status(401).json({ error: 'FAL_KEY is not configured yet.' });
      }
      syncFalConfig();

      const result: any = await fal.subscribe(endpoint, {
        input: { prompt }
      });

      const imageUrl = result.data?.images?.[0]?.url || result.images?.[0]?.url;
      res.json({ success: true, imageUrl, result });
    } catch (error: any) {
      console.error('Fal test-subscribe error:', error);
      res.status(500).json({ error: error.message || 'Fal subscribe failed' });
    }
  });

  function signFalWebhookToken(jobId: string): string {
    return crypto
      .createHmac('sha256', BIOMETRIC_TOKEN_SECRET)
      .update(`fal-webhook:${jobId}`)
      .digest('hex');
  }

  function verifyFalWebhookToken(jobId: string, providedToken: string): boolean {
    if (!jobId || !providedToken || typeof providedToken !== 'string') return false;
    const expected = signFalWebhookToken(jobId);
    const a = Buffer.from(providedToken, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  // 2.6 Fal.ai Asynchronous Webhook Receiver (Authenticated via per-job HMAC token)
  app.post('/api/fal/webhook', (req, res) => {
    try {
      const qJobId = typeof req.query.jobId === 'string' ? req.query.jobId : '';
      const qToken = typeof req.query.token === 'string' ? req.query.token : '';
      if (!verifyFalWebhookToken(qJobId, qToken)) {
        return res.status(401).json({ error: 'Unauthorized webhook request' });
      }

      const payload = req.body;
      console.log('[PlayVear Labs] Verified Webhook received from Fal.ai:', payload?.request_id, payload?.status);
      const requestId = payload?.request_id;
      const jobRecord = falJobsStore.get(qJobId);
      if (jobRecord && requestId && jobRecord.realFalRequestId === requestId) {
        if (payload.status === 'OK' || payload.status === 'COMPLETED') {
          const outUrl =
            payload.payload?.video?.url ||
            payload.payload?.output?.url ||
            payload.payload?.output_video?.url;
          const safeOutUrl = typeof outUrl === 'string' ? assertSafePublicHttpsUrl(outUrl) : null;
          if (safeOutUrl) {
            jobRecord.status = 'COMPLETED';
            jobRecord.progress = 100;
            jobRecord.resultVideoUrl = safeOutUrl.toString();
            jobRecord.currentStep = 'Render complete via Webhook!';
          } else {
            jobRecord.status = 'FAILED';
            jobRecord.error = 'Webhook completed without a valid public HTTPS output video URL';
          }
        } else if (
          payload.status === 'ERROR' ||
          payload.status === 'FAILED' ||
          payload.status === 'CANCELLED'
        ) {
          jobRecord.status = 'FAILED';
          jobRecord.error = payload.error || 'Webhook reported failure';
        }
      }
      res.sendStatus(200);
    } catch (err: any) {
      console.error('Error handling webhook:', err);
      res.sendStatus(200);
    }
  });

  // Helper: Upload base64 data or local files to Fal Storage
  async function uploadToFalStorage(dataUrl: string, defaultName: string = 'file.jpg'): Promise<string> {
    if (!dataUrl) return dataUrl;
    if (dataUrl.startsWith('https://v3b.fal.media/') || (dataUrl.startsWith('https://') && !dataUrl.includes('localhost'))) {
      return dataUrl;
    }

    if (dataUrl.startsWith('data:')) {
      try {
        const base64Part = dataUrl.split(',')[1];
        const mimeType = dataUrl.split(';')[0].split(':')[1] || 'image/jpeg';
        const buffer = Buffer.from(base64Part, 'base64');
        const file = new File([new Uint8Array(buffer)], defaultName, { type: mimeType });
        const falUrl = await fal.storage.upload(file);
        console.log(`[PlayVear Labs] Uploaded base64 ${defaultName} to Fal Storage:`, falUrl);
        return falUrl;
      } catch (err) {
        console.warn(`Failed to upload ${defaultName} to Fal storage:`, err);
        return dataUrl;
      }
    }

    // If it's a local file path
    try {
      const cleanPath = dataUrl.replace(/^\/@fs/, '').split('?')[0];
      if (cleanPath.startsWith('/')) {
        const possiblePaths = [
          path.join(process.cwd(), cleanPath),
          path.join(process.cwd(), 'public', cleanPath),
          path.join(process.cwd(), 'src', cleanPath.replace(/^\/src\//, ''))
        ];
        for (const p of possiblePaths) {
          if (fs.existsSync(p) && fs.statSync(p).isFile()) {
            const buffer = fs.readFileSync(p);
            const mime = p.endsWith('.png') ? 'image/png' : p.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
            const file = new File([new Uint8Array(buffer)], defaultName, { type: mime });
            const url = await fal.storage.upload(file);
            console.log(`[PlayVear Labs] Uploaded local asset ${p} to Fal storage:`, url);
            return url;
          }
        }
      }
    } catch (e) {
      console.warn(`Failed to resolve and upload local path ${dataUrl} to Fal storage:`, e);
    }

    return dataUrl;
  }

  // 2.7 Direct Fal Storage Upload API
  app.post('/api/fal/storage/upload', async (req, res) => {
    if (!(await requireSignedInUser(req, res))) return;
    try {
      const { dataUrl, fileName = 'upload.mp4', fileType = 'video/mp4' } = req.body;
      const activeKey = getActiveFalKey();
      if (!activeKey) {
        return res.status(401).json({ error: 'FAL_KEY is not configured.' });
      }
      syncFalConfig();

      if (!dataUrl) {
        return res.status(400).json({ error: 'Missing dataUrl payload.' });
      }

      let buffer: Buffer;
      let mime = fileType;

      if (dataUrl.startsWith('data:')) {
        const parts = dataUrl.split(',');
        mime = parts[0].split(';')[0].split(':')[1] || fileType;
        buffer = Buffer.from(parts[1], 'base64');
      } else {
        buffer = Buffer.from(dataUrl, 'base64');
      }

      const safeFileName = path.basename(String(fileName)).replace(/[^a-zA-Z0-9._-]/g, '_') || 'upload.mp4';
      const file = new File([new Uint8Array(buffer)], safeFileName, { type: mime });
      const url = await fal.storage.upload(file);
      console.log(`[PlayVear Labs] Successfully uploaded ${safeFileName} to Fal Storage:`, url);
      res.json({ success: true, url, fileName: safeFileName });
    } catch (err: any) {
      console.error('Fal storage upload error:', err);
      res.status(500).json({ error: err.message || 'Fal storage upload failed.' });
    }
  });

  // 2.8 Direct Fal Storage Binary Upload API
  app.post(
    '/api/fal/storage/upload-binary',
    express.raw({ type: '*/*', limit: '250mb' }),
    async (req, res) => {
      if (!(await requireSignedInUser(req, res))) return;
      try {
        const activeKey = getActiveFalKey();
        if (!activeKey) {
          return res.status(401).json({ error: 'FAL_KEY is not configured in settings.' });
        }
        syncFalConfig();

        const rawFileName = (req.query.fileName as string) || `upload_${Date.now()}.mp4`;
        const fileName = path.basename(rawFileName).replace(/[^a-zA-Z0-9._-]/g, '_') || `upload_${Date.now()}.mp4`;
        const mimeType = (req.query.contentType as string) || (req.headers['content-type'] as string) || 'video/mp4';

        let buffer: Buffer;
        if (Buffer.isBuffer(req.body)) {
          buffer = req.body;
        } else if (typeof req.body === 'string') {
          buffer = Buffer.from(req.body);
        } else if (req.body && typeof req.body === 'object') {
          buffer = Buffer.from(JSON.stringify(req.body));
        } else {
          return res.status(400).json({ error: 'Payload is not a valid binary buffer.' });
        }

        if (!buffer || buffer.length === 0) {
          return res.status(400).json({ error: 'Empty binary payload.' });
        }

        const file = new File([new Uint8Array(buffer)], fileName, { type: mimeType });
        const url = await fal.storage.upload(file);
        console.log(`[PlayVear Labs] Successfully uploaded binary ${fileName} (${buffer.length} bytes) to Fal Storage:`, url);
        res.json({ success: true, url, fileName });
      } catch (err: any) {
        console.error('Fal storage binary upload error:', err);
        res.status(500).json({ error: err.message || 'Fal storage binary upload failed.' });
      }
    }
  );

  // 2.9 Chunked Fal Storage Upload API
  const CHUNK_TEMP_DIR = path.join('/tmp', 'fal_upload_chunks');
  if (!fs.existsSync(CHUNK_TEMP_DIR)) {
    fs.mkdirSync(CHUNK_TEMP_DIR, { recursive: true });
  }

  app.post(
    '/api/fal/storage/chunk',
    express.raw({ type: '*/*', limit: '15mb' }),
    async (req, res) => {
      if (!(await requireSignedInUser(req, res))) return;
      try {
        const activeKey = getActiveFalKey();
        if (!activeKey) {
          return res.status(401).json({ error: 'FAL_KEY is not configured in settings.' });
        }
        syncFalConfig();

        const uploadId = (req.query.uploadId as string) || `up_${Date.now()}`;
        const chunkIndex = parseInt((req.query.chunkIndex as string) || '0', 10);
        const totalChunks = parseInt((req.query.totalChunks as string) || '1', 10);
        const rawFileName = (req.query.fileName as string) || 'video.mp4';
        const fileName = path.basename(rawFileName).replace(/[^a-zA-Z0-9._-]/g, '_') || 'video.mp4';
        const contentType = (req.query.contentType as string) || 'video/mp4';

        let buffer: Buffer;
        if (Buffer.isBuffer(req.body)) {
          buffer = req.body;
        } else if (typeof req.body === 'string') {
          buffer = Buffer.from(req.body);
        } else if (req.body && typeof req.body === 'object') {
          buffer = Buffer.from(JSON.stringify(req.body));
        } else {
          return res.status(400).json({ error: 'Payload is not a valid binary buffer.' });
        }

        if (!buffer || buffer.length === 0) {
          return res.status(400).json({ error: 'Empty chunk payload.' });
        }

        const safeId = uploadId.replace(/[^a-zA-Z0-9_-]/g, '');
        const sessionDir = path.join(CHUNK_TEMP_DIR, safeId);
        if (!fs.existsSync(sessionDir)) {
          fs.mkdirSync(sessionDir, { recursive: true });
        }

        const chunkPath = path.join(sessionDir, `chunk_${chunkIndex}`);
        fs.writeFileSync(chunkPath, buffer);

        if (chunkIndex < totalChunks - 1) {
          return res.json({ success: true, chunkIndex, totalChunks, isComplete: false });
        }

        console.log(`[PlayVear Labs] All ${totalChunks} chunks received for ${uploadId}. Assembling...`);
        const chunkBuffers: Buffer[] = [];
        for (let i = 0; i < totalChunks; i++) {
          const p = path.join(sessionDir, `chunk_${i}`);
          if (!fs.existsSync(p)) {
            return res.status(400).json({ error: `Missing chunk ${i} during reassembly.` });
          }
          chunkBuffers.push(fs.readFileSync(p));
        }
        const fullBuffer = Buffer.concat(chunkBuffers);
        console.log(`[PlayVear Labs] Reassembled video ${fileName}: ${(fullBuffer.length / (1024 * 1024)).toFixed(2)} MB. Uploading to Fal Storage CDN...`);

        const file = new File([new Uint8Array(fullBuffer)], fileName, { type: contentType });
        const url = await fal.storage.upload(file);
        console.log(`[PlayVear Labs] Successfully uploaded assembled video to Fal Storage CDN:`, url);

        try {
          fs.rmSync(sessionDir, { recursive: true, force: true });
        } catch (cleanErr) {
          console.warn('Failed to clean up chunk dir:', cleanErr);
        }

        return res.json({ success: true, url, fileName, isComplete: true });
      } catch (err: any) {
        console.error('Fal storage chunk upload error:', err);
        res.status(500).json({ error: err.message || 'Fal storage chunk upload failed.' });
      }
    }
  );

  // ImgBB Image Upload Endpoint (Authenticated + SSRF-safe)
  app.post('/api/upload-imgbb', async (req, res) => {
    if (!(await requireSignedInUser(req, res))) return;
    try {
      const { imageBase64, imageUrl } = req.body;
      const apiKey = process.env.IMGBB_API_KEY;
      if (!apiKey || !apiKey.trim()) {
        return res.status(400).json({ error: 'IMGBB_API_KEY is not configured in secrets.' });
      }

      let base64Data = '';
      if (typeof imageBase64 === 'string' && imageBase64.includes('base64,')) {
        base64Data = imageBase64.split('base64,')[1];
      } else if (typeof imageBase64 === 'string') {
        base64Data = imageBase64;
      } else if (typeof imageUrl === 'string' && imageUrl.startsWith('https://')) {
        const safeUrl = assertSafePublicHttpsUrl(imageUrl);
        if (!safeUrl) {
          return res.status(400).json({ error: 'Invalid or unsafe image URL.' });
        }
        const fetchRes = await fetch(safeUrl.toString(), { redirect: 'error' });
        if (fetchRes.ok) {
          const ab = await fetchRes.arrayBuffer();
          base64Data = Buffer.from(ab).toString('base64');
        }
      }

      if (!base64Data) {
        return res.status(400).json({ error: 'Provide a valid base64 image or image URL.' });
      }

      const formData = new URLSearchParams();
      formData.append('key', apiKey.trim());
      formData.append('image', base64Data);

      const imgbbRes = await fetch('https://api.imgbb.com/1/upload', {
        method: 'POST',
        body: formData,
      });

      const json = await imgbbRes.json();
      if (json && json.success && json.data && json.data.url) {
        return res.json({ success: true, url: json.data.url, deleteUrl: json.data.delete_url });
      } else {
        return res.status(502).json({ error: json?.error?.message || 'ImgBB upload failed.' });
      }
    } catch (err: any) {
      console.error('ImgBB upload error:', err);
      return res.status(500).json({ error: err.message || 'ImgBB upload error.' });
    }
  });

  // 2.95 Cloudflare R2 Presigned Direct Upload & Signed Read Endpoints (up to 160 MB)
  app.post('/api/r2/presign-upload', async (req, res) => {
    const authUser = await requireSignedInUser(req, res);
    if (!authUser) return;

    if (!isR2Configured()) {
      return res.json({
        success: false,
        configured: false,
        error: 'Cloud storage is not configured.',
      });
    }

    try {
      const { fileName, contentType, fileSizeBytes, scope } = req.body || {};
      const sizeNum = Number(fileSizeBytes);
      if (!Number.isFinite(sizeNum) || sizeNum <= 0) {
        return res.status(400).json({
          success: false,
          configured: true,
          error: 'Invalid video file size.',
        });
      }
      if (sizeNum > MAX_R2_VIDEO_BYTES) {
        const sizeMB = (sizeNum / (1024 * 1024)).toFixed(1);
        return res.status(413).json({
          success: false,
          configured: true,
          errorCode: 'FILE_TOO_LARGE',
          error: `Size limit exceeded: Video file is more than 160 MB (${sizeMB} MB). Please select a video under 160 MB.`,
        });
      }

      const presigned = await createPresignedUploadUrl({
        uid: authUser.uid,
        fileName: typeof fileName === 'string' ? fileName : 'video.mp4',
        contentType: typeof contentType === 'string' ? contentType : 'video/mp4',
        fileSizeBytes: sizeNum,
        scope: (typeof scope === 'string' ? scope : 'auto-caption') as R2UploadScope,
      });

      return res.json({
        success: true,
        configured: true,
        ...presigned,
      });
    } catch (err: any) {
      console.error('[R2] presign-upload error:', err);
      return res.status(400).json({
        success: false,
        configured: true,
        error: err?.message || 'Failed to prepare cloud upload URL.',
      });
    }
  });

  app.post('/api/r2/signed-read-url', async (req, res) => {
    const authUser = await requireSignedInUser(req, res);
    if (!authUser) return;

    if (!isR2Configured()) {
      return res.status(503).json({
        success: false,
        error: 'Cloud storage is not configured.',
      });
    }

    try {
      const validKey = validateOwnedR2Key(req.body?.objectKey, authUser.uid);
      if (!validKey) {
        return res.status(403).json({
          success: false,
          error: 'Invalid or unauthorized cloud video key.',
        });
      }
      const expiresIn = Math.min(21600, Math.max(300, Number(req.body?.expiresIn) || 7200));
      const url = await createPresignedGetUrl(validKey, expiresIn);
      return res.json({
        success: true,
        objectKey: validKey,
        url,
        expiresIn,
      });
    } catch (err: any) {
      console.error('[R2] signed-read-url error:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to sign cloud read URL.',
      });
    }
  });

  // 3. Initiate Video-to-Video / Character Replacement Job
  app.post('/api/fal/character-replace', async (req, res) => {
    try {
      const access = await verifyAccessWithPolicy(req, res, '6_months');
      if (!access) return;
      const {
        videoUrl,
        r2Key,
        startImageUrl,
        characterSheetUrl,
        middleImageUrls = [],
        endImageUrl,
        prompt,
        duration,
        resolution = '720p',
        aspectRatio,
        elements,
        videoUrls = [],
        voiceIds = [],
        endpoint = 'kling/v4/video-to-video/edit',
        biometricProofToken,
        avatarCertificates,
        faceRefHash,
      } = req.body;

      // HARD SERVER-SIDE BIOMETRIC ENFORCEMENT FOR CHARACTER REPLACE:
      // Any custom (non-sample) photo — including inside elements[] — MUST either:
      //  (A) Present a valid server-signed persistent Avatar Certificate (from upload-time ImgBB verification, 0 Vision API calls), OR
      //  (B) Present a fresh, single-use biometricProofToken minted by /api/verify-face-match
      const elementImages: string[] = Array.isArray(elements)
        ? elements.flatMap((el: any) => [
            ...(typeof el?.frontal_image_url === 'string' ? [el.frontal_image_url] : []),
            ...(Array.isArray(el?.reference_image_urls) ? el.reference_image_urls : []),
          ])
        : [];
      const submittedReplaceImages = Array.from(
        new Set(
          [
            startImageUrl,
            characterSheetUrl,
            ...(Array.isArray(middleImageUrls) ? middleImageUrls : []),
            endImageUrl,
            ...elementImages,
          ].filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
        )
      );
      const customReplaceImages = submittedReplaceImages.filter(
        (u) => !isAllowlistedPresetImage(u)
      );
      if (customReplaceImages.length > 0) {
        let verifiedViaCertificates = false;

        if (Array.isArray(avatarCertificates) && avatarCertificates.length > 0) {
          const authUser = await verifyFirebaseIdTokenFromRequest(req);
          if (authUser?.uid) {
            const expectedRefHash =
              typeof faceRefHash === 'string' && /^[a-f0-9]{16}$/i.test(faceRefHash.trim())
                ? faceRefHash.trim().toLowerCase()
                : undefined;

            const allCertified = customReplaceImages.every((imgUrl) =>
              avatarCertificates.some(
                (cert: any) =>
                  cert &&
                  cert.url === imgUrl &&
                  verifyAvatarCertificate(cert.token, authUser.uid, imgUrl, expectedRefHash)
              )
            );
            if (allCertified) {
              verifiedViaCertificates = true;
              console.log(
                `[Zero-Cost Biometric Pass] /api/fal/character-replace verified ${customReplaceImages.length} avatar cert(s) for uid=${authUser.uid}`
              );
            }
          }
        }

        if (!verifiedViaCertificates) {
          const proofCheck = consumeBiometricProofToken(
            biometricProofToken,
            customReplaceImages.length
          );
          if (!proofCheck.valid) {
            console.warn(
              `[Security Block] /api/fal/character-replace rejected (${customReplaceImages.length} custom image(s)): ${proofCheck.reason}`
            );
            return res.status(403).json({
              error: 'BIOMETRIC_VERIFICATION_REQUIRED',
              message:
                proofCheck.reason ||
                'Biometric face verification is required before running Character Replace with custom photos.',
            });
          }
        }
      }

      const activeKey = getActiveFalKey();
      const jobId = `job_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      // If real FAL_KEY is available, use @fal-ai/client
      if (activeKey && activeKey.trim().length > 8) {
        syncFalConfig();

        try {
          // Upload images to Fal Storage if base64
          const primaryStart = await uploadToFalStorage(
            startImageUrl || characterSheetUrl,
            'character_image.jpg'
          );
          const primaryEnd = endImageUrl
            ? await uploadToFalStorage(endImageUrl, 'end_frame.jpg')
            : undefined;

          const uploadedMiddle: string[] = [];
          if (Array.isArray(middleImageUrls) && middleImageUrls.length > 0) {
            for (let i = 0; i < Math.min(10, middleImageUrls.length); i++) {
              const uploaded = await uploadToFalStorage(middleImageUrls[i], `middle_${i}.jpg`);
              if (uploaded) uploadedMiddle.push(uploaded);
            }
          }

          // Upload target video to Fal Storage or resolve owned R2 Signed GET URL directly for Fal.ai
          let uploadedVideo = videoUrl;
          if (typeof r2Key === 'string' && r2Key.trim()) {
            const validR2Key = validateOwnedR2Key(r2Key, access.uid);
            if (!validR2Key) {
              return res.status(403).json({
                error: 'INVALID_R2_KEY',
                message: 'Invalid or unauthorized cloud video key for Character Replace.',
              });
            }
            uploadedVideo = await createPresignedGetUrl(validR2Key, 7200);
            console.log(`[PlayVear Labs] Resolved direct R2 Signed URL for Fal Character Replace: ${validR2Key}`);
          } else if (videoUrl && videoUrl.startsWith('data:')) {
            uploadedVideo = await uploadToFalStorage(videoUrl, 'input_video.mp4');
          } else if (videoUrl && videoUrl.startsWith('/')) {
            try {
              const localFilePath = path.join(process.cwd(), 'public', videoUrl);
              if (fs.existsSync(localFilePath)) {
                const buffer = fs.readFileSync(localFilePath);
                const mime = videoUrl.endsWith('.webm') ? 'video/webm' : 'video/mp4';
                const file = new File([new Uint8Array(buffer)], path.basename(videoUrl), { type: mime });
                uploadedVideo = await fal.storage.upload(file);
                console.log('[PlayVear Labs] Successfully uploaded local sample video to Fal Storage:', uploadedVideo);
              } else {
                const host = req.headers.host || 'localhost:3000';
                const protocol = req.headers['x-forwarded-proto'] || (host.includes('localhost') ? 'http' : 'https');
                uploadedVideo = `${protocol}://${host}${videoUrl}`;
              }
            } catch (err) {
              console.warn('[PlayVear Labs] Failed to upload local video file to Fal storage:', err);
            }
          } else if (videoUrl && videoUrl.startsWith('http://') && !videoUrl.includes('localhost')) {
            uploadedVideo = videoUrl.replace('http://', 'https://');
          }

          // Strict validation: video_url MUST be a valid public HTTPS URL or Data URI (no blob: URLs allowed)
          if (!uploadedVideo || uploadedVideo.startsWith('blob:') || (!uploadedVideo.startsWith('https://') && !uploadedVideo.startsWith('data:'))) {
            return res.status(400).json({
              error: `Invalid video URL: Kling 4.0 requires a valid public HTTPS URL (hosted on Fal Storage CDN). Received: ${uploadedVideo ? uploadedVideo.substring(0, 40) : 'empty'}`
            });
          }

          let inputPayload: Record<string, any>;

          // Target: Kling 4.0 Video-to-Video Edit (kling/v4/video-to-video/edit)
          if (endpoint === 'kling/v4/video-to-video/edit') {
            const allImages = [primaryStart, ...uploadedMiddle].filter(Boolean);

            let editPrompt = (prompt || '').trim();
            if (!editPrompt || (!editPrompt.toLowerCase().includes('@video1') && !editPrompt.includes('@Video1'))) {
              const imageRefText = allImages.length > 1 ? `@Image1 to @Image${allImages.length}` : '@Image1';
              editPrompt = `In @Video1, replace the lead actor with the character from ${imageRefText}, maintaining identical dance choreography, stage lighting, and camera motion. ${editPrompt}`.trim();
            }

            // Exact casing normalization to match schema specification: @Video1, @Image1, @Element1, @Voice1
            editPrompt = editPrompt
              .replace(/@video([0-9]+)\b/gi, (_match: string, num: string) => `@Video${num}`)
              .replace(/@image([0-9]+)\b/gi, (_match: string, num: string) => `@Image${num}`)
              .replace(/@element([0-9]+)\b/gi, (_match: string, num: string) => `@Element${num}`)
              .replace(/@voice([0-9]+)\b/gi, (_match: string, num: string) => `@Voice${num}`);

            // Construct elements (KlingV4Element) strictly respecting reference_image_urls max 3 items
            let preparedElements: any = undefined;
            if (Array.isArray(elements) && elements.length > 0) {
              preparedElements = elements.map((el: any) => ({
                frontal_image_url: el.frontal_image_url,
                reference_image_urls: Array.isArray(el.reference_image_urls) ? el.reference_image_urls.slice(0, 3) : undefined,
                voice_id: el.voice_id || undefined
              }));
            } else if (primaryStart && uploadedMiddle.length > 0) {
              preparedElements = [
                {
                  frontal_image_url: primaryStart,
                  reference_image_urls: uploadedMiddle.slice(0, 3),
                  voice_id: voiceIds?.[0] || undefined
                }
              ];
            }

            const cleanEditPayload: Record<string, any> = {
              prompt: editPrompt,
              video_url: uploadedVideo,
            };

            if (allImages.length > 0) {
              cleanEditPayload.image_urls = allImages.slice(0, 4);
            }
            if (duration) {
              cleanEditPayload.duration = Math.min(30, Math.max(3, Math.round(Number(duration))));
            }
            if (resolution) {
              cleanEditPayload.resolution = resolution === '1080p' ? '1080p' : '720p';
            }
            if (aspectRatio && aspectRatio !== 'auto') {
              cleanEditPayload.aspect_ratio = aspectRatio;
            }
            if (preparedElements && preparedElements.length > 0) {
              cleanEditPayload.elements = preparedElements;
            }

            inputPayload = cleanEditPayload;
          } else if (endpoint.includes('motion-control')) {
            inputPayload = {
              video_url: uploadedVideo,
              image_url: primaryStart,
              character_orientation: 'video',
              prompt:
                prompt ||
                'Replace video character with reference image, maintaining identical choreography, dance moves, and stage lighting'
            };
          } else if (endpoint.includes('faceswapvideo') || endpoint.includes('face-swap')) {
            inputPayload = {
              video_url: uploadedVideo,
              base_image_url: primaryStart,
              swap_image_url: primaryStart,
              image_url: primaryStart
            };
          } else {
            inputPayload = {
              prompt:
                prompt ||
                'Replace lead actor with reference character, cinematic dance choreography, synchronized stage lighting, photorealistic 8k',
              start_image_url: primaryStart,
              duration: duration ? Math.min(30, Math.max(3, Math.round(Number(duration)))) : 5,
              resolution: resolution === '720p' ? '720p' : '1080p'
            };
            if (primaryEnd) inputPayload.end_image_url = primaryEnd;
            if (uploadedMiddle.length > 0) inputPayload.middle_image_urls = uploadedMiddle;
          }

          console.log(`[PlayVear Labs] Submitting to ${endpoint}:`, {
            endpoint,
            video_url: inputPayload.video_url,
            image_urls_count: inputPayload.image_urls?.length || 0,
            promptSnippet: inputPayload.prompt?.substring(0, 80)
          });

          const submitOptions: any = {
            input: inputPayload
          };

          const appUrl = process.env.APP_URL;
          if (appUrl && appUrl.startsWith('https://') && !appUrl.includes('localhost') && !appUrl.includes('.run.app')) {
            const webhookToken = signFalWebhookToken(jobId);
            submitOptions.webhookUrl = `${appUrl.replace(/\/+$/, '')}/api/fal/webhook?jobId=${encodeURIComponent(jobId)}&token=${encodeURIComponent(webhookToken)}`;
          }

          const { request_id } = await fal.queue.submit(endpoint, submitOptions);
          console.log(`[PlayVear Labs] fal.queue.submit success. Request ID:`, request_id);

          const jobRecord: any = {
            jobId,
            ownerUid: access.uid,
            realFalRequestId: request_id,
            endpoint,
            createdAt: Date.now(),
            status: 'IN_QUEUE',
            progress: 15,
            currentStep: `Queued with PlayVear AI (${request_id.slice(0, 8)})...`,
            videoUrl: uploadedVideo,
            characterSheetUrl: primaryStart
          };
          falJobsStore.set(jobId, jobRecord);

          return res.json({
            jobId,
            requestId: request_id,
            status: 'IN_QUEUE',
            isLiveCloud: true
          });
        } catch (sdkErr: any) {
          console.error('Fal.ai SDK submission error:', sdkErr);
          return res.status(502).json({
            error: 'Fal.ai SDK submission failed',
            details: sdkErr.message || String(sdkErr)
          });
        }
      }

      // Interactive Demo / Studio Simulator mode (when FAL_KEY is not yet entered)
      falJobsStore.set(jobId, {
        jobId,
        ownerUid: access.uid,
        createdAt: Date.now(),
        status: 'IN_PROGRESS',
        progress: 15,
        currentStep: 'Analyzing source video choreography & actor tracking...',
        videoUrl,
        characterSheetUrl,
        isDemo: true,
        endpoint
      });

      return res.json({
        jobId,
        status: 'IN_PROGRESS',
        isDemo: true,
        message: 'Running in Studio Preview Mode. Add FAL_KEY in Secrets for live GPU compute.'
      });
    } catch (error: any) {
      console.error('Error starting character replace job:', error);
      res.status(500).json({ error: error.message || 'Internal server error' });
    }
  });

  // 4. Poll Job Status using @fal-ai/client queue status (Authenticated & owner-verified)
  app.get('/api/fal/status/:jobId', async (req, res) => {
    const authUser = await requireSignedInUser(req, res);
    if (!authUser) return;
    const { jobId } = req.params;
    const job = falJobsStore.get(jobId);

    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }
    if (job.ownerUid && job.ownerUid !== authUser.uid && authUser.email?.toLowerCase() !== ADMIN_EMAIL) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'You do not have access to this job.' });
    }

    if (job.status === 'COMPLETED' || job.status === 'FAILED') {
      return res.json(job);
    }

    const activeKey = getActiveFalKey();

    // If real Fal.ai job with @fal-ai/client SDK
    if (job.realFalRequestId && activeKey) {
      syncFalConfig();
      try {
        const statusData: any = await fal.queue.status(job.endpoint, {
          requestId: job.realFalRequestId,
          logs: true
        });

        const upperStatus = String(statusData?.status || '').toUpperCase();
        if (upperStatus === 'FAILED' || upperStatus === 'ERROR' || upperStatus === 'CANCELLED') {
          job.status = 'FAILED';
          job.error = statusData?.error || `Fal API reported job ${upperStatus}`;
          return res.json(job);
        }

        if (upperStatus === 'COMPLETED') {
          const resultData: any = await fal.queue.result(job.endpoint, {
            requestId: job.realFalRequestId
          });

          const videoObj = resultData.data?.video || resultData.video;
          const videoOutputUrl =
            videoObj?.url ||
            resultData.data?.output?.url ||
            resultData.output?.url ||
            resultData.data?.output_video?.url;

          if (!videoOutputUrl) {
            job.status = 'FAILED';
            job.error = 'Fal API completed without returning an output video URL.';
            return res.json(job);
          }

          job.status = 'COMPLETED';
          job.progress = 100;
          job.resultVideoUrl = videoOutputUrl;

          if (videoObj && typeof videoObj === 'object') {
            job.resultFile = {
              url: videoObj.url,
              file_name: videoObj.file_name || 'output.mp4',
              file_size: videoObj.file_size || 0,
              content_type: videoObj.content_type || 'video/mp4'
            };
          }

          return res.json(job);
        }

        job.pollErrorCount = 0;
        job.status = statusData.status;
        job.progress = (statusData as any).progress
          ? Math.round((statusData as any).progress * 100)
          : 65;
        job.currentStep = `PlayVear AI Video rendering (${job.progress}%)...`;

        return res.json(job);
      } catch (e: any) {
        const httpStatus = Number(e?.status || e?.response?.status || 0);
        const detail = e?.body?.detail
          ? typeof e.body.detail === 'string'
            ? e.body.detail
            : JSON.stringify(e.body.detail)
          : e?.message || 'Fal status check failed';
        console.warn('Fal SDK status poll error:', httpStatus, detail);
        job.pollErrorCount = (job.pollErrorCount || 0) + 1;
        // Mark job FAILED immediately on definitive 4xx/422 API errors or repeated poll failures
        if ((httpStatus >= 400 && httpStatus < 500 && httpStatus !== 429) || e?.body?.detail || job.pollErrorCount >= 5) {
          job.status = 'FAILED';
          job.error = detail;
          return res.json(job);
        }
      }
    }

    // Demo simulator progression
    if (job.isDemo) {
      const elapsed = (Date.now() - job.createdAt) / 1000;
      if (elapsed < 3) {
        job.progress = 25;
        job.currentStep = 'Tracking @video1 actor movement & body orientation...';
      } else if (elapsed < 6) {
        job.progress = 60;
        job.currentStep = 'Replacing character with @image1 via PlayVear AI latent edit...';
      } else if (elapsed < 9) {
        job.progress = 88;
        job.currentStep = 'Blending 1080p stage lighting, facial identity & audio sync...';
      } else {
        job.progress = 100;
        job.status = 'COMPLETED';
        job.currentStep = 'PlayVear AI Video Edit complete!';
        job.resultVideoUrl = job.videoUrl;
      }
    }

    res.json(job);
  });

  // 4.5 Direct fal.queue.status check by Fal requestId (Authenticated)
  app.get('/api/fal/queue-status/:requestId', async (req, res) => {
    if (!(await requireSignedInUser(req, res))) return;
    const { requestId } = req.params;
    const endpoint = (req.query.endpoint as string) || 'kling/v4/video-to-video/edit';
    const activeKey = getActiveFalKey();

    if (!activeKey) {
      return res.status(401).json({ error: 'FAL_KEY is not configured' });
    }

    syncFalConfig();

    try {
      const status = await fal.queue.status(endpoint, {
        requestId,
        logs: true
      });

      let result = null;
      if (status.status === 'COMPLETED') {
        result = await fal.queue.result(endpoint, {
          requestId
        });
      }

      res.json({ success: true, status, result });
    } catch (err: any) {
      console.error('Direct queue status check failed:', err);
      res.status(500).json({ error: err.message || 'Status check failed' });
    }
  });

  // 4.6 Direct fal.queue.result fetch by Fal requestId (Authenticated)
  app.get('/api/fal/queue-result/:requestId', async (req, res) => {
    if (!(await requireSignedInUser(req, res))) return;
    const { requestId } = req.params;
    const endpoint = (req.query.endpoint as string) || 'kling/v4/video-to-video/edit';
    const activeKey = getActiveFalKey();

    if (!activeKey) {
      return res.status(401).json({ error: 'FAL_KEY is not configured' });
    }

    syncFalConfig();

    try {
      const result: any = await fal.queue.result(endpoint, {
        requestId
      });

      console.log('[PlayVear Labs] Direct fal.queue.result data:', result.data);
      console.log('[PlayVear Labs] Direct fal.queue.result requestId:', result.requestId);

      const videoUrl =
        result.data?.video?.url ||
        result.video?.url ||
        result.data?.output?.url ||
        result.output?.url;

      res.json({
        success: true,
        data: result.data,
        requestId: result.requestId,
        videoUrl
      });
    } catch (err: any) {
      console.error('Direct queue result fetch failed:', err);
      res.status(500).json({ error: err.message || 'Result fetch failed' });
    }
  });

  // 4.7 Direct In-App Video Download Proxy (SSRF-hardened HTTPS-only public fetch)
  app.get('/api/fal/download', async (req, res) => {
    try {
      const videoUrl = req.query.url as string;
      const rawDownloadName = (req.query.name as string) || `playvear_kling_video_${Date.now()}.mp4`;
      const downloadName = path.basename(rawDownloadName).replace(/[^a-zA-Z0-9._-]/g, '_') || `playvear_kling_video_${Date.now()}.mp4`;

      const safeUrl = assertSafePublicHttpsUrl(videoUrl);
      if (!safeUrl) {
        return res.status(400).json({ error: 'Valid public HTTPS video URL is required.' });
      }

      console.log(`[PlayVear Labs] Streaming direct in-app video download:`, safeUrl.toString());
      const response = await fetch(safeUrl.toString(), { redirect: 'error' });
      if (!response.ok) {
        return res.status(response.status).json({ error: 'Failed to stream video from storage CDN.' });
      }

      const contentType = response.headers.get('content-type') || 'video/mp4';
      const contentLength = response.headers.get('content-length');

      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
      if (contentLength) {
        res.setHeader('Content-Length', contentLength);
      }

      if (response.body) {
        const reader = response.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(value);
        }
        res.end();
      } else {
        const arrayBuffer = await response.arrayBuffer();
        res.send(Buffer.from(arrayBuffer));
      }
    } catch (err: any) {
      console.error('Direct download proxy error:', err);
      res.status(500).json({ error: err.message || 'Direct video download failed.' });
    }
  });

  // 404 handler for unmatched /api routes (strictly returns JSON, never falls through to Vite HTML)
  app.all('/api/*', (req, res) => {
    res.status(404).json({
      error: 'ENDPOINT_NOT_FOUND',
      message: `API endpoint ${req.method} ${req.path} not found`,
    });
  });

  // Global error handler for /api routes (guarantees JSON response for errors like PayloadTooLargeError)
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api') || req.url.startsWith('/api')) {
      console.error('API Error caught in Express handler:', err);
      const status = err.status || err.statusCode || 500;
      return res.status(status).json({
        error: err.code || err.name || 'SERVER_ERROR',
        message: err.message || 'An error occurred while processing the API request.',
      });
    }
    next(err);
  });

  // Vite development middleware
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
  });
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  server.requestTimeout = 600000;
  server.timeout = 600000;

  const shutdown = () => {
    server.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

process.on('uncaughtException', (err) => {
  console.error('[Server] Uncaught exception (recovered):', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Server] Unhandled promise rejection (recovered):', reason);
});

startServer().catch((err) => {
  console.error('Fatal error starting server:', err);
  process.exit(1);
});
