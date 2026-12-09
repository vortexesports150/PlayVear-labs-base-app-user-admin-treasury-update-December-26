import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  User as FirebaseUser
} from 'firebase/auth';
import {
  initializeFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  runTransaction,
  increment,
  collection,
  query,
  where,
  onSnapshot,
  deleteDoc,
  deleteField,
  getDocs,
  writeBatch
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { getDeviceFingerprintId, isValidClientDeviceId } from '../utils/deviceId';

// Initialize Firebase App
const app = initializeApp(firebaseConfig);

// Initialize Firestore with database ID and stability settings for proxied environments
export const db = initializeFirestore(app, {
  experimentalAutoDetectLongPolling: true,
}, firebaseConfig.firestoreDatabaseId);

// Initialize Firebase Auth
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.warn('Firestore Operation Info:', JSON.stringify(errInfo));
  return errInfo;
}

/**
 * Safely fetches a document, trying server first and falling back to cache if offline
 */
export async function safeGetDoc(docRef: any) {
  try {
    return await getDocFromServer(docRef);
  } catch (serverErr) {
    try {
      return await getDoc(docRef);
    } catch {
      throw serverErr;
    }
  }
}

// Custom connection validation as specified in SKILL.md
export async function testFirestoreConnection() {
  try {
    await safeGetDoc(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.info('Firestore initial offline check notice: client is operating in offline mode.');
    }
  }
}

testFirestoreConnection();

/**
 * Atomically claims a restored account snapshot (keyed by verified lowercase email)
 * when a user signs into a new or restored Firebase project with a different Auth UID.
 */
export async function claimRestoredAccountIfNeeded(user: FirebaseUser): Promise<boolean> {
  if (!user?.uid || !user?.email || !user?.emailVerified) return false;
  const emailKey = user.email.trim().toLowerCase();
  if (!emailKey) return false;

  try {
    const restoredRef = doc(db, 'restored_accounts', emailKey);
    const restoredSnap = await safeGetDoc(restoredRef);
    if (!restoredSnap.exists()) return false;

    const restoredData = (restoredSnap.data() as any) || {};
    if (restoredData.claimedByUid !== null && restoredData.claimedByUid !== undefined) {
      return false;
    }

    const nowIso = new Date().toISOString();

    // Same-project restore: user doc was already restored directly at users/{uid}
    if (restoredData.oldUid === user.uid) {
      await updateDoc(restoredRef, {
        claimedByUid: user.uid,
        claimedAt: nowIso,
      });
      return true;
    }

    const userRef = doc(db, 'users', user.uid);
    const userSnap = await safeGetDoc(userRef);
    const userExists = userSnap.exists();
    const existingData = userExists ? ((userSnap.data() as any) || {}) : {};

    const restoredCredits = roundCredits(Number(restoredData.credits || 0));
    const currentCredits = userExists ? roundCredits(Number(existingData.credits ?? 0)) : 0;
    const finalCredits = userExists ? roundCredits(currentCredits + restoredCredits) : restoredCredits;

    const rawPlan = typeof restoredData.accessPassPlan === 'string' ? restoredData.accessPassPlan : 'free';
    const validPlan =
      rawPlan === '1_month' || rawPlan === '3_months' || rawPlan === '6_months' ? rawPlan : 'free';

    const updateFields: Record<string, any> = {
      displayName: user.displayName || user.email?.split('@')[0] || 'User',
      photoURL: user.photoURL || '',
      credits: finalCredits,
      accessPassPlan: validPlan,
      autoCaptionFreeUsed: Math.max(
        Number(existingData.autoCaptionFreeUsed || 0),
        Number(restoredData.autoCaptionFreeUsed || 0)
      ),
      isBlocked: Boolean(restoredData.isBlocked),
      migratedFromUid: String(restoredData.oldUid || ''),
      updatedAt: nowIso,
    };
    if (restoredData.accessPassActivatedAt) {
      updateFields.accessPassActivatedAt = String(restoredData.accessPassActivatedAt);
    }
    if (restoredData.accessPassExpiresAt) {
      updateFields.accessPassExpiresAt = String(restoredData.accessPassExpiresAt);
    }
    if (restoredData.v2Usage && typeof restoredData.v2Usage === 'object') {
      updateFields.v2Usage = restoredData.v2Usage;
    }
    if (restoredData.v3Usage && typeof restoredData.v3Usage === 'object') {
      updateFields.v3Usage = restoredData.v3Usage;
    }
    if (restoredData.autoCaptionDailyUsage && typeof restoredData.autoCaptionDailyUsage === 'object') {
      const mergedDaily: Record<string, number> = {};
      if (existingData.autoCaptionDailyUsage && typeof existingData.autoCaptionDailyUsage === 'object') {
        for (const [k, v] of Object.entries(existingData.autoCaptionDailyUsage)) {
          mergedDaily[k] = Number(v) || 0;
        }
      }
      for (const [k, v] of Object.entries(restoredData.autoCaptionDailyUsage)) {
        mergedDaily[k] = Math.max(mergedDaily[k] || 0, Number(v) || 0);
      }
      updateFields.autoCaptionDailyUsage = mergedDaily;
    }
    if (restoredData.verifiedFace && typeof restoredData.verifiedFace === 'object') {
      updateFields.verifiedFace = restoredData.verifiedFace;
    }
    if (restoredData.verifiedAvatars && typeof restoredData.verifiedAvatars === 'object') {
      updateFields.verifiedAvatars = restoredData.verifiedAvatars;
    }
    if (
      restoredData.verifiedCharacterReplaceAvatars &&
      typeof restoredData.verifiedCharacterReplaceAvatars === 'object'
    ) {
      updateFields.verifiedCharacterReplaceAvatars = restoredData.verifiedCharacterReplaceAvatars;
    }

    const batch = writeBatch(db);
    if (userExists) {
      batch.update(userRef, updateFields);
    } else {
      batch.set(userRef, {
        uid: user.uid,
        email: user.email || emailKey,
        createdAt: nowIso,
        ...updateFields,
      });
    }

    if (Array.isArray(restoredData.voiceClones)) {
      for (const vc of restoredData.voiceClones.slice(0, 20)) {
        if (!vc || typeof vc !== 'object') continue;
        const cloneId = typeof vc.id === 'string' && vc.id.trim() ? vc.id.trim() : `voice_${Date.now()}`;
        const { id: _ignored, ...restVc } = vc;
        batch.set(
          doc(db, 'voice_clones', cloneId),
          {
            ...restVc,
            userId: user.uid,
          },
          { merge: true }
        );
      }
    }

    batch.update(restoredRef, {
      claimedByUid: user.uid,
      claimedAt: nowIso,
    });

    await batch.commit();
    console.log(`[RestoreClaim] Migrated restored balance & profile for ${emailKey} -> ${user.uid}`);
    return true;
  } catch (err) {
    console.warn('[RestoreClaim] Non-fatal migration check notice:', err);
    return false;
  }
}

/**
 * Synchronize authenticated user profile to Firestore
 */
