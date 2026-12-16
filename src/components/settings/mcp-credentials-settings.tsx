"use client";

import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, RotateCcw, Trash2 } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { Alert, Badge, Button, confirmDestructive, EmptyState, Input, Select, SettingRow, Skeleton, Switch, Table, TableAction } from "@/design-system";
import type { McpAuth, McpCredentialList, McpCredentialSummary } from "@/lib/agent/mcp/types";
import { SettingsPage, SettingsSection, settingsTableClass } from "@/components/settings/settings-page";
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
	const [formOpen, setFormOpen] = useState(false);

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
		setFormOpen(false);
		setError(null);
		setNotice(null);
	}

	function openNew() {
		setError(null);
		setNotice(null);
		setEditing(null);
		setForm(emptyForm);
		setFormOpen(true);
	}

	function edit(server: McpCredentialSummary) {
		setError(null);
		setNotice(null);
		setEditing(server);
		setFormOpen(true);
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

	const crumbs = [
		{ label: t("settings.nav.credentials"), onClick: formOpen ? reset : undefined },
		{ label: t("settings.nav.mcpCredentials"), onClick: formOpen ? reset : undefined },
		...(formOpen ? [{ label: editing ? t("mcp.settings.editTitle", { name: editing.name }) : t("mcp.settings.add") }] : []),
	];
	return (
		<SettingsPage
			sections={!formOpen}
			crumbs={crumbs}
			actions={!formOpen && <Button onClick={openNew}><Plus className="h-4 w-4" />{t("mcp.settings.add")}</Button>}
		>
			{formOpen ? (
				<form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
					<SettingRow label={t("mcp.settings.name")} htmlFor="mcp-name">
						<Input id="mcp-name" required maxLength={80} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
					</SettingRow>
					<SettingRow label={t("mcp.settings.url")} htmlFor="mcp-url">
						<Input id="mcp-url" required maxLength={2000} placeholder="https://mcp.example.com/mcp" value={form.url} onChange={(event) => setForm({ ...form, url: event.target.value })} />
					</SettingRow>
					<SettingRow label={t("mcp.settings.auth")} htmlFor="mcp-auth">
						<Select id="mcp-auth" containerClassName="flex w-full" className="py-2" value={form.auth} onChange={(event) => setForm({ ...form, auth: event.target.value as McpAuth })}>
							<option value="bearer">{t("mcp.settings.authBearer")}</option>
							<option value="header">{t("mcp.settings.authHeader")}</option>
							<option value="none">{t("mcp.settings.authNone")}</option>
						</Select>
					</SettingRow>
					{form.auth === "header" && (
						<SettingRow label={t("mcp.settings.headerName")} htmlFor="mcp-header">
							<Input id="mcp-header" required maxLength={100} value={form.headerName} onChange={(event) => setForm({ ...form, headerName: event.target.value })} />
						</SettingRow>
					)}
					{form.auth !== "none" && (
						<SettingRow label={t("mcp.settings.secret")} htmlFor="mcp-secret" description={keepsSecret ? t("mcp.settings.keepSecret") : undefined}>
							<Input id="mcp-secret" type="password" required={!keepsSecret} autoComplete="off" maxLength={4000} value={form.secret} onChange={(event) => setForm({ ...form, secret: event.target.value })} />
						</SettingRow>
					)}
					{error && <Alert tone="danger" role="alert">{error}</Alert>}
					{notice && <Alert tone="success" role="status">{notice}</Alert>}
					<div className="flex flex-wrap justify-end gap-3">
						<Button type="submit" disabled={busy}>{editing ? t("mcp.settings.saveChanges") : t("mcp.settings.add")}</Button>
						<Button type="button" variant="outline" disabled={busy || !form.url.trim() || !form.name.trim()} onClick={() => void test()}>{t("mcp.settings.test")}</Button>
						<Button type="button" variant="ghost" disabled={busy} onClick={reset}>{t("common.cancel")}</Button>
					</div>
				</form>
			) : (
				<>
					<SettingsSection>
						{list && !list.encryptionAvailable && <Alert tone="warning" className="mb-4">{t("mcp.settings.unencrypted")}</Alert>}
						<SettingRow label={t("mcp.settings.alwaysSave")} description={t("mcp.settings.alwaysSaveHint")}>
							<Switch checked={alwaysSave} onCheckedChange={(checked) => { setAlwaysSave(checked); writeAlwaysSaveMcp(checked); }} aria-label={t("mcp.settings.alwaysSave")} />
						</SettingRow>
					</SettingsSection>
					<SettingsSection title={t("mcp.settings.servers")} keepTitle bare={!!list && list.servers.length > 0}>
						{!list && !error && <Skeleton className="h-12 w-full" />}
						{list && list.servers.length === 0 && <EmptyState>{t("mcp.settings.empty")}</EmptyState>}
						{list && list.servers.length > 0 && (
							<Table className={settingsTableClass}>
								<thead>
									<tr><th>{t("mcp.settings.name")}</th><th>{t("appPasswords.colAccess")}</th><th><span className="sr-only">{t("common.actions")}</span></th></tr>
								</thead>
								<tbody>
									{list.servers.map((server) => (
										<tr key={server.id}>
											<td>
												<span className="block font-semibold text-fg">{server.name}</span>
												<span className="block break-all text-fg-muted">{server.url}</span>
											</td>
											<td className="space-y-1">
												{server.hasSecret && <Badge variant={server.encrypted ? "success" : "warning"}>{t(server.encrypted ? "mcp.settings.encrypted" : "mcp.settings.plaintext")}</Badge>}
												{server.allowedTools.length > 0 && <span className="block break-words text-fg-muted">{t("mcp.settings.allowed", { tools: server.allowedTools.join(", ") })}</span>}
											</td>
											<td className="whitespace-nowrap text-right">
												<TableAction label={t("mcp.settings.edit")} name={server.name} disabled={busy} onClick={() => edit(server)}><Pencil className="h-4 w-4" /></TableAction>
												{server.allowedTools.length > 0 && <TableAction label={t("mcp.settings.forget")} name={server.name} disabled={busy} onClick={() => void forget(server)}><RotateCcw className="h-4 w-4" /></TableAction>}
												<TableAction label={t("mcp.settings.remove")} name={server.name} disabled={busy} onClick={() => void remove(server)}><Trash2 className="h-4 w-4" /></TableAction>
											</td>
										</tr>
									))}
								</tbody>
							</Table>
						)}
					</SettingsSection>
				</>
			)}
		</SettingsPage>
	);
}
