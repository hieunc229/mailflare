import { hasCloudflareCredentials, isNodeRuntime, isVercelRuntime } from "@/lib/runtime";
import type { DomainPlatform, PlatformMailer } from "@/lib/domains/platform-types";

/** What carries the "cloudflare" sending choice: the Workers binding, or off Workers whatever the server mailer uses. */
export function getPlatformMailer(env: CloudflareEnv): PlatformMailer {
	if (!isNodeRuntime(env) && !isVercelRuntime(env)) return "binding";
	const kind = (env.EMAIL as unknown as { kind?: "smtp" | "cloudflare" | "none" } | undefined)?.kind;
	return kind === "smtp" ? "smtp" : kind === "cloudflare" ? "api" : "none";
}

/** Whether the "cloudflare" receiving choice can receive here: Vercel has no mail listener, only the relay Worker. */
export function canPlatformReceiveByDefault(env: CloudflareEnv): boolean {
	return !isVercelRuntime(env) || !!(env as { INBOUND_WEBHOOK_SECRET?: string }).INBOUND_WEBHOOK_SECRET?.trim();
}

/** What the Domains and setup pages need to know to offer only what this installation can do. */
export function getDomainPlatform(env: CloudflareEnv): DomainPlatform {
	return {
		runtime: isNodeRuntime(env) ? "node" : isVercelRuntime(env) ? "vercel" : "cloudflare",
		managesDns: hasCloudflareCredentials(env),
		mailer: getPlatformMailer(env),
		relay: !!(env as { INBOUND_WEBHOOK_SECRET?: string }).INBOUND_WEBHOOK_SECRET?.trim(),
	};
}
