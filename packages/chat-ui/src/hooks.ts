import type { ListSearchOptions } from "@rakazo/core";
import { listSearch } from "@rakazo/core";
import { useEffect, useEffectEvent, useRef, useState } from "react";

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

/** How often typed text advances. Each step re-renders the message (its markdown included), so
 * stepping at 30 a second, twice as far each time, looks the same at half the work of 60. */
const TYPING_STEP_MS = 32;
const SPACE = /\s/u;
const isSpace = (text: string, at: number) => at < text.length && SPACE.test(text[at]!);
const skipSpace = (text: string, at: number) => {
  while (isSpace(text, at)) at += 1;
  return at;
};

/** Where a list or heading marker that starts at `at` ends (`#`…`######`, `-`, `+`, `*`, `>`, `1.`, `1)`), or `at`. */
function markerEnd(text: string, at: number): number {
  const first = text[at];
  if (first === "#") {
    let end = at;
    while (text[end] === "#") end += 1;
    return end - at <= 6 ? end : at;
  }
  if (first === "-" || first === "+" || first === "*" || first === ">") return at + 1;
  let end = at;
  while (end < text.length && text[end]! >= "0" && text[end]! <= "9") end += 1;
  return end > at && (text[end] === "." || text[end] === ")") ? end + 1 : at;
}

/**
 * The end of the word that starts at `at` (after any whitespace there), with the whitespace after
 * it; a list or heading marker counts as part of the word after it. -1 when only whitespace is left.
 * A plain scan, each character read once, so no input can make it slow.
 */
function typedWordEnd(text: string, at: number): number {
  const start = skipSpace(text, at);
  if (start >= text.length) return -1;
  let end = start;
  const marker = markerEnd(text, start);
  if (marker > start && isSpace(text, marker)) {
    const word = skipSpace(text, marker);
    if (word < text.length) end = word;
  }
  while (end < text.length && !isSpace(text, end)) end += 1;
  return skipSpace(text, end);
}

/** A backlog this short behind text already shown is a streamed chunk: it lands in one step, so
 * live text does not trail the stream. */
const CHUNK_AT_ONCE = 48;

export function nextTypedCount(text: string, count: number): number {
  const length = text.length;
  if (count >= length) return length;
  if (count > 0 && length - count <= CHUNK_AT_ONCE) return length;
  const step = Math.max(8, Math.ceil((length - count) * 0.36));
  const target = Math.min(length, count + step);
  let next = count;
  while (next < target) {
    const end = typedWordEnd(text, next);
    if (end < 0) return target;
    // Avoid jumping an entire huge unbroken token (e.g., a long URL) in one frame.
    if (next === count && end > count + Math.max(step * 2, 32)) return target;
    next = end;
  }
  return Math.min(length, next);
}

/**
 * `text` typed out in a quick burst while `enabled`: each step reveals along word boundaries
 * so text that grows runs out smoothly without mid-word flicker and a long reply still lands in
 * about half a second. Disabled, or with reduced motion, it is the whole text at once.
 */
export function useTypedText(text: string, enabled: boolean): string {
  const animate = enabled && !prefersReducedMotion();
  const [shown, setShown] = useState(() => (animate ? 0 : text.length));
  const textRef = useRef(text);
  textRef.current = text;
  const length = text.length;
  const visibleCount = Math.min(shown, length);
  const typing = animate && visibleCount < length;
  useEffect(() => {
    if (!typing) return;
    let last = Number.NEGATIVE_INFINITY;
    let frame = requestAnimationFrame(function step(now) {
      if (now - last >= TYPING_STEP_MS) {
        last = now;
        const current = textRef.current;
        setShown((count) => nextTypedCount(current, Math.min(count, current.length)));
      }
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [typing]);
  return animate ? text.slice(0, visibleCount) : text;
}

/** Whole seconds since this component first saw the current `key`, ticking while `running`. */
export function useSecondsSince(key: unknown, running: boolean): number {
  const [since, setSince] = useState(() => ({ key, at: Date.now() }));
  if (!Object.is(since.key, key)) setSince({ key, at: Date.now() });
  const now = useNow(running ? 1000 : null);
  return Math.max(0, Math.floor((now - since.at) / 1000));
}

/** A list filtered by a search box's query, with the query state the box binds to. */
export function useListSearch<T>(items: readonly T[], options: ListSearchOptions<T>) {
  const [query, setQuery] = useState("");
  return { query, setQuery, ...listSearch(items, query, options) };
}
