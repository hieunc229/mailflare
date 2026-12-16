"use client";

import { useLanguage } from "@/components/language-provider";
import { BrowserNotificationSettings } from "@/components/settings/browser-notification-settings";
import { PushNotificationSettings } from "@/components/settings/push-notification-settings";
import { SettingsPage } from "@/components/settings/settings-page";

export default function SettingsNotificationsPage() {
	const { t } = useLanguage();
	return (
		<SettingsPage crumbs={[{ label: t("settingsPage.inbox.notifications") }]}>
			<BrowserNotificationSettings />
			<PushNotificationSettings />
		</SettingsPage>
	);
}
