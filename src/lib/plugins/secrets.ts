/**
 * Secret plugin settings are stored as AES-256-GCM ciphertext when the installation has `PLUGIN_ENCRYPTION_KEY`
 * (or `MCP_ENCRYPTION_KEY`); without one they are stored as they are, like other provider keys. The setting's
 * plugin and name are authenticated, so a value cannot be moved to another plugin.
 */
const PREFIX = "enc1.";
const MIN_KEY_LENGTH = 16;

function secretKey(env: CloudflareEnv): string | null {
	const key = env.PLUGIN_ENCRYPTION_KEY || env.MCP_ENCRYPTION_KEY;
	return key && key.length >= MIN_KEY_LENGTH ? key : null;
}

async function cryptoKey(secret: string): Promise<CryptoKey> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
	return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

export async function sealSecret(env: CloudflareEnv, value: string, context: string): Promise<string> {
	const secret = secretKey(env);
	if (!secret) return value;
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(context) }, await cryptoKey(secret), new TextEncoder().encode(value));
	return `${PREFIX}${toBase64(iv)}.${toBase64(new Uint8Array(data))}`;
}

export async function openSecret(env: CloudflareEnv, stored: string, context: string): Promise<string> {
	if (!stored.startsWith(PREFIX)) return stored;
	const secret = secretKey(env);
	if (!secret) throw new Error("This setting is encrypted, but PLUGIN_ENCRYPTION_KEY is not set.");
	const [iv, data] = stored.slice(PREFIX.length).split(".");
	const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv), additionalData: new TextEncoder().encode(context) }, await cryptoKey(secret), fromBase64(data));
	return new TextDecoder().decode(plain);
}
