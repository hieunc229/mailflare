import { databaseDrivers } from "@/plugins/generated-db";

/** The library of an external database driver, from the connector plugin that is part of this build. */
export async function loadDriver<T>(driver: string): Promise<T> {
	const connector = databaseDrivers.find((candidate) => candidate.driver === driver);
	if (!connector) {
		throw new Error(`The database connector for "${driver}" is not in this build. Set the build variable MAILFLARE_DB_DRIVER=${driver} (or list the connector under "include" in mailflare.plugins.json) and redeploy.`);
	}
	return (await connector.load()) as T;
}
