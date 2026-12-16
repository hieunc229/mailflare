import type { SettingsNavSection } from "./settings-nav-types";

export const settingsNavSections: SettingsNavSection[] = [
	{
		labelKey: "settings.nav.general",
		items: [
			{
				href: "/settings/appearance",
				searchPrefixes: ["settingsPage.appearance.", "settings.theme.", "settings.reading.", "settings.threading."],
				labelKey: "settings.nav.appearance",
			},
			{
				href: "/settings/account",
				searchPrefixes: ["accountSettings.", "settings.account.", "settings.profile.", "settings.timeZone.", "settings.signature.", "settings.forwarding", "avatar.", "language."],
				labelKey: "settings.nav.account",
			},
			{
				href: "/settings/inbox",
				searchPrefixes: ["settingsPage.inbox.", "settings.recipient.", "settings.compose.", "settings.shortcuts.", "settings.spam.", "settings.promotions.", "settings.remoteContent.", "settings.trash.", "settings.autoReply.", "rules.", "routing."],
				labelKey: "settings.nav.inbox",
				mainPage: true,
				children: [
					{ id: "subscriptions", labelKey: "navigation.subscriptions" },
					{ id: "rules", labelKey: "settings.nav.rules" },
					{ id: "send-as", labelKey: "settingsPage.inbox.sendAs", requiresSendAs: true },
				],
			},
			{
				href: "/settings/notifications",
				searchPrefixes: ["settings.notifications.", "settings.push."],
				labelKey: "settingsPage.inbox.notifications",
			},
			{
				href: "/settings/credentials",
				searchPrefixes: ["settingsPage.security.", "settings.password.", "signIn.", "passkey.", "twoStep.", "mfa.", "devices.", "apiKeys.", "appPasswords.", "settingsPage.appPasswords.", "emailClients.", "mcp."],
				labelKey: "settings.nav.credentials",
				children: [
					{ id: "password", labelKey: "settings.nav.password" },
					{ id: "api-keys", labelKey: "settings.nav.apiKeys" },
					{ id: "app-passwords", labelKey: "settings.nav.appPasswords" },
					{ id: "mcp", labelKey: "settings.nav.mcpCredentials" },
					{ id: "devices", labelKey: "settings.nav.devices" },
				],
			},
			{
				href: "/settings/import-export",
				searchPrefixes: ["import.", "importPage.", "importJobs.", "export."],
				labelKey: "settings.nav.importExport",
			},
		],
	},
	{
		labelKey: "settings.nav.mailbox",
		items: [
			{
				href: "/settings/mailboxes",
				searchPrefixes: ["mailboxes.", "mailbox.", "aliases."],
				labelKey: "admin.nav.mailboxes",
				requiresMailboxAccess: true,
			},
		],
	},
];

export function isActiveSettingsPath(pathname: string, href: string): boolean {
	return pathname === href || pathname.startsWith(`${href}/`);
}
