import { useEffect, useState } from "react";
import { loadComposePreferences, Skeleton, Switch, updateComposePreferences, type PluginSlotProps } from "@mailflare/plugin-sdk/ui";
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
			<label className="flex items-start gap-3 rounded-xl bg-surface-subtle p-4">
				<span className="flex-1">
					<span className="block text-sm font-medium text-fg">{t("settings.compose.trackOpensTitle")}</span>
					<span className="mt-1 block text-sm text-fg-muted">{t("settings.compose.trackOpensDescription")}</span>
				</span>
				{loading ? <Skeleton className="h-6 w-12 rounded-full" /> : (
					<Switch checked={enabled} disabled={saving} onCheckedChange={change} aria-label={t("settings.compose.trackOpensTitle")} />
				)}
			</label>
			{error && <p role="alert" className="px-4 pt-2 text-sm text-danger">{t(error === "migration" ? "domains.tracking.migrationRequired" : "domains.tracking.requestFailed")}</p>}
		</div>
	);
}
