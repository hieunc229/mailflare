import { isUniqueConstraintError, type PluginRoute } from "@mailflare/plugin-sdk";
import { normalizeTrackingHost, parseTrackingToken, TRACKING_PIXEL_GIF, TRACKING_PIXEL_HEADERS } from "./pixel-utils";
import { getDomainTrackingHost, getMessageTrackingSummary, recordOpen, setDomainTrackingHost, TrackingHostsUnavailableError } from "./service";

type CloudflareRequest = Request & { cf?: { asn?: number; country?: string; city?: string } };

const failure = (error: string, status: number, code?: string) => Response.json({ error, ...(code ? { code } : {}) }, { status });

/** Public read-receipt pixel. Answers the same GIF for every token so it cannot be used to probe them. */
const pixel: PluginRoute = {
	method: "GET",
	path: "pixel/:file",
	public: true,
	// Mail providers fetch images for many recipients from a few addresses.
	rateLimit: 6000,
	handler: async ({ request, params }, ctx) => {
		const token = parseTrackingToken(params.file);
		if (token) {
			const cf = (request as CloudflareRequest).cf;
			try {
				await recordOpen(ctx, token, {
					userAgent: request.headers.get("user-agent"),
					asn: typeof cf?.asn === "number" ? cf.asn : undefined,
					country: cf?.country ?? request.headers.get("cf-ipcountry"),
					city: cf?.city ?? null,
				});
			} catch (error) {
				ctx.log("Recording a read receipt failed", error);
			}
		}
		return new Response(TRACKING_PIXEL_GIF, { headers: TRACKING_PIXEL_HEADERS });
	},
};

const opens: PluginRoute = {
	method: "GET",
	path: "messages/:messageId/opens",
	handler: async ({ params, user }, ctx) => {
		// Core applies mailbox access and draft privacy.
		const message = await ctx.messages!.getForUser(user!.id, params.messageId);
		if (!message) return failure("Message not found", 404);
		if (message.direction !== "outbound") return Response.json({ tracking: null });
		return Response.json({ tracking: await getMessageTrackingSummary(ctx, message.id).catch(() => null) });
	},
};

const readHost: PluginRoute = {
	method: "GET",
	path: "domains/:id",
	permission: "domains",
	handler: async ({ params, user }, ctx) => {
		const domain = await ctx.domains!.getForUser(user!.id, params.id);
		if (!domain) return failure("Not found", 404);
		try {
			return Response.json({ hostname: await getDomainTrackingHost(ctx, domain.id), available: true });
		} catch (error) {
			if (error instanceof TrackingHostsUnavailableError) return Response.json({ hostname: null, available: false });
			throw error;
		}
	},
};

/** Sets (or clears, with an empty hostname) the host that serves this domain's read-receipt pixels. */
const writeHost: PluginRoute = {
	method: "PUT",
	path: "domains/:id",
	permission: "domains",
	handler: async ({ request, params, user }, ctx) => {
		const domain = await ctx.domains!.getForUser(user!.id, params.id);
		if (!domain) return failure("Not found", 404);
		const body = (await request.json().catch(() => null)) as { hostname?: unknown } | null;
		if (body?.hostname !== null && typeof body?.hostname !== "string") return failure("hostname must be a string or null", 400);
		let hostname: string | null = null;
		if (body.hostname?.trim()) {
			const normalized = normalizeTrackingHost(body.hostname, domain.hostname);
			if ("error" in normalized) return failure(normalized.error === "outsideDomain" ? `Use ${domain.hostname} or one of its subdomains` : "Enter a valid hostname", 400, normalized.error);
			hostname = normalized.hostname;
		}
		try {
			await setDomainTrackingHost(ctx, domain.id, hostname);
		} catch (error) {
			if (error instanceof TrackingHostsUnavailableError) return failure("Apply pending database migrations first", 409, "MIGRATION_REQUIRED");
			if (isUniqueConstraintError(error)) return failure("Another domain already uses this hostname", 409);
			throw error;
		}
		return Response.json({ hostname, available: true });
	},
};

export const routes = [pixel, opens, readHost, writeHost];
