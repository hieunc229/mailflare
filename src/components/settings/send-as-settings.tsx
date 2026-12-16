"use client";

import { readSettingsCache, writeSettingsCache } from "./settings-cache";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import toast from "react-hot-toast";
import { useLanguage } from "@/components/language-provider";
import { ChevronDown, Globe2, Mail, Server, Trash2 } from "@/components/icons";
import { Alert, Button, confirmDestructive, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Field, Input, List, ListRow, Select, TableAction } from "@/design-system";
import { AUTH_SESSION_CHANGED_EVENT } from "@/lib/auth/client";
import DnsRecordTable from "@/app/(admin)/domains/DnsRecordTable";
import type { SendAsAddForm, SendAsAddress, SendAsDns, SendAsMethod, SendAsOptions, SendAsSmtpForm } from "./send-as-types";
import { addSendAsAddress, confirmSendAsAddress, emptySmtpForm, loadSendAs, loadSendAsDns, removeSendAsAddress, resendSendAsCode, sendAsDnsAction, verifySendAsAddress } from "./send-as-utils";

/** The same row layout as the mailboxes list: avatar, address, then status columns on wide screens. Fixed widths keep the header and every row on the same columns. */
const COLUMNS = "grid grid-cols-[auto_minmax(0,1fr)_2.5rem] items-center gap-x-4 md:grid-cols-[auto_minmax(0,240px)_9rem_minmax(0,1fr)_2.5rem]";
const STATUS_STYLES = { verified: "bg-green-600/10 text-green-800", pending: "bg-warning-tint text-warning" };
/** A dropdown that sits on its own row under its label and looks like the text inputs next to it. */
const SELECT_FIELD = "flex h-10 w-full rounded-md px-3 py-2 text-sm shadow-sm shadow-neutral-200/50 focus-within:border-blue-600";
const CHIP = "rounded-full px-2 py-0.5 text-xs font-medium";
const METHOD_SHORT_KEYS = { code: "settings.sendAs.methodShortCode", dns: "settings.sendAs.methodShortDns", smtp: "settings.sendAs.methodShortSmtp" } as const;
const METHOD_HINT_KEYS = { code: "settings.sendAs.methodCodeHint", dns: "settings.sendAs.methodDnsHint", smtp: "settings.sendAs.methodSmtpHint" } as const;
const METHOD_ICONS = { code: Mail, dns: Globe2, smtp: Server } as const;
const METHOD_ORDER = ["smtp", "code", "dns"] as const;

