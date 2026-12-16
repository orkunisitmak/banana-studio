import { getImageModelLabel, getVideoModelLabel, type Folder, type GeneratedMedia } from '../types';
import { normalizeSearch } from '../lib/normalizeSearch';
import { cleanPersonName, getPersonId } from '../lib/references/personReferences';
import { getHappyWanLabel, HAPPY_WAN_MODEL, resolveHappyWanTier } from '../lib/video/happyWan';

export type SearchPeople = Record<string, string[]>;
export type SearchFilters = {
  type: 'all' | 'folder' | 'image' | 'video';
  person: string;
  model: string;
  folder: string;
  favorites: boolean;
  days: number;
  status: 'all' | 'completed' | 'running' | 'failed';
};
export const EMPTY_SEARCH_FILTERS: SearchFilters = { type: 'all', person: '', model: '', folder: '', favorites: false, days: 0, status: 'all' };
export { normalizeSearch };
const timestamp = (value: number | string): number => {
  const time = Number(value);
  return Number.isFinite(time) ? time : typeof value === 'string' ? Date.parse(value) || 0 : 0;
};

// Person numbers are local to a generation, not identities across the library.
// Only explicit names on attached, assigned references become person facets.
const indexPeople = (media: GeneratedMedia, saved?: string[]) => {
  const names = new Map<string, string>();
  const add = (name: string) => {
    const label = cleanPersonName(name);
    const key = normalizeSearch(label);
    if (key && !names.has(key)) names.set(key, label);
  };
  for (const ref of media.referenceImages || []) {
    if (ref.personName && getPersonId(ref) != null && !ref.isDraftImage && !ref.isVideoContext) add(ref.personName);
  }
  if (!names.size && Array.isArray(saved)) for (const name of saved) add(name);
  return names;
};

export const getSearchPeople = (media: GeneratedMedia): string[] => [...indexPeople(media).values()];

export type GallerySearchEntry = {
  key: string;
  type: 'folder' | 'image' | 'video';
  id: string;
  title: string;
  path: string;
  ancestors: Set<string>;
  createdAt: number;
  model: string;
  modelLabel: string;
  people: string[];
  personKeys: string[];
  status: 'completed' | 'running' | 'failed';
  favorite: boolean;
  media?: GeneratedMedia;
  text: string;
  titleText: string;
};

