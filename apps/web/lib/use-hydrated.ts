import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const mounted = () => true;
const initial = () => false;

// Server-rendered fields must not accept private data before React can handle it.
// Tools opened inside the running app or offline HTML are immediately interactive.
export function useHydrated() {
  return useSyncExternalStore(subscribe, mounted, initial);
}
