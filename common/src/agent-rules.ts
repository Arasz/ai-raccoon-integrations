const START = "<!-- ai-raccoon:start -->";
const END = "<!-- ai-raccoon:end -->";
// ai-badger keeps only these regions when it writes the file again.
const KEEP_START = /^<!--\s*ai-badger:keep-start\s*-->$/;
const KEEP_END = /^<!--\s*ai-badger:keep-end\s*-->$/;
// Rules that someone else wrote; a second set would tell the agent everything twice.
const FOREIGN = [/^<!--\s*ai-raccoon MCP tools\s*-->$/i, /^#{1,6}\s+MCP Tools:\s*ai-raccoon\b/i];
const PROJECT_ID = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;

export type RulesOptions = { projectId?: string; keep?: boolean };
export type RemoveResult = { kind: "changed"; text: string } | { kind: "unchanged" };
/** `present`: the file already has ai-raccoon rules from another source; `found` is that line. */
export type UpsertResult = RemoveResult | { kind: "present"; found: string };

export function rulesBlock(projectId?: string): string {
  if (projectId !== undefined && !PROJECT_ID.test(projectId)) {
    throw new Error(`not a usable project id: ${JSON.stringify(projectId)}`);
  }
  const id = projectId === undefined
    ? "Pass the project id of the current repository; the `raccoon:project-id` skill finds it."
    : `Pass \`projectId\` \`${projectId}\` on every call.`;
  return [
    START,
    "## ai-raccoon memory",
    "",
    `Search memory first, before web search, code search or a question to the user. ${id}`,
    "",
    "- Search: `query` with `scope` `all` and your session id as `sessionId`, in 2 or 3 phrasings.",
    "- A hit that decides the question is evidence: cite its source path.",
    "- A partial hit gets one targeted external search. No hit: search outside, then save the finding.",
    "- Save durable facts with `add_memory`, and set `sourceFile` to where the fact came from.",
    "- Promote a fact that other projects need with `share_memory`.",
    "- Keep the documentation searchable: check `get_watch_status`, then `add_watch` if no watch exists.",
    END,
  ].join("\n");
}

type Span = { first: number; last: number };
type Layout = { lines: string[]; block?: Span; wrap?: Span; foreign?: string };

/** Finds the block, its keep wrapper and foreign rules. Marker lines inside code fences do not count. */
function read(text: string): Layout {
  const lines = text.split(/\r?\n/);
  const blocks: Span[] = [];
  const keeps: Span[] = [];
  let blockAt: number | undefined;
  let keepAt: number | undefined;
  let fence: string | undefined;
  let foreign: string | undefined;

  lines.forEach((raw, index) => {
    const line = raw.trim();
    const opened = /^(```|~~~)/.exec(line)?.[1];
    if (opened) fence = fence === undefined ? opened : fence === opened ? undefined : fence;
    if (fence !== undefined || opened) return;

    if (line === START) {
      if (blockAt !== undefined) throw new Error(`line ${index + 1}: '${START}' opens twice`);
      blockAt = index;
    } else if (line === END) {
      if (blockAt === undefined) throw new Error(`line ${index + 1}: '${END}' has no start marker`);
      blocks.push({ first: blockAt, last: index });
      blockAt = undefined;
    } else if (KEEP_START.test(line)) {
      if (keepAt !== undefined || blockAt !== undefined) throw new Error(`line ${index + 1}: nested keep marker`);
      keepAt = index;
    } else if (KEEP_END.test(line)) {
      if (keepAt === undefined || blockAt !== undefined) throw new Error(`line ${index + 1}: unpaired keep marker`);
      keeps.push({ first: keepAt, last: index });
      keepAt = undefined;
    } else if (blockAt === undefined && FOREIGN.some((pattern) => pattern.test(line))) {
      foreign ??= line;
    }
  });

  if (blockAt !== undefined) throw new Error(`line ${blockAt + 1}: '${START}' has no end marker`);
  if (keepAt !== undefined) throw new Error(`line ${keepAt + 1}: keep-start has no keep-end`);
  if (blocks.length > 1) throw new Error("the file has more than one ai-raccoon block");

  const [block] = blocks;
  const wrap = block && keeps.find((keep) => keep.first < block.first && keep.last > block.last);
  if (block && wrap) {
    const others = lines.slice(wrap.first + 1, block.first).concat(lines.slice(block.last + 1, wrap.last));
    if (others.some((line) => line.trim())) {
      throw new Error("the ai-raccoon block is inside a keep region that holds other text; move it out first");
    }
  }
  return { lines, block, wrap, foreign };
}

const eol = (text: string) => (text.includes("\r\n") ? "\r\n" : "\n");

/** Adds the block at the end, or replaces it where it is. `keep` wraps it for ai-badger. */
export function upsertRules(text: string, options: RulesOptions = {}): UpsertResult {
  const { lines, block, wrap, foreign } = read(text);
  if (foreign !== undefined) return { kind: "present", found: foreign };

  const body = rulesBlock(options.projectId).split("\n");
  const wrapped = options.keep && !wrap
    ? ["<!-- ai-badger:keep-start -->", ...body, "<!-- ai-badger:keep-end -->"]
    : body;

  let next: string;
  if (block) {
    next = lines.toSpliced(block.first, block.last - block.first + 1, ...wrapped).join(eol(text));
  } else {
    const before = text.replace(/[\r\n]+$/, "");
    next = (before ? `${before}${eol(text)}${eol(text)}` : "") + wrapped.join(eol(text)) + eol(text);
  }
  return next === text ? { kind: "unchanged" } : { kind: "changed", text: next };
}

/** Removes the block and the keep markers that held only the block. */
export function removeRules(text: string): RemoveResult {
  const { lines, block, wrap } = read(text);
  if (!block) return { kind: "unchanged" };

  const { first, last } = wrap ?? block;
  const before = lines.slice(0, first);
  const after = lines.slice(last + 1);
  while (before.length && !before.at(-1)!.trim()) before.pop();
  while (after.length && !after[0]!.trim()) after.shift();
  const kept = before.length && after.length ? [...before, "", ...after] : before.length ? [...before, ""] : after;
  return { kind: "changed", text: kept.join(eol(text)) };
}
