import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export function parseMacMemoryUsed(snapshot: string): number | null {
  const pageSize = Number(snapshot.match(/\(page size of (\d+) bytes\)/)?.[1]);
  const wired = Number(snapshot.match(/^Pages wired down:[ \t]+(\d+)\.$/m)?.[1]);
  const purgeable = Number(snapshot.match(/^Pages purgeable:[ \t]+(\d+)\.$/m)?.[1]);
  const anonymous = Number(snapshot.match(/^Anonymous pages:[ \t]+(\d+)\.$/m)?.[1]);
  const compressed = Number(snapshot.match(/^Pages occupied by compressor:[ \t]+(\d+)\.$/m)?.[1]);
  const used = (anonymous - purgeable + wired + compressed) * pageSize;
  return pageSize > 0 && Number.isSafeInteger(used) && used >= 0 ? used : null;
}

export async function readMacMemoryUsed(): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync("/usr/bin/vm_stat", { encoding: "utf8", timeout: 500 });
    return parseMacMemoryUsed(stdout);
  } catch {
    return null;
  }
}
