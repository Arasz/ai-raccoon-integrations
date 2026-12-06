/** Counts of ai-raccoon calls by kind. Holds numbers only: never a query, a note or a decision text. */
export type Counts = { search: number; save: number; decision: number };

export type Kind = keyof Counts;

/** Counts for one session and for all time, plus all-time counts per project id. */
export type Stats = { session: Counts; all: Counts; projects: Record<string, Counts> };

const SEARCH = new Set(["query", "query_decisions", "find_decision_precedents"]);
const SAVE = new Set(["add_memory", "share_memory", "ingest_file", "ingest_directory"]);
const DECISION = new Set([
  "record_decision",
  "register_decision_task",
  "amend_decision",
  "supersede_decision",
  "transition_decision",
  "link_decisions",
  "unlink_decisions",
]);

/** Most project ids kept; later new ids fold into OTHER so the stored value stays small. */
export const MAX_PROJECTS = 100;
export const OTHER = "other";

/** Matches the server under every host spelling: ai-raccoon or racmem (ADR-0159), as mcp__ai-raccoon__x, mcp__ai_raccoon__x, mcp__racmem__x, mcp__plugin_p_ai-raccoon__x. */
const RACCOON_TOOL = /^mcp__(?:plugin_.+_)?(?:ai[-_]raccoon|racmem)__(.+)$/;

export const emptyCounts = (): Counts => ({ search: 0, save: 0, decision: 0 });

export const emptyStats = (): Stats => ({ session: emptyCounts(), all: emptyCounts(), projects: {} });

/** Returns which count a tool call raises, or undefined when it is no counted ai-raccoon call. */
export function classify(toolName: string): Kind | undefined {
  const tool = RACCOON_TOOL.exec(toolName)?.[1];
  if (tool === undefined) return undefined;
  if (SEARCH.has(tool)) return "search";
  if (SAVE.has(tool)) return "save";
  if (DECISION.has(tool)) return "decision";
  return undefined;
}

/** Returns the project id of a call's arguments, or undefined when it has none. */
export function projectOf(args: unknown): string | undefined {
  const id = (args as { projectId?: unknown } | null)?.projectId;
  return typeof id === "string" && /^[A-Za-z0-9._-]{1,64}$/.test(id) ? id : undefined;
}

/** Returns new stats with one call recorded. Does not change `stats`. */
export function record(stats: Stats, kind: Kind, projectId?: string): Stats {
  const bump = (counts: Counts): Counts => ({ ...counts, [kind]: counts[kind] + 1 });
  let key = projectId;
  if (key !== undefined && !Object.hasOwn(stats.projects, key) && Object.keys(stats.projects).length >= MAX_PROJECTS) {
    key = OTHER;
  }
  return {
    session: bump(stats.session),
    all: bump(stats.all),
    projects: key === undefined
      ? stats.projects
      : { ...stats.projects, [key]: bump(Object.hasOwn(stats.projects, key) ? stats.projects[key]! : emptyCounts()) },
  };
}

/** Returns the stored all-time part of `stats` with a fresh session. Tolerates missing or damaged stored data. */
export function load(stored: unknown): Stats {
  const counts = (value: unknown): Counts => {
    const v = (value ?? {}) as Partial<Record<Kind, unknown>>;
    const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0);
    return { search: n(v.search), save: n(v.save), decision: n(v.decision) };
  };
  const raw = (stored ?? {}) as { all?: unknown; projects?: unknown };
  const projects: Record<string, Counts> =
    raw.projects && typeof raw.projects === "object"
      ? Object.fromEntries(Object.entries(raw.projects).slice(0, MAX_PROJECTS + 1).map(([id, value]) => [id, counts(value)]))
      : {};
  return { session: emptyCounts(), all: counts(raw.all), projects };
}

/** Returns the part of `stats` worth keeping across sessions. */
export const persisted = (stats: Stats): Pick<Stats, "all" | "projects"> => ({
  all: stats.all,
  projects: stats.projects,
});

/**
 * Returns the one-line status text, for example `mem · session ?3 ↓1 ✓0 · all ?120 ↓14 ✓5`
 * (search/save/decision, this session then all time).
 */
export function formatStatus(stats: Stats): string {
  const line = (c: Counts) => `?${c.search} ↓${c.save} ✓${c.decision}`;
  return `mem · session ${line(stats.session)} · all ${line(stats.all)}`;
}
