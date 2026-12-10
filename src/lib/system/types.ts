import type { SetupCheckResult } from "@mailflare/plugin-sdk";
import type { CatalogPlugin } from "@/lib/plugins/list-types";
import type { UpdateStatus } from "./versions";

export type CheckRow = {
	id: string;
	title: string;
	/** `system` or a plugin id. */
	owner: string;
	result: SetupCheckResult | null;
	run: () => Promise<SetupCheckResult>;
};

export type SystemItem = {
	id: string;
	name: string;
	kind: CatalogPlugin["kind"];
	version: string;
	inBuild: boolean;
	enabled: boolean;
	status: SetupCheckResult["status"];
	checks: { id: string; title: string; status: SetupCheckResult["status"]; message: string; fix: string | null }[];
	compatibility: { ok: boolean; problems: string[] };
	update: UpdateStatus | null;
};

export type SystemOverview = {
	systemVersion: string;
	system: SystemItem;
	items: SystemItem[];
	/** Null until someone asked for it. */
	updatesCheckedAt: string | null;
};
