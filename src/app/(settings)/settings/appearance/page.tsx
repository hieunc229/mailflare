"use client";

import { SettingsHeading } from "@/components/settings/settings-heading";
import { useLanguage } from "@/components/language-provider";
import { Panel, PanelSection } from "@/design-system";
import { AppearanceSettings } from "@/components/settings/appearance-settings";
import { InboxReadingLayoutSettings } from "@/components/settings/inbox-reading-layout-settings";
import { InboxThreadingSettings } from "@/components/settings/inbox-threading-settings";

export default function SettingsAppearancePage() {
	const { t } = useLanguage();
	return (
		<div className="pb-4">
			<h1 className="sr-only">{t("settings.nav.appearance")}</h1>
			<section className="space-y-4">
				<SettingsHeading title={t("settings.nav.appearance")} description={t("settingsPage.appearance.description")} />
				<Panel padding="none" className="space-y-6">
					<div>
						<AppearanceSettings />
						<InboxReadingLayoutSettings />
					</div>
					<PanelSection title={t("settingsPage.appearance.threading")} description={t("settingsPage.appearance.threadingDescription")}>
						<InboxThreadingSettings />
					</PanelSection>
				</Panel>
			</section>
		</div>
	);
}
