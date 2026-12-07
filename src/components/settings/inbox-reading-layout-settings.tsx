"use client";

import { ChoicePicker, Preview, SettingRow } from "@/design-system";
import { useLanguage } from "@/components/language-provider";
import { Switch } from "@/components/ui/switch";
import { useTwoColumnReading } from "@/components/messages/use-two-column-reading";
import { useAutoAdvanceEnabled } from "@/components/messages/use-auto-advance";

export function InboxReadingLayoutSettings() {
	const { t } = useLanguage();
	const [twoColumnReading, setTwoColumnReading] = useTwoColumnReading();
	const [autoAdvance, setAutoAdvance] = useAutoAdvanceEnabled();

	return (
		<div>
			<SettingRow label={t("settings.reading.title")} description={t("settings.reading.description")} wide>
				<ChoicePicker
					label={t("settings.reading.title")}
					value={twoColumnReading ? "columns" : "rows"}
					onChange={(next) => setTwoColumnReading(next === "columns")}
					options={[
						{ value: "columns", label: t("settings.reading.columns"), preview: <Preview layout="columns" /> },
						{ value: "rows", label: t("settings.reading.rows"), preview: <Preview layout="rows" /> },
					]}
				/>
			</SettingRow>
			<SettingRow label={t("settings.reading.autoAdvanceTitle")} description={t("settings.reading.autoAdvanceDescription")}>
				<Switch checked={autoAdvance} onCheckedChange={setAutoAdvance} aria-label={t("settings.reading.autoAdvanceTitle")} />
			</SettingRow>
		</div>
	);
}
