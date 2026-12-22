import React from 'react';

type Props = {
  children: React.ReactNode;
  inline?: boolean;
};

type State = { hasError: boolean };

export class LazyDialogErrorBoundary extends React.Component<Props, State> {
  declare props: Readonly<Props>;
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div role="alert" className={this.props.inline
        ? 'w-full max-w-xl px-2'
        : 'fixed inset-0 z-[350] flex overflow-y-auto overscroll-contain bg-royal-950/80 p-4 backdrop-blur-sm'}>
        <div className={this.props.inline
          ? 'pr-field flex flex-wrap items-center justify-center gap-3 rounded-2xl p-3'
          : 'pr-panel m-auto flex w-full max-w-sm flex-col items-center gap-4 p-5 text-center sm:p-7'}>
          {!this.props.inline && <span aria-hidden="true" className="grid h-11 w-11 place-items-center rounded-full border border-amber-300/25 bg-amber-300/10 text-xl font-semibold text-amber-200">!</span>}
          <p className="min-w-0 grow text-sm leading-6 text-[var(--pr-text)] sm:min-w-[12rem] sm:flex-1">This part of the gallery could not load. Reload to get the latest version.</p>
          <button type="button" onClick={() => window.location.reload()} className="pr-primary min-h-11 px-6 py-2 text-sm font-semibold">
            Reload
          </button>
        </div>
      </div>
    );
  }
}
