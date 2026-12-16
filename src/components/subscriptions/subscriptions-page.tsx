"use client";

import { readSettingsCache, writeSettingsCache } from "@/components/settings/settings-cache";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { useSelectedMailbox } from "@/components/mailbox-provider";
import { useSettingsModal } from "@/components/settings/settings-modal-context";
import { getMailboxAddress } from "@/components/messages/utils";
import { blockMessageContact, openUnsubscribeUrl } from "@/components/message-actions/utils";
import { requestUnsubscribe } from "@/components/messages/unsubscribe-button-utils";
import { Table } from "@/design-system";
import { Button } from "@/components/ui/button";
import { confirmDestructive, confirmDialog } from "@/components/ui/confirm-dialog";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { authFetch } from "@/lib/auth/client";
import { dispatchMessagesChanged } from "@/lib/messages/change-events";
import type { CopyDescriptor } from "@/lib/promotions/move-utils";
import { fetchSubscriptions, previewSenderTrash, saveSenderCategory, trashSender } from "@/lib/promotions/subscriptions-client";
import {
	categoryResultCopy,
	categoryToApi,
	getPager,
	getRowView,
	mailboxesWithPromotions,
	pageBackOffset,
	SUBSCRIPTIONS_PAGE_SIZE,
	trashConfirmCopy,
	trashResultCopy,
} from "@/lib/promotions/subscriptions-ui-utils";
import type { SubscriptionCategory, SubscriptionRowAction, SubscriptionRowData } from "@/lib/promotions/subscriptions-ui-types";
import { CategoryControl, LastReceived, MessageCount, RowActions, SenderCell, ReadRate } from "./subscription-parts";

type Notice = { tone: "ok" | "error"; items: CopyDescriptor[] };
/** A sender of one mailbox; the list can mix several mailboxes. */
type Row = SubscriptionRowData & { mailboxId: string };
type ListState = { status: "loading" | "ready" | "error"; senders: Row[]; total: number };

const LOADING: ListState = { status: "loading", senders: [], total: 0 };

