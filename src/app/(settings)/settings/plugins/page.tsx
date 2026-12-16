"use client";

import { useSearchParams } from "next/navigation";
import { useLanguage } from "@/components/language-provider";
import { SettingsPage } from "@/components/settings/settings-page";
import { parseSettingsParam, SETTINGS_PARAM } from "@/components/settings/settings-modal-utils";
import { PluginSlot, usePluginSettingsPages } from "@/plugins/plugin-slot";

export default function PluginSettingsPage() {
	const { t } = useLanguage();
	const { pluginId } = parseSettingsParam(useSearchParams().get(SETTINGS_PARAM) ?? "");
	const pages = usePluginSettingsPages();
	const page = pages.find((item) => item.id === pluginId) ?? pages[0];
	if (!page) return null;

	return (
		<SettingsPage crumbs={[{ label: t("admin.nav.plugins") }, { label: page.title }]}>
			<PluginSlot name="settings.plugins" only={page.id} />
		</SettingsPage>
	);
}
