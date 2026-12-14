"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLanguage } from "@/components/language-provider";
import { Alert, Badge, Button, confirmDestructive, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, EmptyState, List, ListRow, PageHeader, Panel, SkeletonRows, Switch } from "@/design-system";
import { PluginSlot } from "@/plugins/plugin-slot";
import { ConflictScreen } from "@/components/conflicts/conflict-screen";
import type { ConflictItem } from "@/components/conflicts/conflict-types";
import { changePlugin, downloadPluginData, fetchPlugins, fetchPluginData, removePluginData } from "./utils";

export default function PluginsPage() {
	const { t } = useLanguage();
	const queryClient = useQueryClient();
	const plugins = useQuery({ queryKey: ["admin-plugins"], queryFn: fetchPlugins });
	const change = useMutation({
		mutationFn: changePlugin,
		onSuccess: (data) => {
			queryClient.setQueryData(["admin-plugins"], data);
			// The enabled list every plugin slot reads.
			return queryClient.invalidateQueries({ queryKey: ["plugins"] });
		},
	});
	const wipe = useMutation({
		mutationFn: removePluginData,
		onSuccess: (data) => queryClient.setQueryData(["admin-plugins"], data),
	});
	// Removing an app that has data, or installing over data it left, asks first (the same screen as a restore conflict).
	const [asking, setAsking] = useState<{ id: string; name: string; enabled: boolean; mode: "remove" | "install"; rows: number } | null>(null);
	const [working, setWorking] = useState(false);
	const [actionError, setActionError] = useState<string | null>(null);
	const ask = async (plugin: { id: string; name: string; enabled: boolean; ownsData: boolean; removalBlockedUnlessDataKept: boolean }, mode: "remove" | "install") => {
		setActionError(null);
		let rows = 0;
		if (plugin.ownsData) rows = await fetchPluginData(plugin.id).then((summary) => summary.tables.reduce((total, table) => total + (table.exists ? table.rows : 0), 0), () => 0);
		if (!rows) return void change.mutate({ id: plugin.id, action: mode, ...(mode === "remove" && plugin.removalBlockedUnlessDataKept ? { keepData: true } : {}) });
		setAsking({ id: plugin.id, name: plugin.name, enabled: plugin.enabled, mode, rows });
	};
	const decide = async (decision: string) => {
		if (!asking) return;
		setWorking(true);
		setActionError(null);
		try {
			const { id } = asking;
			const startFresh = async () => {
				if (asking.enabled) await changePlugin({ id, action: "disable" });
				await removePluginData(id);
			};
			if (asking.mode === "remove") {
				if (decision === "keep-data") await changePlugin({ id, action: "remove", keepData: true });
				else {
					if (decision === "download-remove") await downloadPluginData(id);
					else if (!(await confirmDestructive({ title: t("plugins.removeDataTitle", { name: asking.name }), message: t("plugins.removeDataMessage", { name: asking.name }), confirmLabel: t("plugins.removeData"), requireText: asking.name }))) return;
					await startFresh();
					await changePlugin({ id, action: "remove" });
				}
			} else if (decision === "start-empty") {
				await downloadPluginData(id);
				await removePluginData(id);
				await changePlugin({ id, action: "install" });
			} else await changePlugin({ id, action: "install" });
			setAsking(null);
			await queryClient.invalidateQueries({ queryKey: ["admin-plugins"] });
			await queryClient.invalidateQueries({ queryKey: ["plugins"] });
		} catch (cause) {
			setActionError(cause instanceof Error ? cause.message : String(cause));
		} finally {
			setWorking(false);
		}
	};
	const conflict = (): ConflictItem | null => {
		if (!asking) return null;
		return asking.mode === "remove"
			? { id: "remove", message: t("plugins.conflict.remove", { name: asking.name, rows: asking.rows }), options: [
				{ id: "download-remove", label: t("plugins.conflict.downloadRemove"), recommended: true },
				{ id: "keep-data", label: t("plugins.conflict.keepData") },
				{ id: "remove-data", label: t("plugins.conflict.removeData") },
				{ id: "cancel", label: t("conflicts.cancel") },
			] }
			: { id: "install", message: t("plugins.conflict.install", { name: asking.name, rows: asking.rows }), options: [
				{ id: "use-existing", label: t("plugins.conflict.useExisting"), recommended: true },
				{ id: "start-empty", label: t("plugins.conflict.startEmpty") },
				{ id: "cancel", label: t("conflicts.cancel") },
			] };
	};
	const busy = change.isPending || wipe.isPending || working;
	const error = actionError ?? change.error?.message ?? wipe.error?.message ?? (plugins.isError ? t("plugins.loadFailed") : null);
	const sync = plugins.data?.sync;
	const awaiting = plugins.data?.plugins.some((plugin) => plugin.needsRedeploy) ?? false;

	return (
		<div className="space-y-6">
			<PageHeader title={t("plugins.title")} description={t("plugins.description")} />
			{error && <Alert tone="danger" role="alert">{error}</Alert>}
			{sync?.state === "failed" && <Alert tone="danger" role="alert">{t("plugins.syncFailed")} {sync.detail}</Alert>}
			{awaiting && sync && (
				<Alert tone="warning" role="status">
					{sync.state === "manual" ? `${t("plugins.redeployManual")} ${sync.detail ?? ""}` : t("plugins.redeployAutomatic")}
				</Alert>
			)}
			{plugins.isPending && <SkeletonRows />}
			{plugins.data?.plugins.length === 0 && (
				<Panel>
					<EmptyState>{t("plugins.empty")}</EmptyState>
				</Panel>
			)}
			<List>
				{plugins.data?.plugins.map((plugin) => {
					const wanted = plugin.choice === "install" || (plugin.inBuild && plugin.choice !== "remove");
					return (
						<ListRow key={plugin.id} className="items-start justify-between gap-4">
							<div className="min-w-0 space-y-2">
								<div>
									<div className="flex flex-wrap items-center gap-2">
										<p className="font-medium text-fg">{plugin.name}</p>
										{plugin.inBuild && <Badge>{t("plugins.inBuild")}</Badge>}
										{plugin.needsRedeploy && <Badge>{t("plugins.needsRedeploy")}</Badge>}
									</div>
									{plugin.description && <p className="text-sm text-fg-muted">{plugin.description}</p>}
									<p className="text-xs text-fg-muted">{t("plugins.version", { version: plugin.version })}</p>
								</div>
								{plugin.missing.length > 0 && (
									<Alert tone="warning">
										<p className="font-medium">{t("plugins.missing")}</p>
										{plugin.missing.map((message) => <p key={message}>{message}</p>)}
									</Alert>
								)}
								{plugin.capabilities.length > 0 && (
									<div className="flex flex-wrap items-center gap-1 text-xs text-fg-muted">
										<span>{t("plugins.permissions")}</span>
										{plugin.capabilities.map((capability) => <Badge key={capability}>{capability}</Badge>)}
									</div>
								)}
								{plugin.requires.length > 0 && <p className="text-xs text-fg-muted">{t("plugins.requires")} {plugin.requires.join(", ")}</p>}
								{plugin.usedBecause && <p className="text-xs text-fg-muted">{t("plugins.inUse")} {plugin.usedBecause}</p>}
							</div>
							<div className="flex shrink-0 items-center gap-3">
								{wanted ? (
									<Button
										variant="outline"
										size="sm"
										disabled={busy || (!!plugin.removalBlockedBy && !plugin.removalBlockedUnlessDataKept)}
										title={plugin.removalBlockedBy ?? undefined}
										onClick={() => void ask(plugin, "remove")}
									>
										{t("plugins.remove")}
									</Button>
								) : (
									<Button size="sm" disabled={change.isPending} onClick={() => void ask(plugin, "install")}>
										{t("plugins.install")}
									</Button>
								)}
								{plugin.ownsData && (
									<Button
										variant="outline"
										size="sm"
										disabled={busy || !!plugin.dataCleanupBlockedBy}
										title={plugin.dataCleanupBlockedBy ?? undefined}
										onClick={async () => {
											if (!(await confirmDestructive({ title: t("plugins.removeDataTitle", { name: plugin.name }), message: t("plugins.removeDataMessage", { name: plugin.name }), confirmLabel: t("plugins.removeData"), requireText: plugin.name }))) return;
											wipe.mutate(plugin.id);
										}}
									>
										{t("plugins.removeData")}
									</Button>
								)}
								{plugin.inBuild && (plugin.kind === "feature" || plugin.kind === "app") && (
									<Switch
										checked={plugin.enabled}
										disabled={change.isPending || !!plugin.required}
										onCheckedChange={(enabled) => change.mutate({ id: plugin.id, action: enabled ? "enable" : "disable" })}
										aria-label={t("plugins.toggle", { name: plugin.name })}
									/>
								)}
							</div>
						</ListRow>
					);
				})}
			</List>
			<Dialog open={!!asking} onOpenChange={(open) => !open && !working && setAsking(null)}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{asking ? t(asking.mode === "remove" ? "plugins.conflict.removeTitle" : "plugins.conflict.installTitle", { name: asking.name }) : ""}</DialogTitle>
						<DialogDescription>{t("plugins.conflict.description")}</DialogDescription>
					</DialogHeader>
					{conflict() ? <ConflictScreen conflicts={[conflict() as ConflictItem]} confirmLabel={t("plugins.conflict.go")} busy={working} onConfirm={(decisions) => void decide(Object.values(decisions)[0])} onCancel={() => setAsking(null)} /> : null}
				</DialogContent>
			</Dialog>
			<PluginSlot name="admin.page" />
		</div>
	);
}
