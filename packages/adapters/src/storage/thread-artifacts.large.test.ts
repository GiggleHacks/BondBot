import type { ArtifactStore, SandboxProvider } from "@rakazo/adapter-kit";
import type { MessageBlock } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { materializeCurrentTurnFiles } from "./thread-artifacts.js";

const blocks: MessageBlock[] = [
  { kind: "file", artifactId: "a1", mimeType: "video/mp4", name: "clip.mp4", size: 20 },
];
const row = { id: "a1", name: "clip.mp4", mimeType: "video/mp4", size: 20, storageKey: "k1" };

async function* content() {
  yield new Uint8Array(20);
}

function setup(onComputer: Array<{ path: string; size: number }>) {
  const get = vi.fn();
  const writeFileStream = vi.fn(async () => {});
  const deps = {
    prisma: { artifact: { findMany: async () => [row] } } as unknown as PrismaClient,
    artifacts: { get, getStream: () => content() } as unknown as ArtifactStore,
    sandbox: {
      listFiles: async () => onComputer.map((entry) => ({ ...entry, kind: "file" })),
      writeFileStream,
    } as unknown as SandboxProvider,
    maxUploadSizeBytes: 10,
  };
  const run = () =>
    materializeCurrentTurnFiles(deps, blocks, {
      context: { spaceId: "s1", botId: "b1", signal: new AbortController().signal } as never,
      computer: async () => ({ id: "c1" }) as never,
      computerMode: "personal" as never,
    });
  return { run, get, writeFileStream };
}

describe("large attachments on the bot computer", () => {
  it("streams a file over the memory limit without reading it whole", async () => {
    const { run, get, writeFileStream } = setup([]);

    expect(await run()).toMatchObject([{ path: "attachments/a1.mp4", size: 20 }]);
    expect(writeFileStream).toHaveBeenCalledOnce();
    expect(get).not.toHaveBeenCalled();
  });

  it("does not copy again when the whole file is already there", async () => {
    const { run, writeFileStream } = setup([{ path: "attachments/a1.mp4", size: 20 }]);

    await run();
    expect(writeFileStream).not.toHaveBeenCalled();
  });

  it("copies again over a partial file", async () => {
    const { run, writeFileStream } = setup([{ path: "attachments/a1.mp4", size: 7 }]);

    await run();
    expect(writeFileStream).toHaveBeenCalledOnce();
  });
});
