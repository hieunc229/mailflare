"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { BellRing, Check } from "@mailflare/plugin-sdk/host/components/icons";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { Button } from "@mailflare/plugin-sdk/host/components/ui/button";
import { Tooltip } from "@mailflare/plugin-sdk/host/components/ui/tooltip";
import type { DueFollowUp } from "@mailflare/plugin-sdk/host/lib/follow-ups/types";
import { formatUserDate } from "@mailflare/plugin-sdk/host/lib/time/utils";
import { FollowUpMenu } from "@mailflare/plugin-sdk/host/components/follow-ups/follow-up-menu";
import { fetchDueFollowUps, FOLLOW_UPS_CHANGED_EVENT, updateDueFollowUp } from "@mailflare/plugin-sdk/host/components/follow-ups/follow-up-client-utils";

const DATE_FORMAT: Intl.DateTimeFormatOptions = { month: "short", day: "2-digit" };
const ACTION_CLASS = "text-neutral-500 hover:text-neutral-900";

/** Sent messages still waiting for a reply after their reminder came due, pinned above the inbox. */
export function DueFollowUps({ mailboxId }: { mailboxId?: string | null }) {
	const { t } = useLanguage();
	const [items, setItems] = useState<DueFollowUp[]>([]);
	const [failed, setFailed] = useState(false);

	const latestRequest = useRef(0);

	const load = useCallback(() => {
		// Only the newest request may set state, so a slow response for a previous mailbox is dropped.
		const request = ++latestRequest.current;
		void fetchDueFollowUps(mailboxId)
			.then((next) => { if (request === latestRequest.current) setItems(next); })
			.catch(() => undefined);
	}, [mailboxId]);

	useEffect(() => {
		let timer: number | null = null;
		function scheduleLoad() {
			if (document.visibilityState !== "visible") return;
			if (timer) window.clearTimeout(timer);
			timer = window.setTimeout(() => {
				timer = null;
				load();
			}, 150);
		}
		function onMessagesChanged(event: Event) {
			if ((event as CustomEvent<{ kind?: string }>).detail?.kind === "read") return;
			scheduleLoad();
		}
		load();
		window.addEventListener(FOLLOW_UPS_CHANGED_EVENT, load);
		window.addEventListener("mailflare:messages-changed", onMessagesChanged);
		return () => {
			window.removeEventListener(FOLLOW_UPS_CHANGED_EVENT, load);
			window.removeEventListener("mailflare:messages-changed", onMessagesChanged);
			if (timer) window.clearTimeout(timer);
		};
	}, [load]);

	function update(id: string, change: Parameters<typeof updateDueFollowUp>[1]) {
		setFailed(false);
		setItems((current) => current.filter((item) => item.id !== id));
		void updateDueFollowUp(id, change).catch(() => {
			setFailed(true);
			load();
		});
	}

	if (items.length === 0) return null;

	return (
		<section aria-label={t("followUp.sectionLabel")} className="border-b border-amber-100 bg-amber-50/60">
			<h2 className="flex items-center gap-1.5 px-6 pb-1 pt-2.5 text-xs font-medium text-amber-800">
				<BellRing className="h-3.5 w-3.5" aria-hidden />
				{t("followUp.sectionTitle", { count: items.length })}
			</h2>
			<ul>
				{items.map((item) => (
					<li key={item.id} className="flex items-center gap-2 px-6 py-1.5 text-sm">
						<Link href={`/sent/${item.messageId}`} className="flex min-w-0 flex-1 items-baseline gap-3 hover:underline">
							<span className="w-40 shrink-0 truncate text-neutral-700 max-md:w-28">{t("followUp.to", { to: item.toAddr })}</span>
							<span className="min-w-0 flex-1 truncate font-medium text-neutral-900">{item.subject || t("list.noSubject")}</span>
							<time dateTime={item.sentAt} className="shrink-0 text-xs text-neutral-500">{formatUserDate(item.sentAt, DATE_FORMAT)}</time>
						</Link>
						<FollowUpMenu
							trigger={
								<Button type="button" variant="round" size="round" aria-label={t("followUp.remindAgain")} className={ACTION_CLASS}>
									<BellRing className="h-4 w-4" />
								</Button>
							}
							onPick={(days) => update(item.id, { action: "snooze", days })}
						/>
						<Tooltip label={t("followUp.done")}>
							<Button type="button" variant="round" size="round" aria-label={t("followUp.done")} onClick={() => update(item.id, { action: "dismiss" })} className={ACTION_CLASS}>
								<Check className="h-4 w-4" />
							</Button>
						</Tooltip>
					</li>
				))}
			</ul>
			{failed && <p role="alert" className="px-6 pb-2 text-xs text-red-600">{t("followUp.failed")}</p>}
		</section>
	);
}
