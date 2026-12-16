import type { Folder, GeneratedMedia } from '../types';

export type FolderPreviewSource = { kind: 'image' | 'video'; src: string };
export const folderPreviewSourceKey = (source: FolderPreviewSource) => `${source.kind}:${source.src}`;

export const getFolderPreviewSources = (media: GeneratedMedia): FolderPreviewSource[] => {
  const sources: FolderPreviewSource[] = [];
  if (media.thumbnailUrl?.trim()) sources.push({ kind: 'image', src: media.thumbnailUrl });
  if (media.url?.trim()) sources.push({ kind: media.mediaType === 'video' ? 'video' : 'image', src: media.url });
  return sources.filter((source, index) => sources.findIndex(other => other.kind === source.kind && other.src === source.src) === index);
};

type PreviewFolder = {
  parentId: string | null;
  children?: PreviewFolder[];
  direct?: number[];
};

const indexPreviewFolders = (folders: Folder[], images: GeneratedMedia[]) => {
  const nodes = new Map<string, PreviewFolder>();
  for (const { id, parentId } of folders) nodes.set(id, { parentId: parentId || null });
  for (const [id, node] of nodes) {
    const parent = node.parentId && nodes.get(node.parentId);
    if (id && parent) (parent.children ??= []).push(node);
  }

  // Resolve duplicates globally before checking folder membership: a newer
  // usable copy at the gallery root can supersede an older one in a folder.
  const newest = new Map<string, number>();
  for (let i = 0; i < images.length; i++) {
    const media = images[i];
    if (media.isLoading || media.error || (media.status && media.status !== 'completed') ||
      !(media.url?.trim() || media.thumbnailUrl?.trim())) continue;
    const previous = newest.get(media.id);
    if (previous === undefined || Number(media.createdAt) > Number(images[previous].createdAt)) newest.set(media.id, i);
  }
  for (const i of newest.values()) {
    const folderId = images[i].folderId;
    const node = folderId && nodes.get(folderId);
    if (node) (node.direct ??= []).push(i);
  }
  return nodes;
};

export const buildFolderPreviewIndex = (folders: Folder[], images: GeneratedMedia[]) => {
  let nodes: Map<string, PreviewFolder> | undefined;
  // Gallery renders siblings together. Drop their lists on navigation rather
  // than retaining a copy of every candidate at each level of a deep tree.
  let cachedParent: string | null | undefined;
  const siblings = new Map<string, GeneratedMedia[]>();
  const newestFirst = (a: number, b: number) => images[b].createdAt - images[a].createdAt || a - b;

  return {
    get(id: string) {
      nodes ??= indexPreviewFolders(folders, images);
      const root = nodes.get(id);
      if (!root) return undefined;
      if (cachedParent !== root.parentId) {
        siblings.clear();
        cachedParent = root.parentId;
      }
      const cached = siblings.get(id);
      if (cached) return cached;

      // Keep all fallbacks, with direct items ahead of even newer descendants.
      const candidates = root.direct?.sort(newestFirst).map(i => images[i]) ?? [];
      if (root.children) {
        const descendants: number[] = [];
        // Set iteration visits newly added children once, even in a cycle.
        const pending = new Set([root]);
        for (const node of pending) {
          if (node !== root && node.direct) {
            for (const i of node.direct) descendants.push(i);
          }
          if (node.children) {
            for (const child of node.children) pending.add(child);
          }
        }
        for (const i of descendants.sort(newestFirst)) candidates.push(images[i]);
      }
      siblings.set(id, candidates);
      return candidates;
    },
  };
};

export const selectFolderPreviewTiles = (media: GeneratedMedia[], failedSources: ReadonlySet<string>) => {
  const tiles: Array<{ id: string; source: FolderPreviewSource }> = [];
  for (const item of media) {
    const source = getFolderPreviewSources(item).find(value => !failedSources.has(folderPreviewSourceKey(value)));
    if (source) tiles.push({ id: item.id, source });
    if (tiles.length === 3) break;
  }
  return tiles;
};
