"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLanguage } from "@/components/language-provider";
import { Alert, Badge, EmptyState, List, ListRow, PageHeader, Panel, SkeletonRows, Switch } from "@/design-system";
import { PluginSlot } from "@/plugins/plugin-slot";
import { fetchPlugins, setPluginEnabled } from "./utils";

export default function PluginsPage() {
	const { t } = useLanguage();
	const queryClient = useQueryClient();
	const plugins = useQuery({ queryKey: ["plugins"], queryFn: fetchPlugins });
	const toggle = useMutation({
		mutationFn: setPluginEnabled,
		onSuccess: (data) => queryClient.setQueryData(["plugins"], data),
	});
	const error = toggle.error?.message ?? (plugins.isError ? t("plugins.loadFailed") : null);

	return (
		<div className="space-y-6">
			<PageHeader title={t("plugins.title")} description={t("plugins.description")} />
			{error && <Alert tone="danger" role="alert">{error}</Alert>}
			{plugins.isPending && <SkeletonRows />}
			{plugins.data?.plugins.length === 0 && (
				<Panel>
					<EmptyState>{t("plugins.empty")}</EmptyState>
				</Panel>
			)}
			<List>
				{plugins.data?.plugins.map((plugin) => (
					<ListRow key={plugin.id} className="items-start justify-between">
						<div className="min-w-0 space-y-2">
							<div>
								<p className="font-medium text-fg">{plugin.name}</p>
								{plugin.description && <p className="text-sm text-fg-muted">{plugin.description}</p>}
								<p className="text-xs text-fg-muted">{t("plugins.version", { version: plugin.version })}</p>
							</div>
							<div className="flex flex-wrap items-center gap-1 text-xs text-fg-muted">
								<span>{t("plugins.permissions")}</span>
								{plugin.capabilities.map((capability) => <Badge key={capability}>{capability}</Badge>)}
							</div>
							{plugin.requires.length > 0 && (
								<p className="text-xs text-fg-muted">{t("plugins.requires")} {plugin.requires.join(", ")}</p>
							)}
						</div>
						<Switch
							checked={plugin.enabled}
							disabled={toggle.isPending}
							onCheckedChange={(enabled) => toggle.mutate({ id: plugin.id, enabled })}
							aria-label={t("plugins.toggle", { name: plugin.name })}
						/>
					</ListRow>
				))}
			</List>
			<PluginSlot name="admin.page" />
		</div>
	);
}
