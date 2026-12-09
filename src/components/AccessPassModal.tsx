import React, { useState } from 'react';
import {
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Check,
  Crown,
} from 'lucide-react';
import {
  ACCESS_PASS_PLANS,
  AccessPassStatus,
  getLiveUserCreditsFromServer,
  getPlanTierRank,
  PaidAccessPassPlanId,
  purchaseAccessPassWithCredits,
} from '../lib/firebase';

interface AccessPassModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  userCredits: number;
  accessPassStatus: AccessPassStatus;
  onOpenAddCredits: () => void;
}

const PLAN_ORDER: PaidAccessPassPlanId[] = ['1_month', '3_months', '6_months'];

interface PlanFeatureMeta {
  subtitle: string;
  tag: string;
  includesHeader?: string;
  features: string[];
}

const PLAN_FEATURES: Record<PaidAccessPassPlanId, PlanFeatureMeta> = {
  '1_month': {
    subtitle: 'Standard Studio Pack',
    tag: 'Standard',
    includesHeader: 'Includes Free Tier, plus:',
    features: [
      'Voice V4 & Custom Voice Cloning',
      'Presenter Video (768p Standard)',
      'Auto Caption (1080p Full HD)',
      'Top Headline, Paragraph & Highlighter',
      'Mix English Words (বাংলা + English)',
      'Clean Export (No Caption / Overlays)',
    ],
  },
  '3_months': {
    subtitle: 'Creator Pro & F-Commerce',
    tag: 'Popular',
    includesHeader: 'Everything in 1 Month, plus:',
    features: [
      'Presenter Video (1080p Full HD)',
      'Rotating Ring (3D) & Note Roll (3D Flip)',
      'Offer Card Mode (F-Commerce AI)',
      'Podcast Dual-Speaker (AI Split)',
      'Sound Effects (SFX) & Auto Emoji Pop',
    ],
  },
  '6_months': {
    subtitle: 'VIP All-Access Studio',
    tag: 'VIP All-Access',
    includesHeader: 'Everything in 1M & 3M, plus VIP:',
    features: [
      'AI Motion Explainer (Interactive Visual Canvas)',
      'AI Animated Captions (Kinetic 3D & Aura)',
      'Character Replace (720p / 1080p)',
      'Presenter Video (2K Ultra HD)',
      'Auto Dynamic Zoom (AI Hook Focus)',
      'Full VIP Priority Across All Tools',
    ],
  },
};