export async function syncUserToFirestore(user: FirebaseUser): Promise<void> {
  if (!user?.uid) return;
  const claimed = await claimRestoredAccountIfNeeded(user);
  if (claimed) return;

  const userRef = doc(db, 'users', user.uid);
  const nowIso = new Date().toISOString();
  const displayName = user.displayName || user.email?.split('@')[0] || 'User';
  const photoURL = user.photoURL || '';

  try {
    const userDoc = await safeGetDoc(userRef);
    if (!userDoc.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: user.email || '',
        displayName,
        photoURL,
        credits: 0.00,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      return;
    }

    const userData = (userDoc.data() as any) || {};
    const updatePayload: Record<string, any> = {
      displayName,
      photoURL,
      updatedAt: nowIso,
    };
    if (userData.credits === undefined && userData.credit === undefined) {
      updatePayload.credits = 0.00;
    }
    await updateDoc(userRef, updatePayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
  }
}

/**
 * Perform Google Authentication with Firebase Auth
 */
export async function signInWithGoogleFirebase(): Promise<FirebaseUser | null> {
  try {
    googleProvider.setCustomParameters({
      prompt: 'select_account'
    });
    const result = await signInWithPopup(auth, googleProvider);
    const user = result.user;

    if (user) {
      await syncUserToFirestore(user);
    }
    return user;
  } catch (error: any) {
    console.warn('Firebase Google Sign In Error:', error);
    let errorMessage = '';
    if (error?.code === 'auth/popup-blocked') {
      errorMessage = 'Browser popup blocker is active. Please allow popups or open the app in a new tab.';
    } else if (error?.code === 'auth/unauthorized-domain') {
      const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
      errorMessage = `This domain (${currentHost}) is not authorized in Firebase. Add it under Firebase Console > Authentication > Settings > Authorized Domains.`;
    } else if (
      error?.code === 'auth/popup-closed-by-user' ||
      error?.code === 'auth/cancelled-popup-request' ||
      error?.message?.includes('popup-closed-by-user')
    ) {
      errorMessage = 'Google Sign-In popup was closed before completion. Please try again.';
    } else {
      errorMessage = error?.message || 'Google Sign-In failed. Please try again.';
    }
    throw new Error(errorMessage);
  }
}

/**
 * Authenticate with Google ID Token via Google Identity Services
 */
export async function signInWithGoogleCredential(idToken: string): Promise<FirebaseUser | null> {
  try {
    const credential = GoogleAuthProvider.credential(idToken);
    const result = await signInWithCredential(auth, credential);
    if (result.user) {
      await syncUserToFirestore(result.user);
    }
    return result.user;
  } catch (error: any) {
    console.warn('Firebase Google Credential Sign In Error:', error);
    throw new Error(error?.message || 'Google credential sign-in error occurred.');
  }
}

/**
 * Sign out from Firebase Auth
 */
export async function signOutFirebase(): Promise<void> {
  return await firebaseSignOut(auth);
}

export interface UserVoiceCloneRecord {
  id: string;
  name: string;
  description?: string;
  category?: string;
  userId: string;
  userEmail?: string;
  createdAt: string;
  isPaidCloned: boolean;
  isV4: boolean;
}

export const MAX_CLONED_VOICES_PER_USER = 3;

/**
 * Save user cloned voice to Firestore (Strictly user-scoped, max 3 per user)
 */
export async function saveUserClonedVoice(
  userId: string,
  userEmail: string,
  voice: { id: string; name: string; description?: string; category?: string }
): Promise<void> {
  if (!userId || !voice.id) return;
  const existingQ = query(collection(db, 'voice_clones'), where('userId', '==', userId));
  const existingSnap = await getDocs(existingQ);
  const alreadyExists = existingSnap.docs.some((d) => d.id === voice.id);
  if (!alreadyExists && existingSnap.size >= MAX_CLONED_VOICES_PER_USER) {
    throw new Error(
      `Maximum limit reached (${MAX_CLONED_VOICES_PER_USER} cloned voices). Delete an existing voice first.`
    );
  }
  const cloneRef = doc(db, 'voice_clones', voice.id);
  await setDoc(cloneRef, {
    id: voice.id,
    name: voice.name,
    description: voice.description || 'Cartesia V4 Paid Cloned Character',
    category: voice.category || 'news_anchor',
    userId,
    userEmail: userEmail || '',
    createdAt: new Date().toISOString(),
    isPaidCloned: true,
    isV4: true,
  });
}

/**
 * Delete user cloned voice from Firestore
 */
export async function deleteUserClonedVoice(voiceId: string): Promise<void> {
  if (!voiceId) return;
  const cloneRef = doc(db, 'voice_clones', voiceId);
  await deleteDoc(cloneRef);
}

/**
 * Real-time listener for user's personal cloned voices
 */
export function subscribeUserClonedVoices(
  userId: string,
  onUpdate: (voices: UserVoiceCloneRecord[]) => void
): () => void {
  if (!userId || !auth.currentUser || auth.currentUser.uid !== userId) {
    onUpdate([]);
    return () => {};
  }

  const q = query(
    collection(db, 'voice_clones'),
    where('userId', '==', userId)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const voices: UserVoiceCloneRecord[] = [];
      snapshot.forEach((d) => {
        const data = d.data();
        voices.push({
          id: data.id || d.id,
          name: data.name || 'Cloned Voice',
          description: data.description || '',
          category: data.category || 'news_anchor',
          userId: data.userId,
          userEmail: data.userEmail,
          createdAt: data.createdAt || new Date().toISOString(),
          isPaidCloned: true,
          isV4: true,
        });
      });
      // Sort newest first
      voices.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onUpdate(voices);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'voice_clones');
    }
  );
}
// Note: Daily usage limits are currently based on request counts, not duration.
// The duration limits are managed in the client UI for voice generation.
// V2 limit: 1 request per day, max 60 seconds each.
// V3 limit: 1 request per day, max 30 seconds each.

export const MAX_V2_DAILY_LIMIT = 1;
export const MAX_V3_DAILY_LIMIT = 1;

export async function getUserV2TodayCount(userId: string): Promise<number> {
  if (!userId) return 0;
  try {
    const todayStr = new Date().toISOString().split('T')[0];
    const userDocRef = doc(db, 'users', userId);
    const userSnap = await safeGetDoc(userDocRef);
    if (userSnap.exists()) {
      const data = (userSnap.data() as any) || {};
      const v2Usage = data.v2Usage || {};
      return Number(v2Usage[todayStr] || 0);
    }
  } catch (e) {
    console.warn('Firestore user V2 today count fetch warning:', e);
  }
  return 0;
}

export async function checkUserV2Limit(userId: string): Promise<boolean> {
  if (!userId) return false;
  const todayCount = await getUserV2TodayCount(userId);
  return todayCount >= MAX_V2_DAILY_LIMIT;
}

/**
 * Increment user Model V2 daily usage count in Firestore
 */
export async function incrementUserV2Limit(userId: string): Promise<void> {
  if (!userId) return;
  try {
    const todayStr = new Date().toISOString().split('T')[0];
    const userDocRef = doc(db, 'users', userId);
    const userSnap = await safeGetDoc(userDocRef);
    let v2Usage: Record<string, number> = {};
    if (userSnap.exists()) {
      const data = (userSnap.data() as any) || {};
      v2Usage = data.v2Usage || {};
    }
    const currentCount = v2Usage[todayStr] || 0;
    v2Usage[todayStr] = currentCount + 1;

    await setDoc(userDocRef, { v2Usage }, { merge: true });
  } catch (e) {
    console.warn('Firestore user V2 limit increment warning:', e);
  }
}

export function roundCredits(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100) / 100;
}

export const CREDITS_SYNCED_EVENT = 'playvear-credits-synced';

function broadcastCreditsSync(userId: string, credits: number): void {
  const rounded = Math.max(0, roundCredits(credits));
  try {
    localStorage.setItem(`playvear_cached_credits_${userId}`, String(rounded));
  } catch {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(CREDITS_SYNCED_EVENT, {
        detail: { uid: userId, credits: rounded },
      })
    );
  }
}

export interface LiveCreditCheckResult {
  ok: boolean;
  exists: boolean;
  credits: number;
}

/**
 * Strictly reads the user's live credit balance directly from Firestore server (`getDocFromServer`),
 * bypassing IndexedDB/localStorage cache completely. Used before any generation or render.
 */
