import React, { useState, useEffect } from 'react';
import { useBackButton } from '../utils/backHandler';
import {
  X,
  RefreshCw,
  Zap,
  CreditCard,
  Settings,
  CheckCircle,
  XCircle,
  Loader2,
  Phone,
  Clock,
  User as UserIcon,
  MoreVertical,
  Search,
  Lock,
  Unlock,
  ChevronLeft,
  ChevronRight,
  Ban,
  BarChart3,
  TrendingUp,
  Calendar,
  DollarSign,
  Filter,
  Users,
  Trash2,
  Database,
  Download,
  Upload,
  FileArchive,
  AlertTriangle,
  ShieldCheck
} from 'lucide-react';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  roundCredits,
  clearUserVerifiedFace,
  approvePaymentRequestWithAccessPass,
  adminUpdateUserAccessPass,
  getAccessPassStatus,
  getFirebaseIdToken,
} from '../lib/firebase';
import {
  BACKUP_COLLECTIONS,
  BackupCollectionName,
  ParsedBackupArchive,
  ExportBackupResult,
  RestoreBackupResult,
  exportFullFirestoreBackupZip,
  inspectBackupZip,
  restoreFullFirestoreBackupZip,
} from '../utils/firestoreBackup';
import { 
  collection, 
  query, 
  onSnapshot, 
  orderBy, 
  doc, 
  updateDoc, 
  increment, 
  getDoc, 
  setDoc, 
  Timestamp, 
  limit, 
  startAfter, 
  getDocs, 
  getCountFromServer,
  getAggregateFromServer,
  sum,
  where
} from 'firebase/firestore';

export interface KeyPoolInfo {
  id: string;
  index: number;
  label: string;
  maskedKey: string;
  source: 'env' | 'custom';
  charCountUsed: number;
  maxCharsLimit: number;
  status: 'active' | 'standby' | 'exhausted' | 'rate_limited' | 'error';
  lastUsedAt: string | null;
  errorMessage?: string;
  accountEmail?: string;
  accountDetails?: string;
  customVoicesCount?: number;
  adminKeyMasked?: string;
  cachedCredits?: any;
}

export interface RotatorStatusPayload {
  totalKeys: number;
  activeKeyIndex: number;
  totalCharsUsed: number;
  totalCapacity: number;
  remainingChars: number;
  hasPaidKey?: boolean;
  paidKey?: KeyPoolInfo | null;
  keys: KeyPoolInfo[];
}

export interface AdminPanelModalProps {
  isOpen: boolean;
  onClose: () => void;
  paidApiKey?: string;
  onSavePaidApiKey?: (key: string) => void;
  userEmail?: string;
}

interface ParsedCreditInfo {
  text: string;
  used?: string;
  percent?: number;
  isError?: boolean;
}

interface PaymentRequest {
  id: string;
  userId: string;
  userEmail: string;
  amount: number;
  credits: number;
  method: 'bkash' | 'nagad' | 'rocket';
  transactionId: string;
  autoAccessPassPlan?: '1_month';
  autoAccessPassApplied?: boolean;
  status: 'pending' | 'completed' | 'rejected' | 'approved';
  createdAt: any;
}

function parseCredits(data: any): ParsedCreditInfo {
  if (!data) return { text: '' };
  if (typeof data === 'string') return { text: data };
  if (typeof data.remaining === 'string') {
    return {
      text: data.remaining,
      used: data.used || (typeof data.totalUsedCredits === 'number' ? `${data.totalUsedCredits.toLocaleString()} used` : undefined),
      percent: typeof data.remainingPercent === 'number' ? data.remainingPercent : undefined,
    };
  }
  if (typeof data.remainingCredits === 'number') {
    return {
      text: `${data.remainingCredits.toLocaleString()} credits remaining`,
      used: typeof data.totalUsedCredits === 'number' ? `${data.totalUsedCredits.toLocaleString()} used` : undefined,
    };
  }
  if (typeof data.text === 'string') {
    return {
      text: data.text,
      used: data.used,
      percent: data.remainingPercent,
    };
  }
  if (Array.isArray(data.data)) {
    const sum = data.data.reduce((acc: number, b: any) => acc + (Number(b?.credits) || 0), 0);
    const max = 1000000;
    const remaining = Math.max(0, max - sum);
    return {
      text: `${remaining.toLocaleString()} credits remaining`,
      used: `${sum.toLocaleString()} credits used`,
    };
  }
  if (typeof data.totalUsedCredits === 'number') {
    const max = 1000000;
    const remaining = Math.max(0, max - data.totalUsedCredits);
    return {
      text: `${remaining.toLocaleString()} credits remaining`,
      used: `${data.totalUsedCredits.toLocaleString()} credits used`,
    };
  }
  if (typeof data.credits === 'number') {
    return { text: `${data.credits.toLocaleString()} credits remaining` };
  }
  if (typeof data.remaining === 'number') return { text: `$${data.remaining.toFixed(2)} remaining` };
  if (typeof data.balance === 'number') return { text: `$${data.balance.toFixed(2)} balance` };
  if (data.message) return { text: data.message };
  return { text: 'Active' };
}

