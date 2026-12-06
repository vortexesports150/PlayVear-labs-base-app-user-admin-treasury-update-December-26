import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const MAX_R2_VIDEO_MB = 160;
export const MAX_R2_VIDEO_BYTES = Math.round(160.5 * 1024 * 1024);

export type R2UploadScope =
  | 'auto-caption'
  | 'character-replace'
  | 'video-reference'
  | 'overlay'
  | 'render-payload';

const ALLOWED_SCOPES = new Set<R2UploadScope>([
  'auto-caption',
  'character-replace',
  'video-reference',
  'overlay',
  'render-payload',
]);

let cachedClient: S3Client | null = null;
let cachedSignature = '';

function getR2Env() {
  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = (process.env.R2_BUCKET_NAME || '').trim();
  const publicBaseUrl = (process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  return { accountId, accessKeyId, secretAccessKey, bucketName, publicBaseUrl };
}

export function isR2Configured(): boolean {
  const { accountId, accessKeyId, secretAccessKey, bucketName } = getR2Env();
  return Boolean(accountId && accessKeyId && secretAccessKey && bucketName);
}

function getR2Client(): { client: S3Client; bucketName: string; publicBaseUrl: string } {
  const { accountId, accessKeyId, secretAccessKey, bucketName, publicBaseUrl } = getR2Env();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName) {
    throw new Error('Cloudflare R2 credentials are not configured in server environment.');
  }

  const sig = `${accountId}:${accessKeyId}:${bucketName}`;
  if (!cachedClient || cachedSignature !== sig) {
    cachedClient = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
      // Disable automatic CRC32 checksum headers on presigned PUT URLs so browser XHR PUTs never fail CORS preflight
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
    cachedSignature = sig;
  }

  return { client: cachedClient, bucketName, publicBaseUrl };
}

export function sanitizeR2Filename(rawName?: string): string {
  const base = path.basename(String(rawName || 'video.mp4')).trim();
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  if (!cleaned) return 'video.mp4';
  if (!/\.(mp4|mov|webm|mkv|m4v|3gp|avi|mp3|wav|m4a|aac|ogg|opus|flac)$/i.test(cleaned)) {
    return `${cleaned.slice(0, 60)}.mp4`;
  }
  return cleaned.slice(-80);
}

export function normalizeVideoContentType(rawType?: string, fileName?: string): string {
  const t = String(rawType || '').split(';')[0].trim().toLowerCase();
  if (t.startsWith('video/') || t.startsWith('audio/')) return t;
  const lowerName = String(fileName || '').toLowerCase();
  if (lowerName.endsWith('.mp3')) return 'audio/mpeg';
  if (lowerName.endsWith('.wav')) return 'audio/wav';
  if (lowerName.endsWith('.m4a')) return 'audio/mp4';
  if (lowerName.endsWith('.aac')) return 'audio/aac';
  if (lowerName.endsWith('.ogg')) return 'audio/ogg';
  if (lowerName.endsWith('.opus')) return 'audio/opus';
  if (lowerName.endsWith('.flac')) return 'audio/flac';
  if (lowerName.endsWith('.mov')) return 'video/quicktime';
  if (lowerName.endsWith('.webm')) return 'video/webm';
  if (lowerName.endsWith('.mkv')) return 'video/x-matroska';
  return 'video/mp4';
}

export function validateOwnedR2Key(objectKey: unknown, uid: string): string | null {
  if (typeof objectKey !== 'string' || !uid) return null;
  const trimmed = objectKey.trim();
  if (!trimmed || trimmed.length > 512) return null;
  if (trimmed.includes('..') || trimmed.includes('\\') || trimmed.startsWith('/')) return null;

  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeUid || safeUid !== uid) return null;

  const pattern = new RegExp(
    `^uploads\\/(?:auto-caption|character-replace|video-reference|overlay|render-payload)\\/${safeUid}\\/[a-zA-Z0-9._-]+$`
  );
  return pattern.test(trimmed) ? trimmed : null;
}

