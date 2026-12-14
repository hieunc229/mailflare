import type { MailAccountsEntry } from "@mailflare/plugin-sdk";
import { activePlugins } from "@/lib/apps/registers";

/** The app that handles outside mail accounts, when the build has one and it is on. */
async function entry(env: CloudflareEnv): Promise<MailAccountsEntry | null> {
	const [plugin] = await activePlugins(env, (item) => !!item.registers?.["mail.accounts"]);
	return plugin?.registers?.["mail.accounts"] ?? null;
}

export async function findAccountSender(env: CloudflareEnv, mailboxId: string) {
	return (await (await entry(env))?.sender(env, mailboxId)) ?? null;
}

/** A failure here only means the message shows without its text for now. */
export async function openAccountMessage(env: CloudflareEnv, messageId: string): Promise<boolean> {
	try {
		return (await (await entry(env))?.open(env, messageId)) ?? false;
	} catch (error) {
		console.error("Could not load a message from its mail account", error);
		return false;
	}
}

export async function markAccountMessageDeleted(env: CloudflareEnv, messageId: string): Promise<void> {
	try {
		await (await entry(env))?.deleted(env, messageId);
	} catch (error) {
		console.error("Could not record a deletion for its mail account", error);
	}
}
