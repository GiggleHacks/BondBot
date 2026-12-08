import { bestEffort } from "@rakazo/logging/best-effort";
import { recheckSessionOnUnauthorized, selectedSpaceId, withSpaceHeaders } from "../query/rpc";

export type ArtifactTarget = { botId: string } | { groupId: string };

export function decodeArtifactBase64(contentBase64: string): Uint8Array {
  const binary = atob(contentBase64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/** Sends the file's bytes as the request body, so a large file is never held as base64. */
export async function uploadArtifactFile(
  target: ArtifactTarget,
  file: Blob,
  meta: { name: string; mimeType: string; clientNonce: string; expectedThreadId?: string },
  spaceId: string | null,
): Promise<{ id: string }> {
  const { name, ...rest } = meta;
  const params = new URLSearchParams({ ...target, ...rest });
  return readArtifactResponse(
    await fetch(`/api/artifacts?${params}`, {
      method: "POST",
      headers: withSpaceHeaders(
        {
          "content-type": "application/octet-stream",
          "x-rakazo-file-name": encodeURIComponent(name),
        },
        spaceId,
      ),
      body: file,
    }),
  ).then((response) => response.json());
}

export async function fetchArtifactBlob(target: ArtifactTarget, artifactId: string): Promise<Blob> {
  const params = new URLSearchParams(target);
  const response = await fetch(`/api/artifacts/${encodeURIComponent(artifactId)}?${params}`, {
    headers: withSpaceHeaders(),
  });
  return (await readArtifactResponse(response)).blob();
}

async function readArtifactResponse(response: Response): Promise<Response> {
  if (response.ok) return response;
  recheckSessionOnUnauthorized(response.status);
  const body = await bestEffort("read artifact error", response.json());
  throw new Error(
    typeof body?.error === "string" ? body.error : `Request failed (${response.status})`,
  );
}

export async function fetchArtifactBytes(
  target: ArtifactTarget,
  artifactId: string,
): Promise<Uint8Array> {
  const blob = await fetchArtifactBlob(target, artifactId);
  return new Uint8Array(await blob.arrayBuffer());
}

/** The Android app's file saver; a browser has none. */
type NativeSaver = {
  begin(name: string, mime: string): string;
  chunk(id: string, base64: string): boolean;
  end(id: string): boolean;
};

/** In the Android app a blob link cannot be saved, so the file is handed over in pieces. */
function saveWithAndroidApp(name: string, mimeType: string, bytes: Uint8Array): boolean {
  const native = (window as unknown as { BondBotNative?: NativeSaver }).BondBotNative;
  if (!native) return false;
  const id = native.begin(name, mimeType);
  if (!id) return false;
  // A multiple of 3 bytes, so each piece is a complete base64 block of its own.
  const piece = 96 * 1024;
  for (let at = 0; at < bytes.length; at += piece) {
    const part = bytes.subarray(at, Math.min(at + piece, bytes.length));
    let binary = "";
    for (let index = 0; index < part.length; index += 8192) {
      binary += String.fromCharCode(...part.subarray(index, index + 8192));
    }
    if (!native.chunk(id, btoa(binary))) return false;
  }
  return native.end(id);
}

export function downloadArtifactBytes(name: string, mimeType: string, bytes: Uint8Array): void {
  if (saveWithAndroidApp(name, mimeType, bytes)) return;
  downloadBlob(name, new Blob([new Uint8Array(bytes)], { type: mimeType }));
}

function downloadBlob(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  downloadArtifactUrl(name, url);
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function downloadArtifactUrl(name: string, url: string): void {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
}

/** Lets the browser stream a file too large to hold in the page. */
export function downloadArtifactLink(artifactId: string): void {
  const space = selectedSpaceId();
  const query = space ? `?spaceId=${encodeURIComponent(space)}` : "";
  const anchor = document.createElement("a");
  anchor.href = `/api/artifacts/${encodeURIComponent(artifactId)}/content${query}`;
  anchor.download = "";
  anchor.click();
}

export async function downloadArtifact(
  target: ArtifactTarget,
  artifactId: string,
  name: string,
  mimeType?: string,
): Promise<void> {
  const blob = await fetchArtifactBlob(target, artifactId);
  if ("BondBotNative" in window) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    downloadArtifactBytes(name, mimeType ?? (blob.type || "application/octet-stream"), bytes);
    return;
  }
  downloadBlob(name, blob);
}

/** True when the browser can hand a file or text to the system share sheet (phones, some desktops). */
export function canShareArtifacts(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.share === "function";
}

function shareableMimeType(mimeType: string): string {
  // Share sheets accept a short list of file types; markdown is not on every browser's list.
  return mimeType.startsWith("text/") ? "text/plain" : mimeType;
}

/** Opens the share sheet with the file; falls back to sharing the text of a text file. */
export async function shareArtifactBytes(
  name: string,
  mimeType: string,
  bytes: Uint8Array,
): Promise<void> {
  const file = new File([new Uint8Array(bytes)], name, { type: shareableMimeType(mimeType) });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      return;
    }
    if (mimeType.startsWith("text/")) {
      await navigator.share({ title: name, text: new TextDecoder().decode(bytes) });
      return;
    }
    throw new Error("Sharing this file type is not supported here");
  } catch (error) {
    // Closing the share sheet is not an error.
    if (error instanceof DOMException && error.name === "AbortError") return;
    throw error;
  }
}

export async function shareArtifact(
  target: ArtifactTarget,
  artifactId: string,
  name: string,
  mimeType: string,
): Promise<void> {
  const bytes = await fetchArtifactBytes(target, artifactId);
  await shareArtifactBytes(name, mimeType, bytes);
}