/** The "verify with" chip: a menu of the ways this provider offers. SMTP is marked required when it is the only way, otherwise recommended. */
function MethodMenu({ item, options, busy, onPick }: { item: SendAsAddress; options: SendAsOptions; busy: boolean; onPick: (method: SendAsMethod) => void }) {
	const { t } = useLanguage();
	if (item.status === "verified") return <span className={`${CHIP} bg-neutral-100 text-neutral-600`}>{item.method ? t(METHOD_SHORT_KEYS[item.method]) : "—"}</span>;
	// With a provider that cannot send for outside addresses, a code only proves the inbox: SMTP is what makes sending work.
	const smtpRequired = !options.providerConfigured;
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button type="button" variant="outline" size="sm" disabled={busy} className="h-6 gap-1 rounded-full px-2 text-xs font-medium">
					{item.method ? t(METHOD_SHORT_KEYS[item.method]) : t("settings.sendAs.verifyWith")}
					<ChevronDown className="h-3 w-3 text-fg-muted" />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent variant="raised" align="start" className="w-80">
				{METHOD_ORDER.filter((method) => options.methods[method]).map((method) => {
					const Icon = METHOD_ICONS[method];
					return (
						<DropdownMenuItem key={method} disabled={method === "dns" && options.dnsAdminOnly} onSelect={() => onPick(method)} className="items-start gap-3">
							<Icon className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" />
							<span className="min-w-0 space-y-0.5">
								<span className="flex items-center gap-2">
									<span className="text-sm font-medium">{t(METHOD_SHORT_KEYS[method])}</span>
									{method === "dns" && options.dnsAdminOnly && <span className={`${CHIP} bg-neutral-100 text-neutral-600`}>{t("settings.sendAs.adminOnly")}</span>}
									{method === "smtp" && <span className={`${CHIP} ${smtpRequired ? STATUS_STYLES.pending : STATUS_STYLES.verified}`}>{smtpRequired ? t("settings.sendAs.required") : t("settings.sendAs.recommended")}</span>}
								</span>
								<span className="block whitespace-normal text-xs text-fg-muted">{t(METHOD_HINT_KEYS[method])}</span>
							</span>
						</DropdownMenuItem>
					);
				})}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** The server login for an address; it is tested before anything is saved. */
function SmtpSetupForm({ item, onDone, onCancel }: { item: SendAsAddress; onDone: (item: SendAsAddress) => void; onCancel: () => void }) {
	const { t } = useLanguage();
	const [smtp, setSmtp] = useState<SendAsSmtpForm>(emptySmtpForm);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const set = (patch: Partial<SendAsSmtpForm>) => setSmtp((current) => ({ ...current, ...patch }));

	async function submit(event: FormEvent) {
		event.preventDefault();
		setBusy(true);
		setError(null);
		try {
			onDone(await verifySendAsAddress(item.id, "smtp", smtp));
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : t("settings.sendAs.failed"));
		} finally {
			setBusy(false);
		}
	}

	return (
		<form className="space-y-4" onSubmit={submit}>
			<div className="grid gap-4">
				<Field label={t("settings.sendAs.smtpHost")} htmlFor={`send-as-host-${item.id}`}><Input id={`send-as-host-${item.id}`} required autoComplete="off" placeholder="smtp.example.com" value={smtp.host} onChange={(event) => set({ host: event.target.value })} /></Field>
				<Field label={t("settings.sendAs.smtpSecurity")} htmlFor={`send-as-security-${item.id}`}>
					<Select id={`send-as-security-${item.id}`} containerClassName={SELECT_FIELD} value={smtp.security} onChange={(event) => set({ security: event.target.value as SendAsSmtpForm["security"], port: "" })}>
						<option value="starttls">StartTLS</option>
						<option value="tls">TLS</option>
					</Select>
				</Field>
				<Field label={t("settings.sendAs.smtpPort")} htmlFor={`send-as-port-${item.id}`}><Input id={`send-as-port-${item.id}`} inputMode="numeric" autoComplete="off" placeholder={smtp.security === "tls" ? "465" : "587"} value={smtp.port} onChange={(event) => set({ port: event.target.value.replace(/\D/g, "") })} /></Field>
				<Field label={t("settings.sendAs.smtpUsername")} htmlFor={`send-as-username-${item.id}`}><Input id={`send-as-username-${item.id}`} required autoComplete="off" value={smtp.username} onChange={(event) => set({ username: event.target.value })} /></Field>
				<Field label={t("settings.sendAs.smtpPassword")} htmlFor={`send-as-password-${item.id}`} hint={t("settings.sendAs.smtpPasswordHint")}><Input id={`send-as-password-${item.id}`} type="password" required autoComplete="new-password" value={smtp.password} onChange={(event) => set({ password: event.target.value })} /></Field>
			</div>
			{error && <Alert tone="danger" role="alert">{error}</Alert>}
			<div className="flex justify-end gap-2">
				<Button type="submit" disabled={busy}>{t("settings.sendAs.addSmtp")}</Button>
				<Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>{t("settings.sendAs.cancel")}</Button>
			</div>
		</form>
	);
}

const errorText = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

