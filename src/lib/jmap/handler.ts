import { getDb } from "@/db";
import { authenticateApiRequest, hasScope } from "@/lib/api/key-auth";
import { allowAppPasswordGuess, basicPassword } from "@/lib/auth/app-passwords";
import { LIMITS } from "./constants";
import { corsHeaders, JmapError, problemResponse } from "./errors";
import { readBlob, storeUpload } from "./blobs";
import { parsePingSeconds, tryDecodeURIComponent } from "./request-utils";
import { processRequest, sessionState, validateRequest } from "./processor";
import { buildSession, jmapOrigin } from "./session";
import { getEmailState, getMailboxState } from "./state";
import type { JmapContext } from "./types";

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...corsHeaders() };

/**
 * Entry point for every /jmap/* path and /.well-known/jmap. Returns null for
 * paths it does not own so the caller can fall through.
 */
export async function handleJmapRequest(request: Request, env: CloudflareEnv): Promise<Response | null> {
	const url = new URL(request.url);
	let path = url.pathname;

	if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders() });
	if (path === "/.well-known/jmap") {
		// Answer in place when credentials are present: iOS (CFNetwork) drops the Authorization header when
		// following a redirect, so a 301 to /jmap/session reaches us unauthenticated and the client sees 401.
		// Clients that were handed this URL as their server address may also POST API requests to it.
		const hasCredentials = !!request.headers.get("Authorization");
		if (request.method === "GET" && !hasCredentials) return Response.redirect(`${url.origin}/jmap/session`, 301);
		path = request.method === "POST" ? "/jmap/api" : "/jmap/session";
	}
	if (!path.startsWith("/jmap/")) return null;

	// Basic carries the key as a password: a key not seen recently spends the guess budget. Plain HTTP stays
	// accepted for existing LAN/Docker clients (unlike the DAV/IMAP helper, which requires HTTPS).
	const basic = basicPassword(request);
	if (basic !== null) {
		if (!(await allowAppPasswordGuess(env, request, basic))) return new Response(JSON.stringify({ error: "Too many attempts" }), { status: 429, headers: { ...JSON_HEADERS, "Retry-After": "60" } });
	}
	const auth = await authenticateApiRequest(env, request, "jmap");
	if (!auth) {
		return new Response(JSON.stringify({ error: "Unauthorized" }), {
			status: 401,
			headers: { ...JSON_HEADERS, "WWW-Authenticate": 'Basic realm="Mailflare JMAP", Bearer' },
		});
	}
	if (!hasScope(auth.scopes, "jmap")) {
		return new Response(JSON.stringify({ error: "This API key does not have the jmap scope" }), { status: 403, headers: JSON_HEADERS });
	}
	const ctx: JmapContext = { env, db: getDb(env), auth, accountId: auth.userId, origin: jmapOrigin(env, request), createdIds: {} };

	if (path === "/jmap/session" && request.method === "GET") {
		return new Response(JSON.stringify(buildSession(ctx, await sessionState(ctx))), { headers: JSON_HEADERS });
	}

	if (path === "/jmap/api" && request.method === "POST") {
		const length = Number(request.headers.get("content-length") ?? 0);
		if (length > LIMITS.maxSizeRequest) return problemResponse("limit", 400, "Request too large", { limit: "maxSizeRequest" });
		let body: unknown;
		try {
			body = await request.json();
		} catch {
			return problemResponse("notJSON", 400, "Body is not valid JSON");
		}
		try {
			const response = await processRequest(ctx, validateRequest(body));
			return new Response(JSON.stringify(response), { headers: JSON_HEADERS });
		} catch (error) {
			if (error instanceof JmapError) return problemResponse(error.type, 400, error.message, error.extra);
			throw error;
		}
	}

	const download = path.match(/^\/jmap\/download\/([^/]+)\/([^/]+)\/(.*)$/);
	if (download && request.method === "GET") {
		const [, accountId, blobId, rawName] = download;
		const decodedAccountId = tryDecodeURIComponent(accountId);
		const decodedBlobId = tryDecodeURIComponent(blobId);
		const decodedName = tryDecodeURIComponent(rawName);
		if (decodedAccountId === null || decodedBlobId === null || decodedName === null) return new Response("Bad request", { status: 400, headers: corsHeaders() });
		if (decodedAccountId !== ctx.accountId) return new Response("Not found", { status: 404, headers: corsHeaders() });
		const blob = await readBlob(ctx, decodedBlobId);
		if (!blob) return new Response("Not found", { status: 404, headers: corsHeaders() });
		const name = decodedName || blob.name || "blob";
		const type = url.searchParams.get("type") || blob.type;
		return new Response(blob.body, {
			headers: {
				"Content-Type": type,
				"Content-Length": String(blob.size),
				"Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
				"Cache-Control": "private, max-age=3600",
				"Content-Security-Policy": "default-src 'none'; sandbox",
				"X-Content-Type-Options": "nosniff",
				...corsHeaders(),
			},
		});
	}

	const upload = path.match(/^\/jmap\/upload\/([^/]+)$/);
	if (upload && request.method === "POST") {
		const uploadAccountId = tryDecodeURIComponent(upload[1]);
		if (uploadAccountId !== ctx.accountId) return problemResponse("accountNotFound", 404, "Unknown account");
		const type = request.headers.get("content-type") || "application/octet-stream";
		const disposition = request.headers.get("content-disposition") ?? "";
		const name = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i)?.[1] ?? null;
		const stored = await storeUpload(ctx, await request.arrayBuffer(), type, name ? (tryDecodeURIComponent(name) ?? name) : null);
		if (!stored) return problemResponse("limit", 413, "Upload too large", { limit: "maxSizeUpload" });
		return new Response(JSON.stringify(stored), { status: 201, headers: JSON_HEADERS });
	}

	if (path === "/jmap/eventsource" && request.method === "GET") {
		return eventSource(ctx, url);
	}

	return new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers: JSON_HEADERS });
}

