import './styles/index.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { validateWorkspaceConfig } from './lib/config/runtimeConfig';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

function WorkspaceEntry({ state = 'opening' }: { state?: 'opening' | 'setup' | 'failed' }) {
  return (
    <main className="pr-shell pr-entry flex min-h-screen min-h-dvh">
      <div className={`pr-panel m-auto w-full min-w-0 p-6 text-center sm:p-10 ${state === 'setup' ? 'max-w-lg' : 'max-w-sm'}`}>
        <div className="mx-auto mb-6 grid h-16 w-16 place-items-center rounded-[1.25rem] bg-gradient-to-br from-royal-400 via-royal-600 to-royal-800 text-white shadow-lg shadow-royal-950/50 ring-1 ring-inset ring-white/25">
          <svg aria-hidden="true" viewBox="0 0 32 32" className="h-10 w-10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
            <path d="M3.5 24.5C14 24 22.5 15.8 23.4 6l-1-2 3-1 1.2 3.3C30 18.7 20.6 29.7 7.2 27.4l-3.7-1.2Z" />
            <path d="M9 26c8.2-1.3 14.6-7.3 16-15" />
          </svg>
        </div>
        {state === 'setup' ? (
          <>
            <h1 className="pr-title text-2xl sm:text-3xl">Welcome to Banana Studio</h1>
            <p role="alert" className="mt-4 text-[15px] leading-6 text-[var(--pr-muted)]">
              This deployment needs its own workspace configuration. Follow the self-hosting guide to connect your Supabase project and server API keys.
            </p>
            <p className="my-6 rounded-2xl border border-[var(--pr-line)] bg-[var(--pr-field)] p-4 text-left text-sm leading-6 text-[var(--pr-muted)]">
              <strong className="font-medium text-[var(--pr-text)]">Provider keys belong on your server.</strong>{' '}
              Never paste them into a browser console or a public configuration field.
            </p>
            <a
              href="https://github.com/orkunisitmak/banana-studio#self-hosting"
              className="pr-primary inline-flex min-h-12 w-full items-center justify-center gap-2 px-4 py-3 text-sm font-semibold"
            >
              Open the setup guide
              <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 13 13 3M4 3h9v9" />
              </svg>
            </a>
          </>
        ) : state === 'failed' ? (
          <>
            <h1 className="pr-title text-xl sm:text-2xl">Banana Studio could not be opened</h1>
            <p role="alert" className="mb-6 mt-4 text-[15px] leading-6 text-[var(--pr-muted)]">
              Check your connection, then reload. Your saved gallery is not affected.
            </p>
            <button type="button" onClick={() => window.location.reload()}
              className="pr-primary inline-flex min-h-12 w-full items-center justify-center px-4 py-3 text-sm font-semibold">
              Reload
            </button>
          </>
        ) : (
          <>
            <p role="status" className="pr-title text-xl sm:text-2xl">Opening Banana Studio…</p>
            <div aria-hidden="true" className="mx-auto mt-6 h-1 max-w-40 overflow-hidden rounded-full bg-[var(--pr-field)]">
              <div className="h-full rounded-full bg-gradient-to-r from-royal-600 to-royal-300 motion-safe:animate-progress-indeterminate" />
            </div>
          </>
        )}
      </div>
    </main>
  );
}

const root = ReactDOM.createRoot(rootElement);
root.render(<WorkspaceEntry />);
const readConfig = (body: unknown) => {
  try { return validateWorkspaceConfig(body); }
  catch { return null; }
};
const start = async () => {
  try {
    const response = await fetch('/api/workspace-config', { cache: 'no-store', credentials: 'same-origin' });
    const body = await response.json();
    if (!response.ok && body?.code !== 'not_configured') throw new Error('The workspace configuration could not be loaded.');
    const config = response.ok ? readConfig(body) : null;
    if (!config) {
      root.render(<WorkspaceEntry state="setup" />);
      return;
    }
    window.__BANANA_STUDIO_CONFIG__ = Object.freeze(config);
    // App reads the configuration while it loads, so it cannot be a static import.
    // A page opened before a deploy can also point at a file that no longer exists.
    const { default: App } = await import('./App');
    root.render(<React.StrictMode><App /></React.StrictMode>);
  } catch {
    root.render(<WorkspaceEntry state="failed" />);
  }
};
void start();
