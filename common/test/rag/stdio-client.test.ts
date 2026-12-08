import { describe, expect, test } from "bun:test";
import { RacmemStdioClient, type Child, type SpawnPort } from "../../src/rag/stdio-client.ts";

class FakeChild implements Child {
	written: string[] = [];
	stopped = false;
	alive = true;
	emitOut: (t: string) => void = () => {};
	private exitCb: () => void = () => {};
	private errCb: (e: Error) => void = () => {};
	write(line: string): void {
		this.written.push(line);
	}
	onStdout(cb: (t: string) => void): void {
		this.emitOut = cb;
	}
	onExit(cb: () => void): void {
		this.exitCb = cb;
	}
	onError(cb: (e: Error) => void): void {
		this.errCb = cb;
	}
	terminate(): void {
		this.stopped = true;
		this.alive = false;
	}
	isAlive(): boolean {
		return this.alive;
	}
	reply(msg: object): void {
		this.emitOut(`${JSON.stringify(msg)}\n`);
	}
	die(): void {
		this.alive = false;
		this.exitCb();
	}
	fail(e: Error): void {
		this.errCb(e);
	}
	sent(): { jsonrpc?: string; id?: number; method?: string; params?: unknown }[] {
		return this.written.map((l) => JSON.parse(l));
	}
}

function setup() {
	const children: FakeChild[] = [];
	const bins: string[] = [];
	const spawn: SpawnPort = (bin) => {
		bins.push(bin);
		const c = new FakeChild();
		children.push(c);
		return c;
	};
	return { children, bins, client: new RacmemStdioClient("racmem-bin", spawn) };
}

describe("RacmemStdioClient", () => {
	test("spawns the bare binary and handshakes before the first call", async () => {
		const { children, bins, client } = setup();
		const init = client.initialize();
		const c = children[0]!;
		expect(bins).toEqual(["racmem-bin"]);
		expect(c.sent()[0]).toMatchObject({
			method: "initialize",
			params: { protocolVersion: "2025-11-25" },
		});
		c.reply({ id: c.sent()[0]!.id, result: {} });
		await init;
		expect(c.sent()[1]).toEqual({ jsonrpc: "2.0", method: "notifications/initialized" });
	});

	test("call resolves with the first text part of the reply", async () => {
		const { children, client } = setup();
		const p = client.call("query", { q: "x" }, 1000);
		const c = children[0]!;
		const req = c.sent()[0]!;
		expect(req).toMatchObject({ method: "tools/call", params: { name: "query", arguments: { q: "x" } } });
		c.reply({ id: req.id, result: { content: [{ type: "text", text: "hello" }] } });
		expect(await p).toBe("hello");
	});

	test("call prefers structuredContent when the reply also has text", async () => {
		const { children, client } = setup();
		const p = client.call("query", {}, 1000);
		const c = children[0]!;
		const req = c.sent()[0]!;
		c.reply({
			id: req.id,
			result: {
				content: [{ type: "text", text: "legacy text" }],
				structuredContent: { data: { results: [{ hash: "h1" }] } },
			},
		});
		expect(await p).toBe('{"data":{"results":[{"hash":"h1"}]}}');
	});

	test("call resolves structuredContent when the reply has no text", async () => {
		const { children, client } = setup();
		const p = client.call("query", {}, 1000);
		const c = children[0]!;
		const req = c.sent()[0]!;
		c.reply({ id: req.id, result: { structuredContent: { data: { results: [] } } } });
		expect(await p).toBe('{"data":{"results":[]}}');
	});

	test("replies demux by id when calls overlap", async () => {
		const { children, client } = setup();
		const a = client.call("query", {}, 1000);
		const b = client.call("query", {}, 1000);
		const c = children[0]!;
		const [ra, rb] = c.sent();
		c.reply({ id: rb!.id, result: { content: [{ type: "text", text: "B" }] } });
		c.reply({ id: ra!.id, result: { content: [{ type: "text", text: "A" }] } });
		expect([await a, await b]).toEqual(["A", "B"]);
	});

	test("a reply split across chunks is framed by newline", async () => {
		const { children, client } = setup();
		const p = client.call("query", {}, 1000);
		const c = children[0]!;
		const line = JSON.stringify({ id: c.sent()[0]!.id, result: { content: [{ type: "text", text: "ok" }] } });
		c.emitOut(line.slice(0, 10));
		c.emitOut(`${line.slice(10)}\nnot json\n`);
		expect(await p).toBe("ok");
	});

	test("a JSON-RPC error rejects", async () => {
		const { children, client } = setup();
		const p = client.call("query", {}, 1000);
		const c = children[0]!;
		c.reply({ id: c.sent()[0]!.id, error: { message: "nope" } });
		await expect(p).rejects.toThrow("racmem: nope");
	});

	test("a call times out and rejects", async () => {
		const { client } = setup();
		await expect(client.call("query", {}, 5)).rejects.toThrow("timed out after 5ms");
	});

	test("child exit rejects in-flight calls and the next call respawns", async () => {
		const { children, client } = setup();
		const p = client.call("query", {}, 1000);
		children[0]!.die();
		await expect(p).rejects.toThrow("child exited");
		void client.call("query", {}, 5).catch(() => {});
		expect(children).toHaveLength(2);
	});

	test("a spawn error rejects in-flight calls", async () => {
		const { children, client } = setup();
		const p = client.call("query", {}, 1000);
		children[0]!.fail(new Error("ENOENT"));
		await expect(p).rejects.toThrow("ENOENT");
	});

	test("stop ends the child and rejects in-flight calls", async () => {
		const { children, client } = setup();
		const p = client.call("query", {}, 1000);
		client.stop();
		expect(children[0]!.stopped).toBe(true);
		await expect(p).rejects.toThrow("stopped");
	});

	test("an exit from a retired child does not touch the replacement", async () => {
		const { children, client } = setup();
		const first = client.call("query", {}, 1000);
		client.stop();
		await expect(first).rejects.toThrow("stopped");
		const second = client.call("query", {}, 1000);
		expect(children).toHaveLength(2);
		children[0]!.die();
		const c = children[1]!;
		c.reply({ id: c.sent()[0]!.id, result: { content: [{ type: "text", text: "B" }] } });
		expect(await second).toBe("B");
		expect(client.isAlive()).toBe(true);
	});

	test("a malformed reply rejects instead of hanging", async () => {
		const { children, client } = setup();
		const p = client.call("query", {}, 1000);
		const c = children[0]!;
		c.reply({ id: c.sent()[0]!.id, result: { content: {} } });
		await expect(p).rejects.toThrow("malformed");
		c.emitOut("null\n");
	});
});
