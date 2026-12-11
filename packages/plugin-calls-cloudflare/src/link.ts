/*
 * Signs a join address. The creator of a call decides whether it has video; the address carries that choice and a
 * signature, so a guest who edits `m=a` to `m=v` gets a signature that does not match and joins without video.
 */
import type { CallMode } from "./config";

const encoder = new TextEncoder();

function base64url(bytes: Uint8Array): string {
	let text = "";
	for (const byte of bytes) text += String.fromCharCode(byte);
	return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 22 URL-safe characters (128 bits) of an HMAC-SHA-256 over the meeting id and mode. */
export async function signJoin(secret: string, meetingId: string, mode: CallMode): Promise<string> {
	const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`join:${meetingId.toLowerCase()}:${mode}`)));
	return base64url(digest.slice(0, 16));
}

/** True only for the signature `signJoin` makes. Compared in constant time. */
export async function verifyJoin(secret: string, meetingId: string, mode: CallMode, signature: unknown): Promise<boolean> {
	if (typeof signature !== "string" || signature.length !== 22) return false;
	const expected = await signJoin(secret, meetingId, mode);
	let difference = 0;
	for (let index = 0; index < expected.length; index++) difference |= expected.charCodeAt(index) ^ signature.charCodeAt(index);
	return difference === 0;
}
