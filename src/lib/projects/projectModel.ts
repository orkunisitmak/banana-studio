import type {
  Project, ProjectBranch, ProjectBrief, ProjectConcept, ProjectFinalEntry, ProjectLink,
} from '../../types';

let idCounter = 0;

export const createProjectId = (prefix: string): string => {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return `${prefix}-${cryptoApi.randomUUID()}`;
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
};

const text = (value: unknown): string => typeof value === 'string' ? value : '';

const normalizeLinks = (value: unknown): ProjectLink[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const links: ProjectLink[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const id = text((entry as ProjectLink).id).trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    links.push({ id, name: text((entry as ProjectLink).name).trim() || id });
  }
  return links;
};

const normalizeBrief = (value: unknown): ProjectBrief => {
  const brief = value && typeof value === 'object' ? value as Partial<ProjectBrief> : {};
  return {
    topic: text(brief.topic),
    emotion: text(brief.emotion),
    details: text(brief.details),
    linkedPeople: normalizeLinks(brief.linkedPeople),
    linkedReferences: normalizeLinks(brief.linkedReferences),
  };
};

const normalizeConcepts = (value: unknown): ProjectConcept[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const concepts: ProjectConcept[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const concept = entry as Partial<ProjectConcept>;
    const id = text(concept.id).trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const createdAt = Number.isFinite(concept.createdAt) ? Number(concept.createdAt) : Date.now();
    const imageIds = Array.isArray(concept.imageIds)
      ? Array.from(new Set(concept.imageIds.filter((imageId): imageId is string => typeof imageId === 'string' && imageId.trim().length > 0)))
      : [];
    concepts.push({
      id,
      title: text(concept.title),
      composition: text(concept.composition),
      references: text(concept.references),
      imageIds,
      createdAt,
      updatedAt: Number.isFinite(concept.updatedAt) ? Number(concept.updatedAt) : createdAt,
    });
  }
  return concepts;
};

const normalizeBranches = (value: unknown): ProjectBranch[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const branches: ProjectBranch[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const branch = entry as Partial<ProjectBranch>;
    const id = text(branch.id).trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const createdAt = Number.isFinite(branch.createdAt) ? Number(branch.createdAt) : Date.now();
    branches.push({
      id,
      conceptId: typeof branch.conceptId === 'string' && branch.conceptId.trim() ? branch.conceptId.trim() : null,
      label: text(branch.label),
      note: text(branch.note),
      sourceImageId: text(branch.sourceImageId),
      resultImageId: text(branch.resultImageId),
      createdAt,
      updatedAt: Number.isFinite(branch.updatedAt) ? Number(branch.updatedAt) : createdAt,
    });
  }
  return branches;
};

const normalizeFinalHistory = (value: unknown): ProjectFinalEntry[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const history: ProjectFinalEntry[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Partial<ProjectFinalEntry>;
    const imageId = text(item.imageId);
    if (!imageId) continue;
    const decidedAt = Number.isFinite(item.decidedAt) ? Number(item.decidedAt) : Date.now();
    let id = text(item.id).trim() || createProjectId('final');
    while (seen.has(id)) id = createProjectId('final');
    seen.add(id);
    history.push({
      id,
      imageId,
      note: text(item.note),
      decidedAt,
    });
  }
  return history;
};

export const normalizeProject = (value: unknown): Project => {
  const project = value && typeof value === 'object' ? value as Partial<Project> : {};
  const createdAt = Number.isFinite(project.createdAt) ? Number(project.createdAt) : Date.now();
  const finalImageId = typeof project.finalImageId === 'string' && project.finalImageId.trim()
    ? project.finalImageId.trim()
    : null;
  return {
    id: text(project.id).trim(),
    name: text(project.name),
    brief: normalizeBrief(project.brief),
    concepts: normalizeConcepts(project.concepts),
    branches: normalizeBranches(project.branches),
    finalImageId,
    finalNote: text(project.finalNote),
    finalDecidedAt: Number.isFinite(project.finalDecidedAt) ? Number(project.finalDecidedAt) : null,
    finalHistory: normalizeFinalHistory(project.finalHistory),
    createdAt,
    updatedAt: Number.isFinite(project.updatedAt) ? Number(project.updatedAt) : createdAt,
  };
};

