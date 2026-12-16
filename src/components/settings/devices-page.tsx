"use client";

import { useLanguage } from "@/components/language-provider";
import { DeviceSettings } from "@/components/settings/device-settings";
import { SettingsPage } from "@/components/settings/settings-page";

/** Phones and tablets signed in with the Mailflare app, as a list without a surrounding box. */
export function DevicesPage() {
	const { t } = useLanguage();
	return (
		<SettingsPage bare crumbs={[{ label: t("settings.nav.credentials") }, { label: t("settings.nav.devices") }]}>
			<p className="text-sm text-fg-muted">{t("settingsPage.security.devicesDescription")} {t("settingsPage.security.devicesDescriptionInfo")}</p>
			<DeviceSettings />
		</SettingsPage>
	);
}
