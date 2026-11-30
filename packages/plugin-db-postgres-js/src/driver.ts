import { defineDatabaseDriver } from "@mailflare/plugin-sdk";

export default defineDatabaseDriver({
	driver: "postgres-js",
	load: () => import("postgres"),
});
