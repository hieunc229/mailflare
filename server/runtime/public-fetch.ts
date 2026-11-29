import { lookup } from "node:dns";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { Readable } from "node:stream";
import { isPublicAddress } from "../../src/lib/remote-images/fetch";

const PRIVATE_ADDRESS = "Refusing to connect to a non-public address";

/** Resolves with the system resolver and hands the socket only addresses that are all public. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
	lookup(hostname, { ...options, all: true }, (error, addresses) => {
		if (error) return callback(error, "", 4);
		if (!addresses.length || addresses.some((entry) => !isPublicAddress(entry.address))) return callback(new Error(PRIVATE_ADDRESS), "", 4);
		if (options.all) (callback as unknown as (error: null, all: typeof addresses) => void)(null, addresses);
		else callback(null, addresses[0].address, addresses[0].family);
	});
};

/** The part of `fetch` the app uses for outside URLs. It connects only to public addresses and follows no redirects. */
async function guardedFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
	const url = new URL(input);
	if (url.protocol !== "https:" && url.protocol !== "http:") throw new TypeError("Unsupported protocol");
	// An address written in the URL is never looked up, so check it here.
	const literal = url.hostname.replace(/^\[|\]$/g, "");
	if (isIP(literal) && !isPublicAddress(literal)) throw new TypeError(PRIVATE_ADDRESS);
	const headers = new Headers(init.headers);
	headers.set("accept-encoding", "identity");
	const body = init.body == null ? null : Buffer.from(await new Response(init.body).arrayBuffer());
	if (body) headers.set("content-length", String(body.byteLength));
	const method = init.method ?? "GET";

	return new Promise((resolve, reject) => {
		const send = url.protocol === "https:" ? httpsRequest : httpRequest;
		// `agent: false` opens a fresh socket, so no earlier unchecked connection is reused.
		const request = send(url, { method, headers: Object.fromEntries(headers), lookup: publicLookup, agent: false, signal: init.signal ?? undefined }, (incoming) => {
			const status = incoming.statusCode ?? 502;
			const responseHeaders = new Headers();
			for (let index = 0; index < incoming.rawHeaders.length; index += 2) responseHeaders.append(incoming.rawHeaders[index], incoming.rawHeaders[index + 1]);
			const empty = method === "HEAD" || status === 204 || status === 205 || status === 304;
			if (empty) incoming.resume();
			try {
				resolve(new Response(empty ? null : (Readable.toWeb(incoming) as ReadableStream<Uint8Array>), { status, headers: responseHeaders }));
			} catch (error) {
				incoming.destroy();
				reject(error);
			}
		});
		request.on("error", reject);
		request.end(body ?? undefined);
	});
}

export function installPublicFetch(): void {
	(globalThis as { __mailflarePublicFetch?: typeof guardedFetch }).__mailflarePublicFetch = guardedFetch;
}
