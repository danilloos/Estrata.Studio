"use client";

import { useSyncExternalStore } from "react";

const QUERY_LG = "(min-width: 1024px)";

/** `lg` do Tailwind; sem matchMedia (jsdom/SSR) cai no layout estreito. */
export function useTelaLarga(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia?.(QUERY_LG);
      mq?.addEventListener("change", cb);
      return () => mq?.removeEventListener("change", cb);
    },
    () => window.matchMedia?.(QUERY_LG).matches ?? false,
    () => false,
  );
}
