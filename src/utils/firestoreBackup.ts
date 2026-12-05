import JSZip from 'jszip';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, roundCredits } from '../lib/firebase';
import firebaseConfig from '../../firebase-applet-config.json';

export const BACKUP_SCHEMA_VERSION = 'playvear-backup-v1';

export const BACKUP_COLLECTIONS = [
  'users',
  'voice_clones',
  'payment_requests',
  'settings',
  'generation_history',
  'voice_generations',
  'cartesia_keys',
  'device_quotas',
] as const;

export type BackupCollectionName = (typeof BACKUP_COLLECTIONS)[number];

export interface SerializedDoc {
  id: string;
  data: Record<string, any>;
}

export interface BackupManifest {
  version: string;
  exportedAt: string;
  sourceProjectId: string;
  sourceDatabaseId: string;
  totalUserCredits: number;
  counts: Record<BackupCollectionName, number>;
}

export interface ParsedBackupArchive {
  manifest: BackupManifest;
  collections: Record<BackupCollectionName, SerializedDoc[]>;
  fileName: string;
  fileSizeBytes: number;
}

export interface ExportBackupResult {
  fileName: string;
  fileSizeBytes: number;
  manifest: BackupManifest;
}

export interface RestoreBackupResult {
  restoredCounts: Record<BackupCollectionName, number>;
  migrationSnapshotsCreated: number;
  totalDocumentsWritten: number;
}

/**
 * Recursively convert Firestore values (e.g. Timestamp) into JSON-safe structures.
 */
function serializeFirestoreValue(val: any): any {
  if (val === null || val === undefined) return val;

  if (val instanceof Timestamp) {
    return {
      __firestoreType: 'timestamp',
      seconds: val.seconds,
      nanoseconds: val.nanoseconds,
    };
  }

  if (
    typeof val === 'object' &&
    typeof val.seconds === 'number' &&
    typeof val.nanoseconds === 'number' &&
    typeof val.toDate === 'function'
  ) {
    return {
      __firestoreType: 'timestamp',
      seconds: val.seconds,
      nanoseconds: val.nanoseconds,
    };
  }

  if (val instanceof Date) {
    return val.toISOString();
  }

  if (Array.isArray(val)) {
    return val.map((item) => serializeFirestoreValue(item));
  }

  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        out[k] = serializeFirestoreValue(v);
      }
    }
    return out;
  }

  return val;
}

/**
 * Recursively restore serialized Firestore values (e.g. __firestoreType: 'timestamp')
 * back into native Firestore types.
 */
function deserializeFirestoreValue(val: any): any {
  if (val === null || val === undefined) return val;

  if (Array.isArray(val)) {
    return val.map((item) => deserializeFirestoreValue(item));
  }

  if (typeof val === 'object') {
    if (
      val.__firestoreType === 'timestamp' &&
      typeof val.seconds === 'number' &&
      typeof val.nanoseconds === 'number'
    ) {
      return new Timestamp(val.seconds, val.nanoseconds);
    }

    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        out[k] = deserializeFirestoreValue(v);
      }
    }
    return out;
  }

  return val;
}

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatReadableTimestamp(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val?.seconds === 'number') {
    return new Date(val.seconds * 1000).toISOString();
  }
  return '';
}

async function fetchCollectionDocs(name: BackupCollectionName): Promise<SerializedDoc[]> {
  if (name === 'settings') {
    const results: SerializedDoc[] = [];
    for (const docId of ['payment', 'pricing']) {
      try {
        const snap = await getDoc(doc(db, 'settings', docId));
        if (snap.exists()) {
          results.push({
            id: snap.id,
            data: serializeFirestoreValue(snap.data()),
          });
        }
      } catch (err) {
        console.warn(`[Backup] Could not read settings/${docId}:`, err);
      }
    }
    return results;
  }

  const snap = await getDocs(collection(db, name));
  return snap.docs.map((d) => ({
    id: d.id,
    data: serializeFirestoreValue(d.data()),
  }));
}

/**
 * Exports all Firestore user balances, clones, payments, history, and settings into a downloadable .zip archive.
 */
