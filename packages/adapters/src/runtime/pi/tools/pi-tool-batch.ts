import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import { bestEffort } from "@rakazo/logging";

export interface BatchToolCall {
  id: string;
  name: string;
  arguments: unknown;
}

export type ToolBatchSegment<T extends BatchToolCall = BatchToolCall> =
  | { mode: "parallel"; calls: T[] }
  | { mode: "sequential"; call: T };

const INTERACTIVE_PAUSE_TOOLS = new Set(["ask_user", "request_takeover", "request_secret"]);

/**
 * Partitions a model's tool-call batch into ordered segments so parallel-safe calls
 * run concurrently via `Promise.all` while sequential calls execute strictly in order.
 */
export function partitionToolBatch<T extends BatchToolCall>(
  calls: readonly T[],
  isSequential: (toolName: string) => boolean,
): ToolBatchSegment<T>[] {
  const segments: ToolBatchSegment<T>[] = [];
  let parallelRun: T[] = [];
  const flushParallel = () => {
    if (parallelRun.length > 0) {
      segments.push({ mode: "parallel", calls: parallelRun });
      parallelRun = [];
    }
  };
  for (const call of calls) {
    if (isSequential(call.name) || INTERACTIVE_PAUSE_TOOLS.has(call.name)) {
      flushParallel();
      segments.push({ mode: "sequential", call });
    } else {
      parallelRun.push(call);
    }
  }
  flushParallel();
  return segments;
}

/**
 * Executes a mixed tool batch by running each parallel-safe segment concurrently via
 * `Promise.all` and each sequential tool call strictly in order, returning results in
 * the original call order.
 */
export async function executePartialParallelBatch<T extends BatchToolCall, R>(
  calls: readonly T[],
  isSequential: (toolName: string) => boolean,
  executeCall: (call: T) => Promise<R>,
  shouldStop?: () => boolean,
): Promise<R[]> {
  const segments = partitionToolBatch(calls, isSequential);
  const results: R[] = [];
  for (const segment of segments) {
    if (shouldStop?.()) break;
    if (segment.mode === "sequential") {
      results.push(await executeCall(segment.call));
    } else if (segment.calls.length === 1) {
      results.push(await executeCall(segment.calls[0]!));
    } else {
      const batch = await Promise.all(segment.calls.map((call) => executeCall(call)));
      results.push(...batch);
    }
  }
  return results;
}

/**
 * Coordinates partial-parallel execution inside a mixed Pi tool batch where Pi itself
 * steps through calls sequentially because at least one call in the batch is sequential.
 * When the first call of a multi-call parallel-safe segment starts, sibling calls in that
 * segment are launched concurrently and their promises are awaited when Pi reaches them.
 */
export class PartialParallelToolBatchCoordinator {
  private readonly segmentByCallId = new Map<
    string,
    {
      calls: BatchToolCall[];
      started: boolean;
      promises: Map<string, Promise<AgentToolResult<unknown>>>;
    }
  >();
  private readonly executors = new Map<
    string,
    (toolCallId: string, params: unknown) => Promise<AgentToolResult<unknown>>
  >();

  registerTool(
    exposedName: string,
    executor: (toolCallId: string, params: unknown) => Promise<AgentToolResult<unknown>>,
  ): void {
    this.executors.set(exposedName, executor);
  }

  prepareBatch(calls: readonly BatchToolCall[], tools: readonly AgentTool[]): void {
    this.segmentByCallId.clear();
    if (calls.length < 2) return;
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    const isSequential = (name: string) => byName.get(name)?.executionMode === "sequential";
    const hasSequential = calls.some((call) => isSequential(call.name));
    // Pure parallel batches already run via Pi's parallel path; only mixed batches need coordination.
    if (!hasSequential) return;
    const segments = partitionToolBatch(calls, isSequential);
    for (const segment of segments) {
      if (segment.mode !== "parallel" || segment.calls.length < 2) continue;
      const group = {
        calls: segment.calls.map((call) => {
          const tool = byName.get(call.name);
          return {
            ...call,
            arguments: tool?.prepareArguments
              ? tool.prepareArguments(call.arguments)
              : call.arguments,
          };
        }),
        started: false,
        promises: new Map<string, Promise<AgentToolResult<unknown>>>(),
      };
      for (const call of group.calls) {
        this.segmentByCallId.set(call.id, group);
      }
    }
  }

  async runOrAwait(
    toolCallId: string,
    params: unknown,
    directRun: (toolCallId: string, params: unknown) => Promise<AgentToolResult<unknown>>,
  ): Promise<AgentToolResult<unknown>> {
    const group = this.segmentByCallId.get(toolCallId);
    if (!group) return directRun(toolCallId, params);
    if (!group.started) {
      group.started = true;
      for (const sibling of group.calls) {
        const exec = this.executors.get(sibling.name);
        if (!exec) continue;
        const callParams = sibling.id === toolCallId ? params : sibling.arguments;
        const promise = exec(sibling.id, callParams);
        // Attach a rejection observer so an earlier sibling throwing does not surface an
        // unhandled rejection before Pi awaits that sibling's turn.
        void bestEffort("observe batched tool execution", promise);
        group.promises.set(sibling.id, promise);
      }
    }
    const existing = group.promises.get(toolCallId);
    if (existing) {
      group.promises.delete(toolCallId);
      this.segmentByCallId.delete(toolCallId);
      return existing;
    }
    return directRun(toolCallId, params);
  }
}
