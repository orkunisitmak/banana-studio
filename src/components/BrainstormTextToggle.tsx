import React from 'react';

export const BrainstormTextToggle = ({ noText = false, onChange }: { noText?: boolean; onChange: (noText: boolean) => void }) => (
  <div role="group" aria-label="Text in brainstorm images"
    className="grid w-full min-w-0 grid-cols-2 gap-1 rounded-full border border-[color:var(--pr-line)] bg-[var(--pr-field)] p-1">
    {[false, true].map(value => (
      <button key={String(value)} type="button" aria-pressed={noText === value} onClick={() => onChange(value)}
        className="pr-choice inline-flex min-h-10 min-w-0 items-center justify-center gap-2 rounded-full px-2 py-2 text-[13px] font-medium text-[color:var(--pr-muted)] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-royal-300 motion-safe:transition-colors">
        {noText === value && <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />}
        {value ? 'No text' : 'Text'}
      </button>
    ))}
  </div>
);