export async function exportFullFirestoreBackupZip(
  onProgress?: (message: string, percent: number) => void
): Promise<ExportBackupResult> {
  const zip = new JSZip();
  const collectionsFolder = zip.folder('collections');
  if (!collectionsFolder) {
    throw new Error('Could not initialize ZIP archive folder.');
  }

  const counts: Record<BackupCollectionName, number> = {
    users: 0,
    voice_clones: 0,
    payment_requests: 0,
    settings: 0,
    generation_history: 0,
    voice_generations: 0,
    cartesia_keys: 0,
    device_quotas: 0,
  };

  const fetchedData: Record<BackupCollectionName, SerializedDoc[]> = {
    users: [],
    voice_clones: [],
    payment_requests: [],
    settings: [],
    generation_history: [],
    voice_generations: [],
    cartesia_keys: [],
    device_quotas: [],
  };

  for (let i = 0; i < BACKUP_COLLECTIONS.length; i++) {
    const colName = BACKUP_COLLECTIONS[i];
    const pct = Math.round(((i + 0.3) / (BACKUP_COLLECTIONS.length + 1)) * 90);
    onProgress?.(`Reading ${colName}...`, pct);

    const docs = await fetchCollectionDocs(colName);
    fetchedData[colName] = docs;
    counts[colName] = docs.length;
    collectionsFolder.file(`${colName}.json`, JSON.stringify(docs, null, 2));
  }

  const totalUserCredits = roundCredits(
    fetchedData.users.reduce((sum, u) => {
      const bal = Number(u.data?.credits ?? u.data?.credit ?? 0);
      return sum + (Number.isFinite(bal) ? bal : 0);
    }, 0)
  );

  // Build Excel-friendly UTF-8 BOM CSV summary of every user's balance & cloned voice count
  const voiceCountByUid: Record<string, number> = {};
  for (const vc of fetchedData.voice_clones) {
    const uid = String(vc.data?.userId || '');
    if (uid) voiceCountByUid[uid] = (voiceCountByUid[uid] || 0) + 1;
  }

  const csvHeader = [
    'UID',
    'Email',
    'Display Name',
    'Credits Balance',
    'Access Pass Plan',
    'Access Pass Expires At',
    'Is Blocked',
    'Cloned Voices',
    'Auto Caption Free Used',
    'Updated At',
  ].join(',');

  const csvRows = fetchedData.users.map((u) => {
    const d = u.data || {};
    const bal = roundCredits(Number(d.credits ?? d.credit ?? 0));
    return [
      escapeCsvCell(u.id),
      escapeCsvCell(d.email || ''),
      escapeCsvCell(d.displayName || d.name || ''),
      escapeCsvCell(bal.toFixed(2)),
      escapeCsvCell(d.accessPassPlan || 'free'),
      escapeCsvCell(formatReadableTimestamp(d.accessPassExpiresAt)),
      escapeCsvCell(Boolean(d.isBlocked) ? 'YES' : 'NO'),
      escapeCsvCell(voiceCountByUid[u.id] || 0),
      escapeCsvCell(Number(d.autoCaptionFreeUsed || 0)),
      escapeCsvCell(formatReadableTimestamp(d.updatedAt || d.createdAt)),
    ].join(',');
  });

  const csvContent = '\uFEFF' + [csvHeader, ...csvRows].join('\n');
  zip.file('users_balance_summary.csv', csvContent);

  const now = new Date();
  const manifest: BackupManifest = {
    version: BACKUP_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    sourceProjectId: firebaseConfig.projectId || '',
    sourceDatabaseId: firebaseConfig.firestoreDatabaseId || '',
    totalUserCredits,
    counts,
  };
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));

  onProgress?.('Compressing ZIP archive...', 95);
  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const dateTag = now.toISOString().replace(/[:]/g, '-').slice(0, 16);
  const fileName = `playvear-firestore-backup-${dateTag}.zip`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);

  onProgress?.('Backup ready!', 100);
  return {
    fileName,
    fileSizeBytes: blob.size,
    manifest,
  };
}

/**
 * Inspects and validates an uploaded .zip backup file before restoring anything to Firestore.
 */
export async function inspectBackupZip(file: File): Promise<ParsedBackupArchive> {
  const zip = await JSZip.loadAsync(file);
  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) {
    throw new Error('Invalid backup archive: manifest.json is missing.');
  }

  const manifestRaw = await manifestFile.async('string');
  const manifest = JSON.parse(manifestRaw) as BackupManifest;
  if (!manifest || manifest.version !== BACKUP_SCHEMA_VERSION) {
    throw new Error('Unsupported backup archive version.');
  }

  const collections: Record<BackupCollectionName, SerializedDoc[]> = {
    users: [],
    voice_clones: [],
    payment_requests: [],
    settings: [],
    generation_history: [],
    voice_generations: [],
    cartesia_keys: [],
    device_quotas: [],
  };

  for (const colName of BACKUP_COLLECTIONS) {
    const colFile = zip.file(`collections/${colName}.json`);
    if (colFile) {
      const content = await colFile.async('string');
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed)) {
        collections[colName] = parsed.filter(
          (item) => item && typeof item.id === 'string' && item.id.trim().length > 0 && item.data && typeof item.data === 'object'
        );
      }
    }
  }

  return {
    manifest,
    collections,
    fileName: file.name,
    fileSizeBytes: file.size,
  };
}

interface PendingWriteOp {
  collection: string;
  id: string;
  data: Record<string, any>;
}

/**
 * Restores all backed-up collections into the active Firestore database and optionally creates
 * email-indexed migration snapshots in `restored_accounts/{emailLower}` for cross-project migration.
 */
