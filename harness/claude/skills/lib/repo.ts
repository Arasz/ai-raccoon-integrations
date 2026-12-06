// Where the current repository is and what ai-raccoon knows it by.
import { basename, dirname, resolve } from "node:path";

export type Repo = {
  /** Top of this checkout; the start directory outside git. */
  top: string;
  /** Top of the main checkout, which differs from `top` in a linked worktree. */
  main: string;
  name: string;
};

function git(cwd: string, ...args: string[]): string | undefined {
  // An inherited GIT_DIR would answer for another repository.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
  try {
    const done = Bun.spawnSync(["git", "-C", cwd, ...args], { env, stderr: "ignore" });
    return done.exitCode === 0 ? done.stdout.toString().trim() || undefined : undefined;
  } catch {
    return undefined;
  }
}

export function findRepo(dir: string): Repo {
  const start = resolve(dir);
  const top = git(start, "rev-parse", "--show-toplevel");
  // The common git directory is shared by all worktrees, so a worktree folder never names the project.
  const common = git(start, "rev-parse", "--path-format=absolute", "--git-common-dir");
  if (!top || !common) return { top: start, main: start, name: basename(start) };

  if (basename(common) === ".git") return { top, main: dirname(common), name: basename(dirname(common)) };
  // Submodules and bare repositories keep git data elsewhere; the origin URL names them.
  const origin = git(start, "remote", "get-url", "origin");
  const name = basename((origin ?? common).replace(/\/+$/, "").replace(/^.*:/, "")).replace(/\.git$/, "");
  return { top, main: top, name };
}
