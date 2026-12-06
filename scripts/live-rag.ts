// Live check of the RAG pipeline against the real racmem binary and a real chat model.
// Not part of CI: it needs the binary, a bank, and OPENROUTER_API_KEY.
//
//   OPENROUTER_API_KEY=... bun scripts/live-rag.ts --project ai-raccoon --model nvidia/nemotron-3.5-lightning:free "your question ..."
//
// The planner and the Jev scorer both use the one --model, so a free model keeps the run free.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { enrichPrompt, findProjectId } from "../common/src/rag/enrich.ts";
import { withRaccoonEnv } from "../common/src/rag/env.ts";
import { RaccoonStdioClient, type SpawnPort } from "../common/src/rag/stdio-client.ts";

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: {
    project: { type: "string" },
    model: { type: "string", default: "nvidia/nemotron-3.5-lightning:free" },
    cwd: { type: "string", default: process.cwd() },
  },
});

const apiKey = process.env["OPENROUTER_API_KEY"] ?? "";
if (!apiKey) throw new Error("OPENROUTER_API_KEY is not set");
const prompts = positionals.length > 0 ? positionals : [];
if (prompts.length === 0) throw new Error("give at least one prompt");

const spawnChild: SpawnPort = (bin) => {
  const proc = spawn(bin, [], { stdio: ["pipe", "pipe", "ignore"] });
  return {
    write: (line) => void proc.stdin?.write(line),
    onStdout: (cb) => void proc.stdout?.on("data", (chunk: Buffer) => cb(chunk.toString("utf8"))),
    onExit: (cb) => void proc.on("exit", cb),
    onError: (cb) => void proc.on("error", cb),
    terminate: () => void proc.kill(),
    isAlive: () => proc.exitCode === null,
  };
};

function findBinary(): string {
  for (const name of ["racmem", "ai-raccoon"]) {
    const found = Bun.which(name);
    if (found) return found;
  }
  const tools = join(homedir(), ".dotnet", "tools");
  for (const name of ["racmem", "ai-raccoon"]) if (existsSync(join(tools, name))) return join(tools, name);
  throw new Error("no racmem or ai-raccoon binary found");
}

/** A registry shaped like pi's, answering with an OpenRouter chat completion. */
const registry = {
  find: (provider: string, id: string) => ({ provider, id }),
  complete: async (_model: unknown, context: { systemPrompt: string; messages: { role: string; content: string }[] }, options: { signal?: AbortSignal }) => {
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: values.model,
        messages: [{ role: "system", content: context.systemPrompt }, ...context.messages],
      }),
      signal: options.signal ?? null,
    });
    const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    return { content: [{ type: "text", text: body.choices?.[0]?.message?.content ?? "" }] };
  },
};

const env = withRaccoonEnv({
  ...process.env,
  OPENROUTER_API_KEY: apiKey,
  RACCOON_RAG_JEV_MODEL: values.model,
  RACCOON_RAG_PIPELINE_PLANNER_MODEL: `openrouter/${values.model}`,
  ...(values.project ? { AI_BADGER_PROJECT_ID: values.project } : {}),
});

const client = new RaccoonStdioClient(findBinary(), spawnChild, "live-rag");
try {
  await client.initialize();
  for (const prompt of prompts) {
    const started = Date.now();
    const outcome = await enrichPrompt(
      { prompt, sessionId: "live-rag", cwd: values.cwd },
      {
        env,
        call: (tool, args, ms) => client.call(tool, args, ms),
        readProjectId: (cwd, e) =>
          findProjectId(cwd, e, (path) => {
            try {
              return readFileSync(path, "utf8");
            } catch {
              return null;
            }
          }),
        registry,
        model: { provider: "openrouter", id: values.model },
      },
    );
    const ms = Date.now() - started;
    if (outcome.status === "skipped") console.log(`SKIPPED (${outcome.reason}) ${ms}ms :: ${prompt}`);
    else console.log(`pipeline=${outcome.pipeline} queries=${JSON.stringify(outcome.queries)} hashes=${outcome.hashes.length} ${ms}ms :: ${prompt}`);
  }
} finally {
  client.stop();
}
