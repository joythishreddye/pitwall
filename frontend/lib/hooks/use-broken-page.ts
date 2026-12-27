import { useLayoutEffect, useSyncExternalStore } from "react";

// A page that broke is drawn light whatever its address. The top bar stands outside it, so the page says here that it's up.
let up = 0;
const bars = new Set<() => void>();

function change(by: 1 | -1) {
  up += by;
  bars.forEach((bar) => bar());
}

function subscribe(bar: () => void) {
  bars.add(bar);
  return () => {
    bars.delete(bar);
  };
}

/** Whether the page on the screen is the one that says it broke. */
export const usePageBroke = () => useSyncExternalStore(subscribe, () => up > 0, () => false);

/** For the page that says it broke, for as long as it's up. */
export function useSayItBroke() {
  useLayoutEffect(() => {
    change(1);
    return () => change(-1);
  }, []);
}
