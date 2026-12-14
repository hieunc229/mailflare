/*
 * The contract between the Calls app and a video provider. Calls owns the rooms (what is asked for,
 * what was created, retries); a provider only turns a request into a room at its service.
 */

export type VideoHost = {
	/** The provider's declared environment variables, read only. */
	env: Readonly<Record<string, string | undefined>>;
	/** Requests to the provider's own hosts. */
	fetch: (input: string, init?: RequestInit) => Promise<Response>;
	/** What an admin saved for this provider's plugin (its `settingsSchema`). Empty when the provider names no plugin. */
	settings: () => Promise<Record<string, unknown>>;
};

export type VideoRoomRequest = {
	/** Stable across retries: asking twice with the same id must give the same room. */
	requestId: string;
	title: string;
	startsAt: Date;
	endsAt: Date;
	/** True when the creator turned video on; false is a call with audio only. A provider that cannot tell the two apart ignores it. */
	video: boolean;
};

export type VideoRoom = {
	/** The provider's own id for the room, kept for updates and cancellation. */
	providerRoomId: string;
	/** Safe to give to every participant. Organizer controls and credentials never appear in it. */
	joinUrl: string;
};

export type VideoProvider = {
	/** Stored with every meeting. Never changes once published. */
	provider: string;
	name: string;
	/** The plugin that ships this provider, so Calls can read its saved settings and show its settings screen. */
	pluginId?: string;
	/** Environment variables reachable through `host.env`. */
	env: string[];
	/** Hosts reachable through `host.fetch`. */
	allowedHosts?: string[];
	/** Throws a message an admin can act on when the provider is selected but not set up. */
	validate?: (host: VideoHost) => void | Promise<void>;
	ensureRoom: (host: VideoHost, request: VideoRoomRequest) => Promise<VideoRoom>;
	/** Safe to repeat. A provider without rooms to close leaves it out. */
	cancelRoom?: (host: VideoHost, room: { providerRoomId: string }) => Promise<void>;
};
