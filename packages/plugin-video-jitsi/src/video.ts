import { defineVideoProvider } from "@mailflare/plugin-sdk/video";
import { jitsiDomain, roomName } from "./room";

export default defineVideoProvider({
	provider: "jitsi",
	name: "Jitsi Meet",
	// JITSI_SECRET only mixes into room names; without it a fixed value is used and names are still unlisted.
	env: ["JITSI_DOMAIN", "JITSI_SECRET"],
	ensureRoom: async (host, request) => {
		const name = await roomName(request.requestId, host.env.JITSI_SECRET ?? "");
		return { providerRoomId: name, joinUrl: `https://${jitsiDomain(host.env.JITSI_DOMAIN)}/${name}` };
	},
	// A Jitsi room exists only while people are in it; there is nothing to close.
});
