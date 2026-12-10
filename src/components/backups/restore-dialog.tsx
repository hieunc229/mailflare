"use client";

import { useEffect, useState } from "react";
import { Alert, Badge, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Label, Select, Spinner, confirmDestructive } from "@/design-system";
import { useLanguage } from "@/components/language-provider";
import { ConflictScreen } from "@/components/conflicts/conflict-screen";
import type { RestorePreview } from "@/lib/backups/preview";

type Props = { file: File; preview: (file: File) => Promise<RestorePreview>; restore: (file: File, choices: Record<string, unknown>) => Promise<{ missingFiles: string[] }>; onClose: () => void };

/** Shows what restoring a backup file would do, asks about every conflict, and only then restores. */
export function RestoreDialog({ file, preview: loadPreview, restore, onClose }: Props) {
	const { t } = useLanguage();
	const [preview, setPreview] = useState<RestorePreview | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [onlyApp, setOnlyApp] = useState("");
	const [backupStates, setBackupStates] = useState<string[]>([]);
	const [done, setDone] = useState<string[] | null>(null);
	useEffect(() => {
		loadPreview(file).then((loaded) => { setPreview(loaded); if (loaded.scopeApp) setOnlyApp(loaded.scopeApp); }, (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)));
	}, [file, loadPreview]);
	const conflicts = (preview?.conflicts ?? []).filter((conflict) => !onlyApp || !conflict.appId || conflict.appId === onlyApp);
	const run = async (decisions: Record<string, string>) => {
		if (!preview || !(await confirmDestructive(onlyApp ? t("backups.restoreAppConfirm") : t("backups.restoreConfirm")))) return;
		setBusy(true);
		setError(null);
		try {
			const result = await restore(file, { token: preview.token, decisions, useBackupStates: backupStates, onlyApp: onlyApp || null });
			setDone(result.missingFiles);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
		} finally {
			setBusy(false);
		}
	};
	return (
		<Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{t("backups.preview.title")}</DialogTitle>
					<DialogDescription>{t("backups.preview.description")}</DialogDescription>
				</DialogHeader>
				{error ? <Alert tone="danger" role="alert">{error}</Alert> : null}
				{!preview && !error ? <Spinner /> : null}
				{done ? (
					<div className="space-y-3">
						<Alert tone="success">{t("backups.preview.appRestored")}</Alert>
						{done.length ? <Alert tone="warning">{t("backups.preview.missingFiles", { count: done.length })}</Alert> : null}
						<div className="flex justify-end"><Button onClick={onClose}>{t("conflicts.close")}</Button></div>
					</div>
				) : preview ? (
					<div className="space-y-4">
						<p className="text-sm text-fg-muted">
							{preview.header ? t("backups.preview.madeOn", { version: preview.header.mailflare, date: preview.createdAt }) : t("backups.preview.versionsUnknown")}
						</p>
						<div className="space-y-1">
							{preview.apps.map((app) => (
								<div key={app.id} className="flex items-center justify-between gap-2 text-sm">
									<span className="text-fg-body">{app.name}{app.rows ? ` (${app.rows})` : ""}</span>
									<Badge variant={onlyApp && onlyApp !== app.id ? "outline" : app.action === "restore" ? "success" : "warning"}>
										{onlyApp && onlyApp !== app.id ? t("backups.preview.untouched") : app.action === "restore" ? t("backups.preview.willRestore") : app.reason ?? t("backups.preview.willSkip")}
									</Badge>
								</div>
							))}
						</div>
						<div className="space-y-1">
							<Label htmlFor="restore-only-app">{t("backups.preview.scope")}</Label>
							<Select id="restore-only-app" value={onlyApp} disabled={!!preview.scopeApp} onChange={(event) => setOnlyApp(event.target.value)}>
								<option value="">{t("backups.preview.everything")}</option>
								{preview.apps.filter((app) => app.rows).map((app) => <option key={app.id} value={app.id}>{app.name}</option>)}
							</Select>
						</div>
						{preview.stateChanges.length && !onlyApp ? (
							<div className="space-y-1">
								<p className="text-sm font-medium text-fg">{t("backups.preview.states")}</p>
								{preview.stateChanges.map((change) => (
									<label key={change.id} className="flex items-center gap-2 text-sm text-fg-body">
										<Checkbox checked={backupStates.includes(change.id)} onChange={(event) => setBackupStates((current) => event.target.checked ? [...current, change.id] : current.filter((id) => id !== change.id))} />
										{t("backups.preview.stateLine", { id: change.id, backup: change.backup ? t("backups.preview.on") : t("backups.preview.off"), current: change.current ? t("backups.preview.on") : t("backups.preview.off") })}
									</label>
								))}
							</div>
						) : null}
						<ConflictScreen conflicts={conflicts} confirmLabel={t("backups.preview.restoreNow")} busy={busy} onConfirm={(decisions) => void run(decisions)} onCancel={onClose} />
					</div>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
