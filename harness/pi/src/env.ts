import { withRaccoonEnv, type Env } from "../../../common/src/rag/env.ts";

/** Live process env with `RACCOON_RAG_*` names filled into the legacy names. Read per call, never cached. */
export function liveEnv(): Env {
	return withRaccoonEnv(process.env);
}
