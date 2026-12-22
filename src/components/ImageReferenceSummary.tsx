import { getPersonGroups } from '../lib/references/personReferences';
import React from 'react';
import { Check } from 'lucide-react';
import type { ReferenceImage } from '../types';
import { summarizeImageReferences } from '../lib/images/imageReferences';

const ReferenceRole: React.FC<{ label: string; count: number; person?: boolean }> = ({ label, count, person = false }) => {
  const quantity = person ? `${count} photo${count === 1 ? '' : 's'}` : `${count} added`;
  return <li className="flex min-w-0 items-start gap-2.5 py-2 first:pt-0 last:pb-0">
    <span aria-hidden="true" className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border ${count
      ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300'
      : 'border-dashed border-royal-300/40 bg-royal-400/5'}`}>
      {count > 0 && <Check className="h-3 w-3" />}
    </span>
    <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-2 text-xs leading-5 [overflow-wrap:anywhere]">
      <bdi className="min-w-0 text-[13px] font-medium text-[color:var(--pr-text)]">{label}</bdi>{' '}
      <span className="text-[color:var(--pr-muted)]">
        (<span className="font-medium tabular-nums text-royal-300">{quantity}</span>{person ? ' · same person)' : ') (optional)'}
      </span>
    </div>
  </li>;
};

export const ImageReferenceSummary: React.FC<{ references: ReferenceImage[] }> = ({ references }) => {
  const { otherReferences } = summarizeImageReferences(references);
  return <ul role="list" aria-label="Image reference roles" className="min-w-0 divide-y divide-[color:var(--pr-line)]">
    {getPersonGroups(references).map(group => <ReferenceRole key={group.id} label={group.label} count={group.images.length} person />)}
    <ReferenceRole label="Other references" count={otherReferences} />
  </ul>;
};
