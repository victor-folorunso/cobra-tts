import { useSyncExternalStore } from 'react';

/** Are the reading controls and the tab bar out of the way? Shared by the Listen screen and the tab bar. */
let hidden = false;
const listeners = new Set<() => void>();

export function setControlsHidden(next: boolean) {
  if (next === hidden) return;
  hidden = next;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const useControlsHidden = () => useSyncExternalStore(subscribe, () => hidden, () => false);
