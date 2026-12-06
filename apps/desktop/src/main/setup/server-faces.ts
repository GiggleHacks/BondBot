import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { DesktopServerFace } from "@rakazo/contracts";
import { readPrivateFile, writePrivateFile } from "./setup-store.js";

const FACES_FILE_NAME = "server-faces.json";
const MAX_FACES = 12;
const MAX_NAME_LENGTH = 120;
const MAX_IMAGE_LENGTH = 48 * 1024;
const MAX_FACES_BYTES = MAX_FACES * (MAX_IMAGE_LENGTH + 1024);
const IMAGE_DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;

/** A face a server's page sent, or null when any part of it is not what the switcher can show. */
export function parseServerFace(value: unknown): DesktopServerFace | null {
  if (typeof value !== "object" || value === null) return null;
  const { name, initials, image } = value as Record<string, unknown>;
  if (typeof name !== "string" || name.length > MAX_NAME_LENGTH) return null;
  if (initials !== null && (typeof initials !== "string" || initials.length > 4)) return null;
  if (
    image !== null &&
    (typeof image !== "string" || image.length > MAX_IMAGE_LENGTH || !IMAGE_DATA_URL.test(image))
  )
    return null;
  return { name, initials, image };
}

export async function readServerFaces(
  userDataDir: string,
): Promise<Map<string, DesktopServerFace>> {
  const faces = new Map<string, DesktopServerFace>();
  const raw = await readPrivateFile(path.join(userDataDir, FACES_FILE_NAME), MAX_FACES_BYTES);
  if (raw === null) return faces;
  try {
    const stored: unknown = JSON.parse(raw);
    if (typeof stored !== "object" || stored === null) return faces;
    for (const [url, value] of Object.entries(stored)) {
      const face = parseServerFace(value);
      if (face !== null && faces.size < MAX_FACES) faces.set(url, face);
    }
  } catch {
    // An unreadable file only costs the pictures until each server reports again.
  }
  return faces;
}

/** Keeps the most recently reported faces, so a long-gone server's picture does not linger. */
export async function writeServerFaces(
  userDataDir: string,
  faces: Map<string, DesktopServerFace>,
): Promise<void> {
  const kept = [...faces.entries()].slice(-MAX_FACES);
  await mkdir(userDataDir, { recursive: true });
  await writePrivateFile(
    path.join(userDataDir, FACES_FILE_NAME),
    `${JSON.stringify(Object.fromEntries(kept))}\n`,
  );
}
