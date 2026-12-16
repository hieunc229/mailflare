"use client";

import { useEffect, useState, type ReactNode } from "react";
import { confirmDestructive } from "@/components/ui/confirm-dialog";
import { useLanguage } from "@/components/language-provider";
import type { TranslationKey } from "@/lib/i18n/types";
import { requestJson } from "./api";
import ProviderSection from "./ProviderSection";
import ReceivingProviderConfig from "./ReceivingProviderConfig";
import EnvProviderStatus from "./EnvProviderStatus";
import ConnectorProviderPanel from "./ConnectorProviderPanel";
import { pluginProviders, useMailProviders } from "./use-mail-providers";
import { canReceiveByDefault, defaultReceivingCopy } from "./platform-utils";
import type { Domain, DomainPlatform, ReceivingProvider } from "./types";

type Option = Exclude<ReceivingProvider, "none">;
type Present = Record<Option, boolean | null>;

const OPTIONS: { id: Option; titleKey: TranslationKey; descriptionKey: TranslationKey }[] = [
	{ id: "cloudflare", titleKey: "domains.opt.cfRouting", descriptionKey: "domains.opt.cfRoutingDesc" },
	{ id: "resend", titleKey: "domains.providerResend", descriptionKey: "domains.opt.resendReceiveDesc" },
	{ id: "ses", titleKey: "domains.providerSes", descriptionKey: "domains.opt.sesReceiveDesc" },
	{ id: "imap", titleKey: "domains.providerImap", descriptionKey: "domains.opt.imapReceiveDesc" },
];

type Props = {
	domain: Domain;
	platform: DomainPlatform;
	onChange?: (provider: ReceivingProvider) => void;
	busy?: boolean;
	message?: string | null;
	/** Cloudflare routing status and setup, rendered by the parent that owns the DNS view. */
	cloudflareConfig: ReactNode;
	cloudflareOk: boolean;
};

export default function ReceivingSetupSection({ domain, platform, onChange, busy, message, cloudflareConfig, cloudflareOk }: Props) {
	const { t } = useLanguage();
	const [present, setPresent] = useState<Present>({ cloudflare: null, resend: null, ses: null, imap: null });
	const [ready, setReady] = useState<Record<string, boolean | null>>({ resend: null, ses: null, imap: null });
	const extras = pluginProviders(useMailProviders(), "receiving");
	const [reload, setReload] = useState(0);
	const [removing, setRemoving] = useState<Option | null>(null);
	const [error, setError] = useState("");

	useEffect(() => {
		let active = true;
		requestJson<Present>(`/api/domains/${domain.id}/receiving`, "GET")
			.then((data) => { if (active) setPresent({ ...data, cloudflare: data.cloudflare ?? null, resend: data.resend ?? null, ses: data.ses ?? null, imap: data.imap ?? null }); })
			.catch(() => { if (active) setPresent({ cloudflare: null, resend: null, ses: null, imap: null }); });
		return () => { active = false; };
	}, [domain.id, domain.receivingProvider, reload]);

	async function cleanUp(option: Option, title: string) {
		if (!await confirmDestructive(t("domains.removeReceivingConfirm", { title, host: domain.hostname }))) return;
		setRemoving(option);
		setError("");
		try {
			await requestJson(`/api/domains/${domain.id}/receiving`, "DELETE", { target: option });
			setReload((value) => value + 1);
		} catch (err) {
			setError(err instanceof Error ? err.message : t("domains.removeConfigFailed"));
		} finally { setRemoving(null); }
	}

	const extra = extras.find((provider) => provider.id === domain.receivingProvider);
	const selected: Option | undefined = OPTIONS.find((option) => option.id === domain.receivingProvider)?.id ?? extra?.id;
	// The default choice is named for this installation, and offered only where it works or is already chosen.
	const choices = OPTIONS
		.filter((option) => option.id !== "cloudflare" || selected === "cloudflare" || canReceiveByDefault(platform))
		.map((option) => (option.id === "cloudflare" ? { ...option, ...defaultReceivingCopy(platform) } : option));

	return (
		<ProviderSection<Option>
			title={t("domains.receivingEmail")}
			hint={selected ? t("domains.setupReceivingDescription") : t("domains.noReceiving")}
			ok={!selected ? null : selected === "cloudflare" ? cloudflareOk : ready[selected]}
			value={domain.receivingProvider}
			options={[
				...choices.map((option) => ({ id: option.id, title: t(option.titleKey), description: t(option.descriptionKey) })),
				...extras.map((provider) => ({ id: provider.id, title: provider.name, description: provider.description ?? "" })),
			]}
			disabled={busy}
			onChange={(provider) => onChange?.(provider)}
			error={message || error}
			key={domain.id}
			storageKey={`${domain.id}:receiving`}
			cleanups={[
				...OPTIONS.filter((option) => option.id !== selected && present[option.id]).map((option) => ({ id: option.id, title: t(option.titleKey) })),
				...extras.filter((provider) => provider.id !== selected && present[provider.id]).map((provider) => ({ id: provider.id, title: provider.name })),
			].map((option) => ({
				title: option.title,
				busy: removing === option.id,
				disabled: removing !== null,
				onClick: () => void cleanUp(option.id, option.title),
			}))}
		>
			{selected === "cloudflare" ? cloudflareConfig
				: selected === "imap" ? <EnvProviderStatus key="imap" url={`/api/domains/${domain.id}/imap-check`} hint={t("domains.imapHint")} onStatus={(value) => setReady((current) => current.imap === value ? current : { ...current, imap: value })} />
				: extra ? <ConnectorProviderPanel key={`${domain.id}:${extra.id}`} domainId={domain.id} provider={extra.id} direction="receiving" hint={extra.description ?? extra.name} onStatus={(value) => setReady((current) => current[extra.id] === value ? current : { ...current, [extra.id]: value })} />
				: selected === "resend" || selected === "ses" ? <ReceivingProviderConfig key={selected} domainId={domain.id} provider={selected} onReady={(value) => setReady((current) => current[selected] === value ? current : { ...current, [selected]: value })} />
				: null}
		</ProviderSection>
	);
}
