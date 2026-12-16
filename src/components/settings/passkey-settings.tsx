"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { useRef, useState } from "react";
import { AlertTriangle, Cloud, Pencil, Plus, Trash2 } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionHeading, Table, TableAction, Tooltip } from "@/design-system";
import { settingsTableClass } from "./settings-page";
import type { PasskeySummary } from "./passkey-settings-types";
import { addPasskey, passkeyProvider, removePasskey, renamePasskey, removePassword, setSecondFactorRequirement } from "./passkey-settings-utils";
import { PasskeyFirstChoice, type PasskeyPolicyChoice } from "./passkey-first-choice";
import { disableMfa } from "./utils";
import { refreshSecurityStatus, useSecurityStatus } from "./security-status-store";
import { StepUpDialog } from "./step-up-dialog";
import { authErrorText } from "@/lib/auth/error-messages";
import { ClientRequestError } from "@/lib/http/client-error";
import type { StepUpAction } from "@/lib/auth/webauthn/step-up-types";

/** The security changes the first-passkey choice can ask for, in order. */
type PolicyStep = "mfa.disable" | "password.remove" | "second_factor.toggle";

type PendingAction =
	| { type: "add"; name: string; first: boolean; hadPassword: boolean }
	| { type: "remove"; id: string; name: string }
	| { type: "policy"; steps: PolicyStep[]; index: number };

