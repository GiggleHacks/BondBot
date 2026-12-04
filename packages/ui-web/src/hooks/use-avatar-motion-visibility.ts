import { useEffect, useRef, useState, useSyncExternalStore } from "react";

type Watcher = { visible: boolean; notify: (visible: boolean) => void };
const watchers = new Map<Element, Watcher>();
let observer: IntersectionObserver | undefined;

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function reducedMotionSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  if (
    typeof document !== "undefined" &&
    document.documentElement.dataset.avatarMotion === "force"
  ) {
    return false;
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function subscribeReducedMotion(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const media =
    typeof window.matchMedia === "function" ? window.matchMedia(REDUCED_MOTION_QUERY) : null;
  media?.addEventListener("change", onChange);
  window.addEventListener("bondbot:avatar-motion-change", onChange);
  return () => {
    media?.removeEventListener("change", onChange);
    window.removeEventListener("bondbot:avatar-motion-change", onChange);
  };
}

function notifyVisibility() {
  for (const watcher of watchers.values()) watcher.notify(watcher.visible && !document.hidden);
}

function watch(element: Element, notify: Watcher["notify"]) {
  if (watchers.size === 0) document.addEventListener("visibilitychange", notifyVisibility);
  if (!observer && typeof IntersectionObserver !== "undefined") {
    observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const watcher = watchers.get(entry.target);
        if (watcher && watcher.visible !== entry.isIntersecting) {
          watcher.visible = entry.isIntersecting;
          watcher.notify(watcher.visible && !document.hidden);
        }
      }
    });
  }
  watchers.set(element, { visible: true, notify });
  notify(!document.hidden);
  observer?.observe(element);
  return () => {
    observer?.unobserve(element);
    watchers.delete(element);
    if (watchers.size === 0) {
      observer?.disconnect();
      observer = undefined;
      document.removeEventListener("visibilitychange", notifyVisibility);
    }
  };
}

/**
 * One observer and one visibility listener serve every moving avatar on the page.
 * Respects OS reduced motion by default; stays moving when `data-avatar-motion="force"` is set.
 */
export function useAvatarMotionVisibility<T extends Element = SVGSVGElement>(enabled: boolean) {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(true);
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    reducedMotionSnapshot,
    () => false,
  );
  useEffect(() => {
    if (enabled && !reducedMotion && ref.current) return watch(ref.current, setVisible);
  }, [enabled, reducedMotion]);
  return { ref, visible, reducedMotion };
}
