"use client";

import { Button, Checkbox, confirmDestructive, IconButton, Input, Label, List, ListRow, Skeleton, Switch } from "@/design-system";
import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { ArrowLeft, Download, KeyRound, Plus, Trash2 } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { useSelectedMailbox } from "@/components/mailbox-provider";
import { SectionRowSkeleton } from "@/components/page-skeletons";
import { useSettingsHeaderClass } from "@/components/settings/settings-heading";
import { cn } from "@/lib/utils";
import { mobilePrimaryActionAboveNavClass } from "@/components/page-header-utils";
import { buildAppleProfile, APPLE_PROFILE_FILE_NAME } from "@/lib/dav/apple-profile-utils";
import { ClientRequestError } from "@/lib/http/client-error";
import { formatUserDate } from "@/lib/time/utils";
import type { AppPasswordList, AppPasswordSummary, CreatedAppPassword } from "./app-passwords-types";
import { Field } from "./app-password-field";
import { DavSyncPanel } from "./dav-sync-panel";
import { appPasswordProtocolName, copyAnnouncement, createAppPassword, groupAppPassword, loadAppPasswords, revokeAppPassword } from "./app-passwords-utils";
import { buildSignInQrPayload } from "./sign-in-qr-utils";
import { useSecurityStatus } from "./security-status-store";
import { StepUpDialog } from "./step-up-dialog";

/** Upper bound `POST /api/app-passwords` places on `mailboxIds`. */
const MAX_KEY_MAILBOXES = 30;

/** Protocols that read mail are limited to the mailboxes picked below; `dav` is user-level. */
const needsMailboxes = (protocols: string[]) => protocols.some((protocol) => protocol !== "dav");

const COLUMNS = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)_auto]";

const MAILBOX_COLUMNS = "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 md:grid-cols-[auto_minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)]";

type Created = CreatedAppPassword & { username: string };

/**
 * Settings > App passwords: create (after confirming identity), list and revoke
 * the passwords that let a mail app sign in without the account password. The
 * password is shown once, right after creation.
 */
