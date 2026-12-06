// Installs the plugin from this repository's marketplace into an empty Claude config directory and
// runs the installed helper scripts from the plugin cache. Needs the claude CLI, no credentials.
import { Glob } from "bun";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cleanEnv, sandbox } from "../test/helpers.ts";

const config = mkdtempSync(join(tmpdir(), "raccoon-config-"));
const box = sandbox();
const env = cleanEnv({ CLAUDE_CONFIG_DIR: config });

function claude(...args: string[]) {
  const done = Bun.spawnSync(["claude", ...args], { env, stdout: "inherit", stderr: "inherit" });
  if (done.exitCode !== 0) throw new Error(`claude ${args.join(" ")} failed`);
}

function expect(name: string, result: { code: number; out: string; err: string }, text: string) {
  if (result.code !== 0 || !result.out.includes(text)) {
    throw new Error(`${name}: exit ${result.code}\n${result.out}${result.err}`);
  }
  console.log(`ok: ${name}`);
}

try {
  claude("plugin", "marketplace", "add", join(import.meta.dir, ".."));
  claude("plugin", "install", "raccoon@ai-raccoon-integrations");

  const cache = join(config, "plugins", "cache");
  const installed = (name: string) => {
    const [found] = new Glob(`**/skills/${name}/scripts/${name}.ts`).scanSync({ cwd: cache, absolute: true });
    if (!found) throw new Error(`${name}.ts is not in ${cache}`);
    console.log(`installed: ${dirname(found).slice(config.length)}`);
    return found;
  };

  expect(
    "project-id from the cache",
    box.run(installed("project-id"), [], { "project id get": [{ stdout: "example-repo\n" }] }),
    "projectId: example-repo",
  );
  expect(
    "project-id alias from the cache",
    box.run(installed("project-id"), ["alias", "old-id", "example-repo", "--data-root", box.dataRoot], {
      "repair project-ids --diagnose": [{ stdout: "diagnosed\n" }],
    }),
    "diagnosed",
  );
  box.put("example-repo/.ai-badger/CLAUDE.md", "# Example\n");
  expect(
    "agent-rules from the cache",
    box.run(installed("agent-rules"), ["--project-id", "example-repo", "--write"]),
    "written",
  );
} finally {
  rmSync(config, { recursive: true, force: true });
  rmSync(box.root, { recursive: true, force: true });
}
