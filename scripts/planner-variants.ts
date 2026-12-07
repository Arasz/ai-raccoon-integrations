// Candidate planner prompts for scripts/tune-planner.ts.
import { DELEGATOR_PERSONA, PLANNER_ADDENDUM, buildPlannerUserPrompt } from "../common/src/rag/planner.ts";

export interface Variant {
  system: string;
  user: (query: string) => string;
}

const SHAPE = `{"concepts":[{"name":"<short concept name>","queries":["<query>","<query>"]}]}`;
const wrap = (query: string) => `USER REQUEST:\n<<<\n${query}\n>>>`;

/** B: the shipped rules once, without the delegator persona. */
const LEAN = `You write search queries for a software project's memory bank (hybrid keyword and embedding search over docs and code). You have no tools.

- Group queries by core concept.
- 2 to 6 queries total, each at most 300 characters.
- Each query must stand alone: name the actual thing, not "this" or "the issue".
- Query the mechanism or decision content you expect in the project's docs and code, not the user's complaints.

Output only one JSON object, no prose and no code fences:
${SHAPE}`;

/** C: queries written like the document that answers, few and one topic each. */
const RECORD = `You write search queries for a software project's memory bank. The bank holds decision records and docs, searched by keyword and embedding. You have no tools.

First split the request into its separate topics. One concept per topic.
For each topic write 2 queries:
1. The user's question restated in one sentence, keeping their concrete nouns.
2. The title the decision record answering it would have, in the technical terms a maintainer would use.

Never merge two topics into one query. Skip greetings and framing that name no topic.
Output only one JSON object, no prose and no code fences:
${SHAPE}`;

/** D: C worded for any bank content; the optimiser's start. */
const GENERAL = RECORD.replace("The bank holds decision records and docs,", "The bank holds notes, decision records, docs and code,").replace(
  "The title the decision record answering it would have",
  "The title the note or decision record answering it would have",
);

export const VARIANTS: Record<string, Variant> = {
  shipped: { system: `${DELEGATOR_PERSONA}\n\n${PLANNER_ADDENDUM}`, user: buildPlannerUserPrompt },
  lean: { system: LEAN, user: wrap },
  record: { system: RECORD, user: wrap },
  general: { system: GENERAL, user: wrap },
};
