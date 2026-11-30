import { defineDatabaseDriver } from "@mailflare/plugin-sdk";

export default defineDatabaseDriver({
	driver: "libsql",
	load: () => import("@libsql/client"),
});
