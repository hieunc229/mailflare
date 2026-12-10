"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BellRing, Check } from "@mailflare/plugin-sdk/host/components/icons";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import type { MessageFollowUp } from "@mailflare/plugin-sdk/host/lib/follow-ups/types";
import { formatUserDate } from "@mailflare/plugin-sdk/host/lib/time/utils";
import { FollowUpMenu } from "@mailflare/plugin-sdk/host/components/follow-ups/follow-up-menu";
import { clearMessageFollowUp, fetchMessageFollowUp, FOLLOW_UPS_CHANGED_EVENT, setMessageFollowUp } from "@mailflare/plugin-sdk/host/components/follow-ups/follow-up-client-utils";

const DATE_FORMAT: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" };
const LINK_CLASS = "font-medium text-blue-600 hover:underline disabled:opacity-50";

/** Reminder state of a sent message, with a way to set, move or remove it. */
export function MessageFollowUpStatus({ messageId }: { messageId: string }) {
	const { t } = useLanguage();
	const [followUp, setFollowUp] = useState<MessageFollowUp | null | undefined>(undefined);
	const [failed, setFailed] = useState(false);

	const latestRequest = useRef(0);

	const load = useCallback(() => {
		// Only the newest request may set state, so a slow response for another message is dropped.
		const request = ++latestRequest.current;
		void fetchMessageFollowUp(messageId)
			.then((next) => { if (request === latestRequest.current) setFollowUp(next); })
			.catch(() => { if (request === latestRequest.current) setFollowUp(null); });
	}, [messageId]);

	useEffect(() => {
		load();
		window.addEventListener(FOLLOW_UPS_CHANGED_EVENT, load);
		return () => window.removeEventListener(FOLLOW_UPS_CHANGED_EVENT, load);
	}, [load]);

	function run(action: Promise<void>) {
		setFailed(false);
		void action.catch(() => setFailed(true));
	}

	if (followUp === undefined) return null;
	const open = followUp?.status === "pending" || followUp?.status === "due";

	return (
		<p className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-500">
			{followUp?.status === "replied" ? (
				<>
					<Check className="h-3.5 w-3.5" aria-hidden />
					{t("followUp.replied")}
				</>
			) : open ? (
				<>
					<BellRing className="h-3.5 w-3.5 text-amber-600" aria-hidden />
					{followUp.status === "due"
						? t("followUp.noReplyYet")
						: t("followUp.scheduledFor", { date: formatUserDate(followUp.dueAt, DATE_FORMAT) })}
					<FollowUpMenu
						trigger={<button type="button" className={LINK_CLASS}>{t("followUp.change")}</button>}
						onPick={(days) => run(setMessageFollowUp(messageId, days))}
						onClear={() => run(clearMessageFollowUp(messageId))}
					/>
				</>
			) : (
				<FollowUpMenu
					trigger={
						<button type="button" className="inline-flex items-center gap-1.5 hover:text-neutral-900">
							<BellRing className="h-3.5 w-3.5" aria-hidden />
							{t("followUp.remindMe")}
						</button>
					}
					onPick={(days) => run(setMessageFollowUp(messageId, days))}
				/>
			)}
			{failed && <span role="alert" className="text-red-600">{t("followUp.failed")}</span>}
		</p>
	);
}
