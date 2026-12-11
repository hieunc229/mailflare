import { definePlugin, type PluginContext } from "@mailflare/plugin-sdk";
import { buildTrackingPixelUrl, injectTrackingPixel, resolveTrackingOrigin } from "./pixel-utils";
import { routes } from "./routes";
import { ensureTrackingToken, getOpenCounts, getTrackingHostForSender } from "./service";

/**
 * The sender domain's own pixel host wins over APP_URL so the pixel matches the From domain.
 * A missing origin or an unapplied migration sends the message untracked rather than failing it.
 */
async function addPixel(ctx: PluginContext, message: { messageId: string; from: string; html: string; publicOrigin: string | undefined }): Promise<string> {
	const host = await getTrackingHostForSender(ctx, message.from);
	const origin = host ? `https://${host}` : resolveTrackingOrigin(ctx.env?.APP_URL, message.publicOrigin);
	if (!origin) return message.html;
	const token = await ensureTrackingToken(ctx, message.messageId);
	return injectTrackingPixel(message.html, buildTrackingPixelUrl(origin, token));
}

export default definePlugin({
	id: "tracking",
	version: "1.0.0",
	mailflare: ">=0.1.0",
	name: "Read receipts",
	capabilities: ["tables", "env", "messages:read", "domains:read", "email:transformHtml"],
	// Created by core's migrations, which shipped before this became a plugin.
	tables: ["message_tracking", "message_opens", "domain_tracking_hosts"],
	env: ["APP_URL"],
	routes,
	hooks: {
		"email:beforeDeliver": {
			timeout: 10_000,
			handler: async ({ options, html, messageId, from, publicOrigin }, ctx) => {
				if (options.trackOpens !== true || !html) return;
				return { html: await addPixel(ctx, { messageId, from, html, publicOrigin }) };
			},
		},
		"messages:decorateList": {
			handler: async ({ messages }, ctx) => {
				const counts = await getOpenCounts(ctx, messages.filter((message) => message.direction === "outbound").map((message) => message.id));
				return Object.fromEntries([...counts].map(([messageId, openCount]) => [messageId, { openCount }]));
			},
		},
	},
});
