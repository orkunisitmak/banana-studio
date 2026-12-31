// Library snapshots namespace a photo ID with one or more saved-person IDs.
// These are opaque reference bindings, not the shorter generation/job IDs.
// Keep existing IDs intact: truncation can break @ mentions or merge photos.
export const MAX_REFERENCE_ID_LENGTH = 1024;
export const isValidReferenceId = (id: unknown): id is string =>
  typeof id === 'string' && id.length > 0 && id.length <= MAX_REFERENCE_ID_LENGTH;

/** Old gallery/template JSON can still contain the retired mask field.
 * Drop it at read/write and request boundaries without changing image order. */
export const withoutLegacyMask = <T extends object>(ref: T): T => {
  const { mask: _legacyMask, ...image } = ref as T & { mask?: unknown };
  return image as T;
};
