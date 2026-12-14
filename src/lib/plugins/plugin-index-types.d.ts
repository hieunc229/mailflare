/** One plugin of the published plugin list, with what the update checks use. */
export type PluginIndexEntry = {
	id: string;
	/** `owner/repository` the entry was read from. */
	repository: string;
	version: string;
	publishedAt: string | null;
	notes: string;
	/** Ranges the listed release states in its manifest. */
	mailflare: string | null;
	sdk: string | null;
	requires: Record<string, string>;
};
