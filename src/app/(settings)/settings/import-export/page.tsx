"use client";

import SettingsExportPage from "@/app/(settings)/settings/export/page";
import SettingsImportPage from "@/app/(settings)/settings/import/page";
import { useLanguage } from "@/components/language-provider";
import { SettingsPage, SettingsSection } from "@/components/settings/settings-page";

export default function SettingsImportExportPage() {
	const { t } = useLanguage();
	return (
		<SettingsPage sections crumbs={[{ label: t("settings.nav.importExport") }]}>
			<SettingsSection><SettingsImportPage embedded /></SettingsSection>
			<SettingsSection title={t("settings.nav.export")} keepTitle><SettingsExportPage embedded /></SettingsSection>
		</SettingsPage>
	);
}
