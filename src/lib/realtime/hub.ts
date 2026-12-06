import { DurableObject } from "cloudflare:workers";
import { withDatabase } from "@/db/with-database";
import { getLiveSessionIds, getUserMailRevision } from "./revision";
import type { NewMessageNotification, AgentDraftNotification, RevisionPing, RevisionNotification } from "./types";

export class RealtimeHub extends DurableObject<CloudflareEnv> {
	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);

		if (url.pathname === "/connect") {
			if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
				return new Response("Expected WebSocket upgrade", { status: 426 });
			}

			const pair = new WebSocketPair();
			const client = pair[0];
			const server = pair[1];
			const userId = request.headers.get("X-Mailflare-Realtime-User");
			const sessionId = request.headers.get("X-Mailflare-Realtime-Session");
			if (!userId || !sessionId) return new Response("Unauthorized", { status: 401 });
			this.ctx.acceptWebSocket(server);
			server.serializeAttachment({ userId, sessionId });

			return new Response(null, { status: 101, webSocket: client });
		}

		if (url.pathname === "/notify" && request.method === "POST") {
			const payload = (await request.json()) as NewMessageNotification | AgentDraftNotification;
			const message = JSON.stringify(payload);

			for (const socket of await this.liveSockets(this.ctx.getWebSockets())) {
				try {
					socket.send(message);
				} catch {
					socket.close(1011, "Delivery failed");
				}
			}

			return new Response(null, { status: 204 });
		}

		return new Response("Not found", { status: 404 });
	}

	async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
		if (message === "ping") {
			socket.send("pong");
			return;
		}
		if (typeof message !== "string") return;
		let ping: RevisionPing;
		try {
			ping = JSON.parse(message) as RevisionPing;
		} catch {
			return;
		}
		if (ping.type !== "ping") return;
		try {
			if ((await this.liveSockets([socket])).length === 0) return;
			const { userId } = socket.deserializeAttachment() as { userId: string };
			const revision = await getUserMailRevision(withDatabase(this.env), userId);
			const notification: RevisionNotification = { type: "revision", revision, changed: ping.revision !== null && ping.revision !== revision };
			socket.send(JSON.stringify(notification));
		} catch {
			socket.close(1011, "Revision lookup failed");
		}
	}

	/** Closes sockets whose session ended or whose account was disabled or deleted, and returns the others. */
	private async liveSockets(sockets: WebSocket[]): Promise<WebSocket[]> {
		if (sockets.length === 0) return [];
		const attached = sockets.map((socket) => ({ socket, attachment: socket.deserializeAttachment() as { userId?: string; sessionId?: string } | null }));
		// One hub serves one user.
		const userId = attached.find((entry) => entry.attachment?.userId)?.attachment?.userId;
		const live = userId ? await getLiveSessionIds(withDatabase(this.env), userId) : new Set<string>();
		return attached.filter(({ socket, attachment }) => {
			if (attachment?.sessionId && live.has(attachment.sessionId)) return true;
			socket.close(1008, "Session ended");
			return false;
		}).map((entry) => entry.socket);
	}
}
