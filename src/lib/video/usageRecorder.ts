/** The server used to leave the usage of these videos to the browser: Omni, Happy Wan, Muse, EvoLink
 * and Seedance on OpenRouter. A tab opened before that changed still logs them itself and ignores the
 * reply's `usageRecorded`, so each would count twice. The current client sends this header; until the
 * date below a request without it is left to its tab. Afterwards the server always records: this file,
 * the header and its checks can then be deleted. */
export const USAGE_RECORDER_HEADER = 'X-Usage-Recorded-By';
export const USAGE_RECORDER = 'server';
const OLD_TABS_UNTIL = Date.UTC(2027, 0, 7);

export const serverRecordsUsage = ({ headers }: { headers?: Record<string, string | string[] | undefined> }): boolean =>
  headers?.[USAGE_RECORDER_HEADER.toLowerCase()] === USAGE_RECORDER || Date.now() >= OLD_TABS_UNTIL;
