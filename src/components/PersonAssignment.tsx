import React, { useLayoutEffect, useRef } from 'react';
import { Check, Pencil, Plus, User } from 'lucide-react';
import type { PersonGroupDefinition, ReferenceImage } from '../types';
import { getPersonGroups, getPersonId, getPersonLabel } from '../lib/references/personReferences';

const colors = ['#f59e0b', '#06b6d4', '#7ea2ff', '#fb7185', '#34d399', '#fb923c'];
export const personColor = (id: number) => colors[(id - 1) % colors.length];

export const PersonAssignment: React.FC<{
  image: ReferenceImage;
  references: ReferenceImage[];
  definitions?: PersonGroupDefinition[];
  disabled?: boolean;
  onAssign: (id?: number) => void;
  onCreate: () => void;
  onEdit: (id: number) => void;
}> = ({ image, references, definitions, disabled, onAssign, onCreate, onEdit }) => {
  const selectedId = getPersonId(image);
  const pendingCreate = useRef<Set<number> | null>(null);
  const groupList = useRef<HTMLDivElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const groups = getPersonGroups(references, definitions);
  const choices = [...new Set([1, 2, ...groups.map(group => group.id)])].sort((a, b) => a - b);
  useLayoutEffect(() => {
    if (!pendingCreate.current) return;
    const added = groups.find(group => !pendingCreate.current!.has(group.id));
    if (!added) return;
    pendingCreate.current = null;
    if (groupList.current) groupList.current.scrollTop = groupList.current.scrollHeight;
    if (document.activeElement === createButton.current) {
      groupList.current?.querySelector<HTMLButtonElement>(`[data-person-id="${added.id}"]`)?.focus();
    }
  }, [groups]);

  const control = 'transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--pr-focus)] disabled:cursor-not-allowed disabled:opacity-50';
  return <div className="mb-2 min-w-0 space-y-2 border-b border-[var(--pr-line)] pb-2 text-[var(--pr-text)]">
    <div className="px-2 pt-1">
      <p className="pr-title text-sm">Assign person</p>
      <p className="mt-1 text-xs leading-4 text-[var(--pr-muted)]">Choose a person. Edit details in People.</p>
    </div>
    <div ref={groupList} role="group" aria-label="Person groups" className="custom-scrollbar max-h-[clamp(7.5rem,32dvh,14rem)] space-y-1 overflow-y-auto">
      {choices.map(id => {
        const group = groups.find(person => person.id === id);
        const active = selectedId === id;
        const role = getPersonLabel(id);
        const label = group?.label || role;
        const count = group?.images.length || 0;
        const color = personColor(id);
        return <div key={id} className={`flex min-w-0 items-center rounded-2xl border ${active ? 'border-royal-300/60 bg-royal-600/30 shadow-[inset_0_1px_0_#ffffff20]' : 'border-transparent hover:bg-royal-300/10'}`}>
          <button type="button" data-person-id={id} disabled={disabled} aria-pressed={active}
            onClick={() => onAssign(id)} title={`Assign this photo to ${label}`}
            className={`${control} flex min-h-14 min-w-0 flex-1 items-center gap-2.5 rounded-2xl px-2 py-1.5 text-left`}>
            <span className="relative shrink-0">
              <span className="grid h-8 w-8 place-items-center overflow-hidden rounded-full border-2 bg-[var(--pr-field)]" style={{ borderColor: color, color }}>
                {group?.images[0] ? <img src={group.images[0].data} alt="" className="h-full w-full object-cover" /> : <User aria-hidden="true" className="h-4 w-4" />}
              </span>
              {active && <span className="absolute -bottom-1 -right-1 grid h-[18px] w-[18px] place-items-center rounded-full border border-royal-200 bg-royal-600 text-white">
                <Check aria-hidden="true" className="h-3 w-3" strokeWidth={3} />
              </span>}
            </span>
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <span className="block text-[13px] font-medium leading-4">{label}</span>
              <span className="mt-0.5 block text-[11px] leading-4 text-[var(--pr-muted)]">{count} {count === 1 ? 'photo' : 'photos'}{label !== role ? ` · ${role}` : ''}</span>
            </span>
          </button>
          {group && <button type="button" disabled={disabled} aria-label={`Edit ${label} in People`} title={`Edit ${label} in People`} onClick={() => onEdit(id)}
            className={`${control} mr-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-royal-300 hover:bg-royal-300/15 hover:text-white`}>
            <Pencil aria-hidden="true" className="h-4 w-4" />
          </button>}
        </div>;
      })}
    </div>
    <button type="button" ref={createButton} disabled={disabled} onClick={() => { pendingCreate.current = new Set(groups.map(group => group.id)); onCreate(); }}
      className={`${control} pr-secondary flex min-h-11 w-full items-center justify-center gap-2 px-3 py-2 text-[13px] font-medium`}>
      <Plus aria-hidden="true" className="h-4 w-4" />New person
    </button>
    {disabled && <p className="px-2 text-xs leading-4 text-amber-200">Remove frame roles to assign people.</p>}
  </div>;
};
