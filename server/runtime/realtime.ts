import type { WebSocket } from "ws";
import { getLiveSessionIds, getUserMailRevision } from "@/lib/realtime/revision";
import type { RevisionPing, RevisionNotification } from "@/lib/realtime/types";

/**
 * Per-user WebSocket fan-out, standing in for the RealtimeHub Durable
 * Object. The HTTP server hands accepted sockets to `attach`; the
 * `REALTIME.getByName(userId).fetch("/notify")` calls the app already makes
 * land in `notify`.
 */
export class RealtimeHubRegistry {
	private readonly sockets = new Map<string, Set<WebSocket>>();
	private readonly sessionIds = new WeakMap<WebSocket, string>();
	private env: CloudflareEnv | null = null;

	bindEnv(env: CloudflareEnv) {
		this.env = env;
	}

	attach(userId: string, socket: WebSocket, sessionId: string) {
		this.sessionIds.set(socket, sessionId);
		const set = this.sockets.get(userId) ?? new Set();
		set.add(socket);
		this.sockets.set(userId, set);
		socket.on("message", (data) => {
			const message = data.toString();
			if (message === "ping") {
				socket.send("pong");
				return;
			}
			void (async () => {
				let ping: RevisionPing;
				try { ping = JSON.parse(message) as RevisionPing; } catch { return; }
				if (ping.type !== "ping" || !this.env) return;
				if ((await this.liveSockets(userId, [socket])).length === 0) return;
				const revision = await getUserMailRevision(this.env, userId);
				const notification: RevisionNotification = { type: "revision", revision, changed: ping.revision !== null && ping.revision !== revision };
				socket.send(JSON.stringify(notification));
			})().catch(() => socket.close(1011, "Revision lookup failed"));
		});
		// ws emits "error" for malformed frames; without a listener it is thrown.
		socket.on("error", () => socket.terminate());
		socket.on("close", () => {
			set.delete(socket);
			if (set.size === 0) this.sockets.delete(userId);
		});
	}

	/** Closes sockets whose session ended or whose account was disabled or deleted, and returns the others. */
	private async liveSockets(userId: string, sockets: WebSocket[]): Promise<WebSocket[]> {
		if (sockets.length === 0 || !this.env) return [];
		const live = await getLiveSessionIds(this.env, userId);
		return sockets.filter((socket) => {
			if (live.has(this.sessionIds.get(socket) ?? "")) return true;
			socket.close(1008, "Session ended");
			return false;
		});
	}

	async notify(userId: string, payload: unknown) {
		const message = JSON.stringify(payload);
		for (const socket of await this.liveSockets(userId, [...(this.sockets.get(userId) ?? [])])) {
			try {
				socket.send(message);
			} catch {
				socket.close(1011, "Delivery failed");
			}
		}
	}

	connections() {
		let total = 0;
		for (const set of this.sockets.values()) total += set.size;
		return total;
	}

	/** The `DurableObjectNamespace` surface the app uses: `getByName(id).fetch(...)`. */
	namespace(): DurableObjectNamespace {
		const notify = (userId: string, payload: unknown) => this.notify(userId, payload);
		const stub = (userId: string) => ({
			async fetch(input: RequestInfo | URL, init?: RequestInit) {
				const request = input instanceof Request ? input : new Request(input, init);
				const url = new URL(request.url);
				if (url.pathname === "/notify" && request.method === "POST") {
					await notify(userId, await request.json());
					return new Response(null, { status: 204 });
				}
				return new Response("Not found", { status: 404 });
			},
		});
		return {
			getByName: (name: string) => stub(name),
			idFromName: (name: string) => ({ toString: () => name, name }),
			get: (id: { toString(): string }) => stub(id.toString()),
		} as unknown as DurableObjectNamespace;
	}
}
