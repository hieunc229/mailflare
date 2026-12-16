"use client";

import { SettingsPage, SettingsSection } from "@/components/settings/settings-page";
import { useLanguage } from "@/components/language-provider";
import { AppearanceSettings } from "@/components/settings/appearance-settings";
import { InboxReadingLayoutSettings } from "@/components/settings/inbox-reading-layout-settings";
import { InboxThreadingSettings } from "@/components/settings/inbox-threading-settings";

export default function SettingsAppearancePage() {
	const { t } = useLanguage();
	return (
		<SettingsPage sections crumbs={[{ label: t("settings.nav.appearance") }]}>
			<SettingsSection>
				<AppearanceSettings />
				<InboxReadingLayoutSettings />
			</SettingsSection>
			<SettingsSection title={t("settingsPage.appearance.threading")} description={t("settingsPage.appearance.threadingDescription")}>
				<InboxThreadingSettings />
			</SettingsSection>
		</SettingsPage>
	);
}
