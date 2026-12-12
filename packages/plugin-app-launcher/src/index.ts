import { definePlugin } from "@mailflare/plugin-sdk";

/** The Launcher app: one screen with every app the account can open. It stores nothing. */
export default definePlugin({
	id: "app-launcher",
	version: "1.0.0",
	mailflare: ">=0.5.0",
	name: "Launcher",
	description: "A grid of every app you can open.",
	capabilities: [],
});
