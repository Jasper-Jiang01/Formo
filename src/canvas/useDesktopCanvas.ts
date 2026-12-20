import { useSyncExternalStore } from "react";

const query = "(min-width: 1024px)";
export const isDesktopCanvas = () => window.matchMedia(query).matches;
function subscribe(onChange: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
export function useDesktopCanvas() {
  return useSyncExternalStore(subscribe, isDesktopCanvas, () => false);
}
