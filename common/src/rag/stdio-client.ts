/**
 * Minimal MCP client over a stdio pipe to the `ai-raccoon` proxy child. The process is an injected
 * port, so this file holds no process access: each harness supplies the real spawner.
 * Initialize is memoized and dropped on any restart. Concurrent calls demux by id.
 * Every failure is an Error to the caller, which skips enrichment.
 */

/** One running child process, as the client needs it. */
export interface Child {
	write(line: string): void;
	onStdout(cb: (text: string) => void): void;
	onExit(cb: () => void): void;
	onError(cb: (error: Error) => void): void;
	terminate(): void;
	isAlive(): boolean;
}

/** Starts the bare `ai-raccoon` binary (proxy transport, no arguments) and returns the child. */
export type SpawnPort = (bin: string) => Child;

interface Pending {
	resolve: (value: string) => void;
	reject: (error: Error) => void;
	timer: ReturnType<typeof setTimeout>;
}

const INIT_TIMEOUT_MS = 15_000;

function asError(error: unknown): Error {
	return error instanceof Error ? error : new Error(String(error));
}

export class RaccoonStdioClient {
	private child: Child | null = null;
	private seq = 0;
	private readonly pending = new Map<number, Pending>();
	private buffer = "";
	private initPromise: Promise<void> | null = null;

	constructor(
		private readonly bin: string,
		private readonly spawn: SpawnPort,
		private readonly clientName = "raccoon-rag",
	) {}

	isAlive(): boolean {
		return this.child?.isAlive() ?? false;
	}

	private rejectAll(error: Error): void {
		for (const call of this.pending.values()) {
			clearTimeout(call.timer);
			call.reject(error);
		}
		this.pending.clear();
	}

	private ensureStarted(): Child {
		if (this.child) return this.child;
		const child = this.spawn(this.bin);
		this.child = child;
		child.onStdout((text) => this.onData(text));
		child.onExit(() => {
			if (this.child !== child) return; // a retired child must not touch its replacement
			this.child = null;
			this.initPromise = null;
			this.rejectAll(new Error("ai-raccoon child exited"));
		});
		child.onError((error) => {
			if (this.child !== child) return;
			this.child = null;
			this.initPromise = null;
			this.rejectAll(asError(error));
		});
		return child;
	}

	private onData(text: string): void {
		this.buffer += text;
		for (;;) {
			const nl = this.buffer.indexOf("\n");
			if (nl < 0) return;
			const line = this.buffer.slice(0, nl).trim();
			this.buffer = this.buffer.slice(nl + 1);
			if (line) this.onLine(line);
		}
	}

	private onLine(line: string): void {
		let parsed: unknown;
		try {
			parsed = JSON.parse(line);
		} catch {
			return; // a non-JSON line on stdout: keep framing on later lines
		}
		if (typeof parsed !== "object" || parsed === null) return;
		const msg = parsed as { id?: unknown; result?: unknown; error?: { message?: string } };
		if (typeof msg.id !== "number") return;
		const call = this.pending.get(msg.id);
		if (!call) return;
		this.pending.delete(msg.id);
		clearTimeout(call.timer);
		if (msg.error) {
			call.reject(new Error(`ai-raccoon: ${msg.error.message ?? "unknown error"}`));
			return;
		}
		const content = (msg.result as { content?: unknown } | null | undefined)?.content;
		if (content !== undefined && !Array.isArray(content)) {
			call.reject(new Error("ai-raccoon: malformed reply (content is not a list)"));
			return;
		}
		const textPart = (content as Array<{ type?: string; text?: string }> | undefined)?.find(
			(part) => part?.type === "text" && typeof part.text === "string",
		)?.text;
		// No text envelope resolves raw, so downstream sees "no data" instead of a rejected handshake.
		call.resolve(textPart ?? JSON.stringify(msg.result ?? null));
	}

	private request(method: string, params: unknown, timeoutMs: number, timeoutMessage: string): Promise<string> {
		const id = ++this.seq;
		const result = new Promise<string>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new Error(timeoutMessage));
			}, timeoutMs);
			this.pending.set(id, { resolve, reject, timer });
		});
		try {
			// One synchronous write per message, so concurrent ids cannot interleave on the pipe.
			this.ensureStarted().write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
		} catch (error) {
			const call = this.pending.get(id);
			if (call) {
				this.pending.delete(id);
				clearTimeout(call.timer);
				call.reject(asError(error));
			}
		}
		return result;
	}

	/** Handshake, memoized: overlapping turns share one initialize; a failure or restart drops the memo. */
	initialize(): Promise<void> {
		this.initPromise ??= this.doInitialize().catch((error) => {
			this.initPromise = null;
			throw error;
		});
		return this.initPromise;
	}

	private async doInitialize(): Promise<void> {
		await this.request(
			"initialize",
			{ protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: this.clientName, version: "1.0.0" } },
			INIT_TIMEOUT_MS,
			"ai-raccoon initialize timed out",
		);
		this.child?.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
	}

	/** Raw `tools/call`: safe for concurrent use. Resolves with the reply's first text part. */
	call(tool: string, args: Record<string, unknown>, timeoutMs: number): Promise<string> {
		return this.request("tools/call", { name: tool, arguments: args }, timeoutMs, `ai-raccoon ${tool} timed out after ${timeoutMs}ms`);
	}

	stop(): void {
		this.initPromise = null;
		try {
			this.child?.terminate();
		} catch {
			// already gone
		}
		this.child = null;
		this.rejectAll(new Error("ai-raccoon client stopped"));
	}
}
