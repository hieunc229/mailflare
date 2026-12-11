import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * Bundles TypeScript from the repo and imports it, so a test can use plugin source without a build step.
 * `entry` is module source such as `export { default } from "./packages/plugin-x/src/index.ts";`.
 */
export async function bundle(name, entry) {
	const directory = mkdtempSync(join(root, "node_modules", `mailflare-${name}-`));
	after(() => rmSync(directory, { recursive: true, force: true }));
	await build({
		stdin: { contents: entry, resolveDir: root, sourcefile: `${name}-entry.ts` },
		outfile: join(directory, "entry.mjs"),
		bundle: true, platform: "node", format: "esm", target: "node24",
		tsconfig: join(root, "tsconfig.json"), packages: "external",
	});
	return import(pathToFileURL(join(directory, "entry.mjs")).href);
}

/**
 * A scripted server behind a MailSocket. `respond(chunk, state)` gets every write and returns text to send back
 * (or nothing). `sent` records every write, `greeting` is sent first, `upgraded` counts startTls() calls.
 */
export function fakeSocket({ greeting = "", respond }) {
	const sent = [];
	const state = { upgraded: 0, closed: false };
	let controller;
	const readable = new ReadableStream({ start(c) { controller = c; if (greeting) c.enqueue(new TextEncoder().encode(greeting)); } });
	const push = (text) => controller.enqueue(typeof text === "string" ? new TextEncoder().encode(text) : text);
	const writable = new WritableStream({
		write(chunk) {
			const text = new TextDecoder().decode(chunk);
			sent.push(text);
			const answer = respond?.(text, state);
			if (answer) push(answer);
		},
	});
	const socket = {
		readable, writable,
		startTls() { state.upgraded += 1; return socket; },
		async close() { state.closed = true; },
	};
	return { socket, sent, state, push };
}
