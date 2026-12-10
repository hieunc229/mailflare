import type { VideoProvider } from "./video-types";

export type * from "./video-types";

/** A video provider: how one service turns a request into a room. Video Calls decides when to ask. */
export function defineVideoProvider(provider: VideoProvider): VideoProvider {
	if (!/^[a-z][a-z0-9-]{1,40}$/.test(provider.provider)) throw new Error(`Invalid video provider id "${provider.provider}"`);
	return provider;
}
