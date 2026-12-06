"use client";

import { SettingsHeading } from "@/components/settings/settings-heading";
import { useLanguage } from "@/components/language-provider";
import { AppPasswordsSettings } from "@/components/settings/app-passwords-settings";

export default function EmailAppsSettingsPage() {
	const { t } = useLanguage();
	return <div className="space-y-8 pb-4">
		<section className="space-y-4">
			<SettingsHeading title={t("settingsPage.appPasswords.title")} description={t("settingsPage.appPasswords.description")} />
			<div className="space-y-4 rounded-3xl bg-white p-6">
				<AppPasswordsSettings />
			</div>
		</section>
	</div>;
}