export function SubscriptionsPage() {
	const { t } = useLanguage();
	const { mailboxes, isLoading: mailboxesLoading } = useSelectedMailbox();
	const router = useRouter();
	const pathname = usePathname();
	const searchParams = useSearchParams();
	// Each mailbox's own Promotions setting, the same answer the Promotions page shows. The all-inbox counts are not used:
	// plugins may narrow them to the mailboxes of a unified view, which would hide a mailbox that has Promotions on.
	const allIds = mailboxes.map((mailbox) => mailbox.id).join(",");
	const [modes, setModes] = useState<{ key: string; byId: Record<string, string> } | null>(() => readSettingsCache("subscriptions:modes") ?? null);
	useEffect(() => { if (modes) writeSettingsCache("subscriptions:modes", modes); }, [modes]);
	useEffect(() => {
		if (mailboxesLoading) return;
		let cancelled = false;
		const ids = allIds ? allIds.split(",") : [];
		void Promise.all(ids.map(async (id) => {
			try {
				const response = await authFetch(`/api/mailboxes/${id}/promotions`);
				const data = (await response.json().catch(() => ({}))) as { mode?: string };
				return [id, response.ok && data.mode ? data.mode : "off"] as const;
			} catch {
				return [id, "off"] as const;
			}
		})).then((entries) => { if (!cancelled) setModes({ key: allIds, byId: Object.fromEntries(entries) }); });
		return () => { cancelled = true; };
	}, [allIds, mailboxesLoading]);
	const countsSeen = modes?.key === allIds;
	const choices = useMemo(() => mailboxesWithPromotions(mailboxes, modes?.byId), [mailboxes, modes]);
	const choiceIds = choices.map((mailbox) => mailbox.id).join(",");

	// `?mailbox=` narrows the list to one mailbox; without it every mailbox with Promotions on is listed.
	const filter = searchParams.get("mailbox");
	const targetIds = useMemo(() => (filter && choiceIds.split(",").includes(filter) ? [filter] : choiceIds ? choiceIds.split(",") : []), [filter, choiceIds]);
	const targetKey = targetIds.join(",");
	const showMailbox = choices.length > 1 && targetIds.length > 1;
	const permissionOf = (id: string) => choices.find((item) => item.id === id)?.permission;
	const addressOf = (id: string) => { const item = choices.find((candidate) => candidate.id === id); return item ? getMailboxAddress(item) ?? id : id; };

	const [offset, setOffset] = useState(0);
	const [list, setList] = useState<ListState>(LOADING);
	// The page last shown for this mailbox filter, kept while the modal is open: it appears at once and refreshes behind.
	const cached = readSettingsCache<ListState>(`subscriptions:${targetKey}:${offset}`);
	const shown = list.status === "ready" || !cached ? list : cached;
	const [notice, setNotice] = useState<Notice | null>(null);
	const [busy, setBusy] = useState(false);
	const busyRef = useRef(false);
	const requestRef = useRef(0);

	const load = useCallback(async (ids: string[], at: number, quiet = false) => {
		const request = ++requestRef.current;
		if (!quiet) setList(LOADING);
		try {
			// One mailbox pages on the server. Several are merged here: each gives its first `at + page` senders.
			const pages = await Promise.all(ids.map((id) => fetchSubscriptions(ids.length === 1 ? { mailboxId: id, offset: at, limit: SUBSCRIPTIONS_PAGE_SIZE } : { mailboxId: id, offset: 0, limit: at + SUBSCRIPTIONS_PAGE_SIZE })));
			if (request !== requestRef.current) return;
			const total = pages.reduce((sum, page) => sum + page.total, 0);
			const merged: Row[] = pages.flatMap((page, index) => page.senders.map((sender) => ({ ...sender, mailboxId: ids[index] })));
			const senders = ids.length === 1 ? merged : merged.sort((a, b) => b.total - a.total || b.lastReceived.localeCompare(a.lastReceived)).slice(at, at + SUBSCRIPTIONS_PAGE_SIZE);
			// The last sender of a page was trashed or moved: show the page before it.
			const back = pageBackOffset({ offset: at, pageSize: SUBSCRIPTIONS_PAGE_SIZE, returned: senders.length, total });
			if (back !== at) {
				setOffset(back);
				return;
			}
			writeSettingsCache(`subscriptions:${ids.join(",")}:${at}`, { status: "ready", senders, total });
			setList({ status: "ready", senders, total });
		} catch {
			if (request === requestRef.current) setList({ ...LOADING, status: "error" });
		}
	}, []);

	useEffect(() => {
		if (!targetKey) return;
		// eslint-disable-next-line react-hooks/set-state-in-effect -- loads the page from the server; setState runs after the request resolves.
		void load(targetKey.split(","), offset);
	}, [targetKey, offset, load]);

	function chooseMailbox(id: string) {
		const params = new URLSearchParams(searchParams.toString());
		if (id) params.set("mailbox", id);
		else params.delete("mailbox");
		router.replace(`${pathname}?${params}`, { scroll: false });
		setOffset(0);
		setNotice(null);
	}

	const say = (tone: Notice["tone"], ...items: CopyDescriptor[]) => setNotice({ tone, items });
	const refresh = () => {
		dispatchMessagesChanged();
		return targetKey ? load(targetKey.split(","), offset, true) : undefined;
	};

	/**
	 * One request at a time. `work` reports its own outcome; whatever it throws shows as `failure`. The controls are only
	 * disabled once `work` calls `begin`, which it does after any confirm dialog: a disabled menu button would otherwise
	 * lose the focus the dialog hands back. When all is over `returnFocus` puts focus back on the control that started it.
	 */
	async function guarded(failure: CopyDescriptor, work: (begin: () => void) => Promise<void>, returnFocus?: () => void) {
		if (busyRef.current) return;
		busyRef.current = true;
		setNotice(null);
		try {
			await work(() => setBusy(true));
		} catch {
			say("error", failure);
		} finally {
			busyRef.current = false;
			setBusy(false);
			// After the dialog has unmounted and the controls are enabled again.
			if (returnFocus) requestAnimationFrame(returnFocus);
		}
	}

	function changeCategory(row: Row, category: SubscriptionCategory, returnFocus?: () => void) {
		void guarded({ key: "subscriptions.categoryFailed" }, async (begin) => {
			begin();
			const result = await saveSenderCategory({ mailboxId: row.mailboxId, senderAddress: row.senderAddress, category: categoryToApi(category) });
			say("ok", categoryResultCopy(category, result));
			await refresh();
		}, returnFocus);
	}

	/** The reader's flow: the route picks one-click, mailto or link; this only reports which. Throws when it fails. */
	async function unsubscribe(row: SubscriptionRowData): Promise<CopyDescriptor> {
		const result = await requestUnsubscribe(row.latestMessageId!);
		if (result.method === "link") {
			openUnsubscribeUrl(result.url);
			return { key: "actions.unsubscribeLinkOpened" };
		}
		return { key: result.method === "mailto" ? "actions.unsubscribeEmailSent" : "actions.unsubscribed" };
	}

	function runAction(row: Row, action: SubscriptionRowAction, returnFocus: () => void) {
		const target = { mailboxId: row.mailboxId, senderAddress: row.senderAddress };
		const failure: Record<SubscriptionRowAction, CopyDescriptor> = {
			unsubscribe: { key: "actions.unsubscribeFailed" },
			unsubscribeTrash: { key: "actions.unsubscribeFailed" },
			block: { key: "subscriptions.blockFailed" },
			trash: { key: "subscriptions.trashFailed" },
		};
		void guarded(failure[action], async (begin) => {
			if (action === "unsubscribe") {
				if (!(await confirmDialog({ title: t("actions.unsubscribeConfirmTitle"), message: t("actions.unsubscribeConfirmDescription"), confirmLabel: t("actions.unsubscribe") }))) return;
				begin();
				say("ok", await unsubscribe(row));
			} else if (action === "block") {
				if (!(await confirmDestructive({ title: t("subscriptions.blockConfirmTitle"), message: t("subscriptions.blockConfirm", { sender: row.senderAddress }), confirmLabel: t("subscriptions.action.block") }))) return;
				begin();
				await blockMessageContact(target);
				say("ok", { key: "subscriptions.blockDone", vars: { sender: row.senderAddress } });
			} else {
				const preview = await previewSenderTrash(target);
				const copy = trashConfirmCopy(action, preview);
				if (!copy) {
					// Nothing of the last 90 days to move: an unsubscribe-and-trash is just the unsubscribe.
					if (action === "trash") return say("ok", { key: "subscriptions.trashNothing" });
					if (!(await confirmDialog({ title: t("actions.unsubscribeConfirmTitle"), message: t("actions.unsubscribeConfirmDescription"), confirmLabel: t("actions.unsubscribe") }))) return;
					begin();
					say("ok", await unsubscribe(row));
					return refresh();
				}
				const message = copy.map((item) => t(item.key, item.vars)).join("\n\n");
				const label = action === "trash" ? "subscriptions.action.trash" : "subscriptions.action.unsubscribeTrash";
				if (!(await confirmDestructive({ title: t(action === "trash" ? "subscriptions.trashConfirmTitle" : "subscriptions.unsubscribeTrashConfirmTitle"), message, confirmLabel: t(label) }))) return;
				begin();
				const done: CopyDescriptor[] = [];
				if (action === "unsubscribeTrash") {
					// Unsubscribe first: if the sender offers no way out, nothing is trashed.
					done.push(await unsubscribe(row));
				}
				try {
					done.push(...trashResultCopy(await trashSender(target)));
				} catch {
					done.push(failure.trash);
					say("error", ...done);
					return refresh();
				}
				say("ok", ...done);
			}
			await refresh();
		}, returnFocus);
	}

	if (mailboxesLoading || !countsSeen) return <PageShell><SubscriptionsSkeleton /></PageShell>;
	if (choices.length === 0) {
		return (
			<PageShell>
				<p className="text-sm font-medium text-fg">{t("subscriptions.empty")}</p>
				<p className="mt-1 text-sm text-fg-muted">{t("subscriptions.noInboxEnabled")}</p>
			</PageShell>
		);
	}

	const pager = getPager({ offset, count: shown.senders.length, total: shown.total, pageSize: SUBSCRIPTIONS_PAGE_SIZE });
	const rows = shown.senders.map((row) => ({ row, view: getRowView(row, permissionOf(row.mailboxId)), mailboxLabel: showMailbox ? addressOf(row.mailboxId) : undefined }));
	const props = (item: (typeof rows)[number]) => ({
		...item,
		busy,
		onCategory: (category: SubscriptionCategory, returnFocus?: () => void) => changeCategory(item.row, category, returnFocus),
		onAction: (action: SubscriptionRowAction, returnFocus: () => void) => runAction(item.row, action, returnFocus),
	});

	return (
		<PageShell>
			{choices.length > 1 && (
				<Select
					value={targetIds.length === 1 ? targetIds[0] : ""}
					onChange={(event) => chooseMailbox(event.target.value)}
					aria-label={t("subscriptions.mailbox")}
					className="py-1.5 text-sm text-neutral-800"
					containerClassName="mb-4 w-full sm:w-72"
				>
					<option value="">{t("subscriptions.allMailboxes")}</option>
					{choices.map((item) => <option key={item.id} value={item.id}>{getMailboxAddress(item) ?? item.id}</option>)}
				</Select>
			)}
			<div role="status" aria-live="polite" className="empty:hidden">
				{notice?.tone === "ok" && <p className="mb-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-900">{notice.items.map((item) => t(item.key, item.vars)).join(" ")}</p>}
			</div>
			{notice?.tone === "error" && <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{notice.items.map((item) => t(item.key, item.vars)).join(" ")}</p>}
			{!rows.length || shown.status !== "ready" ? (
				<ListMessage state={shown.status} onRetry={() => void load(targetKey.split(","), offset)} />
			) : (
				<div aria-busy={busy}>
					<div className="max-md:hidden">
						<Table className="table-fixed">
							<caption className="sr-only">{t("navigation.subscriptions")}</caption>
							<thead>
								<tr>
									<th scope="col" className="w-[34%]">{t("subscriptions.col.sender")}</th>
									<th scope="col">{t("subscriptions.col.messages")}</th>
									<th scope="col">{t("subscriptions.col.lastReceived")}</th>
									<th scope="col" className="w-28">{t("subscriptions.col.readRate")}</th>
									<th scope="col" className="w-52">{t("subscriptions.col.category")}</th>
									<th scope="col" className="w-20"><span className="sr-only">{t("subscriptions.col.actions")}</span></th>
								</tr>
							</thead>
							<tbody>
								{rows.map((item) => (
									<tr key={`${item.row.mailboxId}:${item.row.senderAddress}`}>
										<td><SenderCell {...item} /></td>
										<td className="text-neutral-800"><MessageCount count={item.row.total} /></td>
										<td className="text-neutral-800"><LastReceived value={item.row.lastReceived} /></td>
										<td className="text-neutral-800"><ReadRate rate={item.row.readRate} /></td>
										<td><CategoryControl {...props(item)} /></td>
										<td className="text-end"><RowActions {...props(item)} /></td>
									</tr>
								))}
							</tbody>
						</Table>
					</div>
					<ul className="divide-y divide-neutral-100 md:hidden">
						{rows.map((item) => (
							<li key={`${item.row.mailboxId}:${item.row.senderAddress}`} className="space-y-3 py-4">
								<div className="flex items-start justify-between gap-2">
									<SenderCell {...item} />
									<RowActions {...props(item)} />
								</div>
								<dl className="grid grid-cols-3 gap-2 text-sm">
									<Stat label={t("subscriptions.col.messages")}><MessageCount count={item.row.total} /></Stat>
									<Stat label={t("subscriptions.col.lastReceived")}><LastReceived value={item.row.lastReceived} /></Stat>
									<Stat label={t("subscriptions.col.readRate")}><ReadRate rate={item.row.readRate} /></Stat>
								</dl>
								<div className="flex items-center gap-2 text-sm">
									<span className="text-neutral-600">{t("subscriptions.col.category")}</span>
									<CategoryControl {...props(item)} />
								</div>
							</li>
						))}
					</ul>
					{!rows.some((item) => item.view.canChange) && <p className="mt-4 text-sm text-neutral-600">{t("settings.promotions.readOnlyNote")}</p>}
					<nav aria-label={t("subscriptions.pager.label")} className="mt-4 flex items-center justify-between gap-3">
						<span className="text-sm text-neutral-600">{t("subscriptions.pager.range", { start: pager.start, end: pager.end, total: pager.total })}</span>
						<span className="flex gap-2">
							<Button type="button" variant="outline" size="sm" className="max-md:h-11" disabled={pager.prevOffset === null || busy} aria-label={t("list.previousPage")} onClick={() => setOffset(pager.prevOffset ?? 0)}>
								<ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
							</Button>
							<Button type="button" variant="outline" size="sm" className="max-md:h-11" disabled={pager.nextOffset === null || busy} aria-label={t("list.nextPage")} onClick={() => setOffset(pager.nextOffset ?? 0)}>
								<ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
							</Button>
						</span>
					</nav>
				</div>
			)}
		</PageShell>
	);
}

