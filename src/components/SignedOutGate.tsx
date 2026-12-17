import React, { useState } from 'react';
import { CalendarDays, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import { useXFlow } from '../context/XFlowContext';

const GoogleMark: React.FC = () => (
  <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
  </svg>
);

export const SignedOutGate: React.FC = () => {
  const { signInWithGoogle, continueLocally } = useXFlow();
  const [isBusy, setIsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setIsBusy(true);
    setErrorMsg(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or blocked. Please allow pop-ups and try again.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[#09090B] px-4 py-10 text-white">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 h-[420px] w-[680px] -translate-x-1/2 rounded-full bg-white/[0.05] blur-[120px]" />
      </div>

      <div className="animate-fade-up glass-panel relative z-10 w-full max-w-md rounded-3xl p-7 sm:p-9">
        <div className="text-center">
          <p className="text-2xl font-semibold tracking-tight text-white">xflow</p>
          <h1 className="mt-3 text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            Own your schedule and earned time
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-[#A1A1AA]">
            Sign in with Google to save your time blocks, recurring bookings, availability, and
            earnings to your private account and sync directly with Google Calendar.
          </p>
        </div>

        <div className="mt-6 space-y-2.5 rounded-2xl border border-white/10 bg-white/[0.025] p-4 text-xs text-[#A1A1AA]">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-white" />
            <span>Requests only profile, email, and calendar access — nothing extra.</span>
          </div>
          <div className="flex items-start gap-2.5">
            <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-white" />
            <span>Two-way Google Calendar sync plus private .ics export for Outlook &amp; iCloud.</span>
          </div>
          <div className="flex items-start gap-2.5">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-white" />
            <span>Open-source and encrypted in your private account database across devices.</span>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-2xl border border-white/25 bg-white/[0.06] px-4 py-3 text-xs text-white">
            {errorMsg}
          </div>
        )}

        <div className="mt-6 space-y-3">
          <button
            type="button"
            disabled={isBusy}
            onClick={handleGoogleSignIn}
            className="flex min-h-[50px] w-full items-center justify-center gap-3 rounded-2xl bg-white px-5 py-3 text-sm font-semibold text-[#09090B] shadow-lg transition-all duration-150 hover:bg-white/90 disabled:opacity-50 active:scale-[0.98]"
          >
            <GoogleMark />
            <span>{isBusy ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={continueLocally}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-white/12 bg-white/[0.02] px-4 py-2.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:border-white/25 hover:text-white active:scale-[0.98]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Continue locally on this device
          </button>
        </div>
      </div>
    </div>
  );
};