export const buildGallerySearchIndex = (folders: Folder[], media: GeneratedMedia[], people: SearchPeople = {}): GallerySearchEntry[] => {
  // Gallery selection resolves the first row with a given ID.
  const byId = new Map<string, Folder>();
  for (const folder of folders) {
    if (folder.id && !byId.has(folder.id)) byId.set(folder.id, folder);
  }
  const index: GallerySearchEntry[] = [];
  const locations = new Map<string, GallerySearchEntry>();
  const root = { path: 'Gallery', text: normalizeSearch('Gallery'), ancestors: new Set<string>() };
  for (const folder of byId.values()) {
    const names: string[] = [], ancestors = new Set<string>();
    let current: Folder | undefined = folder;
    while (current && !ancestors.has(current.id)) {
      ancestors.add(current.id);
      names.push(current.name);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    const path = names.reverse().join(' / ');
    const entry: GallerySearchEntry = {
      key: `folder:${folder.id}`, type: 'folder', id: folder.id, title: folder.name, path, ancestors,
      createdAt: timestamp(folder.createdAt), model: '', modelLabel: '', people: [], personKeys: [], status: 'completed', favorite: false,
      titleText: normalizeSearch(folder.name), text: normalizeSearch(path),
    };
    locations.set(folder.id, entry);
    index.push(entry);
  }
  const seen = new Set<string>();
  for (const item of media) {
    // Images and videos share a generation ID namespace in the viewer.
    if (!item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    const type = item.mediaType === 'video' ? 'video' : 'image';
    const key = `${type}:${item.id}`;
    const model = (type === 'video' ? item.videoModel : item.imageModel) || '';
    const modelLabel = type === 'video'
      ? model === HAPPY_WAN_MODEL
        ? getHappyWanLabel(resolveHappyWanTier(item.happyWanOptions, item.falEndpoint))
        : model ? getVideoModelLabel(model) : ''
      : model ? getImageModelLabel(model) : '';
    const location = item.folderId ? locations.get(item.folderId) ?? root : root;
    const names = indexPeople(item, people[item.id]);
    const personKeys = [...names.keys()];
    const prompt = item.originalPrompt?.trim() || item.prompt || '';
    const title = prompt.replace(/\s+/g, ' ').trim() || (type === 'video' ? 'Untitled video' : 'Untitled image');
    const titleText = normalizeSearch(title);
    const fields = [titleText];
    if (item.prompt && item.prompt !== prompt) fields.push(normalizeSearch(item.prompt));
    if (typeof item.imageGenerationPrompt === 'string' && item.imageGenerationPrompt) fields.push(normalizeSearch(item.imageGenerationPrompt));
    if (item.providerExpandedPrompt) fields.push(normalizeSearch(item.providerExpandedPrompt));
    if (model) fields.push(normalizeSearch(`${model} ${modelLabel}`));
    fields.push(location.text, ...personKeys);
    index.push({
      key, type, id: item.id, title, path: location.path, ancestors: location.ancestors, createdAt: timestamp(item.createdAt), model, modelLabel,
      people: [...names.values()], personKeys, status: item.error || item.status === 'failed' ? 'failed' : item.isLoading || ['pending', 'processing'].includes(item.status || '') ? 'running' : 'completed',
      favorite: !!item.isFavorite, media: item, titleText, text: fields.join(' '),
    });
  }
  return index;
};

const queryWords = (query: string): string[] => {
  const normalized = query && normalizeSearch(query);
  return normalized ? normalized.split(' ') : [];
};

const scoreWords = (text: string, words: string[], title: string): number => {
  let score = 0;
  for (const word of words) {
    if (title === word) score += 100;
    else if (title.startsWith(word)) score += 70;
    else if (title.includes(word)) score += 40;
    else if (text.includes(word)) score += 15;
    else return -1;
  }
  return score;
};

export const searchMatchScore = (text: string, query: string, title = text): number => scoreWords(text, queryWords(query), title);

const compareEntries = (a: GallerySearchEntry, b: GallerySearchEntry) =>
  Number(b.type === 'folder') - Number(a.type === 'folder') || b.createdAt - a.createdAt || a.key.localeCompare(b.key);

export const searchGallery = (index: GallerySearchEntry[], query: string, filters: SearchFilters, now = Date.now()): GallerySearchEntry[] => {
  const words = queryWords(query);
  const person = filters.person && normalizeSearch(filters.person);
  const cutoff = now - filters.days * 86400_000;
  const mediaFilters = !!(person || filters.model || filters.favorites || filters.days || filters.status !== 'all');
  const matchesFilters = (entry: GallerySearchEntry) => {
    if (filters.type !== 'all' && entry.type !== filters.type) return false;
    // Media-specific filters apply to generations; folders remain searchable
    // through the dedicated folder picker without suggesting false matches.
    if (entry.type === 'folder' && mediaFilters) return false;
    if (filters.folder === '__root__') {
      if (entry.type === 'folder' || entry.media?.folderId) return false;
    } else if (filters.folder && !entry.ancestors.has(filters.folder)) return false;
    if (filters.model && entry.model !== filters.model) return false;
    if (person === '__unnamed__' ? entry.personKeys.length > 0 : person && !entry.personKeys.includes(person)) return false;
    if (filters.favorites && !entry.favorite) return false;
    if (filters.days && entry.createdAt < cutoff) return false;
    if (filters.status !== 'all' && entry.status !== filters.status) return false;
    return true;
  };
  if (!words.length) return index.filter(matchesFilters).sort(compareEntries);

  const matches: { entry: GallerySearchEntry; score: number }[] = [];
  for (const entry of index) {
    if (!matchesFilters(entry)) continue;
    const score = scoreWords(entry.text, words, entry.titleText);
    if (score >= 0) matches.push({ entry, score });
  }
  return matches.sort((a, b) => b.score - a.score || compareEntries(a.entry, b.entry)).map(match => match.entry);
};

export const getSearchFacets = (index: GallerySearchEntry[]) => {
  const people = new Map<string, string>();
  const models = new Map<string, string>();
  for (const entry of index) {
    entry.people.forEach((name, i) => people.set(entry.personKeys[i], name));
    if (entry.model && !models.has(entry.model)) {
      const facetLabel = entry.type === 'video'
        ? getVideoModelLabel(entry.model) || entry.modelLabel
        : entry.modelLabel;
      models.set(entry.model, facetLabel);
    }
  }
  const options = (map: Map<string, string>) => Array.from(map, ([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  return { people: options(people), models: options(models), folders: index.filter(entry => entry.type === 'folder').map(entry => ({ value: entry.id, label: entry.path })).sort((a, b) => a.label.localeCompare(b.label)) };
};
