import { assertResolvesPublic, isPublicHttpsUrl } from "@/lib/security/public-url";

export const PRIVATE_AGENT_ENDPOINT_MESSAGE = "The provider URL must use https:// and point at a public host. A private endpoint can only be set with the AI_BASE_URL environment variable.";

/** Whether the operator set this endpoint in the server's environment, which may name a private host. */
export function isOperatorAgentEndpoint(env: CloudflareEnv, baseUrl: string): boolean {
	return !!env.AI_BASE_URL && env.AI_BASE_URL.replace(/\/+$/, "") === baseUrl.replace(/\/+$/, "");
}

/** A custom endpoint saved in the app receives mail content, so it must not reach into the server's own network. */
export async function assertPublicAgentEndpoint(baseUrl: string): Promise<void> {
	if (!isPublicHttpsUrl(baseUrl)) throw new Error(PRIVATE_AGENT_ENDPOINT_MESSAGE);
	await assertResolvesPublic(new URL(baseUrl).hostname).catch(() => { throw new Error(PRIVATE_AGENT_ENDPOINT_MESSAGE); });
}
