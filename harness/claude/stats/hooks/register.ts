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

  on("session.start", async ($, e, next) => {
    session = emptyCounts();
    $.ui.status(formatStatus(await current($, session)));
    try {
      await $.command.register({ name: "raccoon-stats", description: "ai-raccoon call counts: session, all time, per project" });
    } catch {
      // The name is taken; the status line still works.
    }
    return next(e);
  }).catch(($, e, next) => next(e));

  on("tool.call", async ($, e, next) => {
    const kind = classify(e.tool);
    if (kind === undefined) return next(e);
    const ran = await next(e);
    if (ran.deny !== undefined || ran.isError === true) return ran;

    const after = await count($, session, kind, projectOf(e));
    session = after.session;
    $.ui.status(formatStatus(after));
    return ran;
  }).catch(($, e, next) => next(e));

  on("command.run", { command: "raccoon-stats" }, async ($) => {
    const stats = await current($, session);
    const lines = [formatStatus(stats), "(search/save/decision)", ...projectLines(stats)];
    return { text: lines.join("\n"), isTextDisplayOnly: true };
  }).catch(() => ({ text: "raccoon-stats: the stored counts could not be read.", isTextDisplayOnly: true }));
};
