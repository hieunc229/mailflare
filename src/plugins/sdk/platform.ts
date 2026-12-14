/** SDK entry for platform connectors (object storage, D1). Server only. */
import type { D1Connector, StorageConnector } from "./platform-types";

export type * from "./platform-types";

export function defineStorageConnector(connector: Omit<StorageConnector, "type">): StorageConnector {
	return { type: "storage", ...connector };
}

export function defineD1Connector(connector: Omit<D1Connector, "type">): D1Connector {
	return { type: "d1", ...connector };
}