export async function createPresignedUploadUrl(params: {
  uid: string;
  fileName?: string;
  contentType?: string;
  fileSizeBytes: number;
  scope?: R2UploadScope;
}): Promise<{
  uploadUrl: string;
  objectKey: string;
  contentType: string;
  expiresIn: number;
  maxBytes: number;
}> {
  const safeUid = String(params.uid || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeUid || safeUid !== params.uid) {
    throw new Error('Invalid user identifier.');
  }

  const size = Number(params.fileSizeBytes);
  if (!Number.isFinite(size) || size <= 0) {
    throw new Error('Invalid file size.');
  }
  if (size > MAX_R2_VIDEO_BYTES) {
    const sizeMB = (size / (1024 * 1024)).toFixed(1);
    throw new Error(
      `Size limit exceeded: Video file is more than ${MAX_R2_VIDEO_MB} MB (${sizeMB} MB). Please select a video under ${MAX_R2_VIDEO_MB} MB.`
    );
  }

  const scope: R2UploadScope =
    params.scope && ALLOWED_SCOPES.has(params.scope) ? params.scope : 'auto-caption';
  const safeName =
    scope === 'render-payload'
      ? 'render_payload.json'
      : sanitizeR2Filename(params.fileName);
  const contentType =
    scope === 'render-payload'
      ? 'application/json'
      : normalizeVideoContentType(params.contentType, safeName);
  const rand = crypto.randomBytes(6).toString('hex');
  const objectKey = `uploads/${scope}/${safeUid}/${Date.now()}_${rand}_${safeName}`;

  const { client, bucketName } = getR2Client();
  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: objectKey,
    ContentType: contentType,
    ContentLength: Math.round(size),
  });

  const expiresIn = 900; // 15 minutes
  const uploadUrl = await getSignedUrl(client, command, { expiresIn });

  return {
    uploadUrl,
    objectKey,
    contentType,
    expiresIn,
    maxBytes: MAX_R2_VIDEO_BYTES,
  };
}

export async function createPresignedGetUrl(
  objectKey: string,
  expiresInSeconds = 7200
): Promise<string> {
  const { client, bucketName, publicBaseUrl } = getR2Client();
  if (publicBaseUrl) {
    return `${publicBaseUrl}/${objectKey}`;
  }
  const command = new GetObjectCommand({
    Bucket: bucketName,
    Key: objectKey,
  });
  return getSignedUrl(client, command, { expiresIn: expiresInSeconds });
}

export async function headR2Object(objectKey: string): Promise<{
  contentLength: number;
  contentType?: string;
}> {
  const { client, bucketName } = getR2Client();
  const res = await client.send(
    new HeadObjectCommand({
      Bucket: bucketName,
      Key: objectKey,
    })
  );
  return {
    contentLength: Number(res.ContentLength || 0),
    contentType: res.ContentType,
  };
}

export async function downloadR2ObjectToFile(
  objectKey: string,
  destPath: string,
  maxBytes = MAX_R2_VIDEO_BYTES
): Promise<number> {
  const { client, bucketName } = getR2Client();

  const meta = await headR2Object(objectKey);
  if (meta.contentLength <= 0) {
    throw new Error('Uploaded video file was not found or is empty in cloud storage.');
  }
  if (meta.contentLength > maxBytes) {
    const sizeMB = (meta.contentLength / (1024 * 1024)).toFixed(1);
    const maxMB = Math.round(maxBytes / (1024 * 1024));
    throw new Error(
      `Size limit exceeded: Video file is more than ${maxMB} MB (${sizeMB} MB). Please select a video under ${maxMB} MB.`
    );
  }

  const getRes = await client.send(
    new GetObjectCommand({
      Bucket: bucketName,
      Key: objectKey,
    })
  );

  if (!getRes.Body) {
    throw new Error('Failed to read uploaded video stream from cloud storage.');
  }

  const bodyStream =
    getRes.Body instanceof Readable
      ? getRes.Body
      : Readable.fromWeb(getRes.Body as any);

  const ws = fs.createWriteStream(destPath);
  await pipeline(bodyStream, ws);

  const writtenSize = fs.existsSync(destPath) ? fs.statSync(destPath).size : 0;
  if (writtenSize <= 0) {
    throw new Error('Downloaded video file from cloud storage is empty.');
  }
  return writtenSize;
}

