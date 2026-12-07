// Finds, registers or aliases the racmem project id of a repository.
//   project-id.ts [--dir <path>] [--name <repository>] [--register]
//   project-id.ts alias <alias> <winner> [--write] [--apply]
// Common: [--data-root <path>] [--port <n>] [--bin <racmem>]
import { constants, copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { addAlias } from "../../../common/alias-map.ts";
import { type CliResult, type ProjectIdCli, resolveProjectId } from "../../../common/project-id.ts";
import { findRepo } from "../../../lib/repo.ts";

type Run = (...args: string[]) => Promise<CliResult>;

function options(argv: string[]) {
  return parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      dir: { type: "string" },
      name: { type: "string" },
      register: { type: "boolean" },
      write: { type: "boolean" },
      apply: { type: "boolean" },
      "data-root": { type: "string" },
      port: { type: "string" },
      bin: { type: "string" },
    },
  });
}

type Values = ReturnType<typeof options>["values"];

function runner(values: Values): Run {
  // racmem is the public command from 4.0.0; racmem is the legacy name of the same tool.
  const tools = join(homedir(), ".dotnet", "tools");
  const installed = [join(tools, "racmem"), join(tools, "racmem")].find((path) => existsSync(path)) ?? join(tools, "racmem");
  const bin = values.bin ?? process.env.RACMEM_BIN ?? Bun.which("racmem") ?? Bun.which("racmem") ?? installed;
  // Global options go before the verb. --quiet drops log lines and keeps the result line.
  const globals = ["--quiet"];
  if (values["data-root"]) globals.push("--data-root", resolve(values["data-root"]));
  if (values.port) globals.push("--port", values.port);

  return async (...args) => {
    let child;
    try {
      child = Bun.spawn([bin, ...globals, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    } catch (error) {
      throw new Error(`cannot run '${bin}': ${(error as Error).message}. Install racmem or pass --bin.`);
    }
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { code, stdout, stderr };
  };
}

async function find(values: Values, run: Run): Promise<number> {
  const repo = findRepo(values.dir ?? process.cwd());
  const idFile = [repo.top, repo.main].map((top) => join(top, ".ai-badger", "project-id")).find((path) => existsSync(path));
  const cli: ProjectIdCli = {
    check: (id) => run("project", "id", "check", id),
    getByName: (name) => run("project", "id", "get", `--name=${name}`),
    register: (id, name) => run("project", "id", "register", id, `--name=${name}`),
  };
  const name = values.name ?? repo.name;
  const result = await resolveProjectId(
    {
      repoName: name,
      register: values.register ?? false,
      newId: () => crypto.randomUUID(),
      fileId: idFile && readFileSync(idFile, "utf8"),
    },
    cli,
  );

  console.log(`repository: ${name}`);
  const stale = "fileId" in result ? result.fileId : undefined;
  if (stale) console.log(`note: .ai-badger/project-id holds '${stale.id}', which is ${stale.status} to racmem.`);

  switch (result.kind) {
    case "resolved":
      console.log(`projectId: ${result.projectId}`);
      console.log(`source: ${result.source === "file" ? ".ai-badger/project-id" : "repository name"}`);
      return 0;
    case "registered":
      console.log(`projectId: ${result.projectId}`);
      console.log(result.already ? "already registered" : "registered now");
      return 0;
    case "unregistered":
      console.log(`not registered: no project is registered under '${result.name}'.`);
      console.log("Run again with --register to register one, or make an alias if memory is under another id.");
      return 18;
    case "ambiguous":
      console.log(`several projects are registered under '${result.name}'; ask which one is meant:`);
      for (const id of result.candidates) console.log(`  ${id}`);
      return 19;
    case "error":
      console.error(`project-id: racmem exit ${result.code}: ${result.message}`);
      return 1;
  }
}

/** The id `project id check` answers about, which is the winner when the input is an alias. */
async function checked(run: Run, id: string) {
  const result = await run("project", "id", "check", id);
  const match = /^(known|unknown|retired) (.+)$/m.exec(result.stdout);
  if (!match || (result.code !== 0 && result.code !== 18)) {
    throw new Error(`cannot check '${id}': exit ${result.code}: ${result.stderr.trim() || result.stdout.trim()}`);
  }
  return { status: match[1]!, id: match[2]!.trim() };
}

async function alias(from: string, to: string, values: Values, run: Run): Promise<number> {
  const dataRoot = resolve(values["data-root"] ?? join(homedir(), ".ai-raccoon"));
  const mapPath = join(dataRoot, "project-id-map.json");
  const before = existsSync(mapPath) ? readFileSync(mapPath, "utf8") : undefined;
  const after = addAlias(before, from, to);
  const write = values.write || values.apply;

  if (values.apply) {
    // Applying runs the whole map, and a Dropped id loses its entries.
    if ((JSON.parse(after) as { Dropped: string[] }).Dropped.length > 0) {
      throw new Error(`${mapPath} has Dropped ids, and applying deletes their entries. Review the map and run 'racmem repair project-ids --apply' yourself.`);
    }
    const winner = await checked(run, to);
    if (winner.status !== "known" || winner.id !== to) {
      throw new Error(`the winner '${to}' must be a known project id; check says '${winner.status} ${winner.id}'`);
    }
    if ((await checked(run, from)).id === to) {
      console.log(`alias active: '${from}' already resolves to '${to}'.`);
      return 0;
    }
  }

  console.log(`entry: ${JSON.stringify({ Alias: from, Canonical: to })}`);
  console.log(`map: ${mapPath}`);
  const scratch = mkdtempSync(join(tmpdir(), "racmem-map-"));
  try {
    let planned = mapPath;
    if (write) {
      if (after !== before) {
        // An earlier backup may be the only copy of the map as the user wrote it.
        const backup = existsSync(`${mapPath}.bak`) ? `${mapPath}.${Date.now()}.bak` : `${mapPath}.bak`;
        if (before !== undefined) copyFileSync(mapPath, backup, constants.COPYFILE_EXCL);
        writeFileSync(`${mapPath}.tmp`, after);
        renameSync(`${mapPath}.tmp`, mapPath);
        console.log(before === undefined ? "written" : `written; the old map is in ${backup}`);
      } else console.log("already in the map");
    } else {
      planned = join(scratch, "project-id-map.json");
      writeFileSync(planned, after);
      console.log(after);
      console.log("not written: --write saves the map, --apply also folds the ids.");
    }

    const diagnosis = await run("repair", "project-ids", "--diagnose", "--map", planned);
    process.stdout.write(diagnosis.stdout);
    if (diagnosis.code !== 0) {
      console.error(`project-id: diagnose exit ${diagnosis.code}: ${diagnosis.stderr.trim()}`);
      return 1;
    }
    if (!values.apply) return 0;

    const applied = await run("repair", "project-ids", "--apply", "--map", mapPath);
    process.stdout.write(applied.stdout);
    if (applied.code !== 0) console.error(`project-id: apply exit ${applied.code}: ${applied.stderr.trim()}`);

    if ((await checked(run, from)).id === to) {
      console.log(`alias active: '${from}' resolves to '${to}'.`);
      return applied.code === 0 ? 0 : 1;
    }
    console.log(
      `alias NOT active: '${from}' does not resolve to '${to}'. racmem records the map only when a repair ` +
        "has something to fold, delete or retire, so an id that owns nothing gets no alias. " +
        `For such an id, put '${to}' in .ai-badger/project-id instead.`,
    );
    return 1;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

try {
  const { values, positionals } = options(process.argv.slice(2));
  const run = runner(values);
  const [verb, from, to] = positionals;
  if (verb === undefined) process.exit(await find(values, run));
  if (verb !== "alias" || !from || !to || positionals.length !== 3) {
    throw new Error("usage: project-id.ts [--register] | alias <alias> <winner> [--write] [--apply]; both take [--data-root <path>] [--port <n>]");
  }
  process.exit(await alias(from, to, values, run));
} catch (error) {
  console.error(`project-id: ${(error as Error).message}`);
  process.exit(1);
}
