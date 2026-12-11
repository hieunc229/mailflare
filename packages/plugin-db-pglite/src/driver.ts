import { defineDatabaseDriver } from "@mailflare/plugin-sdk";

export default defineDatabaseDriver({
	driver: "pglite",
	// Variable specifier: PGlite is large and Node-only, so bundlers must not pull it into the Worker.
	load: () => {
		const name = "@electric-sql/pglite";
		return import(/* @vite-ignore */ name);
	},
});
