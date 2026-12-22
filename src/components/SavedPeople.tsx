import { getSavedPersonDraftGroup } from '../lib/references/personReferences';
import { readSavedPhoto } from '../lib/references/savedReferenceFiles';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Globe2, ImagePlus, Loader2, Pencil, Plus, Trash2, Users, X } from 'lucide-react';
import { SavedVisibilityControl } from './SavedVisibilityControl';
import type { GenerationConfig, ReferenceImage, SavedPerson, SavedPersonSummary, SavedReferenceImage } from '../types';
import { getSavedPeople, getSavedPeopleCovers, getSavedPerson, removeSavedPerson, savePerson } from '../services/storageService';

export type SavedPersonSeed = { groupId: number; savedPersonId?: string; name: string; photos: SavedPerson['photos']; isMe: boolean };

const summarize = ({ photos: _photos, ...person }: SavedPerson): SavedPersonSummary => person;

export const SavedPeople: React.FC<{
  references: ReferenceImage[];
  draft?: Pick<GenerationConfig, 'referenceImages' | 'personGroups' | 'prompt' | 'originalPrompt'>;
  gallery: SavedReferenceImage[];
  seed?: SavedPersonSeed;
  fileDropRef?: React.Ref<(files: File[]) => Promise<void>>;
  addDisabled?: string;
  onAdd: (person: SavedPerson) => void;
  onSaved: (person: SavedPerson, groupId?: number) => void;
}> = ({ references, draft, gallery, seed, fileDropRef, addDisabled, onAdd, onSaved }) => {
  const [people, setPeople] = useState<SavedPersonSummary[]>([]);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [coverState, setCoverState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [removed, setRemoved] = useState<SavedPerson | null>(null);
  const [editor, setEditor] = useState<{ person: SavedPerson; isNew: boolean; groupId?: number } | null>(null);
  const [extraPhotos, setExtraPhotos] = useState<SavedPerson['photos']>([]);
  const [reload, setReload] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const previousEditor = useRef<string | undefined>(undefined);
  const editorId = editor?.person.id;
  useEffect(() => {
    const previous = previousEditor.current;
    previousEditor.current = editorId;
    // Don't move focus back into the library if the user left during a request.
    if (!panel.current || document.activeElement !== document.body) return;
    if (editorId) panel.current.querySelector('h3')?.focus();
    else if (previous) {
      const editButton = panel.current.querySelector<HTMLButtonElement>(`[data-edit-person="${CSS.escape(previous)}"]`);
      (editButton || panel.current.querySelector<HTMLButtonElement>('[data-new-person]'))?.focus();
    }
  }, [editorId]);
  const mounted = useRef(true);
  const lifetime = useRef<AbortSignal | undefined>(undefined);
  // Photos arrive after the click; apply them to the draft as it is by then.
  const latest = useRef({ draft, addDisabled, onAdd });
  latest.current = { draft, addDisabled, onAdd };
  useEffect(() => {
    const controller = new AbortController();
    mounted.current = true; lifetime.current = controller.signal;
    return () => { mounted.current = false; controller.abort(); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true); setError(''); setCovers({}); setCoverState('loading');
    (async () => {
      const items = await getSavedPeople(signal);
      const existing = seed?.savedPersonId && items.some(person => person.id === seed.savedPersonId)
        ? await getSavedPerson(seed.savedPersonId, signal) : undefined;
      if (signal.aborted) return;
      setPeople(items);
      if (seed) {
        setExtraPhotos([...(existing?.photos || []), ...seed.photos]);
        setEditor({ person: existing ? { ...existing, photos: [...existing.photos] } : { ...emptyPerson(), name: seed.name, photos: seed.photos, isMe: seed.isMe }, isNew: !existing, groupId: seed.groupId });
      }
      setLoading(false);
      if (!items.length) { setCoverState('ready'); return; }
      try {
        const loaded = await getSavedPeopleCovers(items, signal);
        // Covers set by a save during this load are newer than the fetched ones.
        if (!signal.aborted) { setCovers(current => ({ ...loaded, ...current })); setCoverState('ready'); }
      } catch { if (!signal.aborted) setCoverState('failed'); }
    })().catch(reason => {
      if (!signal.aborted) { setError(reason instanceof Error ? reason.message : 'Saved people could not be loaded. Please retry.'); setLoading(false); }
    });
    return () => controller.abort();
  }, [reload, seed]);

  const emptyPerson = (): SavedPerson => ({ id: crypto.randomUUID(), name: '', photos: [], isMe: false, isShared: false, canEdit: true, createdAt: Date.now(), updatedAt: 0 });
  const update = (patch: Partial<SavedPerson>) => setEditor(current => current ? { ...current, person: { ...current.person, ...patch } } : null);
  const selectablePhotos = editor && [...references, ...gallery, ...extraPhotos]
    .map(photo => extraPhotos.find(snapshot => snapshot.id === photo.id) || photo)
    .filter((photo, index, all) => photo.data && all.findIndex(item => item.id === photo.id || item.data === photo.data) === index);
  const togglePhoto = (photo: SavedPerson['photos'][number]) => {
    if (!editor) return;
    const selected = editor.person.photos.some(item => item.data === photo.data);
    if (!selected && editor.person.photos.length >= 16) { setError('A person can have up to 16 photos.'); return; }
    update({ photos: selected ? editor.person.photos.filter(item => item.data !== photo.data) : [...editor.person.photos, { id: photo.id, data: photo.data, mimeType: photo.mimeType }] });
    setError('');
  };
  const showSaved = (person: SavedPerson) => {
    const cover = person.photos[0]?.data;
    setPeople(items => [summarize(person), ...items.filter(item => item.id !== person.id)]);
    if (cover) setCovers(current => ({ ...current, [person.id]: cover }));
  };
  // Messages stay until the photos arrive: clearing them earlier shifts the cards under the pointer.
  const withFullPerson = async (summary: SavedPersonSummary, use: (person: SavedPerson) => void) => {
    if (busy) return;
    setBusy(true); setOpening(summary.id);
    try {
      const person = await getSavedPerson(summary.id, lifetime.current);
      if (!mounted.current) return;
      use(person);
      setError('');
    } catch (reason) { if (mounted.current) setError(reason instanceof Error ? reason.message : 'Could not load this person. Please retry.'); }
    finally { if (mounted.current) { setBusy(false); setOpening(null); } }
  };
  const add = (summary: SavedPersonSummary) => withFullPerson(summary, person => {
    const { draft, addDisabled, onAdd } = latest.current;
    if (addDisabled) throw new Error(addDisabled);
    const linked = !!(draft && getSavedPersonDraftGroup(draft, person));
    onAdd(person);
    setRemoved(null); // Undo belongs only to the removal notice.
    setNotice(linked ? `${person.name} photos updated; scene prompt kept` : `${person.name} added to draft`);
  });
  const edit = (summary: SavedPersonSummary) => withFullPerson(summary, person => {
    if (person.canEdit === false) throw new Error('Only the owner can edit this saved person.');
    setExtraPhotos(person.photos);
    setEditor({ person: { ...person, photos: [...person.photos] }, isNew: false });
    setNotice(''); setRemoved(null);
  });
  const save = async () => {
    if (!editor || busy) return;
    setBusy(true); setError('');
    try {
      const saved = await savePerson(editor.person, editor.isNew);
      if (!mounted.current) return;
      showSaved(saved);
      onSaved(saved, editor.groupId);
      setRemoved(null); setNotice(`${saved.name} saved`); setEditor(null);
    } catch (reason) { if (mounted.current) setError(reason instanceof Error ? reason.message : 'Could not save person. Please retry.'); }
    finally { if (mounted.current) setBusy(false); }
  };
  const remove = async () => {
    if (!editor || editor.isNew || busy) return;
    setBusy(true); setError('');
    try {
      const deleted = await removeSavedPerson(editor.person);
      if (!mounted.current) return;
      setPeople(items => items.filter(item => item.id !== deleted.id)); setRemoved(deleted); setEditor(null); setNotice('Person removed. Draft photos are kept.');
    } catch (reason) { if (mounted.current) setError(reason instanceof Error ? reason.message : 'Could not remove person.'); }
    finally { if (mounted.current) setBusy(false); }
  };
  const undo = async () => {
    if (!removed || busy) return;
    setBusy(true); setError('');
    try {
      const restored = await savePerson(removed);
      if (!mounted.current) return;
      showSaved(restored); setRemoved(null); setNotice('Person restored.');
    } catch (reason) { if (mounted.current) setError(reason instanceof Error ? reason.message : 'Could not restore person.'); }
    finally { if (mounted.current) setBusy(false); }
  };
  const upload = async (files: File[]) => {
    if (busy || (loading && seed)) throw new Error('Wait for the current person to finish loading or saving, then add the photos.');
    setBusy(true); setError('');
    try {
      const currentPhotos = editor?.person.photos || [];
      if (files.length + currentPhotos.length > 16) throw new Error('A person can have up to 16 photos.');
      const incoming = await Promise.all(files.map(readSavedPhoto));
      if (!mounted.current) return;
      const photos = [...currentPhotos];
      for (const photo of incoming) if (!photos.some(item => item.data === photo.data)) photos.push(photo);
      setExtraPhotos(current => editor ? [...current, ...incoming] : incoming);
      if (editor) update({ photos });
      else {
        setEditor({ person: { ...emptyPerson(), photos }, isNew: true });
        setNotice(''); setRemoved(null);
      }
    }
    finally { if (mounted.current) setBusy(false); }
  };
  React.useImperativeHandle(fileDropRef, () => upload);

  const control = 'transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pr-focus)] disabled:cursor-not-allowed disabled:opacity-50';
  const button = `${control} inline-flex min-h-11 items-center justify-center gap-1.5 px-3 py-2 text-[13px] font-medium`;
  const icon = `${control} pr-icon grid h-11 w-11 shrink-0 place-items-center`;
  const dropZone = 'flex items-center gap-2 rounded-2xl border border-dashed border-royal-300/40 bg-royal-500/10 px-3 text-xs leading-4 text-royal-200';
  const alert = 'rounded-2xl border border-red-300/25 bg-red-500/10 p-3 text-xs leading-5 text-red-200 [overflow-wrap:anywhere]';

  return <div ref={panel} role="group" aria-label="Saved people" className="min-w-0 space-y-3 p-3 text-left text-[var(--pr-text)]">
    {!editor && <p className={`${dropZone} justify-center py-3`}>
      <ImagePlus aria-hidden="true" className="h-4 w-4 shrink-0" />Drop photos here to create a person
    </p>}
    {loading && !editor ? <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--pr-muted)]">
      <Loader2 aria-hidden="true" className="h-5 w-5 text-royal-300 motion-safe:animate-spin" />Loading people&#8230;
    </div> : editor ? <>
      <div className="flex items-center gap-3">
        <button type="button" disabled={busy} aria-label="Back to saved people" className={icon} onClick={() => { setEditor(null); setError(''); }}>
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        </button>
        <h3 tabIndex={-1} className="pr-title text-lg">{editor.isNew ? 'New saved person' : 'Edit saved person'}</h3>
      </div>
      <div className="space-y-2">
        <label className="block text-xs font-medium text-[var(--pr-muted)]">Person name
          <input aria-label="Saved person name" value={editor.person.name} maxLength={40} disabled={busy} onChange={event => update({ name: event.target.value })}
            className={`${control} pr-field mt-1.5 block min-h-11 w-full min-w-0 px-3 py-2 text-base`} placeholder="e.g. Alex" />
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[13px]">
          <input type="checkbox" checked={editor.person.isMe} disabled={busy} onChange={event => update({ isMe: event.target.checked })} className={`${control} h-5 w-5 shrink-0 accent-royal-600`} />
          <span className="shrink-0">This is me</span>
          <span className="ml-auto text-right text-xs leading-4 text-[var(--pr-muted)]">Use Me when available</span>
        </label>
        <SavedVisibilityControl isShared={editor.person.isShared === true} disabled={busy} onChange={isShared => update({ isShared })} />
      </div>
      <div className="space-y-2 border-t border-[var(--pr-line)] pt-3">
        <div className="flex items-center justify-between gap-2 text-[13px] font-medium">
          <span>Select photos of this person</span>
          <span aria-live="polite" className="pr-chip shrink-0 px-2 py-1 text-xs tabular-nums">{editor.person.photos.length}/16</span>
        </div>
        <div className={`${dropZone} justify-between py-1`}>
          <span>Drop photos here to add to this person</span>
          <button type="button" disabled={busy} onClick={() => fileInput.current?.click()} className={`${button} pr-secondary shrink-0`}>
            <ImagePlus aria-hidden="true" className="h-4 w-4" />Upload
          </button>
          <input type="file" ref={fileInput} accept="image/*" multiple className="hidden" onChange={(event: React.ChangeEvent<HTMLInputElement>) => { const files = Array.from(event.target.files || []) as File[]; event.target.value = ''; if (files.length) void upload(files).catch(reason => setError(reason instanceof Error ? reason.message : 'Could not add photos.')); }} />
        </div>
        <div role="group" aria-label="Person photo choices" className="custom-scrollbar grid max-h-[clamp(9rem,32dvh,17rem)] grid-cols-[repeat(auto-fill,minmax(min(3.5rem,100%),1fr))] gap-2 overflow-y-auto p-1 empty:hidden">
          {selectablePhotos?.map((photo, index) => {
            const selected = editor.person.photos.some(item => item.data === photo.data);
            return <button key={`${photo.id}:${index}`} type="button" disabled={busy} aria-label={`Photo ${index + 1}`} aria-pressed={selected} onClick={() => togglePhoto(photo)}
              className={`${control} relative aspect-square min-w-0 overflow-hidden rounded-xl border-2 bg-[var(--pr-field)] ${selected ? 'border-royal-300 ring-1 ring-royal-600' : 'border-[var(--pr-line)] hover:border-royal-300/70'}`}>
              <img src={photo.data} alt="" className="h-full w-full object-cover" />
              {selected && <span className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full border border-white/50 bg-royal-600 text-white">
                <Check aria-hidden="true" strokeWidth={3} className="h-3.5 w-3.5" />
              </span>}
            </button>;
          })}
        </div>
        <p className="rounded-xl bg-royal-300/10 px-3 py-2 text-xs leading-5 text-[var(--pr-muted)]">Save your changes, then choose Update photos to apply them to this draft. The scene prompt stays the same.</p>
      </div>
      <div className="flex flex-wrap gap-2 border-t border-[var(--pr-line)] pt-3">
        {!editor.isNew && <button type="button" disabled={busy} onClick={remove} className={`${button} grow rounded-full text-red-200 hover:bg-red-500/15`}>
          <Trash2 aria-hidden="true" className="h-4 w-4 shrink-0" />Remove saved person
        </button>}
        <button type="button" disabled={busy || !editor.person.name.trim() || !editor.person.photos.length} onClick={save} className={`${button} pr-primary grow`}>
          {busy && <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />}Save person
        </button>
      </div>
    </> : <>
      {(people.length > 0 || !error) && <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="pr-title text-sm">{people.length} saved {people.length === 1 ? 'person' : 'people'}</p>
        <button type="button" data-new-person disabled={busy || !!error} onClick={() => { setExtraPhotos([]); setEditor({ person: emptyPerson(), isNew: true }); setError(''); setNotice(''); setRemoved(null); }} className={`${button} pr-primary`}>
          <Plus aria-hidden="true" className="h-4 w-4" />New person
        </button>
      </div>}
      {!people.length && !error && <div className="pr-empty px-4 py-6 text-center">
        <Users aria-hidden="true" className="mx-auto h-7 w-7 text-royal-300" />
        <p className="pr-title mt-3 text-base">Save a person once</p>
        <p className="mt-1 text-xs leading-5 text-[var(--pr-muted)]">Add all their reference photos to any generation with one click.</p>
      </div>}
      <div role="group" aria-label="Saved person cards" aria-busy={coverState === 'loading' && !error}
        className="custom-scrollbar grid max-h-[clamp(13rem,46dvh,25rem)] grid-cols-[repeat(auto-fill,minmax(min(7.25rem,100%),1fr))] gap-2.5 overflow-y-auto p-1 empty:hidden">
        {people.map((person, index) => {
          let linked = false, linkError = '';
          try { linked = !!(draft && getSavedPersonDraftGroup(draft, person)); }
          catch (reason) { linkError = reason instanceof Error ? reason.message : 'Check the draft person names.'; }
          const name = person.name.trim() || `Unnamed person ${index + 1}`;
          const action = linked ? `Update ${name} photos` : `Add ${name}`;
          const cover = covers[person.id];
          const isOpening = opening === person.id;
          return <div key={person.id} className="relative min-w-0">
            <button type="button" disabled={busy || !!addDisabled} aria-busy={isOpening} title={addDisabled || linkError || action} aria-label={action}
              onClick={() => { if (linkError) setError(linkError); else void add(person); }}
              className={`${control} flex h-full w-full min-w-0 flex-col overflow-hidden rounded-[18px] border border-[var(--pr-line)] border-t-white/30 bg-[var(--pr-field)] text-left hover:border-royal-300 ${isOpening ? 'disabled:!opacity-100' : ''}`}>
              <span className="relative block aspect-square w-full shrink-0 bg-gradient-to-br from-royal-500/25 to-transparent">
                {cover ? <img src={cover} alt="" className="absolute inset-0 h-full w-full object-cover" />
                  : coverState === 'loading' ? <span className="absolute inset-0 bg-royal-300/15 motion-safe:animate-pulse" />
                  : <Users aria-hidden="true" className="absolute inset-0 m-auto h-8 w-8 text-royal-300" />}
                <span className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[var(--pr-field)] from-25% to-transparent" />
                {isOpening && <span className="absolute inset-0 grid place-items-center bg-black/40">
                  <Loader2 aria-hidden="true" className="h-6 w-6 text-white motion-safe:animate-spin" />
                </span>}
              </span>
              <span className="relative -mt-4 w-full px-2.5 text-sm font-medium leading-[18px] [overflow-wrap:anywhere]" title={name}>{name}</span>
              {person.isShared && <span className="mt-1 flex items-center gap-1 px-2.5 text-[11px] text-[var(--pr-muted)]"><Globe2 aria-hidden="true" className="h-3 w-3" />All users</span>}
              <span className="mt-auto flex items-center gap-1 px-2.5 pb-2.5 pt-2 text-xs font-medium text-royal-300">
                {!linked && !isOpening && <Plus aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />}
                {isOpening ? 'Loading…' : linked ? 'Update photos' : 'Add person'}
              </span>
            </button>
            {person.canEdit !== false && <button type="button" data-edit-person={person.id} disabled={busy} title={`Edit ${name}`} aria-label={`Edit saved ${name}`} onClick={() => void edit(person)}
              className={`${control} absolute right-1.5 top-1.5 grid h-11 w-11 place-items-center rounded-full border border-white/30 bg-gray-950/75 text-white shadow-md hover:bg-royal-600`}>
              <Pencil aria-hidden="true" className="h-4 w-4" />
            </button>}
          </div>;
        })}
      </div>
      {coverState === 'failed' && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-royal-300/10 p-2 text-xs text-[var(--pr-muted)]">
        Photos didn’t load. <button type="button" className={`${button} pr-secondary`} onClick={() => setReload(value => value + 1)}>Retry</button>
      </div>}
      {addDisabled && <p className="rounded-2xl bg-amber-400/10 px-3 py-2 text-xs leading-5 text-amber-200">{addDisabled}</p>}
    </>}
    {error && <div role="alert" className={alert}>
      {error}{!editor && <button type="button" className={`${button} pr-secondary ml-2`} onClick={() => setReload(value => value + 1)}>Retry</button>}
    </div>}
    {notice && !editor && <div role="status" className="flex items-center gap-1 rounded-2xl border border-[var(--pr-line)] bg-royal-500/15 p-1.5 pl-3 text-xs leading-5">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{notice}</span>
      {removed && <button type="button" disabled={busy} className={`${button} pr-secondary`} onClick={undo}>Undo</button>}
      <button type="button" aria-label="Dismiss saved people message" className={icon} onClick={() => { setNotice(''); setRemoved(null); }}><X aria-hidden="true" className="h-4 w-4" /></button>
    </div>}
  </div>;
};
