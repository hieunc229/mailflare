import { defineDatabaseDriver } from "@mailflare/plugin-sdk";

export default defineDatabaseDriver({
	driver: "neon",
	load: () => import("@neondatabase/serverless"),
});
