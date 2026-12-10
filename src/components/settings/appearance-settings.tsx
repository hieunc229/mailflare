"use client";

import { ChoicePicker, Preview, SettingRow } from "@/design-system";
import { useSyncExternalStore } from "react";
import { useLanguage } from "@/components/language-provider";
import type { TranslationKey } from "@/lib/i18n/types";
import {
	readThemePreference,
	saveThemePreference,
	THEME_CHANGED_EVENT,
	type ThemePreference,
} from "@/components/theme-utils";

const OPTIONS: { value: ThemePreference; labelKey: TranslationKey }[] = [
	{ value: "system", labelKey: "settings.theme.system" },
	{ value: "light", labelKey: "settings.theme.light" },
	{ value: "dark", labelKey: "settings.theme.dark" },
];

function subscribeThemePreference(onChange: () => void) {
	window.addEventListener(THEME_CHANGED_EVENT, onChange);
	return () => window.removeEventListener(THEME_CHANGED_EVENT, onChange);
}

const serverThemePreference = (): ThemePreference => "system";

export function AppearanceSettings() {
	const { t } = useLanguage();
	const preference = useSyncExternalStore(subscribeThemePreference, readThemePreference, serverThemePreference);

	return (
		<SettingRow label={t("settings.theme.label")} description={t("settings.theme.description")} info={t("settings.theme.descriptionInfo")} wide>
			<ChoicePicker
				label={t("settings.theme.label")}
				value={preference}
				onChange={saveThemePreference}
				options={OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey), preview: <Preview tone={option.value} /> }))}
			/>
		</SettingRow>
	);
}
