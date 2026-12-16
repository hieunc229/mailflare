import { selectStorage, type StorageChoice } from "@/lib/storage/selection";
import { storagePlugins } from "@/lib/platform/registry";

/** The storage in use, from `MAILFLARE_STORAGE` or else the variables that are set. Throws when the named one cannot be used. */
export function activeStorage(env: CloudflareEnv): StorageChoice {
	return selectStorage(env, storagePlugins());
}
