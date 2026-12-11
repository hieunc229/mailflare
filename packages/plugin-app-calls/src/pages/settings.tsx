"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, EmptyState, List, ListRow, Panel, Radio, SkeletonRows } from "@mailflare/plugin-sdk/host/design-system";
import { AppSlot } from "@mailflare/plugin-sdk/host/plugins/app-pages";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { fetchVideoSettings, saveVideoProvider } from "./settings-utils";

/** The provider choice. It works while the app is off, so a provider can be chosen before the app is switched on. */
export default function VideoCallsSettings() {
	const { t } = useLanguage();
	const queryClient = useQueryClient();
	const settings = useQuery({ queryKey: ["admin-calls"], queryFn: fetchVideoSettings });
	const save = useMutation({ mutationFn: saveVideoProvider, onSuccess: (data) => queryClient.setQueryData(["admin-calls"], data) });
	const error = save.error?.message ?? (settings.isError ? settings.error.message : null);
	const chosen = settings.data?.providers.find((entry) => entry.provider === settings.data?.chosen);
	const options = [{ provider: "", name: t("videoCalls.none") }, ...(settings.data?.providers ?? [])];

	return (
		<div className="space-y-6">
			<p className="text-sm text-fg-muted">{t("videoCalls.description")}</p>
			{error && <Alert tone="danger" role="alert">{error}</Alert>}
			{save.isSuccess && <Alert tone="success" role="status">{t("videoCalls.saved")}</Alert>}
			{settings.isPending && <SkeletonRows />}
			{settings.data && settings.data.providers.length === 0 && (
				<Panel>
					<EmptyState>{t("videoCalls.noProviders")}</EmptyState>
				</Panel>
			)}
			{settings.data && settings.data.providers.length > 0 && (
				<List aria-label={t("videoCalls.provider")}>
					{options.map((option) => (
						<ListRow key={option.provider || "none"} className="items-center gap-3">
							<label className="flex w-full items-center gap-3">
								<Radio name="video-provider" checked={(settings.data.chosen ?? "") === option.provider} disabled={save.isPending} onChange={() => save.mutate(option.provider || null)} />
								<span className="font-medium text-fg">{option.name}</span>
							</label>
						</ListRow>
					))}
				</List>
			)}
			{/* The chosen provider may bring its own settings (for Cloudflare: which RealtimeKit app to use). */}
			{chosen?.pluginId && <AppSlot key={chosen.pluginId} app={chosen.pluginId} name="settings" />}
		</div>
	);
}
