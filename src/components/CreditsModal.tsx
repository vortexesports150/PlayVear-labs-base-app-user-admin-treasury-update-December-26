import React, { useState, useEffect } from 'react';
import { X, Copy, Check, Loader2, Clock, CheckCircle, AlertCircle, Coins } from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { collection, addDoc, query, where, onSnapshot, orderBy, Timestamp, doc } from 'firebase/firestore';

interface PaymentRequest {
  id: string;
  amount: number;
  credits: number;
  method: 'bkash' | 'nagad' | 'rocket';
  transactionId: string;
  autoAccessPassPlan?: '1_month';
  autoAccessPassApplied?: boolean;
  status: 'pending' | 'completed' | 'rejected';
  createdAt: any;
}

interface CreditsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  userEmail: string;
  defaultTab?: 'add' | 'history';
  hasActiveAccessPass?: boolean;
}

const MIN_TOPUP_CREDITS = 100;
const AUTO_PASS_COST_CREDITS = 49;

export const CreditsModal: React.FC<CreditsModalProps> = ({
  isOpen,
  onClose,
  userId,
  userEmail,
  defaultTab = 'add',
  hasActiveAccessPass = false,
}) => {
  const [activeTab, setActiveTab] = useState<'add' | 'history'>('add');
  const [selectedMethod, setSelectedMethod] = useState<'bkash' | 'nagad' | 'rocket'>('bkash');
  const [amount, setAmount] = useState<string>('100');
  const [transactionId, setTransactionId] = useState<string>('');
  const [autoActivatePass, setAutoActivatePass] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [requests, setRequests] = useState<PaymentRequest[]>([]);
  const [copied, setCopied] = useState<string | null>(null);
  const [settings, setSettings] = useState<any>(null);

  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const openedAtRef = React.useRef<number>(Date.now());

  // Always reset to Deposit tab ('add') whenever modal opens or closes
  useEffect(() => {
    setActiveTab(defaultTab || 'add');
    openedAtRef.current = Date.now();
    if (!isOpen) {
      setAmount('100');
      setTransactionId('');
      setAutoActivatePass(false);
      setSubmittedMessage(null);
      setFormError(null);
    }
  }, [isOpen, defaultTab]);

  // Ensure auto-activate flag resets whenever user already has an active pass
  useEffect(() => {
    if (hasActiveAccessPass) {
      setAutoActivatePass(false);
    }
  }, [hasActiveAccessPass]);

  // Also listen for global open-credits-modal event to guarantee Deposit tab is active
  useEffect(() => {
    const handleOpenCreditsEvent = () => {
      setActiveTab('add');
      openedAtRef.current = Date.now();
      setSubmittedMessage(null);
      setFormError(null);
    };
    window.addEventListener('open-credits-modal', handleOpenCreditsEvent);
    return () => window.removeEventListener('open-credits-modal', handleOpenCreditsEvent);
  }, []);

  const handleTabClick = (tab: 'add' | 'history') => {
    // Prevent mobile touch tap-through ghost clicks immediately upon modal open (< 500ms)
    if (tab === 'history' && Date.now() - openedAtRef.current < 500) {
      return;
    }
    setActiveTab(tab);
  };

  useEffect(() => {
    if (!isOpen) return;

    const unsubscribeSettings = onSnapshot(
      doc(db, 'settings', 'payment'),
      (docSnap) => {
        if (docSnap.exists()) {
          setSettings(docSnap.data());
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'settings/payment');
      }
    );

    return () => {
      unsubscribeSettings();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'history') return;
    if (!userId || !auth.currentUser || auth.currentUser.uid !== userId) return;

    const q = query(
      collection(db, 'payment_requests'),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc')
    );
    const unsubscribeRequests = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })) as PaymentRequest[];
        setRequests(items);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'payment_requests');
      }
    );

    return () => {
      unsubscribeRequests();
    };
  }, [isOpen, userId, activeTab]);

  const handleCopy = (text: string, type: string) => {
    navigator.clipboard.writeText(text);
    setCopied(type);
    setTimeout(() => setCopied(null), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const numAmount = parseFloat(amount);
    if (!Number.isFinite(numAmount) || numAmount < MIN_TOPUP_CREDITS) {
      setFormError(`Minimum top-up amount is ${MIN_TOPUP_CREDITS} BDT (${MIN_TOPUP_CREDITS} Credits).`);
      return;
    }
    const trimmedTrx = transactionId.trim();
    if (trimmedTrx.length < 3) {
      setFormError('Please enter a valid Transaction ID.');
      return;
    }

    setIsSubmitting(true);
    setSubmittedMessage(null);
    try {
      const credits = numAmount;
      const shouldAutoActivate = !hasActiveAccessPass && autoActivatePass;

      const payload: Record<string, any> = {
        userId,
        userEmail,
        amount: numAmount,
        credits,
        method: selectedMethod,
        transactionId: trimmedTrx,
        status: 'pending',
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      };
      if (shouldAutoActivate) {
        payload.autoAccessPassPlan = '1_month';
      }

      await addDoc(collection(db, 'payment_requests'), payload);

      setAmount('100');
      setTransactionId('');
      setAutoActivatePass(false);
      setSubmittedMessage(
        shouldAutoActivate
          ? 'Deposit request submitted with Auto-Activate 1 Month Access Pass (-49 Credits)! Admin will verify shortly.'
          : 'Deposit request submitted! Admin will verify and add credits shortly.'
      );
      setActiveTab('add');
    } catch (error) {
      console.error('Error submitting request:', error);
      setFormError('Failed to submit deposit request. Please check your details and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md animate-in fade-in duration-200"
    >
      <div className="bg-[#090b0e] border border-[#00f3ff]/30 w-full max-w-md rounded-[24px] overflow-hidden shadow-[0_0_40px_rgba(0,243,255,0.15)] flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-200">
        
        {/* Header - Brand Colors Balanced */}
        <div className="p-5 border-b border-stone-800/80 flex items-center justify-between bg-[#0d1017]/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#00f3ff]/10 border border-[#00f3ff]/30 flex items-center justify-center shadow-[0_0_15px_rgba(0,243,255,0.2)]">
              <Coins className="w-5 h-5 text-[#00f3ff]" />
            </div>
            <div>
              <h2 className="text-lg font-black text-white tracking-tight font-['Plus_Jakarta_Sans',sans-serif]">
                Add Credits
              </h2>
              <p className="text-[9px] text-stone-500 uppercase font-bold tracking-widest leading-none mt-0.5">
                Labs Payment System
              </p>
            </div>
          </div>
          <button onClick={() => { setActiveTab('add'); onClose(); }} className="p-2 hover:bg-white/5 rounded-full text-stone-500 hover:text-white transition-all cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs - Neon Cyan Focus */}
        <div className="flex border-b border-stone-800/80 bg-[#0d1017]/40 px-2">
          <button
            id="credits-tab-deposit-btn"
            type="button"
            onClick={() => handleTabClick('add')}
            className={`flex-1 py-4 text-[11px] font-black uppercase tracking-widest transition-all relative cursor-pointer ${
              activeTab === 'add' ? 'text-[#00f3ff]' : 'text-stone-600 hover:text-stone-300'
            }`}
          >
            Deposit
            {activeTab === 'add' && <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-12 h-1 bg-[#00f3ff] rounded-t-full shadow-[0_-4px_10px_rgba(0,243,255,0.5)]" />}
          </button>
          <button
            id="credits-tab-history-btn"
            type="button"
            onClick={() => handleTabClick('history')}
            className={`flex-1 py-4 text-[11px] font-black uppercase tracking-widest transition-all relative cursor-pointer ${
              activeTab === 'history' ? 'text-[#00f3ff]' : 'text-stone-600 hover:text-stone-300'
            }`}
          >
            History
            {activeTab === 'history' && <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-12 h-1 bg-[#00f3ff] rounded-t-full shadow-[0_-4px_10px_rgba(0,243,255,0.5)]" />}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 scrollbar-thin">
          {activeTab === 'add' ? (
            <div className="flex flex-col gap-7">
              {submittedMessage && (
                <div className="bg-emerald-500/10 border border-emerald-500/40 rounded-2xl p-4 flex items-center gap-3 text-emerald-300 text-xs font-bold shadow-[0_0_15px_rgba(16,185,129,0.15)] animate-in fade-in">
                  <CheckCircle className="w-5 h-5 text-emerald-400 shrink-0" />
                  <span>{submittedMessage}</span>
                </div>
              )}

              {/* Method Selector - Neon Cyan */}
              <div className="grid grid-cols-3 gap-2.5">
                {(['bkash', 'nagad', 'rocket'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setSelectedMethod(m)}
                    className={`py-3 rounded-2xl border text-[10px] font-black uppercase tracking-widest transition-all ${
                      selectedMethod === m
                        ? 'bg-[#00f3ff]/10 border-[#00f3ff]/60 text-[#00f3ff] shadow-[0_0_15px_rgba(0,243,255,0.1)]'
                        : 'bg-[#121620] border-stone-800 text-stone-500 hover:border-stone-700'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              {/* Account Info - Cyan & Magenta Mix with Neon Highlighted Account Type */}
              {settings?.[selectedMethod] ? (() => {
                const rawType = (settings[selectedMethod].type || 'Personal').trim();
                const lowerType = rawType.toLowerCase();
                
                let badgeStyle = {
                  label: `${rawType} Account`,
                  containerClass: 'bg-cyan-500/15 border-cyan-400/50 text-cyan-300 shadow-[0_0_15px_rgba(0,243,255,0.25)]',
                  dotClass: 'bg-cyan-400',
                  instruction: 'Use "Send Money" to the Personal account above, then enter the Transaction ID below.'
                };

                if (lowerType.includes('merchant')) {
                  badgeStyle = {
                    label: `${rawType} Account`,
                    containerClass: 'bg-amber-400/20 border-amber-400/60 text-amber-300 shadow-[0_0_15px_rgba(251,191,36,0.3)]',
                    dotClass: 'bg-amber-400',
                    instruction: 'Use "Payment" to the Merchant account above, then enter the Transaction ID below.'
                  };
                } else if (lowerType.includes('agent')) {
                  badgeStyle = {
                    label: `${rawType} Account`,
                    containerClass: 'bg-emerald-400/20 border-emerald-400/60 text-emerald-300 shadow-[0_0_15px_rgba(52,211,153,0.3)]',
                    dotClass: 'bg-emerald-400',
                    instruction: 'Use "Cash Out" to the Agent account above, then enter the Transaction ID below.'
                  };
                }

                return (
                  <div className="bg-[#121620]/90 border border-stone-800/80 rounded-2xl p-5 flex flex-col gap-4 relative overflow-hidden group">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-[#00f3ff]/5 blur-3xl rounded-full -mr-16 -mt-16 group-hover:bg-[#00f3ff]/10 transition-colors" />
                    
                    <div className="flex items-center justify-between gap-2 relative z-10">
                      {/* Highlighted Account Type Badge with Neon Glow */}
                      <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-[11px] font-black uppercase tracking-wider backdrop-blur-md ${badgeStyle.containerClass}`}>
                        <span className={`w-2 h-2 rounded-full shrink-0 ${badgeStyle.dotClass} animate-pulse shadow-[0_0_8px_currentColor]`} />
                        <span>{badgeStyle.label}</span>
                      </div>
                      
                      <span className="text-[8px] text-fuchsia-400 font-black bg-fuchsia-500/10 px-2.5 py-1 rounded-full uppercase border border-fuchsia-500/20 shadow-[0_0_10px_rgba(217,70,239,0.1)]">
                        Active Portal
                      </span>
                    </div>
                    
                    <div className="flex items-center justify-between gap-4 relative z-10">
                      <span className="text-2xl font-mono font-black text-white tracking-widest drop-shadow-[0_0_8px_rgba(255,255,255,0.3)]">
                        {settings[selectedMethod].number}
                      </span>
                      <button
                        onClick={() => handleCopy(settings[selectedMethod].number, selectedMethod)}
                        className="p-2.5 bg-[#00f3ff]/10 hover:bg-[#00f3ff]/20 border border-[#00f3ff]/30 rounded-xl text-[#00f3ff] transition-all active:scale-90"
                      >
                        {copied === selectedMethod ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      </button>
                    </div>

                    <div className="text-[10px] text-stone-300 bg-stone-900/70 border border-stone-800/90 rounded-xl px-3 py-2 leading-relaxed font-medium relative z-10 flex items-center gap-2">
                      <span className="text-[#00f3ff] font-bold text-xs">ℹ</span>
                      <span>{badgeStyle.instruction}</span>
                    </div>
                  </div>
                );
              })() : (
                <div className="py-6 border-2 border-dashed border-stone-800/50 rounded-2xl text-center">
                  <p className="text-[11px] font-bold text-stone-600 uppercase tracking-widest">Portal Offline</p>
                </div>
              )}

              {/* Conversion Rate Note Badge */}
              <div className="bg-[#00f3ff]/5 border border-[#00f3ff]/30 rounded-2xl px-4 py-3 flex items-center justify-between shadow-[0_0_15px_rgba(0,243,255,0.08)]">
                <div className="flex items-center gap-2">
                  <Coins className="w-4 h-4 text-[#00f3ff]" />
                  <span className="text-xs font-bold text-stone-200">Exchange Rate Note</span>
                </div>
                <span className="text-xs font-mono font-black text-[#00f3ff] bg-[#00f3ff]/10 px-3 py-1 rounded-xl border border-[#00f3ff]/40 shadow-[0_0_10px_rgba(0,243,255,0.2)]">
                  1 Credit = 1 BDT
                </span>
              </div>

              {formError && (
                <div className="bg-fuchsia-500/10 border border-fuchsia-500/40 rounded-2xl p-3.5 flex items-center gap-2.5 text-fuchsia-200 text-xs font-bold animate-in fade-in">
                  <AlertCircle className="w-4 h-4 text-fuchsia-400 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Package Grid - Minimum 100 Credits */}
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between px-1">
                  <label className="text-[10px] font-black text-stone-500 uppercase tracking-widest flex items-center gap-2">
                    Select Package
                  </label>
                  <span className="text-[10px] font-bold text-cyan-400">
                    Min Top-Up: 100 Credits
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {[100, 200, 500, 1000].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setAmount(c.toString());
                        setFormError(null);
                      }}
                      className={`py-3.5 rounded-2xl border flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                        amount === c.toString()
                          ? 'bg-fuchsia-500/15 border-fuchsia-500/60 text-fuchsia-300 shadow-[0_0_15px_rgba(217,70,239,0.2)]'
                          : 'bg-[#121620] border-stone-800 text-stone-400 hover:border-cyan-500/40 hover:text-white'
                      }`}
                    >
                      <span className="text-sm font-black tracking-tight">{c}</span>
                      <span className="text-[7px] font-black text-stone-500 uppercase tracking-tighter">Credits</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Conditional Auto-Activate 1 Month Access Pass (Shown ONLY when user has no active Access Pass) */}
              {!hasActiveAccessPass && (
                <label
                  htmlFor="auto-access-pass-checkbox"
                  className={`rounded-2xl p-4 border transition-all cursor-pointer select-none flex flex-col gap-2.5 ${
                    autoActivatePass
                      ? 'bg-gradient-to-br from-cyan-950/60 via-[#0c1424] to-fuchsia-950/30 border-[#00f3ff]/60 shadow-[0_0_18px_rgba(0,243,255,0.16)]'
                      : 'bg-[#0e131e] border-cyan-500/25 hover:border-cyan-400/50'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      id="auto-access-pass-checkbox"
                      type="checkbox"
                      checked={autoActivatePass}
                      onChange={(e) => setAutoActivatePass(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-[#00f3ff] rounded cursor-pointer shrink-0"
                    />
                    <div className="flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-black text-white">
                          Auto-Activate 1 Month Access Pass
                        </span>
                        <span className="text-[10px] font-black font-mono px-2 py-0.5 rounded-full bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-500/40">
                          49 Credits · <span className="line-through text-stone-400">100</span>
                        </span>
                      </div>
                      <p className="text-[11px] text-stone-400 leading-snug">
                        Deducts 49 Credits upon deposit approval to activate 30 days of full Access Pass automatically.
                      </p>
                    </div>
                  </div>

                  {autoActivatePass && Number.isFinite(parseFloat(amount)) && parseFloat(amount) >= MIN_TOPUP_CREDITS && (
                    <div className="pt-2 border-t border-cyan-500/20 grid grid-cols-2 gap-2 text-[10px] font-mono">
                      <div className="bg-black/40 rounded-xl px-2.5 py-1.5 border border-fuchsia-500/25">
                        <span className="text-stone-400 block">1 Month Access Pass</span>
                        <span className="text-fuchsia-300 font-black">-{AUTO_PASS_COST_CREDITS} Credits</span>
                      </div>
                      <div className="bg-black/40 rounded-xl px-2.5 py-1.5 border border-cyan-500/25">
                        <span className="text-stone-400 block">Wallet Balance</span>
                        <span className="text-[#00f3ff] font-black">
                          +{(parseFloat(amount) - AUTO_PASS_COST_CREDITS).toFixed(0)} Credits
                        </span>
                      </div>
                    </div>
                  )}
                </label>
              )}

              {/* Form - Main UI Focus Cyan */}
              <form onSubmit={handleSubmit} className="flex flex-col gap-5">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between px-1">
                    <label className="text-[10px] font-black text-stone-500 uppercase tracking-widest">Amount (BDT · Min 100)</label>
                    {amount && (
                      <span className="text-[9px] font-black text-fuchsia-400 uppercase tracking-tight">
                        {amount} Credits
                      </span>
                    )}
                  </div>
                  <input
                    type="number"
                    min={MIN_TOPUP_CREDITS}
                    step="1"
                    value={amount}
                    onChange={(e) => {
                      setAmount(e.target.value);
                      setFormError(null);
                    }}
                    placeholder="100"
                    required
                    className="w-full bg-[#121620] border border-stone-800 rounded-2xl px-5 py-4 text-sm font-bold text-white placeholder:text-stone-700 focus:outline-none focus:border-[#00f3ff]/50 focus:bg-[#00f3ff]/5 transition-all shadow-inner"
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <label className="text-[10px] font-black text-stone-500 uppercase tracking-widest ml-1">Transaction ID</label>
                  <input
                    type="text"
                    value={transactionId}
                    onChange={(e) => {
                      setTransactionId(e.target.value);
                      setFormError(null);
                    }}
                    placeholder="Enter TRX ID"
                    required
                    className="w-full bg-[#121620] border border-stone-800 rounded-2xl px-5 py-4 text-sm font-mono font-bold text-white placeholder:text-stone-700 focus:outline-none focus:border-[#00f3ff]/50 focus:bg-[#00f3ff]/5 transition-all shadow-inner"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting || !settings?.[selectedMethod]}
                  className="w-full mt-2 bg-gradient-to-r from-[#00f3ff] to-cyan-600 hover:brightness-110 disabled:grayscale disabled:opacity-30 text-stone-950 font-black py-4.5 rounded-[18px] text-[13px] uppercase tracking-[0.15em] transition-all shadow-[0_10px_25px_rgba(0,243,255,0.25)] flex items-center justify-center gap-2 active:scale-[0.97] cursor-pointer"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    'Submit Request'
                  )}
                </button>
              </form>
            </div>
          ) : (
            /* History - Modern Dark List */
            <div className="flex flex-col gap-3.5">
              {requests.length === 0 ? (
                <div className="py-24 text-center flex flex-col items-center gap-4">
                  <div className="w-16 h-16 rounded-full bg-stone-900 flex items-center justify-center border border-stone-800/50">
                    <Clock className="w-8 h-8 text-stone-800" />
                  </div>
                  <p className="text-[11px] font-bold text-stone-600 uppercase tracking-widest">No transaction data</p>
                </div>
              ) : (
                requests.map((req) => (
                  <div key={req.id} className="bg-[#121620]/60 border border-stone-800/60 rounded-2xl p-4 flex items-center justify-between gap-4 group hover:bg-[#121620] hover:border-stone-700 transition-all">
                    <div className="flex flex-col gap-1.5 overflow-hidden">
                      <div className="flex items-center gap-2.5">
                        <span className="text-[9px] font-black uppercase tracking-widest text-[#00f3ff]/80">{req.method}</span>
                        <span className="text-[10px] font-mono text-stone-600 truncate">{req.transactionId}</span>
                      </div>
                      <span className="text-[15px] font-black text-white tracking-tight">{req.amount} BDT</span>
                    </div>
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      {req.status === 'pending' && (
                        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/5 border border-amber-500/20 text-amber-500 shadow-[0_0_15px_rgba(245,158,11,0.05)]">
                          <Clock className="w-3 h-3" />
                          <span className="text-[9px] font-black uppercase tracking-tight">Pending</span>
                        </div>
                      )}
                      {req.status === 'completed' && (
                        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/5 border border-emerald-500/20 text-emerald-400 shadow-[0_0_15px_rgba(52,211,153,0.05)]">
                          <CheckCircle className="w-3 h-3" />
                          <span className="text-[9px] font-black uppercase tracking-tight">Success</span>
                        </div>
                      )}
                      {req.status === 'rejected' && (
                        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-500/5 border border-rose-500/20 text-rose-500 shadow-[0_0_15px_rgba(244,63,94,0.05)]">
                          <AlertCircle className="w-3 h-3" />
                          <span className="text-[9px] font-black uppercase tracking-tight">Failed</span>
                        </div>
                      )}
                      <span className="text-[8px] text-stone-700 font-bold uppercase tracking-widest">
                        {req.createdAt && (req.createdAt as any).toDate ? (req.createdAt as any).toDate().toLocaleDateString('en-GB') : ''}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Footer Accent - Magenta (Final touch) */}
        <div className="p-3 bg-fuchsia-500/5 border-t border-stone-900 text-center">
           <span className="text-[8px] font-black uppercase tracking-[0.3em] text-fuchsia-500/40">Secure Encryption Enabled</span>
        </div>
      </div>
    </div>
  );
};
