"use client";

import { useSearchParams } from "next/navigation";
import { useLanguage } from "@/components/language-provider";
import { SettingsHeading } from "@/components/settings/settings-heading";
import { parseSettingsParam, SETTINGS_PARAM } from "@/components/settings/settings-modal-utils";
import { PluginSlot, usePluginSettingsPages } from "@/plugins/plugin-slot";

export default function PluginSettingsPage() {
	const { t } = useLanguage();
	const { pluginId } = parseSettingsParam(useSearchParams().get(SETTINGS_PARAM) ?? "");
	const pages = usePluginSettingsPages();
	const page = pages.find((item) => item.id === pluginId) ?? pages[0];
	if (!page) return null;

	return (
		<div className="pb-4">
			<h1 className="sr-only">{t("admin.nav.plugins")}</h1>
			<section className="space-y-4">
				<SettingsHeading title={page.title} description={page.description} />
				<PluginSlot name="settings.plugins" only={page.id} />
			</section>
		</div>
	);
}
