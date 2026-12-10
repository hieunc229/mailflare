"use client";

import { SettingRow } from "@/design-system";
import { Skeleton } from "@/components/ui/skeleton";
import { useState } from "react";
import { useShowFullRecipientAddresses } from "@/components/messages/use-show-full-recipient-addresses";
import { useLanguage } from "@/components/language-provider";
import { Switch } from "@/components/ui/switch";

export function RecipientAddressSettings() {
	const { t } = useLanguage();
	const { enabled, error, isLoading, setEnabled } = useShowFullRecipientAddresses();
	const [saving, setSaving] = useState(false);
	const [saveError, setSaveError] = useState<string | null>(null);

	return (
		<div>
			<SettingRow label={t("settings.recipient.title")} description={t("settings.recipient.description")} info={t("settings.recipient.descriptionInfo")}>
				{isLoading ? <div className="flex md:justify-end"><Skeleton className="h-6 w-11 rounded-full" /></div> : <Switch
					checked={enabled}
					disabled={isLoading || saving}
					onCheckedChange={(next) => {
						setSaving(true);
						setSaveError(null);
						void setEnabled(next)
							.catch((updateError) => setSaveError(updateError instanceof Error ? updateError.message : t("settings.recipient.failed")))
							.finally(() => setSaving(false));
					}}
					aria-label={t("settings.recipient.title")}
				/>}
			</SettingRow>
			{(saveError || error) && <p role="alert" className="mt-2 text-sm text-red-600">{saveError || error}</p>}
		</div>
	);
}
