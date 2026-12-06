/** The `project-id-map.json` that `ai-raccoon repair project-ids` reads. Keys are case-sensitive. */
export type AliasMap = {
  Aliases: { Alias: string; Canonical: string }[];
  Canonicals: string[];
  Dropped: string[];
};

const RESERVED = "shared";

function parse(text: string): AliasMap {
  const map = JSON.parse(text) as Partial<AliasMap> | null;
  const strings = (list: unknown) => Array.isArray(list) && list.every((item) => typeof item === "string");
  if (
    !map ||
    !Array.isArray(map.Aliases) ||
    !map.Aliases.every((entry) => typeof entry?.Alias === "string" && typeof entry.Canonical === "string") ||
    !strings(map.Canonicals) ||
    !strings(map.Dropped)
  ) {
    throw new Error("the alias map needs the arrays Aliases[{Alias,Canonical}], Canonicals and Dropped");
  }
  return map as AliasMap;
}

/**
 * Returns the map text with `alias` folding into `canonical`. Returns `text` itself when the entry
 * is already there. Throws instead of changing what another entry means.
 */
export function addAlias(text: string | undefined, alias: string, canonical: string): string {
  const map: AliasMap = text === undefined ? { Aliases: [], Canonicals: [], Dropped: [] } : parse(text);

  if (!alias.trim() || !canonical.trim()) throw new Error("an id must not be blank");
  if (alias === canonical) throw new Error("an id cannot be an alias of itself");
  if (alias === RESERVED || canonical === RESERVED) throw new Error(`'${RESERVED}' cannot be aliased`);

  const existing = map.Aliases.find((entry) => entry.Alias === alias);
  if (existing) {
    if (existing.Canonical !== canonical) throw new Error(`'${alias}' is already an alias of '${existing.Canonical}'`);
    if (text !== undefined) return text;
  }
  if (map.Aliases.some((entry) => entry.Alias === canonical)) throw new Error(`'${canonical}' is itself an alias`);
  if (map.Aliases.some((entry) => entry.Canonical === alias)) throw new Error(`other ids are aliases of '${alias}'`);
  if (map.Canonicals.includes(alias)) throw new Error(`'${alias}' is listed as canonical`);
  if (map.Dropped.includes(canonical)) throw new Error(`'${canonical}' is listed as dropped`);

  map.Aliases.push({ Alias: alias, Canonical: canonical });
  if (!map.Canonicals.includes(canonical)) map.Canonicals.push(canonical);
  map.Dropped = map.Dropped.filter((id) => id !== alias);
  return `${JSON.stringify(map, null, 2)}\n`;
}