export async function downloadR2ObjectToBuffer(
  objectKey: string,
  maxBytes = MAX_R2_VIDEO_BYTES
): Promise<Buffer> {
  const { client, bucketName } = getR2Client();

  const meta = await headR2Object(objectKey);
  if (meta.contentLength <= 0) {
    throw new Error('Render payload was not found or is empty in cloud storage.');
  }
  if (meta.contentLength > maxBytes) {
    const sizeMB = (meta.contentLength / (1024 * 1024)).toFixed(1);
    const maxMB = Math.round(maxBytes / (1024 * 1024));
    throw new Error(
      `Render payload exceeds ${maxMB} MB limit (${sizeMB} MB).`
    );
  }

  const getRes = await client.send(
    new GetObjectCommand({
      Bucket: bucketName,
      Key: objectKey,
    })
  );

  if (!getRes.Body) {
    throw new Error('Failed to read render payload stream from cloud storage.');
  }

  const bodyStream =
    getRes.Body instanceof Readable
      ? getRes.Body
      : Readable.fromWeb(getRes.Body as any);

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of bodyStream) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error('Render payload stream exceeded maximum allowed size.');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

export async function uploadFileToR2(
  filePath: string,
  objectKey: string,
  contentType = 'video/mp4'
): Promise<void> {
  const { client, bucketName } = getR2Client();
  const stat = fs.statSync(filePath);
  const bodyStream = fs.createReadStream(filePath);
  await client.send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: objectKey,
      Body: bodyStream,
      ContentLength: stat.size,
      ContentType: contentType,
    })
  );
}

export async function getR2ObjectRangeStream(
  objectKey: string,
  rangeHeader?: string
): Promise<{
  totalSize: number;
  contentType: string;
  start: number;
  end: number;
  isRange: boolean;
  stream: Readable;
} | null> {
  try {
    const { client, bucketName } = getR2Client();
    const meta = await headR2Object(objectKey);
    const totalSize = meta.contentLength;
    if (!totalSize || totalSize <= 0) return null;

    let start = 0;
    let end = totalSize - 1;
    let isRange = false;

    if (rangeHeader && typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
      const parts = rangeHeader.replace(/^bytes=/, '').split('-');
      const parsedStart = parseInt(parts[0], 10);
      const parsedEnd = parts[1] ? parseInt(parts[1], 10) : totalSize - 1;
      if (
        Number.isFinite(parsedStart) &&
        Number.isFinite(parsedEnd) &&
        parsedStart >= 0 &&
        parsedStart < totalSize
      ) {
        start = parsedStart;
        end = Math.min(totalSize - 1, Math.max(start, parsedEnd));
        isRange = true;
      }
    }

    const getRes = await client.send(
      new GetObjectCommand({
        Bucket: bucketName,
        Key: objectKey,
        ...(isRange ? { Range: `bytes=${start}-${end}` } : {}),
      })
    );
    if (!getRes.Body) return null;

    const stream =
      getRes.Body instanceof Readable
        ? getRes.Body
        : Readable.fromWeb(getRes.Body as any);

    return {
      totalSize,
      contentType: meta.contentType || 'video/mp4',
      start,
      end,
      isRange,
      stream,
    };
  } catch {
    return null;
  }
}

export async function deleteR2Object(objectKey: string): Promise<void> {
  if (!objectKey || !isR2Configured()) return;
  try {
    const { client, bucketName } = getR2Client();
    await client.send(
      new DeleteObjectCommand({
        Bucket: bucketName,
        Key: objectKey,
      })
    );
  } catch (err: any) {
    console.warn(`[R2] Non-fatal cleanup failed for ${objectKey}:`, err?.message || err);
  }
}
