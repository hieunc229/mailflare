import { McpCredentialsSettings } from "@/components/settings/mcp-credentials-settings";
import { PageHeader, Panel } from "@/design-system";
import { getServerTranslator } from "@/lib/i18n/server";

export default async function McpCredentialsSettingsPage() {
	const t = await getServerTranslator();
	return <div className="space-y-4 py-4">
		<PageHeader title={t("mcp.settings.title")} description={t("mcp.settings.description")} />
		<Panel radius="3xl" padding="lg">
			<McpCredentialsSettings />
		</Panel>
	</div>;
}
