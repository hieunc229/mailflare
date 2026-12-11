"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Button, confirmDestructive, EmptyState, List, ListRow, PageHeader, SkeletonRows } from "@mailflare/plugin-sdk/host/design-system";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { deleteCall, fetchMeetings, startCall } from "./page-utils";

/** The Calls page: start a call now, and the calls of your events and ones you started. */
export default function VideoCallsPage() {
	const { t } = useLanguage();
	const queryClient = useQueryClient();
	const [copied, setCopied] = useState<string | null>(null);
	const meetings = useQuery({ queryKey: ["calls"], queryFn: fetchMeetings });
	const start = useMutation({
		mutationFn: startCall,
		onSuccess: ({ joinUrl }) => {
			window.open(joinUrl, "_blank", "noopener");
			void queryClient.invalidateQueries({ queryKey: ["calls"] });
		},
	});
	const remove = useMutation({
		mutationFn: deleteCall,
		onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["calls"] }),
	});
	const error = start.error?.message ?? remove.error?.message ?? (meetings.isError ? meetings.error.message : null);

	async function copy(id: string, url: string) {
		await navigator.clipboard.writeText(url).catch(() => undefined);
		setCopied(id);
		setTimeout(() => setCopied((current) => (current === id ? null : current)), 2000);
	}

	async function askDelete(id: string) {
		if (await confirmDestructive({ title: t("videoCalls.page.deleteTitle"), message: t("videoCalls.page.deleteMessage"), confirmLabel: t("videoCalls.page.delete") })) remove.mutate(id);
	}

	return (
		<div className="mx-auto max-w-3xl space-y-6">
			<div className="flex items-start justify-between gap-4">
				<PageHeader title={t("videoCalls.page.title")} description={t("videoCalls.page.description")} />
				<div className="flex shrink-0 gap-2">
					<Button variant="outline" disabled={start.isPending} onClick={() => start.mutate(false)}>{t("videoCalls.page.startAudio")}</Button>
					<Button disabled={start.isPending} onClick={() => start.mutate(true)}>{start.isPending ? t("videoCalls.page.starting") : t("videoCalls.page.start")}</Button>
				</div>
			</div>
			{error && <Alert tone="danger" role="alert">{error}</Alert>}
			{meetings.isPending && <SkeletonRows />}
			{meetings.data && meetings.data.length === 0 && <EmptyState>{t("videoCalls.page.empty")}</EmptyState>}
			{meetings.data && meetings.data.length > 0 && (
				<List aria-label={t("videoCalls.page.list")}>
					{meetings.data.map((meeting) => (
						<ListRow key={meeting.id} className="items-center justify-between gap-3">
							<div className="min-w-0">
								<p className="font-medium text-fg">{meeting.instant ? t("videoCalls.page.instant") : t("videoCalls.page.event")} · {meeting.video ? t("videoCalls.page.modeVideo") : t("videoCalls.page.modeAudio")}</p>
								<p className="text-sm text-fg-muted">{new Date(meeting.startsAt).toLocaleString()}</p>
							</div>
							<div className="flex shrink-0 items-center gap-2">
								<Button variant="outline" size="sm" onClick={() => void copy(meeting.id, meeting.joinUrl)}>{copied === meeting.id ? t("videoCalls.page.copied") : t("videoCalls.page.copy")}</Button>
								<Button variant="outline" size="sm" disabled={remove.isPending} onClick={() => void askDelete(meeting.id)}>{t("videoCalls.page.delete")}</Button>
								<Button asChild size="sm"><a href={meeting.joinUrl} target="_blank" rel="noopener noreferrer">{t("videoCalls.page.join")}</a></Button>
							</div>
						</ListRow>
					))}
				</List>
			)}
		</div>
	);
}