export async function restoreFullFirestoreBackupZip(
  archive: ParsedBackupArchive,
  options: {
    restoreCollections: BackupCollectionName[];
    createEmailMigrationIndex: boolean;
  },
  onProgress?: (message: string, percent: number) => void
): Promise<RestoreBackupResult> {
  const ops: PendingWriteOp[] = [];
  const restoredCounts: Record<BackupCollectionName, number> = {
    users: 0,
    voice_clones: 0,
    payment_requests: 0,
    settings: 0,
    generation_history: 0,
    voice_generations: 0,
    cartesia_keys: 0,
    device_quotas: 0,
  };

  for (const colName of options.restoreCollections) {
    const docs = archive.collections[colName] || [];
    for (const item of docs) {
      const cleanData = deserializeFirestoreValue(item.data);
      ops.push({
        collection: colName,
        id: item.id,
        data: cleanData,
      });
      restoredCounts[colName] += 1;
    }
  }

  let migrationSnapshotsCreated = 0;
  if (options.createEmailMigrationIndex && archive.collections.users.length > 0) {
    const clonesByUid: Record<string, any[]> = {};
    for (const cloneItem of archive.collections.voice_clones || []) {
      const uid = String(cloneItem.data?.userId || '');
      if (!uid) continue;
      if (!clonesByUid[uid]) clonesByUid[uid] = [];
      clonesByUid[uid].push({
        id: cloneItem.id,
        ...deserializeFirestoreValue(cloneItem.data),
      });
    }

    const nowIso = new Date().toISOString();
    // Keep highest-credit record if duplicate emails ever existed
    const bestUserByEmail = new Map<string, SerializedDoc>();
    for (const u of archive.collections.users) {
      const rawEmail = typeof u.data?.email === 'string' ? u.data.email.trim().toLowerCase() : '';
      if (!rawEmail || !rawEmail.includes('@')) continue;
      const existing = bestUserByEmail.get(rawEmail);
      const uCredits = Number(u.data?.credits ?? u.data?.credit ?? 0);
      const exCredits = existing ? Number(existing.data?.credits ?? existing.data?.credit ?? -1) : -1;
      if (!existing || uCredits > exCredits) {
        bestUserByEmail.set(rawEmail, u);
      }
    }

    for (const [emailLower, u] of bestUserByEmail.entries()) {
      const d = deserializeFirestoreValue(u.data || {});
      const credits = roundCredits(Number(d.credits ?? d.credit ?? 0));
      const rawPlan = typeof d.accessPassPlan === 'string' ? d.accessPassPlan : 'free';
      const validPlan =
        rawPlan === '1_month' || rawPlan === '3_months' || rawPlan === '6_months' ? rawPlan : 'free';

      const snapshotPayload: Record<string, any> = {
        emailLower,
        oldUid: u.id,
        credits,
        accessPassPlan: validPlan,
        autoCaptionFreeUsed: Number(d.autoCaptionFreeUsed || 0),
        isBlocked: Boolean(d.isBlocked),
        voiceClones: clonesByUid[u.id] || [],
        claimedByUid: null,
        restoredAt: nowIso,
      };
      if (d.accessPassActivatedAt) snapshotPayload.accessPassActivatedAt = String(d.accessPassActivatedAt);
      if (d.accessPassExpiresAt) snapshotPayload.accessPassExpiresAt = String(d.accessPassExpiresAt);
      if (d.v2Usage && typeof d.v2Usage === 'object') snapshotPayload.v2Usage = d.v2Usage;
      if (d.v3Usage && typeof d.v3Usage === 'object') snapshotPayload.v3Usage = d.v3Usage;
      if (d.autoCaptionDailyUsage && typeof d.autoCaptionDailyUsage === 'object') {
        snapshotPayload.autoCaptionDailyUsage = d.autoCaptionDailyUsage;
      }
      if (d.verifiedFace && typeof d.verifiedFace === 'object') snapshotPayload.verifiedFace = d.verifiedFace;
      if (d.verifiedAvatars && typeof d.verifiedAvatars === 'object') {
        snapshotPayload.verifiedAvatars = d.verifiedAvatars;
      }
      if (d.verifiedCharacterReplaceAvatars && typeof d.verifiedCharacterReplaceAvatars === 'object') {
        snapshotPayload.verifiedCharacterReplaceAvatars = d.verifiedCharacterReplaceAvatars;
      }

      ops.push({
        collection: 'restored_accounts',
        id: emailLower,
        data: snapshotPayload,
      });
      migrationSnapshotsCreated += 1;
    }
  }

  const BATCH_CHUNK_SIZE = 350;
  const totalOps = ops.length;
  for (let start = 0; start < totalOps; start += BATCH_CHUNK_SIZE) {
    const chunk = ops.slice(start, start + BATCH_CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.set(doc(db, op.collection, op.id), op.data, { merge: true });
    }
    await batch.commit();
    const done = Math.min(totalOps, start + chunk.length);
    const pct = totalOps > 0 ? Math.round((done / totalOps) * 100) : 100;
    onProgress?.(`Restored ${done} / ${totalOps} records...`, pct);
  }

  onProgress?.('Restore completed!', 100);
  return {
    restoredCounts,
    migrationSnapshotsCreated,
    totalDocumentsWritten: totalOps,
  };
}