export function PasskeySettings() {
	const { t } = useLanguage();
	const { status, error: loadFailed } = useSecurityStatus();
	const [addOpen, setAddOpen] = useState(false);
	const [name, setName] = useState("");
	const [pending, setPending] = useState<PendingAction | null>(null);
	const [confirmRemove, setConfirmRemove] = useState<{ id: string; name: string } | null>(null);
	const [rename, setRename] = useState<{ id: string; name: string } | null>(null);
	const [renameError, setRenameError] = useState<string | null>(null);
	const [renaming, setRenaming] = useState(false);
	const [choiceOpen, setChoiceOpen] = useState(false);
	const [notice, setNotice] = useState<string | null>(null);
	/** Set when the step that just finished enrolled the first passkey. */
	const choiceAfterAdd = useRef(false);

	function displayName(passkey: PasskeySummary) {
		if (passkey.name.trim()) return passkey.name;
		return passkeyProvider(passkey.aaguid) ?? t("passkey.defaultName", { date: new Date(passkey.createdAt).toLocaleDateString() });
	}

	/**
	 * Runs the confirmed change. Returning true keeps the step-up dialog open
	 * for the next step of the same flow.
	 */
	async function authorized(token: string): Promise<boolean> {
		if (!pending) return false;
		try {
			if (pending.type === "add") {
				await addPasskey(pending.name, token);
				setName("");
				await refreshSecurityStatus(true);
				choiceAfterAdd.current = pending.first && pending.hadPassword;
			} else if (pending.type === "remove") {
				await removePasskey(pending.id, token);
				await refreshSecurityStatus(true);
			} else {
				const step = pending.steps[pending.index];
				if (step === "mfa.disable") {
					await disableMfa({ stepUpToken: token });
					await refreshSecurityStatus(true);
					setNotice(t("passkey.authenticatorOffNotice"));
				} else if (step === "password.remove") {
					await removePassword(token);
					await refreshSecurityStatus(true);
				} else {
					await setSecondFactorRequirement(true, token);
					await refreshSecurityStatus(true);
				}
				if (pending.index + 1 < pending.steps.length) {
					setPending({ ...pending, index: pending.index + 1 });
					return true;
				}
			}
		} catch (error) {
			// The server may have applied part of the change; re-read the state
			// before the dialog offers another attempt.
			await refreshSecurityStatus(true);
			throw error;
		}
		return false;
	}

	function choose(choice: PasskeyPolicyChoice) {
		setChoiceOpen(false);
		if (choice === "keep") return;
		if (choice === "password-and-passkey") {
			setPending({ type: "policy", steps: ["second_factor.toggle"], index: 0 });
			return;
		}
		// The authenticator goes first so the password removal leaves no
		// second-factor requirement behind.
		const steps: PolicyStep[] = status?.totpEnabled ? ["mfa.disable", "password.remove"] : ["password.remove"];
		setPending({ type: "policy", steps, index: 0 });
	}

	async function submitRename(event: React.FormEvent) {
		event.preventDefault();
		if (!rename) return;
		setRenaming(true);
		setRenameError(null);
		try {
			await renamePasskey(rename.id, rename.name);
			setRename(null);
			await refreshSecurityStatus(true);
		} catch (err) {
			setRenameError(authErrorText(err instanceof ClientRequestError ? err.code : undefined, t, "passkey.renameFailed"));
		} finally {
			setRenaming(false);
		}
	}

	if (!status) {
		if (loadFailed) return <p role="alert" className="text-sm text-neutral-500">{t("passkey.loadFailed")}</p>;
		return (
			<div className="flex flex-wrap items-center justify-between gap-3">
				<Skeleton className="h-5 w-40" />
				<Button type="button" disabled>
					<Plus className="h-4 w-4" />
					{t("passkey.add")}
				</Button>
			</div>
		);
	}

	// Password accounts can fall back to password sign-in; passkey-only accounts cannot.
	const canRemove = status.passkeys.length > 1 || status.passwordSet;
	const warnsLastSecondFactor =
		status.passkeys.length === 1 && status.passwordSet && status.requireSecondFactor && !status.totpEnabled;

	const policy = pending?.type === "policy" ? pending : null;
	const policyStep = policy ? policy.steps[policy.index] : null;
	const stepUpAction: StepUpAction = pending?.type === "add"
		? "passkey.add"
		: pending?.type === "remove"
			? "passkey.remove"
			: policyStep ?? "passkey.add";
	const stepUpTitle = policy
		? policyStep === "mfa.disable"
			? t("mfa.turnOffTitle")
			: policyStep === "password.remove"
				? t("passkey.removePasswordTitle")
				: t("twoStep.requireTitle")
		: undefined;
	const stepUpDescription = policy
		? policyStep === "mfa.disable"
			? t("mfa.turnOffDescription")
			: policyStep === "password.remove"
				? t("passkey.removePasswordDescription")
				: t("twoStep.requireDescription")
		: undefined;

	return (
		<div className="space-y-5">
			<div>
				<div className="flex items-start justify-between gap-4">
					<SectionHeading level={3} title={t("passkey.settingsTitle")} description={t("passkey.settingsDescription")} className="min-w-0 flex-1 px-1" />
					<div className="flex shrink-0 flex-wrap items-center gap-2">
						<Button type="button" onClick={() => setAddOpen(true)}>
							<Plus className="h-4 w-4" />
							{t("passkey.add")}
						</Button>
					</div>
				</div>
			</div>

			{notice && <p role="status" className="text-sm text-neutral-500">{notice}</p>}

			{status.passkeys.length === 0 && <p className="px-1 text-sm text-fg-muted">{t("passkey.none")}</p>}

			{status.passkeys.length > 0 && (
				<Table className={settingsTableClass}>
					<thead>
						<tr>
							<th>{t("common.name")}</th>
							<th>{t("passkey.colCreated")}</th>
							<th>{t("passkey.colLastUsed")}</th>
							<th><span className="sr-only">{t("common.actions")}</span></th>
						</tr>
					</thead>
					<tbody>
						{status.passkeys.map((passkey) => (
							<tr key={passkey.id}>
								<td>
									<span className="flex flex-wrap items-center gap-2">
										<strong className="truncate font-semibold text-fg" title={displayName(passkey)}>{displayName(passkey)}</strong>
										{passkey.backedUp && (
											<Tooltip label={passkeyProvider(passkey.aaguid) ? t("passkey.backedUpTo", { provider: passkeyProvider(passkey.aaguid) ?? "" }) : t("passkey.backedUpLabel")}>
												<Cloud aria-label={t("passkey.backedUp")} className="h-4 w-4 shrink-0 text-fg-muted" />
											</Tooltip>
										)}
									</span>
								</td>
								<td className="whitespace-nowrap text-fg-muted">{new Date(passkey.createdAt).toLocaleDateString()}</td>
								<td className="whitespace-nowrap text-fg-muted">{passkey.lastUsedAt ? new Date(passkey.lastUsedAt).toLocaleString() : t("passkey.neverUsedShort")}</td>
								<td className="whitespace-nowrap text-right">
									<TableAction
										label={t("common.edit")}
										name={displayName(passkey)}
										onClick={() => {
											setRenameError(null);
											setRename({ id: passkey.id, name: displayName(passkey) });
										}}
									>
										<Pencil className="h-4 w-4" />
									</TableAction>
									<TableAction
										label={t("passkey.remove")}
										name={displayName(passkey)}
										disabled={!canRemove}
										onClick={() => setConfirmRemove({ id: passkey.id, name: displayName(passkey) })}
									>
										<Trash2 className="h-4 w-4" />
									</TableAction>
								</td>
							</tr>
						))}
					</tbody>
				</Table>
			)}

			<Dialog open={addOpen} onOpenChange={setAddOpen}>
				<DialogContent className="sm:max-w-[440px]">
					<form
						className="space-y-4"
						onSubmit={(event) => {
							event.preventDefault();
							setAddOpen(false);
							setPending({
								type: "add",
								name: name.trim(),
								first: status.passkeys.length === 0,
								hadPassword: status.passwordSet,
							});
						}}
					>
						<DialogHeader>
							<DialogTitle>{t("passkey.addTitle")}</DialogTitle>
							<DialogDescription>{t("passkey.addDescription")}</DialogDescription>
						</DialogHeader>
						<div className="space-y-2">
							<Label htmlFor="new-passkey-name">{t("passkey.nameOptional")}</Label>
							<Input
								id="new-passkey-name"
								value={name}
								onChange={(event) => setName(event.target.value)}
								maxLength={100}
								autoComplete="off"
								placeholder={t("passkey.namePlaceholder")}
								autoFocus
							/>
							<p className="text-xs leading-5 text-neutral-500">{t("passkey.nameHint")}</p>
						</div>
						<Button type="submit">{t("common.continue")}</Button>
					</form>
				</DialogContent>
			</Dialog>

			<Dialog open={!!confirmRemove} onOpenChange={(open) => !open && setConfirmRemove(null)}>
				<DialogContent className="sm:max-w-[440px]">
					<DialogHeader>
						<DialogTitle>{t("passkey.removeTitle")}</DialogTitle>
						<DialogDescription>{t("passkey.removeDescription", { name: confirmRemove?.name ?? "" })}</DialogDescription>
					</DialogHeader>
					{warnsLastSecondFactor && (
						<p
							role="alert"
							className="mb-4 flex items-start gap-2 rounded-lg border border-amber-100 bg-amber-50 px-4 py-3 text-sm leading-5 text-amber-800"
						>
							<AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
							<span className="min-w-0">{t("passkey.removeLastSecondFactorWarning")}</span>
						</p>
					)}
					<div className="flex justify-end gap-2">
						<Button type="button" variant="outline" onClick={() => setConfirmRemove(null)}>
							{t("common.cancel")}
						</Button>
						<Button
							type="button"
							variant="destructive"
							onClick={() => {
								if (!confirmRemove) return;
								const action = confirmRemove;
								setConfirmRemove(null);
								setPending({ type: "remove", ...action });
							}}
						>
							{t("passkey.remove")}
						</Button>
					</div>
				</DialogContent>
			</Dialog>

			<Dialog open={!!rename} onOpenChange={(open) => !open && setRename(null)}>
				<DialogContent className="sm:max-w-[440px]">
					<form onSubmit={submitRename} className="space-y-4">
						<DialogHeader>
							<DialogTitle>{t("passkey.renameTitle")}</DialogTitle>
							<DialogDescription>{t("passkey.renameDescription")}</DialogDescription>
						</DialogHeader>
						<div className="space-y-2">
							<Label htmlFor="rename-passkey">{t("passkey.name")}</Label>
							<Input
								id="rename-passkey"
								value={rename?.name ?? ""}
								onChange={(event) => rename && setRename({ ...rename, name: event.target.value })}
								maxLength={100}
								required
								autoFocus
							/>
						</div>
						{renameError && <p role="alert" className="text-sm text-red-600">{renameError}</p>}
						<Button type="submit" disabled={renaming}>{renaming ? t("common.pleaseWait") : t("common.save")}</Button>
					</form>
				</DialogContent>
			</Dialog>

			<PasskeyFirstChoice
				open={choiceOpen}
				totpEnabled={status.totpEnabled}
				onOpenChange={setChoiceOpen}
				onChoose={choose}
			/>

			<StepUpDialog
				open={!!pending}
				hasPassword={status.passwordSet}
				hasPasskey={status.passkeys.length > 0}
				requireSecondFactor={status.requireSecondFactor}
				totpEnabled={status.totpEnabled}
				action={stepUpAction}
				title={stepUpTitle}
				description={stepUpDescription}
				step={policy && policy.steps.length > 1 ? { current: policy.index + 1, total: policy.steps.length } : undefined}
				onOpenChange={(open) => {
					if (open) return;
					setPending(null);
					if (!choiceAfterAdd.current) return;
					choiceAfterAdd.current = false;
					setChoiceOpen(true);
				}}
				onAuthorized={authorized}
			/>
		</div>
	);
}
