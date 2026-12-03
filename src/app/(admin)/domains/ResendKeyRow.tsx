"use client";

import { useEffect, useState } from "react";
import { confirmDestructive } from "@/components/ui/confirm-dialog";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { postJson, requestJson } from "./api";
import CredentialRow from "./CredentialRow";
import { rememberInSnapshot, useSetupSnapshot } from "./setup-snapshot-context";

type Props = {
	configured: boolean | null;
	/** Called after the key was saved (true) or removed (false). */
	onChanged: (configured: boolean) => void;
	onError: (message: string) => void;
	/** Called once the row knows where the key comes from. */
	onLoaded?: () => void;
};

/** The shared Resend API key, used by both the sending and receiving setup. */
export default function ResendKeyRow({ configured, onChanged, onError, onLoaded }: Props) {
	const { t } = useLanguage();
	const [apiKey, setApiKey] = useState("");
	const [busy, setBusy] = useState(false);
	const saved = useSetupSnapshot();
	const [fromEnvironment, setFromEnvironment] = useState(saved?.resendKey.source === "environment");
	const editing = !!apiKey.trim();

	useEffect(() => {
		if (saved && configured !== null) rememberInSnapshot(saved, (target) => { target.resendKey.configured = configured; });
	}, [saved, configured]);

	useEffect(() => {
		let active = true;
		requestJson<{ source: string | null }>("/api/admin/resend-key", "GET")
			.then((data) => { if (active) setFromEnvironment(data.source === "environment"); })
			// Only the primary administrator can read the source.
			.catch(() => undefined)
			.finally(() => { if (active) onLoaded?.(); });
		return () => { active = false; };
	}, [configured]);

	async function run(action: () => Promise<void>) {
		setBusy(true);
		onError("");
		try { await action(); } catch (error) { onError(error instanceof Error ? error.message : t("domains.requestFailed")); } finally { setBusy(false); }
	}

	const save = () => run(async () => {
		await postJson("/api/admin/resend-key", "PUT", { apiKey });
		setApiKey("");
		onChanged(true);
	});
	const remove = () => run(async () => {
		if (!await confirmDestructive(t("resend.removeConfirm"))) return;
		await postJson("/api/admin/resend-key", "DELETE", {});
		onChanged(false);
	});

	return (
		<>
			{!fromEnvironment && configured !== null && <li className="list-none px-1 text-xs text-warning">{t("domains.preferEnv", { names: "RESEND_API_KEY" })}</li>}
			<CredentialRow
				ok={!!configured && !editing}
				label={t("resend.key")}
				envName="RESEND_API_KEY"
				value={apiKey}
				savedText={configured ? "••••••••" : ""}
				placeholder="re_..."
				secret
				fromEnvironment={fromEnvironment}
				editing={editing}
				busy={busy}
				onChange={setApiKey}
				onSave={() => void save()}
				extra={configured && !fromEnvironment ? (
					<Button size="sm" variant="outline" className="bg-white" disabled={busy} onClick={() => void remove()}>{t("resend.remove")}</Button>
				) : undefined}
			/>
			{configured === false && <li className="list-none px-1 text-xs text-neutral-500">{t("resend.keyInstructions")}</li>}
		</>
	);
}
