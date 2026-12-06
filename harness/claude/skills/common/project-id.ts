/** What one `ai-raccoon` run produced. */
export type CliResult = { code: number; stdout: string; stderr: string };

/** The three `ai-raccoon project id` verbs; the caller does the process work. */
export type ProjectIdCli = {
  check(id: string): Promise<CliResult>;
  getByName(name: string): Promise<CliResult>;
  register(id: string, name: string): Promise<CliResult>;
};

export type FileIdState = { id: string; status: "unknown" | "retired" | "unusable" };

export type Resolution =
  | { kind: "resolved"; projectId: string; source: "file" | "name"; fileId?: FileIdState }
  | { kind: "registered"; projectId: string; already: boolean; fileId?: FileIdState }
  | { kind: "unregistered"; name: string; fileId?: FileIdState }
  | { kind: "ambiguous"; name: string; candidates: string[] }
  | { kind: "error"; code: number; message: string };

export type ResolveInput = {
  /** Content of `.ai-badger/project-id`, if the file exists. */
  fileId?: string;
  repoName: string;
  register: boolean;
  newId: () => string;
};

const UNKNOWN = 18;
const SEVERAL = 19;
const SAFE_ID = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function lines(text: string): string[] {
  return text.split("\n").map((line) => line.trimEnd()).filter(Boolean);
}

/** stderr without the `info:`-style log blocks (a level line and its indented lines). */
export function errorText(stderr: string): string {
  const kept: string[] = [];
  let inLog = false;
  for (const line of lines(stderr)) {
    if (/^(trce|dbug|info|warn): /.test(line)) inLog = true;
    else if (!(inLog && /^\s/.test(line))) {
      inLog = false;
      kept.push(line);
    }
  }
  return kept.join("\n");
}

/** The text after one of `prefixes` on a stdout line. */
function value(result: CliResult, ...prefixes: string[]): string | undefined {
  for (const line of lines(result.stdout)) {
    const prefix = prefixes.find((candidate) => line.startsWith(candidate));
    if (prefix !== undefined) return line.slice(prefix.length);
  }
  return undefined;
}

function failure(result: CliResult): Resolution {
  const message = errorText(result.stderr) || result.stdout.trim() || "no output";
  return { kind: "error", code: result.code, message };
}

/**
 * Finds the project id: the file id when ai-raccoon knows it, else the id registered under the
 * repository name. Registers only when `register` is set and neither exists.
 */
export async function resolveProjectId(input: ResolveInput, cli: ProjectIdCli): Promise<Resolution> {
  const id = input.fileId?.trim();
  let fileId: FileIdState | undefined;

  if (id) {
    if (!SAFE_ID.test(id)) fileId = { id, status: "unusable" };
    else {
      const check = await cli.check(id);
      if (check.code === 0) {
        const canonical = value(check, "known ");
        return canonical ? { kind: "resolved", projectId: canonical, source: "file" } : failure(check);
      }
      if (check.code !== UNKNOWN) return failure(check);
      fileId = { id, status: value(check, "retired ") ? "retired" : "unknown" };
    }
  }
  const stale = fileId ? { fileId } : {};

  const found = await cli.getByName(input.repoName);
  if (found.code === 0) {
    const [projectId] = lines(found.stdout);
    return projectId ? { kind: "resolved", projectId, source: "name", ...stale } : failure(found);
  }
  if (found.code === SEVERAL) {
    const candidates = lines(errorText(found.stderr)).filter((line) => SAFE_ID.test(line));
    return { kind: "ambiguous", name: input.repoName, candidates };
  }
  if (found.code !== UNKNOWN) return failure(found);
  if (!input.register) return { kind: "unregistered", name: input.repoName, ...stale };

  const wanted = fileId?.status === "unknown" && UUID.test(fileId.id) ? fileId.id : input.newId();
  const done = await cli.register(wanted, input.repoName);
  if (done.code !== 0) return failure(done);
  const added = value(done, "registered ");
  const projectId = added ?? value(done, "already registered ");
  if (!projectId) return failure(done);
  return { kind: "registered", projectId, already: !added, ...(projectId === fileId?.id ? {} : stale) };
}
