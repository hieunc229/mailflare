"use client";

import Link from "next/link";
import { useLanguage } from "@/components/language-provider";
import { ChevronDown } from "@/components/icons";
import { Field } from "./app-password-field";
import type { DavStatus } from "./app-passwords-types";
import { davConnectionUrls } from "./app-passwords-utils";

type Props = {
	dav: DavStatus;
	origin: string;
	onCopy: (id: string, label: string, value: string) => void;
	copied: string | null;
};

const CLIENTS = ["ios", "davx5", "thunderbird"] as const;

/**
 * Calendar and contacts sync on the App passwords page: explains an off
 * switch, shows the addresses to paste into a phone or computer, and how to
 * set up the common apps. It shows addresses only; the password itself appears
 * once, when it is created.
 */
export function DavSyncPanel({ dav, origin, onCopy, copied }: Props) {
	const { t } = useLanguage();
	const urls = origin ? davConnectionUrls(origin, dav.userId) : null;
	// iOS and macOS only take these accounts over TLS; this machine is the one exception.
	const insecure = !!urls && new URL(origin).protocol === "http:" && !["localhost", "127.0.0.1"].includes(new URL(origin).hostname);
	return (
		<details className="group border-t border-line-subtle pt-4">
			<summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-md text-sm font-semibold text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus [&::-webkit-details-marker]:hidden">
				{t("appPasswords.dav.title")}
				<ChevronDown className="h-4 w-4 shrink-0 text-fg-muted transition-transform group-open:rotate-180" aria-hidden="true" />
			</summary>
			<div className="mt-3 space-y-3">
			{!dav.enabled ? (
				<div className="space-y-2 text-sm text-fg-secondary">
					<p>{t("appPasswords.dav.off")}</p>
					{dav.isAdmin && (
						<p>
							{t("appPasswords.dav.offAdmin")}{" "}
							<Link href="/general" className="font-medium text-accent underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">{t("appPasswords.dav.openAdmin")}</Link>
						</p>
					)}
				</div>
			) : (
				<>
					<p className="text-sm text-fg-secondary">{t("appPasswords.dav.intro")}</p>
					{dav.calendarSync && !dav.calendarEnabled && <p className="text-sm text-warning">{t("appPasswords.dav.noCalendar")}</p>}
					{insecure && <p className="text-sm text-warning">{t("appPasswords.dav.needsHttps")}</p>}
					{urls && (
						<div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
							<Field id="dav-base" label={t("appPasswords.dav.baseUrl")} value={urls.base} table onCopy={onCopy} copied={copied} />
							<Field id="dav-username" label={t("emailClients.username")} value={dav.email} table onCopy={onCopy} copied={copied} />
							{dav.calendarSync && <Field id="dav-caldav" label={t("appPasswords.dav.caldavUrl")} value={urls.caldav} table onCopy={onCopy} copied={copied} />}
							{dav.contactsSync && <Field id="dav-carddav" label={t("appPasswords.dav.carddavUrl")} value={urls.carddav} table onCopy={onCopy} copied={copied} />}
						</div>
					)}
					<div className="divide-y divide-line">
						{CLIENTS.map((client) => (
							<details key={client} className="group/client py-3">
								<summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-md text-sm font-medium text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus [&::-webkit-details-marker]:hidden">
									{t(`appPasswords.dav.${client}.title` as "appPasswords.dav.ios.title")}
									<ChevronDown className="h-4 w-4 shrink-0 text-fg-muted transition-transform group-open/client:rotate-180" aria-hidden="true" />
								</summary>
								<ol className="mt-2 list-decimal space-y-1 ps-5 text-sm text-fg-secondary">
									<li>{t(`appPasswords.dav.${client}.step1` as "appPasswords.dav.ios.step1")}</li>
									<li>{t(`appPasswords.dav.${client}.step2` as "appPasswords.dav.ios.step2")}</li>
								</ol>
							</details>
						))}
					</div>
				</>
			)}
			</div>
		</details>
	);
}
