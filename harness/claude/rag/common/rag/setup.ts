/** Project setup for raccoon-rag: turn off ai-badger's memory-context hook so the context is not injected twice. */

type Json = Record<string, unknown>;

export interface SetupResult {
	shared: Json;
	local: Json;
	/** How many ai-badger hook entries were removed from the shared settings. */
	removed: number;
	changed: boolean;
}

const BADGER_HOOK = "memory_context_hook.py";
const SWITCH = "AI_BADGER_MEMORY_CONTEXT";

function isObject(value: unknown): value is Json {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Returns copies of both settings objects: the ai-badger hook entry gone from `.claude/settings.json`,
 * `AI_BADGER_MEMORY_CONTEXT=0` in `.claude/settings.local.json`. The env switch also covers the copy that
 * the ai-badger plugin manifest registers, which this cannot remove. Idempotent.
 */
export function applySetup(shared: Json, local: Json): SetupResult {
	const nextShared = structuredClone(shared);
	const nextLocal = structuredClone(local);
	let removed = 0;

	const hooks = nextShared["hooks"];
	if (isObject(hooks) && Array.isArray(hooks["UserPromptSubmit"])) {
		const groups: unknown[] = [];
		for (const group of hooks["UserPromptSubmit"] as unknown[]) {
			if (!isObject(group) || !Array.isArray(group["hooks"])) {
				groups.push(group);
				continue;
			}
			const kept = (group["hooks"] as unknown[]).filter((hook) => {
				const isBadger = isObject(hook) && typeof hook["command"] === "string" && hook["command"].includes(BADGER_HOOK);
				if (isBadger) removed += 1;
				return !isBadger;
			});
			if (kept.length > 0) groups.push({ ...group, hooks: kept });
		}
		if (groups.length > 0) hooks["UserPromptSubmit"] = groups;
		else delete hooks["UserPromptSubmit"];
	}

	const env = isObject(nextLocal["env"]) ? nextLocal["env"] : {};
	const envChanged = env[SWITCH] !== "0" || nextLocal["env"] !== env;
	nextLocal["env"] = { ...env, [SWITCH]: "0" };

	return { shared: nextShared, local: nextLocal, removed, changed: removed > 0 || envChanged };
}
