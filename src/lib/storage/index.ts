import { activeStorage } from "@/lib/storage/active";
import { StorageSelectionError } from "@/lib/storage/selection";
import { openB2Bucket } from "@/lib/storage/b2-bucket";
import { findStorageConnector, MissingPlatformConnectorError, storagePlugins } from "@/lib/platform/registry";
import { isOffWorkers } from "@/lib/runtime";

const wrapped = new WeakMap<object, CloudflareEnv>();
const proxies = new WeakSet<object>();

/**
 * Returns env with BUCKET served by the storage `activeStorage` picks: `MAILFLARE_STORAGE` when set, else Backblaze B2
 * (B2_*), AWS S3 (S3_*), a storage plugin whose variables are set, or the platform's own (R2 on Workers, files on
 * Node, Vercel Blob on Vercel). Every caller reads `env.BUCKET`, so this one place decides where objects live.
 * Proxied rather than spread because Worker bindings are not enumerable. Throws when the named storage cannot be used.
 */
export function withStorage(env: CloudflareEnv): CloudflareEnv {
	if (proxies.has(env)) return env;
	const cached = wrapped.get(env);
	if (cached) return cached;
	const choice = activeStorage(env);
	if (choice.source === "bucket") return serveWith(env, openB2Bucket(choice.config));
	if (choice.source === "plugin") return withPluginStorage(env, choice.provider);
	return withBindingStorage(env);
}

function serveWith(env: CloudflareEnv, bucket: unknown): CloudflareEnv {
	const proxy = new Proxy(env, { get: (target, property) => (property === "BUCKET" ? bucket : Reflect.get(target, property)) });
	wrapped.set(env, proxy);
	proxies.add(proxy);
	return proxy;
}

/** A storage connector plugin serves `BUCKET`. */
function withPluginStorage(env: CloudflareEnv, id: string): CloudflareEnv {
	const vars = env as unknown as Record<string, unknown>;
	const connector = storagePlugins().find((candidate) => candidate.id === id);
	if (!connector) throw new StorageSelectionError(`The storage plugin "${id}" is not in this build.`);
	const bucket = connector.open(vars);
	if (!bucket) throw new Error(`The storage plugin "${id}" is selected but not set up.${connector.problem?.(vars) ? ` ${connector.problem(vars)}` : ""}`);
	return serveWith(env, bucket);
}

/**
 * With the platform's own storage selected, a Worker stores in its R2 binding, which the R2 connector serves. The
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
