"use client";

import { Select, SettingRow } from "@/design-system";
import { Skeleton } from "@/components/ui/skeleton";
import { useEffect, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import {
	loadRemoteContentPolicy,
	updateRemoteContentMode,
	type RemoteContentMode,
} from "@/components/messages/use-remote-content-utils";

const OPTIONS = [
	{ mode: "ask", title: "settings.remoteContent.ask" },
	{ mode: "new_sender", title: "settings.remoteContent.newSender" },
	{ mode: "allow", title: "settings.remoteContent.allow" },
] as const;

export function RemoteContentSettings() {
	const { t } = useLanguage();
	const [mode, setMode] = useState<RemoteContentMode>("allow");
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		loadRemoteContentPolicy()
			.then((policy) => { if (!cancelled) setMode(policy.mode); })
			.catch((loadError) => { if (!cancelled) setError(loadError instanceof Error ? loadError.message : t("settings.remoteContent.failed")); })
			.finally(() => { if (!cancelled) setLoading(false); });
		return () => { cancelled = true; };
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const choose = (next: RemoteContentMode) => {
		const previous = mode;
		setMode(next);
		setSaving(true);
		setError(null);
		updateRemoteContentMode(next)
			.then(setMode)
			.catch((updateError) => {
				setMode(previous);
				setError(updateError instanceof Error ? updateError.message : t("settings.remoteContent.failed"));
			})
			.finally(() => setSaving(false));
	};

	return (
		<div>
			<SettingRow label={t("settingsPage.inbox.remoteContent")} htmlFor="remote-content-mode" description={t("settingsPage.inbox.remoteContentDescription")} info={t("settingsPage.inbox.remoteContentDescriptionInfo")}>
				{loading ? <div className="flex md:justify-end"><Skeleton className="h-9 w-56" /></div> : (
					<Select id="remote-content-mode" value={mode} disabled={saving} onChange={(event) => choose(event.target.value as RemoteContentMode)} plain className="text-sm">
						{OPTIONS.map((option) => <option key={option.mode} value={option.mode}>{t(option.title)}</option>)}
					</Select>
				)}
			</SettingRow>
			{error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
		</div>
	);
}
