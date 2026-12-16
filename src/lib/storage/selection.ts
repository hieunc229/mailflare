import { getB2Config, getS3Config, describeB2Problem } from "@/lib/storage/b2-config";
import type { B2Config, StorageStatus } from "@/lib/storage/b2-types";

/** The names `MAILFLARE_STORAGE` takes besides the id of a storage plugin. They are the names the storage status reports. */
export const BUILTIN_STORAGE = ["backblaze", "s3", "r2", "files", "vercel-blob"] as const;

type StorageEnv = Parameters<typeof getB2Config>[0] & { MAILFLARE_STORAGE?: string };

/** What a storage plugin gives the selection: its id, and whether its own variables are set. */
export type StorageCandidate = { id: string; configured?(env: Readonly<Record<string, unknown>>): boolean };

export type StorageChoice =
	| { source: "bucket"; provider: "backblaze" | "s3"; config: B2Config }
	| { source: "plugin"; provider: string }
	| { source: "platform"; provider: "r2" | "files" | "vercel-blob" };

/** The chosen storage cannot be used. The message names it and says what to do; nothing else is used instead. */
export class StorageSelectionError extends Error {}

/** `MAILFLARE_STORAGE` as a name: trimmed, lower case, with `b2` as another spelling of `backblaze`. Null when unset. */
export function requestedStorage(env: Pick<StorageEnv, "MAILFLARE_STORAGE">): string | null {
	const value = typeof env.MAILFLARE_STORAGE === "string" ? env.MAILFLARE_STORAGE.trim().toLowerCase() : "";
	if (!value) return null;
	return value === "b2" ? "backblaze" : value;
}

function runtimeProvider(env: StorageEnv): "r2" | "files" | "vercel-blob" {
	if (env.MAILFLARE_RUNTIME === "vercel") return "vercel-blob";
	return env.MAILFLARE_RUNTIME === "node" ? "files" : "r2";
}

const RUNTIME_NAME = { r2: "Cloudflare Workers", files: "the self-hosted Node server", "vercel-blob": "Vercel" } as const;

/**
 * Which storage serves `BUCKET`.
 *
 * `MAILFLARE_STORAGE` set: exactly that one, ahead of everything else (`B2_*` and `S3_*` included). It is one of
 * `backblaze` (or `b2`), `s3`, `r2`, `files`, `vercel-blob`, or the id of a storage plugin. When it is missing from
 * the build, not set up or not available on this runtime, this throws and names it. It never falls back.
 *
 * Not set: B2, then S3, then a plugin whose variables are set, then the platform's own (R2 on Workers, files on
 * Node, Vercel Blob on Vercel).
 */
export function selectStorage(env: StorageEnv, candidates: StorageCandidate[]): StorageChoice {
	const named = requestedStorage(env);
	const plugins = candidates.filter((candidate) => candidate.id !== "r2");
	const vars = env as unknown as Readonly<Record<string, unknown>>;
	if (!named) {
		const b2 = getB2Config(env);
		if (b2) return { source: "bucket", provider: "backblaze", config: b2 };
		const s3 = getS3Config(env);
		if (s3) return { source: "bucket", provider: "s3", config: s3 };
		const plugin = plugins.find((candidate) => candidate.configured?.(vars));
		if (plugin) return { source: "plugin", provider: plugin.id };
		return { source: "platform", provider: runtimeProvider(env) };
	}
	if (named === "backblaze") {
		const config = getB2Config(env);
		if (!config) throw new StorageSelectionError(`MAILFLARE_STORAGE=${named}, but Backblaze B2 is not set up. ${describeB2Problem({ ...env, S3_BUCKET: undefined }) ?? "Set B2_KEY_ID, B2_APPLICATION_KEY, B2_BUCKET and B2_ENDPOINT."}`);
		return { source: "bucket", provider: "backblaze", config };
	}
	if (named === "s3") {
		const config = getS3Config(env);
		if (!config) throw new StorageSelectionError("MAILFLARE_STORAGE=s3, but AWS S3 is not set up. Set S3_BUCKET, S3_REGION and credentials (S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, or AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY).");
		return { source: "bucket", provider: "s3", config };
	}
	if (named === "r2" || named === "files" || named === "vercel-blob") {
		if (runtimeProvider(env) !== named) throw new StorageSelectionError(`MAILFLARE_STORAGE=${named}, but ${named} is only available on ${RUNTIME_NAME[named]}. Name a storage this runtime has, or unset MAILFLARE_STORAGE.`);
		return { source: "platform", provider: named };
	}
	if (!plugins.some((candidate) => candidate.id === named)) {
		throw new StorageSelectionError(`MAILFLARE_STORAGE=${named}, but there is no storage "${named}" in this build. Add its plugin to "plugins" in mailflare.config.json and redeploy, or use one of ${BUILTIN_STORAGE.join(", ")}.`);
	}
	return { source: "plugin", provider: named };
}

/** The storage status for a choice. Credentials are never part of it. */
export function storageStatusOf(choice: StorageChoice): StorageStatus {
	if (choice.source === "bucket") return { provider: choice.provider, configured: true, bucket: choice.config.bucket, endpoint: choice.config.endpoint };
	return { provider: choice.provider, configured: true, bucket: null, endpoint: null };
}
