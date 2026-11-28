import type { ListSearchOptions } from "@rakazo/core";
import { listSearch } from "@rakazo/core";
import { useEffect, useEffectEvent, useState } from "react";

/**
 * Calls `callback` once, `ms` after mount. A new `ms` or `restartKey` starts the wait again and
 * `null` cancels it; the latest callback runs, and nothing runs after unmount.
 */
export function useTimeout(callback: () => void, ms: number | null, restartKey?: unknown): void {
  const fire = useEffectEvent(callback);
  useEffect(() => {
    if (ms === null) return;
    const timer = setTimeout(() => fire(), ms);
    return () => clearTimeout(timer);
  }, [ms, restartKey]);
}

/** `Date.now()`, refreshed every `ms` while it is not `null` and at once when it resumes. */
export function useNow(ms: number | null): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (ms === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * `text` typed out in a quick burst while `enabled`: each frame reveals a fifth of what is left,
 * at least a few characters, so text that grows runs out smoothly and a long reply still lands in
 * about half a second. Disabled, or with reduced motion, it is the whole text at once.
 */
export function useTypedText(text: string, enabled: boolean): string {
  const animate = enabled && !prefersReducedMotion();
  const [shown, setShown] = useState(() => (animate ? 0 : text.length));
  const length = text.length;
  const typing = animate && shown < length;
  useEffect(() => {
    if (!typing) return;
    let frame = requestAnimationFrame(function step() {
      setShown((count) => Math.min(length, count + Math.max(4, Math.ceil((length - count) / 5))));
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [typing, length]);
  return animate ? text.slice(0, shown) : text;
}

/** A list filtered by a search box's query, with the query state the box binds to. */
export function useListSearch<T>(items: readonly T[], options: ListSearchOptions<T>) {
  const [query, setQuery] = useState("");
  return { query, setQuery, ...listSearch(items, query, options) };
}
