"use client";

import { SettingsHeading } from "@/components/settings/settings-heading";
import { McpCredentialsSettings } from "@/components/settings/mcp-credentials-settings";
import { Panel } from "@/design-system";
import { useLanguage } from "@/components/language-provider";

export default function McpCredentialsSettingsPage() {
	const { t } = useLanguage();
	return <div className="space-y-4 pb-4">
		<SettingsHeading title={t("mcp.settings.title")} description={t("mcp.settings.description")} />
		<Panel radius="3xl" padding="lg">
			<McpCredentialsSettings />
		</Panel>
	</div>;
}
