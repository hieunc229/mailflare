"use client";

import { useEffect, useState } from "react";
import { confirmDestructive } from "@/components/ui/confirm-dialog";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import type { AwsCapabilityReport, AwsConfigStatus } from "@/lib/aws/aws-types";
import { ApiError, requestJson } from "./api";
import CredentialRow from "./CredentialRow";
import { StatusRow } from "./status-row";
import { awsSeed } from "./setup-seed-utils";
import { useRememberSetup, useSetupSnapshot } from "./setup-snapshot-context";

type Props = {
	/** Where the permission report is saved. */
	domainId: string;
	/** Which capabilities the caller needs, so only those rows are shown. */
	need: "sending" | "receiving";
	/** Called after the user saved, re-checked or removed the credentials. */
	onChanged?: (configured: boolean, report: AwsCapabilityReport | null) => void;
	/** Called once the first load, including the permission check, has finished. */
	onLoaded?: () => void;
};

type AwsField = "accessKeyId" | "secretAccessKey" | "region";
type PanelResponse = { status: AwsConfigStatus; policy: unknown; report?: AwsCapabilityReport | null };

const REGION_HINTS = ["us-east-1", "us-east-2", "us-west-2", "eu-west-1", "eu-west-2", "eu-central-1", "ap-southeast-2", "ap-northeast-1", "ca-central-1"];

/** Whether an error body carries the capability report the panel renders. */
function isCapabilityReport(value: unknown): value is AwsCapabilityReport {
	return typeof value === "object" && value !== null && Array.isArray((value as AwsCapabilityReport).missing);
}

/**
 * AWS credentials shared by SES sending and receiving. Saving validates them
 * with AWS (identity, then a harmless call per service) and lists any permission
 * the key lacks, along with the IAM policy that grants everything.
 */