/** Verify by email: first a confirm step, then the code box. A failed send is shown here, not in a toast. */
function EmailPanel({ item, sent, onSent, onChange, onCancel }: { item: SendAsAddress; sent: boolean; onSent: () => void; onChange: (item: SendAsAddress) => void; onCancel: () => void }) {
	const { t } = useLanguage();
	const [code, setCode] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function run(action: () => Promise<void>) {
		setBusy(true);
		setError(null);
		try {
			await action();
		} catch (failure) {
			setError(errorText(failure, t("settings.sendAs.failed")));
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="space-y-3">
			{!sent ? (
				<>
					<p className="text-sm text-fg-muted">{t("settings.sendAs.emailConfirm", { address: item.address })}</p>
					<div className="flex justify-end gap-2">
						<Button size="sm" disabled={busy} onClick={() => void run(async () => { onChange(await verifySendAsAddress(item.id, "code")); onSent(); })}>{t("settings.sendAs.sendCode")}</Button>
						<Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>{t("settings.sendAs.cancel")}</Button>
					</div>
				</>
			) : (
				<form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void run(async () => { onChange(await confirmSendAsAddress(item.id, code)); setCode(""); }); }}>
					<Field label={t("settings.sendAs.codeLabel", { address: item.address })} htmlFor={`send-as-code-${item.id}`} className="w-full max-w-64">
						<Input id={`send-as-code-${item.id}`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} />
					</Field>
					<Button type="submit" size="sm" disabled={busy || code.length !== 6}>{t("settings.sendAs.confirm")}</Button>
					<Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => { await resendSendAsCode(item.id); toast.success(t("settings.sendAs.codeSent")); })}>{t("settings.sendAs.resend")}</Button>
				</form>
			)}
			{error && <Alert tone="danger" role="alert">{error}</Alert>}
		</div>
	);
}

/** The records to add at the DNS host. Nothing is changed until the person clicks Set up (or Get DNS records). */
function DnsPanel({ item, onChange }: { item: SendAsAddress; onChange: (item: SendAsAddress) => void }) {
	const { t } = useLanguage();
	const [dns, setDns] = useState<SendAsDns | null>(null);
	const [loading, setLoading] = useState(true);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let active = true;
		void loadSendAsDns(item.id)
			.then((result) => { if (active) setDns(result.dns); })
			.catch((failure) => { if (active) setError(errorText(failure, t("settings.sendAs.failed"))); })
			.finally(() => { if (active) setLoading(false); });
		return () => { active = false; };
	}, [item.id, t]);

	async function act(action: "setup" | "verify") {
		setBusy(true);
		setError(null);
		try {
			const result = await sendAsDnsAction(item.id, action);
			setDns(result.dns);
			onChange(result.address);
			if (action === "verify" && !result.dns.verified) toast(t("settings.sendAs.dnsNotReady"));
		} catch (failure) {
			setError(errorText(failure, t("settings.sendAs.failed")));
		} finally {
			setBusy(false);
		}
	}

	const domain = item.domain ?? item.address.split("@")[1];
	return (
		<div className="space-y-3 text-sm text-fg-muted">
			{loading && <p>{t("settings.sendAs.dnsLoading")}</p>}
			{dns && !dns.registered && (
				<>
					<p>{dns.dnsManaged ? t("settings.sendAs.dnsManaged", { domain }) : t("settings.sendAs.dnsNotRegistered", { domain })}</p>
					<Button size="sm" disabled={busy} onClick={() => void act("setup")}>{dns.dnsManaged ? t("settings.sendAs.dnsSetup") : t("settings.sendAs.dnsGetRecords")}</Button>
				</>
			)}
			{dns?.registered && (
				<>
					<p>{dns.dnsManaged && (dns.missingDns ?? 0) > 0 ? t("settings.sendAs.dnsMissing", { count: dns.missingDns ?? 0 }) : t("settings.sendAs.dnsAdd")}</p>
					{dns.records.length > 0 && <DnsRecordTable hostname={domain} records={dns.records} rowClassName="bg-surface-subtle" />}
					<div className="flex flex-wrap justify-end gap-2">
						{dns.dnsManaged && (dns.missingDns ?? 0) > 0 && <Button size="sm" disabled={busy} onClick={() => void act("setup")}>{t("settings.sendAs.dnsSetup")}</Button>}
						<Button size="sm" variant="outline" disabled={busy} onClick={() => void act("verify")}>{t("settings.sendAs.check")}</Button>
					</div>
				</>
			)}
			{error && <Alert tone="danger" role="alert">{error}</Alert>}
		</div>
	);
}

type Panel = "email" | "smtp" | "dns" | null;

