/** Paired gate: keep a candidate only when its per-row wins over losses exceed chance (sign test, z of 1). */
export function accepts(current: number[], candidate: number[]): boolean {
  if (current.length !== candidate.length) throw new Error("gate needs the same rows for both prompts");
  const wins = candidate.filter((s, i) => s > current[i]!).length;
  const losses = candidate.filter((s, i) => s < current[i]!).length;
  return wins - losses > Math.sqrt(wins + losses);
}
