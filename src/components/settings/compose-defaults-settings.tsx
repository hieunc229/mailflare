"use client";

import { SettingRow } from "@/design-system";
import { Skeleton } from "@/components/ui/skeleton";
import { useEffect, useState } from "react";
import { loadComposePreferences, updateComposePreferences } from "@/components/compose/compose-preferences-utils";
import { useLanguage } from "@/components/language-provider";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { DEFAULT_UNDO_SEND_SECONDS, UNDO_SEND_OPTIONS, parseUndoSendSeconds } from "@/lib/compose/compose-utils";
import type { ComposePreferences } from "@/lib/compose/types";

/** Account-wide composer defaults; each message can still change the read receipt in the composer. */
export function ComposeDefaultsSettings() {
	const { t } = useLanguage();
	const [preferences, setPreferences] = useState<ComposePreferences>({ trackOpensDefault: false, undoSendSeconds: DEFAULT_UNDO_SEND_SECONDS });
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let active = true;
		void loadComposePreferences()
			.then((loaded) => {
				if (active) setPreferences(loaded);
			})
			.catch(() => {
				if (active) setError(t("settings.compose.failed"));
			})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => {
			active = false;
		};
	}, [t]);

	function change(patch: Partial<ComposePreferences>) {
		const previous = preferences;
		setPreferences({ ...preferences, ...patch });
		setSaving(true);
		setError(null);
		void updateComposePreferences(patch)
			.then(setPreferences)
			.catch((saveError) => {
				setPreferences(previous);
				setError(saveError instanceof Error && saveError.message === "MIGRATION_REQUIRED" ? t("settings.compose.migrationRequired") : t("settings.compose.failed"));
			})
			.finally(() => setSaving(false));
	}

	return (
		<div>
			<SettingRow label={t("settings.compose.trackOpensTitle")} description={t("settings.compose.trackOpensDescription")} info={t("settings.compose.trackOpensDescriptionInfo")}>
				{loading ? <div className="flex md:justify-end"><Skeleton className="h-6 w-11 rounded-full" /></div> : <Switch
					checked={preferences.trackOpensDefault}
					disabled={loading || saving}
					onCheckedChange={(trackOpensDefault) => change({ trackOpensDefault })}
					aria-label={t("settings.compose.trackOpensTitle")}
				/>}
			</SettingRow>
			<SettingRow label={t("settings.compose.undoTitle")} htmlFor="compose-undo-send" description={t("settings.compose.undoDescription")}>
				{loading ? <div className="flex md:justify-end"><Skeleton className="h-9 w-32" /></div> : <Select
					id="compose-undo-send"
					value={String(preferences.undoSendSeconds)}
					disabled={loading || saving}
					className="py-1.5 text-sm text-neutral-900"
					onChange={(event) => {
						const undoSendSeconds = parseUndoSendSeconds(event.target.value);
						if (undoSendSeconds !== null) change({ undoSendSeconds });
					}}
				>
					{UNDO_SEND_OPTIONS.map((seconds) => (
						<option key={seconds} value={seconds}>
							{seconds === 0 ? t("settings.compose.undoOff") : t("settings.compose.undoSeconds", { seconds })}
						</option>
					))}
				</Select>}
			</SettingRow>
			{error && <p role="alert" className="text-sm text-red-600">{error}</p>}
		</div>
	);
}
