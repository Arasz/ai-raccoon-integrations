import { mkdirSync, mkdtempSync, readFileSync, existsSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const plugin = join(import.meta.dir, "..", "harness", "claude", "skills");
const fakeCli = join(import.meta.dir, "fake", "ai-raccoon");

export type Scenario = Record<string, { code?: number; stdout?: string; stderr?: string }[]>;

/** A temp directory with a git repository `example-repo` and an empty data root. */
export function sandbox() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "raccoon-")));
  const repo = join(root, "example-repo");
  const dataRoot = join(root, "data");
  const config = join(root, "config");
  for (const dir of [repo, dataRoot, config]) mkdirSync(dir);
  const env = cleanEnv({ HOME: root, CLAUDE_CONFIG_DIR: config, AI_RACCOON_BIN: fakeCli });
  git(repo, "init", "-q");
  git(repo, "-c", "user.name=t", "-c", "user.email=t@invalid", "commit", "-q", "--allow-empty", "-m", "init");
  const log = join(root, "calls.log");

  return {
    root,
    repo,
    dataRoot,
    config,
    put(path: string, text: string) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    },
    read: (path: string) => readFileSync(join(root, path), "utf8"),
    exists: (path: string) => existsSync(join(root, path)),
    calls: () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as string[]) : []),
    run(script: string, args: string[], scenario: Scenario = {}, cwd = repo) {
      writeFileSync(join(root, "scenario.json"), JSON.stringify(scenario));
      const done = Bun.spawnSync(["bun", script, ...args], {
        cwd,
        env: { ...env, FAKE_SCENARIO: join(root, "scenario.json"), FAKE_LOG: log },
      });
      return { code: done.exitCode, out: done.stdout.toString(), err: done.stderr.toString() };
    },
  };
}

export function cleanEnv(extra: Record<string, string>): Record<string, string> {
  const kept = Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"));
  return { ...(Object.fromEntries(kept) as Record<string, string>), ...extra };
}

export function git(cwd: string, ...args: string[]) {
  const done = Bun.spawnSync(["git", "-C", cwd, ...args], { env: cleanEnv({}) });
  if (done.exitCode !== 0) throw new Error(done.stderr.toString());
}
