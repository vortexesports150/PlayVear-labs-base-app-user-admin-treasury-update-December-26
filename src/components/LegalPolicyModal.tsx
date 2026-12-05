import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export type LegalTab = 'terms' | 'privacy';

interface LegalPolicyModalProps {
  isOpen: boolean;
  activeTab: LegalTab;
  onTabChange: (tab: LegalTab) => void;
  onClose: () => void;
}

export const LegalPolicyModal: React.FC<LegalPolicyModalProps> = ({
  isOpen,
  activeTab,
  onTabChange,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      id="legal-policy-modal"
      className="fixed inset-0 z-[999] flex items-center justify-center p-2.5 sm:p-5 bg-black/85 backdrop-blur-md animate-in fade-in duration-150"
    >
      <div className="fixed inset-0" onClick={onClose} />

      <div className="relative z-10 w-full max-w-2xl h-full max-h-[calc(100dvh-1.25rem)] sm:h-auto sm:max-h-[86dvh] flex flex-col rounded-2xl bg-[#101521] border border-stone-800 shadow-[0_0_40px_rgba(0,243,255,0.14)] text-stone-200 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-3.5 border-b border-stone-800/90 bg-[#0d111a] shrink-0">
          <div className="flex items-center">
            <h2 className="text-sm sm:text-base font-bold text-white tracking-tight">
              {activeTab === 'terms' ? 'Terms & Conditions' : 'Privacy Policy'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal policy modal"
            className="w-8 h-8 rounded-lg text-stone-400 hover:text-white hover:bg-stone-800/80 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="px-4 pt-3 pb-1 sm:px-5 shrink-0 bg-[#101521]">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0a0e17] border border-stone-800/90">
            <button
              type="button"
              onClick={() => onTabChange('terms')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center transition-all cursor-pointer ${
                activeTab === 'terms'
                  ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/40 shadow-sm'
                  : 'text-stone-400 hover:text-stone-200 border border-transparent'
              }`}
            >
              <span>Terms &amp; Conditions</span>
            </button>

            <button
              type="button"
              onClick={() => onTabChange('privacy')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center transition-all cursor-pointer ${
                activeTab === 'privacy'
                  ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/40 shadow-sm'
                  : 'text-stone-400 hover:text-stone-200 border border-transparent'
              }`}
            >
              <span>Privacy Policy</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3.5 sm:px-5 sm:py-4 space-y-4 text-xs sm:text-[13px] leading-relaxed text-stone-300">
          {activeTab === 'terms' ? (
            <>
              <div className="flex items-center justify-between text-[11px] text-stone-400 border-b border-stone-800/70 pb-2">
                <span>PlayVear Labs</span>
                <span>Last Updated: November 25, 2026</span>
              </div>

              <section className="space-y-1.5">
                <h3 className="text-xs sm:text-sm font-bold text-white">
                  1. Acceptance &amp; Eligibility
                </h3>
                <p>
                  By accessing or using PlayVear Labs, you agree to be bound by these Terms &amp; Conditions. You must be at least 18 years old (or the age of legal majority in your jurisdiction) to create an account, complete biometric verification, clone voices, or generate AI presenter and character replacement videos.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-xs sm:text-sm font-bold text-white">
                  2. Authorized Likeness, Consent &amp; Anti-Deepfake Rules
                </h3>
                <p>
                  You may only upload photos, videos, and voice samples depicting yourself or individuals from whom you hold explicit, documented consent. You are strictly prohibited from generating:
                </p>
                <ul className="list-disc pl-5 space-y-1 text-stone-300/95">
                  <li>Non-consensual impersonation or deepfakes of any private individual or public figure.</li>
                  <li>Any likeness, voice, or video involving minors (individuals under 18 years of age).</li>
                  <li>Fraudulent, defamatory, abusive, sexually explicit, hateful, or illegal content.</li>
                  <li>Misleading political, financial, or emergency misinformation.</li>
                </ul>
                <p>
                  Violations may result in immediate account suspension or permanent termination without refund.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-xs sm:text-sm font-bold text-white">
                  3. One-Time Biometric Identity Verification
                </h3>
                <p>
                  To prevent unauthorized identity misuse, Presenter Video and Character Replace features enforce a mandatory one-time live face and voice liveness verification. Every uploaded portrait or scene photo is checked against your verified biometric profile, and sample preset photos cannot be used to render custom output videos.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-xs sm:text-sm font-bold text-white">
                  4. Credits, Access Pass &amp; Refund Policy
                </h3>
                <p>
                  PlayVear Labs uses Wallet Credits for AI audio, video, caption, and character replacement processing, alongside tiered Access Passes (1 Month, 3 Months, and 6 Months VIP) that unlock advanced studio features and higher output resolutions.
                </p>
                <ul className="list-disc pl-5 space-y-1 text-stone-300/95">
                  <li>Credits are reserved upfront when starting a generation and automatically refunded to your Wallet if the job fails before delivering a final output.</li>
                  <li>Completed generations and activated Access Passes are non-refundable once delivered or activated, except where required by applicable law.</li>
                  <li>Wallet Credits do not expire while your account remains in good standing.</li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-xs sm:text-sm font-bold text-white">
                  5. Content Ownership &amp; License
                </h3>
                <p>
                  You retain all rights to your original scripts, uploaded photos, voice recordings, and generated outputs, subject to compliance with these Terms and third-party rights. You grant PlayVear Labs a limited, temporary technical license solely to process, store, and deliver your requested media through our compute pipelines.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-xs sm:text-sm font-bold text-white">
                  6. Prohibited Technical Conduct
                </h3>
                <p>
                  You agree not to bypass biometric safety checks, manipulate credit or Access Pass verification, automate unauthorized requests, reverse engineer backend services, or upload malicious files designed to disrupt platform stability.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-xs sm:text-sm font-bold text-white">
                  7. Disclaimer &amp; Contact
                </h3>
                <p>
                  PlayVear Labs is provided on an &ldquo;as-is&rdquo; and &ldquo;as-available&rdquo; basis. Output quality and processing times depend on input media quality and third-party AI infrastructure. For billing, safety reports, or legal inquiries, contact{' '}
                  <a
                    href="mailto:playvear@gmail.com"
                    className="text-cyan-400 hover:underline font-medium"
                  >
                    playvear@gmail.com
                  </a>
                  .
                </p>
              </section>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between text-[11px] text-stone-400 border-b border-stone-800/70 pb-2">
                <span>PlayVear Labs</span>
                <span>Last Updated: November 25, 2026</span>
              </div>

              <section className="space-y-1.5">
                <h3 className="text-xs sm:text-sm font-bold text-white">
                  1. Information We Collect
                </h3>
                <ul className="list-disc pl-5 space-y-1 text-stone-300/95">
                  <li>
                    <strong className="text-stone-100">Account Details:</strong> When you sign in with Google, we collect your name, email address, profile photo URL, and unique account identifier (UID) to manage your Wallet Credits, Access Pass, and saved workspace data.
                  </li>
                  <li>
                    <strong className="text-stone-100">User-Submitted Media:</strong> Text scripts, voice samples, reference portraits, videos, and captions you upload or generate inside the studio.
                  </li>
                  <li>
                    <strong className="text-stone-100">Biometric Liveness Data:</strong> Live camera frames and short spoken digit recordings captured during one-time identity verification strictly to verify liveness and prevent spoofing or unauthorized impersonation.
                  </li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-xs sm:text-sm font-bold text-white">
                  2. How We Use Your Data
                </h3>
                <p>
                  Your information is used exclusively to operate and secure PlayVear Labs:
                </p>
                <ul className="list-disc pl-5 space-y-1 text-stone-300/95">
                  <li>Authenticating your session, tracking Wallet Credits, and verifying Access Pass eligibility.</li>
                  <li>Matching uploaded avatar portraits against your verified live face identity to block unauthorized impersonation.</li>
                  <li>Processing AI voice synthesis, voice cloning, presenter videos, auto-captions, and character replacement.</li>
                </ul>
                <p>
                  We do <strong className="text-stone-100">not</strong> sell, rent, or trade your personal data, facial images, or voice recordings to advertisers or data brokers.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-xs sm:text-sm font-bold text-white">
                  3. Media Handling &amp; Original Quality Preservation
                </h3>
                <p>
                  Reference portraits and video clips uploaded for video generation are forwarded to our rendering engines at full uploaded resolution without artificial compression. When an automated safety check inspects a photo against your live face profile, only a temporary compact copy is evaluated for similarity while keeping your original asset intact.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-xs sm:text-sm font-bold text-white">
                  4. Trusted Infrastructure &amp; AI Processing Partners
                </h3>
                <p>
                  To deliver studio features, necessary prompts and media are transmitted securely to third-party cloud and AI inference providers (such as secure cloud identity and database services, cloud image/file CDNs, speech synthesis/transcription providers, and video generation models) solely to fulfill your active request.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-xs sm:text-sm font-bold text-white">
                  5. Local Browser Storage &amp; Cloud Sync
                </h3>
                <p>
                  PlayVear Labs uses browser LocalStorage, IndexedDB, and service worker caching to store your generation history, uploaded slot previews, and offline app shell for faster access, alongside encrypted cloud storage linked to your signed-in account.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-xs sm:text-sm font-bold text-white">
                  6. Security, Retention &amp; Your Rights
                </h3>
                <p>
                  All account requests, biometric verification certificates, and media transfers are protected via HTTPS encryption and signed server tokens. Verified avatar records remain linked to your account so you do not need to repeat biometric onboarding on every video. You can clear saved browser data anytime or request deletion of your account and stored biometric records by emailing{' '}
                  <a
                    href="mailto:playvear@gmail.com"
                    className="text-cyan-400 hover:underline font-medium"
                  >
                    playvear@gmail.com
                  </a>
                  .
                </p>
              </section>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 sm:px-5 border-t border-stone-800/90 bg-[#0d111a] flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-bold transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
