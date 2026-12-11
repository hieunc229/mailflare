import { withDatabase } from "./src/db/with-database";
import { withStorage } from "./src/lib/storage";
import vinextHandler from "vinext/server/fetch-handler";
import { processInboundMessage } from "./src/lib/email/inbound";
import { handleIncomingMail } from "./src/lib/email/incoming-handler";
import { findMailConnector } from "./src/lib/mail-connectors/registry";
import { processOutboundQueue, type OutboundQueueMessage } from "./src/lib/email/send";
import {
	isImportJobMessage,
	isInboundQueueMessage,
	isPluginJobMessage,
	isWebhookRetryMessage,
	settleInboundFailure,
	withD1BookmarkCookie,
	withD1ReadSession,
} from "./worker-utils";
import { runWithD1Session } from "./src/lib/d1-session-context";
import { processImportJob } from "./src/lib/import/jobs";
import { processPluginJob } from "./src/lib/plugins/host";
import { autoUpdateJob } from "./src/lib/scheduled/auto-update-job";
import { dailyJobs, frequentJobs, runScheduledJob } from "./src/lib/scheduled/jobs";
import { processWebhookRetry, type WebhookRetryMessage } from "./src/lib/email/webhooks";
import { createBatchBudget } from "./src/lib/deliverability/ingest";
import { getUserAndSessionId } from "./src/lib/auth/session";
import { getSessionTokenFromRequest } from "./src/lib/realtime/utils";
import { hasValidSessionMutationOrigin } from "./src/lib/auth/origin";
import { processAgentDraftJob } from "./src/lib/agent/jobs/utils";
import { handleDavRequest, isDavPath } from "./src/lib/dav/handler";
import { guardMtaStsHost, isMtaStsHost } from "./src/lib/deliverability/mta-sts";
export { RealtimeHub } from "./src/lib/realtime/hub";

export default {
	async fetch(request: Request, rawEnv: CloudflareEnv, ctx: ExecutionContext) {
		// An mta-sts.<domain> host serves the policy file and nothing else of the app.
		const requestUrl = new URL(request.url);
		const blocked = guardMtaStsHost({ hostname: requestUrl.hostname, pathname: requestUrl.pathname, method: request.method });
		if (blocked) return blocked;
		// CalDAV/CardDAV use methods Next route handlers cannot express (PROPFIND, REPORT). They skip the D1 read
		// session on purpose: a client that writes and then asks for changes must read its own writes.
		if (isDavPath(requestUrl.pathname)) {
			return (await handleDavRequest(request, withDatabase(withStorage(rawEnv)))) ?? new Response("Not found", { status: 404 });
		}
		// Reads go through a D1 session anchored at the client's bookmark cookie so D1 can serve
		// them from read replicas; email/queue/scheduled below keep primary reads on purpose.
		// The policy answer stays cookie free, so it opens no read session (which would add a bookmark cookie).
		const d1Session = isMtaStsHost(requestUrl.hostname) ? null : withD1ReadSession(rawEnv, request);
		const env = withDatabase(withStorage(d1Session?.env ?? rawEnv));
		const url = requestUrl;
		if (url.pathname === "/api/realtime") {
			if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
				return new Response("Expected WebSocket upgrade", { status: 426 });
			}
			if (!hasValidSessionMutationOrigin(request)) {
				return new Response("Invalid origin", { status: 403 });
			}

			const token = getSessionTokenFromRequest(request);
			const auth = await getUserAndSessionId(env, token);
			if (!auth || auth.user.disabled || auth.user.deletedAt) {
				return new Response("Unauthorized", { status: 401 });
			}

			const { user, sessionId } = auth;
			const hub = env.REALTIME.getByName(user.id);
			const hubRequest = new Request("https://mailflare-realtime/connect", request);
			hubRequest.headers.set("X-Mailflare-Realtime-User", user.id);
			hubRequest.headers.set("X-Mailflare-Realtime-Session", sessionId);
			return hub.fetch(hubRequest);
		}

		const response = await runWithD1Session(d1Session?.session, () => vinextHandler.fetch(request, env, ctx));
		return withD1BookmarkCookie(request, response, d1Session?.session);
	},

	async email(message: ForwardableEmailMessage, rawEnv: CloudflareEnv, ctx: ExecutionContext) {
		const env = withDatabase(withStorage(rawEnv));
		// Cloudflare Email Routing hands mail over here; the Cloudflare connector adapts the live message and core decides
		// what happens to it. Throwing is a temporary failure, so mail the build cannot take yet is retried by the sender.
		const inbound = findMailConnector("cloudflare")?.inbound;
		if (!inbound) throw new Error("The Cloudflare Email connector is not in this build. Install \"email-cloudflare\" on Admin → Plugins and redeploy.");
		await handleIncomingMail(env, inbound.adapt(message));
	},

	async queue(batch: MessageBatch, rawEnv: CloudflareEnv): Promise<void> {
		const env = withDatabase(withStorage(rawEnv));
		// One budget per batch, so the reverse lookups of every DMARC report in it stay within the invocation's subrequests.
		const reportBudget = createBatchBudget();
		for (const msg of batch.messages) {
			try {
				if (isInboundQueueMessage(msg.body)) {
					await processInboundMessage(env, msg.body, { reportBudget });
				} else if (typeof msg.body === "object" && msg.body !== null && (msg.body as { kind?: unknown }).kind === "agent.draft" && typeof (msg.body as { jobId?: unknown }).jobId === "string") {
					await processAgentDraftJob(env, (msg.body as { jobId: string }).jobId);
				} else if (isWebhookRetryMessage(msg.body)) {
					await processWebhookRetry(env, msg.body as WebhookRetryMessage);
				} else if (isImportJobMessage(msg.body)) {
					await processImportJob(env, { ...msg.body, attempt: msg.attempts });
				} else if (isPluginJobMessage(msg.body)) {
					await processPluginJob(env, msg.body);
				} else if (typeof msg.body === "object" && msg.body !== null && (msg.body as { kind?: unknown }).kind === "email.scheduled") {
					await processOutboundQueue(env, msg.body as OutboundQueueMessage);
				} else {
					throw new Error("Unknown queue message type");
				}
				msg.ack();
			} catch (err) {
				console.error("Queue processing failed", {
					rawR2Key: isInboundQueueMessage(msg.body) ? msg.body.rawR2Key : undefined,
					recipient: isInboundQueueMessage(msg.body) ? msg.body.to : undefined,
					attempts: msg.attempts,
					error: err,
				});
				if (isInboundQueueMessage(msg.body)) await settleInboundFailure({ attempts: msg.attempts, body: msg.body, ack: () => msg.ack(), retry: (o) => msg.retry(o) }, env, err);
				else msg.retry({ delaySeconds: 10 });
			}
		}
	},

	async scheduled(controller: ScheduledController, rawEnv: CloudflareEnv, ctx: ExecutionContext) {
		const env = withDatabase(withStorage(rawEnv));
		const now = new Date(controller.scheduledTime);
		// Both crons run the frequent jobs; the daily ones belong to 02:00 UTC alone. The lists are shared with
		// the self-hosted scheduler and the Vercel cron routes (src/lib/scheduled/jobs.ts).
		const jobs = [...frequentJobs(env, now), autoUpdateJob(env), ...(controller.cron === "0 2 * * *" ? dailyJobs(env, now) : [])];
		for (const job of jobs) ctx.waitUntil(runScheduledJob(job));
	},
} satisfies ExportedHandler<CloudflareEnv>;
