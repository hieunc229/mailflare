"use client";

import { SettingRow } from "@/design-system";
import { useEffect, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { LanguageSelector } from "@/components/language-selector";
import { MailboxSignatureForm } from "./mailbox-signature-form";
import { ProfileForm } from "./profile-form";
import { SettingsPage, SettingsSection } from "./settings-page";
import { TimeZoneForm } from "./time-zone-form";
import type { AccountSettingsResponse } from "./types";
import { loadAccountSettings } from "./utils";

export function AccountSettings() {
	const { t } = useLanguage();
	const [user, setUser] = useState<AccountSettingsResponse["user"]>();
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;

		loadAccountSettings()
			.then((nextUser) => {
				if (!cancelled) setUser(nextUser);
			})
			.catch((err) => {
				if (!cancelled) setError(err instanceof Error ? err.message : t("settings.account.loadFailed"));
			});

		return () => {
			cancelled = true;
		};
	}, [t]);

	if (error) {
		return <p role="alert" className="py-8 text-sm text-red-600">{error}</p>;
	}

	return (
		<SettingsPage sections crumbs={[{ label: t("settings.nav.account") }]}>
			{/* <div>
				<h1 className="text-2xl md:text-3xl font-medium text-neutral-900">Account</h1>
				<p className="mt-1 text-sm text-neutral-500">Manage your account details and sign-in password.</p>
			</div> */}

			<SettingsSection title={t("settings.account.detailsTitle")}>
				<div>
					<ProfileForm initialResetEmail={user ? user.resetEmail ?? "" : undefined} />

					<div>
					<MailboxSignatureForm />
					</div>
				</div>
			</SettingsSection>

			<SettingsSection title={t("settings.account.generalTitle")}>
				<div>
					<SettingRow label={t("language.label")}>
						<LanguageSelector variant="plain" />
					</SettingRow>
					<TimeZoneForm userId={user?.id} initialTimeZone={user?.timeZone} />
				</div>
			</SettingsSection>
		</SettingsPage>
	);
}
