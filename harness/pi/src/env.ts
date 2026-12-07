import { withRacmemEnv, type Env } from "../../../common/src/rag/env.ts";

/** Live process env with `RACMEM_RAG_*` names filled into the legacy names. Read per call, never cached. */
export function liveEnv(): Env {
	return withRacmemEnv(process.env);
}
