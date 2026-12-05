import { useQuery } from "@tanstack/react-query";

export type DesktopBuild = {
  platform: "windows" | "linux" | "mac";
  href: string;
  fileName: string;
  external?: boolean;
  version?: string | null;
};

const GITHUB_RELEASES_URL = "https://github.com/GiggleHacks/BondBot/releases/latest";

const WINDOWS: DesktopBuild = {
  platform: "windows",
  href: "/api/desktop/windows",
  fileName: "BondBot.exe",
};
const LINUX: DesktopBuild = {
  platform: "linux",
  href: "/api/desktop/linux",
  fileName: "BondBot.AppImage",
};
const MAC: DesktopBuild = {
  platform: "mac",
  href: "/api/desktop/mac",
  fileName: "BondBot.dmg",
};

/** True on a Mac only: an iPad sends the same desktop Safari agent, but has a touch screen. */
export function isMac(agent: string, touchPoints: number): boolean {
  return /macintosh/i.test(agent) && touchPoints <= 1;
}

function isLinux(agent: string): boolean {
  return /linux/i.test(agent) && !/android/i.test(agent);
}

interface BuildAvailability {
  available: boolean;
  version: string | null;
}

async function checkBuild(route: string, signal?: AbortSignal): Promise<BuildAvailability> {
  try {
    const res = await fetch(`${route}/version`, { signal, cache: "no-store" });
    if (!res.ok) return { available: false, version: null };
    const data = (await res.json()) as { available?: unknown; version?: unknown };
    return {
      available: data.available === true,
      version: typeof data.version === "string" ? data.version : null,
    };
  } catch {
    return { available: false, version: null };
  }
}

/**
 * The builds to offer, this visitor's platform first. Builds not yet cached on this server fall
 * back to the GitHub release page instead of serving a raw 404.
 */
export function useDesktopBuilds(): DesktopBuild[] {
  const { data } = useQuery({
    queryKey: ["desktop-download", "availability"],
    queryFn: async ({ signal }) => {
      const [win, linux, mac] = await Promise.all([
        checkBuild(WINDOWS.href, signal),
        checkBuild(LINUX.href, signal),
        checkBuild(MAC.href, signal),
      ]);
      return { win, linux, mac };
    },
    staleTime: 60_000,
  });

  const winBuild: DesktopBuild =
    data?.win.available === false
      ? { ...WINDOWS, href: GITHUB_RELEASES_URL, external: true }
      : { ...WINDOWS, version: data?.win.version };
  const linuxBuild: DesktopBuild =
    data?.linux.available === true
      ? { ...LINUX, version: data.linux.version }
      : { ...LINUX, href: GITHUB_RELEASES_URL, external: true };

  const builds: DesktopBuild[] = [winBuild, linuxBuild];
  if (data?.mac.available) {
    builds.push({ ...MAC, version: data.mac.version });
  }

  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const touchPoints = typeof navigator !== "undefined" ? navigator.maxTouchPoints : 0;
  if (isMac(ua, touchPoints)) {
    return builds.sort((a, b) => (a.platform === "mac" ? -1 : b.platform === "mac" ? 1 : 0));
  }
  if (isLinux(ua)) {
    return builds.sort((a, b) => (a.platform === "linux" ? -1 : b.platform === "linux" ? 1 : 0));
  }
  return builds;
}
