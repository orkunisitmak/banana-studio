import React, { useState } from 'react';
import { Loader2, ShieldAlert, WifiOff } from 'lucide-react';
import { signInWithGoogle } from '../services/authService';

export type LoginNotice = 'unauthorized' | 'unavailable' | 'signout-failed';

interface LoginScreenProps {
  checkingAccess?: boolean;
  notice?: LoginNotice | null;
  onRetry?: () => void;
}

const notices: Record<LoginNotice, { title: string; description: string }> = {
  unauthorized: {
    title: 'Access Denied',
    description: 'Your account is not authorized. Please contact an administrator to get access.',
  },
  unavailable: {
    title: "Can't verify access",
    description: "The server could not be reached. Check your connection; we'll retry automatically.",
  },
  'signout-failed': {
    title: 'Sign-out failed',
    description: 'Your workspace is closed, but the server did not confirm the sign-out. Reload to continue.',
  },
};

function AccessShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="pr-shell fixed inset-0 z-[200] overflow-y-auto overscroll-contain">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute left-1/2 top-1/2 h-[clamp(24rem,43vw,40rem)] w-[max(128vw,54rem)] -translate-x-1/2 -translate-y-1/2 -rotate-[17deg] rounded-[50%] border-y border-royal-300/15 bg-gradient-to-b from-royal-400/10 via-transparent to-royal-600/20 shadow-[inset_0_-10px_32px_#6da9ff1a,0_10px_56px_#2455e638]" />
      </div>
      <div className="relative mx-auto flex min-h-full max-w-[var(--pr-width)] flex-col gap-8 pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(var(--pr-gutter),env(safe-area-inset-left))] pr-[max(var(--pr-gutter),env(safe-area-inset-right))] pt-[max(1.5rem,env(safe-area-inset-top))]">
        <header className="flex flex-col items-center gap-1.5 text-center sm:flex-row sm:flex-wrap sm:gap-5 sm:text-left">
          <h1 className="flex items-center gap-1.5 text-[clamp(1.25rem,5vw,1.625rem)] font-bold leading-tight tracking-[-0.055em]">
            <svg aria-hidden="true" viewBox="0 0 32 32" fill="currentColor" className="h-8 w-8 shrink-0 text-royal-100 drop-shadow-[0_0_11px_#77adff70]">
              <path fillRule="evenodd" d="M23.9 1.35a1.35 1.35 0 0 1 1.86.43l1.65 2.69c.45.74.56 1.8.68 2.82 1.14 9.92-5.71 20.46-16.41 21.46-3.26.31-6.7-.5-8.63-2.41l-1.4-1.53c-.54-.59-.41-1.71.46-1.95l2.49-.64c9.02-2.11 14.63-7.29 16.86-15.6.23-.85.42-1.48.98-2.03l-.55-1.1c-.28-.54-.08-1.14.47-1.41l1.54-.73Zm.18 7.57c-1.92 7.65-7.3 13.36-16.3 15.93 8.88.13 16.24-6.98 16.3-15.93Z" />
            </svg>
            Banana Studio
          </h1>
          <p className="text-sm text-[color:var(--pr-muted)] sm:border-l sm:border-[color:var(--pr-line)] sm:pl-5">
            AI-powered image generation studio
          </p>
        </header>
        <div className="my-auto flex w-full shrink-0 justify-center pb-8">
          {children}
        </div>
      </div>
    </main>
  );
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ checkingAccess, notice = null, onRetry }) => {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setIsLoading(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (e: any) {
      setError(e.message || 'Sign-in failed. Please try again.');
      setIsLoading(false);
    }
  };

  if (checkingAccess) {
    return (
      <AccessShell>
        <div role="status" className="pr-panel flex items-center gap-3 px-7 py-5 text-sm font-medium">
          <Loader2 aria-hidden="true" className="h-5 w-5 shrink-0 text-royal-300 motion-safe:animate-spin" />
          Checking access...
        </div>
      </AccessShell>
    );
  }

  const message = notice && notices[notice];
  const NoticeIcon = notice === 'unavailable' ? WifiOff : ShieldAlert;

  return (
    <AccessShell>
      <section className="pr-panel w-full max-w-[26rem] p-[clamp(1.25rem,6vw,2.25rem)] [overflow-wrap:anywhere]">
        <h2 className="pr-title text-[clamp(1.75rem,7vw,2.25rem)] leading-tight">Welcome back</h2>
        <p className="mt-2 text-[0.9375rem] leading-relaxed text-[color:var(--pr-muted)] [text-wrap:balance]">
          Sign in to access your personal gallery and start creating
        </p>

        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={isLoading}
          aria-live="polite"
          className="mt-7 flex min-h-12 w-full items-center justify-center gap-3 rounded-full bg-white px-4 py-3 text-[0.9375rem] font-medium text-[#1f1f1f] shadow-[0_6px_24px_#2455e638] hover:bg-royal-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[color:var(--pr-focus)] disabled:cursor-wait disabled:opacity-80 motion-safe:transition-colors"
        >
          {isLoading ? (
            <Loader2 aria-hidden="true" className="h-5 w-5 shrink-0 motion-safe:animate-spin" />
          ) : (
            <svg aria-hidden="true" className="h-5 w-5 shrink-0" viewBox="0 0 24 24">
                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
            </svg>
          )}
          <span>{isLoading ? 'Redirecting...' : 'Continue with Google'}</span>
        </button>

        {error ? (
          <div role="alert" className="mt-5 rounded-2xl border border-red-300/25 bg-red-500/10 p-4 text-sm leading-relaxed text-red-100">
            {error}
          </div>
        ) : message && (
          <div
            role="alert"
            className={`mt-5 flex items-start gap-3 rounded-2xl border p-4 ${
              notice === 'unavailable'
                ? 'border-royal-300/30 bg-royal-600/15 text-royal-100'
                : 'border-amber-300/25 bg-amber-500/10 text-amber-100'
            }`}
          >
            <NoticeIcon aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold">{message.title}</p>
              <p className="mt-1 text-[0.8125rem] leading-relaxed">{message.description}</p>
              {notice === 'unavailable' && onRetry && (
                <button type="button" onClick={onRetry} className="pr-secondary mt-3 inline-flex min-h-11 items-center px-4 text-sm font-medium">
                  Retry now
                </button>
              )}
              {notice === 'signout-failed' && (
                <button type="button" onClick={() => window.location.reload()} className="pr-secondary mt-3 inline-flex min-h-11 items-center px-4 text-sm font-medium">
                  Reload
                </button>
              )}
            </div>
          </div>
        )}

        <p className="mt-6 border-t border-[color:var(--pr-line)] pt-5 text-[0.8125rem] leading-relaxed text-[color:var(--pr-muted)] [text-wrap:balance]">
          Your gallery is accessible only to you and authorized admins
        </p>
      </section>
    </AccessShell>
  );
};
