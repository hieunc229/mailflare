"use client";

import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { Select, SettingRow } from "@/design-system";
import { saveUserTimeZonePreference } from "@/lib/time/client";
import { formatCurrentTimeInZone, listTimeZones, updateUserTimeZone } from "./time-zone-form-utils";
import type { TimeZoneFormProps } from "./time-zone-form-types";

export function TimeZoneForm({ userId, initialTimeZone }: TimeZoneFormProps) {
	const { t } = useLanguage();
	const [timeZone, setTimeZone] = useState(initialTimeZone ?? "");
	const [synced, setSynced] = useState({ userId, initialTimeZone });
	if (synced.userId !== userId || synced.initialTimeZone !== initialTimeZone) {
		setSynced({ userId, initialTimeZone });
		setTimeZone(initialTimeZone ?? "");
	}
	const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

	async function save(next: string) {
		if (!userId) return;
		try { formatCurrentTimeInZone(next.trim() || deviceTimeZone); }
		catch { throw new Error(t("settings.timeZone.failed")); }
		const saved = await updateUserTimeZone(next);
		setTimeZone(saved ?? "");
		saveUserTimeZonePreference(userId, saved);
	}

	const [error, setError] = useState<string | null>(null);
	const zones = listTimeZones(deviceTimeZone);
	if (timeZone && !zones.includes(timeZone)) zones.push(timeZone);

	async function choose(next: string) {
		setError(null);
		try { await save(next); }
		catch (caught) { setError(caught instanceof Error ? caught.message : t("settings.timeZone.failed")); }
	}

	return (
		<SettingRow
			label={t("settings.timeZone.title")}
			htmlFor="account-time-zone"
			description={error ? <span role="alert" className="block text-danger">{error}</span> : undefined}
		>
			<Select id="account-time-zone" plain value={timeZone} disabled={!userId} onChange={(event) => void choose(event.target.value)} className="text-sm">
				<option value="">{t("settings.timeZone.placeholder", { zone: deviceTimeZone })}</option>
				{zones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
			</Select>
		</SettingRow>
	);
}
