/** What core and the Email app's JMAP server both need to agree on (the server lives in packages/plugin-app-email/src/jmap). */

/** Where JMAP uploads are kept in object storage; the raw-mail sweep removes old ones. */
export const UPLOAD_PREFIX = "jmap-uploads";

/** Origin clients should use for JMAP: the configured APP_URL, else the origin the request arrived on. */
export function jmapOrigin(env: Pick<CloudflareEnv, "APP_URL">, request: Request): string {
	return env.APP_URL?.trim().replace(/\/+$/, "") || new URL(request.url).origin;
}

/** The full session URL a client without /.well-known discovery needs. */
export function jmapSessionUrl(env: Pick<CloudflareEnv, "APP_URL">, request: Request): string {
	return `${jmapOrigin(env, request)}/jmap/session`;
}
