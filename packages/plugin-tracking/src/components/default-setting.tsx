import { useEffect, useState } from "react";
import { loadComposePreferences, SettingRow, Skeleton, Switch, updateComposePreferences, type PluginSlotProps } from "@mailflare/plugin-sdk/ui";
import { useStrings } from "./use-strings";

/** Whether new messages start with read receipts on. */
export function TrackingDefaultSetting(_props: PluginSlotProps["settings.compose"]) {
	const { t } = useStrings();
	const [enabled, setEnabled] = useState(false);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<"failed" | "migration" | null>(null);

	useEffect(() => {
		let active = true;
		void loadComposePreferences()
			.then((preferences) => {
				if (active) setEnabled(preferences.trackOpensDefault);
			})
			.catch(() => {
				if (active) setError("failed");
			})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => {
			active = false;
		};
	}, []);

	function change(next: boolean) {
		setEnabled(next);
		setSaving(true);
		setError(null);
		void updateComposePreferences({ trackOpensDefault: next })
			.then((preferences) => setEnabled(preferences.trackOpensDefault))
			.catch((cause) => {
				setEnabled(!next);
				setError(cause instanceof Error && cause.message === "MIGRATION_REQUIRED" ? "migration" : "failed");
			})
			.finally(() => setSaving(false));
	}

	return (
		<div>
			<SettingRow label={t("settings.compose.trackOpensTitle")} description={t("settings.compose.trackOpensDescription")} info={t("settings.compose.trackOpensDescriptionInfo")}>
				{loading ? <div className="flex md:justify-end"><Skeleton className="h-6 w-12 rounded-full" /></div> : (
					<Switch checked={enabled} disabled={saving} onCheckedChange={change} aria-label={t("settings.compose.trackOpensTitle")} />
				)}
			</SettingRow>
			{error && <p role="alert" className="text-sm text-danger">{t(error === "migration" ? "domains.tracking.migrationRequired" : "domains.tracking.requestFailed")}</p>}
		</div>
	);
}