export async function getLiveUserCreditsFromServer(
  userId: string
): Promise<LiveCreditCheckResult> {
  if (!userId) {
    return { ok: false, exists: false, credits: 0 };
  }
  const userRef = doc(db, 'users', userId);
  try {
    const snap = await getDocFromServer(userRef);
    if (!snap.exists()) {
      return { ok: true, exists: false, credits: 0 };
    }
    const data = (snap.data() as any) || {};
    const rawCredits =
      typeof data.credits === 'number'
        ? data.credits
        : typeof data.credit === 'number'
        ? data.credit
        : 0;
    const credits = Math.max(0, roundCredits(rawCredits));
    broadcastCreditsSync(userId, credits);
    return { ok: true, exists: true, credits };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${userId}`);
    return { ok: false, exists: false, credits: 0 };
  }
}

export interface CreditChargeResult {
  success: boolean;
  reason?: 'insufficient_credits' | 'invalid_amount' | 'user_not_found' | 'error';
  chargedAmount: number;
  previousBalance?: number;
  remainingBalance?: number;
}

export interface UpfrontCreditHold {
  charged: boolean;
  chargedAmount: number;
  reason?: CreditChargeResult['reason'];
  previousBalance?: number;
  remainingBalance?: number;
  /** Permanently commit the upfront charge upon task success so refund becomes a no-op */
  commit: () => void;
  /** Idempotent refund: returns held credits back to the user exactly once if the task fails */
  refund: (refundReason?: string) => Promise<boolean>;
}

/**
 * Atomically check live Firestore credit balance and deduct upfront inside a Firestore transaction.
 * Guarantees no race condition or stale-balance deduction on rapid clicks.
 */
export async function chargeUserCreditsUpfront(
  userId: string,
  amount: number
): Promise<CreditChargeResult> {
  const chargeAmount = roundCredits(amount);
  if (!userId || chargeAmount <= 0) {
    return {
      success: false,
      reason: 'invalid_amount',
      chargedAmount: 0,
    };
  }

  const userRef = doc(db, 'users', userId);
  try {
    const result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(userRef);
      if (!snap.exists()) {
        return {
          success: false,
          reason: 'user_not_found' as const,
          chargedAmount: 0,
          previousBalance: 0,
          remainingBalance: 0,
        };
      }
      const data = (snap.data() as any) || {};
      const rawCredits =
        typeof data.credits === 'number'
          ? data.credits
          : typeof data.credit === 'number'
          ? data.credit
          : 0;
      const currentBalance = roundCredits(rawCredits);

      if (currentBalance < chargeAmount) {
        return {
          success: false,
          reason: 'insufficient_credits' as const,
          chargedAmount: 0,
          previousBalance: currentBalance,
          remainingBalance: currentBalance,
        };
      }

      const nextBalance = Math.max(0, roundCredits(currentBalance - chargeAmount));
      tx.update(userRef, {
        credits: nextBalance,
        updatedAt: new Date().toISOString(),
      });

      return {
        success: true,
        chargedAmount: chargeAmount,
        previousBalance: currentBalance,
        remainingBalance: nextBalance,
      };
    });

    if (typeof result.remainingBalance === 'number') {
      broadcastCreditsSync(userId, result.remainingBalance);
    }
    return result;
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `users/${userId}`);
    return {
      success: false,
      reason: 'error',
      chargedAmount: 0,
    };
  }
}

/**
 * Atomically refund credits back to user's Firestore balance when an API/task fails.
 * Retries up to 3 times with backoff and falls back to Firestore atomic increment() to prevent lost refunds.
 */
export async function refundUserCredits(
  userId: string,
  amount: number,
  reason?: string
): Promise<boolean> {
  const refundAmount = roundCredits(amount);
  if (!userId || refundAmount <= 0) return false;

  const userRef = doc(db, 'users', userId);
  const delays = [0, 350, 900];

  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (delays[attempt] > 0) {
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
    try {
      const refundedNextBalance = await runTransaction(db, async (tx) => {
        const snap = await tx.get(userRef);
        if (!snap.exists()) return false;
        const data = (snap.data() as any) || {};
        const rawCredits =
          typeof data.credits === 'number'
            ? data.credits
            : typeof data.credit === 'number'
            ? data.credit
            : 0;
        const currentBalance = roundCredits(rawCredits);
        const nextBalance = roundCredits(currentBalance + refundAmount);
        tx.update(userRef, {
          credits: nextBalance,
          updatedAt: new Date().toISOString(),
        });
        return nextBalance;
      });
      if (typeof refundedNextBalance === 'number') {
        broadcastCreditsSync(userId, refundedNextBalance);
        console.info(
          `[Credits] Refunded ${refundAmount.toFixed(2)} credits to user ${userId}${reason ? ` (${reason})` : ''}`
        );
        return true;
      }
    } catch (e) {
      if (attempt === delays.length - 1) {
        handleFirestoreError(e, OperationType.UPDATE, `users/${userId}`);
      }
    }
  }

  // Final resilient fallback using atomic increment()
  try {
    await updateDoc(userRef, {
      credits: increment(refundAmount),
      updatedAt: new Date().toISOString(),
    });
    void getLiveUserCreditsFromServer(userId);
    console.info(
      `[Credits] Refunded ${refundAmount.toFixed(2)} credits via increment fallback${reason ? ` (${reason})` : ''}`
    );
    return true;
  } catch (fallbackErr) {
    handleFirestoreError(fallbackErr, OperationType.UPDATE, `users/${userId}`);
    return false;
  }
}

/**
 * Check live balance directly from Firestore database and secure credits for an active generation.
 * Credits are atomically deducted on `commit()` when output is successfully delivered.
 * If generation fails, `refund()` resolves immediately without taking user credits.
 */
export async function holdUserCreditsUpfront(
  userId: string,
  amount: number
): Promise<UpfrontCreditHold> {
  const chargeAmount = roundCredits(amount);
  if (!userId || chargeAmount <= 0) {
    return {
      charged: false,
      chargedAmount: 0,
      reason: 'invalid_amount',
      previousBalance: 0,
      remainingBalance: 0,
      commit: () => {},
      refund: async () => false,
    };
  }

  try {
    const liveRes = await getLiveUserCreditsFromServer(userId);
    if (!liveRes.ok) {
      return {
        charged: false,
        chargedAmount: 0,
        reason: 'error',
        previousBalance: 0,
        remainingBalance: 0,
        commit: () => {},
        refund: async () => false,
      };
    }
    if (!liveRes.exists) {
      return {
        charged: false,
        chargedAmount: 0,
        reason: 'user_not_found',
        previousBalance: 0,
        remainingBalance: 0,
        commit: () => {},
        refund: async () => false,
      };
    }

    const currentBalance = liveRes.credits;

    if (currentBalance < chargeAmount) {
      return {
        charged: false,
        chargedAmount: 0,
        reason: 'insufficient_credits',
        previousBalance: currentBalance,
        remainingBalance: currentBalance,
        commit: () => {},
        refund: async () => false,
      };
    }

    let settled = false;
    return {
      charged: true,
      chargedAmount: chargeAmount,
      previousBalance: currentBalance,
      remainingBalance: Math.max(0, roundCredits(currentBalance - chargeAmount)),
      commit: () => {
        if (settled) return;
        settled = true;
        // Atomically deduct credits on output delivery
        void chargeUserCreditsUpfront(userId, chargeAmount);
      },
      refund: async (_refundReason?: string): Promise<boolean> => {
        if (settled) return false;
        settled = true;
        // Zero credits were deducted from the database, so the user keeps 100% of their balance
        return true;
      },
    };
  } catch (err) {
    return {
      charged: false,
      chargedAmount: 0,
      reason: 'error',
      commit: () => {},
      refund: async () => false,
    };
  }
}

/**
 * Deduct credits from user account (atomic transaction wrapper)
 */
export async function deductUserCredits(userId: string, amount: number): Promise<boolean> {
  const res = await chargeUserCreditsUpfront(userId, amount);
  return res.success;
}

/**
 * Persistent pending async job credit hold registry (for Fal.ai queued jobs).
 * Ensures upfront-charged jobs still auto-refund if the user switches tabs or reloads the page.
 */
export interface PendingFalCreditHold {
  jobId: string;
  userId: string;
  userEmail: string;
  amount: number;
  duration: number;
  resolution: string;
  apiCost: number;
  prompt: string;
  createdAt: number;
}

const PENDING_FAL_HOLDS_KEY = 'playvear_pending_fal_credit_holds_v1';

export function getPendingFalHolds(userId?: string): PendingFalCreditHold[] {
  try {
    const raw = localStorage.getItem(PENDING_FAL_HOLDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Expire stale holds older than 24 hours
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const valid = parsed.filter(
      (item: any) =>
        item &&
        typeof item.jobId === 'string' &&
        typeof item.userId === 'string' &&
        typeof item.amount === 'number' &&
        item.amount > 0 &&
        (!item.createdAt || item.createdAt > cutoff)
    );
    return userId ? valid.filter((item) => item.userId === userId) : valid;
  } catch {
    return [];
  }
}

export function registerPendingFalHold(hold: PendingFalCreditHold): void {
  try {
    const current = getPendingFalHolds().filter((h) => h.jobId !== hold.jobId);
    current.push(hold);
    localStorage.setItem(PENDING_FAL_HOLDS_KEY, JSON.stringify(current));
  } catch (e) {
    console.warn('Could not persist pending Fal hold:', e);
  }
}

export function removePendingFalHold(jobId: string): void {
  try {
    const remaining = getPendingFalHolds().filter((h) => h.jobId !== jobId);
    localStorage.setItem(PENDING_FAL_HOLDS_KEY, JSON.stringify(remaining));
  } catch (e) {
    console.warn('Could not remove pending Fal hold:', e);
  }
}

/**
 * Atomically removes and returns a pending Fal hold so only one caller (component OR global reconciler)
 * can process a refund or completion for that jobId.
 */
export function consumePendingFalHold(jobId: string): PendingFalCreditHold | null {
  try {
    const all = getPendingFalHolds();
    const target = all.find((h) => h.jobId === jobId) || null;
    if (target) {
      const remaining = all.filter((h) => h.jobId !== jobId);
      localStorage.setItem(PENDING_FAL_HOLDS_KEY, JSON.stringify(remaining));
    }
    return target;
  } catch {
    return null;
  }
}

export const MAX_AUTOCAPTION_DAILY_FREE = 1;

export function getAutoCaptionDayKey(date = new Date()): string {
  return date.toISOString().split('T')[0];
}

function getLocalDailyAutoCaptionUsed(todayKey: string): number {
  try {
    return Number(localStorage.getItem(`playvear_ac_daily_used_${todayKey}`) || 0) || 0;
  } catch {
    return 0;
  }
}

function setLocalDailyAutoCaptionUsed(todayKey: string, count: number): void {
  try {
    localStorage.setItem(`playvear_ac_daily_used_${todayKey}`, String(count));
  } catch {}
}

/**
 * Get today's Step 3 Auto Caption Free Tier usage count across both Account UID & persistent Device ID.
 */
export async function getAutoCaptionDailyFreeUsage(
  userId?: string,
  explicitDeviceId?: string
): Promise<number> {
  const todayKey = getAutoCaptionDayKey();
  let maxCount = getLocalDailyAutoCaptionUsed(todayKey);

  try {
    const resolvedDeviceId =
      explicitDeviceId && isValidClientDeviceId(explicitDeviceId)
        ? explicitDeviceId
        : await getDeviceFingerprintId().catch(() => null);

    if (userId) {
      try {
        const userSnap = await safeGetDoc(doc(db, 'users', userId));
        if (userSnap.exists()) {
          const data = (userSnap.data() as any) || {};
          const accToday = Number(data.autoCaptionDailyUsage?.[todayKey] || 0) || 0;
          if (accToday > maxCount) maxCount = accToday;
        }
      } catch (e) {
        console.warn('Get user daily auto caption quota error:', e);
      }
    }

    if (resolvedDeviceId && isValidClientDeviceId(resolvedDeviceId)) {
      try {
        const devSnap = await safeGetDoc(doc(db, 'device_quotas', resolvedDeviceId));
        if (devSnap.exists()) {
          const dData = (devSnap.data() as any) || {};
          const devToday = Number(dData.autoCaptionDaily?.[todayKey] || 0) || 0;
          if (devToday > maxCount) maxCount = devToday;
        }
      } catch (e) {
        console.warn('Get device daily auto caption quota error:', e);
      }
    }

    setLocalDailyAutoCaptionUsed(todayKey, maxCount);
  } catch (e) {
    console.warn('getAutoCaptionDailyFreeUsage warning:', e);
  }

  return maxCount;
}

/**
 * Atomically increment today's Step 3 Auto Caption Free Tier usage count on BOTH users/{uid} and device_quotas/{deviceId}.
 */
export async function incrementAutoCaptionDailyFreeUsage(
  userId?: string,
  explicitDeviceId?: string
): Promise<number> {
  const todayKey = getAutoCaptionDayKey();
  const nowIso = new Date().toISOString();
  let nextCount = getLocalDailyAutoCaptionUsed(todayKey) + 1;

  try {
    const resolvedDeviceId =
      explicitDeviceId && isValidClientDeviceId(explicitDeviceId)
        ? explicitDeviceId
        : await getDeviceFingerprintId().catch(() => null);

    let existingUserMap: Record<string, number> = {};
    let existingUserToday = 0;
    if (userId) {
      try {
        const userSnap = await safeGetDoc(doc(db, 'users', userId));
        if (userSnap.exists()) {
          const uData = (userSnap.data() as any) || {};
          if (uData.autoCaptionDailyUsage && typeof uData.autoCaptionDailyUsage === 'object') {
            existingUserMap = { ...uData.autoCaptionDailyUsage };
          }
          existingUserToday = Number(existingUserMap[todayKey] || 0) || 0;
        }
      } catch {}
    }

    let existingDevMap: Record<string, number> = {};
    let existingDevToday = 0;
    let devExists = false;
    if (resolvedDeviceId && isValidClientDeviceId(resolvedDeviceId)) {
      try {
        const devSnap = await safeGetDoc(doc(db, 'device_quotas', resolvedDeviceId));
        if (devSnap.exists()) {
          devExists = true;
          const dData = (devSnap.data() as any) || {};
          if (dData.autoCaptionDaily && typeof dData.autoCaptionDaily === 'object') {
            existingDevMap = { ...dData.autoCaptionDaily };
          }
          existingDevToday = Number(existingDevMap[todayKey] || 0) || 0;
        }
      } catch {}
    }

    nextCount = Math.max(getLocalDailyAutoCaptionUsed(todayKey), existingUserToday, existingDevToday) + 1;
    setLocalDailyAutoCaptionUsed(todayKey, nextCount);

    const batch = writeBatch(db);
    let hasWrites = false;

    if (userId) {
      const nextUserMap: Record<string, number> = {
        ...existingUserMap,
        [todayKey]: nextCount,
      };
      batch.set(
        doc(db, 'users', userId),
        {
          autoCaptionDailyUsage: nextUserMap,
          updatedAt: nowIso,
        },
        { merge: true }
      );
      hasWrites = true;
    }

    if (userId && resolvedDeviceId && isValidClientDeviceId(resolvedDeviceId)) {
      const nextDevMap: Record<string, number> = {
        ...existingDevMap,
        [todayKey]: nextCount,
      };
      const devRef = doc(db, 'device_quotas', resolvedDeviceId);
      if (devExists) {
        batch.update(devRef, {
          autoCaptionDaily: nextDevMap,
          lastUid: userId,
          lastUsedAt: nowIso,
          updatedAt: nowIso,
        });
      } else {
        batch.set(devRef, {
          deviceId: resolvedDeviceId,
          autoCaptionDaily: nextDevMap,
          lastUid: userId,
          lastUsedAt: nowIso,
          updatedAt: nowIso,
        });
      }
      hasWrites = true;
    }

    if (hasWrites) {
      await batch.commit();
    }
    return nextCount;
  } catch (e) {
    console.warn('Increment daily auto caption free usage error:', e);
    setLocalDailyAutoCaptionUsed(todayKey, nextCount);
    return nextCount;
  }
}

export async function getUserAutoCaptionFreeUsed(userId: string): Promise<number> {
  return getAutoCaptionDailyFreeUsage(userId);
}

export async function incrementAutoCaptionFreeUsed(userId: string): Promise<number> {
  return incrementAutoCaptionDailyFreeUsage(userId);
}

/**
 * Fetch global pricing settings
 */
export async function getPricingSettings(): Promise<{ heygenRate: number; heygen1080pRate: number; heygen2kRate: number; v4CharRate: number; klingRate: number; kling1080pRate: number; autoCaptionRate: number; autoCaptionCostRate: number; autoCaptionFreeCostRate: number; autoCaptionOverlayRate: number; autoCaptionVideoOverlayRate: number; autoCaptionAiRate: number; autoCaptionAiRegenRate: number; autoCaptionAiRegenCostRate: number }> {
  try {
    const pricingRef = doc(db, 'settings', 'pricing');
    const snap = await safeGetDoc(pricingRef);
    if (snap.exists()) {
      const data = (snap.data() as any) || {};
      const hRate = typeof data.heygenRate === 'number' && data.heygenRate > 0 && data.heygenRate < 50 ? data.heygenRate : 2.95;
      const h1080Rate = typeof data.heygen1080pRate === 'number' && data.heygen1080pRate > 0 && data.heygen1080pRate < 100 ? data.heygen1080pRate : 7.63;
      const h2kRate = typeof data.heygen2kRate === 'number' && data.heygen2kRate > 0 && data.heygen2kRate < 150 ? data.heygen2kRate : 13.35;
      const vRate = typeof data.v4CharRate === 'number' && data.v4CharRate > 0 && data.v4CharRate < 100 ? data.v4CharRate : 7.2;
      const kRate = typeof data.klingRate === 'number' && data.klingRate > 0 && data.klingRate < 100 ? data.klingRate : 17.6;
      const k1080Rate = typeof data.kling1080pRate === 'number' && data.kling1080pRate > 0 && data.kling1080pRate < 150 ? data.kling1080pRate : 26.4;
      const acRate = typeof data.autoCaptionRate === 'number' && data.autoCaptionRate >= 0 && data.autoCaptionRate < 50 ? data.autoCaptionRate : 0.15;
      const acCostRate = typeof data.autoCaptionCostRate === 'number' && data.autoCaptionCostRate >= 0 && data.autoCaptionCostRate < 50 ? data.autoCaptionCostRate : 0.07;
      const acFreeCostRate = typeof data.autoCaptionFreeCostRate === 'number' && data.autoCaptionFreeCostRate >= 0 && data.autoCaptionFreeCostRate < 50 ? data.autoCaptionFreeCostRate : 0.016;
      const acOverlayRate = typeof data.autoCaptionOverlayRate === 'number' && data.autoCaptionOverlayRate >= 0 && data.autoCaptionOverlayRate < 50 ? data.autoCaptionOverlayRate : 0;
      const acVideoOverlayRate = typeof data.autoCaptionVideoOverlayRate === 'number' && data.autoCaptionVideoOverlayRate >= 0 && data.autoCaptionVideoOverlayRate < 50 ? data.autoCaptionVideoOverlayRate : 0;
      const acAiRate = typeof data.autoCaptionAiRate === 'number' && data.autoCaptionAiRate >= 0 && data.autoCaptionAiRate < 50 ? data.autoCaptionAiRate : 3.00;
      const acAiRegenRate = typeof data.autoCaptionAiRegenRate === 'number' && data.autoCaptionAiRegenRate >= 0 && data.autoCaptionAiRegenRate < 100 ? data.autoCaptionAiRegenRate : 2;
      const acAiRegenCostRate = typeof data.autoCaptionAiRegenCostRate === 'number' && data.autoCaptionAiRegenCostRate >= 0 && data.autoCaptionAiRegenCostRate < 100 ? data.autoCaptionAiRegenCostRate : 1.2;
      return {
        heygenRate: hRate,
        heygen1080pRate: h1080Rate,
        heygen2kRate: h2kRate,
        v4CharRate: vRate,
        klingRate: kRate,
        kling1080pRate: k1080Rate,
        autoCaptionRate: acRate,
        autoCaptionCostRate: acCostRate,
        autoCaptionFreeCostRate: acFreeCostRate,
        autoCaptionOverlayRate: acOverlayRate,
        autoCaptionVideoOverlayRate: acVideoOverlayRate,
        autoCaptionAiRate: acAiRate,
        autoCaptionAiRegenRate: acAiRegenRate,
        autoCaptionAiRegenCostRate: acAiRegenCostRate,
      };
    }
  } catch (e) {
    console.warn('Get pricing error:', e);
  }
  return { heygenRate: 2.95, heygen1080pRate: 7.63, heygen2kRate: 13.35, v4CharRate: 7.2, klingRate: 17.6, kling1080pRate: 26.4, autoCaptionRate: 0.15, autoCaptionCostRate: 0.07, autoCaptionFreeCostRate: 0.016, autoCaptionOverlayRate: 0, autoCaptionVideoOverlayRate: 0, autoCaptionAiRate: 3.00, autoCaptionAiRegenRate: 2, autoCaptionAiRegenCostRate: 1.2 };
}

export interface GenerationHistoryRecord {
  id: string;
  type: 'voice' | 'video' | 'character_replace' | 'auto_caption';
  model: string;
  userId: string;
  userEmail: string;
  chars?: number;
  duration?: number;
  cost: number;
  charge: number;
  profit: number;
  isPaid: boolean;
  errorCode?: string;
  errorMessage?: string;
  errorStage?: string;
  createdAt: string;
  status: 'completed' | 'failed';
}

/**
 * Save generation history with cost/profit and diagnostic error details
 */
export async function saveGenerationHistory(record: Omit<GenerationHistoryRecord, 'createdAt'>): Promise<void> {
  try {
    const historyRef = doc(collection(db, 'generation_history'));
    const cleanPayload: Record<string, any> = {
      id: record.id,
      type: record.type,
      model: record.model,
      userId: record.userId,
      userEmail: record.userEmail || '',
      cost: Number(record.cost) || 0,
      charge: Number(record.charge) || 0,
      profit: Number(record.profit) || 0,
      isPaid: Boolean(record.isPaid),
      status: record.status,
      createdAt: new Date().toISOString(),
    };
    if (typeof record.chars === 'number') cleanPayload.chars = record.chars;
    if (typeof record.duration === 'number') cleanPayload.duration = record.duration;
    if (record.errorCode) cleanPayload.errorCode = String(record.errorCode).slice(0, 80);
    if (record.errorMessage) cleanPayload.errorMessage = String(record.errorMessage).slice(0, 500);
    if (record.errorStage) cleanPayload.errorStage = String(record.errorStage).slice(0, 40);

    await setDoc(historyRef, cleanPayload);
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, 'generation_history');
  }
}

export const CURRENT_VERIFIED_FACE_VERSION = 2;
export const VERIFIED_FACE_EVENT = 'playvear_verified_face_changed';

export interface VerifiedFaceData {
  faceDataUrl: string;
  faceLeftDataUrl?: string;
  faceRightDataUrl?: string;
  verifiedAt: string;
  livenessCode: string;
  isVerified: boolean;
  verificationVersion?: number;
}

/**
 * Extracts all available verified reference angle URLs (Front, Left, Right) from VerifiedFaceData.
 * Seamlessly supports both new 3-angle profiles and legacy 1-angle profiles.
 */
export function getVerifiedFaceReferenceUrls(
  face: VerifiedFaceData | null | undefined
): string[] {
  if (!face || !face.faceDataUrl) return [];
  const urls: string[] = [face.faceDataUrl];
  if (typeof face.faceLeftDataUrl === 'string' && face.faceLeftDataUrl.length > 0) {
    urls.push(face.faceLeftDataUrl);
  }
  if (typeof face.faceRightDataUrl === 'string' && face.faceRightDataUrl.length > 0) {
    urls.push(face.faceRightDataUrl);
  }
  return urls;
}

function broadcastVerifiedFaceChange(userId: string, face: VerifiedFaceData | null): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(VERIFIED_FACE_EVENT, { detail: { userId, face } })
    );
  }
}

export const VERIFIED_AVATARS_EVENT = 'playvear_verified_avatars_changed';

export interface VerifiedAvatarSlotRecord {
  url: string;
  token: string;
  verifiedAt: string;
}

export interface UserVerifiedAvatarsData {
  activeMode?: 'multi_scene' | 'single_scene';
  single?: VerifiedAvatarSlotRecord;
  scene1?: VerifiedAvatarSlotRecord;
  scene2?: VerifiedAvatarSlotRecord;
  scene3?: VerifiedAvatarSlotRecord;
  scene4?: VerifiedAvatarSlotRecord;
  updatedAt: string;
}

/**
 * Returns the active Firebase Auth ID token for authenticated server requests.
 */
export async function getFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  try {
    if (!auth.currentUser) return null;
    return await auth.currentUser.getIdToken(forceRefresh);
  } catch (e) {
    console.warn('Could not obtain Firebase ID token:', e);
    return null;
  }
}

function broadcastVerifiedAvatarsChange(
  userId: string,
  avatars: UserVerifiedAvatarsData | null
): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(VERIFIED_AVATARS_EVENT, { detail: { userId, avatars } })
    );
  }
}

function sanitizeAvatarSlot(slot: any): VerifiedAvatarSlotRecord | undefined {
  if (!slot || typeof slot !== 'object') return undefined;
  const url = typeof slot.url === 'string' ? slot.url.trim() : '';
  const token = typeof slot.token === 'string' ? slot.token.trim() : '';
  const verifiedAt = typeof slot.verifiedAt === 'string' ? slot.verifiedAt.trim() : '';
  if (
    url.length <= 10 ||
    url.length > 512 ||
    !url.startsWith('https://') ||
    token.length <= 20 ||
    token.length > 1600
  ) {
    return undefined;
  }
  return {
    url,
    token,
    verifiedAt: (verifiedAt || new Date().toISOString()).slice(0, 64),
  };
}

function sanitizeVerifiedAvatarsPayload(
  data: Partial<UserVerifiedAvatarsData> | null | undefined
): UserVerifiedAvatarsData {
  const clean: UserVerifiedAvatarsData = {
    updatedAt: String(data?.updatedAt || new Date().toISOString()).slice(0, 64),
  };
  if (data?.activeMode === 'multi_scene' || data?.activeMode === 'single_scene') {
    clean.activeMode = data.activeMode;
  }
  const s = sanitizeAvatarSlot(data?.single);
  if (s) clean.single = s;
  const s1 = sanitizeAvatarSlot(data?.scene1);
  if (s1) clean.scene1 = s1;
  const s2 = sanitizeAvatarSlot(data?.scene2);
  if (s2) clean.scene2 = s2;
  const s3 = sanitizeAvatarSlot(data?.scene3);
  if (s3) clean.scene3 = s3;
  const s4 = sanitizeAvatarSlot(data?.scene4);
  if (s4) clean.scene4 = s4;
  return clean;
}

export async function clearUserVerifiedAvatars(userId: string): Promise<void> {
  if (!userId) return;
  try {
    localStorage.removeItem(`playvear_verified_avatars_${userId}`);
  } catch {}
  try {
    if (auth.currentUser?.uid === userId) {
      const userDocRef = doc(db, 'users', userId);
      await updateDoc(userDocRef, { verifiedAvatars: deleteField() });
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `users/${userId}`);
  }
  broadcastVerifiedAvatarsChange(userId, null);
}

export async function saveUserVerifiedAvatars(
  userId: string,
  data: Partial<UserVerifiedAvatarsData>
): Promise<UserVerifiedAvatarsData> {
  const cleanPayload = sanitizeVerifiedAvatarsPayload({
    ...data,
    updatedAt: new Date().toISOString(),
  });
  if (!userId) return cleanPayload;

  try {
    localStorage.setItem(`playvear_verified_avatars_${userId}`, JSON.stringify(cleanPayload));
  } catch {}

  try {
    if (auth.currentUser?.uid === userId) {
      const userDocRef = doc(db, 'users', userId);
      await updateDoc(userDocRef, { verifiedAvatars: cleanPayload });
    }
  } catch (e) {
    try {
      if (auth.currentUser?.uid === userId) {
        const userDocRef = doc(db, 'users', userId);
        await setDoc(userDocRef, { verifiedAvatars: cleanPayload }, { merge: true });
      }
    } catch (fallbackErr) {
      handleFirestoreError(fallbackErr, OperationType.UPDATE, `users/${userId}`);
    }
  }

  broadcastVerifiedAvatarsChange(userId, cleanPayload);
  return cleanPayload;
}

export async function getUserVerifiedAvatars(
  userId: string
): Promise<UserVerifiedAvatarsData | null> {
  if (!userId) return null;

  let localAvatars: UserVerifiedAvatarsData | null = null;
  try {
    const raw = localStorage.getItem(`playvear_verified_avatars_${userId}`);
    if (raw) {
      localAvatars = sanitizeVerifiedAvatarsPayload(JSON.parse(raw));
    }
  } catch {}

  try {
    if (auth.currentUser?.uid === userId) {
      const userDocRef = doc(db, 'users', userId);
      const snap = await safeGetDoc(userDocRef);
      if (snap.exists()) {
        const data = snap.data() as any;
        if (data?.verifiedAvatars && typeof data.verifiedAvatars === 'object') {
          const clean = sanitizeVerifiedAvatarsPayload(data.verifiedAvatars);
          try {
            localStorage.setItem(`playvear_verified_avatars_${userId}`, JSON.stringify(clean));
          } catch {}
          return clean;
        }
      }
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, `users/${userId}`);
  }

  return localAvatars;
}

export const VERIFIED_CR_AVATARS_EVENT = 'playvear_verified_cr_avatars_changed';

export interface UserVerifiedCharacterReplaceAvatarsData {
  slot1?: VerifiedAvatarSlotRecord;
  slot2?: VerifiedAvatarSlotRecord;
  slot3?: VerifiedAvatarSlotRecord;
  slot4?: VerifiedAvatarSlotRecord;
  updatedAt: string;
}

function broadcastVerifiedCrAvatarsChange(
  userId: string,
  avatars: UserVerifiedCharacterReplaceAvatarsData | null
): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(VERIFIED_CR_AVATARS_EVENT, { detail: { userId, avatars } })
    );
  }
}

function sanitizeVerifiedCrAvatarsPayload(
  data: Partial<UserVerifiedCharacterReplaceAvatarsData> | null | undefined
): UserVerifiedCharacterReplaceAvatarsData {
  const clean: UserVerifiedCharacterReplaceAvatarsData = {
    updatedAt: String(data?.updatedAt || new Date().toISOString()).slice(0, 64),
  };
  const s1 = sanitizeAvatarSlot(data?.slot1);
  if (s1) clean.slot1 = s1;
  const s2 = sanitizeAvatarSlot(data?.slot2);
  if (s2) clean.slot2 = s2;
  const s3 = sanitizeAvatarSlot(data?.slot3);
  if (s3) clean.slot3 = s3;
  const s4 = sanitizeAvatarSlot(data?.slot4);
  if (s4) clean.slot4 = s4;
  return clean;
}

export async function clearUserVerifiedCharacterReplaceAvatars(userId: string): Promise<void> {
  if (!userId) return;
  try {
    localStorage.removeItem(`playvear_verified_cr_avatars_${userId}`);
  } catch {}
  try {
    if (auth.currentUser?.uid === userId) {
      const userDocRef = doc(db, 'users', userId);
      await updateDoc(userDocRef, { verifiedCharacterReplaceAvatars: deleteField() });
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `users/${userId}`);
  }
  broadcastVerifiedCrAvatarsChange(userId, null);
}

export async function saveUserVerifiedCharacterReplaceAvatars(
  userId: string,
  data: Partial<UserVerifiedCharacterReplaceAvatarsData>
): Promise<UserVerifiedCharacterReplaceAvatarsData> {
  const cleanPayload = sanitizeVerifiedCrAvatarsPayload({
    ...data,
    updatedAt: new Date().toISOString(),
  });
  if (!userId) return cleanPayload;

  try {
    localStorage.setItem(`playvear_verified_cr_avatars_${userId}`, JSON.stringify(cleanPayload));
  } catch {}

  try {
    if (auth.currentUser?.uid === userId) {
      const userDocRef = doc(db, 'users', userId);
      await updateDoc(userDocRef, { verifiedCharacterReplaceAvatars: cleanPayload });
    }
  } catch {
    try {
      if (auth.currentUser?.uid === userId) {
        const userDocRef = doc(db, 'users', userId);
        await setDoc(userDocRef, { verifiedCharacterReplaceAvatars: cleanPayload }, { merge: true });
      }
    } catch (fallbackErr) {
      handleFirestoreError(fallbackErr, OperationType.UPDATE, `users/${userId}`);
    }
  }

  broadcastVerifiedCrAvatarsChange(userId, cleanPayload);
  return cleanPayload;
}

export async function getUserVerifiedCharacterReplaceAvatars(
  userId: string
): Promise<UserVerifiedCharacterReplaceAvatarsData | null> {
  if (!userId) return null;

  let localAvatars: UserVerifiedCharacterReplaceAvatarsData | null = null;
  try {
    const raw = localStorage.getItem(`playvear_verified_cr_avatars_${userId}`);
    if (raw) {
      localAvatars = sanitizeVerifiedCrAvatarsPayload(JSON.parse(raw));
    }
  } catch {}

  try {
    if (auth.currentUser?.uid === userId) {
      const userDocRef = doc(db, 'users', userId);
      const snap = await safeGetDoc(userDocRef);
      if (snap.exists()) {
        const data = snap.data() as any;
        if (
          data?.verifiedCharacterReplaceAvatars &&
          typeof data.verifiedCharacterReplaceAvatars === 'object'
        ) {
          const clean = sanitizeVerifiedCrAvatarsPayload(data.verifiedCharacterReplaceAvatars);
          try {
            localStorage.setItem(
              `playvear_verified_cr_avatars_${userId}`,
              JSON.stringify(clean)
            );
          } catch {}
          return clean;
        }
      }
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, `users/${userId}`);
  }

  return localAvatars;
}

/**
 * Permanently delete user's saved biometric face verification data from both localStorage and Firestore
 */
export async function clearUserVerifiedFace(userId: string): Promise<void> {
  if (!userId) return;
  try {
    localStorage.removeItem(`playvear_verified_face_${userId}`);
    localStorage.removeItem(`playvear_verified_avatars_${userId}`);
    localStorage.removeItem(`playvear_verified_cr_avatars_${userId}`);
  } catch {}
  try {
    const userDocRef = doc(db, 'users', userId);
    await updateDoc(userDocRef, {
      verifiedFace: deleteField(),
      verifiedAvatars: deleteField(),
      verifiedCharacterReplaceAvatars: deleteField(),
    });
  } catch (e) {
    console.warn('Error clearing verified face in Firestore:', e);
  }
  broadcastVerifiedFaceChange(userId, null);
  broadcastVerifiedAvatarsChange(userId, null);
  broadcastVerifiedCrAvatarsChange(userId, null);
}

/**
 * Save user biometric verified live face snapshot(s) (Front + optional Left & Right angles)
 * in Firestore and localStorage, respecting Firestore size and schema constraints.
 */
export async function saveUserVerifiedFace(userId: string, data: VerifiedFaceData): Promise<void> {
  if (!userId) return;
  const payload: VerifiedFaceData = {
    faceDataUrl: data.faceDataUrl,
    verifiedAt: String(data.verifiedAt || new Date().toISOString()).slice(0, 64),
    livenessCode: String(data.livenessCode || '3-Angle Consent').slice(0, 38),
    isVerified: data.isVerified === true,
    verificationVersion: CURRENT_VERIFIED_FACE_VERSION,
  };
  if (
    typeof data.faceLeftDataUrl === 'string' &&
    data.faceLeftDataUrl.length > 0 &&
    data.faceLeftDataUrl.length <= 245000
  ) {
    payload.faceLeftDataUrl = data.faceLeftDataUrl;
  }
  if (
    typeof data.faceRightDataUrl === 'string' &&
    data.faceRightDataUrl.length > 0 &&
    data.faceRightDataUrl.length <= 245000
  ) {
    payload.faceRightDataUrl = data.faceRightDataUrl;
  }
  try {
    const userDocRef = doc(db, 'users', userId);
    await setDoc(userDocRef, { verifiedFace: payload }, { merge: true });
    try {
      localStorage.setItem(`playvear_verified_face_${userId}`, JSON.stringify(payload));
    } catch {}
    broadcastVerifiedFaceChange(userId, payload);
  } catch (e) {
    console.warn('Error saving verified face:', e);
    throw e;
  }
}

/**
 * Get user biometric verified live face data.
 * Automatically purges legacy pre-reset face data (missing current verificationVersion)
 * from both localStorage and Firestore so the user can complete a clean fresh verification.
 */
export async function getUserVerifiedFace(userId: string): Promise<VerifiedFaceData | null> {
  if (!userId) return null;

  let hasLegacyLocal = false;
  try {
    const local = localStorage.getItem(`playvear_verified_face_${userId}`);
    if (local) {
      const parsed = JSON.parse(local);
      if (parsed && parsed.isVerified && parsed.faceDataUrl) {
        if (parsed.verificationVersion === CURRENT_VERIFIED_FACE_VERSION) {
          return parsed as VerifiedFaceData;
        }
        hasLegacyLocal = true;
      }
    }
  } catch {}

  if (hasLegacyLocal) {
    await clearUserVerifiedFace(userId);
    return null;
  }

  try {
    const userDocRef = doc(db, 'users', userId);
    const snap = await safeGetDoc(userDocRef);
    if (snap.exists()) {
      const data = snap.data() as any;
      if (data?.verifiedFace) {
        if (
          data.verifiedFace.isVerified &&
          data.verifiedFace.faceDataUrl &&
          data.verifiedFace.verificationVersion === CURRENT_VERIFIED_FACE_VERSION
        ) {
          try {
            localStorage.setItem(
              `playvear_verified_face_${userId}`,
              JSON.stringify(data.verifiedFace)
            );
          } catch {}
          return data.verifiedFace as VerifiedFaceData;
        }
    // Legacy or incomplete face verification data found in Firestore -> delete it cleanly
        await clearUserVerifiedFace(userId);
        return null;
      }
    }
  } catch (e) {
    console.warn('Error fetching verified face:', e);
  }
  return null;
}

// ==================== ACCESS PASS SYSTEM ====================

export type AccessPassPlanId = 'free' | '1_month' | '3_months' | '6_months';
export type PaidAccessPassPlanId = '1_month' | '3_months' | '6_months';
export type AccessPassTierRank = 0 | 1 | 2 | 3;

export function getPlanTierRank(plan: AccessPassPlanId): AccessPassTierRank {
  if (plan === '6_months') return 3;
  if (plan === '3_months') return 2;
  if (plan === '1_month') return 1;
  return 0;
}

export interface AccessPassPlanConfig {
  id: PaidAccessPassPlanId;
  name: string;
  shortName: string;
  durationLabel: string;
  days: number;
  regularCredits: number;
  offerCredits: number;
  savingsBadge: string;
  highlight?: boolean;
}

export const ACCESS_PASS_PLANS: Record<PaidAccessPassPlanId, AccessPassPlanConfig> = {
  '1_month': {
    id: '1_month',
    name: '1 Month Access Pass',
    shortName: '1 Month',
    durationLabel: '30 Days',
    days: 30,
    regularCredits: 100,
    offerCredits: 49,
    savingsBadge: 'SAVE 51%',
  },
  '3_months': {
    id: '3_months',
    name: '3 Months Access Pass',
    shortName: '3 Months',
    durationLabel: '90 Days',
    days: 90,
    regularCredits: 200,
    offerCredits: 99,
    savingsBadge: 'POPULAR · 50% OFF',
    highlight: true,
  },
  '6_months': {
    id: '6_months',
    name: '6 Months VIP Access Pass',
    shortName: '6 Months VIP',
    durationLabel: '180 Days',
    days: 180,
    regularCredits: 300,
    offerCredits: 179,
    savingsBadge: 'VIP ALL-ACCESS',
  },
};

export interface AccessPassStatus {
  plan: AccessPassPlanId;
  planLabel: string;
  tierRank: AccessPassTierRank;
  isActive: boolean;
  isExpired: boolean;
  activatedAt: string | null;
  expiresAt: string | null;
  daysRemaining: number;
  hoursRemaining: number;
  remainingLabel: string;
}

export function getAccessPassStatus(
  data?: {
    accessPassPlan?: unknown;
    accessPassActivatedAt?: unknown;
    accessPassExpiresAt?: unknown;
  } | null,
  nowMs = Date.now()
): AccessPassStatus {
  const rawPlan = typeof data?.accessPassPlan === 'string' ? data.accessPassPlan : 'free';
  const plan: AccessPassPlanId =
    rawPlan === '1_month' || rawPlan === '3_months' || rawPlan === '6_months' ? rawPlan : 'free';

  const activatedAt =
    typeof data?.accessPassActivatedAt === 'string' && data.accessPassActivatedAt
      ? data.accessPassActivatedAt
      : null;
  const expiresAt =
    typeof data?.accessPassExpiresAt === 'string' && data.accessPassExpiresAt
      ? data.accessPassExpiresAt
      : null;

  const expiresMs = expiresAt ? new Date(expiresAt).getTime() : 0;
  const hasValidExpiry = Number.isFinite(expiresMs) && expiresMs > 0;
  const diffMs = hasValidExpiry ? expiresMs - nowMs : 0;
  const isActive = plan !== 'free' && hasValidExpiry && diffMs > 0;
  const isExpired = plan !== 'free' && (!hasValidExpiry || diffMs <= 0);

  let planLabel = 'Free Tier';
  if (plan === '1_month') planLabel = '1 Month Access Pass';
  else if (plan === '3_months') planLabel = '3 Months Access Pass';
  else if (plan === '6_months') planLabel = '6 Months VIP Access Pass';

  if (!isActive) {
    return {
      plan: isExpired ? plan : 'free',
      planLabel: isExpired ? `${planLabel} (Expired)` : 'Free Tier',
      tierRank: 0,
      isActive: false,
      isExpired,
      activatedAt,
      expiresAt,
      daysRemaining: 0,
      hoursRemaining: 0,
      remainingLabel: isExpired ? 'Expired' : 'Free Tier',
    };
  }

  const totalHours = Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60)));
  const daysRemaining = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const hoursRemaining = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));

  const remainingLabel =
    daysRemaining > 0
      ? `${daysRemaining}d ${hoursRemaining}h left`
      : `${totalHours}h left`;

  return {
    plan,
    planLabel,
    tierRank: getPlanTierRank(plan),
    isActive: true,
    isExpired: false,
    activatedAt,
    expiresAt,
    daysRemaining,
    hoursRemaining,
    remainingLabel,
  };
}

export interface PurchaseAccessPassResult {
  success: boolean;
  reason?: 'insufficient_credits' | 'not_found' | 'invalid_plan' | 'error';
  previousBalance?: number;
  remainingBalance?: number;
  requiredCredits?: number;
  expiresAt?: string;
}

/**
 * Atomically deducts offerCredits from user's wallet and activates/extends Access Pass.
 * Zero bonus credits are added; Access Pass grants time-based platform access only.
 */
export async function purchaseAccessPassWithCredits(
  userId: string,
  planId: PaidAccessPassPlanId
): Promise<PurchaseAccessPassResult> {
  const plan = ACCESS_PASS_PLANS[planId];
  if (!userId || !plan) {
    return { success: false, reason: 'invalid_plan' };
  }

  const userRef = doc(db, 'users', userId);
  try {
    const txResult = await runTransaction(db, async (tx) => {
      const snap = await tx.get(userRef);
      if (!snap.exists()) {
        return { success: false, reason: 'not_found' as const };
      }
      const data = (snap.data() as any) || {};
      const rawCredits =
        typeof data.credits === 'number'
          ? data.credits
          : typeof data.credit === 'number'
          ? data.credit
          : 0;
      const currentBalance = roundCredits(rawCredits);

      if (currentBalance < plan.offerCredits) {
        return {
          success: false,
          reason: 'insufficient_credits' as const,
          previousBalance: currentBalance,
          remainingBalance: currentBalance,
          requiredCredits: plan.offerCredits,
        };
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const existingExpMs = data.accessPassExpiresAt ? new Date(data.accessPassExpiresAt).getTime() : 0;
      const isCurrentlyActive = Number.isFinite(existingExpMs) && existingExpMs > nowMs;
      const baseMs = isCurrentlyActive ? existingExpMs : nowMs;
      const nextExpiresAt = new Date(baseMs + plan.days * 24 * 60 * 60 * 1000).toISOString();
      const nextActivatedAt =
        isCurrentlyActive && typeof data.accessPassActivatedAt === 'string' && data.accessPassActivatedAt
          ? data.accessPassActivatedAt
          : nowIso;
      const nextBalance = Math.max(0, roundCredits(currentBalance - plan.offerCredits));

      const rawExistingPlan = typeof data.accessPassPlan === 'string' ? data.accessPassPlan : 'free';
      const existingPlan: AccessPassPlanId =
        rawExistingPlan === '1_month' || rawExistingPlan === '3_months' || rawExistingPlan === '6_months'
          ? rawExistingPlan
          : 'free';
      const resolvedPlan: PaidAccessPassPlanId =
        isCurrentlyActive && getPlanTierRank(existingPlan) > getPlanTierRank(plan.id) && existingPlan !== 'free'
          ? existingPlan
          : plan.id;

      tx.update(userRef, {
        credits: nextBalance,
        accessPassPlan: resolvedPlan,
        accessPassActivatedAt: nextActivatedAt,
        accessPassExpiresAt: nextExpiresAt,
        updatedAt: nowIso,
      });

      return {
        success: true,
        previousBalance: currentBalance,
        remainingBalance: nextBalance,
        requiredCredits: plan.offerCredits,
        expiresAt: nextExpiresAt,
      };
    });
    if (typeof txResult.remainingBalance === 'number') {
      broadcastCreditsSync(userId, txResult.remainingBalance);
    }
    return txResult;
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `users/${userId}`);
    return { success: false, reason: 'error' };
  }
}

/**
 * Atomic admin approval for payment_requests.
 * Credits the deposited amount and, if autoAccessPassPlan === '1_month' and resulting balance >= 49,
 * automatically deducts 49 Credits and activates a 30-day 1 Month Access Pass.
 */
export async function approvePaymentRequestWithAccessPass(request: {
  id: string;
  userId: string;
  userEmail: string;
  credits: number;
  autoAccessPassPlan?: string;
}): Promise<{ approved: boolean; autoAccessPassApplied: boolean }> {
  const reqRef = doc(db, 'payment_requests', request.id);
  const userRef = doc(db, 'users', request.userId);
  const passPlan = ACCESS_PASS_PLANS['1_month'];

  return await runTransaction(db, async (tx) => {
    const reqSnap = await tx.get(reqRef);
    if (!reqSnap.exists()) {
      throw new Error('Payment request not found.');
    }
    const reqData = (reqSnap.data() as any) || {};
    if (reqData.status !== 'pending') {
      throw new Error('Payment request has already been processed.');
    }

    const userSnap = await tx.get(userRef);
    const userData = userSnap.exists() ? ((userSnap.data() as any) || {}) : null;
    const rawCredits = userData
      ? typeof userData.credits === 'number'
        ? userData.credits
        : typeof userData.credit === 'number'
        ? userData.credit
        : 0
      : 0;
    const addedCredits = roundCredits(Number(request.credits) || 0);
    let nextCredits = roundCredits(rawCredits + addedCredits);

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const wantsAutoPass =
      (request.autoAccessPassPlan || reqData.autoAccessPassPlan) === '1_month' &&
      nextCredits >= passPlan.offerCredits;

    const userUpdate: Record<string, any> = {
      credits: nextCredits,
      updatedAt: nowIso,
    };

    if (wantsAutoPass) {
      nextCredits = Math.max(0, roundCredits(nextCredits - passPlan.offerCredits));
      const existingExpMs = userData?.accessPassExpiresAt
        ? new Date(userData.accessPassExpiresAt).getTime()
        : 0;
      const isCurrentlyActive = Number.isFinite(existingExpMs) && existingExpMs > nowMs;
      const baseMs = isCurrentlyActive ? existingExpMs : nowMs;
      userUpdate.credits = nextCredits;
      userUpdate.accessPassPlan = passPlan.id;
      userUpdate.accessPassActivatedAt =
        isCurrentlyActive && typeof userData?.accessPassActivatedAt === 'string' && userData.accessPassActivatedAt
          ? userData.accessPassActivatedAt
          : nowIso;
      userUpdate.accessPassExpiresAt = new Date(baseMs + passPlan.days * 24 * 60 * 60 * 1000).toISOString();
    }

    if (userSnap.exists()) {
      tx.update(userRef, userUpdate);
    } else {
      tx.set(userRef, {
        uid: request.userId,
        email: request.userEmail,
        createdAt: nowIso,
        ...userUpdate,
      });
    }

    tx.update(reqRef, {
      status: 'completed',
      autoAccessPassApplied: wantsAutoPass,
      updatedAt: nowIso,
    });

    return {
      approved: true,
      autoAccessPassApplied: wantsAutoPass,
    };
  });
}

/**
 * Admin helper to directly grant, extend, or revoke a user's Access Pass from User Management.
 */
export async function adminUpdateUserAccessPass(
  userId: string,
  action: 'grant_1_month' | 'grant_3_months' | 'grant_6_months' | 'revoke'
): Promise<void> {
  if (!userId) return;
  const userRef = doc(db, 'users', userId);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (action === 'revoke') {
    await updateDoc(userRef, {
      accessPassPlan: 'free',
      accessPassExpiresAt: nowIso,
      updatedAt: nowIso,
    });
    return;
  }

  const planId: PaidAccessPassPlanId =
    action === 'grant_6_months'
      ? '6_months'
      : action === 'grant_3_months'
      ? '3_months'
      : '1_month';
  const plan = ACCESS_PASS_PLANS[planId];

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(userRef);
    const data = snap.exists() ? ((snap.data() as any) || {}) : {};
    const existingExpMs = data.accessPassExpiresAt ? new Date(data.accessPassExpiresAt).getTime() : 0;
    const isCurrentlyActive = Number.isFinite(existingExpMs) && existingExpMs > nowMs;
    const baseMs = isCurrentlyActive ? existingExpMs : nowMs;
    const nextExpiresAt = new Date(baseMs + plan.days * 24 * 60 * 60 * 1000).toISOString();
    const nextActivatedAt =
      isCurrentlyActive && typeof data.accessPassActivatedAt === 'string' && data.accessPassActivatedAt
        ? data.accessPassActivatedAt
        : nowIso;

    tx.update(userRef, {
      accessPassPlan: plan.id,
      accessPassActivatedAt: nextActivatedAt,
      accessPassExpiresAt: nextExpiresAt,
      updatedAt: nowIso,
    });
  });
}


