"use client";

import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { SetPrimaryDialogProps } from "./types";

const BLOCKED_KEYS = {
	taken: "domains.loginEmailTaken",
	not_ready: "domains.loginEmailNotReady",
	no_mailbox: "domains.loginEmailMissing",
} as const;

/** Confirms a primary domain change, and asks whether the login email should follow it. */
export default function SetPrimaryDialog({ offer, busy, onClose, onConfirm }: SetPrimaryDialogProps) {
	const { t } = useLanguage();
	const domain = offer?.domain.hostname ?? "";
	const loginEmail = offer?.loginEmail;
	// False only when the login email is already on this domain, so there is nothing to change or skip.
	const loginStays = !!(loginEmail || offer?.blocked);
	return (
		<Dialog open={!!offer} onOpenChange={(open) => { if (!open) onClose(); }}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>{t("domains.setPrimary")}</DialogTitle>
					<DialogDescription>
						{loginEmail
							? t("domains.loginEmailConfirm", { domain, current: loginEmail.current })
							: t("domains.setPrimaryConfirm", { domain })}
					</DialogDescription>
				</DialogHeader>
				{loginEmail && (
					<div className="rounded-xl border border-line bg-surface-muted px-4 py-3">
						<p className="text-xs text-fg-muted">{t("domains.loginEmailNew")}</p>
						<p className="mt-1 break-all text-base font-semibold text-fg">{loginEmail.next}</p>
					</div>
				)}
				{loginEmail?.renamesMailbox && (
					<p className="text-sm text-fg-muted">{t("domains.loginEmailRename", { current: loginEmail.current, next: loginEmail.next })}</p>
				)}
				{offer?.blocked && (
					<p className="text-sm text-fg-muted">
						{t(BLOCKED_KEYS[offer.blocked.reason], { current: offer.blocked.current, next: offer.blocked.next })}
					</p>
				)}
				<div className="flex flex-wrap justify-end gap-2">
					<Button type="button" variant="ghost" onClick={onClose} disabled={busy}>{t("common.cancel")}</Button>
					{loginStays ? (
						<>
							<Button type="button" variant="outline" onClick={() => onConfirm(false)} disabled={busy}>{t("domains.loginEmailKeep")}</Button>
							{/* Disabled when the login email cannot move to this domain. */}
							<Button type="button" onClick={() => onConfirm(true)} disabled={busy || !loginEmail}>{t("domains.loginEmailChange")}</Button>
						</>
					) : (
						<Button type="button" onClick={() => onConfirm(false)} disabled={busy}>{t("domains.setPrimary")}</Button>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