/**
 * Server-sent events. Mailflare has no per-account change log, so the stream
 * sends the current states on connect and again whenever they move, polling
 * every `ping` seconds (default 30, minimum 10) until the client leaves.
 */
function eventSource(ctx: JmapContext, url: URL): Response {
	const ping = parsePingSeconds(url.searchParams.get("ping"));
	const closeAfter = url.searchParams.get("closeafter") === "state";
	const encoder = new TextEncoder();
	let last = "";
	let timer: ReturnType<typeof setTimeout> | null = null;
	let stopped = false;

	const stream = new ReadableStream<Uint8Array>({
		async start(controller) {
			const emit = async () => {
				// The memo only lives for one request, and this stream outlives many: without this
				// reset every tick would reuse the mailbox list and change scope the first tick
				// cached, so the state would never move.
				ctx.memo = undefined;
				const email = await getEmailState(ctx);
				const mailbox = await getMailboxState(ctx, email);
				if (stopped) return;
				const state = `${mailbox}|${email}`;
				if (state === last) {
					controller.enqueue(encoder.encode(`event: ping\ndata: {"interval": ${ping}}\n\n`));
				} else {
					last = state;
					const changed = { [ctx.accountId]: { Mailbox: mailbox, Email: email, Thread: email } };
					controller.enqueue(encoder.encode(`event: state\ndata: ${JSON.stringify({ "@type": "StateChange", changed })}\n\n`));
					if (closeAfter) {
						stopped = true;
						controller.close();
					}
				}
				if (!stopped) timer = setTimeout(() => void emit().catch(() => { stopped = true; }), ping * 1000);
			};
			await emit();
		},
		cancel() {
			stopped = true;
			if (timer) clearTimeout(timer);
		},
	});
	return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive", ...corsHeaders() } });
}