export const createProject = (input: { name: string; brief?: Partial<ProjectBrief> }, now = Date.now()): Project => ({
  id: createProjectId('project'),
  name: input.name.trim(),
  brief: normalizeBrief(input.brief),
  concepts: [],
  branches: [],
  finalImageId: null,
  finalNote: '',
  finalDecidedAt: null,
  finalHistory: [],
  createdAt: now,
  updatedAt: now,
});

export const updateProjectName = (project: Project, name: string, now = Date.now()): Project => ({
  ...project,
  name,
  updatedAt: now,
});

export const updateProjectBrief = (project: Project, patch: Partial<ProjectBrief>, now = Date.now()): Project => ({
  ...project,
  brief: normalizeBrief({ ...project.brief, ...patch }),
  updatedAt: now,
});

export const toggleProjectBriefLink = (
  project: Project,
  kind: 'linkedPeople' | 'linkedReferences',
  link: ProjectLink,
  now = Date.now(),
): Project => {
  const name = link.name.trim() || link.id;
  const current = project.brief[kind];
  const exists = current.some(entry => entry.id === link.id);
  const next = exists
    ? current.filter(entry => entry.id !== link.id)
    : [...current, { id: link.id, name }];
  return updateProjectBrief(project, { [kind]: next }, now);
};

export const addConceptCard = (
  project: Project,
  input: { title: string; composition?: string; references?: string },
  now = Date.now(),
): Project => {
  const card: ProjectConcept = {
    id: createProjectId('concept'),
    title: input.title,
    composition: input.composition || '',
    references: input.references || '',
    imageIds: [],
    createdAt: now,
    updatedAt: now,
  };
  return { ...project, concepts: [...project.concepts, card], updatedAt: now };
};

export const updateConceptCard = (
  project: Project,
  conceptId: string,
  patch: Partial<Pick<ProjectConcept, 'title' | 'composition' | 'references'>>,
  now = Date.now(),
): Project => {
  const index = project.concepts.findIndex(concept => concept.id === conceptId);
  if (index < 0) throw new Error('Concept card not found.');
  const current = project.concepts[index];
  const next: ProjectConcept = {
    ...current,
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.composition !== undefined ? { composition: patch.composition } : {}),
    ...(patch.references !== undefined ? { references: patch.references } : {}),
    updatedAt: now,
  };
  const concepts = project.concepts.slice();
  concepts[index] = next;
  return { ...project, concepts, updatedAt: now };
};

export const removeConceptCard = (project: Project, conceptId: string, now = Date.now()): Project => {
  if (!project.concepts.some(concept => concept.id === conceptId)) throw new Error('Concept card not found.');
  return {
    ...project,
    concepts: project.concepts.filter(concept => concept.id !== conceptId),
    branches: project.branches.map(branch => branch.conceptId === conceptId
      ? { ...branch, conceptId: null, updatedAt: now }
      : branch),
    updatedAt: now,
  };
};

export const linkImagesToConcept = (
  project: Project,
  conceptId: string,
  imageIds: readonly string[],
  now = Date.now(),
): Project => {
  const index = project.concepts.findIndex(concept => concept.id === conceptId);
  if (index < 0) throw new Error('Concept card not found.');
  const current = project.concepts[index];
  const nextIds = [...current.imageIds];
  for (const imageId of imageIds) {
    if (typeof imageId === 'string' && imageId.trim() && !nextIds.includes(imageId)) nextIds.push(imageId);
  }
  if (nextIds.length === current.imageIds.length) return project;
  const concepts = project.concepts.slice();
  concepts[index] = { ...current, imageIds: nextIds, updatedAt: now };
  return { ...project, concepts, updatedAt: now };
};

export const unlinkImageFromConcept = (
  project: Project,
  conceptId: string,
  imageId: string,
  now = Date.now(),
): Project => {
  const index = project.concepts.findIndex(concept => concept.id === conceptId);
  if (index < 0) throw new Error('Concept card not found.');
  const current = project.concepts[index];
  if (!current.imageIds.includes(imageId)) return project;
  const concepts = project.concepts.slice();
  concepts[index] = {
    ...current,
    imageIds: current.imageIds.filter(id => id !== imageId),
    updatedAt: now,
  };
  return { ...project, concepts, updatedAt: now };
};