function AddressRow({ item, options, onChange, onRemove }: { item: SendAsAddress; options: SendAsOptions; onChange: (item: SendAsAddress) => void; onRemove: (id: string) => void }) {
	const { t } = useLanguage();
	const pending = item.status === "pending";
	// A way chosen earlier reopens its details; for email that means the code box, since the code was already sent.
	const [panel, setPanel] = useState<Panel>(pending ? (item.method === "code" ? "email" : item.method === "dns" ? "dns" : null) : null);
	const [codeSent, setCodeSent] = useState(item.method === "code");
	const [busy, setBusy] = useState(false);

	async function pick(method: SendAsMethod) {
		if (method === "smtp") return setPanel("smtp");
		if (method === "code") {
			setCodeSent(false);
			return setPanel("email");
		}
		// Choosing DNS only saves the choice; the records are read, and set up on a click, in the details.
		setBusy(true);
		try {
			onChange(await verifySendAsAddress(item.id, "dns"));
			setPanel("dns");
		} catch (failure) {
			toast.error(errorText(failure, t("settings.sendAs.failed")));
		} finally {
			setBusy(false);
		}
	}

	const status = <span className={`${CHIP} ${pending ? STATUS_STYLES.pending : STATUS_STYLES.verified}`}>{pending ? t("settings.sendAs.pending") : t("settings.sendAs.verified")}</span>;
	const method: ReactNode = <MethodMenu item={item} options={options} busy={busy} onPick={(chosen) => void pick(chosen)} />;
	const open = pending ? panel : null;
	const showDetail = open !== null || (item.method === "smtp" && !!item.smtpHost);
	return (
		<ListRow className={`${COLUMNS} px-5 py-4`}>
			<span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-semibold text-blue-700">
				{(item.name || item.address).trim().charAt(0).toUpperCase() || "?"}
			</span>
			<span className="min-w-0">
				<span className="block truncate text-sm font-semibold text-neutral-900">{item.name || item.address}</span>
				<span className="block truncate no-font-mono text-sm text-neutral-500">{item.name ? item.address : item.replyTo ? t("settings.sendAs.replyToLine", { address: item.replyTo }) : ""}</span>
				<span className="mt-1 flex flex-wrap items-center gap-2 md:hidden">{status}{method}</span>
			</span>
			<span className="hidden md:block">{status}</span>
			<span className="hidden md:block">{method}</span>
			<span className="flex items-center justify-end">
				<TableAction label={t("settings.sendAs.remove")} name={item.address} disabled={busy} onClick={() => void (async () => {
					if (!(await confirmDestructive({ message: t("settings.sendAs.removeConfirm", { address: item.address }), confirmLabel: t("settings.sendAs.remove") }))) return;
					setBusy(true);
					try {
						await removeSendAsAddress(item.id);
						onRemove(item.id);
					} catch (failure) {
						toast.error(errorText(failure, t("settings.sendAs.failed")));
						setBusy(false);
					}
				})()}><Trash2 className="h-4 w-4" /></TableAction>
			</span>
			{showDetail && (
				<div className="col-span-full pt-3 md:col-span-2 md:col-start-4">
					{open === "smtp" && <SmtpSetupForm item={item} onCancel={() => setPanel(item.method === "code" ? "email" : item.method === "dns" ? "dns" : null)} onDone={(next) => { setPanel(null); onChange(next); }} />}
					{open === "email" && <EmailPanel item={item} sent={codeSent} onSent={() => setCodeSent(true)} onChange={onChange} onCancel={() => setPanel(null)} />}
					{open === "dns" && <DnsPanel item={item} onChange={onChange} />}
					{open === null && item.method === "smtp" && item.smtpHost && <p className="text-sm text-fg-muted">{t("settings.sendAs.smtpVia", { host: item.smtpHost })}</p>}
				</div>
			)}
		</ListRow>
	);
}

