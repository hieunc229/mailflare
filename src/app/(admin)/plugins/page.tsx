"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLanguage } from "@/components/language-provider";
import { Alert, Badge, Button, confirmDestructive, confirmDialog, EmptyState, List, ListRow, PageHeader, Panel, SkeletonRows, Switch } from "@/design-system";
import { PluginSlot } from "@/plugins/plugin-slot";
import { changePlugin, fetchPlugins, removePluginData } from "./utils";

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
	const busy = change.isPending || wipe.isPending;
	const error = change.error?.message ?? wipe.error?.message ?? (plugins.isError ? t("plugins.loadFailed") : null);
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
										onClick={async () => {
											// The app still has data: removing it leaves the data in place, so a reinstall finds it.
											if (plugin.removalBlockedUnlessDataKept && !(await confirmDialog({ title: t("plugins.keepDataTitle", { name: plugin.name }), message: t("plugins.keepDataMessage", { name: plugin.name }), confirmLabel: t("plugins.keepDataConfirm") }))) return;
											change.mutate({ id: plugin.id, action: "remove", ...(plugin.removalBlockedUnlessDataKept ? { keepData: true } : {}) });
										}}
									>
										{t("plugins.remove")}
									</Button>
								) : (
									<Button size="sm" disabled={change.isPending} onClick={() => change.mutate({ id: plugin.id, action: "install" })}>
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
			<PluginSlot name="admin.page" />
		</div>
	);
}
