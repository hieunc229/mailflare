"use client";

import { cn } from "@/lib/utils";
import { useSettingsHeaderClass } from "@/components/settings/settings-heading";
import { mobilePrimaryActionAboveNavClass } from "@/components/page-header-utils";
import { confirmDestructive } from "@/components/ui/confirm-dialog";
import { useEffect, useMemo, useState } from "react";
import { Copy, KeyRound, Plus, Trash2 } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { useSelectedMailbox } from "@/components/mailbox-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch, Table, TableAction } from "@/design-system";
import { SectionRowSkeleton } from "@/components/page-skeletons";
import { formatUserDate } from "@/lib/time/utils";
import { McpAgentInstructions } from "@/components/settings/mcp-agent-instructions";
import type { ApiKeyScope } from "@/lib/api/scopes";
import { createLatestRequestGate } from "@/lib/client/latest-request";
import { ClientRequestError } from "@/lib/http/client-error";
import type { ManagedApiKey, McpKeyScope } from "./api-keys-settings-types";
import { useSecurityStatus } from "./security-status-store";
import { StepUpDialog } from "./step-up-dialog";
import { createManagedApiKey, keyPermissions, loadManagedApiKeys, MCP_KEY_SCOPES, revokeManagedApiKey, setMcpKeyOwnSendApproval, STANDARD_KEY_SCOPES } from "./api-keys-settings-utils";

