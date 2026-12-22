import React, { useId } from 'react';
import { Globe2, Pencil } from 'lucide-react';

/** One saved image or person: the card adds it to the draft, the pencil opens its editor. */
export const SavedReferenceTile: React.FC<Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'name'> & {
  savedId: string;
  name: string;
  shared?: boolean;
  /** Already attached to the draft. */
  active?: boolean;
  note?: string;
  mark: React.ReactNode;
  editLabel: string;
  editDisabled?: boolean;
  onEdit?: () => void;
}> = ({ savedId, name, shared, active, note, mark, editLabel, editDisabled, onEdit, children, ...button }) => {
  const id = useId();
  return <div className="pr-saved-tile" data-saved={savedId} data-active={active || undefined}>
    <button type="button" aria-describedby={id} {...button} className="pr-saved-add">
      {children}
      {shared && <span className="pr-saved-shared"><Globe2 aria-hidden="true" className="h-3 w-3" />All users</span>}
      <span className="pr-saved-caption">
        <strong>{name}</strong>
        {note && <small>{note}</small>}
      </span>
      <span className="pr-saved-mark">{mark}</span>
    </button>
    <span id={id} className="sr-only">{shared ? 'All users' : 'Only this account'}{active && '. Already in draft.'}</span>
    {onEdit && <button type="button" data-edit disabled={editDisabled} title={editLabel} aria-label={editLabel} onClick={onEdit} className="pr-saved-edit">
      <span><Pencil aria-hidden="true" className="h-4 w-4" /></span>
    </button>}
  </div>;
};
