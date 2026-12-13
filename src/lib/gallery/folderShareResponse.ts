export interface FolderShareStatus { active: boolean; expiresAt?: string; token?: string }
export interface SharedFolderImage { id: string; url: string }
export interface SharedFolderPage { name: string; images: SharedFolderImage[]; nextOffset: number | null }

const unavailable = 'Folder sharing is temporarily unavailable. Please try again shortly.';
const accessErrors = {
  link: 'This share link is unavailable or expired.',
  image: 'This image is no longer available in the shared folder.',
};

export class SharedFolderAccessError extends Error {
  readonly kind: keyof typeof accessErrors;
  constructor(kind: keyof typeof accessErrors) {
    super(accessErrors[kind]);
    this.kind = kind;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** Proxies and removed deployments can return text/HTML instead of our JSON API. */
async function readResponse(response: Response, viewer = false): Promise<Record<string, unknown>> {
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    // Only the two known capability errors may affect the public viewer's cached images.
    if (viewer && response.status === 404 && isObject(data)) {
      if (data.error === accessErrors.link) throw new SharedFolderAccessError('link');
      if (data.error === accessErrors.image) throw new SharedFolderAccessError('image');
    }
    if (!viewer && isObject(data) && typeof data.error === 'string' && data.error.length <= 300) throw new Error(data.error);
    if (response.status === 404) throw new Error('Folder sharing is unavailable on this version. Refresh the page and try again.');
    throw new Error(unavailable);
  }
  if (!isObject(data)) throw new Error(unavailable);
  return data;
}

export async function readFolderShareStatus(response: Response): Promise<FolderShareStatus> {
  const data = await readResponse(response);
  if (typeof data.active !== 'boolean'
    || (data.token !== undefined && (typeof data.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(data.token)))
    || (data.expiresAt !== undefined && (typeof data.expiresAt !== 'string' || !Number.isFinite(Date.parse(data.expiresAt))))) {
    throw new Error(unavailable);
  }
  return data as unknown as FolderShareStatus;
}

export async function readSharedFolderPage(response: Response, { offset = 0, mediaId }: { offset?: number; mediaId?: string } = {}): Promise<SharedFolderPage> {
  const data = await readResponse(response, true);
  if (typeof data.name !== 'string' || !Array.isArray(data.images)
    || data.images.some(image => !isObject(image) || typeof image.id !== 'string' || !image.id
      || typeof image.url !== 'string' || !/^https?:\/\/\S+/i.test(image.url))
    || (mediaId !== undefined && (data.images.length !== 1 || data.images[0].id !== mediaId || data.nextOffset !== null))
    || (data.nextOffset !== null && (!Number.isSafeInteger(data.nextOffset) || (data.nextOffset as number) <= offset))) {
    throw new Error(unavailable);
  }
  return data as unknown as SharedFolderPage;
}
