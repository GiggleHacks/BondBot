import { once } from "node:events";
import { createServer } from "node:http";
import type { AgentRunRequest, AgentRuntimeEvent } from "@rakazo/adapter-kit";
import { expect, it } from "vitest";
import { FINISH_CHECK_SYSTEM_PROMPT } from "../../../runs/turn/finish-check.prompt.js";
import { PiAgentRuntime } from "../pi-runtime.js";

function chunk(delta: Record<string, unknown>, finishReason: string | null = null) {
  return `data: ${JSON.stringify({
    id: "fixture",
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  })}\n\n`;
}

const say = (text: string) => chunk({ role: "assistant", content: text }, "stop");
const shell = (command: string, narration?: string) =>
  chunk(
    {
      role: "assistant",
      ...(narration ? { content: narration } : {}),
      tool_calls: [
        {
          index: 0,
          id: `call-${command}`,
          type: "function",
          function: { name: "shell", arguments: JSON.stringify({ command }) },
        },
      ],
    },
    "tool_calls",
  );

/**
 * A model endpoint: `agent(n)` answers the agent's nth request and `checker(n)` the checker's
 * nth one, told apart by the checker's system prompt. `checker` returning undefined never answers.
 */
async function modelFixture(
  agent: (n: number) => string,
  checker: (n: number) => string | undefined,
) {
  const agentRequests: string[] = [];
  const checkerRequests: string[] = [];
  const server = createServer((request, response) => {
    const body: Buffer[] = [];
    request.on("data", (part: Buffer) => body.push(part));
    request.on("end", () => {
      if (request.method !== "POST" || request.url !== "/v1/chat/completions") {
        response.writeHead(404).end();
        return;
      }
      const text = Buffer.concat(body).toString();
      const isCheck = text.includes(FINISH_CHECK_SYSTEM_PROMPT);
      const requests = isCheck ? checkerRequests : agentRequests;
      requests.push(text);
      const answer = isCheck ? checker(requests.length) : agent(requests.length);
      if (answer === undefined) return;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(`${answer}data: [DONE]\n\n`);
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Fixture endpoint unavailable");
  return {
    agentRequests,
    checkerRequests,
    port: address.port,
    close: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}

async function run(port: number, extra: Partial<AgentRunRequest> = {}) {
  const events: AgentRuntimeEvent[] = [];
  for await (const event of new PiAgentRuntime().run(
    {
      botId: "fixture-bot",
      threadId: "fixture-thread",
      runId: "fixture-run",
      prompt: "Rename all four files.",
      instructions: "Fixture",
      history: [],
      tools: [
        {
          name: "shell",
          description: "Run a command",
          inputSchema: {
            type: "object",
            properties: { command: { type: "string" } },
            required: ["command"],
          },
        },
      ],
      executeTool: async () => ({ stdout: "renamed", stderr: "", code: 0 }),
      finishCheck: { request: "Rename all four files.", maxContinuations: 3, timeoutMs: 5_000 },
      ...extra,
      model: {
        provider: "openai-compatible",
        id: "fixture",
        baseUrl: `http://127.0.0.1:${port}/v1`,
        allowPrivateEndpoint: true,
      },
    },
    { signal: AbortSignal.timeout(20_000) },
  )) {
    events.push(event);
  }
  return events.flatMap((event) => (event.type === "text" ? [event.text] : []));
}

it("continues a request the agent stopped partway, then ends when the check says done", async () => {
  const fixture = await modelFixture(
    (n) =>
      n === 1
        ? shell("mv a b")
        : n === 2
          ? say("Renamed the first file. Shall I continue with the rest?")
          : n === 3
            ? shell("mv c d && mv e f && mv g h", "**Renaming the remaining files**")
            : say("Renamed all four files."),
    (n) =>
      n === 1
        ? say('{"verdict":"continue","missing":"Rename the other three files."}')
        : say('{"verdict":"done"}'),
  );
  try {
    const texts = await run(fixture.port);
    expect(fixture.checkerRequests).toHaveLength(2);
    expect(fixture.checkerRequests[0]).toContain("Shall I continue with the rest?");
    expect(fixture.checkerRequests[0]).toContain("mv a b");
    expect(fixture.agentRequests).toHaveLength(4);
    expect(fixture.agentRequests[2]).toContain("Rename the other three files.");
    expect(fixture.agentRequests[2]).toContain("Automatic continuation 1 of 3.");
    expect(texts.join("")).toBe("**Renaming the remaining files**Renamed all four files.");
  } finally {
    await fixture.close();
  }
});

it("stops after the most continuations allowed", async () => {
  const fixture = await modelFixture(
    (n) => (n % 2 === 1 ? shell(`step-${n}`) : say("Did one more. Shall I go on?")),
    () => say('{"verdict":"continue","missing":"Do the next one."}'),
  );
  try {
    await run(fixture.port, {
      finishCheck: { request: "Do everything.", maxContinuations: 2, timeoutMs: 5_000 },
    });
    expect(fixture.checkerRequests).toHaveLength(2);
    // The first answer, then one more tool call and answer for each continuation.
    expect(fixture.agentRequests).toHaveLength(6);
  } finally {
    await fixture.close();
  }
});

it("only publishes one final answer when every finish check requests a retry", async () => {
  const fixture = await modelFixture(
    (n) =>
      n === 1
        ? shell("step-one")
        : n === 2
          ? shell("step-two", "**Second step**")
          : say("Demo finished."),
    () => say('{"verdict":"continue","missing":"Check the work again."}'),
  );
  try {
    const texts = await run(fixture.port);
    expect(fixture.checkerRequests).toHaveLength(3);
    expect(texts.join("")).toBe("**Second step**Demo finished.");
  } finally {
    await fixture.close();
  }
});

it("ends normally when the check times out", async () => {
  const fixture = await modelFixture(
    (n) => (n === 1 ? shell("mv a b") : say("Renamed one file.")),
    () => undefined,
  );
  try {
    const texts = await run(fixture.port, {
      finishCheck: { request: "Rename it.", maxContinuations: 3, timeoutMs: 1_000 },
    });
    expect(fixture.checkerRequests.length).toBeGreaterThan(0);
    expect(fixture.agentRequests).toHaveLength(2);
    expect(texts.join("")).toBe("Renamed one file.");
  } finally {
    await fixture.close();
  }
});

it("does not check an answer that needed no tools, or a run without the setting", async () => {
  const fixture = await modelFixture(
    (n) => (n === 1 ? say("Hello!") : n === 2 ? shell("ls") : say("Listed.")),
    () => say('{"verdict":"continue","missing":"More."}'),
  );
  try {
    await run(fixture.port);
    await run(fixture.port, { finishCheck: undefined });
    expect(fixture.checkerRequests).toHaveLength(0);
    expect(fixture.agentRequests).toHaveLength(3);
  } finally {
    await fixture.close();
  }
});

it("does not check a reply of NO_RESPONSE", async () => {
  const fixture = await modelFixture(
    (n) => (n === 1 ? shell("ls") : say("NO_RESPONSE")),
    () => say('{"verdict":"continue","missing":"More."}'),
  );
  try {
    await run(fixture.port);
    expect(fixture.checkerRequests).toHaveLength(0);
  } finally {
    await fixture.close();
  }
});

it("shows the check what the person sent while the agent worked", async () => {
  const fixture = await modelFixture(
    (n) => (n === 1 ? shell("mv a b") : say("Renamed the first file and stopped, as you asked.")),
    () => say('{"verdict":"done"}'),
  );
  let claims = 0;
  try {
    await run(fixture.port, {
      claimSteering: async () =>
        ++claims === 2
          ? [{ id: "c1", messageId: "s1", text: "Never mind, only the first one.", origin: "user" }]
          : [],
    });
    expect(fixture.checkerRequests).toHaveLength(1);
    expect(fixture.checkerRequests[0]).toContain("<later-messages>");
    expect(fixture.checkerRequests[0]).toContain("Never mind, only the first one.");
  } finally {
    await fixture.close();
  }
});
