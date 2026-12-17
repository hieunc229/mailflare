import catalogJson from "@/plugins/catalog.json";
import type { PluginCatalog } from "./list-types";

/** The plugins of this build, as the resolver wrote them (`src/plugins/catalog.json`). */
export const catalog = catalogJson as unknown as PluginCatalog;
