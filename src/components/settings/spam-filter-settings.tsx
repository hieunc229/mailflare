"use client";

import { Radio, SettingRow } from "@/design-system";
import { Skeleton } from "@/components/ui/skeleton";
import { useEffect, useState } from "react";
import { authFetch } from "@/lib/auth/client";
import { useLanguage } from "@/components/language-provider";
import { Switch } from "@/components/ui/switch";

type Strictness = "relaxed" | "normal" | "strict";
type SpamSettings = { enabled?: boolean; strictness?: Strictness; error?: string };

const STRICTNESS_OPTIONS = [
	{ value: "relaxed", title: "settings.spam.strictness.relaxed" },
	{ value: "normal", title: "settings.spam.strictness.normal" },
	{ value: "strict", title: "settings.spam.strictness.strict" },
] as const;

export function SpamFilterSettings() {
	const { t } = useLanguage();
	const [enabled, setEnabled] = useState(true);
	const [strictness, setStrictness] = useState<Strictness>("strict");
	const [loading, setLoading] = useState(true);
	const [loaded, setLoaded] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		void authFetch("/api/settings/spam")
			.then(async (response) => {
				const data = await response.json() as SpamSettings;
				if (!response.ok) throw new Error(data.error ?? t("settings.spam.loadFailed"));
				setEnabled(data.enabled !== false);
				setStrictness(data.strictness ?? "strict");
			})
			.catch((nextError) => setError(nextError instanceof Error ? nextError.message : t("settings.spam.loadFailed")))
			.finally(() => { setLoading(false); setLoaded(true); });
	}, []);

	async function updateEnabled(nextEnabled: boolean) {
		const previous = enabled;
		setEnabled(nextEnabled);
		setLoading(true);
		setError(null);
		try {
			const response = await authFetch("/api/settings/spam", {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ enabled: nextEnabled }),
			});
			const data = await response.json() as { enabled?: boolean; error?: string };
			if (!response.ok) throw new Error(data.error ?? t("settings.spam.updateFailed"));
			setEnabled(data.enabled !== false);
		} catch (nextError) {
			setEnabled(previous);
			setError(nextError instanceof Error ? nextError.message : t("settings.spam.updateFailed"));
		} finally {
			setLoading(false);
		}
	}

	async function updateStrictness(next: Strictness) {
		const previous = strictness;
		setStrictness(next);
		setLoading(true);
		setError(null);
		try {
			const response = await authFetch("/api/settings/spam", {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ strictness: next }),
			});
			const data = await response.json() as SpamSettings;
			if (!response.ok) throw new Error(data.error ?? t("settings.spam.updateFailed"));
			setStrictness(data.strictness ?? next);
		} catch (nextError) {
			setStrictness(previous);
			setError(nextError instanceof Error ? nextError.message : t("settings.spam.updateFailed"));
		} finally {
			setLoading(false);
		}
	}

	return (
		<div>
			<SettingRow label={t("settings.spam.title")} description={t("settings.spam.description")}>
				{!loaded ? <div className="flex md:justify-end"><Skeleton className="h-6 w-11 rounded-full" /></div> : <Switch checked={enabled} disabled={loading} onCheckedChange={(value) => void updateEnabled(value)} aria-label={t("settings.spam.enable")} />}
			</SettingRow>
			<SettingRow label={t("settings.spam.strictness")} description={t("settings.spam.strictnessDescription")}>
				<div role="radiogroup" aria-label={t("settings.spam.strictness")} className="space-y-2">
					{STRICTNESS_OPTIONS.map((option) => (
						<label key={option.value} className="flex cursor-pointer items-center justify-end gap-3">
							<span className="text-sm text-fg">{t(option.title)}</span>
							{!loaded ? <Skeleton className="h-4 w-4 rounded-full" /> : <Radio
								name="spam-strictness"
								checked={strictness === option.value}
								disabled={loading || !enabled}
								onChange={() => void updateStrictness(option.value)}
							/>}
						</label>
					))}
				</div>
			</SettingRow>
			{error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
		</div>
	);
}
