"use client";

import { useState } from "react";
import { KeyRound } from "@/components/icons";
import { SettingsPage, SettingsSection } from "@/components/settings/settings-page";
import { useLanguage } from "@/components/language-provider";
import { PasswordSettings } from "@/components/settings/password-settings";
import { PasskeySettings } from "@/components/settings/passkey-settings";
import { TwoStepSettings } from "@/components/settings/two-step-settings";
import { useSecurityStatus } from "@/components/settings/security-status-store";
import { Button } from "@/design-system";

/** Password, passkeys and two-step verification. A passkey-only account sees a short message and a button in place of the password form, and the two-step section unless an authenticator app is still on. */
export default function SecuritySettingsPage() {
	const { t } = useLanguage();
	const { status } = useSecurityStatus();
	const [addingPassword, setAddingPassword] = useState(false);
	const passkeyOnly = status !== null && !status.passwordSet;
	const showPassword = !passkeyOnly || addingPassword;
	// A passkey sign-in is already two factors, so a passkey-only account has no second step to set, unless an authenticator app is still on.
	const showTwoStep = status === null || status.passwordSet || status.totpEnabled;
	return <SettingsPage sections crumbs={[{ label: t("settings.nav.credentials") }, { label: t("settings.nav.password") }]}>
		<SettingsSection id="sign-in" title={t("signIn.passwordTitle")}>
			{showPassword ? <PasswordSettings /> : (
				<div className="flex items-center justify-between gap-4">
					<div className="min-w-0 flex-1">
						<h3 className="text-sm font-semibold text-fg">{t("signIn.passwordTitle")}</h3>
						<p className="mt-1 text-sm text-fg-muted">{t("passkey.noPassword")}</p>
					</div>
					<Button type="button" className="shrink-0" onClick={() => setAddingPassword(true)}>
						<KeyRound className="h-4 w-4" />
						{t("passkey.setPassword")}
					</Button>
				</div>
			)}
		</SettingsSection>
		<SettingsSection bare id="passkeys">
			<PasskeySettings />
		</SettingsSection>
		{showTwoStep && <SettingsSection>
			<TwoStepSettings />
		</SettingsSection>}
	</SettingsPage>;
}
