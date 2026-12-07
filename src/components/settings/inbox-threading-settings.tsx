"use client";

import { SettingRow } from "@/design-system";
import { useLanguage } from "@/components/language-provider";
import { Switch } from "@/components/ui/switch";
import { useConversationView } from "@/components/messages/use-conversation-view";
import { useLatestMessagesFirst } from "@/components/messages/use-latest-messages-first";

export function InboxThreadingSettings() {
	const { t } = useLanguage();
	const [conversationView, setConversationView] = useConversationView();
	const [latestMessagesFirst, setLatestMessagesFirst] = useLatestMessagesFirst();

	return (
		<div>
			<SettingRow label={t("settings.threading.groupTitle")} description={t("settings.threading.groupDescription")}>
				<Switch checked={conversationView} onCheckedChange={setConversationView} aria-label={t("settings.threading.groupTitle")} />
			</SettingRow>
			<SettingRow label={t("settings.threading.latestTitle")} description={t("settings.threading.latestDescription")}>
				<Switch checked={latestMessagesFirst} onCheckedChange={setLatestMessagesFirst} aria-label={t("settings.threading.latestTitle")} />
			</SettingRow>
		</div>
	);
}
