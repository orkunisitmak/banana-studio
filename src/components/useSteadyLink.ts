import { useRef, useState } from 'react';

/** Signing a private link again changes only its query. */
export const linkedFile = (url = '') => url.split(/[?#]/, 1)[0];
export const isSameFile = (a?: string, b?: string) => a === b || linkedFile(a) === linkedFile(b);

/** Keep the link that is already on screen. A renewed one takes over when that link fails, or while nothing uses it. */
export function useSteadyLink(src: string, inUse = true) {
  const held = useRef({ url: src, failed: false });
  const [, update] = useState(0);
  if (held.current.url !== src && (!inUse || held.current.failed || !isSameFile(held.current.url, src))) {
    held.current = { url: src, failed: false };
  }
  return {
    url: held.current.url,
    /** Returns true when a renewed link takes over, false when the newest link is the one that failed. */
    replaceFailed: () => {
      held.current.failed = true;
      update(count => count + 1);
      return held.current.url !== src;
    },
  };
}