function PageShell({ children }: { children: React.ReactNode }) {
	const { t } = useLanguage();
	// Inside the settings modal the page around it supplies the heading and the container.
	if (useSettingsModal()) return <>{children}</>;
	return (
		<div className="mx-auto w-full max-w-5xl px-4 py-6 md:px-8">
			<h1 className="text-xl font-semibold text-neutral-900">{t("navigation.subscriptions")}</h1>
			<p className="mb-5 mt-1 text-sm text-neutral-600">{t("subscriptions.description")}</p>
			{children}
		</div>
	);
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
	return (
		<div className="min-w-0">
			<dt className="text-xs text-neutral-600">{label}</dt>
			<dd className="text-neutral-900">{children}</dd>
		</div>
	);
}

/** Placeholder with the shape of the sender table, so nothing moves when the rows arrive. */
function SubscriptionsSkeleton() {
	const { t } = useLanguage();
	return (
		<Table className="table-fixed" aria-hidden="true">
			<thead>
				<tr>
					<th className="w-[34%]">{t("subscriptions.col.sender")}</th>
					<th>{t("subscriptions.col.messages")}</th>
					<th>{t("subscriptions.col.lastReceived")}</th>
					<th className="w-28 max-md:hidden">{t("subscriptions.col.readRate")}</th>
					<th className="w-52 max-md:hidden">{t("subscriptions.col.category")}</th>
					<th className="w-20" />
				</tr>
			</thead>
			<tbody>
				{[0, 1, 2, 3].map((index) => (
					<tr key={index}>
						<td><Skeleton className="h-4 w-40 max-w-full" /><Skeleton className="mt-1.5 h-4 w-56 max-w-full" /></td>
						<td><Skeleton className="h-4 w-10" /></td>
						<td><Skeleton className="h-4 w-20" /></td>
						<td className="max-md:hidden"><Skeleton className="h-4 w-10" /></td>
						<td className="max-md:hidden"><Skeleton className="h-9 w-32" /></td>
						<td><Skeleton className="ml-auto h-8 w-8" /></td>
					</tr>
				))}
			</tbody>
		</Table>
	);
}

function ListMessage({ state, onRetry }: { state: ListState["status"]; onRetry: () => void }) {
	const { t } = useLanguage();
	if (state === "loading") return <div aria-busy="true" role="status"><span className="sr-only">{t("common.loading")}</span><SubscriptionsSkeleton /></div>;
	if (state === "error") {
		return (
			<div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-red-50 p-4 text-sm text-red-800">
				<span>{t("subscriptions.loadFailed")}</span>
				<Button type="button" variant="outline" size="sm" onClick={onRetry}>{t("subscriptions.retry")}</Button>
			</div>
		);
	}
	return <p className="rounded-xl bg-neutral-50 p-6 text-sm text-neutral-700">{t("subscriptions.empty")}</p>;
}
