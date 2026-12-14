export type SendPluginOptions = Record<string, Record<string, unknown>>;

/**
 * The plugin options of a send. `trackOpens` predates them: API clients and sends queued by an older release
 * still pass it, so it stays accepted and becomes the tracking plugin's option.
 */
export function sendPluginOptions(input: { trackOpens?: boolean; pluginOptions?: SendPluginOptions }): SendPluginOptions {
	// `tracking` is the plugin's old id, still named by API clients and sends queued by an older release.
	const { tracking, ...options } = input.pluginOptions ?? {};
	const own = { ...tracking, ...options["email-tracking"] };
	if (input.trackOpens === undefined) return tracking ? { ...options, "email-tracking": own } : options;
	return { ...options, "email-tracking": { trackOpens: input.trackOpens, ...own } };
}