export default function AwsCredentialsPanel({ domainId, need, onChanged, onLoaded }: Props) {
	const { t } = useLanguage();
	const saved = useSetupSnapshot();
	const [seed] = useState(() => awsSeed(saved));
	const [status, setStatus] = useState<AwsConfigStatus | null>(seed?.status ?? null);
	const [policy, setPolicy] = useState<unknown>(seed?.policy ?? null);
	const [report, setReport] = useState<AwsCapabilityReport | null>(seed?.report ?? null);
	const url = `/api/admin/aws?domain=${encodeURIComponent(domainId)}`;
	const [accessKeyId, setAccessKeyId] = useState("");
	const [secretAccessKey, setSecretAccessKey] = useState("");
	const [region, setRegion] = useState("");
	// Fields confirmed before all three exist; AWS can only check them together.
	const [staged, setStaged] = useState<Partial<Record<AwsField, string>>>({});
	const [busy, setBusy] = useState<"save" | "check" | "remove" | null>(null);
	const [error, setError] = useState("");
	/** Capabilities of credentials a save refused, kept so their IAM policy can be shown next to the message. */
	const [rejected, setRejected] = useState<AwsCapabilityReport | null>(null);

	useRememberSetup("aws-report", report);
	useEffect(() => {
		if (saved && status) saved.aws = { status, policy };
	}, [saved, status, policy]);

	useEffect(() => {
		let active = true;
		requestJson<PanelResponse>(url, "GET")
			.then(async (data) => {
				if (!active) return;
				setStatus(data.status);
				setPolicy(data.policy);
				if (!data.status.configured) return;
				// The saved report stands until the user rechecks.
				if (data.report) { setReport(data.report); return; }
				const checked = await requestJson<{ report: AwsCapabilityReport }>(url, "POST", {});
				if (active) setReport(checked.report);
			})
			.catch((err) => { if (active) { setError(err instanceof Error ? err.message : t("aws.loadFailed")); setStatus((current) => current ?? { configured: false, source: null, region: null, accessKeyHint: null, accountId: null }); } })
			.finally(() => { if (active) onLoaded?.(); });
		return () => { active = false; };
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	async function run(kind: "save" | "check" | "remove", action: () => Promise<void>) {
		setBusy(kind);
		setError("");
		try { await action(); } catch (err) { setError(err instanceof Error ? err.message : t("domains.requestFailed")); } finally { setBusy(null); }
	}

	const save = (field: AwsField, value: string) => run("save", async () => {
		const next = { ...staged, [field]: value.trim() };
		if (!status?.configured && !(next.accessKeyId && next.secretAccessKey && next.region)) {
			setStaged(next);
			return;
		}
		let data: { status: AwsConfigStatus; report: AwsCapabilityReport };
		try {
			// Saved credentials fill in whatever is not sent.
			data = await requestJson<{ status: AwsConfigStatus; report: AwsCapabilityReport }>(url, "PUT", next);
		} catch (err) {
			// The server refuses to save credentials that lack SES permissions, and answers with the report
			// and the policy that would fix it. Keep both so the panel can show them under the message.
			const body = err instanceof ApiError ? err.data as { report?: unknown; policy?: unknown } | undefined : undefined;
			if (body && isCapabilityReport(body.report)) {
				setReport(null);
				setRejected(body.report);
				if (body.policy) setPolicy(body.policy);
			}
			throw err;
		}
		setStatus(data.status);
		setReport(data.report);
		setRejected(null);
		setStaged({});
		setRegion("");
		setSecretAccessKey("");
		setAccessKeyId("");
		onChanged?.(true, data.report);
	});
	const check = () => run("check", async () => {
		const data = await requestJson<{ report: AwsCapabilityReport }>(url, "POST", {});
		setReport(data.report);
		setRejected(null);
		onChanged?.(true, data.report);
	});
	const remove = () => run("remove", async () => {
		if (!await confirmDestructive(t("aws.removeConfirm"))) return;
		const data = await requestJson<{ status: AwsConfigStatus }>("/api/admin/aws", "DELETE", {});
		setStatus(data.status);
		setReport(null);
		setRejected(null);
		onChanged?.(false, null);
	});

	const configured = !!status?.configured;
	const fromEnvironment = status?.source === "environment";
	// A save the server refused is not configured credentials, so its report drives the missing-permission block on its own.
	const missingReport = rejected ?? (configured ? report : null);

	const fields: { id: AwsField; label: string; envName: string; value: string; set: (value: string) => void; saved: string; secret?: boolean; list?: string }[] = [
		{ id: "accessKeyId", label: t("aws.accessKeyId"), envName: "AWS_ACCESS_KEY_ID", value: accessKeyId, set: setAccessKeyId, saved: configured ? `••••${status?.accessKeyHint}` : "" },
		{ id: "secretAccessKey", label: t("aws.secretKey"), envName: "AWS_SECRET_ACCESS_KEY", value: secretAccessKey, set: setSecretAccessKey, saved: configured ? "••••••••" : "", secret: true },
		{ id: "region", label: t("aws.region"), envName: "AWS_REGION", value: region, set: setRegion, saved: status?.region ?? "", list: "aws-regions" },
	];

	return (
		<div className="space-y-2">
			<ul className="space-y-2">
				{status === null && <li className="list-none text-sm text-neutral-500">{t("domains.checking")}</li>}
				{status !== null && fields.map((field) => {
					const typed = field.value.trim();
					const editing = !!typed && typed !== staged[field.id];
					return (
						<CredentialRow
							key={field.id}
							ok={!editing && (configured || !!staged[field.id])}
							label={field.label}
							envName={field.envName}
							value={field.value}
							savedText={staged[field.id] ? (field.secret ? "••••••••" : staged[field.id]!) : field.saved}
							placeholder={field.id === "region" ? "us-east-1" : field.label}
							secret={field.secret}
							list={field.list}
							fromEnvironment={fromEnvironment}
							editing={editing}
							busy={busy !== null}
							onChange={field.set}
							onSave={() => void save(field.id, field.value)}
						/>
					);
				})}
				<datalist id="aws-regions">{REGION_HINTS.map((hint) => <option key={hint} value={hint} />)}</datalist>

				{configured && report && need === "sending" && (
					<StatusRow ok={report.sending} title={t("aws.sesSending")} hint={t("aws.sesSendingHint")}>
						{report.sending ? t("aws.allowedIn", { region: report.region }) : t("aws.missingSes")}
					</StatusRow>
				)}
				{configured && report?.sending && report.productionAccess === false && need === "sending" && (
					<StatusRow ok={false} title={t("aws.sandbox")} hint={t("aws.sandboxHint")}>
						{t("aws.sandboxDetail")}
					</StatusRow>
				)}
				{configured && report && need === "receiving" && (
					<>
						<StatusRow ok={report.receivingRegion && report.receiving} title={t("aws.sesReceiving")} hint={t("aws.sesReceivingHint")}>
							{!report.receivingRegion ? t("aws.regionCannotReceive", { region: report.region }) : report.receiving ? t("aws.allowedIn", { region: report.region }) : t("aws.missingReceipt")}
						</StatusRow>
						<StatusRow ok={report.s3} title="S3" hint={t("aws.s3Hint")}>{report.s3 ? t("aws.allowed") : t("aws.missingS3")}</StatusRow>
						<StatusRow ok={report.sns} title="SNS" hint={t("aws.snsHint")}>{report.sns ? t("aws.allowed") : t("aws.missingSns")}</StatusRow>
					</>
				)}
			</ul>
			{configured && (
				<div className="flex flex-wrap justify-end gap-2">
					<Button size="sm" variant="outline" className="bg-white" disabled={busy !== null} onClick={() => void check()}>{busy === "check" ? t("domains.checking") : t("aws.recheck")}</Button>
					{!fromEnvironment && <Button size="sm" variant="outline" className="bg-white" disabled={busy !== null} onClick={() => void remove()}>{t("resend.remove")}</Button>}
				</div>
			)}
			{busy === "save" && <p role="status" className="text-xs text-neutral-500">{t("aws.validating")}</p>}
			{!configured && Object.keys(staged).length > 0 && <p className="text-xs text-neutral-500">{t("domains.awsNeedsAll")}</p>}
			{error && <p role="alert" className="text-xs text-red-600">{error}</p>}
			{missingReport && missingReport.missing.length > 0 && (
				<details open={rejected !== null} className="rounded-lg bg-white px-3 py-2 text-xs text-neutral-600">
					<summary className="cursor-pointer font-medium text-neutral-800">{t("aws.missingSummary")}</summary>
					<p className="mt-2">{t("aws.missingList", { list: missingReport.missing.join(", ") })}</p>
					<pre className="mt-2 max-h-64 overflow-auto rounded bg-neutral-50 p-2">{JSON.stringify(policy, null, 2)}</pre>
				</details>
			)}
			{status !== null && !fromEnvironment && <p className="text-xs text-neutral-500">{t("domains.preferEnv", { names: "AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_REGION" })}</p>}
			{status !== null && !configured && <p className="text-xs text-neutral-500">{t("aws.createUserHint")}</p>}
		</div>
	);
}
