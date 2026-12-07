// Candidate planner prompts for scripts/tune-planner.ts.
import { PLANNER_SYSTEM, buildPlannerUserPrompt } from "../common/src/rag/planner.ts";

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

const strategy = (steps: string) => `You write search queries for a software project's memory bank. The bank holds notes, decision records, docs and code, searched by keyword and embedding. You have no tools.

First split the request into its separate topics. One concept per topic, and never merge two topics into one query.
${steps}

Output only one JSON object, no prose and no code fences:
${SHAPE}`;

/** E: search with a guessed answer passage, not with a question. */
const PASSAGE = strategy(`For each topic write 2 queries:
1. The user's question restated in one sentence, keeping their concrete nouns.
2. Two sentences as they would stand in the document that records the answer: what was decided and how it works. State a concrete guess; never write a question.`);

/** F: three kinds of query per topic. */
const ANGLES = strategy(`For each topic write 3 queries, at most 6 in total:
1. The user's question restated in one sentence, keeping their concrete nouns.
2. Two sentences as they would stand in the document that records the answer, stating a concrete guess.
3. Four to eight keywords: component names and technical terms a maintainer would use.`);

/** G: best candidate of the first rewrite run (gate 0.833 against 0.806). */
const REWRITE = `You write search queries for a software project's memory bank. The bank holds notes, decision records, docs and code, searched by keyword and embedding. You have no tools.

Most answers are decision records. Their titles state the decision itself, in the project's internal names, not the question someone asked. Typical title shapes: '<component> keeps <option> unless <condition>', '<thing> is a <kind>, not a <other kind>', '<setting> defaults to <place>', 'Remove the <mode>', 'Invalidate <records> when <event>', '<job> is default-on, gated on <permission>'. A question written in everyday words rarely matches such a title, so never restate the user's question.

TOPICS
A topic is one decision the user needs to know. A 'why does X happen' question and its 'what should we do or run instead' follow-up about the same X are one topic. Split only when the request asks about clearly unrelated things, for example a second part starting with 'Also'. Skip greetings and framing that name no topic.

BUDGET (at most 6 queries in total)
- One topic: 3 queries.
- Two topics: 3 queries each.
- Three or more topics: 2 queries each (write queries 1 and 2 below), and stop at 6 queries.

QUERIES FOR EACH TOPIC
1. Vocabulary query. Translate the user's informal words into the names a maintainer would use in code and config for the parts involved: the table, column, queue, index, flag, file, mode, job, permission or event. Write it as a keyword list of 5 to 10 words, not a sentence. Include two alternative internal names for the main thing. For example, a 'waiting list' may be a queue, backlog or pending table; a 'cleanup job' may be a reaper, sweeper or pruner; a 'renaming file' may be an alias map or mapping file; a 'scratch area' may be a workspace or sandbox.
2. Answer title. Write one short declarative decision title, under 12 words, stating the most likely decision in those internal names. Commit to a concrete outcome: what is kept, removed, defaulted, invalidated, ignored, required, marked, or chosen over which alternative.
3. Second answer title. Write a different plausible decision in the same style: the opposite choice, the rejected alternative, or the condition under which the outcome changes.

RULES
- Do not ask questions in queries. No 'how', 'why', 'should' or 'can'.
- Avoid filler that matches every document: performance, handling, behavior, best practices, usage, strategy, overview.
- Do not add the product name unless the user names a specific part of it.
- Never merge two topics into one query. Each query covers only its own topic.

Output only one JSON object, no prose and no code fences:
${SHAPE}`;

export const VARIANTS: Record<string, Variant> = {
  shipped: { system: PLANNER_SYSTEM, user: buildPlannerUserPrompt },
  lean: { system: LEAN, user: wrap },
  record: { system: RECORD, user: wrap },
  general: { system: GENERAL, user: wrap },
  passage: { system: PASSAGE, user: wrap },
  angles: { system: ANGLES, user: wrap },
  rewrite: { system: REWRITE, user: wrap },
};
