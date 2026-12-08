"use client";

import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { EditableRow } from "@/design-system";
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
	const currentTime = (() => {
		try { return formatCurrentTimeInZone(timeZone || deviceTimeZone); }
		catch { return null; }
	})();

	async function save(next: string) {
		if (!userId) return;
		try { formatCurrentTimeInZone(next.trim() || deviceTimeZone); }
		catch { throw new Error(t("settings.timeZone.failed")); }
		const saved = await updateUserTimeZone(next);
		setTimeZone(saved ?? "");
		saveUserTimeZonePreference(userId, saved);
	}

	return <>
		<EditableRow
			id="account-time-zone"
			list="account-time-zone-options"
			autoComplete="off"
			label={t("settings.timeZone.title")}
			description={<>{t("settings.timeZone.description", { zone: deviceTimeZone })}{currentTime && <span className="block">{t("settings.timeZone.current", { time: currentTime })}</span>}</>}
			info={t("settings.timeZone.descriptionInfo", { zone: deviceTimeZone })}
			value={timeZone}
			placeholder={t("settings.timeZone.placeholder", { zone: deviceTimeZone })}
			disabled={!userId}
			onSave={save}
		/>
		<datalist id="account-time-zone-options">{listTimeZones(deviceTimeZone).map((zone) => <option key={zone} value={zone} />)}</datalist>
	</>;
}
