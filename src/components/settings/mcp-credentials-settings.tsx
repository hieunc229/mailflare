"use client";

import { useCallback, useEffect, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { Alert, Badge, Button, confirmDestructive, EmptyState, Field, InfoRow, Input, Select, Skeleton, Switch } from "@/design-system";
import type { McpAuth, McpCredentialList, McpCredentialSummary } from "@/lib/agent/mcp/types";
import { loadMcpCredentials, mcpCredentialRequest, saveMcpServer, testMcpServer } from "./mcp-credentials-utils";
import { readAlwaysSaveMcp, writeAlwaysSaveMcp } from "./mcp-preferences-utils";

const emptyForm = { name: "", url: "", auth: "bearer" as McpAuth, headerName: "X-API-Key", secret: "" };

/** Settings > MCP credentials: the outside MCP servers this account's assistant may use. */
export function McpCredentialsSettings() {
	const { t } = useLanguage();
	const [list, setList] = useState<McpCredentialList | null>(null);
	const [form, setForm] = useState(emptyForm);
	const [editing, setEditing] = useState<McpCredentialSummary | null>(null);
	const [alwaysSave, setAlwaysSave] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);

	const refresh = useCallback(() => {
		loadMcpCredentials().then(setList).catch(() => setError(t("mcp.settings.loadFailed")));
	}, [t]);
	useEffect(refresh, [refresh]);
	// eslint-disable-next-line react-hooks/set-state-in-effect -- browser storage is only readable after mounting
	useEffect(() => { setAlwaysSave(readAlwaysSaveMcp()); }, []);

	async function run(action: () => Promise<void>) {
		setBusy(true);
		setError(null);
		setNotice(null);
		try { await action(); }
		catch (cause) { setError(cause instanceof Error ? cause.message : t("mcp.settings.requestFailed")); }
		finally { setBusy(false); }
	}

	const details = () => ({ ...form, url: form.url.includes("://") ? form.url.trim() : `https://${form.url.trim()}` });
	// The stored token is only kept for the address it was saved with.
	const keepsSecret = !!editing?.hasSecret && details().url === editing.url;

	function reset() {
		setEditing(null);
		setForm(emptyForm);
	}

	function edit(server: McpCredentialSummary) {
		setError(null);
		setNotice(null);
		setEditing(server);
		setForm({ name: server.name, url: server.url, auth: server.auth, headerName: server.headerName ?? emptyForm.headerName, secret: "" });
	}

	const save = () => run(async () => {
		if (!await saveMcpServer(details(), t, editing?.id)) return;
		reset();
		refresh();
	});

	const test = () => run(async () => {
		const tools = await testMcpServer(details(), t("mcp.settings.requestFailed"), editing?.id);
		setNotice(t("mcp.settings.testResult", { tools: tools.join(", ") || t("mcp.settings.noTools") }));
	});

	const forget = (server: McpCredentialSummary) => run(async () => {
		await mcpCredentialRequest(server.id, "PATCH", t("mcp.settings.requestFailed"));
		refresh();
	});

	const remove = async (server: McpCredentialSummary) => {
		if (!await confirmDestructive(t("mcp.settings.removeConfirm", { name: server.name }))) return;
		await run(async () => {
			await mcpCredentialRequest(server.id, "DELETE", t("mcp.settings.requestFailed"));
			if (editing?.id === server.id) reset();
			refresh();
		});
	};

	return (
		<div className="space-y-6">
			{list && !list.encryptionAvailable && <Alert tone="warning">{t("mcp.settings.unencrypted")}</Alert>}
			<InfoRow>
				<div className="min-w-0 flex-1">
					<p className="font-medium">{t("mcp.settings.alwaysSave")}</p>
					<p className="text-sm text-fg-muted">{t("mcp.settings.alwaysSaveHint")}</p>
				</div>
				<Switch checked={alwaysSave} onCheckedChange={(checked) => { setAlwaysSave(checked); writeAlwaysSaveMcp(checked); }} aria-label={t("mcp.settings.alwaysSave")} />
			</InfoRow>
			{!list && !error && <Skeleton className="h-12 w-full" />}
			{list && list.servers.length === 0 && <EmptyState>{t("mcp.settings.empty")}</EmptyState>}
			{list && list.servers.length > 0 && (
				<ul className="space-y-4">
					{list.servers.map((server) => (
						<li key={server.id} className="flex flex-wrap items-center gap-3">
							<div className="min-w-0 flex-1">
								<p className="flex items-center gap-2 font-medium">
									<span className="truncate">{server.name}</span>
									{server.hasSecret && <Badge variant={server.encrypted ? "success" : "warning"}>{t(server.encrypted ? "mcp.settings.encrypted" : "mcp.settings.plaintext")}</Badge>}
								</p>
								<p className="truncate text-sm text-fg-muted">{server.url}</p>
								{server.allowedTools.length > 0 && <p className="break-words text-sm text-fg-muted">{t("mcp.settings.allowed", { tools: server.allowedTools.join(", ") })}</p>}
							</div>
							<Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => edit(server)}>{t("mcp.settings.edit")}</Button>
							{server.allowedTools.length > 0 && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void forget(server)}>{t("mcp.settings.forget")}</Button>}
							<Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void remove(server)}>{t("mcp.settings.remove")}</Button>
						</li>
					))}
				</ul>
			)}
			<form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
				<p className="font-medium">{editing ? t("mcp.settings.editTitle", { name: editing.name }) : t("mcp.settings.add")}</p>
				<Field label={t("mcp.settings.name")} htmlFor="mcp-name">
					<Input id="mcp-name" required maxLength={80} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
				</Field>
				<Field label={t("mcp.settings.url")} htmlFor="mcp-url">
					<Input id="mcp-url" required maxLength={2000} placeholder="https://mcp.example.com/mcp" value={form.url} onChange={(event) => setForm({ ...form, url: event.target.value })} />
				</Field>
				<Field label={t("mcp.settings.auth")} htmlFor="mcp-auth">
					<Select id="mcp-auth" containerClassName="flex w-full" className="py-2" value={form.auth} onChange={(event) => setForm({ ...form, auth: event.target.value as McpAuth })}>
						<option value="bearer">{t("mcp.settings.authBearer")}</option>
						<option value="header">{t("mcp.settings.authHeader")}</option>
						<option value="none">{t("mcp.settings.authNone")}</option>
					</Select>
				</Field>
				{form.auth === "header" && (
					<Field label={t("mcp.settings.headerName")} htmlFor="mcp-header">
						<Input id="mcp-header" required maxLength={100} value={form.headerName} onChange={(event) => setForm({ ...form, headerName: event.target.value })} />
					</Field>
				)}
				{form.auth !== "none" && (
					<Field label={t("mcp.settings.secret")} htmlFor="mcp-secret" hint={keepsSecret ? t("mcp.settings.keepSecret") : undefined}>
						<Input id="mcp-secret" type="password" required={!keepsSecret} autoComplete="off" maxLength={4000} value={form.secret} onChange={(event) => setForm({ ...form, secret: event.target.value })} />
					</Field>
				)}
				{error && <Alert tone="danger" role="alert">{error}</Alert>}
				{notice && <Alert tone="success" role="status">{notice}</Alert>}
				<div className="flex flex-wrap gap-3">
					<Button type="submit" disabled={busy}>{editing ? t("mcp.settings.saveChanges") : t("mcp.settings.add")}</Button>
					<Button type="button" variant="outline" disabled={busy || !form.url.trim() || !form.name.trim()} onClick={() => void test()}>{t("mcp.settings.test")}</Button>
					{editing && <Button type="button" variant="ghost" disabled={busy} onClick={reset}>{t("common.cancel")}</Button>}
				</div>
			</form>
		</div>
	);
}