function formatDate(val: any): string {
  if (!val) return 'N/A';
  if (typeof val === 'string') return new Date(val).toLocaleString();
  if (val.seconds !== undefined) return new Date(val.seconds * 1000).toLocaleString();
  if (val instanceof Date) return val.toLocaleString();
  return 'N/A';
}

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  isOpen,
  onClose,
  paidApiKey = '',
  userEmail = '',
}) => {
  const [activeTab, setActiveTab] = useState<'rotator' | 'payments' | 'business' | 'history' | 'users' | 'settings' | 'backup'>('rotator');
  const [isNavMenuOpen, setIsNavMenuOpen] = useState(false);

  // Backup & Restore States
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [exportProgressMsg, setExportProgressMsg] = useState('');
  const [exportProgressPct, setExportProgressPct] = useState(0);
  const [lastExportResult, setLastExportResult] = useState<ExportBackupResult | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  const [isInspectingZip, setIsInspectingZip] = useState(false);
  const [parsedRestoreArchive, setParsedRestoreArchive] = useState<ParsedBackupArchive | null>(null);
  const [selectedRestoreCollections, setSelectedRestoreCollections] = useState<BackupCollectionName[]>([...BACKUP_COLLECTIONS]);
  const [createEmailMigrationIndex, setCreateEmailMigrationIndex] = useState(true);
  const [showRestoreConfirm, setShowRestoreConfirm] = useState(false);
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);

  useBackButton(isOpen && isNavMenuOpen, () => setIsNavMenuOpen(false), 30);
  useBackButton(isOpen && showRestoreConfirm, () => {
    if (!isRestoringBackup) setShowRestoreConfirm(false);
  }, 40);
  const [restoreProgressMsg, setRestoreProgressMsg] = useState('');
  const [restoreProgressPct, setRestoreProgressPct] = useState(0);
  const [lastRestoreResult, setLastRestoreResult] = useState<RestoreBackupResult | null>(null);
  const [poolData, setPoolData] = useState<RotatorStatusPayload | null>(null);
  const [checkingCreditKey, setCheckingCreditKey] = useState<'paid' | null>(null);

  const [adminKeys, setAdminKeys] = useState<{ [keyIndex: string]: string }>({});
  const [creditResults, setCreditResults] = useState<{ [keyIndex: string]: ParsedCreditInfo }>({});

  const [paidKeyInput, setPaidKeyInput] = useState(paidApiKey);
  const [savedSuccess, setSavedSuccess] = useState(false);

  // Payment Management States
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequest[]>([]);
  const [paymentSettings, setPaymentSettings] = useState<any>({});
  const [pricingSettings, setPricingSettings] = useState<any>({
    heygenRate: 2.95,
    heygen1080pRate: 7.63,
    heygen2kRate: 13.35,
    v4CharRate: 7.2,
    klingRate: 17.6,
    kling1080pRate: 26.4,
    autoCaptionRate: 0.15,
    autoCaptionCostRate: 0.07,
    autoCaptionOverlayRate: 0,
    autoCaptionVideoOverlayRate: 0,
    autoCaptionAiRate: 3.00,
    autoCaptionAiRegenRate: 2,
    autoCaptionAiRegenCostRate: 1.2,
  });
  const [isProcessingAction, setIsProcessingAction] = useState<string | null>(null);
  const [isSavingPricing, setIsSavingPricing] = useState(false);
  const [isSavingPayment, setIsSavingPayment] = useState<string | null>(null);

  // Generation History States
  const [genHistory, setGenHistory] = useState<any[]>([]);
  const [usersList, setUsersList] = useState<any[]>([]);
  const [historySubTab, setHistorySubTab] = useState<'voice' | 'video' | 'character_replace' | 'auto_caption'>('voice');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'failed'>('all');
  const [profitChartFilter, setProfitChartFilter] = useState<'all' | 'voice' | 'video' | 'auto_caption'>('all');

  // Payment Pagination & Treasury States
  const [allPaymentRequests, setAllPaymentRequests] = useState<PaymentRequest[]>([]);
  const [pendingPaymentAction, setPendingPaymentAction] = useState<{
    type: 'approve' | 'reject';
    request: PaymentRequest;
  } | null>(null);
  const [treasurySubTab, setTreasurySubTab] = useState<'pending' | 'approved' | 'rejected' | 'chart'>('pending');
  const [treasuryChartFilter, setTreasuryChartFilter] = useState<'approved' | 'rejected' | 'all'>('approved');
  const [paymentPage, setPaymentPage] = useState(1);
  const [lastPaymentDoc, setLastPaymentDoc] = useState<any>(null);
  const [firstPaymentDoc, setFirstPaymentDoc] = useState<any>(null);
  const [paymentStack, setPaymentDocsStack] = useState<any[]>([]); // Stores the first doc of each visited page
  const [hasMorePayments, setHasMorePayments] = useState(true);
  const [isLoadingPayments, setIsLoadingPayments] = useState(false);
  const [totalIncomeState, setTotalIncomeState] = useState(0);

  // Users Tab States
  const [userSearchTerm, setUserSearchTerm] = useState('');
  const [userDirectorySort, setUserDirectorySort] = useState<'recent' | 'balance_desc'>('recent');
  const [userPage, setUserPage] = useState(1);
  const usersPerPage = 20;

  const getUserCreditBalance = (u: any): number =>
    roundCredits(Number(u?.credits ?? u?.credit ?? 0) || 0);

  const toEpochMs = (val: any): number => {
    if (!val) return 0;
    if (typeof val?.toMillis === 'function') return val.toMillis();
    if (typeof val?.seconds === 'number') return val.seconds * 1000;
    const ms = new Date(val).getTime();
    return Number.isFinite(ms) ? ms : 0;
  };

  // Calculate Income
  const totalHistoryProfit = genHistory
    .reduce((sum, h) => sum + (Number(h.profit) || 0), 0);

  // Monthly Treasury Aggregation helper with Gateway Breakdown
  const getTreasuryMonthlyData = () => {
    const map: Record<string, {
      month: string;
      rawDate: Date;
      approved: number;
      approvedCount: number;
      rejected: number;
      rejectedCount: number;
      bkashApproved: number;
      nagadApproved: number;
      rocketApproved: number;
    }> = {};

    allPaymentRequests.forEach((req) => {
      let d: Date;
      if (req.createdAt && typeof (req.createdAt as any).toDate === 'function') {
        d = (req.createdAt as any).toDate();
      } else if (req.createdAt) {
        d = new Date(req.createdAt);
      } else {
        d = new Date();
      }
      if (isNaN(d.getTime())) return;

      const monthKey = d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
      if (!map[monthKey]) {
        map[monthKey] = {
          month: monthKey,
          rawDate: new Date(d.getFullYear(), d.getMonth(), 1),
          approved: 0,
          approvedCount: 0,
          rejected: 0,
          rejectedCount: 0,
          bkashApproved: 0,
          nagadApproved: 0,
          rocketApproved: 0,
        };
      }

      const amt = Number(req.amount) || 0;
      const methodKey = (req.method || '').toLowerCase();

      if (req.status === 'completed' || req.status === 'approved') {
        map[monthKey].approved += amt;
        map[monthKey].approvedCount += 1;
        if (methodKey === 'bkash') map[monthKey].bkashApproved += amt;
        else if (methodKey === 'nagad') map[monthKey].nagadApproved += amt;
        else if (methodKey === 'rocket') map[monthKey].rocketApproved += amt;
      } else if (req.status === 'rejected') {
        map[monthKey].rejected += amt;
        map[monthKey].rejectedCount += 1;
      }
    });

    return Object.values(map).sort((a, b) => b.rawDate.getTime() - a.rawDate.getTime());
  };

  const loadStoredAdminKeys = () => {
    const loaded: { [idx: string]: string } = {};
    try {
      const paidVal = localStorage.getItem(`playvear_admin_key_paid`) || localStorage.getItem(`playvear_admin_key_0`);
      if (paidVal) {
        loaded['paid'] = paidVal;
        loaded['0'] = paidVal;
      }
    } catch (e) {}
    setAdminKeys(loaded);
  };

  const fetchPoolStatus = async () => {
    try {
      const idToken = await getFirebaseIdToken();
      const res = await fetch('/api/cartesia-rotator/status', {
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
      });
      if (res.ok) {
        const data: RotatorStatusPayload = await res.json();
        setPoolData(data);
        const preloadedCredits: { [idx: string]: ParsedCreditInfo } = {};
        if (data.paidKey?.cachedCredits) {
          const parsedPaid = parseCredits(data.paidKey.cachedCredits);
          if (parsedPaid?.text) {
            preloadedCredits['paid'] = parsedPaid;
            preloadedCredits['0'] = parsedPaid;
          }
        }
        setCreditResults((prev) => ({ ...preloadedCredits, ...prev }));
      }
    } catch (err) {
      console.warn('Failed to fetch paid key status:', err);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadStoredAdminKeys();
      fetchPoolStatus();
      setPaidKeyInput(paidApiKey);

      const isAdmin =
        userEmail === 'vortexesports150@gmail.com' &&
        auth.currentUser?.email === 'vortexesports150@gmail.com' &&
        auth.currentUser?.emailVerified === true;

      let unsubscribePayments: (() => void) | undefined;
      let unsubscribeSettings: (() => void) | undefined;
      let unsubscribePricing: (() => void) | undefined;
      let unsubscribeHistory: (() => void) | undefined;
      let unsubscribeUsers: (() => void) | undefined;

      if (isAdmin) {
        // Initial Fetch for Payments (First Page)
        fetchPayments('first');
        fetchTotalIncome();

        // Payment Requests Realtime Listener for Treasury Subtabs & Monthly Chart
        unsubscribePayments = onSnapshot(
          query(collection(db, 'payment_requests'), orderBy('createdAt', 'desc')),
          (snapshot) => {
            const items = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as PaymentRequest));
            setAllPaymentRequests(items);
          },
          (error) => {
            handleFirestoreError(error, OperationType.LIST, 'payment_requests');
          }
        );

        // Generation History Listener - Only for Admin
        unsubscribeHistory = onSnapshot(
          query(collection(db, 'generation_history'), orderBy('createdAt', 'desc')),
          (snapshot) => {
            setGenHistory(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
          },
          (error) => {
            handleFirestoreError(error, OperationType.LIST, 'generation_history');
          }
        );

        // Users Listener - Only for Admin
        unsubscribeUsers = onSnapshot(
          collection(db, 'users'),
          (snapshot) => {
            setUsersList(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
          },
          (error) => {
            handleFirestoreError(error, OperationType.LIST, 'users');
          }
        );
      }

      // Settings Listener - Available for all signed in users (for viewing payment numbers)
      unsubscribeSettings = onSnapshot(
        doc(db, 'settings', 'payment'),
        (docSnap) => {
          if (docSnap.exists()) setPaymentSettings(docSnap.data());
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, 'settings/payment');
        }
      );

      // Pricing Listener
      unsubscribePricing = onSnapshot(
        doc(db, 'settings', 'pricing'),
        (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data();
            const hRate = typeof data?.heygenRate === 'number' && data.heygenRate > 0 && data.heygenRate < 50 ? data.heygenRate : 2.95;
            const h1080Rate = typeof data?.heygen1080pRate === 'number' && data.heygen1080pRate > 0 && data.heygen1080pRate < 100 ? data.heygen1080pRate : 7.63;
            const h2kRate = typeof data?.heygen2kRate === 'number' && data.heygen2kRate > 0 && data.heygen2kRate < 150 ? data.heygen2kRate : 13.35;
            const vRate = typeof data?.v4CharRate === 'number' && data.v4CharRate > 0 && data.v4CharRate < 100 ? data.v4CharRate : 7.2;
            const kRate = typeof data?.klingRate === 'number' && data.klingRate > 0 && data.klingRate < 100 ? data.klingRate : 17.6;
            const k1080Rate = typeof data?.kling1080pRate === 'number' && data.kling1080pRate > 0 && data.kling1080pRate < 150 ? data.kling1080pRate : 26.4;
            const acRate = typeof data?.autoCaptionRate === 'number' && data.autoCaptionRate >= 0 && data.autoCaptionRate < 50 ? data.autoCaptionRate : 0.15;
            const acCostRate = typeof data?.autoCaptionCostRate === 'number' && data.autoCaptionCostRate >= 0 && data.autoCaptionCostRate < 50 ? data.autoCaptionCostRate : 0.07;
            const acOverlayRate = typeof data?.autoCaptionOverlayRate === 'number' && data.autoCaptionOverlayRate >= 0 && data.autoCaptionOverlayRate < 50 ? data.autoCaptionOverlayRate : 0;
            const acVideoOverlayRate = typeof data?.autoCaptionVideoOverlayRate === 'number' && data.autoCaptionVideoOverlayRate >= 0 && data.autoCaptionVideoOverlayRate < 50 ? data.autoCaptionVideoOverlayRate : 0;
            const acAiRate = typeof data?.autoCaptionAiRate === 'number' && data.autoCaptionAiRate >= 0 && data.autoCaptionAiRate < 50 ? data.autoCaptionAiRate : 3.00;
            const acAiRegenRate = typeof data?.autoCaptionAiRegenRate === 'number' && data.autoCaptionAiRegenRate >= 0 && data.autoCaptionAiRegenRate < 100 ? data.autoCaptionAiRegenRate : 2;
            const acAiRegenCostRate = typeof data?.autoCaptionAiRegenCostRate === 'number' && data.autoCaptionAiRegenCostRate >= 0 && data.autoCaptionAiRegenCostRate < 100 ? data.autoCaptionAiRegenCostRate : 1.2;
            setPricingSettings({
            heygenRate: hRate,
            heygen1080pRate: h1080Rate,
            heygen2kRate: h2kRate,
            v4CharRate: vRate,
            klingRate: kRate,
            kling1080pRate: k1080Rate,
            autoCaptionRate: acRate,
            autoCaptionCostRate: acCostRate,
            autoCaptionOverlayRate: acOverlayRate,
            autoCaptionVideoOverlayRate: acVideoOverlayRate,
            autoCaptionAiRate: acAiRate,
            autoCaptionAiRegenRate: acAiRegenRate,
            autoCaptionAiRegenCostRate: acAiRegenCostRate,
          });
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'settings/pricing');
      }
    );

      const timer = setTimeout(() => handleCheckCredits('paid'), 50);
      return () => {
        clearTimeout(timer);
        if (unsubscribePayments) unsubscribePayments();
        if (unsubscribeSettings) unsubscribeSettings();
        if (unsubscribePricing) unsubscribePricing();
        if (unsubscribeHistory) unsubscribeHistory();
        if (unsubscribeUsers) unsubscribeUsers();
      };
    }
  }, [isOpen, paidApiKey, userEmail]);

  const handleAdminKeyChange = (indexKey: string, value: string) => {
    setAdminKeys((prev) => ({
      ...prev,
      [indexKey]: value,
      ...(indexKey === 'paid' ? { '0': value } : {}),
      ...(indexKey === '0' ? { 'paid': value } : {}),
    }));
    try {
      localStorage.setItem(`playvear_admin_key_${indexKey}`, value.trim());
      if (indexKey === 'paid') localStorage.setItem(`playvear_admin_key_0`, value.trim());
      if (indexKey === '0') localStorage.setItem(`playvear_admin_key_paid`, value.trim());
    } catch (e) {}
  };

  const handleCheckCredits = async (keyIdentifier: 'paid') => {
    const stringKey = String(keyIdentifier);
    let adminKeyToUse = (adminKeys[stringKey] || '').trim();
    if (!adminKeyToUse) adminKeyToUse = (adminKeys['0'] || '').trim();
    if (!adminKeyToUse && paidKeyInput.trim().startsWith('sk_car_admin_')) adminKeyToUse = paidKeyInput.trim();
    setCheckingCreditKey(keyIdentifier);
    try {
      const idToken = await getFirebaseIdToken();
      const res = await fetch('/api/cartesia-rotator/check-credits', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({ keyIndex: keyIdentifier, adminKey: adminKeyToUse }),
      });
      const data = await res.json();
      if (data.success && data.data) {
        const parsed = parseCredits(data.data);
        setCreditResults((prev) => ({
          ...prev,
          [stringKey]: parsed,
          '0': parsed,
        }));
        if (data.status) setPoolData(data.status);
      } else {
        setCreditResults((prev) => ({
          ...prev,
          [stringKey]: { text: data.error || data.message || 'Error checking', isError: true },
        }));
      }
    } catch (err: any) {
      setCreditResults((prev) => ({ ...prev, [stringKey]: { text: err?.message || 'Check failed', isError: true } }));
    } finally {
      setCheckingCreditKey(null);
    }
  };

  const handleRejectRequest = async (requestId: string) => {
    setIsProcessingAction(requestId);
    try {
      await updateDoc(doc(db, 'payment_requests', requestId), {
        status: 'rejected',
        updatedAt: Timestamp.now()
      });
      // Refresh current page to show updated status
      fetchPayments('refresh');
    } catch (error) {
      console.error('Rejection error:', error);
    } finally {
      setIsProcessingAction(null);
    }
  };

  const handleApproveRequest = async (request: PaymentRequest) => {
    setIsProcessingAction(request.id);
    try {
      await approvePaymentRequestWithAccessPass({
        id: request.id,
        userId: request.userId,
        userEmail: request.userEmail,
        credits: request.credits,
        autoAccessPassPlan: request.autoAccessPassPlan,
      });

      fetchPayments('refresh');
      fetchTotalIncome();
    } catch (error) {
      console.error('Approval error:', error);
    } finally {
      setIsProcessingAction(null);
    }
  };

  const handleAdminPassAction = async (
    userId: string,
    action: 'grant_1_month' | 'grant_3_months' | 'grant_6_months' | 'revoke'
  ) => {
    setIsProcessingAction(`pass_${userId}`);
    try {
      await adminUpdateUserAccessPass(userId, action);
    } catch (error) {
      console.error('Admin Access Pass update error:', error);
    } finally {
      setIsProcessingAction(null);
    }
  };

  const fetchTotalIncome = async () => {
    try {
      const q = query(collection(db, 'payment_requests'), where('status', '==', 'completed'));
      const snapshot = await getAggregateFromServer(q, {
        total: sum('amount')
      });
      setTotalIncomeState(snapshot.data().total || 0);
    } catch (err) {
      console.warn('Failed to fetch total income aggregation:', err);
      // Fallback: manual sum if aggregation not supported/failed
      const snap = await getDocs(query(collection(db, 'payment_requests'), where('status', '==', 'completed')));
      const total = snap.docs.reduce((s, d) => s + (Number(d.data().amount) || 0), 0);
      setTotalIncomeState(total);
    }
  };

  const fetchPayments = async (direction: 'next' | 'prev' | 'first' | 'refresh' = 'first') => {
    setIsLoadingPayments(true);
    try {
      const paymentsRef = collection(db, 'payment_requests');
      let q;

      if (direction === 'first') {
        q = query(paymentsRef, orderBy('createdAt', 'desc'), limit(20));
        setPaymentPage(1);
        setPaymentDocsStack([]);
      } else if (direction === 'refresh') {
        // If refreshing, start from the first doc of current page
        const startDoc = paymentStack[paymentPage - 1] || null;
        if (startDoc) {
          q = query(paymentsRef, orderBy('createdAt', 'desc'), startAfter(startDoc), limit(20));
        } else {
          q = query(paymentsRef, orderBy('createdAt', 'desc'), limit(20));
        }
      } else if (direction === 'next' && lastPaymentDoc) {
        q = query(paymentsRef, orderBy('createdAt', 'desc'), startAfter(lastPaymentDoc), limit(20));
        setPaymentPage(p => p + 1);
        setPaymentDocsStack(prev => [...prev, lastPaymentDoc]);
      } else if (direction === 'prev' && paymentPage > 1) {
        const prevDoc = paymentStack[paymentPage - 3] || null; // Stack stores docs to START AFTER
        if (prevDoc) {
          q = query(paymentsRef, orderBy('createdAt', 'desc'), startAfter(prevDoc), limit(20));
        } else {
          q = query(paymentsRef, orderBy('createdAt', 'desc'), limit(20));
        }
        setPaymentPage(p => p - 1);
        setPaymentDocsStack(prev => prev.slice(0, -1));
      } else {
        setIsLoadingPayments(false);
        return;
      }

      const snapshot = await getDocs(q);
      const results = snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as object) } as PaymentRequest));
      setPaymentRequests(results);
      setLastPaymentDoc(snapshot.docs[snapshot.docs.length - 1]);
      setHasMorePayments(snapshot.docs.length === 20);
    } catch (err) {
      console.warn('Error fetching paginated payments:', err);
    } finally {
      setIsLoadingPayments(false);
    }
  };

  const handleToggleBlockUser = async (userId: string, currentStatus: boolean) => {
    setIsProcessingAction(userId);
    try {
      await updateDoc(doc(db, 'users', userId), {
        isBlocked: !currentStatus,
        updatedAt: Timestamp.now()
      });
    } catch (error) {
      console.error('Error toggling block status:', error);
    } finally {
      setIsProcessingAction(null);
    }
  };

  const handleResetUserFace = async (userId: string) => {
    setIsProcessingAction(`face_${userId}`);
    try {
      await clearUserVerifiedFace(userId);
    } catch (error) {
      console.error('Error resetting user face verification:', error);
    } finally {
      setIsProcessingAction(null);
    }
  };


  const handleSavePricing = async () => {
    setIsSavingPricing(true);
    try {
      const hRate = typeof pricingSettings.heygenRate === 'number' && pricingSettings.heygenRate > 0 ? pricingSettings.heygenRate : 2.95;
      const h1080Rate = typeof pricingSettings.heygen1080pRate === 'number' && pricingSettings.heygen1080pRate > 0 ? pricingSettings.heygen1080pRate : 7.63;
      const h2kRate = typeof pricingSettings.heygen2kRate === 'number' && pricingSettings.heygen2kRate > 0 ? pricingSettings.heygen2kRate : 13.35;
      const vRate = typeof pricingSettings.v4CharRate === 'number' && pricingSettings.v4CharRate > 0 ? pricingSettings.v4CharRate : 7.2;
      const kRate = typeof pricingSettings.klingRate === 'number' && pricingSettings.klingRate > 0 ? pricingSettings.klingRate : 17.6;
      const k1080Rate = typeof pricingSettings.kling1080pRate === 'number' && pricingSettings.kling1080pRate > 0 ? pricingSettings.kling1080pRate : 26.4;
      const acRate = typeof pricingSettings.autoCaptionRate === 'number' && pricingSettings.autoCaptionRate >= 0 ? pricingSettings.autoCaptionRate : 0.15;
      const acCostRate = typeof pricingSettings.autoCaptionCostRate === 'number' && pricingSettings.autoCaptionCostRate >= 0 ? pricingSettings.autoCaptionCostRate : 0.07;
      const acOverlayRate = typeof pricingSettings.autoCaptionOverlayRate === 'number' && pricingSettings.autoCaptionOverlayRate >= 0 ? pricingSettings.autoCaptionOverlayRate : 0;
      const acVideoOverlayRate = typeof pricingSettings.autoCaptionVideoOverlayRate === 'number' && pricingSettings.autoCaptionVideoOverlayRate >= 0 ? pricingSettings.autoCaptionVideoOverlayRate : 0;
      const acAiRate = typeof pricingSettings.autoCaptionAiRate === 'number' && pricingSettings.autoCaptionAiRate >= 0 ? pricingSettings.autoCaptionAiRate : 3.00;
      const acAiRegenRate = typeof pricingSettings.autoCaptionAiRegenRate === 'number' && pricingSettings.autoCaptionAiRegenRate >= 0 ? pricingSettings.autoCaptionAiRegenRate : 2;
      const acAiRegenCostRate = typeof pricingSettings.autoCaptionAiRegenCostRate === 'number' && pricingSettings.autoCaptionAiRegenCostRate >= 0 ? pricingSettings.autoCaptionAiRegenCostRate : 1.2;
      const payload = {
        heygenRate: hRate,
        heygen1080pRate: h1080Rate,
        heygen2kRate: h2kRate,
        v4CharRate: vRate,
        klingRate: kRate,
        kling1080pRate: k1080Rate,
        autoCaptionRate: acRate,
        autoCaptionCostRate: acCostRate,
        autoCaptionOverlayRate: acOverlayRate,
        autoCaptionVideoOverlayRate: acVideoOverlayRate,
        autoCaptionAiRate: acAiRate,
        autoCaptionAiRegenRate: acAiRegenRate,
        autoCaptionAiRegenCostRate: acAiRegenCostRate,
      };
      await setDoc(doc(db, 'settings', 'pricing'), payload, { merge: true });
      setPricingSettings(payload);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (error) {
      console.error('Pricing update error:', error);
    } finally {
      setIsSavingPricing(false);
    }
  };

  const handleResetRecommended = () => {
    setPricingSettings({
      heygenRate: 2.95,
      heygen1080pRate: 7.63,
      heygen2kRate: 13.35,
      v4CharRate: 7.2,
      klingRate: 17.6,
      kling1080pRate: 26.4,
      autoCaptionRate: 0.15,
      autoCaptionCostRate: 0.07,
      autoCaptionOverlayRate: 0,
      autoCaptionVideoOverlayRate: 0,
      autoCaptionAiRate: 3.00,
      autoCaptionAiRegenRate: 2,
      autoCaptionAiRegenCostRate: 1.2,
    });
  };

  const handleSavePaymentSettings = async () => {
    setIsSavingPayment('all');
    try {
      for (const method of ['bkash', 'nagad', 'rocket'] as const) {
        if (paymentSettings[method]) {
          await setDoc(doc(db, 'settings', 'payment'), {
            [method]: paymentSettings[method]
          }, { merge: true });
        }
      }
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (error) {
      console.error('Payment settings update error:', error);
    } finally {
      setIsSavingPayment(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] bg-black backdrop-blur-xl flex flex-col overflow-hidden">
      <div className="w-full h-full bg-[#070b13] flex flex-col overflow-hidden relative">
        
        {/* Full Screen Header */}
        <div className="flex items-center justify-between border-b border-cyan-900/60 bg-[#0a101b] p-3 px-4 sm:px-6 shrink-0">
          <div className="flex items-center gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-black text-white tracking-tighter uppercase">Admin Control Center</h2>
              <p className="text-[8px] sm:text-[9px] text-cyan-500 font-bold tracking-widest uppercase opacity-80">{activeTab}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Three Dot Navigation Menu */}
            <div className="relative">
              <button
                onClick={() => setIsNavMenuOpen(!isNavMenuOpen)}
                className={`p-2.5 rounded-xl border transition-all flex items-center justify-center shadow-lg active:scale-95 ${
                  isNavMenuOpen 
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300' 
                    : 'bg-stone-900 border-stone-800 text-stone-400 hover:text-cyan-400 hover:border-cyan-500/30'
                }`}
              >
                <MoreVertical className="w-5 h-5" />
              </button>

              {isNavMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setIsNavMenuOpen(false)} />
                  <div className="absolute right-0 top-full mt-2 w-56 bg-[#0d121d] border border-cyan-500/40 rounded-2xl shadow-[0_10px_40px_rgba(0,0,0,0.8)] z-50 p-1.5 flex flex-col gap-1 backdrop-blur-xl animate-in fade-in zoom-in-95 duration-200">
                    {[
                      { id: 'rotator', label: 'Paid API Key', icon: Zap },
                      { id: 'payments', label: 'Payment Requests / Treasury', icon: CreditCard },
                      { id: 'business', label: 'Business & Profit', icon: BarChart3 },
                      { id: 'history', label: 'Generation History', icon: Clock },
                      { id: 'users', label: 'User Management', icon: UserIcon },
                      { id: 'settings', label: 'System Settings', icon: Settings },
                      { id: 'backup', label: 'Backup & Restore', icon: Database }
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        onClick={() => {
                          setActiveTab(tab.id as any);
                          setIsNavMenuOpen(false);
                        }}
                        className={`w-full text-left px-4 py-3 rounded-xl text-[11px] font-bold tracking-wide transition-all flex items-center gap-3 ${
                          activeTab === tab.id
                            ? 'bg-cyan-500/10 text-cyan-300 border border-cyan-500/30'
                            : 'text-stone-400 hover:text-stone-200 hover:bg-stone-800/50'
                        }`}
                      >
                        <tab.icon className={`w-4 h-4 ${activeTab === tab.id ? 'text-cyan-400' : 'text-stone-500'}`} />
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            <button 
              onClick={onClose} 
              className="p-2.5 bg-stone-900 hover:bg-rose-950/30 text-stone-400 hover:text-rose-400 rounded-xl border border-stone-800 hover:border-rose-900/50 transition-all flex items-center justify-center shadow-lg active:scale-95"
              title="Close Admin Panel"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Visible Horizontal Navigation Tabs Bar */}
        <div className="flex items-center gap-2 px-4 sm:px-6 py-2.5 border-b border-cyan-900/40 bg-[#080d16] overflow-x-auto scrollbar-none shrink-0">
          {[
            { id: 'rotator', label: 'Paid API Key', icon: Zap },
            { id: 'payments', label: 'Payment Requests / Treasury', icon: CreditCard },
            { id: 'business', label: 'Business & Profit', icon: BarChart3 },
            { id: 'history', label: 'Generation History', icon: Clock },
            { id: 'users', label: 'User Management', icon: UserIcon },
            { id: 'settings', label: 'System Settings', icon: Settings },
            { id: 'backup', label: 'Backup & Restore', icon: Database }
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold tracking-wide transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer shrink-0 ${
                activeTab === tab.id
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-sm shadow-cyan-950/50'
                  : 'text-stone-400 hover:text-stone-200 hover:bg-stone-800/40 border border-transparent'
              }`}
            >
              <tab.icon className={`w-3.5 h-3.5 ${activeTab === tab.id ? 'text-cyan-400' : 'text-stone-500'}`} />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 scrollbar-thin">
          {activeTab === 'rotator' && (
            <div className="space-y-4">
              {poolData?.paidKey ? (
                <div className="p-4 rounded-xl border border-fuchsia-500/50 bg-fuchsia-500/5 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <span className="text-[10px] font-bold text-fuchsia-300 flex items-center gap-2 tracking-widest">
                        <Zap className="w-3 h-3" /> PAID KEY (V4)
                      </span>
                      <span className="text-[8px] font-mono text-fuchsia-500/80">
                        Remaining: {(poolData.paidKey.maxCharsLimit - poolData.paidKey.charCountUsed).toLocaleString()} chars
                      </span>
                    </div>
                    <span className="text-[9px] font-mono text-fuchsia-400 bg-fuchsia-500/10 px-2 py-0.5 rounded border border-fuchsia-500/20">
                      {poolData.paidKey.maskedKey}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      value={adminKeys['paid'] || ''}
                      onChange={(e) => handleAdminKeyChange('paid', e.target.value)}
                      placeholder="sk_car_admin_..."
                      className="flex-1 bg-black/40 border border-fuchsia-900/50 rounded px-3 py-1.5 text-[10px] text-fuchsia-200"
                    />
                    <button
                      onClick={() => handleCheckCredits('paid')}
                      className="px-3 py-1.5 bg-fuchsia-600 text-white rounded text-[10px] font-bold flex items-center gap-1.5 hover:bg-fuchsia-500"
                    >
                      {checkingCreditKey === 'paid' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Zap className="w-3 h-3" />}
                      Check
                    </button>
                  </div>
                  {creditResults['paid'] && (
                    <p className={`text-[9px] font-mono ${creditResults['paid'].isError ? 'text-rose-400' : 'text-cyan-400'}`}>
                      {creditResults['paid'].text}
                    </p>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-xl border border-stone-800/80 bg-stone-900/30 text-xs text-stone-400">
                  No <span className="font-mono text-fuchsia-300">PAID_CARTESIA_API</span> key is currently configured on the server.
                </div>
              )}
            </div>
          )}

          {activeTab === 'payments' && (
            <div className="space-y-4">
              {/* Treasury Sub-Tabs Navigation Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-1.5 bg-[#090e18] rounded-xl border border-stone-800/80">
                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                  <button
                    type="button"
                    onClick={() => setTreasurySubTab('pending')}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      treasurySubTab === 'pending'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-[0_0_12px_rgba(245,158,11,0.2)]'
                        : 'text-stone-400 hover:text-stone-200 border border-transparent'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5 text-amber-400" />
                    <span>Pending</span>
                    <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-amber-950 text-amber-300 border border-amber-500/30 font-mono font-bold">
                      {allPaymentRequests.filter((r) => r.status === 'pending').length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTreasurySubTab('approved')}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      treasurySubTab === 'approved'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-[0_0_12px_rgba(16,185,129,0.2)]'
                        : 'text-stone-400 hover:text-stone-200 border border-transparent'
                    }`}
                  >
                    <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Approved</span>
                    <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-emerald-950 text-emerald-300 border border-emerald-500/30 font-mono font-bold">
                      {allPaymentRequests.filter((r) => r.status === 'completed' || r.status === 'approved').length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTreasurySubTab('rejected')}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      treasurySubTab === 'rejected'
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 shadow-[0_0_12px_rgba(244,63,94,0.2)]'
                        : 'text-stone-400 hover:text-stone-200 border border-transparent'
                    }`}
                  >
                    <XCircle className="w-3.5 h-3.5 text-rose-400" />
                    <span>Rejected</span>
                    <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-rose-950 text-rose-300 border border-rose-500/30 font-mono font-bold">
                      {allPaymentRequests.filter((r) => r.status === 'rejected').length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTreasurySubTab('chart')}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      treasurySubTab === 'chart'
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-[0_0_12px_rgba(6,182,212,0.2)]'
                        : 'text-stone-400 hover:text-stone-200 border border-transparent'
                    }`}
                  >
                    <BarChart3 className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Monthly Chart</span>
                  </button>
                </div>

                <div className="text-[10px] font-mono font-bold text-stone-500 px-2">
                  Total: {allPaymentRequests.length} Requests
                </div>
              </div>

              {/* PENDING TAB CONTENT */}
              {treasurySubTab === 'pending' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <h4 className="text-[10px] font-bold text-amber-400 uppercase tracking-widest flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" /> Pending Payment Queue
                    </h4>
                  </div>
                  {allPaymentRequests.filter((r) => r.status === 'pending').length === 0 ? (
                    <div className="py-16 text-center text-stone-500 text-xs border border-dashed border-stone-800 rounded-xl bg-[#090e18]">
                      No pending payment requests right now.
                    </div>
                  ) : (
                    allPaymentRequests
                      .filter((r) => r.status === 'pending')
                      .map((req) => (
                        <div key={req.id} className="p-4 rounded-xl border border-amber-500/30 bg-[#0c111a] flex flex-col gap-3 shadow-[0_0_15px_rgba(245,158,11,0.06)]">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <UserIcon className="w-3.5 h-3.5 text-stone-500" />
                              <span className="text-[10px] font-bold text-white">{req.userEmail}</span>
                              <span className="text-stone-700 font-bold">•</span>
                              <span className="text-[8px] text-stone-500 font-mono">{formatDate(req.createdAt)}</span>
                            </div>
                            <span className="text-[9px] font-bold px-2.5 py-0.5 rounded-full uppercase bg-amber-500/20 text-amber-400 border border-amber-500/30">
                              PENDING
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-4 bg-black/30 p-3 rounded-lg border border-stone-800/60">
                            <div>
                              <p className="text-[9px] uppercase text-stone-500 font-bold mb-0.5">Amount & Credits</p>
                              <p className="text-sm font-black text-cyan-400">{req.amount} BDT / {req.credits} Credits</p>
                              <p className="text-[9px] text-stone-400 font-mono uppercase tracking-tight mt-0.5">{req.method} • TRX: {req.transactionId}</p>
                              {req.autoAccessPassPlan === '1_month' && (
                                <span className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-400/40">
                                  ⚡ Auto-Activate 1 Month Access Pass (-49 Credits)
                                </span>
                              )}
                            </div>
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setPendingPaymentAction({ type: 'reject', request: req })}
                                disabled={isProcessingAction !== null}
                                className="px-3 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 text-[10px] font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                                title="Reject Payment Request"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingPaymentAction({ type: 'approve', request: req })}
                                disabled={isProcessingAction !== null}
                                className="px-4 py-2 bg-gradient-to-r from-cyan-600 to-teal-600 hover:from-cyan-500 hover:to-teal-500 text-white text-[10px] font-bold rounded-lg flex items-center justify-center gap-1.5 shadow-[0_0_12px_rgba(6,182,212,0.3)] transition-all cursor-pointer active:scale-95"
                              >
                                {isProcessingAction === req.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
                                <span>Approve</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ))
                  )}
                </div>
              )}

              {/* APPROVED TAB CONTENT */}
              {treasurySubTab === 'approved' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <h4 className="text-[10px] font-bold text-emerald-400 uppercase tracking-widest flex items-center gap-1.5">
                      <CheckCircle className="w-3.5 h-3.5" /> Approved / Collected Payments
                    </h4>
                  </div>
                  {allPaymentRequests.filter((r) => r.status === 'completed' || r.status === 'approved').length === 0 ? (
                    <div className="py-16 text-center text-stone-500 text-xs border border-dashed border-stone-800 rounded-xl bg-[#090e18]">
                      No approved payments found.
                    </div>
                  ) : (
                    allPaymentRequests
                      .filter((r) => r.status === 'completed' || r.status === 'approved')
                      .map((req) => (
                        <div key={req.id} className="p-4 rounded-xl border border-emerald-500/30 bg-[#0c111a] flex flex-col gap-2.5">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <UserIcon className="w-3.5 h-3.5 text-stone-500" />
                              <span className="text-[10px] font-bold text-white">{req.userEmail}</span>
                              <span className="text-stone-700 font-bold">•</span>
                              <span className="text-[8px] text-stone-500 font-mono">{formatDate(req.createdAt)}</span>
                            </div>
                            <span className="text-[9px] font-black px-2.5 py-0.5 rounded-full uppercase bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                              APPROVED
                            </span>
                          </div>
                          <div className="flex items-center justify-between bg-black/30 p-3 rounded-lg border border-stone-800/60">
                            <div>
                              <p className="text-xs font-bold text-emerald-400">{req.amount} BDT / {req.credits} Credits</p>
                              <p className="text-[9px] text-stone-400 font-mono uppercase tracking-tight">{req.method} • TRX: {req.transactionId}</p>
                              {req.autoAccessPassApplied && (
                                <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[8px] font-black uppercase bg-cyan-500/15 text-cyan-300 border border-cyan-400/40">
                                  ✓ 1 Month Access Pass Auto-Activated (-49 Credits)
                                </span>
                              )}
                            </div>
                            <div className="text-right">
                              <span className="text-[9px] font-bold text-emerald-500 bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-500/30">
                                Collected
                              </span>
                            </div>
                          </div>
                        </div>
                      ))
                  )}
                </div>
              )}

              {/* REJECTED TAB CONTENT */}
              {treasurySubTab === 'rejected' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <h4 className="text-[10px] font-bold text-rose-400 uppercase tracking-widest flex items-center gap-1.5">
                      <XCircle className="w-3.5 h-3.5" /> Rejected Payments
                    </h4>
                  </div>
                  {allPaymentRequests.filter((r) => r.status === 'rejected').length === 0 ? (
                    <div className="py-16 text-center text-stone-500 text-xs border border-dashed border-stone-800 rounded-xl bg-[#090e18]">
                      No rejected payments found.
                    </div>
                  ) : (
                    allPaymentRequests
                      .filter((r) => r.status === 'rejected')
                      .map((req) => (
                        <div key={req.id} className="p-4 rounded-xl border border-rose-500/30 bg-[#0c111a] flex flex-col gap-2.5">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <UserIcon className="w-3.5 h-3.5 text-stone-500" />
                              <span className="text-[10px] font-bold text-white">{req.userEmail}</span>
                              <span className="text-stone-700 font-bold">•</span>
                              <span className="text-[8px] text-stone-500 font-mono">{formatDate(req.createdAt)}</span>
                            </div>
                            <span className="text-[9px] font-black px-2.5 py-0.5 rounded-full uppercase bg-rose-500/20 text-rose-400 border border-rose-500/30">
                              REJECTED
                            </span>
                          </div>
                          <div className="flex items-center justify-between bg-black/30 p-3 rounded-lg border border-stone-800/60">
                            <div>
                              <p className="text-xs font-bold text-rose-400">{req.amount} BDT / {req.credits} Credits</p>
                              <p className="text-[9px] text-stone-400 font-mono uppercase tracking-tight">{req.method} • TRX: {req.transactionId}</p>
                            </div>
                            <div className="text-right">
                              <span className="text-[9px] font-bold text-rose-400 bg-rose-950/80 px-2 py-0.5 rounded border border-rose-500/30">
                                Declined
                              </span>
                            </div>
                          </div>
                        </div>
                      ))
                  )}
                </div>
              )}

              {/* MONTHLY CHART TAB CONTENT */}
              {treasurySubTab === 'chart' && (
                <div className="space-y-5">
                  {/* Filter controls inside Chart tab */}
                  <div className="flex items-center justify-between flex-wrap gap-3 bg-[#0c111a] p-3 rounded-xl border border-stone-800">
                    <div className="flex items-center gap-2 text-xs font-bold text-stone-300">
                      <Filter className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Chart Filter:</span>
                    </div>

                    <div className="flex items-center gap-1.5 p-1 bg-black/40 rounded-lg border border-stone-800">
                      <button
                        type="button"
                        onClick={() => setTreasuryChartFilter('approved')}
                        className={`px-3 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                          treasuryChartFilter === 'approved'
                            ? 'bg-emerald-600 text-white shadow-[0_0_10px_rgba(16,185,129,0.4)]'
                            : 'text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        Approved
                      </button>
                      <button
                        type="button"
                        onClick={() => setTreasuryChartFilter('rejected')}
                        className={`px-3 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                          treasuryChartFilter === 'rejected'
                            ? 'bg-rose-600 text-white shadow-[0_0_10px_rgba(244,63,94,0.4)]'
                            : 'text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        Rejected
                      </button>
                      <button
                        type="button"
                        onClick={() => setTreasuryChartFilter('all')}
                        className={`px-3 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                          treasuryChartFilter === 'all'
                            ? 'bg-cyan-600 text-white shadow-[0_0_10px_rgba(6,182,212,0.4)]'
                            : 'text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        All
                      </button>
                    </div>
                  </div>

                  {/* Summary Metric Cards */}
                  {(() => {
                    const monthlyList = getTreasuryMonthlyData();
                    const currentMonthStr = new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
                    const currentMonth = monthlyList.find((m) => m.month === currentMonthStr) || { approved: 0, rejected: 0, approvedCount: 0, rejectedCount: 0, bkashApproved: 0, nagadApproved: 0, rocketApproved: 0 };
                    
                    const totalAllApproved = allPaymentRequests
                      .filter((r) => r.status === 'completed' || r.status === 'approved')
                      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

                    const totalAllRejected = allPaymentRequests
                      .filter((r) => r.status === 'rejected')
                      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

                    const bkashTotal = allPaymentRequests
                      .filter((r) => (r.status === 'completed' || r.status === 'approved') && (r.method || '').toLowerCase() === 'bkash')
                      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

                    const nagadTotal = allPaymentRequests
                      .filter((r) => (r.status === 'completed' || r.status === 'approved') && (r.method || '').toLowerCase() === 'nagad')
                      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

                    const rocketTotal = allPaymentRequests
                      .filter((r) => (r.status === 'completed' || r.status === 'approved') && (r.method || '').toLowerCase() === 'rocket')
                      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

                    return (
                      <div className="space-y-3">
                        {/* Overall Totals */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <div className="p-3.5 rounded-xl bg-emerald-950/30 border border-emerald-500/30">
                            <p className="text-[9px] font-bold text-emerald-400 uppercase tracking-widest mb-1 flex items-center gap-1">
                              <TrendingUp className="w-3 h-3" /> Approved (This Month)
                            </p>
                            <h4 className="text-base font-black text-white">
                              BDT {currentMonth.approved.toLocaleString()}
                            </h4>
                            <p className="text-[9px] text-emerald-500/80 font-mono mt-0.5">{currentMonth.approvedCount} Requests</p>
                          </div>

                          <div className="p-3.5 rounded-xl bg-rose-950/30 border border-rose-500/30">
                            <p className="text-[9px] font-bold text-rose-400 uppercase tracking-widest mb-1 flex items-center gap-1">
                              <XCircle className="w-3 h-3" /> Rejected (This Month)
                            </p>
                            <h4 className="text-base font-black text-white">
                              BDT {currentMonth.rejected.toLocaleString()}
                            </h4>
                            <p className="text-[9px] text-rose-500/80 font-mono mt-0.5">{currentMonth.rejectedCount} Requests</p>
                          </div>

                          <div className="p-3.5 rounded-xl bg-cyan-950/30 border border-cyan-500/30">
                            <p className="text-[9px] font-bold text-cyan-400 uppercase tracking-widest mb-1">
                              All-Time Approved
                            </p>
                            <h4 className="text-base font-black text-white">
                              BDT {totalAllApproved.toLocaleString()}
                            </h4>
                            <p className="text-[9px] text-cyan-500/80 font-mono mt-0.5">Total Collected</p>
                          </div>

                          <div className="p-3.5 rounded-xl bg-stone-900/60 border border-stone-800">
                            <p className="text-[9px] font-bold text-stone-400 uppercase tracking-widest mb-1">
                              All-Time Rejected
                            </p>
                            <h4 className="text-base font-black text-white">
                              BDT {totalAllRejected.toLocaleString()}
                            </h4>
                            <p className="text-[9px] text-stone-500 font-mono mt-0.5">Total Declined</p>
                          </div>
                        </div>

                        {/* Payment Gateway Breakdown Summary Cards */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                          {/* bKash Card */}
                          <div className="p-3.5 rounded-xl bg-gradient-to-br from-pink-950/40 to-pink-900/20 border border-pink-500/30 shadow-sm flex flex-col justify-between">
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-[10px] font-extrabold text-pink-300 uppercase tracking-wider">bKash Collected</span>
                              <span className="px-2 py-0.2 rounded-full text-[8px] font-mono font-bold bg-pink-500/20 text-pink-400 border border-pink-500/30">bKash</span>
                            </div>
                            <h4 className="text-lg font-black text-white font-mono">
                              BDT {bkashTotal.toLocaleString()}
                            </h4>
                            <div className="flex items-center justify-between text-[9px] text-pink-400/80 font-mono mt-1 pt-1 border-t border-pink-500/20">
                              <span>This Month:</span>
                              <span className="font-bold text-white">BDT {currentMonth.bkashApproved.toLocaleString()}</span>
                            </div>
                          </div>

                          {/* Nagad Card */}
                          <div className="p-3.5 rounded-xl bg-gradient-to-br from-amber-950/40 to-orange-900/20 border border-orange-500/30 shadow-sm flex flex-col justify-between">
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-[10px] font-extrabold text-orange-300 uppercase tracking-wider">Nagad Collected</span>
                              <span className="px-2 py-0.2 rounded-full text-[8px] font-mono font-bold bg-orange-500/20 text-orange-400 border border-orange-500/30">Nagad</span>
                            </div>
                            <h4 className="text-lg font-black text-white font-mono">
                              BDT {nagadTotal.toLocaleString()}
                            </h4>
                            <div className="flex items-center justify-between text-[9px] text-orange-400/80 font-mono mt-1 pt-1 border-t border-orange-500/20">
                              <span>This Month:</span>
                              <span className="font-bold text-white">BDT {currentMonth.nagadApproved.toLocaleString()}</span>
                            </div>
                          </div>

                          {/* Rocket Card */}
                          <div className="p-3.5 rounded-xl bg-gradient-to-br from-purple-950/40 to-purple-900/20 border border-purple-500/30 shadow-sm flex flex-col justify-between">
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-[10px] font-extrabold text-purple-300 uppercase tracking-wider">Rocket Collected</span>
                              <span className="px-2 py-0.2 rounded-full text-[8px] font-mono font-bold bg-purple-500/20 text-purple-400 border border-purple-500/30">Rocket</span>
                            </div>
                            <h4 className="text-lg font-black text-white font-mono">
                              BDT {rocketTotal.toLocaleString()}
                            </h4>
                            <div className="flex items-center justify-between text-[9px] text-purple-400/80 font-mono mt-1 pt-1 border-t border-purple-500/20">
                              <span>This Month:</span>
                              <span className="font-bold text-white">BDT {currentMonth.rocketApproved.toLocaleString()}</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Monthly Visual Bar Chart */}
                  {(() => {
                    const monthlyList = getTreasuryMonthlyData();
                    if (monthlyList.length === 0) {
                      return (
                        <div className="py-20 text-center text-stone-500 text-xs border border-dashed border-stone-800 rounded-2xl bg-[#080d17]">
                          No payment history available for chart rendering yet.
                        </div>
                      );
                    }

                    const maxVal = Math.max(
                      1000,
                      ...monthlyList.map((m) =>
                        treasuryChartFilter === 'approved'
                          ? m.approved
                          : treasuryChartFilter === 'rejected'
                          ? m.rejected
                          : Math.max(m.approved, m.rejected)
                      )
                    );

                    return (
                      <div className="p-4 rounded-2xl bg-[#090e18] border border-cyan-500/20 shadow-xl space-y-4">
                        <div className="flex items-center justify-between border-b border-stone-800/80 pb-3">
                          <div className="flex items-center gap-2">
                            <Calendar className="w-4 h-4 text-cyan-400" />
                            <h3 className="text-xs font-bold text-stone-100 tracking-wide uppercase">
                              Monthly Treasury Overview ({treasuryChartFilter.toUpperCase()})
                            </h3>
                          </div>
                          <span className="text-[9px] text-stone-500 font-mono">BDT (Bangladeshi Taka)</span>
                        </div>

                        {/* Chart Bars */}
                        <div className="flex items-end justify-between gap-3 h-56 pt-10 pb-2 px-2 overflow-x-auto scrollbar-thin">
                          {monthlyList.slice(0, 12).reverse().map((item) => {
                            const approvedPct = Math.round((item.approved / maxVal) * 100);
                            const rejectedPct = Math.round((item.rejected / maxVal) * 100);

                            return (
                              <div key={item.month} className="flex-1 min-w-[60px] flex flex-col items-center gap-1.5 h-full justify-end group">
                                {/* Amount badge directly above bars */}
                                <div className="flex items-center gap-1 text-[8.5px] font-mono font-bold select-none mb-1">
                                  {(treasuryChartFilter === 'approved' || treasuryChartFilter === 'all') && (
                                    <span className="text-emerald-300 bg-emerald-950/80 border border-emerald-500/40 px-1.5 py-0.2 rounded shadow-sm">
                                      BDT {item.approved >= 1000 ? `${(item.approved / 1000).toFixed(1)}k` : item.approved}
                                    </span>
                                  )}
                                  {(treasuryChartFilter === 'rejected' || treasuryChartFilter === 'all') && (
                                    <span className="text-rose-300 bg-rose-950/80 border border-rose-500/40 px-1.5 py-0.2 rounded shadow-sm">
                                      BDT {item.rejected >= 1000 ? `${(item.rejected / 1000).toFixed(1)}k` : item.rejected}
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-end gap-1.5 w-full justify-center h-full">
                                  {/* Approved Bar */}
                                  {(treasuryChartFilter === 'approved' || treasuryChartFilter === 'all') && (
                                    <div className="relative flex-1 max-w-[28px] bg-emerald-950/40 border border-emerald-500/30 rounded-t-lg overflow-hidden flex flex-col justify-end transition-all group-hover:border-emerald-400" style={{ height: `${Math.max(10, approvedPct)}%` }}>
                                      <div className="w-full h-full bg-gradient-to-t from-emerald-600 to-teal-400 opacity-90 shadow-[0_0_12px_rgba(16,185,129,0.3)]" />
                                    </div>
                                  )}

                                  {/* Rejected Bar */}
                                  {(treasuryChartFilter === 'rejected' || treasuryChartFilter === 'all') && (
                                    <div className="relative flex-1 max-w-[28px] bg-rose-950/40 border border-rose-500/30 rounded-t-lg overflow-hidden flex flex-col justify-end transition-all group-hover:border-rose-400" style={{ height: `${Math.max(10, rejectedPct)}%` }}>
                                      <div className="w-full h-full bg-gradient-to-t from-rose-600 to-pink-500 opacity-90 shadow-[0_0_12px_rgba(244,63,94,0.3)]" />
                                    </div>
                                  )}
                                </div>

                                {/* Month Name & Exact BDT Amount below */}
                                <div className="flex flex-col items-center text-center select-none">
                                  <span className="text-[9.5px] font-bold text-stone-300 font-mono whitespace-nowrap">
                                    {item.month}
                                  </span>
                                  <span className="text-[8px] font-mono text-cyan-400 font-bold">
                                    BDT {treasuryChartFilter === 'rejected' ? item.rejected.toLocaleString() : item.approved.toLocaleString()}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Monthly Table Breakdown including Gateways */}
                  <div className="space-y-2">
                    <h4 className="text-[10px] font-bold text-stone-400 uppercase tracking-widest px-1">
                      Monthly Gateway Breakdown Table
                    </h4>
                    <div className="overflow-x-auto rounded-xl border border-stone-800 bg-[#0c111a]">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-[#121824] text-stone-400 text-[9px] font-bold uppercase tracking-wider border-b border-stone-800">
                          <tr>
                            <th className="p-3">Month</th>
                            <th className="p-3">Total Approved</th>
                            <th className="p-3 text-pink-400">bKash</th>
                            <th className="p-3 text-orange-400">Nagad</th>
                            <th className="p-3 text-purple-400">Rocket</th>
                            <th className="p-3 text-rose-400">Rejected BDT</th>
                            <th className="p-3">Total Requests</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-800/60 font-mono text-stone-300">
                          {getTreasuryMonthlyData().map((m) => (
                            <tr key={m.month} className="hover:bg-stone-900/40 transition-colors">
                              <td className="p-3 font-bold text-white">{m.month}</td>
                              <td className="p-3 font-bold text-emerald-400">BDT {m.approved.toLocaleString()}</td>
                              <td className="p-3 font-bold text-pink-300">BDT {m.bkashApproved.toLocaleString()}</td>
                              <td className="p-3 font-bold text-orange-300">BDT {m.nagadApproved.toLocaleString()}</td>
                              <td className="p-3 font-bold text-purple-300">BDT {m.rocketApproved.toLocaleString()}</td>
                              <td className="p-3 font-bold text-rose-400">BDT {m.rejected.toLocaleString()}</td>
                              <td className="p-3 text-cyan-300">{m.approvedCount + m.rejectedCount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'business' && (
            <div className="space-y-6">
              {/* Income Display */}
              <div className="grid grid-cols-2 gap-4">
                <div className="p-5 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-cyan-600/10 border border-cyan-500/30 shadow-[0_0_25px_rgba(6,182,212,0.1)]">
                  <p className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest mb-1">TOTAL PAYMENT RECEIVED</p>
                  <h3 className="text-2xl font-black text-white flex items-baseline gap-2">
                    {totalIncomeState.toLocaleString()} <span className="text-xs font-bold text-cyan-500/80">BDT</span>
                  </h3>
                </div>
                <div className="p-5 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-emerald-600/10 border border-emerald-500/30 shadow-[0_0_25px_rgba(34,197,94,0.1)]">
                  <p className="text-[10px] font-bold text-emerald-400 uppercase tracking-widest mb-1">TOTAL PROFIT (HISTORY)</p>
                  <h3 className="text-2xl font-black text-white flex items-baseline gap-2">
                    {totalHistoryProfit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-xs font-bold text-emerald-500/80">Credits</span>
                  </h3>
                </div>
              </div>

              {/* Pricing Rates */}
              <div className="p-4 rounded-xl border border-fuchsia-500/40 bg-fuchsia-500/5 flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-fuchsia-400 font-bold uppercase text-[9px] tracking-widest">
                    <Zap className="w-3 h-3" /> COSTING & PROFIT SETTINGS
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleResetRecommended}
                      className="px-2.5 py-1.5 bg-stone-800 hover:bg-stone-700 text-stone-300 hover:text-white text-[8px] font-bold rounded-lg transition-all"
                      title="Reset to recommended rates"
                    >
                      RESET RATES
                    </button>
                    <button
                      onClick={handleSavePricing}
                      disabled={isSavingPricing}
                      className="px-4 py-1.5 bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-50 text-white text-[9px] font-black rounded-lg transition-all flex items-center gap-1.5 shadow-[0_0_15px_rgba(192,38,211,0.3)]"
                    >
                      {isSavingPricing ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle className="w-3 h-3" />}
                      {savedSuccess ? 'SAVED' : 'SAVE RATES'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {/* HeyGen Video 768p Standard Settings */}
                  <div className="flex flex-col gap-2 p-3.5 rounded-xl bg-black/40 border border-stone-800/80">
                    <label className="text-[9px] font-black text-stone-400 uppercase tracking-widest">
                      HeyGen 768p Standard (Revenue/Sec)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={pricingSettings?.heygenRate ?? 2.95}
                      onChange={(e) => setPricingSettings({ ...pricingSettings, heygenRate: parseFloat(e.target.value) || 0 })}
                      className="bg-black/80 border border-stone-800 rounded-xl px-4 py-2.5 text-lg font-bold text-white focus:border-fuchsia-500/50 outline-none transition-all"
                      placeholder="2.95"
                    />
                    <div className="flex flex-col gap-1 mt-0.5">
                      <p className="text-[10px] text-stone-400 font-medium">
                        API Cost: 2.44 Credits/Sec ($0.02 · Max 15s)
                      </p>
                      <p className="text-[10px] text-emerald-400 font-bold">
                        Profit: {((pricingSettings?.heygenRate ?? 2.95) - 2.44).toFixed(2)} Credits/Sec
                      </p>
                    </div>
                  </div>

                  {/* HeyGen Avatar 6 Turbo 1080p Settings */}
                  <div className="flex flex-col gap-2 p-3.5 rounded-xl bg-black/40 border border-fuchsia-500/35">
                    <label className="text-[9px] font-black text-fuchsia-300 uppercase tracking-widest">
                      Avatar 6 Turbo 1080p (Revenue/Sec)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={pricingSettings?.heygen1080pRate ?? 7.63}
                      onChange={(e) => setPricingSettings({ ...pricingSettings, heygen1080pRate: parseFloat(e.target.value) || 0 })}
                      className="bg-black/80 border border-stone-800 rounded-xl px-4 py-2.5 text-lg font-bold text-white focus:border-fuchsia-500/60 outline-none transition-all"
                      placeholder="7.63"
                    />
                    <div className="flex flex-col gap-1 mt-0.5">
                      <p className="text-[10px] text-stone-400 font-medium">
                        API Cost: 6.10 Credits/Sec ($0.05 · Long Audio)
                      </p>
                      <p className="text-[10px] text-emerald-400 font-bold">
                        Profit: {((pricingSettings?.heygen1080pRate ?? 7.63) - 6.10).toFixed(2)} Credits/Sec
                      </p>
                    </div>
                  </div>

                  {/* HeyGen Avatar 6 Turbo 2K Settings */}
                  <div className="flex flex-col gap-2 p-3.5 rounded-xl bg-black/40 border border-amber-500/35">
                    <label className="text-[9px] font-black text-amber-300 uppercase tracking-widest">
                      Avatar 6 Turbo 2K (Revenue/Sec)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={pricingSettings?.heygen2kRate ?? 13.35}
                      onChange={(e) => setPricingSettings({ ...pricingSettings, heygen2kRate: parseFloat(e.target.value) || 0 })}
                      className="bg-black/80 border border-stone-800 rounded-xl px-4 py-2.5 text-lg font-bold text-white focus:border-amber-400/60 outline-none transition-all"
                      placeholder="13.35"
                    />
                    <div className="flex flex-col gap-1 mt-0.5">
                      <p className="text-[10px] text-stone-400 font-medium">
                        API Cost: 10.68 Credits/Sec ($0.0875 · Long Audio)
                      </p>
                      <p className={`text-[10px] font-bold ${((pricingSettings?.heygen2kRate ?? 13.35) - 10.68) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        Profit: {((pricingSettings?.heygen2kRate ?? 13.35) - 10.68).toFixed(2)} Credits/Sec
                      </p>
                    </div>
                  </div>

                  {/* V4 Voice Settings */}
                  <div className="flex flex-col gap-2 p-3.5 rounded-xl bg-black/40 border border-stone-800/80">
                    <label className="text-[9px] font-black text-stone-400 uppercase tracking-widest">
                      V4 Voice (1000 Chars Revenue)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={pricingSettings?.v4CharRate ?? 7.2}
                      onChange={(e) => setPricingSettings({ ...pricingSettings, v4CharRate: parseFloat(e.target.value) || 0 })}
                      className="bg-black/80 border border-stone-800 rounded-xl px-4 py-2.5 text-lg font-bold text-white focus:border-fuchsia-500/50 outline-none transition-all"
                      placeholder="7.2"
                    />
                    <div className="flex flex-col gap-1 mt-0.5">
                      <p className="text-[10px] text-stone-400 font-medium">
                        API Cost: 6.0 Credits/1000 Chars
                      </p>
                      <p className="text-[10px] text-emerald-400 font-bold">
                        Profit: {((pricingSettings?.v4CharRate ?? 7.2) - 6.0).toFixed(2)} Credits/1000 Chars
                      </p>
                    </div>
                  </div>

                  {/* Kling 4.0 Character Replace Settings */}
                  <div className="flex flex-col gap-2 p-3.5 rounded-xl bg-black/40 border border-stone-800/80">
                    <label className="text-[9px] font-black text-cyan-400 uppercase tracking-widest">
                      Kling Character Replace (Revenue/Sec)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={pricingSettings?.klingRate ?? 17.6}
                      onChange={(e) => setPricingSettings({ ...pricingSettings, klingRate: parseFloat(e.target.value) || 0 })}
                      className="bg-black/80 border border-stone-800 rounded-xl px-4 py-2.5 text-lg font-bold text-white focus:border-cyan-500/50 outline-none transition-all"
                      placeholder="17.6"
                    />
                    <div className="flex flex-col gap-1 mt-0.5">
                      <p className="text-[10px] text-stone-400 font-medium">
                        API Cost: 14.64 Credits/Sec ($0.12)
                      </p>
                      <p className="text-[10px] text-emerald-400 font-bold">
                        Profit: {((pricingSettings?.klingRate ?? 17.6) - 14.64).toFixed(2)} Credits/Sec (20% Margin)
                      </p>
                    </div>
                  </div>

                  {/* Step 3 Auto Caption Settings */}
                  <div className="flex flex-col gap-2.5 p-3.5 rounded-xl bg-black/40 border border-[#00f5d4]/30">
                    <div className="flex items-center justify-between">
                      <label className="text-[9px] font-black text-[#00f5d4] uppercase tracking-widest">
                        Step 3 Auto Caption (Revenue/Sec)
                      </label>
                      <span className="text-[8px] font-mono font-bold text-stone-500 uppercase">
                        Paid Tier
                      </span>
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={pricingSettings?.autoCaptionRate ?? 0.15}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setPricingSettings({ ...pricingSettings, autoCaptionRate: Number.isFinite(val) && val >= 0 ? val : 0 });
                      }}
                      className="bg-black/80 border border-stone-800 rounded-xl px-4 py-2.5 text-lg font-bold text-white focus:border-[#00f5d4]/60 outline-none transition-all"
                      placeholder="0.15"
                    />
                    <div className="flex flex-col gap-1.5 mt-0.5">
                      <div className="flex items-center justify-between text-[10px] bg-black/40 border border-stone-800/80 rounded-lg px-2.5 py-1.5">
                        <span className="text-stone-400 font-medium">API Cost/Sec:</span>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={pricingSettings?.autoCaptionCostRate ?? 0.07}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              setPricingSettings({ ...pricingSettings, autoCaptionCostRate: Number.isFinite(val) && val >= 0 ? val : 0 });
                            }}
                            className="w-16 bg-black/80 border border-stone-800 rounded px-1.5 py-0.5 text-[10px] font-bold text-rose-400 text-right outline-none focus:border-rose-500/50"
                            placeholder="0.07"
                          />
                          <span className="text-[9px] text-stone-500 font-bold">Credits/sec</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-stone-400 font-medium">Caption Profit:</span>
                        <span className="text-emerald-400 font-bold font-mono">
                          {Math.max(0, (pricingSettings?.autoCaptionRate ?? 0.15) - (pricingSettings?.autoCaptionCostRate ?? 0.07)).toFixed(2)} Credits/sec
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] bg-black/40 border border-[#00f5d4]/20 rounded-lg px-2.5 py-1.5">
                        <span className="text-[#00f5d4] font-medium">Overlay/Image:</span>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="0.05"
                            min="0"
                            value={pricingSettings?.autoCaptionOverlayRate ?? 0}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              setPricingSettings({ ...pricingSettings, autoCaptionOverlayRate: Number.isFinite(val) && val >= 0 ? val : 0 });
                            }}
                            className="w-16 bg-black/80 border border-stone-800 rounded px-1.5 py-0.5 text-[10px] font-bold text-emerald-400 text-right outline-none focus:border-[#00f5d4]/50"
                            placeholder="0.00"
                          />
                          <span className="text-[9px] text-stone-500 font-bold">Credits/Image</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[10px] bg-black/40 border border-[#f72585]/20 rounded-lg px-2.5 py-1.5">
                        <span className="text-[#ff79ba] font-medium">Overlay/Video (3s):</span>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="0.05"
                            min="0"
                            value={pricingSettings?.autoCaptionVideoOverlayRate ?? 0}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              setPricingSettings({ ...pricingSettings, autoCaptionVideoOverlayRate: Number.isFinite(val) && val >= 0 ? val : 0 });
                            }}
                            className="w-16 bg-black/80 border border-stone-800 rounded px-1.5 py-0.5 text-[10px] font-bold text-emerald-400 text-right outline-none focus:border-[#f72585]/50"
                            placeholder="0.00"
                          />
                          <span className="text-[9px] text-stone-500 font-bold">Credits/Video</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[10px] bg-black/40 border border-amber-500/25 rounded-lg px-2.5 py-1.5">
                        <span className="text-amber-300 font-medium">AI Animated Caption:</span>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="0.05"
                            min="0"
                            value={pricingSettings?.autoCaptionAiRate ?? 3.00}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              setPricingSettings({ ...pricingSettings, autoCaptionAiRate: Number.isFinite(val) && val >= 0 ? val : 0 });
                            }}
                            className="w-16 bg-black/80 border border-stone-800 rounded px-1.5 py-0.5 text-[10px] font-bold text-emerald-400 text-right outline-none focus:border-amber-400/60"
                            placeholder="3.00"
                          />
                          <span className="text-[9px] text-stone-500 font-bold">Credits/Video</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[10px] bg-black/40 border border-amber-500/25 rounded-lg px-2.5 py-1.5">
                        <span className="text-amber-300 font-medium">Regenerate AI Caption:</span>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            value={pricingSettings?.autoCaptionAiRegenRate ?? 2}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              setPricingSettings({ ...pricingSettings, autoCaptionAiRegenRate: Number.isFinite(val) && val >= 0 ? val : 0 });
                            }}
                            className="w-16 bg-black/80 border border-stone-800 rounded px-1.5 py-0.5 text-[10px] font-bold text-emerald-400 text-right outline-none focus:border-amber-400/60"
                            placeholder="2.00"
                          />
                          <span className="text-[9px] text-stone-500 font-bold">Credits/Regen</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[10px] bg-black/40 border border-stone-800/80 rounded-lg px-2.5 py-1.5">
                        <span className="text-stone-400 font-medium">Regenerate API Cost:</span>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            value={pricingSettings?.autoCaptionAiRegenCostRate ?? 1.2}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              setPricingSettings({ ...pricingSettings, autoCaptionAiRegenCostRate: Number.isFinite(val) && val >= 0 ? val : 0 });
                            }}
                            className="w-16 bg-black/80 border border-stone-800 rounded px-1.5 py-0.5 text-[10px] font-bold text-rose-400 text-right outline-none focus:border-rose-500/50"
                            placeholder="1.20"
                          />
                          <span className="text-[9px] text-stone-500 font-bold">Credits/Regen</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-stone-400 font-medium">Regenerate Profit:</span>
                        <span className="text-emerald-400 font-bold font-mono">
                          {Math.max(0, (pricingSettings?.autoCaptionAiRegenRate ?? 2) - (pricingSettings?.autoCaptionAiRegenCostRate ?? 1.2)).toFixed(2)} Credits/Regen
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-stone-400 font-medium">Overlay Profit (0 Cost):</span>
                        <span className="text-emerald-400 font-bold font-mono">
                          {(pricingSettings?.autoCaptionOverlayRate ?? 0).toFixed(2)} Img / {(pricingSettings?.autoCaptionVideoOverlayRate ?? 0).toFixed(2)} Vid Credits (100%)
                        </span>
                      </div>
                      <p className="text-[9px] text-stone-500 border-t border-stone-800/50 pt-1">
                        Free Starter: 2 Videos (Caption Free • AI Mode {(pricingSettings?.autoCaptionAiRate ?? 3.00).toFixed(2)} • Regen {(pricingSettings?.autoCaptionAiRegenRate ?? 2).toFixed(2)} • Img {(pricingSettings?.autoCaptionOverlayRate ?? 0).toFixed(2)} • Vid {(pricingSettings?.autoCaptionVideoOverlayRate ?? 0).toFixed(2)} Credits)
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Monthly Profit Chart (Tailwind Bar Chart) */}
              <div className="p-5 rounded-2xl border border-stone-800 bg-[#0c111a]">
                <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mb-8">
                  <h4 className="text-[11px] font-black text-stone-400 uppercase tracking-[0.2em] text-center sm:text-left">Monthly Profit Trends (Credits)</h4>
                  
                  {/* Profit Type Filter */}
                  <div className="flex flex-wrap gap-1 p-1 bg-black/30 rounded-xl border border-stone-800/50">
                    {(['all', 'voice', 'video', 'auto_caption'] as const).map((f) => (
                      <button
                        key={f}
                        onClick={() => setProfitChartFilter(f)}
                        className={`px-3 py-1 rounded-lg text-[9px] font-bold uppercase transition-all ${
                          profitChartFilter === f
                            ? 'bg-emerald-600 text-white shadow-[0_0_10px_rgba(16,185,129,0.4)]'
                            : 'text-stone-500 hover:text-stone-300'
                        }`}
                      >
                        {f === 'auto_caption' ? 'auto caption' : f}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="h-64 flex items-end justify-around gap-2 px-2 border-b border-stone-800 pb-2 mb-2">
                  {(() => {
                    const months = [];
                    const now = new Date();
                    for (let i = 5; i >= 0; i--) {
                      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
                      const m = d.getUTCMonth();
                      const y = d.getUTCFullYear();
                      
                      const profit = genHistory
                        .filter(h => {
                          const hd = new Date(h.createdAt || Date.now());
                          const isMonthMatch = hd.getUTCMonth() === m && hd.getUTCFullYear() === y;
                          const isTypeMatch = profitChartFilter === 'all' || h.type === profitChartFilter;
                          return isMonthMatch && isTypeMatch;
                        })
                        .reduce((sum, h) => sum + (Number(h.profit) || 0), 0);

                      months.push({ 
                        label: `${d.toLocaleString('en-US', { month: 'short' })} ${d.getFullYear().toString().slice(-2)}`, 
                        profit 
                      });
                    }
                    const maxProfit = Math.max(...months.map(m => m.profit), 1);
                    return months.map((m, idx) => (
                      <div key={idx} className="flex-1 flex flex-col items-center group cursor-default">
                        <div className="w-full flex flex-col items-center justify-end relative h-56">
                          <span className="absolute -top-6 text-[9px] font-black text-emerald-400 opacity-100 transition-opacity drop-shadow-[0_0_8px_rgba(52,211,153,0.3)]">
                            {m.profit > 0 ? m.profit.toFixed(1) : '0'}
                          </span>
                          <div 
                            className="w-10 sm:w-16 bg-gradient-to-t from-emerald-600 to-emerald-400 rounded-t-lg border-x border-t border-emerald-300/30 group-hover:from-emerald-500 group-hover:to-emerald-200 transition-all shadow-[0_0_15px_rgba(52,211,153,0.1)]"
                            style={{ height: `${(m.profit / maxProfit) * 100}%` }}
                          />
                        </div>
                        <span className="text-[8px] font-black text-stone-600 mt-2 uppercase tracking-tighter whitespace-nowrap">{m.label}</span>
                      </div>
                    ));
                  })()}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'users' && (
            <div className="space-y-6">
              {/* Users Summary Cards */}
              {(() => {
                const sortedByBalance = [...usersList].sort((a, b) => {
                  const diff = getUserCreditBalance(b) - getUserCreditBalance(a);
                  if (diff !== 0) return diff;
                  return (
                    toEpochMs(b.updatedAt || b.createdAt) -
                    toEpochMs(a.updatedAt || a.createdAt)
                  );
                });
                const top20Users = sortedByBalance.slice(0, 20);
                const topOneUser = top20Users[0];
                const topOneBalance = topOneUser ? getUserCreditBalance(topOneUser) : 0;

                const approvedDepositsByUserId: Record<string, number> = {};
                allPaymentRequests.forEach((req) => {
                  if (
                    req.userId &&
                    (req.status === 'completed' || req.status === 'approved')
                  ) {
                    approvedDepositsByUserId[req.userId] = roundCredits(
                      (approvedDepositsByUserId[req.userId] || 0) +
                        (Number(req.credits ?? req.amount ?? 0) || 0)
                    );
                  }
                });

                return (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="p-6 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-cyan-600/10 border border-cyan-500/30 shadow-[0_0_25px_rgba(6,182,212,0.1)]">
                        <p className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest mb-1">TOTAL LOGGED IN USERS</p>
                        <h3 className="text-3xl font-black text-white flex items-baseline gap-2">
                          {usersList.length.toLocaleString()} <span className="text-xs font-bold text-cyan-500/80">Google Accounts</span>
                        </h3>
                      </div>
                      <div className="p-6 rounded-2xl bg-gradient-to-br from-fuchsia-500/20 to-fuchsia-600/10 border border-fuchsia-500/30 shadow-[0_0_25px_rgba(192,38,211,0.1)]">
                        <p className="text-[10px] font-bold text-fuchsia-400 uppercase tracking-widest mb-1">NEW USERS (THIS MONTH)</p>
                        <h3 className="text-3xl font-black text-white flex items-baseline gap-2">
                          {(() => {
                            const now = new Date();
                            const currentMonth = now.getUTCMonth();
                            const currentYear = now.getUTCFullYear();
                            return usersList.filter(u => {
                              const d = new Date(u.updatedAt || u.createdAt || Date.now());
                              return d.getUTCMonth() === currentMonth && d.getUTCFullYear() === currentYear;
                            }).length;
                          })().toLocaleString()} <span className="text-xs font-bold text-fuchsia-500/80">Sign-ups</span>
                        </h3>
                      </div>
                      <div className="p-6 rounded-2xl bg-gradient-to-br from-amber-500/20 to-orange-600/10 border border-amber-500/35 shadow-[0_0_25px_rgba(245,158,11,0.12)]">
                        <p className="text-[10px] font-bold text-amber-400 uppercase tracking-widest mb-1">TOP #1 CREDIT BALANCE</p>
                        <h3 className="text-3xl font-black text-white font-mono tabular-nums flex items-baseline gap-2">
                          {topOneBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{' '}
                          <span className="text-xs font-bold text-amber-400/80">Credits</span>
                        </h3>
                        <p className="text-[10px] text-amber-200/80 truncate mt-1">
                          {topOneUser ? (topOneUser.email || topOneUser.displayName || topOneUser.id) : 'No users yet'}
                        </p>
                      </div>
                    </div>

                    {/* Top 20 Highest Credit Balances Leaderboard (Security Audit) */}
                    <div className="p-5 rounded-2xl border border-amber-500/30 bg-[#0b101a] space-y-4 shadow-[0_0_25px_rgba(245,158,11,0.06)]">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800/80 pb-3">
                        <div className="flex items-center gap-2.5">
                          <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30">
                            <ShieldCheck className="w-4 h-4 text-amber-400" />
                          </div>
                          <div>
                            <h4 className="text-xs sm:text-sm font-black text-white tracking-wide uppercase">
                              Top 20 Account Balances (Security Monitor)
                            </h4>
                            <p className="text-[10px] text-stone-400">
                              সর্বোচ্চ ক্রেডিট ব্যালেন্স অনুযায়ী টপ ১ থেকে ২০ জন ইউজার — অনুমোদিত ডিপোজিটের চেয়ে বেশি ব্যালেন্স থাকলে সহজেই শনাক্ত ও ব্লক করুন
                            </p>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-mono font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          Top {top20Users.length} / 20
                        </span>
                      </div>

                      {top20Users.length === 0 ? (
                        <div className="py-10 text-center text-xs text-stone-500 border border-dashed border-stone-800 rounded-xl">
                          কোনো ইউজার পাওয়া যায়নি।
                        </div>
                      ) : (
                        <div className="overflow-x-auto max-h-[460px] overflow-y-auto rounded-xl border border-stone-800/80 bg-[#080c14] scrollbar-thin">
                          <table className="w-full text-left border-collapse">
                            <thead className="sticky top-0 z-10 bg-[#111723] text-[9px] font-bold uppercase tracking-wider text-stone-400 border-b border-stone-800">
                              <tr>
                                <th className="py-2.5 px-3 w-14">Rank</th>
                                <th className="py-2.5 px-3">User Account</th>
                                <th className="py-2.5 px-3 text-right">Current Balance</th>
                                <th className="py-2.5 px-3 text-right">Approved Deposits</th>
                                <th className="py-2.5 px-3 text-center">Audit Status</th>
                                <th className="py-2.5 px-3 text-right">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-800/60 text-xs">
                              {top20Users.map((user, idx) => {
                                const rank = idx + 1;
                                const balance = getUserCreditBalance(user);
                                const approvedDeposit = approvedDepositsByUserId[user.id] || 0;
                                const passInfo = getAccessPassStatus(user);
                                const hasUnexplainedSurplus = balance > approvedDeposit + 100 && balance >= 150;

                                return (
                                  <tr
                                    key={user.id}
                                    className={`transition-colors ${
                                      user.isBlocked
                                        ? 'bg-rose-950/15 hover:bg-rose-950/25'
                                        : hasUnexplainedSurplus
                                        ? 'bg-amber-950/15 hover:bg-amber-950/25'
                                        : 'hover:bg-stone-900/45'
                                    }`}
                                  >
                                    <td className="py-2.5 px-3 font-mono font-black">
                                      <span
                                        className={`inline-flex items-center justify-center min-w-[28px] px-1.5 py-0.5 rounded-md text-[10px] border ${
                                          rank === 1
                                            ? 'bg-amber-500/25 text-amber-300 border-amber-400/50 shadow-[0_0_10px_rgba(245,158,11,0.25)]'
                                            : rank === 2
                                            ? 'bg-slate-400/20 text-slate-200 border-slate-400/40'
                                            : rank === 3
                                            ? 'bg-orange-500/20 text-orange-300 border-orange-500/40'
                                            : 'bg-stone-900 text-stone-400 border-stone-800'
                                        }`}
                                      >
                                        #{rank}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3">
                                      <div className="flex items-center gap-2.5 min-w-[180px]">
                                        <div
                                          className={`w-8 h-8 rounded-full flex items-center justify-center border shrink-0 overflow-hidden ${
                                            user.isBlocked
                                              ? 'bg-rose-500/10 border-rose-500/30'
                                              : 'bg-cyan-500/10 border-cyan-500/25'
                                          }`}
                                        >
                                          {user.photoURL ? (
                                            <img src={user.photoURL} alt="" className="w-full h-full object-cover" />
                                          ) : (
                                            <UserIcon className={`w-4 h-4 ${user.isBlocked ? 'text-rose-400' : 'text-cyan-400'}`} />
                                          )}
                                        </div>
                                        <div className="min-w-0">
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="text-xs font-bold text-white truncate max-w-[160px]">
                                              {user.displayName || user.name || 'Anonymous'}
                                            </span>
                                            {user.isBlocked && (
                                              <span className="px-1.5 py-0.2 bg-rose-500 text-white text-[8px] font-black rounded uppercase">
                                                Blocked
                                              </span>
                                            )}
                                            {passInfo.isActive && (
                                              <span className="px-1.5 py-0.2 bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-[8px] font-bold rounded uppercase">
                                                {passInfo.planLabel}
                                              </span>
                                            )}
                                          </div>
                                          <div className="text-[10px] text-stone-400 truncate max-w-[220px]">
                                            {user.email || 'No email'}
                                          </div>
                                          <div className="text-[9px] text-stone-600 font-mono truncate max-w-[200px]">
                                            UID: {user.id}
                                          </div>
                                        </div>
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                      <span
                                        className={`text-sm font-black ${
                                          rank === 1
                                            ? 'text-amber-300'
                                            : hasUnexplainedSurplus
                                            ? 'text-rose-300'
                                            : 'text-cyan-400'
                                        }`}
                                      >
                                        {balance.toLocaleString(undefined, {
                                          minimumFractionDigits: 2,
                                          maximumFractionDigits: 2,
                                        })}
                                      </span>
                                      <span className="text-[9px] text-stone-500 ml-1">Cr</span>
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap text-stone-300">
                                      {approvedDeposit.toLocaleString(undefined, {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })}{' '}
                                      <span className="text-[9px] text-stone-500">Cr</span>
                                    </td>
                                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                      {user.isBlocked ? (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40">
                                          <Ban className="w-3 h-3" /> Blocked
                                        </span>
                                      ) : hasUnexplainedSurplus ? (
                                        <span
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40"
                                          title="বর্তমান ব্যালেন্স অনুমোদিত ডিপোজিটের তুলনায় বেশি — যাচাই করুন"
                                        >
                                          <AlertTriangle className="w-3 h-3" /> Check (+{roundCredits(balance - approvedDeposit).toFixed(0)})
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                          <ShieldCheck className="w-3 h-3" /> Verified
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                      <button
                                        type="button"
                                        onClick={() => handleToggleBlockUser(user.id, Boolean(user.isBlocked))}
                                        disabled={isProcessingAction === user.id}
                                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[10px] font-bold transition-all cursor-pointer disabled:opacity-50 ${
                                          user.isBlocked
                                            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25'
                                            : 'bg-rose-500/15 border-rose-500/35 text-rose-300 hover:bg-rose-500/25'
                                        }`}
                                        title={user.isBlocked ? 'Unblock User' : 'Block Suspicious Account'}
                                      >
                                        {isProcessingAction === user.id ? (
                                          <Loader2 className="w-3 h-3 animate-spin" />
                                        ) : user.isBlocked ? (
                                          <>
                                            <Unlock className="w-3 h-3" />
                                            <span>Unblock</span>
                                          </>
                                        ) : (
                                          <>
                                            <Ban className="w-3 h-3" />
                                            <span>Block</span>
                                          </>
                                        )}
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}

               {/* Daily Unique Active Users (Last 7 Days) */}
               <div className="p-5 rounded-2xl border border-stone-800 bg-[#0c111a] space-y-4">
                 <div className="flex items-center justify-between border-b border-stone-800/80 pb-3">
                   <div className="flex items-center gap-2">
                     <Users className="w-4 h-4 text-cyan-400" />
                     <h4 className="text-xs font-bold text-stone-100 uppercase tracking-wider">
                       Daily Unique Active Users (Last 7 Days)
                     </h4>
                   </div>
                   <span className="text-[9px] text-stone-500 font-mono">Unique Logins / Activity</span>
                 </div>
                 <div className="h-56 flex items-end justify-around gap-2 px-2 border-b border-stone-800 pb-2">
                   {(() => {
                     const days = [];
                     const now = new Date();
                     for (let i = 6; i >= 0; i--) {
                       const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
                       const dateStr = d.toISOString().split('T')[0];
                       const count = usersList.filter(u => {
                         const udStr = (u.updatedAt || u.createdAt || '').split('T')[0];
                         return udStr === dateStr;
                       }).length;
                       days.push({
                         label: d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
                         count,
                       });
                     }
                     const maxCount = Math.max(...days.map(d => d.count), 1);
                     return days.map((d, idx) => (
                       <div key={idx} className="flex-1 min-w-[40px] flex flex-col items-center group cursor-default">
                         <div className="w-full flex flex-col items-center justify-end relative h-40">
                           <span className="absolute -top-5 text-[9px] font-black text-cyan-400 drop-shadow-[0_0_8px_rgba(6,182,212,0.3)]">{d.count}</span>
                           <div
                             className="w-8 sm:w-12 bg-gradient-to-t from-cyan-600 to-teal-400 rounded-t-lg border-x border-t border-cyan-300/30 group-hover:from-cyan-500 group-hover:to-cyan-200 transition-all shadow-[0_0_15px_rgba(0,243,255,0.15)]"
                             style={{ height: `${Math.max(12, (d.count / maxCount) * 100)}%` }}
                           />
                         </div>
                         <span className="text-[7.5px] font-bold text-stone-500 mt-2 uppercase tracking-tighter whitespace-nowrap">{d.label}</span>
                       </div>
                     ));
                   })()}
                 </div>
               </div>

               {/* Monthly Unique Active Users (Last 6 Months) */}
               <div className="p-5 rounded-2xl border border-stone-800 bg-[#0c111a] space-y-4">
                 <div className="flex items-center justify-between border-b border-stone-800/80 pb-3">
                   <div className="flex items-center gap-2">
                     <Users className="w-4 h-4 text-fuchsia-400" />
                     <h4 className="text-xs font-bold text-stone-100 uppercase tracking-wider">
                       Monthly Unique Active Users (Last 6 Months)
                     </h4>
                   </div>
                   <span className="text-[9px] text-stone-500 font-mono">Unique Active Accounts</span>
                 </div>
                 <div className="h-56 flex items-end justify-around gap-2 px-2 border-b border-stone-800 pb-2">
                   {(() => {
                     const months = [];
                     const now = new Date();
                     for (let i = 5; i >= 0; i--) {
                       const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
                       const m = d.getUTCMonth();
                       const y = d.getUTCFullYear();
                       const count = usersList.filter(u => {
                         const ud = new Date(u.updatedAt || u.createdAt || Date.now());
                         return ud.getUTCMonth() === m && ud.getUTCFullYear() === y;
                       }).length;
                       months.push({ 
                         label: `${d.toLocaleString('en-US', { month: 'short' })} ${d.getFullYear().toString().slice(-2)}`, 
                         count 
                       });
                     }
                     const maxCount = Math.max(...months.map(m => m.count), 1);
                     return months.map((m, idx) => (
                       <div key={idx} className="flex-1 min-w-[50px] flex flex-col items-center group cursor-default">
                         <div className="w-full flex flex-col items-center justify-end relative h-40">
                           <span className="absolute -top-5 text-[9px] font-black text-fuchsia-400 drop-shadow-[0_0_8px_rgba(192,38,211,0.3)]">{m.count}</span>
                           <div 
                             className="w-10 sm:w-16 bg-gradient-to-t from-fuchsia-600 to-pink-400 rounded-t-lg border-x border-t border-fuchsia-300/30 group-hover:from-fuchsia-500 group-hover:to-fuchsia-200 transition-all shadow-[0_0_15px_rgba(255,0,234,0.15)]"
                             style={{ height: `${Math.max(12, (m.count / maxCount) * 100)}%` }}
                           />
                         </div>
                         <span className="text-[8px] font-black text-stone-500 mt-2 uppercase tracking-tighter whitespace-nowrap">{m.label}</span>
                       </div>
                     ));
                   })()}
                 </div>
               </div>

              {/* Users Search & List */}
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
                  <h4 className="text-[10px] font-bold text-stone-500 uppercase tracking-widest ml-1">User Management Directory</h4>
                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                    <div className="flex items-center gap-1 p-1 rounded-xl bg-black/40 border border-stone-800">
                      <button
                        type="button"
                        onClick={() => {
                          setUserDirectorySort('recent');
                          setUserPage(1);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                          userDirectorySort === 'recent'
                            ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                            : 'text-stone-400 hover:text-stone-200 border border-transparent'
                        }`}
                      >
                        Recent Active
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setUserDirectorySort('balance_desc');
                          setUserPage(1);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                          userDirectorySort === 'balance_desc'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                            : 'text-stone-400 hover:text-stone-200 border border-transparent'
                        }`}
                      >
                        Highest Balance
                      </button>
                    </div>
                    <div className="relative flex-1 sm:w-64">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-500" />
                      <input
                        type="text"
                        placeholder="Search by email..."
                        value={userSearchTerm}
                        onChange={(e) => {
                          setUserSearchTerm(e.target.value);
                          setUserPage(1);
                        }}
                        className="w-full bg-black/40 border border-stone-800 rounded-xl pl-10 pr-4 py-2 text-xs text-white focus:border-cyan-500/50 outline-none transition-all"
                      />
                    </div>
                  </div>
                </div>

                {(() => {
                  const filteredUsers = usersList
                    .filter(u => (u.email || '').toLowerCase().includes(userSearchTerm.toLowerCase()))
                    .sort((a, b) => {
                      if (userDirectorySort === 'balance_desc') {
                        const diff = getUserCreditBalance(b) - getUserCreditBalance(a);
                        if (diff !== 0) return diff;
                      }
                      return toEpochMs(b.updatedAt || b.createdAt) - toEpochMs(a.updatedAt || a.createdAt);
                    });
                  
                  const totalPages = Math.ceil(filteredUsers.length / usersPerPage);
                  const startIndex = (userPage - 1) * usersPerPage;
                  const paginatedUsers = filteredUsers.slice(startIndex, startIndex + usersPerPage);

                  if (filteredUsers.length === 0) {
                    return <div className="py-20 text-center text-stone-500 text-xs">No users found matching "{userSearchTerm}".</div>;
                  }

                  return (
                    <>
                      <div className="space-y-2">
                        {paginatedUsers.map((user) => {
                          const passInfo = getAccessPassStatus(user);
                          return (
                          <div key={user.id} className={`p-4 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${user.isBlocked ? 'bg-rose-950/10 border-rose-900/30' : 'bg-[#0c111a] border-stone-800 hover:border-cyan-500/30'}`}>
                            <div className="flex items-center gap-3 overflow-hidden">
                              <div className={`w-10 h-10 rounded-full flex items-center justify-center border shrink-0 ${user.isBlocked ? 'bg-rose-500/10 border-rose-500/20' : 'bg-cyan-500/10 border-cyan-500/20'}`}>
                                {user.photoURL ? (
                                  <img src={user.photoURL} alt="" className="w-full h-full rounded-full object-cover" />
                                ) : (
                                  <UserIcon className={`w-5 h-5 ${user.isBlocked ? 'text-rose-400' : 'text-cyan-400'}`} />
                                )}
                              </div>
                              <div className="flex flex-col overflow-hidden">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-xs font-bold text-white truncate">{user.displayName || user.name || 'Anonymous'}</span>
                                  {user.isBlocked && (
                                    <span className="px-1.5 py-0.5 bg-rose-500 text-white text-[8px] font-black rounded uppercase tracking-tighter">Blocked</span>
                                  )}
                                  {user.verifiedFace?.isVerified && (
                                    <span className="px-1.5 py-0.5 bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-[8px] font-bold rounded uppercase tracking-tighter">Face Verified</span>
                                  )}
                                  <span className={`px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-tighter border ${
                                    passInfo.isActive
                                      ? 'bg-cyan-500/15 border-cyan-400/40 text-[#00f3ff]'
                                      : 'bg-fuchsia-500/10 border-fuchsia-500/30 text-fuchsia-300'
                                  }`}>
                                    {passInfo.isActive ? `${passInfo.planLabel} (${passInfo.remainingLabel})` : passInfo.planLabel}
                                  </span>
                                </div>
                                <span className="text-[10px] text-stone-500 truncate">{user.email}</span>
                              </div>
                            </div>

                            <div className="flex items-center justify-between sm:justify-end gap-3 sm:gap-4 flex-wrap">
                              <div className="text-right">
                                <p className="text-xs font-bold text-cyan-500 font-mono tabular-nums">{getUserCreditBalance(user).toFixed(2)} Credits</p>
                                <p className="text-[8px] text-stone-600 uppercase font-black tracking-tighter">
                                  Active: {formatDate(user.updatedAt || user.createdAt)}
                                </p>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleAdminPassAction(user.id, 'grant_1_month')}
                                  disabled={isProcessingAction === `pass_${user.id}`}
                                  className="px-2.5 py-1.5 rounded-xl border bg-cyan-500/10 border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/20 text-[10px] font-bold transition-all cursor-pointer disabled:opacity-50"
                                  title="Grant / Extend +30 Days Access Pass"
                                >
                                  +30d Pass
                                </button>
                                {passInfo.isActive && (
                                  <button
                                    type="button"
                                    onClick={() => handleAdminPassAction(user.id, 'revoke')}
                                    disabled={isProcessingAction === `pass_${user.id}`}
                                    className="px-2.5 py-1.5 rounded-xl border bg-fuchsia-500/10 border-fuchsia-500/30 text-fuchsia-300 hover:bg-fuchsia-500/20 text-[10px] font-bold transition-all cursor-pointer disabled:opacity-50"
                                    title="Revoke Access Pass"
                                  >
                                    Revoke
                                  </button>
                                )}
                                {user.verifiedFace && (
                                  <button
                                    onClick={() => handleResetUserFace(user.id)}
                                    disabled={isProcessingAction === `face_${user.id}`}
                                    className="p-2 rounded-xl border bg-amber-500/10 border-amber-500/30 text-amber-400 hover:bg-amber-500/20 transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                    title="Delete / Reset Face Verification Data"
                                  >
                                    {isProcessingAction === `face_${user.id}` ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <>
                                        <Trash2 className="w-3.5 h-3.5" />
                                        <span className="text-[10px] font-bold">Reset Face</span>
                                      </>
                                    )}
                                  </button>
                                )}

                                <button
                                  onClick={() => handleToggleBlockUser(user.id, user.isBlocked)}
                                  disabled={isProcessingAction === user.id}
                                  className={`p-2 rounded-xl border transition-all flex items-center gap-2 group ${
                                    user.isBlocked 
                                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500 hover:bg-emerald-500/20' 
                                      : 'bg-rose-500/10 border-rose-500/30 text-rose-500 hover:bg-rose-500/20'
                                  }`}
                                  title={user.isBlocked ? 'Unblock User' : 'Block User'}
                                >
                                  {isProcessingAction === user.id ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                  ) : user.isBlocked ? (
                                    <>
                                      <Unlock className="w-4 h-4" />
                                      <span className="text-[10px] font-bold sm:hidden">Unblock</span>
                                    </>
                                  ) : (
                                    <>
                                      <Ban className="w-4 h-4" />
                                      <span className="text-[10px] font-bold sm:hidden">Block</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>
                          );
                        })}
                      </div>

                      {/* Pagination Controls */}
                      {totalPages > 1 && (
                        <div className="flex items-center justify-center gap-4 pt-4">
                          <button
                            onClick={() => setUserPage(p => Math.max(1, p - 1))}
                            disabled={userPage === 1}
                            className="p-2 rounded-lg bg-stone-900 border border-stone-800 text-stone-400 disabled:opacity-30 hover:text-cyan-400 hover:border-cyan-500/30 transition-all"
                          >
                            <ChevronLeft className="w-5 h-5" />
                          </button>
                          <div className="text-[10px] font-bold text-stone-500 uppercase tracking-widest">
                            Page <span className="text-cyan-400">{userPage}</span> of <span className="text-white">{totalPages}</span>
                          </div>
                          <button
                            onClick={() => setUserPage(p => Math.min(totalPages, p + 1))}
                            disabled={userPage === totalPages}
                            className="p-2 rounded-lg bg-stone-900 border border-stone-800 text-stone-400 disabled:opacity-30 hover:text-cyan-400 hover:border-cyan-500/30 transition-all"
                          >
                            <ChevronRight className="w-5 h-5" />
                          </button>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          )}

          {activeTab === 'history' && (
            <div className="space-y-4">
              {/* History Sub-tabs */}
              <div className="flex flex-wrap justify-center gap-2 p-1 bg-black/30 rounded-xl border border-stone-800/50 w-fit mx-auto mb-4">
                <button
                  onClick={() => setHistorySubTab('voice')}
                  className={`px-4 py-1.5 rounded-lg text-[10px] font-bold transition-all ${
                    historySubTab === 'voice'
                      ? 'bg-cyan-600 text-white shadow-[0_0_10px_rgba(6,182,212,0.4)]'
                      : 'text-stone-500 hover:text-stone-300'
                  }`}
                >
                  VOICE GENERATION
                </button>
                <button
                  onClick={() => setHistorySubTab('video')}
                  className={`px-4 py-1.5 rounded-lg text-[10px] font-bold transition-all ${
                    historySubTab === 'video'
                      ? 'bg-fuchsia-600 text-white shadow-[0_0_10px_rgba(192,38,211,0.4)]'
                      : 'text-stone-500 hover:text-stone-300'
                  }`}
                >
                  AVATAR GENERATION
                </button>
                <button
                  onClick={() => setHistorySubTab('character_replace')}
                  className={`px-4 py-1.5 rounded-lg text-[10px] font-bold transition-all ${
                    historySubTab === 'character_replace'
                      ? 'bg-amber-600 text-white shadow-[0_0_10px_rgba(217,119,6,0.4)]'
                      : 'text-stone-500 hover:text-stone-300'
                  }`}
                >
                  CHARACTER REPLACE
                </button>
                <button
                  onClick={() => setHistorySubTab('auto_caption')}
                  className={`px-4 py-1.5 rounded-lg text-[10px] font-bold transition-all ${
                    historySubTab === 'auto_caption'
                      ? 'bg-emerald-600 text-white shadow-[0_0_10px_rgba(16,185,129,0.4)]'
                      : 'text-stone-500 hover:text-stone-300'
                  }`}
                >
                  AUTO CAPTION
                </button>
              </div>

              {/* History List & Failed Filter */}
              {(() => {
                const tabHistory = genHistory.filter((h) => {
                  if (historySubTab === 'voice') return h.type === 'voice';
                  if (historySubTab === 'character_replace') {
                    return h.type === 'character_replace' || h.model?.includes('Character Replace');
                  }
                  if (historySubTab === 'auto_caption') {
                    return h.type === 'auto_caption' || h.model?.includes('Auto Caption');
                  }
                  if (historySubTab === 'video') {
                    return h.type === 'video' && !h.model?.includes('Character Replace') && !h.model?.includes('Auto Caption');
                  }
                  return false;
                });
                const failedItemsCount = tabHistory.filter((h) => h.status === 'failed').length;
                const displayedHistory =
                  historyStatusFilter === 'failed'
                    ? tabHistory.filter((h) => h.status === 'failed')
                    : tabHistory;

                return (
                  <div className="space-y-3">
                    {tabHistory.length > 0 && (
                      <div className="flex items-center justify-between px-1">
                        <span className="text-[10px] font-bold text-stone-500 uppercase tracking-wider">
                          Showing {displayedHistory.length} of {tabHistory.length} records
                        </span>
                        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-black/40 border border-stone-800/70">
                          <button
                            type="button"
                            onClick={() => setHistoryStatusFilter('all')}
                            className={`px-2.5 py-1 rounded-md text-[9px] font-bold uppercase transition-all cursor-pointer ${
                              historyStatusFilter === 'all'
                                ? 'bg-stone-800 text-white'
                                : 'text-stone-500 hover:text-stone-300'
                            }`}
                          >
                            ALL ({tabHistory.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setHistoryStatusFilter('failed')}
                            className={`px-2.5 py-1 rounded-md text-[9px] font-bold uppercase transition-all cursor-pointer ${
                              historyStatusFilter === 'failed'
                                ? 'bg-rose-600 text-white shadow-[0_0_10px_rgba(225,29,72,0.4)]'
                                : failedItemsCount > 0
                                ? 'text-rose-400 hover:text-rose-300'
                                : 'text-stone-500 hover:text-stone-300'
                            }`}
                          >
                            FAILED ({failedItemsCount})
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="space-y-2.5">
                      {displayedHistory.length === 0 ? (
                        <div className="py-20 text-center text-stone-500 text-xs">
                          {historyStatusFilter === 'failed'
                            ? `No failed ${historySubTab.replace('_', ' ')} records found.`
                            : `No ${historySubTab.replace('_', ' ')} history found.`}
                        </div>
                      ) : (
                        displayedHistory.map((item) => (
                          <div
                            key={item.id}
                            className={`p-3.5 rounded-xl border bg-[#0c111a] flex flex-col gap-2.5 group transition-all ${
                              item.status === 'failed'
                                ? 'border-rose-500/40 hover:border-rose-500/60'
                                : 'border-stone-800 hover:border-cyan-500/30'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <UserIcon className="w-3 h-3 text-stone-500" />
                                <span className="text-[10px] font-bold text-white">
                                  {item.userEmail}
                                </span>
                                <span className="text-stone-600 font-bold">•</span>
                                <span className="text-[9px] text-stone-500 font-mono">
                                  {formatDate(item.createdAt)}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                {item.status === 'failed' ? (
                                  <span className="text-[8px] font-black px-2 py-0.5 rounded uppercase tracking-widest bg-rose-500/20 text-rose-400 border border-rose-500/30">
                                    FAILED
                                  </span>
                                ) : (
                                  <span className={`text-[8px] font-black px-2 py-0.5 rounded uppercase tracking-widest ${
                                    item.isPaid 
                                      ? 'bg-fuchsia-500/20 text-fuchsia-400 border border-fuchsia-500/30' 
                                      : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                  }`}>
                                    {item.isPaid ? 'PAID' : 'FREE'}
                                  </span>
                                )}
                                <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-black/40 text-cyan-400 border border-cyan-500/20">
                                  {item.model}
                                </span>
                              </div>
                            </div>

                            <div className="grid grid-cols-4 gap-2 text-center">
                              <div className="p-2 rounded-lg bg-black/20 border border-stone-800/40">
                                <p className="text-[7px] text-stone-500 uppercase font-black tracking-tighter mb-0.5">SIZE</p>
                                <p className="text-[10px] font-bold text-stone-200">
                                  {item.type === 'voice' ? `${item.chars || 0} Chars` : `${item.duration || 0} Secs`}
                                </p>
                              </div>
                              <div className="p-2 rounded-lg bg-black/20 border border-stone-800/40">
                                <p className="text-[7px] text-stone-500 uppercase font-black tracking-tighter mb-0.5">API COST</p>
                                <p className="text-[10px] font-bold text-rose-400">
                                  {item.cost?.toFixed(2) || '0.00'} <span className="text-[7px]">Credits</span>
                                </p>
                              </div>
                              <div className="p-2 rounded-lg bg-black/20 border border-stone-800/40">
                                <p className="text-[7px] text-stone-500 uppercase font-black tracking-tighter mb-0.5">CHARGE</p>
                                <p className="text-[10px] font-bold text-cyan-400">
                                  {item.charge?.toFixed(2) || '0.00'} <span className="text-[7px]">Credits</span>
                                </p>
                              </div>
                              <div className="p-2 rounded-lg bg-emerald-500/5 border border-emerald-500/20">
                                <p className="text-[7px] text-emerald-500 uppercase font-black tracking-tighter mb-0.5">PROFIT</p>
                                <p className="text-[10px] font-bold text-emerald-400">
                                  {item.profit?.toFixed(2) || '0.00'} <span className="text-[7px]">Credits</span>
                                </p>
                              </div>
                            </div>

                            {item.status === 'failed' && (item.errorCode || item.errorMessage || item.errorStage) && (
                              <div className="p-2.5 rounded-lg bg-rose-950/30 border border-rose-500/30 text-left space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[9px] font-black uppercase tracking-wider text-rose-400">
                                    FAILURE REASON {item.errorStage ? `• STAGE: ${String(item.errorStage).toUpperCase()}` : ''}
                                  </span>
                                  {item.errorCode && (
                                    <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-[9px] font-mono font-bold text-rose-300">
                                      CODE: {item.errorCode}
                                    </span>
                                  )}
                                </div>
                                {item.errorMessage && (
                                  <p className="text-[11px] text-rose-200/90 leading-snug break-words">
                                    {item.errorMessage}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2 text-cyan-400 font-bold uppercase text-xs tracking-wider">
                  <Phone className="w-4 h-4" /> Payment Recipient Settings
                </div>
                <button
                  onClick={handleSavePaymentSettings}
                  disabled={isSavingPayment === 'all'}
                  className="px-6 py-2 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all flex items-center gap-2 shadow-[0_0_15px_rgba(6,182,212,0.3)]"
                >
                  {isSavingPayment === 'all' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : (savedSuccess ? <CheckCircle className="w-3.5 h-3.5" /> : <CheckCircle className="w-3.5 h-3.5" />)}
                  {savedSuccess ? 'Saved' : 'Save All Numbers'}
                </button>
              </div>

              {/* Payment Methods */}
              <div className="space-y-4">
                {(['bkash', 'nagad', 'rocket'] as const).map((method) => (
                   <div key={method} className="p-4 rounded-xl border border-stone-800 bg-[#0c111a] flex flex-col gap-4">
                    <div className="flex items-center gap-2 text-cyan-400 font-bold uppercase text-[7px] tracking-widest">
                      <Phone className="w-3 h-3" /> {method} Details
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[7px] font-black text-stone-500 uppercase ml-1 tracking-widest">Account Number</label>
                        <input
                          type="text"
                          value={paymentSettings?.[method]?.number || ''}
                          onChange={(e) => setPaymentSettings({
                            ...paymentSettings,
                            [method]: { ...paymentSettings[method], number: e.target.value }
                          })}
                          className="bg-black/60 border border-stone-800 rounded-xl px-4 py-3 text-base font-bold text-white focus:border-cyan-500/50 outline-none transition-all"
                          placeholder="017xxxxxxxx"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[7px] font-black text-stone-500 uppercase ml-1 tracking-widest">Account Type</label>
                        <select
                          value={paymentSettings?.[method]?.type || 'Personal'}
                          onChange={(e) => setPaymentSettings({
                            ...paymentSettings,
                            [method]: { ...paymentSettings[method], type: e.target.value }
                          })}
                          className="bg-black/60 border border-stone-800 rounded-xl px-4 py-3 text-base font-bold text-white focus:outline-none transition-all cursor-pointer appearance-none"
                        >
                          <option value="Personal">Personal</option>
                          <option value="Merchant">Merchant</option>
                          <option value="Agent">Agent</option>
                        </select>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'backup' && (
            <div className="space-y-6">
              {/* Live Database Overview Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-[#0c111a] border border-cyan-900/40">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">Live Users</div>
                  <div className="text-xl font-black text-cyan-300 mt-1">{usersList.length.toLocaleString()}</div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#0c111a] border border-emerald-900/40">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">Total User Credits</div>
                  <div className="text-xl font-black text-emerald-300 mt-1">
                    {roundCredits(
                      usersList.reduce((acc, u) => acc + (Number(u?.credits ?? u?.credit ?? 0) || 0), 0)
                    ).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#0c111a] border border-indigo-900/40">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">Payment Requests</div>
                  <div className="text-xl font-black text-indigo-300 mt-1">{allPaymentRequests.length.toLocaleString()}</div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#0c111a] border border-amber-900/40">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">History Records</div>
                  <div className="text-xl font-black text-amber-300 mt-1">{genHistory.length.toLocaleString()}</div>
                </div>
              </div>

              {backupError && (
                <div className="p-4 rounded-xl bg-rose-950/30 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-3">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div className="flex-1 break-words">{backupError}</div>
                  <button
                    onClick={() => setBackupError(null)}
                    className="text-rose-400 hover:text-rose-200 text-xs font-bold"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* Export Full ZIP Backup Card */}
              <div className="p-5 rounded-2xl border border-cyan-500/30 bg-[#0b111b] space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-cyan-300 font-bold text-sm">
                      <FileArchive className="w-4 h-4 text-cyan-400" />
                      <span>Export Full Database Backup (.zip)</span>
                    </div>
                    <p className="text-xs text-stone-400 leading-relaxed">
                      Downloads all users, credit balances, Access Passes, cloned voices, payment requests, system settings, and generation history in a single compressed ZIP archive + readable <code className="text-cyan-300">users_balance_summary.csv</code>.
                    </p>
                  </div>
                  <button
                    onClick={async () => {
                      setBackupError(null);
                      setIsExportingBackup(true);
                      setExportProgressMsg('Preparing export...');
                      setExportProgressPct(5);
                      try {
                        const result = await exportFullFirestoreBackupZip((msg, pct) => {
                          setExportProgressMsg(msg);
                          setExportProgressPct(pct);
                        });
                        setLastExportResult(result);
                      } catch (err: any) {
                        setBackupError(err?.message || 'Backup export failed.');
                      } finally {
                        setIsExportingBackup(false);
                      }
                    }}
                    disabled={isExportingBackup || isRestoringBackup}
                    className="px-5 py-3 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-2 shrink-0 shadow-[0_0_20px_rgba(6,182,212,0.25)] cursor-pointer"
                  >
                    {isExportingBackup ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Exporting ({exportProgressPct}%)</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4" />
                        <span>Download Full Backup (.zip)</span>
                      </>
                    )}
                  </button>
                </div>

                {isExportingBackup && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[11px] text-cyan-300 font-medium">
                      <span>{exportProgressMsg}</span>
                      <span>{exportProgressPct}%</span>
                    </div>
                    <div className="w-full h-2 bg-stone-900 rounded-full overflow-hidden border border-stone-800">
                      <div
                        className="h-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all duration-300"
                        style={{ width: `${exportProgressPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {lastExportResult && !isExportingBackup && (
                  <div className="p-4 rounded-xl bg-emerald-950/20 border border-emerald-500/30 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-emerald-300">
                      <span className="flex items-center gap-2">
                        <CheckCircle className="w-4 h-4" />
                        Backup Downloaded: {lastExportResult.fileName}
                      </span>
                      <span className="font-mono text-[11px] text-emerald-400">
                        {(lastExportResult.fileSizeBytes / 1024).toFixed(1)} KB
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[11px] text-stone-300">
                      <div>Users: <span className="font-bold text-white">{lastExportResult.manifest.counts.users}</span></div>
                      <div>Total Credits: <span className="font-bold text-emerald-300">{lastExportResult.manifest.totalUserCredits.toFixed(2)}</span></div>
                      <div>Voice Clones: <span className="font-bold text-white">{lastExportResult.manifest.counts.voice_clones}</span></div>
                      <div>Payments: <span className="font-bold text-white">{lastExportResult.manifest.counts.payment_requests}</span></div>
                    </div>
                  </div>
                )}
              </div>

              {/* Restore from ZIP Backup Card */}
              <div className="p-5 rounded-2xl border border-amber-500/30 bg-[#0b111b] space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
                      <Upload className="w-4 h-4 text-amber-400" />
                      <span>Restore Database from Backup (.zip)</span>
                    </div>
                    <p className="text-xs text-stone-400 leading-relaxed">
                      Upload a previously exported <code className="text-amber-300">playvear-firestore-backup-*.zip</code> file to inspect its contents and restore all user balances, passes, clones, and settings into the active Firebase project.
                    </p>
                  </div>

                  <label className="px-5 py-3 bg-amber-600/90 hover:bg-amber-500 text-white text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-2 shrink-0 cursor-pointer shadow-[0_0_20px_rgba(245,158,11,0.2)]">
                    {isInspectingZip ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Reading ZIP...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4" />
                        <span>Select Backup .zip</span>
                      </>
                    )}
                    <input
                      type="file"
                      accept=".zip,application/zip"
                      className="hidden"
                      disabled={isInspectingZip || isRestoringBackup}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setBackupError(null);
                        setLastRestoreResult(null);
                        setShowRestoreConfirm(false);
                        setIsInspectingZip(true);
                        try {
                          const parsed = await inspectBackupZip(file);
                          setParsedRestoreArchive(parsed);
                          setSelectedRestoreCollections([...BACKUP_COLLECTIONS]);
                        } catch (err: any) {
                          setParsedRestoreArchive(null);
                          setBackupError(err?.message || 'Could not read backup ZIP archive.');
                        } finally {
                          setIsInspectingZip(false);
                        }
                      }}
                    />
                  </label>
                </div>

                {parsedRestoreArchive && (
                  <div className="p-4 rounded-xl bg-black/40 border border-stone-800 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-800">
                      <div>
                        <div className="text-xs font-bold text-white flex items-center gap-2">
                          <FileArchive className="w-4 h-4 text-amber-400" />
                          <span>{parsedRestoreArchive.fileName}</span>
                        </div>
                        <div className="text-[11px] text-stone-400 mt-0.5">
                          Exported: {formatDate(parsedRestoreArchive.manifest.exportedAt)} · Source Project: <span className="font-mono text-stone-300">{parsedRestoreArchive.manifest.sourceProjectId || 'unknown'}</span>
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          setParsedRestoreArchive(null);
                          setShowRestoreConfirm(false);
                        }}
                        className="text-xs text-stone-400 hover:text-stone-200 px-2.5 py-1 rounded-lg border border-stone-700"
                      >
                        Clear
                      </button>
                    </div>

                    {/* Preview Counts */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                      <div className="p-2.5 rounded-lg bg-stone-900/70 border border-stone-800">
                        <div className="text-[10px] text-stone-400">Users in Backup</div>
                        <div className="font-bold text-cyan-300 text-sm">{parsedRestoreArchive.collections.users.length}</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-stone-900/70 border border-stone-800">
                        <div className="text-[10px] text-stone-400">Total Credits</div>
                        <div className="font-bold text-emerald-300 text-sm">
                          {parsedRestoreArchive.manifest.totalUserCredits.toFixed(2)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-stone-900/70 border border-stone-800">
                        <div className="text-[10px] text-stone-400">Cloned Voices</div>
                        <div className="font-bold text-indigo-300 text-sm">{parsedRestoreArchive.collections.voice_clones.length}</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-stone-900/70 border border-stone-800">
                        <div className="text-[10px] text-stone-400">Payment Requests</div>
                        <div className="font-bold text-amber-300 text-sm">{parsedRestoreArchive.collections.payment_requests.length}</div>
                      </div>
                    </div>

                    {/* Collection Selection */}
                    <div className="space-y-2">
                      <div className="text-[11px] font-bold text-stone-300 uppercase tracking-wider">
                        Collections to Restore
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {BACKUP_COLLECTIONS.map((colName) => {
                          const checked = selectedRestoreCollections.includes(colName);
                          const count = parsedRestoreArchive.collections[colName]?.length || 0;
                          return (
                            <label
                              key={colName}
                              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-all ${
                                checked
                                  ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-200'
                                  : 'bg-stone-900/40 border-stone-800 text-stone-400'
                              }`}
                            >
                              <span className="flex items-center gap-2 truncate">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    setShowRestoreConfirm(false);
                                    if (e.target.checked) {
                                      setSelectedRestoreCollections((prev) =>
                                        prev.includes(colName) ? prev : [...prev, colName]
                                      );
                                    } else {
                                      setSelectedRestoreCollections((prev) => prev.filter((c) => c !== colName));
                                    }
                                  }}
                                  className="accent-cyan-400"
                                />
                                <span className="truncate font-mono text-[11px]">{colName}</span>
                              </span>
                              <span className="text-[10px] font-bold text-stone-400">{count}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    {/* Cross-Project Verified Email Auto-Migration Toggle */}
                    <label className="flex items-start gap-3 p-3.5 rounded-xl bg-indigo-950/25 border border-indigo-500/30 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createEmailMigrationIndex}
                        onChange={(e) => {
                          setCreateEmailMigrationIndex(e.target.checked);
                          setShowRestoreConfirm(false);
                        }}
                        className="mt-1 accent-indigo-400"
                      />
                      <div className="space-y-0.5 text-xs">
                        <div className="font-bold text-indigo-200 flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-indigo-400" />
                          <span>Enable Cross-Project Auto-Migration (Match by Verified Email)</span>
                        </div>
                        <p className="text-[11px] text-stone-400 leading-relaxed">
                          Recommended when restoring onto a <strong className="text-stone-200">new Firebase account/project</strong>. When a returning customer signs in with Google on the new Firebase project (and receives a new Auth UID), their saved credit balance, Access Pass, daily counters, verified faces, and cloned voices automatically transfer to their new account.
                        </p>
                      </div>
                    </label>

                    {/* Restore Progress */}
                    {isRestoringBackup && (
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-[11px] text-amber-300 font-medium">
                          <span>{restoreProgressMsg}</span>
                          <span>{restoreProgressPct}%</span>
                        </div>
                        <div className="w-full h-2 bg-stone-900 rounded-full overflow-hidden border border-stone-800">
                          <div
                            className="h-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all duration-300"
                            style={{ width: `${restoreProgressPct}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Action / Two-step confirmation (no window.confirm) */}
                    <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                      {!showRestoreConfirm ? (
                        <button
                          onClick={() => setShowRestoreConfirm(true)}
                          disabled={isRestoringBackup || (selectedRestoreCollections.length === 0 && !createEmailMigrationIndex)}
                          className="px-5 py-2.5 bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-xs font-bold rounded-xl transition-all flex items-center gap-2 cursor-pointer"
                        >
                          <Upload className="w-4 h-4" />
                          <span>Restore Selected Data</span>
                        </button>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 bg-rose-950/30 border border-rose-500/40 px-3.5 py-2 rounded-xl">
                          <span className="text-xs text-rose-200 font-semibold">
                            Overwrite / merge {selectedRestoreCollections.length} collection(s)?
                          </span>
                          <button
                            onClick={() => setShowRestoreConfirm(false)}
                            disabled={isRestoringBackup}
                            className="px-3 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 text-xs font-bold"
                          >
                            Cancel
                          </button>
                          <button
                            onClick={async () => {
                              if (!parsedRestoreArchive) return;
                              setBackupError(null);
                              setIsRestoringBackup(true);
                              setRestoreProgressMsg('Starting batched Firestore restore...');
                              setRestoreProgressPct(5);
                              try {
                                const res = await restoreFullFirestoreBackupZip(
                                  parsedRestoreArchive,
                                  {
                                    restoreCollections: selectedRestoreCollections,
                                    createEmailMigrationIndex,
                                  },
                                  (msg, pct) => {
                                    setRestoreProgressMsg(msg);
                                    setRestoreProgressPct(pct);
                                  }
                                );
                                setLastRestoreResult(res);
                                setShowRestoreConfirm(false);
                              } catch (err: any) {
                                setBackupError(err?.message || 'Restore failed.');
                              } finally {
                                setIsRestoringBackup(false);
                              }
                            }}
                            disabled={isRestoringBackup}
                            className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5"
                          >
                            {isRestoringBackup ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
                            <span>Confirm Restore Now</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {lastRestoreResult && (
                  <div className="p-4 rounded-xl bg-emerald-950/25 border border-emerald-500/40 space-y-2">
                    <div className="text-xs font-bold text-emerald-300 flex items-center gap-2">
                      <CheckCircle className="w-4 h-4" />
                      <span>
                        Restore Complete — {lastRestoreResult.totalDocumentsWritten.toLocaleString()} documents written
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-stone-300">
                      <div>Users: <span className="font-bold text-white">{lastRestoreResult.restoredCounts.users}</span></div>
                      <div>Voice Clones: <span className="font-bold text-white">{lastRestoreResult.restoredCounts.voice_clones}</span></div>
                      <div>Payments: <span className="font-bold text-white">{lastRestoreResult.restoredCounts.payment_requests}</span></div>
                      <div>Email Migration Profiles: <span className="font-bold text-indigo-300">{lastRestoreResult.migrationSnapshotsCreated}</span></div>
                    </div>
                  </div>
                )}
              </div>

              {/* New Firebase Account Migration Guide */}
              <div className="p-5 rounded-2xl border border-stone-800 bg-[#090e17] space-y-2.5">
                <div className="text-xs font-bold text-cyan-300 uppercase tracking-wider flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-cyan-400" />
                  <span>New Firebase Account Migration Guide</span>
                </div>
                <ol className="list-decimal list-inside space-y-1.5 text-xs text-stone-300 leading-relaxed">
                  <li>Download regular <span className="text-cyan-300 font-semibold">.zip</span> backups from this tab and keep them stored safely offline or in Google Drive.</li>
                  <li>If switching to a brand-new Firebase account, update your Firebase config + deploy the Firestore security rules on the new project, and make sure Google Sign-In is enabled with admin email <code className="text-cyan-300">vortexesports150@gmail.com</code>.</li>
                  <li>Sign in as Admin, open <span className="text-amber-300 font-semibold">Admin Panel → Backup &amp; Restore</span>, select your <code className="text-amber-300">.zip</code> file with <span className="text-indigo-300 font-semibold">Cross-Project Auto-Migration</span> enabled, and click <span className="text-emerald-300 font-semibold">Confirm Restore Now</span>.</li>
                  <li>Existing customers can simply sign in with their same Google email — their exact credit balance, Access Pass, verified face/avatars, daily usage limits, and cloned voices migrate automatically on first login.</li>
                </ol>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Payment Action (Approve / Reject) Confirmation Dialog */}
      {pendingPaymentAction && (() => {
        const isRejectAction = pendingPaymentAction.type === 'reject';
        const targetReq = pendingPaymentAction.request;
        return (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150"
            onClick={() => {
              if (isProcessingAction === null) setPendingPaymentAction(null);
            }}
          >
            <div
              className={`w-full max-w-md rounded-2xl bg-[#0e1522] border p-5 space-y-4 ${
                isRejectAction
                  ? 'border-rose-500/45 shadow-[0_0_40px_rgba(244,63,94,0.2)]'
                  : 'border-cyan-500/40 shadow-[0_0_40px_rgba(6,182,212,0.2)]'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                    isRejectAction
                      ? 'bg-rose-500/15 border-rose-400/40'
                      : 'bg-amber-500/15 border-amber-400/40'
                  }`}
                >
                  {isRejectAction ? (
                    <XCircle className="w-5 h-5 text-rose-400" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-amber-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-black text-white">
                    {isRejectAction ? 'Confirm Payment Rejection?' : 'Confirm Payment Approval?'}
                  </h3>
                  <p className="text-xs text-stone-400 mt-0.5 leading-relaxed">
                    {isRejectAction
                      ? 'Are you sure you want to reject / cancel this payment request? No credits will be added to the user and it will move to the Rejected tab.'
                      : 'Please verify the transaction details below before confirming. Once confirmed, credits will be added to the user’s account immediately.'}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-black/45 border border-stone-800 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-stone-400">User Email</span>
                  <span className="font-bold text-white truncate">{targetReq.userEmail}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-stone-400">Amount</span>
                  <span className="font-black text-emerald-400">{targetReq.amount} BDT</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-stone-400">{isRejectAction ? 'Credits Requested' : 'Credits to Add'}</span>
                  <span className="font-black text-cyan-400">{targetReq.credits} Credits</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-stone-400">Method &amp; TRX ID</span>
                  <span className="font-mono text-[11px] font-bold text-amber-300 uppercase">
                    {targetReq.method} • {targetReq.transactionId}
                  </span>
                </div>
                {targetReq.autoAccessPassPlan === '1_month' && (
                  <div className="pt-1 border-t border-stone-800/80">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-400/40">
                      ⚡ Auto-Activate 1 Month Access Pass (-49 Credits)
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingPaymentAction(null)}
                  disabled={isProcessingAction !== null}
                  className="px-4 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 disabled:opacity-50 text-stone-200 text-xs font-bold transition-colors cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (isRejectAction) {
                      await handleRejectRequest(targetReq.id);
                    } else {
                      await handleApproveRequest(targetReq);
                    }
                    setPendingPaymentAction(null);
                  }}
                  disabled={isProcessingAction !== null}
                  className={`px-4 py-2 rounded-xl disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 ${
                    isRejectAction
                      ? 'bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 shadow-[0_0_16px_rgba(244,63,94,0.35)]'
                      : 'bg-gradient-to-r from-cyan-600 to-teal-600 hover:from-cyan-500 hover:to-teal-500 shadow-[0_0_16px_rgba(6,182,212,0.35)]'
                  }`}
                >
                  {isProcessingAction === targetReq.id ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{isRejectAction ? 'Rejecting...' : 'Approving...'}</span>
                    </>
                  ) : isRejectAction ? (
                    <>
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Confirm Reject</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle className="w-3.5 h-3.5" />
                      <span>Confirm Approve</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