function AddForm({ onAdded, onCancel }: { onAdded: (item: SendAsAddress) => void; onCancel: () => void }) {
	const { t } = useLanguage();
	const [form, setForm] = useState<SendAsAddForm>({ address: "", name: "", replyTo: "" });
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const set = (patch: Partial<SendAsAddForm>) => setForm((current) => ({ ...current, ...patch }));

	async function submit(event: FormEvent) {
		event.preventDefault();
		setBusy(true);
		setError(null);
		try {
			onAdded(await addSendAsAddress(form));
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : t("settings.sendAs.failed"));
		} finally {
			setBusy(false);
		}
	}

	return (
		<form className="space-y-4 rounded-xl border border-line-subtle p-4" onSubmit={submit}>
			<div className="grid gap-4 md:grid-cols-2">
				<Field label={t("settings.sendAs.address")} htmlFor="send-as-address"><Input id="send-as-address" type="email" required autoComplete="off" value={form.address} onChange={(event) => set({ address: event.target.value })} /></Field>
				<Field label={t("settings.sendAs.name")} htmlFor="send-as-name"><Input id="send-as-name" autoComplete="off" value={form.name} onChange={(event) => set({ name: event.target.value })} /></Field>
				<Field label={t("settings.sendAs.replyTo")} htmlFor="send-as-reply-to" hint={t("settings.sendAs.replyToHint")}><Input id="send-as-reply-to" type="email" autoComplete="off" value={form.replyTo} onChange={(event) => set({ replyTo: event.target.value })} /></Field>
			</div>
			<p className="text-xs text-fg-muted">{t("settings.sendAs.deliveryNote")}</p>
			{error && <Alert tone="danger" role="alert">{error}</Alert>}
			<div className="flex justify-end gap-2">
				<Button type="submit" disabled={busy}>{t("settings.sendAs.addAddress")}</Button>
				<Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>{t("settings.sendAs.cancel")}</Button>
			</div>
		</form>
	);
}

/** Whether the administrator has Send as switched on; false until it is known. */
export function useSendAsEnabled() {
	const [enabled, setEnabled] = useState(false);
	useEffect(() => {
		let active = true;
		void loadSendAs().then((state) => { if (active) setEnabled(state.options.enabled); }).catch(() => undefined);
		return () => { active = false; };
	}, []);
	return enabled;
}

/** Settings > Inbox > Send as, the body of its page. Renders nothing while the administrator has it switched off. */
export function SendAsSettings({ adding, onAddingChange }: { adding: boolean; onAddingChange: (adding: boolean) => void }) {
	const { t } = useLanguage();
	const [state, setState] = useState<{ options: SendAsOptions; addresses: SendAsAddress[] } | null>(() => readSettingsCache("send-as") ?? null);
	useEffect(() => { if (state) writeSettingsCache("send-as", state); }, [state]);
	const load = useCallback(() => {
		void loadSendAs().then(setState).catch(() => setState((current) => current));
	}, []);
	useEffect(() => {
		load();
		window.addEventListener(AUTH_SESSION_CHANGED_EVENT, load);
		return () => window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, load);
	}, [load]);

	if (!state?.options.enabled) return null;
	const { options, addresses } = state;
	const replace = (item: SendAsAddress) => setState({ options, addresses: addresses.map((current) => (current.id === item.id ? item : current)) });

	return (
		<div className="space-y-4">
				{!options.encryptionReady && <p className="text-sm text-fg-muted">{t("settings.sendAs.noEncryption")}</p>}
				{addresses.length > 0 && (
					<List>
						<div className={`${COLUMNS} bg-white px-5 py-3 text-xs font-medium uppercase text-neutral-500`}>
							<span className="w-10" />
							<span>{t("settings.sendAs.address")}</span>
							<span className="hidden md:block">{t("settings.sendAs.colStatus")}</span>
							<span className="hidden md:block">{t("settings.sendAs.colMethod")}</span>
							<span />
						</div>
						{addresses.map((item) => <AddressRow key={item.id} item={item} options={options} onChange={replace} onRemove={(id) => setState({ options, addresses: addresses.filter((current) => current.id !== id) })} />)}
					</List>
				)}
				{addresses.length === 0 && !adding && <p className="text-sm text-fg-muted">{t("settings.sendAs.empty")}</p>}
				{adding && <AddForm onCancel={() => onAddingChange(false)} onAdded={(item) => { onAddingChange(false); setState({ options, addresses: [...addresses, item] }); }} />}
		</div>
	);
}
