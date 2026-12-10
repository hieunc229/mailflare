/*
 * The contract between the Video Calls app and a video provider. Video Calls owns the rooms (what is asked for,
 * what was created, retries); a provider only turns a request into a room at its service.
 */

export type VideoHost = {
	/** The provider's declared environment variables, read only. */
	env: Readonly<Record<string, string | undefined>>;
	/** Requests to the provider's own hosts. */
	fetch: (input: string, init?: RequestInit) => Promise<Response>;
};

export type VideoRoomRequest = {
	/** Stable across retries: asking twice with the same id must give the same room. */
	requestId: string;
	title: string;
	startsAt: Date;
	endsAt: Date;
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
