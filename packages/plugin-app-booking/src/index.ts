import { definePlugin } from "@mailflare/plugin-sdk";

/**
 * The Booking app. Its screens, routes and data still live in core and are reached through the app registry;
 * this package is what puts the app in a build, lets an admin turn it on or off, and states what it depends on.
 */
export default definePlugin({
	id: "app-booking",
	version: "1.0.0",
	mailflare: ">=0.5.0",
	name: "Booking",
	description: "Public booking pages and availability.",
	capabilities: [],
	registers: {
		"app.badge": async (ctx) => (await import("./system/lib/booking/badge")).upcomingBookingCount(ctx),
	},
});
