const START = "<!-- racmem:start -->";
const END = "<!-- racmem:end -->";
// Blocks written before the rename; read, then written again under the new markers.
const OLD_START = "<!-- ai-raccoon:start -->";
const OLD_END = "<!-- ai-raccoon:end -->";
// ai-badger keeps only these regions when it writes the file again.
const KEEP_START = /^<!--\s*ai-badger:keep-start\s*-->$/;
const KEEP_END = /^<!--\s*ai-badger:keep-end\s*-->$/;
// Rules that someone else wrote; a second set would tell the agent everything twice.
const FOREIGN = [/^<!--\s*(?:ai[-_]raccoon|racmem) MCP tools\s*-->$/i, /^#{1,6}\s+MCP Tools:\s*(?:ai[-_]raccoon|racmem)\b/i];
const PROJECT_ID = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;

export type RulesOptions = { projectId?: string; keep?: boolean };
export type RemoveResult = { kind: "changed"; text: string } | { kind: "unchanged" };
/** `present`: the file already has racmem rules from another source; `found` is that line. */
export type UpsertResult = RemoveResult | { kind: "present"; found: string };

export function rulesBlock(projectId?: string): string {
  if (projectId !== undefined && !PROJECT_ID.test(projectId)) {
    throw new Error(`not a usable project id: ${JSON.stringify(projectId)}`);
  }
  const id = projectId === undefined
    ? "Pass the project id of the current repository; the `racmem:project-id` skill finds it."
    : `Pass \`projectId\` \`${projectId}\` on every call.`;
  return [
    START,
    "## racmem memory",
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
type Layout = { block?: Span; wrap?: Span; foreign?: string };

/** Finds the block, its keep wrapper and foreign rules. Marker lines inside code fences do not count. */
function read(lines: string[]): Layout {
  const blocks: Span[] = [];
  const keeps: Span[] = [];
  let blockAt: number | undefined;
  let keepAt: number | undefined;
  let fence: { run: string; line: number } | undefined;
  let foreign: string | undefined;

  lines.forEach((raw, index) => {
    const line = raw.trim();
    const [, run, rest] = /^(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    if (fence) {
      // Only a bare run of the same character, at least as long, closes a fence.
      if (run && !rest && run.startsWith(fence.run)) fence = undefined;
      return;
    }
    // A backtick later on the line makes it inline code, not a fence.
    if (run && !(run.startsWith("`") && rest!.includes("`"))) {
      fence = { run, line: index + 1 };
      return;
    }

    if (line === START || line === OLD_START) {
      if (blockAt !== undefined) throw new Error(`line ${index + 1}: '${START}' opens twice`);
      blockAt = index;
    } else if (line === END || line === OLD_END) {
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

  // A block added at the end of such a file would be part of the code sample.
  if (fence) throw new Error(`line ${fence.line}: the code fence is not closed`);
  if (blockAt !== undefined) throw new Error(`line ${blockAt + 1}: '${START}' has no end marker`);
  if (keepAt !== undefined) throw new Error(`line ${keepAt + 1}: keep-start has no keep-end`);
  if (blocks.length > 1) throw new Error("the file has more than one racmem block");

  const [block] = blocks;
  const wrap = block && keeps.find((keep) => keep.first < block.first && keep.last > block.last);
  if (block && wrap) {
    const others = lines.slice(wrap.first + 1, block.first).concat(lines.slice(block.last + 1, wrap.last));
    if (others.some((line) => line.trim())) {
      throw new Error("the racmem block is inside a keep region that holds other text; move it out first");
    }
  }
  return { block, wrap, foreign };
}

/** The text as lines that keep their own endings, without the byte order mark. */
function split(text: string) {
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  const parts = text.slice(bom.length).split(/(?<=\n)/);
  const crlf = parts.filter((part) => part.endsWith("\r\n")).length;
  const lf = parts.filter((part) => part.endsWith("\n")).length - crlf;
  const lines = parts.map((part) => part.replace(/\r?\n$/, ""));
  return { bom, parts, lines, eol: crlf > lf ? "\r\n" : "\n" };
}

/** Adds the block at the end, or replaces it where it is. `keep` wraps it for ai-badger. */
export function upsertRules(text: string, options: RulesOptions = {}): UpsertResult {
  const { bom, parts, lines, eol } = split(text);
  const { block, wrap, foreign } = read(lines);
  if (foreign !== undefined) return { kind: "present", found: foreign };

  const body = rulesBlock(options.projectId).split("\n");
  const wrapped = (options.keep && !wrap
    ? ["<!-- ai-badger:keep-start -->", ...body, "<!-- ai-badger:keep-end -->"]
    : body).join(eol);

  let next: string;
  if (block) {
    const ending = parts[block.last]!.slice(lines[block.last]!.length);
    next = parts.slice(0, block.first).join("") + wrapped + ending + parts.slice(block.last + 1).join("");
  } else {
    let end = lines.length;
    while (end > 0 && !lines[end - 1]) end--;
    const before = parts.slice(0, end).join("").replace(/\r?\n$/, "");
    next = (before ? `${before}${eol}${eol}` : "") + wrapped + eol;
  }
  next = bom + next;
  return next === text ? { kind: "unchanged" } : { kind: "changed", text: next };
}

/** Removes the block and the keep markers that held only the block. */
export function removeRules(text: string): RemoveResult {
  const { bom, parts, lines } = split(text);
  const { block, wrap } = read(lines);
  if (!block) return { kind: "unchanged" };

  const { first, last } = wrap ?? block;
  let end = first;
  while (end > 0 && !lines[end - 1]!.trim()) end--;
  let start = last + 1;
  while (start < lines.length && !lines[start]!.trim()) start++;
  const before = parts.slice(0, end).join("");
  const after = parts.slice(start).join("");
  // One blank line stays between the two sides, as it was written above the block.
  const gap = before && after ? parts[end - 1]!.slice(lines[end - 1]!.length) : "";
  return { kind: "changed", text: bom + before + gap + after };
}
