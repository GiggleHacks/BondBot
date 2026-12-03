import { describe, expect, it, vi } from "vitest";
import { composerUploadLimit, needsLargeUpload, uploadLargeFile } from "./large-upload";
import type { xhrSend } from "./upload-progress";

type Request = Parameters<typeof xhrSend>[0];

function server(replies: Array<[number, object]>) {
  const requests: Request[] = [];
  const send = vi.fn(async (request: Request) => {
    requests.push(request);
    const [status, body] = replies.shift()!;
    return Response.json(body, { status });
  });
  return { send, requests };
}

const input = {
  target: { botId: "bot-1" },
  spaceId: "space-1",
  name: "clip.mp4",
  mimeType: "video/mp4",
  blob: new Blob([new Uint8Array(10)]),
  clientNonce: "nonce-1",
};

const offsets = (requests: Request[]) =>
  requests
    .filter((request) => request.method === "PATCH")
    .map((request) => [
      new Headers(request.headers).get("upload-offset"),
      (request.body as Blob).size,
    ]);

describe("uploadLargeFile", () => {
  it("sends the pieces from where the server already is", async () => {
    const { send, requests } = server([
      [200, { uploadId: "u1", offset: 4, chunkSize: 4 }],
      [200, { offset: 8 }],
      [200, { offset: 10 }],
      [200, { artifactId: "a1" }],
    ]);

    await expect(uploadLargeFile({ ...input, send })).resolves.toBe("a1");
    expect(offsets(requests)).toEqual([
      ["4", 4],
      ["8", 2],
    ]);
  });

  it("moves to the server's position when a piece is out of step", async () => {
    const { send, requests } = server([
      [200, { uploadId: "u1", offset: 0, chunkSize: 8 }],
      [409, { error: "out of step", offset: 8 }],
      [200, { offset: 10 }],
      [200, { artifactId: "a1" }],
    ]);

    await uploadLargeFile({ ...input, send });
    expect(offsets(requests)).toEqual([
      ["0", 8],
      ["8", 2],
    ]);
  });

  it("reports the server's refusal with its status", async () => {
    const { send } = server([
      [400, { error: "Not enough free space on the server for this file." }],
    ]);

    await expect(uploadLargeFile({ ...input, send })).rejects.toMatchObject({
      message: "Not enough free space on the server for this file.",
      status: 400,
    });
  });
});

describe("composer limits", () => {
  const me = { maxUploadSizeBytes: 100, maxLargeUploadSizeBytes: 1000 };

  it("streams only files over the small limit, and never a photo it can shrink", () => {
    const file = (name: string, type: string, size: number) =>
      new File([new Uint8Array(size)], name, { type });

    expect(composerUploadLimit(me)).toBe(1000);
    expect(needsLargeUpload(file("a.mp4", "video/mp4", 101), me)).toBe(true);
    expect(needsLargeUpload(file("a.mp4", "video/mp4", 100), me)).toBe(false);
    expect(needsLargeUpload(file("a.jpg", "image/jpeg", 101), me)).toBe(false);
  });

  it("keeps the small limit on a server without large uploads", () => {
    expect(composerUploadLimit({ maxUploadSizeBytes: 100 })).toBe(100);
  });
});
