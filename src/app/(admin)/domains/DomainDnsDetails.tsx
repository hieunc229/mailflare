import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { dnsAuthDescriptions, domainSetupRecords, getDnsAuthItemClass } from "./utils";
import { ROW_GRID, StatusBadge, StatusRow } from "./status-row";
import DnsRecordTable from "./DnsRecordTable";
import { toDnsTableRecord } from "./dns-record-utils";
import { SetupSnapshotContext } from "./setup-snapshot-context";
import CloudflareReceivingConfig from "./CloudflareReceivingConfig";
import ReceivingSetupSection from "./ReceivingSetupSection";
import SendingSetupSection from "./SendingSetupSection";
import { PluginSlot } from "@/plugins/plugin-slot";
import { defaultReceivingCopy, defaultSendingCopy, sendsThroughCloudflare } from "./platform-utils";
import type { DnsAuthRecord, DomainDnsDetailsProps } from "./types";

export default function DomainDnsDetails({
	mailOff = false,
	domain,
	dns,
	onSetup,
	setupRecord,
	setupMessage,
	onSendingProviderChange,
	sendingProviderBusy,
	sendingProviderMessage,
	onReceivingProviderChange,
	receivingProviderBusy,
	receivingProviderMessage,
	onDnsChanged,
	platform,
	onRecheck,
	recheckVersion,
}: DomainDnsDetailsProps) {
	const { t } = useLanguage();
	const audit = dns.audit;
	const [rechecking, setRechecking] = useState(false);
	async function recheck() {
		setRechecking(true);
		// The page reports a failed recheck itself.
		try { await onRecheck(); } catch { /* reported */ } finally { setRechecking(false); }
	}
	const manual = domain.zoneId === "manual" && !domain.dnsSkipped;
	// Nothing can create records for these, so list them instead of offering a setup button.
	const byHand = domain.zoneId === "manual" && (!domain.dnsSkipped || !platform.managesDns);
	const setupRecords = domainSetupRecords(domain);
	const manualRecords = domain.zoneId === "manual"
		? dns.routing.missing.filter((record) => record.type === "MX" ? setupRecords.includes("mx") : !record.content?.startsWith("v=spf1") || setupRecords.includes("spf"))
		: [];
	const viaCloudflare = sendsThroughCloudflare(platform);
	const subdomain = dns.sendingSubdomain;
	const sendingOk = platform.mailer === "smtp" || (platform.mailer !== "none" && (subdomain ? dns.sendingEnabled : manual && domain.sendingEnabled));
	const sendingLabel = subdomain
		? t("domains.sendingFor", { name: subdomain.name, state: dns.sendingEnabled ? t("domains.enabled") : t("domains.disabled") })
		: manual
			? domain.sendingEnabled
				? t("domains.sendingConfigured")
				: t("domains.sendingNotConfigured")
			: t("domains.sendingNotSet");
	// A manual zone has no routing records to read, so the published MX decides.
	const byMx = domain.zoneId === "manual";
	const routingOk = byMx ? audit?.mx.status === "ok" : dns.routing.missing.length === 0 && (dns.routing.records.length > 0 || domain.routingEnabled);
	const routingLabel = byMx
		? t(audit?.mx.status === "ok" ? "dns.found" : audit?.mx.status === "missing" ? "dns.missing" : "dns.notVerified")
		: routingOk
			? t("domains.routingConfigured")
			: dns.routing.missing.length > 0
				? t("domains.recordsMissing", { count: dns.routing.missing.length })
				: t("domains.noRoutingRecords");

	const auditRow = (record: DnsAuthRecord) => {
		if (!audit) return null;
		const item = audit[record];
		const ok = item.status === "ok";
		return (
			<li key={record} className={`${ROW_GRID} ${getDnsAuthItemClass(item.status)}`}>
				<StatusBadge ok={ok} tone={item.status === "missing" ? "red" : "neutral"} />
				<span className="min-w-0">
					<span className="block font-medium text-neutral-900">{t("domains.recordLabel", { label: item.label })}</span>
					<span className="block text-xs text-neutral-500">{t(dnsAuthDescriptions[record])}</span>
				</span>
				{ok ? (
					<span className="min-w-0 break-all text-neutral-500">{item.found.length > 0 ? item.found.join(", ") : item.name}</span>
				) : byHand ? (
					<span className="min-w-0 break-all text-neutral-500">{item.name}</span>
				) : (
					<Button
						variant="outline"
						size="sm"
						className="shrink-0 bg-white"
						disabled={setupRecord === record}
						title={t("domains.createRecord", { label: item.label })}
						onClick={() => onSetup?.(record)}
					>
						{setupRecord === record ? t("domains.settingUp") : t("domains.setup")}
					</Button>
				)}
			</li>
		);
	};

	// DKIM belongs to Cloudflare's sending subdomain, which only a managed zone has.
	const needsDkim = viaCloudflare && !byMx;
	const sendingCopy = defaultSendingCopy(platform);

	const cloudflareConfig = (
		<ul className="space-y-2">
			{viaCloudflare ? (
				<StatusRow ok={!!sendingOk} title={t("domains.emailSending")} hint={t("domains.emailSendingHint")}>{sendingLabel}</StatusRow>
			) : (
				<StatusRow ok={!!sendingOk} title={t(sendingCopy.titleKey)} hint={t(sendingCopy.descriptionKey)}>
					{t(platform.mailer === "smtp" ? "domains.sendingConfigured" : "domains.sendingNotConfigured")}
				</StatusRow>
			)}
			{needsDkim && auditRow("dkim")}
		</ul>
	);

	const receivingCopy = defaultReceivingCopy(platform);
	const ownReceiving = platform.runtime !== "cloudflare";
	const cloudflareReceiving = (
		<CloudflareReceivingConfig
			domainId={domain.id}
			title={ownReceiving ? t(receivingCopy.titleKey) : t("domains.emailRouting")}
			hint={ownReceiving ? t(receivingCopy.descriptionKey) : t("domains.emailRoutingHint")}
			routingOk={routingOk}
			routingLabel={routingLabel}
			manual={byHand}
			onChanged={onDnsChanged}
		/>
	);

	if (mailOff) {
		return (
			<div className="px-4 pb-4 pt-4 text-sm text-fg-muted sm:px-5 sm:pb-5">
				{t("domains.mailOff")}
			</div>
		);
	}

	return (
		<SetupSnapshotContext.Provider value={dns.setup}>
		<div className="px-4 pb-4 pt-4 sm:px-5 sm:pb-5">
			{audit && (
				<section>
					<div className="flex items-center justify-between gap-4">
						<div className="min-w-0">
							<h2 className="text-base font-semibold text-neutral-900">{t("domains.setupTitle")}</h2>
							<p className="mt-0.5 text-sm text-neutral-500">
								{t("domains.setupDescription")}
							</p>
						</div>
						<Button variant="secondary" className="shrink-0 text-sm" disabled={rechecking} onClick={() => void recheck()}>
							{rechecking ? t("domains.checking") : t("domains.recheckDns")}
						</Button>
					</div>
					<ul className="mt-3 space-y-2">
						{setupRecords.map(auditRow)}
					</ul>
					{byHand && (
						<p className="mt-3 text-xs text-neutral-500">
							{t("domains.manualDnsNote")}
						</p>
					)}
					{manualRecords.length > 0 && (
						<DnsRecordTable className="mt-2" rowClassName="bg-neutral-50" hostname={domain.hostname} records={manualRecords.map(toDnsTableRecord)} />
					)}
					{setupMessage && <p role="alert" className="text-xs text-red-600">{setupMessage}</p>}
				</section>
			)}
			{/* A send-as domain only sends: its mail still arrives wherever its MX points, so nothing here touches receiving. */}
			{!domain.sendAs && <ReceivingSetupSection
				key={`receiving-${recheckVersion}`}
				domain={domain}
				platform={platform}
				onChange={onReceivingProviderChange}
				busy={receivingProviderBusy}
				message={receivingProviderMessage}
				cloudflareConfig={cloudflareReceiving}
				cloudflareOk={routingOk}
			/>}
			<SendingSetupSection
				key={`sending-${recheckVersion}`}
				domain={domain}
				platform={platform}
				onChange={onSendingProviderChange}
				busy={sendingProviderBusy}
				message={sendingProviderMessage}
				cloudflareConfig={cloudflareConfig}
				cloudflareOk={!!sendingOk && (!needsDkim || audit?.dkim.status === "ok")}
			/>
			<PluginSlot name="domains.detail" domain={domain} runtime={platform.runtime} />
		</div>
		</SetupSnapshotContext.Provider>
	);
}
