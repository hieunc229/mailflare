"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { RefreshCw } from "@/components/icons";
import type { ReceivingChecklistView } from "./types";
import AwsCredentialsPanel from "./AwsCredentialsPanel";
import ProviderSetupGate from "./ProviderSetupGate";
import { awsSeed, receivingSeed } from "./setup-seed-utils";
import { useRememberSetup, useSetupSnapshot } from "./setup-snapshot-context";
import ResendKeyRow from "./ResendKeyRow";
import { requestJson, runReceivingSetup } from "./api";
import { StatusRow } from "./status-row";

type ViewResponse = {
	credentials?: boolean;
	view?: ReceivingChecklistView | null;
	error?: string;
};

type Props = {
	domainId: string;
	provider: "resend" | "ses";
	/** Reports whether the provider is fully ready (null while unknown). */
	onReady?: (ready: boolean | null) => void;
};

const COPY = {
	resend: { hint: "domains.resendReceivingHint" },
	ses: { hint: "domains.sesReceivingHint" },
} as const;

/** Checklist and setup button for receiving through Resend or Amazon SES. */
export default function ReceivingProviderConfig({ domainId, provider, onReady }: Props) {
	const { t } = useLanguage();
	const queryClient = useQueryClient();
	const saved = useSetupSnapshot();
	const [seed] = useState(() => receivingSeed(saved, provider));
	const [credentials, setCredentials] = useState<boolean | null>(seed?.credentials ?? null);
	const [view, setView] = useState<ViewResponse["view"]>(seed?.view ?? null);
	const [loading, setLoading] = useState(!seed);
	// `recheck` asks the provider again instead of taking the saved answer.
	const [reload, setReload] = useState({ count: 0, recheck: false });
	// Latched after the first load, so later reloads keep what is on screen.
	const [settled, setSettled] = useState(!!seed);
	const [credentialsLoaded, setCredentialsLoaded] = useState(() => (provider === "ses" ? !!awsSeed(saved) : !!saved));
	const onCredentialsLoaded = useCallback(() => setCredentialsLoaded(true), []);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");

	useRememberSetup(`${provider}-receiving-view`, view);

	useEffect(() => {
		let active = true;
		requestJson<ViewResponse & { keyConfigured?: boolean }>(`/api/domains/${domainId}/receiving/${provider}${reload.recheck ? "?recheck=true" : ""}`, "GET")
			.then((data) => {
				if (!active) return;
				// The domain's row shows the same checklist.
				queryClient.setQueryData(["receiving-status", domainId, provider], data);
				// Resend has no separate credentials call: the key is the first step of its checklist.
				const keyStep = data.view?.steps.find((step) => step.key === "key");
				setCredentials(provider === "resend" && keyStep ? keyStep.ok : (data.credentials ?? true));
				setView(data.view ?? null);
				setError(data.error ?? "");
			})
			.catch((err) => { if (active) setError(err instanceof Error ? err.message : t("domains.providerUnreachable")); })
			.finally(() => { if (active) { setLoading(false); setSettled(true); } });
		return () => { active = false; };
	}, [domainId, provider, reload, t]);

	useEffect(() => { if (!loading) onReady?.(view ? view.ready : credentials === false ? false : null); }, [loading, view, credentials, onReady]);

	const refresh = useCallback((recheck = false) => { setLoading(true); setReload((value) => ({ count: value.count + 1, recheck })); }, []);

	async function setup() {
		setBusy(true);
		setError("");
		setNotice("");
		try {
			const done = await runReceivingSetup(domainId, provider);
			if (done) setNotice(t("domains.setupFinished"));
			refresh();
		} catch (err) {
			setError(err instanceof Error ? err.message : t("domains.setupFailed"));
		} finally { setBusy(false); }
	}

	const needsSetup = !!view && !view.ready;
	// Resend's setup button sits on its "Receiving enabled" row; the rows after it depend on that step.
	const isResend = provider === "resend";
	const resendDisabled = isResend && view?.steps.find((step) => step.key === "domain")?.ok === false;
	const resendActions = (
		<>
			<Button size="sm" variant="ghost" aria-label={t("aws.recheck")} title={t("aws.recheck")} disabled={busy || loading} onClick={() => refresh(true)}>
				<RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
			</Button>
			{needsSetup && <Button size="sm" variant="outline" className="bg-white" disabled={busy || loading} onClick={() => void setup()}>{busy ? t("domains.working") : t("domains.setup")}</Button>}
		</>
	);
	return (
		<ProviderSetupGate ready={settled && credentialsLoaded}>
			{provider === "ses"
				? <AwsCredentialsPanel domainId={domainId} need="receiving" onLoaded={onCredentialsLoaded} onChanged={(configured) => { setCredentials(configured); refresh(); }} />
				: (
					<ul className="space-y-2">
						<ResendKeyRow configured={credentials} onLoaded={onCredentialsLoaded} onChanged={(configured) => { setCredentials(configured); refresh(); }} onError={setError} />
					</ul>
				)}
			{credentials && (
				<ul className="space-y-2">
					{loading && !view && <li className="list-none text-sm text-neutral-500">{t("domains.checking")}</li>}
					{view?.steps.filter((step) => provider !== "resend" || step.key !== "key").map((step) => (
						<StatusRow
							key={step.key}
							ok={step.ok}
							title={step.label}
							hint=""
							className={resendDisabled && step.key !== "domain" ? "opacity-40" : ""}
							action={isResend && step.key === "domain" && !view.restrictedKey ? resendActions : undefined}
						>
							{step.detail ?? (step.ok ? t("domains.ok") : t("domains.notSetUp"))}
						</StatusRow>
					))}
				</ul>
			)}
			{credentials && view?.restrictedKey && <p className="text-xs text-neutral-500">{t("domains.restrictedKey", { webhook: "\u0001" }).split("\u0001").flatMap((part, index) => index === 0 ? [part] : [<code key={index}>email.received</code>, part])}</p>}
			{credentials && !view?.restrictedKey && isResend && view && (
				<p className="text-xs text-neutral-500">{t(COPY.resend.hint)}</p>
			)}
			{/* Without a checklist (the provider could not be read) this is the only way to retry. */}
			{credentials && !view?.restrictedKey && (!isResend || (!loading && !view)) && (
				<div className="flex flex-wrap items-center justify-between gap-2">
					<p className="text-xs text-neutral-500">{t(COPY[provider].hint)}</p>
					<span className="flex gap-2">
						<Button size="sm" variant="outline" className="bg-white" disabled={busy || loading} onClick={() => refresh(true)}>{loading ? t("domains.checking") : t("aws.recheck")}</Button>
						{needsSetup && <Button size="sm" disabled={busy || loading} onClick={() => void setup()}>{busy ? t("domains.working") : t("domains.setup")}</Button>}
					</span>
				</div>
			)}
			{notice && <p role="status" className="text-xs text-green-700">{notice}</p>}
			{error && <p role="alert" className="text-xs text-red-600">{error}</p>}
		</ProviderSetupGate>
	);
}