export const addBranch = (
  project: Project,
  input: {
    conceptId?: string | null;
    label: string;
    note?: string;
    sourceImageId: string;
    resultImageId: string;
  },
  now = Date.now(),
): Project => {
  const label = input.label.trim();
  const sourceImageId = input.sourceImageId.trim();
  const resultImageId = input.resultImageId.trim();
  if (!label) throw new Error('A branch needs a name.');
  if (!sourceImageId || !resultImageId) throw new Error('A branch needs a source and a result image.');
  if (sourceImageId === resultImageId) throw new Error('A branch result must be a different image from its source.');
  const conceptId = input.conceptId || null;
  if (conceptId && !project.concepts.some(concept => concept.id === conceptId)) throw new Error('Concept card not found.');
  const branch: ProjectBranch = {
    id: createProjectId('branch'),
    conceptId,
    label,
    note: input.note || '',
    sourceImageId,
    resultImageId,
    createdAt: now,
    updatedAt: now,
  };
  return { ...project, branches: [...project.branches, branch], updatedAt: now };
};

export const updateBranch = (
  project: Project,
  branchId: string,
  patch: Partial<Pick<ProjectBranch, 'conceptId' | 'label' | 'note' | 'sourceImageId' | 'resultImageId'>>,
  now = Date.now(),
): Project => {
  const index = project.branches.findIndex(branch => branch.id === branchId);
  if (index < 0) throw new Error('Branch not found.');
  const current = project.branches[index];
  const next: ProjectBranch = { ...current };
  if (patch.conceptId !== undefined) {
    const conceptId = patch.conceptId || null;
    if (conceptId && !project.concepts.some(concept => concept.id === conceptId)) throw new Error('Concept card not found.');
    next.conceptId = conceptId;
  }
  if (patch.label !== undefined) next.label = patch.label;
  if (patch.note !== undefined) next.note = patch.note;
  if (patch.sourceImageId !== undefined) {
    const sourceImageId = patch.sourceImageId.trim();
    if (!sourceImageId) throw new Error('A branch needs a source image.');
    next.sourceImageId = sourceImageId;
  }
  if (patch.resultImageId !== undefined) {
    const resultImageId = patch.resultImageId.trim();
    if (!resultImageId) throw new Error('A branch needs a result image.');
    next.resultImageId = resultImageId;
  }
  if (next.sourceImageId === next.resultImageId) throw new Error('A branch result must be a different image from its source.');
  next.updatedAt = now;
  const branches = project.branches.slice();
  branches[index] = next;
  return { ...project, branches, updatedAt: now };
};

export const removeBranch = (project: Project, branchId: string, now = Date.now()): Project => {
  if (!project.branches.some(branch => branch.id === branchId)) throw new Error('Branch not found.');
  return {
    ...project,
    branches: project.branches.filter(branch => branch.id !== branchId),
    updatedAt: now,
  };
};

export const setProjectFinal = (
  project: Project,
  input: { imageId: string; note?: string },
  now = Date.now(),
): Project => {
  const imageId = input.imageId.trim();
  if (!imageId) throw new Error('Choose an image to mark as final.');
  const note = input.note ?? '';
  if (project.finalImageId === imageId && project.finalNote === note) return project;
  const entry: ProjectFinalEntry = {
    id: createProjectId('final'),
    imageId,
    note,
    decidedAt: now,
  };
  return {
    ...project,
    finalImageId: imageId,
    finalNote: note,
    finalDecidedAt: now,
    finalHistory: [...project.finalHistory, entry],
    updatedAt: now,
  };
};

export const getProjectImageIds = (project: Project): string[] => {
  const ids = new Set<string>();
  for (const concept of project.concepts) for (const imageId of concept.imageIds) ids.add(imageId);
  for (const branch of project.branches) {
    if (branch.sourceImageId) ids.add(branch.sourceImageId);
    if (branch.resultImageId) ids.add(branch.resultImageId);
  }
  if (project.finalImageId) ids.add(project.finalImageId);
  return Array.from(ids);
};
