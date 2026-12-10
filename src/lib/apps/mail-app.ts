import { isAppAvailable } from "./availability";

/** Reason given to a sender when mail arrives while the Email app is off. */
export const EMAIL_APP_OFF_REASON = "This address does not accept mail: the Email app is switched off.";

/**
 * Whether the Email app is on. Used where mail enters the system (Worker email handler, SMTP listener, relay,
 * provider intake, the queue consumer, polling). A failed check counts as on, so a database hiccup never drops mail.
 */
export async function isEmailAppOn(env: CloudflareEnv): Promise<boolean> {
	try {
		return await isAppAvailable(env, "app-email");
	} catch {
		return true;
	}
}
