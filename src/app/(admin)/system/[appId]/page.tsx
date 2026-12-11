"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useLanguage } from "@/components/language-provider";
import { Alert, EmptyState, PageHeader, Panel, SkeletonRows, Switch } from "@/design-system";
import { AppPage, hasAppScreen } from "@/plugins/app-pages";
import { resetVisibleApps } from "@/plugins/use-visible-apps";
import { changePlugin, fetchPlugins } from "../../plugins/utils";

/**
 * One app, opened from Admin -> System: its on/off switch and, below it, the settings screen its package provides
 * (`settings` in the app's pages). The screen works while the app is off, so it can be set up before it is switched on.
 */
export default function AppSettingsPage() {
	const { t } = useLanguage();
	const queryClient = useQueryClient();
	const params = useParams();
	const appId = typeof params.appId === "string" ? params.appId : "";
	const plugins = useQuery({ queryKey: ["admin-plugins"], queryFn: fetchPlugins });
	const change = useMutation({
		mutationFn: changePlugin,
		onSuccess: (data) => {
			queryClient.setQueryData(["admin-plugins"], data);
			// The apps menu and the system page read their own answers.
			resetVisibleApps();
			void queryClient.invalidateQueries({ queryKey: ["admin-system"] });
		},
	});
	const app = plugins.data?.plugins.find((plugin) => plugin.id === appId && plugin.kind === "app" && plugin.inBuild);
	const error = change.error?.message ?? (plugins.isError ? plugins.error.message : null);

	return (
		<div className="space-y-6">
			<Link href="/system" className="text-sm text-fg-muted hover:text-fg">{t("system.app.back")}</Link>
			{plugins.isPending && <SkeletonRows />}
			{error && <Alert tone="danger" role="alert">{error}</Alert>}
			{plugins.data && !app && <Panel><EmptyState>{t("system.app.notFound")}</EmptyState></Panel>}
			{app && (
				<>
					<div className="flex items-start justify-between gap-4">
						<PageHeader title={app.name} description={app.description ?? undefined} />
						<Switch checked={app.enabled} disabled={change.isPending || !!app.required} onCheckedChange={(enabled) => change.mutate({ id: app.id, action: enabled ? "enable" : "disable" })} aria-label={t("plugins.toggle", { name: app.name })} />
					</div>
					{!app.enabled && <Alert tone="warning" role="status">{t("system.app.off", { name: app.name })}</Alert>}
					{hasAppScreen(app.id, "settings") ? <AppPage app={app.id} page="settings" /> : <Panel><EmptyState>{t("system.app.noSettings")}</EmptyState></Panel>}
				</>
			)}
		</div>
	);
}