export const AccessPassModal: React.FC<AccessPassModalProps> = ({
  isOpen,
  onClose,
  userId,
  userCredits,
  accessPassStatus,
  onOpenAddCredits,
}) => {
  const [purchasingPlan, setPurchasingPlan] = useState<PaidAccessPassPlanId | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  React.useEffect(() => {
    if (isOpen && userId) {
      void getLiveUserCreditsFromServer(userId);
    }
  }, [isOpen, userId]);

  if (!isOpen) return null;

  const handlePurchase = async (planId: PaidAccessPassPlanId) => {
    const plan = ACCESS_PASS_PLANS[planId];
    if (!userId || purchasingPlan) return;

    setPurchasingPlan(planId);
    setFeedback(null);
    try {
      const liveCheck = await getLiveUserCreditsFromServer(userId);
      const effectiveCredits = liveCheck.ok ? liveCheck.credits : userCredits;
      if (liveCheck.ok && liveCheck.credits < plan.offerCredits) {
        setFeedback({
          type: 'error',
          message: `Need ${plan.offerCredits} Credits (${effectiveCredits.toFixed(2)} Credits available). Minimum top-up is 100 Credits.`,
        });
        return;
      }

      const res = await purchaseAccessPassWithCredits(userId, planId);
      if (res.success) {
        const expText = res.expiresAt
          ? new Date(res.expiresAt).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })
          : '';
        setFeedback({
          type: 'success',
          message: `${plan.shortName} Access Pass active until ${expText}. Wallet: ${(res.remainingBalance ?? 0).toFixed(2)} Credits.`,
        });
      } else if (res.reason === 'insufficient_credits') {
        setFeedback({
          type: 'error',
          message: `Need ${plan.offerCredits} Credits (${(res.previousBalance ?? userCredits).toFixed(2)} Credits available).`,
        });
      } else {
        setFeedback({
          type: 'error',
          message: 'Activation failed. Please try again.',
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        message: 'Activation failed. Please try again.',
      });
    } finally {
      setPurchasingPlan(null);
    }
  };

  const formattedExpiry = accessPassStatus.expiresAt
    ? new Date(accessPassStatus.expiresAt).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : null;

  const currentTierDisplay = accessPassStatus.isActive
    ? accessPassStatus.planLabel
    : 'Free Tier';

  return (
    <div
      id="access-pass-modal-overlay"
      className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150 overflow-y-auto"
      onClick={onClose}
    >
      <div
        id="access-pass-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-[#090d16] border border-cyan-500/30 rounded-2xl shadow-[0_24px_60px_rgba(0,0,0,0.75)] overflow-hidden flex flex-col my-auto max-h-[92dvh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-cyan-500/15 bg-[#0b101b] shrink-0">
          <div>
            <h2 className="text-base font-bold tracking-tight text-white">
              Access Pass
            </h2>
            <p className="text-xs text-slate-400">
              Choose a tier to unlock Studio, Caption, Overlay &amp; VIP tools
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Access Pass modal"
            className="w-8 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-cyan-300 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 scrollbar-thin">
          {/* Account Summary Strip */}
          <div className="rounded-xl bg-[#0d1320] border border-cyan-500/25 px-4 py-3.5">
            <div className="grid grid-cols-3 gap-3 items-start">
              <div>
                <div className="text-[11px] font-medium text-slate-400">Current Tier</div>
                <div className="mt-0.5 text-sm font-bold tracking-tight text-white">
                  {currentTierDisplay}
                </div>
                {accessPassStatus.isExpired && (
                  <div className="text-[10px] text-fuchsia-300 mt-0.5">
                    Pass ended · Free active
                  </div>
                )}
              </div>

              <div className="border-l border-slate-800 pl-3">
                <div className="text-[11px] font-medium text-slate-400">Status</div>
                <div className="mt-0.5 text-sm font-bold font-mono tabular-nums text-[#00f3ff]">
                  {accessPassStatus.isActive
                    ? `Active · ${accessPassStatus.daysRemaining}d ${accessPassStatus.hoursRemaining}h`
                    : 'Active'}
                </div>
                {accessPassStatus.isActive && formattedExpiry && (
                  <div className="text-[10px] text-slate-400 font-mono tabular-nums mt-0.5">
                    Until {formattedExpiry}
                  </div>
                )}
              </div>

              <div className="border-l border-slate-800 pl-3">
                <div className="text-[11px] font-medium text-slate-400">Wallet</div>
                <div className="mt-0.5 text-sm font-bold text-white font-mono tabular-nums">
                  {userCredits.toFixed(2)} Credits
                </div>
              </div>
            </div>
          </div>

          {/* Free Tier Active Strip */}
          <div className="rounded-xl bg-[#0b111e] border border-cyan-500/25 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="text-xs font-bold text-white">Free Tier</span>
              <span className="text-[11px] font-semibold text-[#00f3ff]">Active (Daily Quota)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-300">
              <div className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#00f3ff] shrink-0" />
                <span>Voice V2 — 1 free / day</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#00f3ff] shrink-0" />
                <span>Presenter Video (768p) — Using Credits</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#00f3ff] shrink-0" />
                <span>Auto Caption (1 video/day) · Standard &amp; Paragraph · 720p HD</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#00f3ff] shrink-0" />
                <span>Image Overlays (Up to 10) &amp; Video Overlays (Up to 8 clips)</span>
              </div>
            </div>
          </div>

          {/* Feedback Alert */}
          {feedback && (
            <div
              className={`rounded-xl px-3.5 py-2.5 border text-xs font-medium flex items-center justify-between gap-3 ${
                feedback.type === 'success'
                  ? 'bg-cyan-950/50 border-cyan-500/40 text-cyan-200'
                  : 'bg-fuchsia-950/40 border-fuchsia-500/40 text-fuchsia-200'
              }`}
            >
              <div className="flex items-center gap-2">
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-[#00f3ff] shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-fuchsia-400 shrink-0" />
                )}
                <span>{feedback.message}</span>
              </div>
              {feedback.type === 'error' && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAddCredits();
                  }}
                  className="px-3 py-1 rounded-lg bg-[#00f3ff] hover:bg-cyan-300 text-slate-950 font-bold text-[11px] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  Add Credits
                </button>
              )}
            </div>
          )}

          {/* 3 Paid Tier Plan Cards */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <h3 className="font-semibold text-slate-200">
                Access Pass Plans
              </h3>
              <span className="text-[11px] text-slate-500">
                Paid from Wallet Credits
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {PLAN_ORDER.map((planId) => {
                const plan = ACCESS_PASS_PLANS[planId];
                const meta = PLAN_FEATURES[planId];
                const canAfford = userCredits >= plan.offerCredits;
                const isProcessing = purchasingPlan === planId;
                const isCurrentPlan = accessPassStatus.isActive && accessPassStatus.plan === planId;
                const isVipPlan = planId === '6_months';
                const planRank = getPlanTierRank(planId);
                const isUpgrade =
                  accessPassStatus.isActive && planRank > accessPassStatus.tierRank;
                const isIncludedInCurrent =
                  accessPassStatus.isActive && planRank < accessPassStatus.tierRank;

                return (
                  <div
                    key={plan.id}
                    className={`rounded-xl p-4 border flex flex-col justify-between gap-4 transition-colors ${
                      isVipPlan
                        ? 'bg-[#120d1d] border-fuchsia-400/55 shadow-[0_0_24px_rgba(217,70,239,0.12)]'
                        : plan.highlight
                        ? 'bg-[#0e1829] border-cyan-400/55'
                        : 'bg-[#0c111c] border-slate-800 hover:border-cyan-500/40'
                    }`}
                  >
                    <div className="space-y-3">
                      <div>
                        <div className="flex items-center justify-between text-[11px] font-semibold">
                          <span
                            className={`inline-flex items-center gap-1 ${
                              isVipPlan
                                ? 'text-fuchsia-300'
                                : plan.highlight
                                ? 'text-[#00f3ff]'
                                : 'text-slate-400'
                            }`}
                          >
                            {isVipPlan && <Crown className="w-3 h-3" />}
                            <span>{meta.tag}</span>
                          </span>
                          {isCurrentPlan ? (
                            <span className="text-[#00f3ff]">Active</span>
                          ) : isIncludedInCurrent ? (
                            <span className="text-cyan-300/80">Included</span>
                          ) : null}
                        </div>

                        <h4 className="mt-1.5 text-sm font-bold text-white">
                          {plan.shortName}
                        </h4>
                        <p className="text-[11px] text-slate-400">
                          {meta.subtitle} · {plan.days} days
                        </p>

                        <div className="mt-2.5 flex items-baseline gap-1.5 flex-wrap">
                          <span
                            className={`text-2xl font-bold font-mono tabular-nums ${
                              isVipPlan ? 'text-fuchsia-300' : 'text-[#00f3ff]'
                            }`}
                          >
                            {plan.offerCredits}
                          </span>
                          <span
                            className={`text-xs font-semibold ${
                              isVipPlan ? 'text-fuchsia-200' : 'text-cyan-200'
                            }`}
                          >
                            Credits
                          </span>
                          <span className="text-xs text-slate-500 line-through font-mono tabular-nums ml-1">
                            {plan.regularCredits}
                          </span>
                        </div>
                      </div>

                      <div className="pt-2.5 border-t border-slate-800/80 space-y-1.5">
                        {meta.includesHeader && (
                          <div
                            className={`text-[10px] font-semibold uppercase tracking-wider ${
                              isVipPlan ? 'text-fuchsia-300/90' : 'text-cyan-300/90'
                            }`}
                          >
                            {meta.includesHeader}
                          </div>
                        )}
                        <ul className="space-y-1.5 text-[11px] text-slate-300 leading-snug">
                          {meta.features.map((feat) => (
                            <li key={feat} className="flex items-start gap-1.5">
                              <Check
                                className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                                  isVipPlan ? 'text-fuchsia-400' : 'text-[#00f3ff]'
                                }`}
                              />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={purchasingPlan !== null}
                      onClick={() => handlePurchase(plan.id)}
                      className={`w-full py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                        canAfford
                          ? isVipPlan
                            ? 'bg-fuchsia-500 hover:bg-fuchsia-400 text-slate-950'
                            : plan.highlight
                            ? 'bg-[#00f3ff] hover:bg-cyan-300 text-slate-950'
                            : 'bg-cyan-500/15 hover:bg-cyan-500/25 text-[#00f3ff] border border-cyan-400/40'
                          : 'bg-fuchsia-500/10 hover:bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-500/35'
                      } disabled:opacity-50`}
                    >
                      {isProcessing ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Activating...</span>
                        </>
                      ) : canAfford ? (
                        <span>
                          {isUpgrade
                            ? `Upgrade (+${plan.days}d)`
                            : accessPassStatus.isActive
                            ? `Extend +${plan.days}d`
                            : 'Activate'}
                        </span>
                      ) : (
                        <span>Need {plan.offerCredits} Credits</span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Concise Footer Note */}
          <p className="text-[11px] text-slate-400 border-t border-slate-800/80 pt-3 leading-relaxed">
            Access Pass adds 0 bonus credits; Pro generations use your Wallet Credits, which never expire.
          </p>
        </div>
      </div>
    </div>
  );
};
