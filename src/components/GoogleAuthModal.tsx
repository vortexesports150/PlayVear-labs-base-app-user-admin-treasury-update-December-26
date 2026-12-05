import React, { useState, useEffect, useRef } from 'react';
import { X, CheckCircle2, User, LogOut, ArrowRight, Loader2, AlertCircle } from 'lucide-react';
import { auth, signInWithGoogleFirebase, signInWithGoogleCredential, signOutFirebase } from '../lib/firebase';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export interface GoogleUser {
  name: string;
  email: string;
  avatar?: string;
  uid?: string;
}

interface GoogleAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: GoogleUser | null;
  onLoginSuccess: (user: GoogleUser) => void;
  onLogout: () => void;
  allowClose?: boolean;
}

export const GoogleAuthModal: React.FC<GoogleAuthModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onLoginSuccess,
  onLogout,
  allowClose = true,
}) => {
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

  // Keep ref to latest onLoginSuccess to avoid subscription re-trigger loops
  const onLoginSuccessRef = useRef(onLoginSuccess);
  useEffect(() => {
    onLoginSuccessRef.current = onLoginSuccess;
  }, [onLoginSuccess]);

  // Prevent duplicate login triggers for the same user
  const lastProcessedUidRef = useRef<string | null>(null);

  // Listen to Firebase Auth state changes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser: FirebaseUser | null) => {
      if (firebaseUser) {
        if (lastProcessedUidRef.current === firebaseUser.uid) return;
        lastProcessedUidRef.current = firebaseUser.uid;

        const googleUser: GoogleUser = {
          name: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User',
          email: firebaseUser.email || '',
          avatar: firebaseUser.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(firebaseUser.displayName || 'User')}&background=00f3ff&color=090b0e&bold=true`,
          uid: firebaseUser.uid
        };
        localStorage.setItem('playvear_google_user', JSON.stringify(googleUser));
        onLoginSuccessRef.current(googleUser);
      } else {
        lastProcessedUidRef.current = null;
      }
    });

    return () => unsubscribe();
  }, []);

  // Google Identity Services (GIS) / One-Tap initialization for mobile bottom-sheet account selection
  useEffect(() => {
    if (!isOpen || currentUser) return;
    const clientId = (firebaseConfig as any)?.oAuthClientId;
    if (!clientId) return;

    const setupGis = () => {
      // In iframes without 'identity-credentials-get' permission policy, FedCM is disallowed by browser
      if (isInIframe) return;

      const google = (window as any).google;
      if (!google?.accounts?.id) return;

      try {
        google.accounts.id.initialize({
          client_id: clientId,
          use_fedcm_for_prompt: false,
          callback: async (response: any) => {
            if (response.credential) {
              setIsSigningIn(true);
              setAuthError(null);
              try {
                await signInWithGoogleCredential(response.credential);
              } catch (err: any) {
                setAuthError(err?.message || 'Failed to authenticate with Google credentials.');
              } finally {
                setIsSigningIn(false);
              }
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
        });

        google.accounts.id.prompt((notification: any) => {
          if (notification.isNotDisplayed()) {
            console.info('GIS One Tap not displayed:', notification.getNotDisplayedReason());
          }
        });
      } catch (err) {
        console.info('GIS setup exception:', err);
      }
    };

    if ((window as any).google?.accounts?.id) {
      setupGis();
    } else {
      const interval = setInterval(() => {
        if ((window as any).google?.accounts?.id) {
          clearInterval(interval);
          setupGis();
        }
      }, 500);
      return () => clearInterval(interval);
    }
  }, [isOpen, currentUser]);

  if (!isOpen) return null;

  // Trigger Google Firebase Sign In
  const handleContinueWithGoogle = async () => {
    if (isSigningIn) return;
    setIsSigningIn(true);
    setAuthError(null);

    try {
      const firebaseUser = await signInWithGoogleFirebase();
      if (firebaseUser) {
        lastProcessedUidRef.current = firebaseUser.uid;
        const googleUser: GoogleUser = {
          name: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User',
          email: firebaseUser.email || '',
          avatar: firebaseUser.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(firebaseUser.displayName || 'User')}&background=00f3ff&color=090b0e&bold=true`,
          uid: firebaseUser.uid,
        };
        localStorage.setItem('playvear_google_user', JSON.stringify(googleUser));
        onLoginSuccessRef.current(googleUser);
      }
    } catch (err: any) {
      console.info('Sign in attempt concluded:', err);
      setAuthError(err?.message || 'Google sign-in error occurred.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    lastProcessedUidRef.current = null;
    try {
      await signOutFirebase();
    } catch (err) {
      console.warn('Sign out error:', err);
    }
    onLogout();
  };

  return (
    <div
      id="google-auth-modal"
      className="fixed inset-0 z-[99999] w-full h-full min-h-screen bg-[#080c14]/95 backdrop-blur-md flex flex-col justify-between text-stone-100 animate-in fade-in duration-200 overflow-y-auto"
    >
      {/* Top PlayVear Brand Header (Matches Main App Header) */}
      <div className="w-full border-b border-stone-800/80 bg-[#0d1017]/90 backdrop-blur-md px-4 py-2.5 sm:px-6 shadow-sm shrink-0">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
          <div id="brand-header-auth" className="flex items-center gap-2 group cursor-default select-none pt-0.5">
            <img
              src="/playvear-brand.webp"
              alt="PlayVear"
              className="h-7 sm:h-8 w-auto object-contain drop-shadow-[0_0_12px_rgba(6,182,212,0.4)] transition-transform duration-200 group-hover:scale-[1.02]"
            />
            <span className="text-xl sm:text-2xl font-black tracking-tight text-[#00f3ff] drop-shadow-[0_0_12px_rgba(0,243,255,0.8)] font-['Plus_Jakarta_Sans',sans-serif]">
              Labs
            </span>
          </div>

          {allowClose && (
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl bg-[#131823] hover:bg-[#1a2233] border border-stone-800 hover:border-cyan-500/50 flex items-center justify-center text-stone-300 hover:text-cyan-300 transition-all cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Main Center Content */}
      <div className="w-full max-w-md mx-auto flex-1 flex flex-col items-center justify-center px-4 py-8">
        {currentUser ? (
          /* Logged In View */
          <div className="w-full flex flex-col gap-4 bg-[#111624] border border-cyan-500/40 rounded-2xl p-6 shadow-xl animate-in zoom-in-95">
            <div className="flex items-center gap-3.5 text-left">
              {currentUser.avatar ? (
                <img
                  src={currentUser.avatar}
                  alt={currentUser.name}
                  className="w-12 h-12 rounded-full border-2 border-cyan-400 shadow-md shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-cyan-950 border border-cyan-500 flex items-center justify-center text-cyan-300 shrink-0">
                  <User className="w-6 h-6" />
                </div>
              )}
              <div className="flex flex-col overflow-hidden">
                <span className="text-sm font-bold text-cyan-200 truncate flex items-center gap-1.5">
                  <span>{currentUser.name}</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                </span>
                <span className="text-xs text-stone-400 truncate">{currentUser.email}</span>
                <span className="text-[10px] text-emerald-400 font-semibold mt-0.5">Signed in with Google</span>
              </div>
            </div>

            <div className="flex items-center gap-3 pt-3 border-t border-stone-800">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-3 rounded-xl bg-gradient-to-r from-cyan-400 via-cyan-500 to-fuchsia-500 hover:brightness-110 text-stone-950 font-bold text-xs sm:text-sm shadow-lg shadow-cyan-950/50 transition-all cursor-pointer text-center flex items-center justify-center gap-2"
              >
                <span>Continue to PlayVear</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="px-4 py-3 rounded-xl bg-rose-950/70 hover:bg-rose-900 border border-rose-500/50 text-rose-300 text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
                title="Sign Out"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        ) : (
          /* Clean Centered Continue with Google Sign In */
          <div className="w-full max-w-sm flex flex-col items-center gap-4 animate-in zoom-in-95 text-center">
            {authError && (
              <div className="w-full p-3 rounded-xl bg-amber-950/60 border border-amber-500/40 text-amber-200 text-xs text-left flex flex-col gap-1.5 animate-in fade-in">
                <span className="font-semibold flex items-center gap-1.5 text-amber-300">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Sign-In Notice:</span>
                </span>
                <span className="text-[11px] text-amber-200/90 leading-relaxed">{authError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleContinueWithGoogle}
              disabled={isSigningIn}
              className="w-[70%] min-w-[250px] max-w-[270px] py-3 px-4 rounded-2xl bg-white hover:bg-stone-100 active:scale-[0.98] text-stone-900 font-bold text-xs sm:text-[13px] flex items-center justify-center gap-2.5 shadow-xl transition-all cursor-pointer border border-stone-200 whitespace-nowrap"
            >
              {isSigningIn ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-600 shrink-0" />
                  <span>Connecting...</span>
                </>
              ) : (
                <>
                  {/* Google 'G' Colorful Icon */}
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                  </svg>
                  <span>Continue with Google Sign In</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleContinueWithGoogle}
              disabled={isSigningIn}
              aria-label="Continue with Google Sign In"
              className="w-11 h-11 rounded-full bg-[#131823] hover:bg-cyan-950/60 active:scale-95 border border-cyan-500/40 hover:border-cyan-400 text-cyan-300 shadow-[0_0_16px_rgba(0,245,212,0.22)] flex items-center justify-center transition-all cursor-pointer disabled:opacity-60"
            >
              {isSigningIn ? (
                <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
              ) : (
                <ArrowRight className="w-5 h-5" />
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