export function AppPasswordsSettings() {
	const { t } = useLanguage();
	const headerClass = useSettingsHeaderClass();
	const [view, setView] = useState<"list" | "create">("list");
	const { mailboxes, selectedMailbox, isLoading } = useSelectedMailbox();
	const { status } = useSecurityStatus();
	const [list, setList] = useState<AppPasswordList | null>(null);
	const [loadFailed, setLoadFailed] = useState(false);
	const [name, setName] = useState("");
	// `null` until the user changes the selection, which means every protocol this server offers.
	const [chosenProtocols, setChosenProtocols] = useState<string[] | null>(null);
	// `null` until the user changes the selection, which means every accessible mailbox. The API
	// accepts at most 30 per key, so past that the default is just the current mailbox.
	const [chosenMailboxIds, setChosenMailboxIds] = useState<string[] | null>(null);
	const [confirming, setConfirming] = useState(false);
	const [created, setCreated] = useState<Created | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [copied, setCopied] = useState<{ id: string; label: string; count: number } | null>(null);
	const [copyFailed, setCopyFailed] = useState(false);
	const [qr, setQr] = useState<string | null>(null);
	const server = typeof window !== "undefined" ? window.location.origin : "";
	// What devices should be given: the configured public address, not whatever address this tab happens to use.
	const davOrigin = list?.dav.origin ?? "";

	const protocols = chosenProtocols ?? list?.availableProtocols ?? [];
	const mailboxIds = chosenMailboxIds ?? (mailboxes.length <= MAX_KEY_MAILBOXES ? mailboxes.map((mailbox) => mailbox.id) : [selectedMailbox?.id ?? mailboxes[0]?.id].filter((id): id is string => !!id));
	const mailboxScoped = needsMailboxes(protocols);
	const canSubmit = !!list && !isLoading && protocols.length > 0 && (!mailboxScoped || (mailboxIds.length > 0 && mailboxIds.length <= MAX_KEY_MAILBOXES));

	const refresh = useCallback(() => {
		loadAppPasswords().then((next) => { setList(next); setLoadFailed(false); }).catch(() => setLoadFailed(true));
	}, []);
	useEffect(refresh, [refresh]);

	// The mobile app scans this to fill in its sign-in form; it carries the password, so it is
	// rendered in the browser and never leaves the page. Only JMAP is what the app speaks.
	const createdKey = created?.protocols.includes("jmap") ? created.key : null;
	const createdUsername = created?.username ?? "";
	useEffect(() => {
		if (!createdKey) return;
		let cancelled = false;
		QRCode.toDataURL(buildSignInQrPayload({ server, email: createdUsername, key: createdKey }), { margin: 1, width: 240, errorCorrectionLevel: "M" })
			.then((url) => { if (!cancelled) setQr(url); })
			.catch(() => { if (!cancelled) setQr(null); });
		return () => { cancelled = true; };
	}, [createdKey, server, createdUsername]);

	async function authorized(stepUpToken: string) {
		try {
			const made = await createAppPassword({ name: name.trim() || t("emailClients.defaultName"), protocols, mailboxIds: mailboxScoped ? mailboxIds : [] }, stepUpToken);
			// The server ignores the username, but mail apps want an email address there.
			const first = mailboxes.find((mailbox) => mailbox.id === made.mailboxIds[0]);
			setCreated({ ...made, username: first ? `${first.localPart}@${first.hostname}` : list?.dav.email ?? "" });
			setName("");
			setError(null);
			refresh();
		} catch (err) {
			// A refused confirmation is the dialog's to explain; anything else belongs on the form.
			if (err instanceof ClientRequestError && err.code) throw err;
			setError(err instanceof Error ? err.message : t("emailClients.createFailed"));
		}
	}

	async function revoke(item: AppPasswordSummary) {
		if (!await confirmDestructive(t("apiKeys.revokeConfirm", { name: item.name }))) return;
		try {
			await revokeAppPassword(item.id);
			setList((current) => current && { ...current, appPasswords: current.appPasswords.filter((entry) => entry.id !== item.id) });
		} catch (err) {
			setError(err instanceof Error ? err.message : t("apiKeys.revokeFailed"));
		}
	}

	function copy(id: string, label: string, value: string) {
		navigator.clipboard.writeText(value).then(() => { setCopyFailed(false); setCopied((prev) => ({ id, label, count: (prev?.count ?? 0) + 1 })); }, () => { setCopied(null); setCopyFailed(true); });
	}

	// The "Copied" mark and its announcement last about two seconds.
	useEffect(() => {
		if (!copied) return;
		const timer = setTimeout(() => setCopied(null), 2000);
		return () => clearTimeout(timer);
	}, [copied]);

	// Built here from the one-time reveal and never sent anywhere.
	function downloadProfile() {
		if (!created || !list) return;
		const xml = buildAppleProfile({ origin: davOrigin, userId: list.dav.userId, username: list.dav.email, password: created.key, calendar: list.dav.calendarEnabled && list.dav.calendarSync, contacts: list.dav.contactsSync, uuid: () => crypto.randomUUID() });
		const url = URL.createObjectURL(new Blob([xml], { type: "application/x-apple-aspen-config" }));
		const link = document.createElement("a");
		link.href = url;
		link.download = APPLE_PROFILE_FILE_NAME;
		// Some browsers (Firefox, Safari) ignore a click on a link that is not in the page.
		document.body.appendChild(link);
		link.click();
		link.remove();
		setTimeout(() => URL.revokeObjectURL(url), 60_000);
	}

	function closeCreate() {
		setName("");
		setChosenProtocols(null);
		setChosenMailboxIds(null);
		setError(null);
		setView("list");
	}

	function toggle<T>(current: T[], value: T, on: boolean) {
		return on ? [...current, value] : current.filter((item) => item !== value);
	}

	function lastUsed(item: AppPasswordSummary) {
		if (!item.lastUsedAt) return t("apiKeys.neverUsed");
		const date = formatUserDate(item.lastUsedAt, { dateStyle: "short" });
		return item.lastUsedProtocol
			? t("appPasswords.lastUsedVia", { date, protocol: appPasswordProtocolName(item.lastUsedProtocol), ip: item.lastUsedIp ?? t("appPasswords.unknownIp") })
			: t("apiKeys.lastUsed", { date });
	}

	function protocolLabel(protocol: string) {
		return t(`appPasswords.protocol.${protocol}` as "appPasswords.protocol.jmap");
	}

	const title = view === "create" ? t("emailClients.create") : t("settingsPage.appPasswords.title");
	return (
		<div className="space-y-6">
			<div className={cn("flex items-center justify-end gap-4", headerClass)}>
				{view === "create" && !created && <IconButton aria-label={t("appPasswords.back")} onClick={closeCreate}><ArrowLeft className="h-5 w-5" /></IconButton>}
				<div className="mr-auto min-w-0">
					<h2 className="text-xl font-semibold text-fg">{title}</h2>
					{view === "list" && <p className="mt-1 text-sm text-fg-muted">{t("settingsPage.appPasswords.description")}</p>}
				</div>
				{view === "list" && (
					<Button className={mobilePrimaryActionAboveNavClass} onClick={() => setView("create")}>
						<Plus className="h-4 w-4" />
						{t("emailClients.create")}
					</Button>
				)}
			</div>
			{error && <p role="alert" className="text-sm text-danger">{error}</p>}
			<p role="status" className={copyFailed ? "text-sm text-danger" : "sr-only"}>
				{copyFailed ? t("appPasswords.dav.copyFailed") : copied ? copyAnnouncement(t("appPasswords.dav.copied", { label: copied.label }), copied.count) : ""}
			</p>
			{view === "create" ? (
				created ? (
				<div className="space-y-3 rounded-3xl bg-surface p-6">
					<h2 className="text-sm font-semibold text-fg">{t("appPasswords.createdTitle")}</h2>
					<Field id="new-server" label={t("emailClients.server")} value={server} onCopy={copy} copied={copied?.id ?? null} />
					{created.protocols.includes("jmap") && <Field id="new-jmap-session" label={t("appPasswords.jmapSessionUrl")} value={list?.jmapSessionUrl ?? `${server}/jmap/session`} onCopy={copy} copied={copied?.id ?? null} />}
					<Field id="new-username" label={t("emailClients.username")} value={created.username || t("emailClients.anyValue")} onCopy={copy} copied={copied?.id ?? null} />
					<Field id="new-password" label={t("emailClients.passwordApiKey")} value={groupAppPassword(created.key)} copyValue={created.key} onCopy={copy} copied={copied?.id ?? null} mono />
					{qr && createdKey && (
						<div className="flex flex-col items-center gap-2 rounded-xl bg-white p-4">
							{/* eslint-disable-next-line @next/next/no-img-element */}
							<img src={qr} alt={t("emailClients.qrAlt")} width={240} height={240} />
							<p className="text-center text-xs text-fg-muted">{t("emailClients.qrHint")}</p>
						</div>
					)}
					{created.protocols.includes("dav") && davOrigin.startsWith("https:") && (
						<div className="space-y-1">
							<Button type="button" variant="outline" onClick={downloadProfile}>
								<Download className="h-4 w-4" aria-hidden="true" />
								{t("appPasswords.dav.profileDownload")}
							</Button>
							<p className="text-xs text-fg-muted">{t("appPasswords.dav.profileHint")}</p>
						</div>
					)}
					<p className="text-xs text-fg-muted">{t("appPasswords.shownOnce")}</p>
					{created.protocols.includes("jmap") && <p className="text-xs text-fg-muted">{t("appPasswords.jmapDiscovery", { url: `${server}/.well-known/jmap` })}</p>}
					<Button type="button" variant="outline" onClick={() => { setCreated(null); setQr(null); setView("list"); }}>{t("common.done")}</Button>
				</div>
			) : (
				<form onSubmit={(event) => { event.preventDefault(); setConfirming(true); }} className="space-y-6 rounded-3xl bg-surface p-6">
					<div className="space-y-2">
						<Label htmlFor="app-password-name">{t("emailClients.deviceName")}</Label>
						<Input id="app-password-name" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} placeholder={t("emailClients.devicePlaceholder")} />
					</div>
					{!list && !loadFailed && <Skeleton className="h-16 w-full rounded-xl" />}
					{list && (
						<fieldset className="space-y-2">
							<legend className="text-sm font-medium">{t("appPasswords.protocolsLegend")}</legend>
							{list.availableProtocols.map((protocol) => (
								<div key={protocol} className="flex items-center justify-between gap-4 py-1">
									<Label htmlFor={`app-password-protocol-${protocol}`} className="text-sm font-normal">{protocolLabel(protocol)}</Label>
									<Switch id={`app-password-protocol-${protocol}`} checked={protocols.includes(protocol)} onCheckedChange={(checked) => setChosenProtocols(toggle(protocols, protocol, checked))} />
								</div>
							))}
							{protocols.length === 0 && <p role="alert" className="text-sm text-danger">{t("appPasswords.chooseProtocol")}</p>}
						</fieldset>
					)}
					{mailboxScoped && (
						<fieldset className="space-y-2">
							<legend className="text-sm font-medium">{t("emailClients.mailboxesLegend")}</legend>
							{isLoading ? (
								<Skeleton className="h-5 w-56" />
							) : mailboxes.length === 0 ? (
								<p className="text-sm text-fg-muted">{t("apiKeys.noMailboxes")}</p>
							) : (
								<List>
									<div className={`${MAILBOX_COLUMNS} bg-surface-subtle px-5 py-3 text-xs font-medium uppercase text-fg-muted`}>
										<span className="w-5" />
										<span>{t("common.name")}</span>
										<span className="hidden md:block">{t("mailboxes.emailAddress")}</span>
										<span className="hidden md:block">{t("mailboxes.type")}</span>
									</div>
									{mailboxes.map((mailbox) => (
										<ListRow key={mailbox.id} asChild className={`${MAILBOX_COLUMNS} bg-surface-subtle px-5 py-3`}>
											<label>
												<Checkbox checked={mailboxIds.includes(mailbox.id)} onChange={(event) => setChosenMailboxIds(toggle(mailboxIds, mailbox.id, event.target.checked))} aria-label={`${mailbox.localPart}@${mailbox.hostname}`} />
												<span className="min-w-0 truncate text-sm font-semibold text-fg">{mailbox.displayName?.trim() || mailbox.localPart}</span>
												<span className="hidden truncate text-sm text-fg-muted md:block">{mailbox.localPart}@{mailbox.hostname}</span>
												<span className="hidden md:block">
													<span className={`rounded-full px-2 py-0.5 text-xs font-medium ${mailbox.type === "shared" ? "bg-accent-tint text-accent" : "bg-surface-muted text-fg-secondary"}`}>
														{mailbox.type === "shared" ? t("mailboxes.sharedInbox") : t("mailboxes.personalInbox")}
													</span>
												</span>
											</label>
										</ListRow>
									))}
								</List>
							)}
							<p className="text-xs text-fg-muted">{t("emailClients.aliasLimit", { max: MAX_KEY_MAILBOXES })}</p>
						</fieldset>
					)}
					<div className="flex items-center gap-3">
						<Button type="submit" disabled={!canSubmit}>
							<KeyRound className="h-4 w-4" />
							{t("emailClients.create")}
						</Button>
						<Button type="button" variant="outline" onClick={closeCreate}>{t("common.cancel")}</Button>
					</div>
				</form>
				)
			) : (
				<>
					<section aria-labelledby="app-passwords-list-title" className="space-y-3">
						<h2 id="app-passwords-list-title" className="sr-only">{t("appPasswords.listTitle")}</h2>
						{loadFailed ? (
							<p role="alert" className="text-sm text-danger">{t("appPasswords.loadFailed")}</p>
						) : !list ? (
							<SectionRowSkeleton />
						) : list.appPasswords.length === 0 ? (
							<p className="rounded-2xl bg-surface px-5 py-4 text-sm text-fg-muted">{t("appPasswords.empty")}</p>
						) : (
							<List>
								<div className={`${COLUMNS} bg-surface px-5 py-3 text-xs font-medium uppercase text-fg-muted`}>
									<span>{t("common.name")}</span>
									<span className="hidden md:block">{t("appPasswords.colAccess")}</span>
									<span className="hidden md:block">{t("appPasswords.colCreated")}</span>
									<span className="hidden md:block">{t("appPasswords.colLastUsed")}</span>
									<span className="w-8" />
								</div>
								{list.appPasswords.map((item) => (
									<ListRow key={item.id} className={`${COLUMNS} px-5 py-4`}>
										<span className="min-w-0 truncate text-sm font-semibold text-fg">{item.name}</span>
										<span className="hidden text-sm text-fg-muted md:block">{item.legacy ? t("appPasswords.legacyJmap") : item.protocols.map(protocolLabel).join(", ")}</span>
										<span className="hidden text-sm text-fg-muted md:block">{formatUserDate(item.createdAt, { dateStyle: "short" })}</span>
										<span className="hidden text-sm text-fg-muted md:block">{lastUsed(item)}</span>
										<IconButton title={t("common.revoke")} aria-label={`${t("common.revoke")}: ${item.name}`} onClick={() => void revoke(item)}>
											<Trash2 className="h-4 w-4" />
										</IconButton>
									</ListRow>
								))}
							</List>
						)}
					</section>
					{list && <DavSyncPanel dav={list.dav} origin={davOrigin} onCopy={copy} copied={copied?.id ?? null} />}
				</>
			)}

			<StepUpDialog
				open={confirming}
				hasPassword={status?.passwordSet ?? false}
				hasPasskey={(status?.passkeys.length ?? 0) > 0}
				requireSecondFactor={status?.requireSecondFactor ?? false}
				totpEnabled={status?.totpEnabled ?? false}
				action="app_password.create"
				title={t("appPasswords.stepUpTitle")}
				description={t("appPasswords.stepUpDescription")}
				onOpenChange={setConfirming}
				onAuthorized={authorized}
			/>
		</div>
	);
}
