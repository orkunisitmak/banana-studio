import type { GenerationConfig } from '../../types';

interface BrainstormOwner {
  config: GenerationConfig;
  key: string;
  panelOpen: boolean;
  mounted: boolean;
  contextVersion: number;
  startVersion: number;
}

/** Restoring the same settings or reopening a dismissed panel cannot revive old work. */
export function updateBrainstormOwner(previous: BrainstormOwner | undefined, config: GenerationConfig, key: string, panelOpen: boolean): BrainstormOwner {
  const contextChanged = !!previous && (!previous.mounted || previous.config !== config || previous.key !== key);
  const dismissed = !!previous?.panelOpen && !panelOpen;
  return { config, key, panelOpen, mounted: true,
    contextVersion: (previous?.contextVersion ?? 0) + (contextChanged ? 1 : 0),
    startVersion: (previous?.startVersion ?? 0) + (contextChanged || dismissed ? 1 : 0) };
}

/** Panel dismissal applies before acceptance; the accepted sample may keep running. */
export const isBrainstormOwnerCurrent = (accepted: BrainstormOwner, current: BrainstormOwner, starting: boolean): boolean =>
  current.mounted && current.contextVersion === accepted.contextVersion
    && (!starting || current.panelOpen && current.startVersion === accepted.startVersion);
