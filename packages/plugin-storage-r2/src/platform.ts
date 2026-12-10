import { defineStorageConnector } from "@mailflare/plugin-sdk/platform";

/** The `BUCKET` binding of the Worker, which is already an R2 bucket. */
export default defineStorageConnector({
	id: "r2",
	name: "Cloudflare R2",
	open: (env) => (env.BUCKET as R2Bucket | undefined) ?? null,
});
