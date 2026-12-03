import { useEffect, useRef, useState } from "react";

type Watcher = { visible: boolean; notify: (visible: boolean) => void };
const watchers = new Map<Element, Watcher>();
let observer: IntersectionObserver | undefined;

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
 * One observer and one visibility listener serve every moving avatar on the page. The system's
 * reduced-motion setting is deliberately not read: avatars always move on web and desktop.
 */
export function useAvatarMotionVisibility<T extends Element = SVGSVGElement>(enabled: boolean) {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    if (enabled && ref.current) return watch(ref.current, setVisible);
  }, [enabled]);
  return { ref, visible };
}
