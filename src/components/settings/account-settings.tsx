"use client";

import { SettingRow } from "@/design-system";
import { useEffect, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { LanguageSelector } from "@/components/language-selector";
import { MailboxSignatureForm } from "./mailbox-signature-form";
import { ProfileForm } from "./profile-form";
import { SettingsHeading } from "./settings-heading";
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
		<div className="space-y-12 pb-4">
			<h1 className="sr-only">{t("settings.nav.account")}</h1>
			{/* <div>
				<h1 className="text-2xl md:text-3xl font-medium text-neutral-900">Account</h1>
				<p className="mt-1 text-sm text-neutral-500">Manage your account details and sign-in password.</p>
			</div> */}

			<section className="space-y-4">
				<SettingsHeading title={t("settings.account.detailsTitle")} description={t("settings.account.detailsDescription")} />
				<div>
					<ProfileForm initialResetEmail={user ? user.resetEmail ?? "" : undefined} />

					<div>
					<MailboxSignatureForm />
					</div>
				</div>
			</section>

			<section className="space-y-4">
				<SettingsHeading title={t("settings.account.generalTitle")} description={t("settings.account.generalDescription")} />
				<div>
					<SettingRow label={t("language.label")}>
						<div className="[&>div]:px-0 [&_label]:sr-only"><LanguageSelector /></div>
					</SettingRow>
					<TimeZoneForm userId={user?.id} initialTimeZone={user?.timeZone} />
				</div>
			</section>
		</div>
	);
}
