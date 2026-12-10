"use client";

import { useState } from "react";
import { BellOff, MailCheck } from "@mailflare/plugin-sdk/host/components/icons";
import { useCompose } from "@mailflare/plugin-sdk/host/components/compose/compose-context";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { Button } from "@mailflare/plugin-sdk/host/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@mailflare/plugin-sdk/host/components/ui/dialog";
import { Tooltip } from "@mailflare/plugin-sdk/host/components/ui/tooltip";
import { openUnsubscribeUrl } from "@mailflare/plugin-sdk/host/components/message-actions/utils";
import { isMessageUnsubscribed, markMessageUnsubscribed, requestUnsubscribe } from "@mailflare/plugin-sdk/host/components/messages/unsubscribe-button-utils";

/**
 * The header-level unsubscribe action. The route decides the real mechanism —
 * one-click POST, sent mailto, or a link to open — this only reflects the
 * outcome and keeps an "Unsubscribed" state instead of offering it twice.
 */
export function MessageUnsubscribeButton({ messageId, variant = "header", iconOnly = false }: { messageId: string; variant?: "header" | "row"; iconOnly?: boolean }) {
	const { t } = useLanguage();
	const { showNotice } = useCompose();
	const [pending, setPending] = useState(false);
	const [done, setDone] = useState(() => isMessageUnsubscribed(messageId));
	const [confirmOpen, setConfirmOpen] = useState(false);

	// The confirm dialog closes at once; progress and the outcome are toasts.
	async function onUnsubscribe() {
		setConfirmOpen(false);
		setPending(true);
		showNotice(t("actions.unsubscribing"), { tone: "loading" });
		try {
			const result = await requestUnsubscribe(messageId);
			markMessageUnsubscribed(messageId);
			setDone(true);
			if (result.method === "link") {
				openUnsubscribeUrl(result.url);
				showNotice(t("actions.unsubscribeLinkOpened"));
			} else if (result.method === "mailto") {
				showNotice(t("actions.unsubscribeEmailSent"));
			} else {
				showNotice(t("actions.unsubscribed"));
			}
		} catch {
			showNotice(t("actions.unsubscribeFailed"), { tone: "error" });
		} finally {
			setPending(false);
		}
	}

	const row = variant === "row";
	if (done) {
		if (iconOnly) {
			return (
				<Tooltip label={t("actions.unsubscribed")}>
					<span
						role="status"
						aria-label={t("actions.unsubscribed")}
						className="flex h-8 w-8 items-center justify-center text-green-700"
					>
						<MailCheck className="h-4 w-4" aria-hidden="true" />
					</span>
				</Tooltip>
			);
		}
		return (
			<span role="status" className="flex items-center gap-1 px-1 text-xs font-medium text-green-700">
				<MailCheck className="h-3.5 w-3.5" aria-hidden="true" />
				{t("actions.unsubscribed")}
			</span>
		);
	}
	const trigger = (
		<Button
			type="button"
			variant={iconOnly ? "round" : "ghost"}
			size={iconOnly ? "round" : "sm"}
			className={iconOnly ? undefined : row ? "h-5 border border-neutral-300 px-2 text-xs" : "h-5 px-2 text-xs text-[var(--primary)] hover:text-[var(--primary)]"}
			disabled={pending}
			aria-label={iconOnly ? t("actions.unsubscribe") : undefined}
			onClick={(event) => {
				event.preventDefault();
				event.stopPropagation();
				setConfirmOpen(true);
			}}
		>
			{iconOnly ? <BellOff className="h-4 w-4" /> : t("actions.unsubscribe")}
		</Button>
	);
	return (
		<>
			{iconOnly ? <Tooltip label={t("actions.unsubscribe")}>{trigger}</Tooltip> : trigger}
			<Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
				{/* React events bubble through the portal; keep clicks from reaching the list row. */}
				<DialogContent onClick={(event) => event.stopPropagation()}>
					<DialogHeader>
						<DialogTitle>{t("actions.unsubscribeConfirmTitle")}</DialogTitle>
						<DialogDescription>{t("actions.unsubscribeConfirmDescription")}</DialogDescription>
					</DialogHeader>
					<div className="flex justify-end gap-2">
						<Button type="button" variant="outline" size="sm" onClick={() => setConfirmOpen(false)}>
							{t("common.cancel")}
						</Button>
						<Button type="button" size="sm" onClick={() => void onUnsubscribe()}>
							{t("actions.unsubscribe")}
						</Button>
					</div>
				</DialogContent>
			</Dialog>
		</>
	);
}
