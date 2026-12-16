# Video call service

Read `src/plugins/sdk/video-types.d.ts` and `packages/plugin-calls-jitsi` (simplest) or `packages/plugin-calls-cloudflare` (keys, settings screen, checks). Use the service's current official docs for addresses, limits and signatures.

Same package as in build.md, with these differences:

- `kind` is `provider`, and `requires` is `{ "app-calls": "^1.0.0" }`.
- `exports` has `"./video": "./src/video.ts"` (no `"./ui"` needed).
- `src/index.ts` is the usual `definePlugin` with `capabilities: []`.

`src/video.ts`:

```ts
import { defineVideoProvider } from "@mailflare/plugin-sdk/video";

export default defineVideoProvider({
	provider: "example",
	name: "Example Video",
	env: ["EXAMPLE_VIDEO_KEY"],
	allowedHosts: ["api.example.com"],
	validate: (host) => {
		if (!host.env.EXAMPLE_VIDEO_KEY) throw new Error("Set EXAMPLE_VIDEO_KEY to use Example Video.");
	},
	ensureRoom: async (host, request) => {
		const response = await host.fetch("https://api.example.com/v1/rooms", {
			method: "POST",
			headers: {
				Authorization: `Bearer ${host.env.EXAMPLE_VIDEO_KEY}`,
				"Content-Type": "application/json",
				"Idempotency-Key": request.requestId,
			},
			body: JSON.stringify({ name: request.title, endsAt: request.endsAt.toISOString() }),
		});
		if (!response.ok) throw new Error(`Example Video refused the room (${response.status})`);
		const room = (await response.json()) as { id: string; url: string };
		return { providerRoomId: room.id, joinUrl: room.url };
	},
});
```

- `provider` is saved with every call, so it can never change. Same id rules as a plugin id.
- Asking twice with the same `requestId` must give the same room.
- `joinUrl` goes to every guest. It must never carry host rights or a key.
- Add `cancelRoom` when the service can close a room.

The person then picks it in Admin → System → Calls. Tell them which variable to set and where to find the key.
