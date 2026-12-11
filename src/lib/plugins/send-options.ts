export type SendPluginOptions = Record<string, Record<string, unknown>>;

/**
 * The plugin options of a send. `trackOpens` predates them: API clients and sends queued by an older release
 * still pass it, so it stays accepted and becomes the tracking plugin's option.
 */
export function sendPluginOptions(input: { trackOpens?: boolean; pluginOptions?: SendPluginOptions }): SendPluginOptions {
	if (input.trackOpens === undefined) return input.pluginOptions ?? {};
	return { ...input.pluginOptions, tracking: { trackOpens: input.trackOpens, ...input.pluginOptions?.tracking } };
}
