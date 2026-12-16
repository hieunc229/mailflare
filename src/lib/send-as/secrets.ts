/**
 * An SMTP password is needed again for every send, so it is encrypted (AES-256-GCM), not hashed. The key is
 * `MAILFLARE_ENCRYPTION_KEY`, kept outside the database; without it no SMTP login can be saved.
 */
const MIN_KEY_LENGTH = 16;

export function sendAsEncryptionReady(env: CloudflareEnv): boolean {
	return (env.MAILFLARE_ENCRYPTION_KEY?.length ?? 0) >= MIN_KEY_LENGTH;
}

async function key(env: CloudflareEnv): Promise<CryptoKey> {
	if (!sendAsEncryptionReady(env)) throw new Error(`Set MAILFLARE_ENCRYPTION_KEY (at least ${MIN_KEY_LENGTH} characters) on the server first`);
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.MAILFLARE_ENCRYPTION_KEY));
	return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

/** `context` ties the value to one address and server, so a copied value cannot be moved to another server. */
export async function sealSendAsSecret(env: CloudflareEnv, secret: string, context: string): Promise<string> {
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(context) }, await key(env), new TextEncoder().encode(secret));
	return `v1.${toBase64(iv)}.${toBase64(new Uint8Array(data))}`;
}

export async function unsealSendAsSecret(env: CloudflareEnv, stored: string, context: string): Promise<string> {
	const [version, iv, data] = stored.split(".");
	const cryptoKey = await key(env);
	try {
		if (version !== "v1" || !iv || !data) throw new Error("unknown format");
		const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv), additionalData: new TextEncoder().encode(context) }, cryptoKey, fromBase64(data));
		return new TextDecoder().decode(plain);
	} catch {
		throw new Error("The saved SMTP password cannot be read. MAILFLARE_ENCRYPTION_KEY may have changed; remove the address and add it again.");
	}
}
