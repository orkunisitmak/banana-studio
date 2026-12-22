import React, { useId } from 'react';
import { ChevronDown, Globe2, User } from 'lucide-react';

export const SavedVisibilityControl: React.FC<{ isShared: boolean; disabled?: boolean; onChange: (shared: boolean) => void }> = ({ isShared, disabled, onChange }) => {
  const id = useId();
  const Scope = isShared ? Globe2 : User;
  return <div className="min-w-0 space-y-1.5">
    <label className="pr-label block" htmlFor={id}>Visibility</label>
    <div className="relative">
      <Scope aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-royal-300" />
      <select id={id} aria-label="Saved reference visibility" aria-describedby={`${id}-hint`}
        value={isShared ? 'shared' : 'private'} disabled={disabled}
        onChange={event => onChange(event.target.value === 'shared')}
        className={`pr-field min-h-11 w-full min-w-0 appearance-none pl-9 pr-8 text-base [color-scheme:dark] focus-visible:ring-2 focus-visible:ring-royal-300 disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm ${isShared ? 'ring-1 ring-royal-300/60' : ''}`}>
        <option value="private">Only this account</option>
        <option value="shared">All users</option>
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-royal-300" />
    </div>
    <p id={`${id}-hint`} aria-live="polite" className={`text-xs leading-4 ${isShared ? 'font-medium text-royal-200' : 'text-[var(--pr-muted)]'}`}>
      {isShared ? 'All users can use this reference. Only you can edit it.' : 'Visible only in this account.'}
    </p>
  </div>;
};
