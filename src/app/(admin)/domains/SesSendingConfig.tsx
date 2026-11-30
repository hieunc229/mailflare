"use client";

import { useCallback, useEffect, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import type { SesSendingView } from "@/lib/aws/ses-sending-types";
import DnsRecordTable from "./DnsRecordTable";
import ProviderSetupGate from "./ProviderSetupGate";
import { awsSeed, sesSendingSeed } from "./setup-seed-utils";
import { useRememberSetup, useSetupSnapshot } from "./setup-snapshot-context";
import AwsCredentialsPanel from "./AwsCredentialsPanel";
import { requestJson } from "./api";
import { StatusRow } from "./status-row";

type SesResponse = { credentials?: boolean; ses?: SesSendingView | null; error?: string };

export default function SesSendingConfig({ domainId, hostname, onStatus }: { domainId: string; hostname: string; onStatus?: (status: string | null) => void }) {
	const { t } = useLanguage();
	const saved = useSetupSnapshot();
	const [seed] = useState(() => sesSendingSeed(saved));
	const [credentials, setCredentials] = useState<boolean | null>(seed?.credentials ?? null);
	const [view, setView] = useState<SesSendingView | null>(seed?.view ?? null);
	const [loading, setLoading] = useState(!seed);
	// Latched after the first load, so later reloads keep what is on screen.
	const [settled, setSettled] = useState(!!seed);
	const [credentialsLoaded, setCredentialsLoaded] = useState(() => !!awsSeed(saved));
	const onCredentialsLoaded = useCallback(() => setCredentialsLoaded(true), []);
	const [reload, setReload] = useState(0);
	const [busy, setBusy] = useState<"setup" | "verify" | "test" | null>(null);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");

	useRememberSetup("ses-sending-view", view);

	useEffect(() => {
		let active = true;
		requestJson<SesResponse>(`/api/domains/${domainId}/ses`, "GET")
			.then((data) => { if (active) { setCredentials(data.credentials ?? true); setView(data.ses ?? null); setError(data.error ?? ""); } })
			.catch((err) => { if (active) setError(err instanceof Error ? err.message : t("ses.unreachable")); })
			.finally(() => { if (active) { setLoading(false); setSettled(true); } });
		return () => { active = false; };
	}, [domainId, reload, t]);

	useEffect(() => {
		if (loading) return;
		onStatus?.(credentials === false ? "no_credentials" : view ? (view.verified ? "verified" : view.registered ? "pending" : "not_registered") : null);
	}, [loading, credentials, view, onStatus]);

	const run = useCallback(async (kind: "setup" | "verify" | "test", action: () => Promise<void>) => {
		setBusy(kind);
		setError("");
		setNotice("");
		try { await action(); } catch (err) { setError(err instanceof Error ? err.message : t("domains.requestFailed")); } finally { setBusy(null); }
	}, [t]);

	const domainAction = (action: "setup" | "verify") => run(action, async () => {
		const data = await requestJson<SesResponse>(`/api/domains/${domainId}/ses`, "POST", { action });
		setView(data.ses ?? null);
	});
	const sendTest = () => run("test", async () => {
		const data = await requestJson<{ to: string }>(`/api/domains/${domainId}/ses`, "POST", { action: "test" });
		setNotice(t("resend.testSent", { to: data.to }));
	});

	const onCredentials = useCallback((configured: boolean) => {
		setCredentials(configured);
		setLoading(true);
		setReload((value) => value + 1);
	}, []);

	const label = loading ? t("ses.checking")
		: !view ? t("ses.cannotRead")
		: view.verified ? t("ses.verified")
		: !view.registered ? t("ses.notAdded")
		: view.missingDns === 0 ? t("ses.waiting", { status: view.dkimStatus.toLowerCase() })
		: view.missingDns ? t("ses.missingDkim", { count: view.missingDns })
		: t("ses.dkim", { status: view.dkimStatus.toLowerCase() });
	const buttonLabel = !view ? null
		: !view.registered ? t("domains.setup")
		: view.dnsManaged && view.missingDns !== 0 ? t("domains.setup")
		: t("resend.btn.verify");

	return (
		<ProviderSetupGate ready={settled && credentialsLoaded}>
			<AwsCredentialsPanel domainId={domainId} need="sending" onLoaded={onCredentialsLoaded} onChanged={onCredentials} />
			{credentials && (
				<ul className="space-y-2">
					<StatusRow
						ok={!!view?.verified}
						title={t("resend.domain")}
						hint={t("ses.domainHint")}
						action={view?.verified ? (
							<Button size="sm" variant="outline" className="bg-white" disabled={busy !== null} onClick={() => void sendTest()}>{busy === "test" ? t("resend.sending") : t("resend.sendTest")}</Button>
						) : buttonLabel && !loading ? (
							<Button size="sm" variant="outline" className="bg-white" disabled={busy !== null} onClick={() => void domainAction(view?.registered && (!view.dnsManaged || view.missingDns === 0) ? "verify" : "setup")}>
								{busy === "verify" ? t("domains.checking") : busy === "setup" ? t("domains.working") : buttonLabel}
							</Button>
						) : undefined}
					>
						{label}
					</StatusRow>
					{view?.productionAccess === false && (
						<StatusRow ok={false} title={t("aws.sandbox")} hint={t("ses.sandboxHint")}>
							{t("ses.sandboxDetail")}
						</StatusRow>
					)}
				</ul>
			)}
			{view && view.registered && !view.verified && !view.dnsManaged && <p className="text-xs text-neutral-500">{t("ses.addCnames")}</p>}
			{view && view.registered && !view.verified && view.dnsManaged && view.missingDns === 0 && <p className="text-xs text-neutral-500">{t("resend.propagate")}</p>}
			{view && view.registered && !view.verified && view.records.length > 0 && (
				<DnsRecordTable hostname={hostname} records={view.records} />
			)}
			{notice && <p role="status" className="text-xs text-green-700">{notice}</p>}
			{error && <p role="alert" className="text-xs text-red-600">{error}</p>}
		</ProviderSetupGate>
	);
}
