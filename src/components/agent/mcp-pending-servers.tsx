"use client";

import { useLanguage } from "@/components/language-provider";
import { Button, Panel } from "@/design-system";
import type { McpPendingServersProps } from "./types";

/** Servers used only in this chat, with the buttons that save them later. */
export function McpPendingServers({ servers, busy, onSave, onRemove }: McpPendingServersProps) {
	const { t } = useLanguage();
	if (!servers.length) return null;
	return <div className="mx-auto w-full max-w-3xl space-y-2 px-4 pb-2">
		{servers.map((server) => <Panel key={server.id} className="flex flex-wrap items-center justify-end gap-2 text-xs">
			<div className="min-w-0 flex-1">
				<p className="truncate font-medium">{server.name}</p>
				<p className="truncate text-fg-muted">{t("agent.mcp.unsaved", { url: server.url })}</p>
			</div>
			<Button type="button" size="sm" disabled={busy} onClick={() => onSave(server, false)}>{t("agent.mcp.save")}</Button>
			<Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onSave(server, true)}>{t("agent.mcp.alwaysSave")}</Button>
			<Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => onRemove(server)}>{t("mcp.settings.remove")}</Button>
		</Panel>)}
	</div>;
}
