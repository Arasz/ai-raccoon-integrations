import type { EngineInterface, Register } from "claude-code";
import {
  classify,
  emptyCounts,
  emptyStats,
  formatStatus,
  load,
  persisted,
  projectOf,
  record,
  type Counts,
  type Kind,
  type Stats,
} from "../common/stats.ts";

const KEY = "raccoon-stats:v1";

/** One-line summary per project, busiest first. */
function projectLines(stats: Stats): string[] {
  const total = (c: Counts) => c.search + c.save + c.decision;
  return Object.entries(stats.projects)
    .sort(([, a], [, b]) => total(b) - total(a))
    .slice(0, 10)
    .map(([id, c]) => `  ${id}: ${c.search} search, ${c.save} save, ${c.decision} decision`);
}

/** Distinct entries in raccoon-rag's injected log; a line cut short by a concurrent write is skipped. */
function injectedCount(log: string): number {
  const hashes = new Set<string>();
  for (const line of log.split("\n")) {
    try {
      for (const { hash } of (JSON.parse(line) as { entries: { hash: string }[] }).entries) hashes.add(hash);
    } catch {
      // blank or partial line
    }
  }
  return hashes.size;
}

/** ` · rag <entries injected> [<share used>%]` for this session; "" when raccoon-rag has never run. */
async function ragPart($: EngineInterface): Promise<string> {
  try {
    const own = (await $.process.hookEnv())["CLAUDE_PLUGIN_DATA"];
    // raccoon-rag keeps its counts in the data folder beside this plugin's.
    const dir = own?.replace(/raccoon-stats(?=[^/]*$)/, "raccoon-rag");
    if (!dir || dir === own || !(await $.fs.exists(dir))) return "";
    const name = (await $.session.id()).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);
    // The log is written with the prompt; the used count only when a turn stops.
    const log = `${dir}/injected/${name}.jsonl`;
    const count = (await $.fs.exists(log)) ? injectedCount(await $.fs.read(log)) : 0;
    const file = `${dir}/used/${name}.json`;
    if (!(await $.fs.exists(file))) return ` · rag ${count}`;
    const { injected, used } = JSON.parse(await $.fs.read(file)) as { injected: number; used: number };
    return ` · rag ${count || injected} ${injected > 0 ? Math.round((used / injected) * 100) : 0}%`;
  } catch {
    return "";
  }
}

/** Reads the all-time part fresh so another session's counts are not overwritten. */
async function current($: EngineInterface, session: Counts): Promise<Stats> {
  return { ...load(await $.store.get(KEY)), session };
}

/** Adds one call with a versioned write; retries when another session wrote first. Returns the stats shown. */
async function count($: EngineInterface, session: Counts, kind: Kind, projectId: string | undefined): Promise<Stats> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const held = await $.store.get(KEY, { isVersioned: true });
    const after = record({ ...load(held.value), session }, kind, projectId);
    const { isSet } = await $.store.set(KEY, persisted(after), { ifVersion: held.version });
    if (isSet) return after;
  }
  return current($, session);
}

export const register: Register = (on) => {
  let session: Counts = emptyCounts();
  let shown: string | undefined;
  let rag = "";

  // The dim status line, not `$.ui.status`: that one is drawn as a warning notice under the plugin's name.
  on("ui.render", { component: "StatusLine" }, ($, e, next) => {
    if (shown === undefined) return next(e);
    // Blue label, white counts (22 drops the site's dim, 2 restores it); the status line site alone draws escape sequences, so the command reply stays plain.
    const colored = (shown + rag).replace(/^mem/, "\x1b[94mmem\x1b[39m").replace(/\?\d+ ↓\d+ ✓\d+/g, "\x1b[22;97m$&\x1b[39;2m").replace(/(?<= rag )\d+(?: \d+%)?/, "\x1b[22;97m$&\x1b[39;2m");
    const text = [e.props.text, colored].filter(Boolean).join("\n");
    return next({ ...e, props: { ...e.props, text } });
  }).catch(($, e, next) => next(e));

  on("session.start", async ($, e, next) => {
    session = emptyCounts();
    shown = formatStatus(await current($, session));
    rag = await ragPart($);
    $.ui.invalidate("ui.render");
    try {
      await $.command.register({ name: "raccoon-stats", description: "ai-raccoon call counts: session, all time, per project" });
    } catch {
      // The name is taken; the status line still works.
    }
    return next(e);
  }).catch(($, e, next) => next(e));

  // The used share is written by raccoon-rag's Stop hook; the next prompt picks up one written late.
  on("turn.complete", async ($, e, next) => {
    rag = await ragPart($);
    $.ui.invalidate("ui.render");
    return next(e);
  }).catch(($, e, next) => next(e));

  // Read after `next`, so entries injected for this prompt are counted.
  on("prompt.submit", async ($, e, next) => {
    const submitted = await next(e);
    rag = await ragPart($);
    $.ui.invalidate("ui.render");
    return submitted;
  }).catch(($, e, next) => next(e));

  on("tool.call", async ($, e, next) => {
    const kind = classify(e.tool);
    if (kind === undefined) return next(e);
    const ran = await next(e);
    if (ran.deny !== undefined || ran.isError === true) return ran;

    const after = await count($, session, kind, projectOf(e));
    session = after.session;
    shown = formatStatus(after);
    $.ui.invalidate("ui.render");
    return ran;
  }).catch(($, e, next) => next(e));

  on("command.run", { command: "raccoon-stats" }, async ($) => {
    const stats = await current($, session);
    const lines = [formatStatus(stats), "? search · ↓ save · ✓ decision", ...projectLines(stats)];
    return { text: lines.join("\n"), isTextDisplayOnly: true };
  }).catch(() => ({ text: "raccoon-stats: the stored counts could not be read.", isTextDisplayOnly: true }));
};
