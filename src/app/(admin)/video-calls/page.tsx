"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLanguage } from "@/components/language-provider";
import { Alert, EmptyState, List, ListRow, PageHeader, Panel, Radio, SkeletonRows } from "@/design-system";
import { fetchVideoSettings, saveVideoProvider } from "./utils";

export default function VideoCallsPage() {
	const { t } = useLanguage();
	const queryClient = useQueryClient();
	const settings = useQuery({ queryKey: ["admin-video-calls"], queryFn: fetchVideoSettings });
	const save = useMutation({ mutationFn: saveVideoProvider, onSuccess: (data) => queryClient.setQueryData(["admin-video-calls"], data) });
	const error = save.error?.message ?? (settings.isError ? settings.error.message : null);
	const options = [{ provider: "", name: t("videoCalls.none") }, ...(settings.data?.providers ?? [])];

	return (
		<div className="space-y-6">
			<PageHeader title={t("videoCalls.title")} description={t("videoCalls.description")} />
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
		</div>
	);
}
