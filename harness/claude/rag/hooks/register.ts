// Mod half of raccoon-rag. It plans the memory queries with Haiku before the command hook runs them,
// and shows how many injected entries the agent used. If mods are blocked, the command hook still works alone.
import type { EngineInterface, Register } from "claude-code";
import { encodePlan, planKey } from "../common/rag/plan-file.ts";
import { DELEGATOR_PERSONA, PLANNER_ADDENDUM, buildPlannerUserPrompt, parsePlan } from "../common/rag/planner.ts";
import { shouldEnrich } from "../common/rag/rag-core.ts";

const PLANNER_MODEL = "haiku";
const PLANNER_CAP_MS = 4000;
const PLANNER_MAX_TOKENS = 512;
const MIN_WORDS = 6;
const MIN_CHARS = 20;

/** `CLAUDE_PLUGIN_DATA`, or null when the engine cannot make it. */
async function dataDir($: EngineInterface): Promise<string | null> {
  try {
    return (await $.process.hookEnv())["CLAUDE_PLUGIN_DATA"] ?? null;
  } catch {
    return null;
  }
}

/** Asks Haiku for the queries and writes them where the command hook looks. Every failure writes nothing. */
async function writePlan($: EngineInterface, text: string): Promise<void> {
  if (!shouldEnrich(text, { minWords: MIN_WORDS, minChars: MIN_CHARS }).enrich) return;
  const dir = await dataDir($);
  if (!dir) return;
  const controller = new AbortController();
  const answer = $.model.complete(
    {
      model: PLANNER_MODEL,
      system: `${DELEGATOR_PERSONA}\n\n${PLANNER_ADDENDUM}`,
      prompt: buildPlannerUserPrompt(text),
      maxTokens: PLANNER_MAX_TOKENS,
      effort: "low",
    },
    { signal: controller.signal },
  );
  const winner = await Promise.race([answer, $.clock.sleep(PLANNER_CAP_MS).then(() => "late" as const)]);
  if (winner === "late") {
    controller.abort();
    return;
  }
  if (!winner.isAnswered) return;
  const plan = parsePlan(winner.text);
  if (plan.status !== "ok") return;
  const sessionId = await $.session.id();
  await $.fs.write(`${dir}/plans/${planKey(sessionId, text)}.json`, encodePlan(plan.plan));
}

export const register: Register = (on) => {
  on("prompt.submit", async ($, e, next) => {
    try {
      await writePlan($, e.text);
    } catch {
      // planning is an extra; the prompt goes on without it
    }
    return next(e);
  });

  on("turn.complete", async ($, e, next) => {
    try {
      const dir = await dataDir($);
      if (dir) {
        const sessionId = await $.session.id();
        const used = JSON.parse(await $.fs.read(`${dir}/used/${sessionId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80)}.json`)) as {
          injected: number;
          used: number;
          weak: number;
        };
        const named = used.weak > 0 ? `, ${used.weak} named` : "";
        $.ui.status(`memory ${used.injected} injected, ${used.used} used${named}`);
      }
    } catch {
      // no count yet: leave the line as it is
    }
    return next(e);
  });
};
