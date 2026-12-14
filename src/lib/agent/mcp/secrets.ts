/**
 * MCP tokens must be sent to their server, so they cannot be hashed. With `MCP_ENCRYPTION_KEY` set they are
 * stored as AES-256-GCM ciphertext and the key stays outside the database, so a leaked database or backup does
 * not reveal them. It does not protect against someone who can read the server's environment.
 */
export const MIN_MCP_KEY_LENGTH = 16;

/** Its own key first, else the installation's. */
const mcpKey = (env: CloudflareEnv) => env.MCP_ENCRYPTION_KEY || env.MAILFLARE_ENCRYPTION_KEY;

export function isMcpEncryptionAvailable(env: CloudflareEnv): boolean {
	return (mcpKey(env)?.length ?? 0) >= MIN_MCP_KEY_LENGTH;
}

async function encryptionKey(env: CloudflareEnv): Promise<CryptoKey> {
	if (!isMcpEncryptionAvailable(env)) throw new Error(`MCP_ENCRYPTION_KEY is missing or shorter than ${MIN_MCP_KEY_LENGTH} characters`);
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(mcpKey(env)));
	return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

/** `context` binds the ciphertext to one row and address, so it cannot be moved to a server that would receive it. */
export async function encryptMcpSecret(env: CloudflareEnv, secret: string, context: string): Promise<string> {
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(context) }, await encryptionKey(env), new TextEncoder().encode(secret));
	return `v1.${toBase64(iv)}.${toBase64(new Uint8Array(data))}`;
}

export async function decryptMcpSecret(env: CloudflareEnv, stored: string, context: string): Promise<string> {
	const [version, iv, data] = stored.split(".");
	if (version !== "v1" || !iv || !data) throw new Error("Unreadable MCP credential");
	const key = await encryptionKey(env);
	try {
		const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv), additionalData: new TextEncoder().encode(context) }, key, fromBase64(data));
		return new TextDecoder().decode(plain);
	} catch {
		throw new Error("This MCP credential cannot be decrypted. MCP_ENCRYPTION_KEY may have changed; remove it and add it again.");
	}
}
