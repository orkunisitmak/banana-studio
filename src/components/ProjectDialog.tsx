import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle, Check, FolderKanban, GitBranch, History, Image as ImageIcon,
  Layers, Link2, Loader2, Plus, Save, Search, Trash2, Unlink, Users, X,
} from 'lucide-react';
import type { GeneratedMedia, Project } from '../types';
import {
  addBranch, addConceptCard, createProject, getProjectImageIds, linkImagesToConcept,
  removeBranch, removeConceptCard, setProjectFinal, toggleProjectBriefLink,
  unlinkImageFromConcept, updateBranch, updateConceptCard, updateProjectBrief,
  updateProjectName,
} from '../lib/projects/projectModel';
import {
  deleteProject, getProjects, getReferenceGallery, getSavedPeople, saveProject,
} from '../services/storageService';

interface ProjectDialogProps {
  images: GeneratedMedia[];
  onClose: () => void;
}

type ProjectTab = 'brief' | 'concepts' | 'attempts' | 'final';

type PickerTarget =
  | { kind: 'concept'; conceptId: string }
  | { kind: 'newBranchSource' }
  | { kind: 'newBranchResult' }
  | { kind: 'editBranchSource'; branchId: string }
  | { kind: 'editBranchResult'; branchId: string }
  | { kind: 'final' };

interface BranchForm {
  conceptId: string;
  label: string;
  note: string;
  sourceImageId: string;
  resultImageId: string;
}

const emptyBranchForm: BranchForm = { conceptId: '', label: '', note: '', sourceImageId: '', resultImageId: '' };

const errorMessage = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message ? error.message : fallback;

const formatDate = (value: number | null | undefined): string =>
  Number.isFinite(value) && Number(value) > 0 ? new Date(Number(value)).toLocaleString() : '—';

const MediaThumb = ({ media, size = 'h-16 w-16' }: { media?: GeneratedMedia; size?: string }) => {
  const src = media?.thumbnailUrl || media?.url;
  return (
    <div className={`${size} shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/30`}>
      {src
        ? <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
        : <div className="grid h-full w-full place-items-center text-gray-600"><ImageIcon className="h-4 w-4" /></div>}
    </div>
  );
};

const mediaTitle = (media: GeneratedMedia | undefined, imageId: string): string => {
  const prompt = media?.prompt?.trim();
  if (prompt) return prompt.length > 72 ? `${prompt.slice(0, 72)}…` : prompt;
  return media ? `Image ${imageId.slice(0, 8)}` : `Missing image (${imageId.slice(0, 8)}…)`;
};

