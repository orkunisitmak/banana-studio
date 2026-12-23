import { getSavedPersonDraftGroup } from '../lib/references/personReferences';
import { readSavedPhoto } from '../lib/references/savedReferenceFiles';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ImagePlus, Loader2, Plus, RefreshCw, Trash2, UserPlus, Users, X } from 'lucide-react';
import { SavedReferenceTile } from './SavedReferenceTile';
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
      const editButton = panel.current.querySelector<HTMLButtonElement>(`[data-saved="${CSS.escape(previous)}"] [data-edit]`);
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
    const previous = people;
    setLoading(true); setError(''); setCovers({}); setCoverState('loading');
    (async () => {
      const items = await getSavedPeople(signal);
      const existing = seed?.savedPersonId && items.some(person => person.id === seed.savedPersonId)
        ? await getSavedPerson(seed.savedPersonId, signal) : undefined;
      if (signal.aborted) return;
      // This answer can predate a person saved while it loaded.
      setPeople(current => {
        const saved = current.filter(person => !previous.includes(person));
        return [...saved, ...items.filter(item => !saved.some(person => person.id === item.id))];
      });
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
  const button = `${control} inline-flex min-h-11 items-center justify-center gap-1.5 px-4 py-2 text-[13px] font-medium`;
  const icon = `${control} pr-icon grid h-11 w-11 shrink-0 place-items-center`;
  const canCreate = people.length > 0 || !error;
  const failure = error && <div role="alert" className="pr-library-alert flex flex-wrap items-center justify-between gap-2">
    <span>{error}</span>{!editor && <button type="button" className={`${button} pr-secondary`} onClick={() => setReload(value => value + 1)}>Retry</button>}
  </div>;

  return <div ref={panel} role="group" aria-label="Saved people" className="pr-library-view text-left">
    {loading && !editor ? <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--pr-muted)]">
      <Loader2 aria-hidden="true" className="h-5 w-5 text-royal-300 motion-safe:animate-spin" />Loading people&#8230;
    </div> : editor ? <>
      <div className="flex items-center gap-3">
        <button type="button" disabled={busy} aria-label="Back to saved people" className={icon} onClick={() => { setEditor(null); setError(''); }}>
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        </button>
        <h3 tabIndex={-1} className="pr-title text-lg">{editor.isNew ? 'New saved person' : 'Edit saved person'}</h3>
      </div>
      <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
        <label className="block text-xs font-medium text-[var(--pr-muted)]">Person name
          <input aria-label="Saved person name" value={editor.person.name} maxLength={40} disabled={busy} onChange={event => update({ name: event.target.value })}
            className={`${control} pr-field mt-1.5 block min-h-11 w-full min-w-0 px-3 py-2 text-base`} placeholder="e.g. Alex" />
        </label>
        <SavedVisibilityControl isShared={editor.person.isShared === true} disabled={busy} onChange={isShared => update({ isShared })} />
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[13px] sm:col-span-2">
          <input type="checkbox" checked={editor.person.isMe} disabled={busy} onChange={event => update({ isMe: event.target.checked })} className={`${control} h-5 w-5 shrink-0 accent-royal-600`} />
          <span className="shrink-0">This is me</span>
          <span className="ml-auto text-right text-xs leading-4 text-[var(--pr-muted)]">Use Me when available</span>
        </label>
      </div>
      <div className="space-y-2 border-t border-[var(--pr-line)] pt-3">
        <div className="flex items-center justify-between gap-2 text-[13px] font-medium">
          <span>Select photos of this person</span>
          <span aria-live="polite" className="pr-chip shrink-0 px-2 py-1 text-xs tabular-nums">{editor.person.photos.length}/16</span>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-royal-300/40 bg-royal-500/10 p-2 pl-3.5 text-xs text-royal-200">
          <span><span className="pr-drop-hint">Drop photos here to add to this person</span><span className="pr-touch-hint">Add more photos of this person</span></span>
          <button type="button" disabled={busy} onClick={() => fileInput.current?.click()} className={`${button} pr-secondary shrink-0`}>
            <ImagePlus aria-hidden="true" className="h-4 w-4" />Upload
          </button>
          <input type="file" ref={fileInput} accept="image/*" multiple className="hidden" onChange={(event: React.ChangeEvent<HTMLInputElement>) => { const files = Array.from(event.target.files || []) as File[]; event.target.value = ''; if (files.length) void upload(files).catch(reason => setError(reason instanceof Error ? reason.message : 'Could not add photos.')); }} />
        </div>
        <div role="group" aria-label="Person photo choices" className="grid grid-cols-[repeat(auto-fill,minmax(min(4.5rem,100%),1fr))] gap-2 empty:hidden">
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
      <div className="pr-library-foot">
        {failure}
        <div className="pr-library-actions">
          {!editor.isNew && <button type="button" disabled={busy} onClick={remove} aria-label="Remove saved person" className="pr-library-remove">
            <Trash2 aria-hidden="true" className="h-4 w-4 shrink-0" />Remove
          </button>}
          <button type="button" disabled={busy || !editor.person.name.trim() || !editor.person.photos.length} onClick={save} className="pr-primary">
            {busy && <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />}Save person
          </button>
        </div>
      </div>
    </> : <>
      {addDisabled && <p className="rounded-2xl bg-amber-400/10 px-3 py-2.5 text-[13px] leading-5 text-amber-200">{addDisabled}</p>}
      <div role="group" aria-label="Saved person cards" aria-busy={coverState === 'loading' && !error} className="pr-saved-grid">
        {canCreate && <button type="button" data-new-person aria-label="New person" disabled={busy || !!error} className="pr-saved-new"
          onClick={() => { setExtraPhotos([]); setEditor({ person: emptyPerson(), isNew: true }); setError(''); setNotice(''); setRemoved(null); }}>
          <span className="pr-saved-new-icon"><UserPlus aria-hidden="true" className="h-5 w-5" /></span>
          New person
          <small className="pr-drop-hint">Drop photos or click</small>
        </button>}
        {people.map((person, index) => {
          let linked = false, linkError = '';
          try { linked = !!(draft && getSavedPersonDraftGroup(draft, person)); }
          catch (reason) { linkError = reason instanceof Error ? reason.message : 'Check the draft person names.'; }
          const name = person.name.trim() || `Unnamed person ${index + 1}`;
          const action = linked ? `Update ${name} photos` : `Add ${name}`;
          const cover = covers[person.id];
          const isOpening = opening === person.id;
          return <SavedReferenceTile key={person.id} savedId={person.id} name={name} shared={person.isShared} active={linked}
            note={isOpening ? 'Loading…' : linked ? 'Update photos' : undefined}
            disabled={busy || !!addDisabled} aria-busy={isOpening} title={addDisabled || linkError || action} aria-label={action}
            mark={isOpening ? <Loader2 aria-hidden="true" className="h-5 w-5 motion-safe:animate-spin" />
              : linked ? <RefreshCw aria-hidden="true" className="h-[18px] w-[18px]" /> : <Plus aria-hidden="true" className="h-5 w-5" />}
            onClick={() => { if (linkError) setError(linkError); else void add(person); }}
            editLabel={`Edit saved ${name}`} editDisabled={busy} onEdit={person.canEdit === false ? undefined : () => void edit(person)}>
            {cover ? <img src={cover} alt="" draggable={false} decoding="async" />
              : coverState === 'loading' ? <span className="absolute inset-0 bg-royal-300/15 motion-safe:animate-pulse" />
              : <Users aria-hidden="true" className="absolute inset-0 m-auto h-8 w-8 text-royal-300" />}
          </SavedReferenceTile>;
        })}
      </div>
      {!people.length && !error && <div className="pr-empty px-4 py-8 text-center">
        <Users aria-hidden="true" className="mx-auto h-7 w-7 text-royal-300" />
        <p className="pr-title mt-3 text-base text-[var(--pr-text)]">Save a person once</p>
        <p className="mt-1 text-xs leading-5 text-[var(--pr-muted)]">Add all their reference photos to any generation with one click.</p>
      </div>}
      {coverState === 'failed' && <div role="status" className="pr-library-note flex flex-wrap items-center justify-between gap-2">
        Photos didn’t load. <button type="button" className={`${button} pr-secondary`} onClick={() => setReload(value => value + 1)}>Retry</button>
      </div>}
      {(error || notice) && <div className="pr-library-foot">
        {failure}
        {notice && <div role="status" className="pr-library-note flex items-center gap-2 !py-1.5 !pr-1.5">
          <span className="min-w-0 flex-1">{notice}</span>
          {removed && <button type="button" disabled={busy} className={`${button} pr-secondary`} onClick={undo}>Undo</button>}
          <button type="button" aria-label="Dismiss saved people message" className={icon} onClick={() => { setNotice(''); setRemoved(null); }}><X aria-hidden="true" className="h-4 w-4" /></button>
        </div>}
      </div>}
    </>}
  </div>;
};