export function ApiKeysSettings() {
	const headerClass = useSettingsHeaderClass();
	const { t } = useLanguage();
	const { mailboxes, selectedMailbox } = useSelectedMailbox();
	const { status } = useSecurityStatus();
	const [confirming, setConfirming] = useState(false);
	const [keys, setKeys] = useState<ManagedApiKey[]>([]);
	const [loading, setLoading] = useState(true);
	const [busy, setBusy] = useState(false);
	const [createOpen, setCreateOpen] = useState(false);
	const [revokingId, setRevokingId] = useState<string | null>(null);
	const [approvalSavingId, setApprovalSavingId] = useState<string | null>(null);
	const [approvalKey, setApprovalKey] = useState<ManagedApiKey | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [name, setName] = useState("");
	const [mcpAllowed, setMcpAllowed] = useState(false);
	const [createdMcpAllowed, setCreatedMcpAllowed] = useState(false);
	const [standardScopes, setStandardScopes] = useState<ApiKeyScope[]>(["read"]);
	const [mcpScopes, setMcpScopes] = useState<McpKeyScope[]>(["mcp:read"]);
	const [mailboxIds, setMailboxIds] = useState<string[]>([]);
	const [newKey, setNewKey] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);
	// The mount read, a create's own reload and the change event can all be on the
	// wire at once; only the newest read, or a mutation's own result, may write.
	const keysGate = useMemo(() => createLatestRequestGate(), []);

	useEffect(() => {
		let cancelled = false;
		const refresh = () => {
			const token = keysGate.begin();
			void loadManagedApiKeys().then((items) => { if (!cancelled && keysGate.isCurrent(token)) { setKeys(items); setError(null); } }).catch((cause) => { if (!cancelled && keysGate.isCurrent(token)) setError(cause instanceof Error ? cause.message : t("apiKeys.loadFailed")); }).finally(() => { if (!cancelled) setLoading(false); });
		};
		refresh();
		window.addEventListener("mailflare:api-keys-changed", refresh);
		return () => { cancelled = true; window.removeEventListener("mailflare:api-keys-changed", refresh); };
	}, [keysGate, t]);

	// A key that reaches mail needs a fresh confirmation first; a jmap key signs in like an app password.
	const needsStepUp = mcpAllowed ? mcpScopes.some((scope) => !scope.startsWith("mcp:calendar-")) : standardScopes.some((scope) => !scope.startsWith("calendar:"));
	const stepUpForAppPassword = !mcpAllowed && standardScopes.includes("jmap");

	function submit(event: React.FormEvent) {
		event.preventDefault();
		if (needsStepUp) setConfirming(true);
		else void create();
	}

	async function create(stepUpToken?: string) {
		setBusy(true);
		setError(null);
		try {
			const secret = await createManagedApiKey({ name: name.trim(), mcpAllowed, scopes: mcpAllowed ? mcpScopes : standardScopes, mailboxIds }, stepUpToken);
			setNewKey(secret);
			setCreatedMcpAllowed(mcpAllowed);
			setCopied(false);
			setName("");
			setKeys(await loadManagedApiKeys());
			// A read that left before this create must not put the list back as it was.
			keysGate.invalidate();
		} catch (cause) {
			// A refused confirmation is the dialog's to explain; anything else belongs on the form.
			if (cause instanceof ClientRequestError && cause.code) throw cause;
			setError(cause instanceof Error ? cause.message : t("apiKeys.createFailed"));
		} finally { setBusy(false); }
	}

	async function revoke(key: ManagedApiKey) {
		if (!await confirmDestructive(t("apiKeys.revokeConfirm", { name: key.name }))) return;
		setRevokingId(key.id);
		setError(null);
		try {
			await revokeManagedApiKey(key.id);
			setKeys((current) => current.filter((item) => item.id !== key.id));
			keysGate.invalidate();
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : t("apiKeys.revokeFailed"));
		} finally { setRevokingId(null); }
	}

	async function setOwnSendApproval(key: ManagedApiKey, canApproveOwnSends: boolean, stepUpToken?: string) {
		setApprovalSavingId(key.id);
		setError(null);
		try {
			await setMcpKeyOwnSendApproval(key.id, canApproveOwnSends, stepUpToken);
			setKeys((current) => current.map((item) => item.id === key.id ? { ...item, canApproveOwnSends } : item));
		} catch (cause) {
			if (cause instanceof ClientRequestError && cause.code && stepUpToken) throw cause;
			setError(cause instanceof Error ? cause.message : t("apiKeys.ownSendApproval.failed"));
		} finally { setApprovalSavingId(null); }
	}

	return <div className="space-y-6">
		<div className={cn("flex items-center justify-between gap-4", headerClass)}>
			<h2 className="text-xl font-semibold text-fg">{t("apiKeys.title")}</h2>
		<Dialog open={createOpen} onOpenChange={(open) => { if (busy) return; setCreateOpen(open); setError(null); if (open && mailboxIds.length === 0) setMailboxIds([selectedMailbox?.id ?? mailboxes[0]?.id].filter((id): id is string => !!id)); if (!open) { setNewKey(null); setCopied(false); } }}>
			<DialogTrigger asChild><Button type="button" className={mobilePrimaryActionAboveNavClass}><Plus className="h-4 w-4" />{t("apiKeys.new")}</Button></DialogTrigger>
			<DialogContent className="max-h-[calc(100vh-4rem)] overflow-y-auto">
				<DialogHeader><DialogTitle>{newKey ? t("apiKeys.createdTitle") : t("apiKeys.createTitle")}</DialogTitle><DialogDescription>{newKey ? t("apiKeys.copyNow") : t("apiKeys.nameAndAccess")}</DialogDescription></DialogHeader>
		{!newKey && <form onSubmit={submit} className="space-y-4">
			<div className="space-y-2"><Label htmlFor="managed-key-name">{t("apiKeys.keyName")}</Label><Input id="managed-key-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} placeholder={t("apiKeys.namePlaceholder")} /></div>
			<label className="flex items-start gap-3 text-sm"><Checkbox checked={mcpAllowed} onChange={(event) => setMcpAllowed(event.target.checked)} /><span><strong>{t("apiKeys.allowMcp")}</strong><span className="mt-1 block text-neutral-500">{t("apiKeys.allowMcpHint")}</span></span></label>
			<label className={`flex items-start gap-3 text-sm ${mcpAllowed ? "opacity-50" : ""}`}><Checkbox checked={!mcpAllowed && standardScopes.includes("jmap")} disabled={mcpAllowed} onChange={(event) => setStandardScopes((current) => event.target.checked ? [...current, "jmap"] : current.filter((scope) => scope !== "jmap"))} /><span><strong>{t("apiKeys.allowJmap")}</strong><span className="mt-1 block text-neutral-500">{mcpAllowed ? t("apiKeys.jmapNeedsStandard") : t("apiKeys.jmapHint")}</span></span></label>
			<fieldset className="space-y-2"><legend className="text-sm font-medium">{t("apiKeys.permissions")}</legend>{(mcpAllowed ? MCP_KEY_SCOPES : STANDARD_KEY_SCOPES).map((scope) => <label key={scope.value} className="flex items-start gap-3 py-2 text-sm"><Checkbox checked={mcpAllowed ? mcpScopes.includes(scope.value as McpKeyScope) : standardScopes.includes(scope.value as ApiKeyScope)} onChange={(event) => { if (mcpAllowed) setMcpScopes((current) => event.target.checked ? [...current, scope.value as McpKeyScope] : current.filter((item) => item !== scope.value)); else setStandardScopes((current) => event.target.checked ? [...current, scope.value as ApiKeyScope] : current.filter((item) => item !== scope.value)); }} /><span><strong>{t(scope.labelKey)}</strong><span className="block text-neutral-500">{t(scope.descriptionKey)}</span></span></label>)}</fieldset>
			<fieldset className="space-y-2"><legend className="text-sm font-medium">{t("apiKeys.allowedMailboxes")}</legend>{mailboxes.length === 0 ? <p className="text-sm text-neutral-500">{t("apiKeys.noMailboxes")}</p> : mailboxes.map((mailbox) => <label key={mailbox.id} className="flex items-center gap-3 text-sm"><Checkbox checked={mailboxIds.includes(mailbox.id)} onChange={(event) => setMailboxIds((current) => event.target.checked ? [...current, mailbox.id] : current.filter((id) => id !== mailbox.id))} />{mailbox.localPart}@{mailbox.hostname}</label>)}<p className="text-xs text-neutral-500">{t("apiKeys.aliasHint")}</p></fieldset>
			<Button type="submit" disabled={busy || !name.trim() || (!mailboxIds.length && (mcpAllowed ? mcpScopes.some((scope) => !scope.startsWith("mcp:calendar-")) : standardScopes.some((scope) => !scope.startsWith("calendar:")))) || (mcpAllowed ? !mcpScopes.length : !standardScopes.length)}><KeyRound className="h-4 w-4" />{busy ? t("apiKeys.creating") : t("apiKeys.createTitle")}</Button>
		</form>}
		{newKey && <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50 p-4"><code className="block break-all rounded bg-white p-2 text-xs">{newKey}</code>{createdMcpAllowed && <McpAgentInstructions mode="mail" apiKey={newKey} />}<div className="flex gap-2"><Button type="button" size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(newKey).then(() => setCopied(true))}><Copy className="h-4 w-4" />{copied ? t("common.copied") : t("apiKeys.copyKey")}</Button><Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { setCreateOpen(false); setNewKey(null); setCopied(false); }}>{t("common.done")}</Button></div></div>}
		{error && <p role="alert" className="mt-4 text-sm text-red-600">{error}</p>}
			</DialogContent>
		</Dialog>
		<StepUpDialog
			open={confirming}
			hasPassword={status?.passwordSet ?? false}
			hasPasskey={(status?.passkeys.length ?? 0) > 0}
			requireSecondFactor={status?.requireSecondFactor ?? false}
			totpEnabled={status?.totpEnabled ?? false}
			action={stepUpForAppPassword ? "app_password.create" : "api_key.create"}
			title={stepUpForAppPassword ? t("appPasswords.stepUpTitle") : undefined}
			description={stepUpForAppPassword ? t("appPasswords.stepUpDescription") : undefined}
			onOpenChange={setConfirming}
			onAuthorized={create}
		/>
		{approvalKey && <StepUpDialog
			open
			hasPassword={status?.passwordSet ?? false}
			hasPasskey={(status?.passkeys.length ?? 0) > 0}
			requireSecondFactor={status?.requireSecondFactor ?? false}
			totpEnabled={status?.totpEnabled ?? false}
			action="mcp_key.approve_own_sends"
			title={t("apiKeys.ownSendApproval.label")}
			description={t("apiKeys.ownSendApproval.description")}
			onOpenChange={(open) => { if (!open) setApprovalKey(null); }}
			onAuthorized={(token) => setOwnSendApproval(approvalKey, true, token)}
		/>}
		</div>
		<p className="text-sm text-neutral-500">{t("apiKeys.description")}</p>
		{error && !createOpen && <p role="alert" className="text-sm text-red-600">{error}</p>}
		<section className="space-y-3">
			{loading && <SectionRowSkeleton />}
			{!loading && keys.length === 0 && <p className="text-sm text-fg-muted">{t("apiKeys.none")}</p>}
			{keys.length > 0 && <Table>
				<thead><tr><th>{t("common.name")}</th><th>{t("appPasswords.colAccess")}</th><th>{t("common.activity")}</th><th><span className="sr-only">{t("common.actions")}</span></th></tr></thead>
				<tbody>
					{keys.map((key) => <tr key={key.id}>
						<td>
							<span className="flex items-center gap-2"><strong className="font-semibold text-fg">{key.name}</strong>{key.kind === "mcp" && <Badge variant="outline">MCP</Badge>}</span>
							<span className="mt-1 block whitespace-nowrap text-fg-muted">{key.prefix}…</span>
						</td>
						<td className="space-y-2">
							<span className="flex flex-wrap gap-1">{keyPermissions(key).map((scope) => <Badge key={scope} variant="outline">{scope}</Badge>)}</span>
							<span className="block text-xs text-fg-muted">{t("apiKeys.mailboxesLabel", { list: key.mailboxScopeEnabled || key.kind === "mcp" ? key.mailboxIds.map((id) => { const mailbox = mailboxes.find((item) => item.id === id); return mailbox ? `${mailbox.localPart}@${mailbox.hostname}` : id; }).join(", ") || t("common.none") : t("apiKeys.allAccessible") })}</span>
							{key.kind === "mcp" && keyPermissions(key).includes("mcp:request-send") && <span className="flex items-start gap-3">
								<span className="flex-1">
									<span id={`own-send-label-${key.id}`} className="block text-sm font-medium text-fg">{t("apiKeys.ownSendApproval.label")}</span>
									<span id={`own-send-description-${key.id}`} className="mt-1 block text-xs text-fg-muted">{t("apiKeys.ownSendApproval.description")}</span>
								</span>
								<Switch
									aria-labelledby={`own-send-label-${key.id}`}
									aria-describedby={`own-send-description-${key.id}`}
									checked={key.canApproveOwnSends}
									disabled={approvalSavingId !== null}
									onCheckedChange={(next) => { if (next) setApprovalKey(key); else void setOwnSendApproval(key, false); }}
								/>
							</span>}
						</td>
						<td className="whitespace-nowrap text-fg-muted">
							<span className="block">{t("apiKeys.createdOn", { date: formatUserDate(key.createdAt, { dateStyle: "short" }) })}</span>
							<span className="block">{key.lastUsedAt ? t("apiKeys.lastUsed", { date: formatUserDate(key.lastUsedAt, { dateStyle: "short" }) }) : t("apiKeys.neverUsed")}</span>
						</td>
						<td className="text-right">
							<TableAction label={t("common.revoke")} name={key.name} disabled={revokingId === key.id} onClick={() => void revoke(key)}><Trash2 className="h-4 w-4" /></TableAction>
						</td>
					</tr>)}
				</tbody>
			</Table>}
		</section>
	</div>;
}
