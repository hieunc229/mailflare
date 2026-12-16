"use client";

import { ApiKeysSettings } from "@/components/settings/api-keys-settings";
import { AppPasswordsSettings } from "@/components/settings/app-passwords-settings";
import { DevicesPage } from "@/components/settings/devices-page";
import { McpCredentialsSettings } from "@/components/settings/mcp-credentials-settings";
import SecuritySettingsPage from "@/app/(settings)/settings/security/page";
import { useSettingsModal } from "@/components/settings/settings-modal-context";

const SECTIONS: { id: string; Section: () => React.ReactNode }[] = [
	{ id: "password", Section: SecuritySettingsPage },
	{ id: "api-keys", Section: ApiKeysSettings },
	{ id: "app-passwords", Section: AppPasswordsSettings },
	{ id: "mcp", Section: McpCredentialsSettings },
	{ id: "devices", Section: DevicesPage },
];

/** Password, API keys, app passwords, MCP credentials and devices: the left menu picks which one shows (Password first). */
export default function CredentialsSettingsPage() {
	const sub = useSettingsModal()?.sub;
	const { id, Section } = SECTIONS.find((section) => section.id === sub) ?? SECTIONS[0];
	return <Section key={id} />;
}
