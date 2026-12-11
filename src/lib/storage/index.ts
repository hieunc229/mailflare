import { getObjectStorageConfig } from "@/lib/storage/b2-config";
import { openB2Bucket } from "@/lib/storage/b2-bucket";
import { findStorageConnector, MissingPlatformConnectorError } from "@/lib/platform/registry";
import { isOffWorkers } from "@/lib/runtime";

const wrapped = new WeakMap<object, CloudflareEnv>();
const proxies = new WeakSet<object>();

/**
 * Returns env with BUCKET served by Backblaze B2 (B2_*) or AWS S3 (S3_*) when configured; otherwise by the R2
 * connector on Workers, or the runtime's own bucket when self-hosted. Every caller reads `env.BUCKET`, so this one
 * place decides where objects live. Proxied rather than spread because Worker bindings are not enumerable.
 */
export function withStorage(env: CloudflareEnv): CloudflareEnv {
	if (proxies.has(env)) return env;
	const cached = wrapped.get(env);
	if (cached) return cached;
	const config = getObjectStorageConfig(env);
	if (!config) return withBindingStorage(env);
	const bucket = openB2Bucket(config);
	const proxy = new Proxy(env, { get: (target, property) => (property === "BUCKET" ? bucket : Reflect.get(target, property)) });
	wrapped.set(env, proxy);
	proxies.add(proxy);
	return proxy;
}

/**
 * With no S3-compatible bucket configured, a Worker stores in its R2 binding, which the R2 connector serves. The
 * self-hosted and Vercel runtimes build their own `BUCKET` (files, Vercel Blob) and need no connector.
 */
function withBindingStorage(env: CloudflareEnv): CloudflareEnv {
	if (isOffWorkers(env)) return env;
	const connector = findStorageConnector("r2");
	if (!connector) throw new MissingPlatformConnectorError("Cloudflare R2", "storage-r2");
	const bucket = connector.open(env as unknown as Record<string, unknown>);
	if (!bucket || bucket === env.BUCKET) return env;
	const proxy = new Proxy(env, { get: (target, property) => (property === "BUCKET" ? bucket : Reflect.get(target, property)) });
	wrapped.set(env, proxy);
	proxies.add(proxy);
	return proxy;
}
