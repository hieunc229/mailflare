import { defineDatabaseDriver } from "@mailflare/plugin-sdk";

export default defineDatabaseDriver({
	driver: "planetscale",
	load: () => import("@planetscale/database"),
});
