import type { MailHost } from "@mailflare/plugin-sdk/mail";
import { resendClient, type ResendClient } from "./api";

/**
 * The Resend key is shared by every domain; a RESEND_API_KEY secret wins, so it never has to be stored in the
 * database, and the admin setting is used without one.
 */
export async function getResendKeyStatus(host: MailHost): Promise<{ configured: boolean; source: "settings" | "environment" | null; apiKey: string | null }> {
	const saved = (await host.settings.get("resendApiKey")).resendApiKey?.trim();
	const fromEnv = host.env.RESEND_API_KEY?.trim();
	return {
		configured: !!(fromEnv || saved),
		source: fromEnv ? "environment" : saved ? "settings" : null,
		apiKey: fromEnv || saved || null,
	};
}

export async function getResendClient(host: MailHost): Promise<ResendClient> {
	const { apiKey } = await getResendKeyStatus(host);
	if (!apiKey) throw new Error("Resend is selected but no API key is configured");
	return resendClient(host.env, apiKey);
}
