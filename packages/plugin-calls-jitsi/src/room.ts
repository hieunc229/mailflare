/*
 * Jitsi rooms are made by opening their address: there is nothing to create at the service. So a room is a
 * name nobody can guess, derived from the request id, which makes asking twice give the same room.
 */
const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** The Jitsi server's host name: `JITSI_DOMAIN` when it is a plain host, else the public one. */
export function jitsiDomain(value: string | undefined): string {
	const host = value?.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
	return host && /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/.test(host) ? host : "meet.jit.si";
}

/** 20 characters from a SHA-256 of the request id and a secret, so a room name cannot be worked out from the event. */
export async function roomName(requestId: string, secret: string): Promise<string> {
	const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret || "mailflare-jitsi"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(requestId)));
	let name = "";
	for (const byte of digest.slice(0, 20)) name += ALPHABET[byte % ALPHABET.length];
	return `mailflare-${name}`;
}