const GalleryImagePicker = ({
  images, selectedIds, multi, onSelect, onClose,
}: {
  images: GeneratedMedia[];
  selectedIds: ReadonlySet<string>;
  multi: boolean;
  onSelect: (imageId: string) => void;
  onClose: () => void;
}) => {
  const [query, setQuery] = useState('');
  const candidates = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return images
      .filter(media => media.mediaType !== 'video' && (media.url || media.thumbnailUrl))
      .filter(media => !needle
        || (media.prompt || '').toLowerCase().includes(needle)
        || media.id.toLowerCase().includes(needle));
  }, [images, query]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Choose gallery images"
      className="absolute inset-0 z-[340] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="flex max-h-[82%] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#141a23] shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold text-white">{multi ? 'Link gallery images' : 'Choose a gallery image'}</h3>
            <p className="mt-0.5 text-[11px] text-gray-500">Links reference existing gallery generations without copying files.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close image picker" className="grid h-8 w-8 place-items-center rounded-lg text-gray-400 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
        </div>
        <div className="border-b border-white/[0.07] px-4 py-3">
          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3">
            <Search className="h-4 w-4 text-gray-500" />
            <input
              autoFocus
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Search prompts or image ids"
              className="h-9 min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-gray-600"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3 custom-scrollbar">
          {candidates.length === 0 ? (
            <p className="px-3 py-10 text-center text-sm text-gray-500">No matching gallery images.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
              {candidates.map(media => {
                const selected = selectedIds.has(media.id);
                return (
                  <button
                    key={media.id}
                    type="button"
                    onClick={() => onSelect(media.id)}
                    aria-pressed={selected}
                    className={`group overflow-hidden rounded-xl border text-left transition-colors ${selected ? 'border-violet-400 bg-violet-500/15' : 'border-white/10 bg-black/20 hover:border-violet-400/50'}`}
                  >
                    <div className="relative aspect-square w-full overflow-hidden bg-black/30">
                      <img src={media.thumbnailUrl || media.url} alt="" loading="lazy" className="h-full w-full object-cover" />
                      {selected && <span className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-violet-600 text-white"><Check className="h-3.5 w-3.5" /></span>}
                    </div>
                    <p className="line-clamp-2 px-2 py-1.5 text-[11px] text-gray-300">{mediaTitle(media, media.id)}</p>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-white/[0.07] px-4 py-3">
          <p className="text-[11px] text-gray-500">{multi ? 'Click images to link or unlink them to this card.' : 'Pick one existing image.'}</p>
          <button type="button" onClick={onClose} className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500">{multi ? 'Done' : 'Cancel'}</button>
        </div>
      </div>
    </div>
  );
};

export const ProjectDialog: React.FC<ProjectDialogProps> = ({ images, onClose }) => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Project | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ProjectTab>('brief');
  const [newProjectName, setNewProjectName] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [pickerTarget, setPickerTarget] = useState<PickerTarget | null>(null);
  const [branchForm, setBranchForm] = useState<BranchForm>(emptyBranchForm);
  const [branchError, setBranchError] = useState<string | null>(null);
  const [conceptForm, setConceptForm] = useState({ title: '', composition: '', references: '' });
  const [conceptError, setConceptError] = useState<string | null>(null);
  const [finalChoice, setFinalChoice] = useState<string | null>(null);
  const [finalNoteDraft, setFinalNoteDraft] = useState('');
  const [finalError, setFinalError] = useState<string | null>(null);
  const [personChoices, setPersonChoices] = useState<Array<{ id: string; name: string }>>([]);
  const [referenceChoices, setReferenceChoices] = useState<Array<{ id: string; name: string }>>([]);
  const [linksError, setLinksError] = useState<string | null>(null);

  const loadProjects = async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const loaded = await getProjects();
      setProjects(loaded);
      setSelectedId(loaded[0]?.id ?? null);
      setDraft(loaded[0] ?? null);
      setFinalChoice(loaded[0]?.finalImageId ?? null);
      setFinalNoteDraft(loaded[0]?.finalNote ?? '');
      setIsDirty(false);
    } catch (error) {
      setLoadError(errorMessage(error, 'Projects could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadProjects();
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([getSavedPeople(), getReferenceGallery()]).then(([peopleResult, referenceResult]) => {
      if (cancelled) return;
      const failures: string[] = [];
      if (peopleResult.status === 'fulfilled') {
        setPersonChoices(peopleResult.value.map(person => ({ id: person.id, name: person.name || person.id })));
      } else {
        failures.push('people');
      }
      if (referenceResult.status === 'fulfilled') {
        setReferenceChoices(referenceResult.value.map(reference => ({ id: reference.id, name: reference.name || reference.id })));
      } else {
        failures.push('references');
      }
      setLinksError(failures.length ? `Saved ${failures.join(' and ')} could not be loaded.` : null);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      if (pickerTarget) {
        event.preventDefault();
        setPickerTarget(null);
        return;
      }
      if (isSaving) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, [isSaving, onClose, pickerTarget]);

  const imageById = useMemo(() => new Map(images.map(media => [media.id, media])), [images]);
  const galleryImages = useMemo(() => images.filter(media => media.mediaType !== 'video'), [images]);

  const applyChange = (updater: (project: Project) => Project, onError?: (message: string | null) => void): Project | null => {
    if (!draft) return null;
    try {
      const next = updater(draft);
      if (next !== draft) {
        setDraft(next);
        setIsDirty(true);
        setSaveError(null);
        setSaveNotice(null);
      }
      onError?.(null);
      return next;
    } catch (error) {
      onError?.(errorMessage(error, 'The change could not be applied.'));
      return null;
    }
  };

  const selectProject = (project: Project) => {
    if (project.id !== selectedId && isDirty && !window.confirm('Discard unsaved changes in this project?')) return;
    setSelectedId(project.id);
    setDraft(project);
    setIsDirty(false);
    setSaveError(null);
    setSaveNotice(null);
    setBranchError(null);
    setConceptError(null);
    setFinalError(null);
    setBranchForm(emptyBranchForm);
    setFinalChoice(project.finalImageId);
    setFinalNoteDraft(project.finalNote);
  };

  const handleCreateProject = async () => {
    if (isCreating) return;
    const name = newProjectName.trim();
    if (!name) {
      setCreateError('Enter a project name.');
      return;
    }
    setIsCreating(true);
    setCreateError(null);
    try {
      const saved = await saveProject(createProject({ name }));
      setProjects(current => [saved, ...current]);
      setSelectedId(saved.id);
      setDraft(saved);
      setIsDirty(false);
      setSaveError(null);
      setSaveNotice('Project created.');
      setNewProjectName('');
      setActiveTab('brief');
      setFinalChoice(saved.finalImageId);
      setFinalNoteDraft(saved.finalNote);
    } catch (error) {
      setCreateError(errorMessage(error, 'Project could not be created.'));
    } finally {
      setIsCreating(false);
    }
  };

  const handleSaveProject = async () => {
    if (!draft || isSaving) return;
    if (draft.branches.some(branch => !branch.label.trim())) {
      setActiveTab('attempts');
      setBranchError('Give every branch a name before saving.');
      setSaveError('Give every branch a name before saving.');
      return;
    }
    setIsSaving(true);
    setSaveError(null);
    setSaveNotice(null);
    try {
      const saved = await saveProject({ ...draft, updatedAt: Date.now() });
      setProjects(current => current.map(project => project.id === saved.id ? saved : project));
      setDraft(saved);
      setIsDirty(false);
      setSaveNotice('Project saved.');
    } catch (error) {
      setSaveError(errorMessage(error, 'Project could not be saved.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteProject = async () => {
    if (!draft || isSaving) return;
    if (!window.confirm(`Delete project "${draft.name || 'Untitled project'}"? This cannot be undone.`)) return;
    setIsSaving(true);
    setSaveError(null);
    setSaveNotice(null);
    try {
      await deleteProject(draft.id);
      const remaining = projects.filter(project => project.id !== draft.id);
      const next = remaining[0] ?? null;
      setProjects(remaining);
      setSelectedId(next?.id ?? null);
      setDraft(next);
      setIsDirty(false);
      setFinalChoice(next?.finalImageId ?? null);
      setFinalNoteDraft(next?.finalNote ?? '');
      setSaveNotice('Project deleted.');
    } catch (error) {
      setSaveError(errorMessage(error, 'Project could not be deleted.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddConcept = () => {
    if (!draft) return;
    if (!conceptForm.title.trim()) {
      setConceptError('Give the concept card a short idea.');
      return;
    }
    const next = applyChange(project => addConceptCard(project, conceptForm), setConceptError);
    if (next) setConceptForm({ title: '', composition: '', references: '' });
  };

  const handleAddBranch = () => {
    if (!draft) return;
    const next = applyChange(project => addBranch(project, {
      conceptId: branchForm.conceptId || null,
      label: branchForm.label,
      note: branchForm.note,
      sourceImageId: branchForm.sourceImageId,
      resultImageId: branchForm.resultImageId,
    }), setBranchError);
    if (next) setBranchForm(emptyBranchForm);
  };

  const handleSetFinal = () => {
    if (!draft) return;
    if (!finalChoice) {
      setFinalError('Choose an image to mark as final.');
      return;
    }
    const next = applyChange(project => setProjectFinal(project, {
      imageId: finalChoice,
      note: finalNoteDraft,
    }), setFinalError);
    if (next) {
      setFinalNoteDraft(next.finalNote);
      setFinalError(null);
    }
  };

  const handlePickerSelect = (imageId: string) => {
    if (!pickerTarget) return;
    if (pickerTarget.kind === 'final') {
      setFinalChoice(imageId);
      setFinalError(null);
      setPickerTarget(null);
      return;
    }
    if (pickerTarget.kind === 'newBranchSource') {
      setBranchForm(form => ({ ...form, sourceImageId: imageId }));
      setBranchError(null);
      setPickerTarget(null);
      return;
    }
    if (pickerTarget.kind === 'newBranchResult') {
      setBranchForm(form => ({ ...form, resultImageId: imageId }));
      setBranchError(null);
      setPickerTarget(null);
      return;
    }
    if (pickerTarget.kind === 'editBranchSource') {
      applyChange(project => updateBranch(project, pickerTarget.branchId, { sourceImageId: imageId }), setBranchError);
      setPickerTarget(null);
      return;
    }
    if (pickerTarget.kind === 'editBranchResult') {
      applyChange(project => updateBranch(project, pickerTarget.branchId, { resultImageId: imageId }), setBranchError);
      setPickerTarget(null);
      return;
    }
    applyChange(project => {
      const concept = project.concepts.find(card => card.id === pickerTarget.conceptId);
      if (!concept) return project;
      return concept.imageIds.includes(imageId)
        ? unlinkImageFromConcept(project, pickerTarget.conceptId, imageId)
        : linkImagesToConcept(project, pickerTarget.conceptId, [imageId]);
    }, setConceptError);
  };

  const pickerSelectedIds = useMemo(() => {
    if (!pickerTarget) return new Set<string>();
    if (pickerTarget.kind === 'concept') {
      return new Set(draft?.concepts.find(card => card.id === pickerTarget.conceptId)?.imageIds ?? []);
    }
    if (pickerTarget.kind === 'final') return new Set(finalChoice ? [finalChoice] : []);
    if (pickerTarget.kind === 'newBranchSource') return new Set(branchForm.sourceImageId ? [branchForm.sourceImageId] : []);
    if (pickerTarget.kind === 'newBranchResult') return new Set(branchForm.resultImageId ? [branchForm.resultImageId] : []);
    const branch = draft?.branches.find(item => item.id === pickerTarget.branchId);
    if (pickerTarget.kind === 'editBranchSource') return new Set(branch?.sourceImageId ? [branch.sourceImageId] : []);
    return new Set(branch?.resultImageId ? [branch.resultImageId] : []);
  }, [branchForm.resultImageId, branchForm.sourceImageId, draft, finalChoice, pickerTarget]);

  const conceptChoices = useMemo(() => {
    const choices = new Map<string, string>();
    for (const choice of personChoices) choices.set(choice.id, choice.name);
    for (const link of draft?.brief.linkedPeople ?? []) if (!choices.has(link.id)) choices.set(link.id, link.name);
    return Array.from(choices, ([id, name]) => ({ id, name }));
  }, [draft?.brief.linkedPeople, personChoices]);

  const referenceLinkChoices = useMemo(() => {
    const choices = new Map<string, string>();
    for (const choice of referenceChoices) choices.set(choice.id, choice.name);
    for (const link of draft?.brief.linkedReferences ?? []) if (!choices.has(link.id)) choices.set(link.id, link.name);
    return Array.from(choices, ([id, name]) => ({ id, name }));
  }, [draft?.brief.linkedReferences, referenceChoices]);

  const finalCandidates = useMemo(() => {
    if (!draft) return [] as string[];
    const ids = new Set(getProjectImageIds(draft));
    for (const entry of draft.finalHistory) ids.add(entry.imageId);
    if (draft.finalImageId) ids.add(draft.finalImageId);
    return Array.from(ids);
  }, [draft]);

  const tabs: Array<{ id: ProjectTab; label: string; icon: React.ReactNode }> = [
    { id: 'brief', label: 'Brief', icon: <Layers className="h-3.5 w-3.5" /> },
    { id: 'concepts', label: 'Concepts', icon: <FolderKanban className="h-3.5 w-3.5" /> },
    { id: 'attempts', label: 'Attempts', icon: <GitBranch className="h-3.5 w-3.5" /> },
    { id: 'final', label: 'Final', icon: <Check className="h-3.5 w-3.5" /> },
  ];

  const currentFinal = draft?.finalImageId ? imageById.get(draft.finalImageId) : undefined;

  return (
    <div
      className="fixed inset-0 z-[330] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-5"
      onMouseDown={event => { if (event.target === event.currentTarget && !isSaving) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="projects-dialog-title"
        className="relative flex h-[min(92vh,860px)] w-full max-w-6xl overflow-hidden rounded-3xl border border-white/10 bg-[#0f141c] text-white shadow-[0_32px_100px_rgba(0,0,0,0.7)]"
      >
        <aside className="flex w-64 shrink-0 flex-col border-r border-white/[0.07] bg-[#121821]">
          <div className="flex items-center gap-2 border-b border-white/[0.07] px-4 py-4">
            <span className="grid h-9 w-9 place-items-center rounded-xl border border-violet-400/25 bg-violet-500/15 text-violet-300"><FolderKanban className="h-4 w-4" /></span>
            <div className="min-w-0">
              <h2 id="projects-dialog-title" className="text-sm font-semibold text-white">Projects</h2>
              <p className="text-[11px] text-gray-500">Episode workspace</p>
            </div>
          </div>
          <div className="space-y-2 border-b border-white/[0.07] p-3">
            <div className="flex gap-1.5">
              <input
                value={newProjectName}
                onChange={event => { setNewProjectName(event.target.value); setCreateError(null); }}
                onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void handleCreateProject(); } }}
                placeholder="New project name"
                aria-label="New project name"
                disabled={isCreating}
                className="h-9 min-w-0 flex-1 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-white outline-none placeholder:text-gray-600 focus:border-violet-400/60 disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => void handleCreateProject()}
                disabled={isCreating}
                aria-label="Create project"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-violet-600 text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isCreating ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" /> : <Plus className="h-4 w-4" />}
              </button>
            </div>
            {createError && <p role="alert" className="text-[11px] text-red-300">{createError}</p>}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2 custom-scrollbar">
            {isLoading ? (
              <div role="status" className="flex items-center gap-2 px-2 py-4 text-xs text-gray-400"><Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />Loading projects…</div>
            ) : loadError ? (
              <div role="alert" className="space-y-2 px-2 py-3 text-xs text-red-300">
                <p>{loadError}</p>
                <button type="button" onClick={() => void loadProjects()} className="rounded-lg border border-white/10 px-2 py-1 text-gray-200 hover:bg-white/5">Retry</button>
              </div>
            ) : projects.length === 0 ? (
              <p className="px-2 py-4 text-xs leading-relaxed text-gray-500">No projects yet. Create one for your episode brief, concepts, attempts and final choice.</p>
            ) : (
              <ul className="space-y-1">
                {projects.map(project => (
                  <li key={project.id}>
                    <button
                      type="button"
                      onClick={() => selectProject(project)}
                      aria-current={project.id === selectedId ? 'true' : undefined}
                      className={`w-full rounded-xl px-3 py-2 text-left transition-colors ${project.id === selectedId ? 'bg-violet-500/20 text-white' : 'text-gray-300 hover:bg-white/[0.05] hover:text-white'}`}
                    >
                      <p className="truncate text-xs font-semibold">{project.name || 'Untitled project'}</p>
                      <p className="mt-0.5 truncate text-[10px] text-gray-500">{project.concepts.length} concepts · {project.branches.length} branches</p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="border-t border-white/[0.07] p-3 text-[10px] leading-relaxed text-gray-600">
            Projects store briefs, links and decisions. Creating or linking never starts a generation.
          </div>
        </aside>

        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] px-4 py-3 sm:px-5">
            {draft ? (
              <>
                <input
                  value={draft.name}
                  onChange={event => applyChange(project => updateProjectName(project, event.target.value))}
                  aria-label="Project name"
                  placeholder="Project name"
                  className="h-9 min-w-[160px] flex-1 rounded-lg border border-white/10 bg-black/20 px-3 text-sm font-semibold text-white outline-none focus:border-violet-400/60"
                />
                <div className="flex items-center gap-1.5">
                  {isDirty && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">Unsaved</span>}
                  <button
                    type="button"
                    onClick={() => void handleDeleteProject()}
                    disabled={isSaving}
                    aria-label="Delete project"
                    className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 text-gray-400 hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-300 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveProject()}
                    disabled={!isDirty || isSaving}
                    className="flex h-9 items-center gap-1.5 rounded-lg bg-violet-600 px-3 text-xs font-semibold text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isSaving ? <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    {isSaving ? 'Saving…' : 'Save project'}
                  </button>
                </div>
              </>
            ) : (
              <p className="flex-1 text-sm font-semibold text-gray-300">Projects</p>
            )}
            <button type="button" onClick={onClose} disabled={isSaving} aria-label="Close projects dialog" className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 text-gray-400 hover:bg-white/5 hover:text-white disabled:opacity-50"><X className="h-4 w-4" /></button>
          </div>

          {saveError && <div role="alert" className="flex items-start gap-2 border-b border-red-400/20 bg-[#25151d] px-4 py-2 text-xs text-red-200 sm:px-5"><AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>{saveError}</span></div>}
          {saveNotice && <div role="status" className="border-b border-emerald-400/20 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-200 sm:px-5">{saveNotice}</div>}

          {!draft ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-sm text-gray-500">
              {isLoading ? <Loader2 className="h-5 w-5 motion-safe:animate-spin" /> : <FolderKanban className="h-8 w-8 opacity-40" />}
              <p>{isLoading ? 'Loading your projects…' : 'Create a project on the left to get started.'}</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-1 border-b border-white/[0.07] px-4 pt-2 sm:px-5">
                {tabs.map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    aria-pressed={activeTab === tab.id}
                    className={`flex items-center gap-1.5 rounded-t-lg border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${activeTab === tab.id ? 'border-violet-400 text-white' : 'border-transparent text-gray-500 hover:text-gray-300'}`}
                  >
                    {tab.icon}{tab.label}
                  </button>
                ))}
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-4 custom-scrollbar sm:p-5">
                {activeTab === 'brief' && (
                  <div className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="space-y-1 text-xs text-gray-400">
                        <span>Episode topic</span>
                        <textarea
                          value={draft.brief.topic}
                          onChange={event => applyChange(project => updateProjectBrief(project, { topic: event.target.value }))}
                          rows={3}
                          placeholder="e.g. 24 hours in an abandoned hotel"
                          className="w-full resize-y rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-400/60"
                        />
                      </label>
                      <label className="space-y-1 text-xs text-gray-400">
                        <span>Target emotion</span>
                        <textarea
                          value={draft.brief.emotion}
                          onChange={event => applyChange(project => updateProjectBrief(project, { emotion: event.target.value }))}
                          rows={3}
                          placeholder="e.g. tense curiosity, quiet unease"
                          className="w-full resize-y rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-400/60"
                        />
                      </label>
                    </div>
                    <label className="block space-y-1 text-xs text-gray-400">
                      <span>Details to preserve</span>
                      <textarea
                        value={draft.brief.details}
                        onChange={event => applyChange(project => updateProjectBrief(project, { details: event.target.value }))}
                        rows={5}
                        placeholder="Visual details, wardrobe, location rules and promises that must stay consistent."
                        className="w-full resize-y rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-400/60"
                      />
                    </label>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="rounded-2xl border border-white/10 bg-black/15 p-3">
                        <p className="flex items-center gap-1.5 text-xs font-semibold text-gray-200"><Users className="h-3.5 w-3.5 text-violet-300" />Linked people</p>
                        <p className="mt-1 text-[11px] text-gray-500">Use saved People entries without duplicating photos.</p>
                        {conceptChoices.length === 0 ? <p className="mt-2 text-xs text-gray-600">No saved people yet.</p> : (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {conceptChoices.map(choice => {
                              const linked = draft.brief.linkedPeople.some(link => link.id === choice.id);
                              return (
                                <button key={choice.id} type="button" onClick={() => applyChange(project => toggleProjectBriefLink(project, 'linkedPeople', choice))} aria-pressed={linked} className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] ${linked ? 'border-violet-400/60 bg-violet-500/20 text-violet-100' : 'border-white/10 bg-black/20 text-gray-400 hover:text-white'}`}>
                                  {linked && <Check className="h-3 w-3" />}{choice.name}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                      <div className="rounded-2xl border border-white/10 bg-black/15 p-3">
                        <p className="flex items-center gap-1.5 text-xs font-semibold text-gray-200"><Link2 className="h-3.5 w-3.5 text-violet-300" />Linked references</p>
                        <p className="mt-1 text-[11px] text-gray-500">Link saved reference images as project context.</p>
                        {referenceLinkChoices.length === 0 ? <p className="mt-2 text-xs text-gray-600">No saved references yet.</p> : (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {referenceLinkChoices.map(choice => {
                              const linked = draft.brief.linkedReferences.some(link => link.id === choice.id);
                              return (
                                <button key={choice.id} type="button" onClick={() => applyChange(project => toggleProjectBriefLink(project, 'linkedReferences', choice))} aria-pressed={linked} className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] ${linked ? 'border-violet-400/60 bg-violet-500/20 text-violet-100' : 'border-white/10 bg-black/20 text-gray-400 hover:text-white'}`}>
                                  {linked && <Check className="h-3 w-3" />}{choice.name}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                    {linksError && <p role="status" className="text-[11px] text-amber-300">{linksError}</p>}
                  </div>
                )}

                {activeTab === 'concepts' && (
                  <div className="space-y-4">
                    <div className="rounded-2xl border border-white/10 bg-black/15 p-3">
                      <p className="text-xs font-semibold text-gray-200">Add concept card</p>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <input
                          value={conceptForm.title}
                          onChange={event => { setConceptForm(form => ({ ...form, title: event.target.value })); setConceptError(null); }}
                          placeholder="Short idea"
                          aria-label="Concept short idea"
                          className="h-9 rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-400/60"
                        />
                        <input
                          value={conceptForm.composition}
                          onChange={event => setConceptForm(form => ({ ...form, composition: event.target.value }))}
                          placeholder="Composition"
                          aria-label="Concept composition"
                          className="h-9 rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-400/60"
                        />
                        <input
                          value={conceptForm.references}
                          onChange={event => setConceptForm(form => ({ ...form, references: event.target.value }))}
                          placeholder="References"
                          aria-label="Concept references"
                          className="h-9 rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-400/60 sm:col-span-2"
                        />
                      </div>
                      {conceptError && <p role="alert" className="mt-2 text-xs text-red-300">{conceptError}</p>}
                      <button type="button" onClick={handleAddConcept} className="mt-2 flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"><Plus className="h-3.5 w-3.5" />Add concept card</button>
                    </div>

                    {draft.concepts.length === 0 ? (
                      <p className="rounded-2xl border border-dashed border-white/10 p-8 text-center text-sm text-gray-500">No concept cards yet. Add the first manual idea above.</p>
                    ) : (
                      <div className="space-y-3">
                        {draft.concepts.map((concept, index) => (
                          <article key={concept.id} className="rounded-2xl border border-white/10 bg-black/15 p-3">
                            <div className="flex items-start gap-2">
                              <span className="mt-1 grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-violet-500/15 text-[11px] font-semibold text-violet-300">{index + 1}</span>
                              <div className="min-w-0 flex-1 space-y-2">
                                <input
                                  value={concept.title}
                                  onChange={event => applyChange(project => updateConceptCard(project, concept.id, { title: event.target.value }))}
                                  aria-label="Concept short idea"
                                  placeholder="Short idea"
                                  className="h-9 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-sm font-semibold text-white outline-none focus:border-violet-400/60"
                                />
                                <input
                                  value={concept.composition}
                                  onChange={event => applyChange(project => updateConceptCard(project, concept.id, { composition: event.target.value }))}
                                  aria-label="Concept composition"
                                  placeholder="Composition"
                                  className="h-9 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-xs text-gray-200 outline-none placeholder:text-gray-600 focus:border-violet-400/60"
                                />
                                <input
                                  value={concept.references}
                                  onChange={event => applyChange(project => updateConceptCard(project, concept.id, { references: event.target.value }))}
                                  aria-label="Concept references"
                                  placeholder="References"
                                  className="h-9 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-xs text-gray-200 outline-none placeholder:text-gray-600 focus:border-violet-400/60"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => applyChange(project => removeConceptCard(project, concept.id), setConceptError)}
                                aria-label={`Remove concept card ${index + 1}`}
                                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/10 text-gray-500 hover:border-red-400/40 hover:text-red-300"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
                              <button
                                type="button"
                                onClick={() => setPickerTarget({ kind: 'concept', conceptId: concept.id })}
                                className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/20 px-2.5 py-1.5 text-[11px] text-gray-300 hover:border-violet-400/40 hover:text-white"
                              >
                                <ImageIcon className="h-3.5 w-3.5" />Link gallery images
                              </button>
                              {concept.imageIds.length === 0 ? <span className="text-[11px] text-gray-600">No linked attempts yet.</span> : concept.imageIds.map(imageId => {
                                const media = imageById.get(imageId);
                                return (
                                  <div key={imageId} className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/20 p-1 pr-1.5">
                                    <MediaThumb media={media} size="h-8 w-8" />
                                    <span className="max-w-[140px] truncate text-[10px] text-gray-400">{mediaTitle(media, imageId)}</span>
                                    <button
                                      type="button"
                                      onClick={() => applyChange(project => unlinkImageFromConcept(project, concept.id, imageId))}
                                      aria-label="Unlink image from concept"
                                      className="grid h-5 w-5 place-items-center rounded text-gray-500 hover:bg-red-500/15 hover:text-red-300"
                                    >
                                      <Unlink className="h-3 w-3" />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'attempts' && (
                  <div className="space-y-4">
                    <div className="rounded-2xl border border-white/10 bg-black/15 p-3">
                      <p className="text-xs font-semibold text-gray-200">New named branch</p>
                      <p className="mt-1 text-[11px] text-gray-500">A branch links an existing source image to a separate result image. Previous images are never overwritten.</p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        <input
                          value={branchForm.label}
                          onChange={event => { setBranchForm(form => ({ ...form, label: event.target.value })); setBranchError(null); }}
                          placeholder="Branch name (e.g. Darker corridor)"
                          aria-label="Branch name"
                          className="h-9 rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-400/60"
                        />
                        <select
                          value={branchForm.conceptId}
                          onChange={event => setBranchForm(form => ({ ...form, conceptId: event.target.value }))}
                          aria-label="Branch concept card"
                          className="h-9 rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-gray-200 outline-none focus:border-violet-400/60"
                        >
                          <option value="">No concept card</option>
                          {draft.concepts.map(concept => <option key={concept.id} value={concept.id}>{concept.title || 'Untitled concept'}</option>)}
                        </select>
                        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/20 p-1.5">
                          <MediaThumb media={branchForm.sourceImageId ? imageById.get(branchForm.sourceImageId) : undefined} size="h-10 w-10" />
                          <div className="min-w-0 flex-1">
                            <p className="text-[10px] uppercase tracking-wide text-gray-500">Source image</p>
                            <p className="truncate text-[11px] text-gray-300">{branchForm.sourceImageId ? mediaTitle(imageById.get(branchForm.sourceImageId), branchForm.sourceImageId) : 'None chosen'}</p>
                          </div>
                          <button type="button" onClick={() => setPickerTarget({ kind: 'newBranchSource' })} className="rounded-lg border border-white/10 px-2 py-1 text-[10px] text-gray-300 hover:border-violet-400/40 hover:text-white">Choose</button>
                        </div>
                        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/20 p-1.5">
                          <MediaThumb media={branchForm.resultImageId ? imageById.get(branchForm.resultImageId) : undefined} size="h-10 w-10" />
                          <div className="min-w-0 flex-1">
                            <p className="text-[10px] uppercase tracking-wide text-gray-500">Result image</p>
                            <p className="truncate text-[11px] text-gray-300">{branchForm.resultImageId ? mediaTitle(imageById.get(branchForm.resultImageId), branchForm.resultImageId) : 'None chosen'}</p>
                          </div>
                          <button type="button" onClick={() => setPickerTarget({ kind: 'newBranchResult' })} className="rounded-lg border border-white/10 px-2 py-1 text-[10px] text-gray-300 hover:border-violet-400/40 hover:text-white">Choose</button>
                        </div>
                        <textarea
                          value={branchForm.note}
                          onChange={event => setBranchForm(form => ({ ...form, note: event.target.value }))}
                          rows={2}
                          placeholder="Decision note (e.g. Corridor works, face stayed too small)"
                          aria-label="Branch decision note"
                          className="resize-y rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-gray-200 outline-none placeholder:text-gray-600 focus:border-violet-400/60 sm:col-span-2"
                        />
                      </div>
                      {branchError && <p role="alert" className="mt-2 text-xs text-red-300">{branchError}</p>}
                      <button type="button" onClick={handleAddBranch} className="mt-2 flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"><Plus className="h-3.5 w-3.5" />Add branch</button>
                    </div>

                    {draft.branches.length === 0 ? (
                      <p className="rounded-2xl border border-dashed border-white/10 p-8 text-center text-sm text-gray-500">No branches yet. Add a named branch between two existing gallery images.</p>
                    ) : (
                      <div className="space-y-3">
                        {draft.branches.map(branch => {
                          const source = imageById.get(branch.sourceImageId);
                          const result = imageById.get(branch.resultImageId);
                          return (
                            <article key={branch.id} className="rounded-2xl border border-white/10 bg-black/15 p-3">
                              <div className="flex flex-wrap items-start gap-2">
                                <input
                                  value={branch.label}
                                  onChange={event => applyChange(project => updateBranch(project, branch.id, { label: event.target.value }), setBranchError)}
                                  aria-label="Branch name"
                                  placeholder="Branch name"
                                  className="h-9 min-w-[180px] flex-1 rounded-xl border border-white/10 bg-black/20 px-3 text-sm font-semibold text-white outline-none focus:border-violet-400/60"
                                />
                                <select
                                  value={branch.conceptId || ''}
                                  onChange={event => applyChange(project => updateBranch(project, branch.id, { conceptId: event.target.value || null }), setBranchError)}
                                  aria-label="Branch concept card"
                                  className="h-9 rounded-xl border border-white/10 bg-black/20 px-2 text-xs text-gray-300 outline-none focus:border-violet-400/60"
                                >
                                  <option value="">No concept card</option>
                                  {draft.concepts.map(concept => <option key={concept.id} value={concept.id}>{concept.title || 'Untitled concept'}</option>)}
                                </select>
                                <button
                                  type="button"
                                  onClick={() => applyChange(project => removeBranch(project, branch.id), setBranchError)}
                                  aria-label={`Remove branch ${branch.label || ''}`}
                                  className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 text-gray-500 hover:border-red-400/40 hover:text-red-300"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              <div className="mt-3 grid items-center gap-2 sm:grid-cols-[1fr_auto_1fr]">
                                <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/20 p-2">
                                  <MediaThumb media={source} size="h-14 w-14" />
                                  <div className="min-w-0 flex-1">
                                    <p className="text-[10px] uppercase tracking-wide text-gray-500">Source</p>
                                    <p className="truncate text-[11px] text-gray-300">{mediaTitle(source, branch.sourceImageId)}</p>
                                  </div>
                                  <button type="button" onClick={() => setPickerTarget({ kind: 'editBranchSource', branchId: branch.id })} aria-label="Change branch source image" className="rounded-lg border border-white/10 px-2 py-1 text-[10px] text-gray-400 hover:border-violet-400/40 hover:text-white">Change</button>
                                </div>
                                <GitBranch className="mx-auto hidden h-4 w-4 rotate-90 text-violet-300 sm:block sm:rotate-0" />
                                <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/20 p-2">
                                  <MediaThumb media={result} size="h-14 w-14" />
                                  <div className="min-w-0 flex-1">
                                    <p className="text-[10px] uppercase tracking-wide text-gray-500">Result</p>
                                    <p className="truncate text-[11px] text-gray-300">{mediaTitle(result, branch.resultImageId)}</p>
                                  </div>
                                  <button type="button" onClick={() => setPickerTarget({ kind: 'editBranchResult', branchId: branch.id })} aria-label="Change branch result image" className="rounded-lg border border-white/10 px-2 py-1 text-[10px] text-gray-400 hover:border-violet-400/40 hover:text-white">Change</button>
                                </div>
                              </div>
                              <textarea
                                value={branch.note}
                                onChange={event => applyChange(project => updateBranch(project, branch.id, { note: event.target.value }), setBranchError)}
                                rows={2}
                                placeholder="Decision note for this branch"
                                aria-label="Branch decision note"
                                className="mt-2 w-full resize-y rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-gray-200 outline-none placeholder:text-gray-600 focus:border-violet-400/60"
                              />
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'final' && (
                  <div className="space-y-4">
                    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                      <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/5 p-4">
                        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-emerald-300"><Check className="h-3.5 w-3.5" />Current final</p>
                        {draft.finalImageId ? (
                          <div className="mt-3 flex gap-3">
                            <MediaThumb media={currentFinal} size="h-28 w-28" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-white">{mediaTitle(currentFinal, draft.finalImageId)}</p>
                              <p className="mt-1 text-[11px] text-gray-500">Chosen {formatDate(draft.finalDecidedAt)}</p>
                              {draft.finalNote && <p className="mt-2 whitespace-pre-wrap text-xs text-gray-300">{draft.finalNote}</p>}
                            </div>
                          </div>
                        ) : (
                          <p className="mt-3 text-sm text-gray-400">No final image chosen yet. Compare the attempts and mark one as final.</p>
                        )}
                      </div>
                      <div className="rounded-2xl border border-white/10 bg-black/15 p-4">
                        <p className="text-xs font-semibold text-gray-200">Choose final image</p>
                        <p className="mt-1 text-[11px] text-gray-500">Final decisions are kept in history when the choice changes.</p>
                        <div className="mt-3 flex items-center gap-2">
                          <MediaThumb media={finalChoice ? imageById.get(finalChoice) : undefined} size="h-12 w-12" />
                          <p className="min-w-0 flex-1 truncate text-xs text-gray-300">{finalChoice ? mediaTitle(imageById.get(finalChoice), finalChoice) : 'No image selected'}</p>
                          <button type="button" onClick={() => setPickerTarget({ kind: 'final' })} className="rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-gray-300 hover:border-violet-400/40 hover:text-white">Choose from gallery</button>
                        </div>
                        <textarea
                          value={finalNoteDraft}
                          onChange={event => { setFinalNoteDraft(event.target.value); setFinalError(null); }}
                          rows={3}
                          placeholder="Why this image is the final choice"
                          aria-label="Final decision note"
                          className="mt-2 w-full resize-y rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-gray-200 outline-none placeholder:text-gray-600 focus:border-violet-400/60"
                        />
                        {finalError && <p role="alert" className="mt-2 text-xs text-red-300">{finalError}</p>}
                        <button type="button" onClick={handleSetFinal} className="mt-2 flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"><Check className="h-3.5 w-3.5" />Mark as final</button>
                      </div>
                    </div>

                    <div>
                      <p className="mb-2 text-xs font-semibold text-gray-200">Linked alternatives</p>
                      {finalCandidates.length === 0 ? (
                        <p className="rounded-2xl border border-dashed border-white/10 p-6 text-center text-sm text-gray-500">Link gallery images to concept cards or branches to compare alternatives here.</p>
                      ) : (
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                          {finalCandidates.map(imageId => {
                            const media = imageById.get(imageId);
                            const isChoice = finalChoice === imageId;
                            const isFinal = draft.finalImageId === imageId;
                            return (
                              <button
                                key={imageId}
                                type="button"
                                onClick={() => { setFinalChoice(imageId); setFinalError(null); }}
                                aria-pressed={isChoice}
                                className={`overflow-hidden rounded-xl border text-left transition-colors ${isChoice ? 'border-emerald-400 bg-emerald-500/10' : 'border-white/10 bg-black/20 hover:border-violet-400/50'}`}
                              >
                                <div className="relative aspect-square w-full overflow-hidden bg-black/30">
                                  <MediaThumb media={media} size="h-full w-full" />
                                  {isFinal && <span className="absolute left-2 top-2 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">Final</span>}
                                  {isChoice && <span className="absolute right-2 top-2 grid h-5 w-5 place-items-center rounded-full bg-emerald-500 text-white"><Check className="h-3 w-3" /></span>}
                                </div>
                                <p className="line-clamp-2 px-2 py-1.5 text-[11px] text-gray-300">{mediaTitle(media, imageId)}</p>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div>
                      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-gray-200"><History className="h-3.5 w-3.5 text-violet-300" />Final history</p>
                      {draft.finalHistory.length === 0 ? (
                        <p className="rounded-2xl border border-dashed border-white/10 p-5 text-center text-xs text-gray-500">No final decisions recorded yet.</p>
                      ) : (
                        <ol className="space-y-2">
                          {draft.finalHistory.slice().reverse().map(entry => {
                            const media = imageById.get(entry.imageId);
                            const isCurrent = entry.imageId === draft.finalImageId && entry.note === draft.finalNote;
                            return (
                              <li key={entry.id} className={`flex items-center gap-3 rounded-xl border p-2 ${isCurrent ? 'border-emerald-400/30 bg-emerald-500/5' : 'border-white/10 bg-black/15'}`}>
                                <MediaThumb media={media} size="h-12 w-12" />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <p className="truncate text-xs font-medium text-gray-200">{mediaTitle(media, entry.imageId)}</p>
                                    {isCurrent && <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300">Current</span>}
                                  </div>
                                  <p className="mt-0.5 text-[10px] text-gray-500">{formatDate(entry.decidedAt)}</p>
                                  {entry.note && <p className="mt-1 whitespace-pre-wrap text-[11px] text-gray-400">{entry.note}</p>}
                                </div>
                              </li>
                            );
                          })}
                        </ol>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </section>

        {pickerTarget && (
          <GalleryImagePicker
            images={galleryImages}
            selectedIds={pickerSelectedIds}
            multi={pickerTarget.kind === 'concept'}
            onSelect={handlePickerSelect}
            onClose={() => setPickerTarget(null)}
          />
        )}
      </div>
    </div>
  );
};
