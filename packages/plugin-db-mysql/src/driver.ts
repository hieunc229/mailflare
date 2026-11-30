import { defineDatabaseDriver } from "@mailflare/plugin-sdk";

export default defineDatabaseDriver({
	driver: "mysql2",
	load: () => import("mysql2/promise"),
});
