"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Field, Input, Panel, Select, apiFetch, translate, useLanguage } from "@mailflare/plugin-sdk/ui";
import strings from "./strings.json";

type Apps = { apps: { id: string; name: string }[]; selected: string | null; fromEnv: boolean };

const ROUTE = "/api/plugins/calls-cloudflare";

async function ask(path: string, init?: { method: string; body: unknown }): Promise<Apps> {
	const response = await apiFetch(`${ROUTE}${path}`, init ? { method: init.method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(init.body) } : undefined);
	const body = (await response.json().catch(() => null)) as (Apps & { error?: string }) | null;
	if (!response.ok || !body) throw new Error(body?.error ?? `HTTP ${response.status}`);
	return body;
}

/**
 * Shown on Admin -> System -> Calls while Cloudflare is the chosen provider: pick the RealtimeKit app the meetings are held in,
 * or make a new one. Nothing here when the app comes from the CF_VIDEO_APP_ID variable.
 */
export default function CloudflareSettings() {
	const { locale } = useLanguage();
	const text = useCallback((key: string) => translate(strings, locale, key), [locale]);
	const [data, setData] = useState<Apps | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [saved, setSaved] = useState(false);
	const [busy, setBusy] = useState(false);
	const [name, setName] = useState("");

	useEffect(() => {
		let live = true;
		ask("/apps").then((next) => live && setData(next), (caught: Error) => live && setError(caught.message));
		return () => {
			live = false;
		};
	}, []);

	async function run(action: () => Promise<Apps>) {
		setBusy(true);
		setError(null);
		setSaved(false);
		try {
			setData(await action());
			setSaved(true);
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : "Failed");
		} finally {
			setBusy(false);
		}
	}

	return (
		<Panel className="space-y-4">
			<div>
				<h2 className="font-medium text-fg">{text("settings.title")}</h2>
				<p className="text-sm text-fg-muted">{text("settings.help")}</p>
			</div>
			{error && <Alert tone="danger" role="alert">{error}</Alert>}
			{saved && <Alert tone="success" role="status">{text("settings.saved")}</Alert>}
			{!data && !error && <p className="text-sm text-fg-muted">{text("settings.loading")}</p>}
			{data?.fromEnv && <Alert tone="warning">{text("settings.fromEnv")}</Alert>}
			{data && !data.fromEnv && (
				<>
					<Field label={text("settings.choose")} htmlFor="realtime-app">
						<Select id="realtime-app" value={data.selected ?? ""} disabled={busy} placeholder={text("settings.none")} onChange={(event) => void run(() => ask("/app", { method: "PUT", body: { appId: event.target.value || null } }))}>
							{data.apps.map((app) => <option key={app.id} value={app.id}>{app.name}</option>)}
						</Select>
					</Field>
					<form className="flex items-end gap-2" onSubmit={(event) => { event.preventDefault(); if (name.trim()) void run(() => ask("/apps", { method: "POST", body: { name: name.trim() } }).then((next) => { setName(""); return next; })); }}>
						<Field label={text("settings.create")} htmlFor="realtime-app-name" className="flex-1">
							<Input id="realtime-app-name" value={name} maxLength={60} placeholder={text("settings.namePlaceholder")} aria-label={text("settings.name")} onChange={(event) => setName(event.target.value)} />
						</Field>
						<Button type="submit" disabled={busy || !name.trim()}>{busy ? text("settings.creating") : text("settings.createButton")}</Button>
					</form>
				</>
			)}
		</Panel>
	);
}
