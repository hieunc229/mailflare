"use client";

import { useEffect, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Field, Select, Textarea } from "@/design-system";
import { SHARED_NOTICE_MAX_LENGTH } from "@/lib/email/shared-file-notice";
import { locales } from "@/lib/i18n/locales";
import { loadGeneralSettings, saveGeneralSettings } from "./utils";

export default function GeneralSettingsPage() {
	const { t } = useLanguage();
	const [maxMb, setMaxMb] = useState(100);
	const [ceilingMb, setCeilingMb] = useState(100);
	const [directMb, setDirectMb] = useState(20);
	const [loaded, setLoaded] = useState(false);
	const [saving, setSaving] = useState(false);
	const [status, setStatus] = useState("");
	const [unlimited, setUnlimited] = useState(true);
	const [limitGb, setLimitGb] = useState(10);
	const [driveSaving, setDriveSaving] = useState(false);
	const [driveStatus, setDriveStatus] = useState("");
	const [davEnabled, setDavEnabled] = useState(false);
	const [davSaving, setDavSaving] = useState(false);
	const [davStatus, setDavStatus] = useState("");
	const [sharedNoticeEnabled, setSharedNoticeEnabled] = useState(false);
	const [sharedNoticeText, setSharedNoticeText] = useState("");
	const [sharedLinkDays, setSharedLinkDays] = useState(30);
	const [sharedNoticeLocale, setSharedNoticeLocale] = useState("");
	const [sharedCardStyle, setSharedCardStyle] = useState<"card" | "links">("card");
	const [sharedSaving, setSharedSaving] = useState(false);
	const [sharedStatus, setSharedStatus] = useState("");

	useEffect(() => {
		let active = true;
		void loadGeneralSettings().then((settings) => {
			if (active) { setMaxMb(settings.outboundAttachmentMaxMb); setCeilingMb(settings.outboundAttachmentCeilingMb); setDirectMb(settings.outboundDirectAttachMb); setUnlimited(settings.driveStorageLimitGb === null); if (settings.driveStorageLimitGb !== null) setLimitGb(settings.driveStorageLimitGb); setDavEnabled(settings.davEnabled); setSharedNoticeEnabled(settings.sharedFilesNoticeEnabled); setSharedNoticeText(settings.sharedFilesNoticeText ?? ""); setSharedLinkDays(settings.sharedFilesLinkDays); setSharedNoticeLocale(settings.sharedFilesNoticeLocale ?? ""); setSharedCardStyle(settings.sharedFilesCardStyle); setLoaded(true); }
		}).catch((error) => { if (active) setStatus(error instanceof Error ? error.message : t("general.loadFailed")); });
		return () => { active = false; };
	}, [t]);

	async function save(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setSaving(true);
		setStatus("");
		try {
			const settings = await saveGeneralSettings({ outboundAttachmentMaxMb: maxMb, outboundDirectAttachMb: directMb });
			setMaxMb(settings.outboundAttachmentMaxMb);
			setDirectMb(settings.outboundDirectAttachMb);
			setStatus(t("general.saved"));
		} catch (error) {
			setStatus(error instanceof Error ? error.message : t("general.saveFailed"));
		} finally { setSaving(false); }
	}

	async function saveDrive(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setDriveSaving(true);
		setDriveStatus("");
		try {
			const settings = await saveGeneralSettings({ driveStorageLimitGb: unlimited ? null : limitGb });
			setUnlimited(settings.driveStorageLimitGb === null);
			if (settings.driveStorageLimitGb !== null) setLimitGb(settings.driveStorageLimitGb);
			setDriveStatus(t("general.driveSaved"));
		} catch (error) {
			setDriveStatus(error instanceof Error ? error.message : t("general.saveFailed"));
		} finally { setDriveSaving(false); }
	}

	async function saveDav(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setDavSaving(true);
		setDavStatus("");
		try {
			const settings = await saveGeneralSettings({ davEnabled });
			setDavEnabled(settings.davEnabled);
			setDavStatus(t("general.davSaved"));
		} catch (error) {
			setDavStatus(error instanceof Error ? error.message : t("general.saveFailed"));
		} finally { setDavSaving(false); }
	}

	async function saveShared(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setSharedSaving(true);
		setSharedStatus("");
		try {
			const settings = await saveGeneralSettings({
				sharedFilesNoticeEnabled: sharedNoticeEnabled,
				sharedFilesNoticeText: sharedNoticeText.trim() || null,
				sharedFilesLinkDays: sharedLinkDays,
				sharedFilesNoticeLocale: sharedNoticeLocale || null,
				sharedFilesCardStyle: sharedCardStyle,
			});
			setSharedLinkDays(settings.sharedFilesLinkDays);
			setSharedNoticeLocale(settings.sharedFilesNoticeLocale ?? "");
			setSharedStatus(t("general.saved"));
		} catch (error) {
			setSharedStatus(error instanceof Error ? error.message : t("general.saveFailed"));
		} finally { setSharedSaving(false); }
	}

	return <div className="space-y-6">
		<div><h1 className="text-2xl md:text-3xl font-medium text-neutral-900">{t("general.title")}</h1><p className="mt-2 text-sm text-neutral-500">{t("general.description")}</p></div>
		<Card className="rounded-3xl border-0 bg-white p-6">
			<CardHeader className="py-0"><CardTitle>{t("general.attachments")}</CardTitle></CardHeader>
			<CardContent className="pt-6"><form onSubmit={save} className="space-y-4">
				<div className="space-y-2"><Label htmlFor="attachment-limit">{t("general.maxAttachments")}</Label><Input id="attachment-limit" type="number" min="1" max={ceilingMb} step="1" value={maxMb} onChange={(event) => setMaxMb(Number(event.target.value))} disabled={!loaded || saving} className="max-w-40" required /><p className="text-sm text-neutral-500">{t("general.appliesToMax", { max: ceilingMb })}</p></div>
				<Field label={t("general.directAttach")} htmlFor="direct-attach-limit" hint={t("general.directAttachHint")}><Input id="direct-attach-limit" type="number" min="1" max="25" step="1" value={directMb} onChange={(event) => setDirectMb(Number(event.target.value))} disabled={!loaded || saving} className="max-w-40" required /></Field>
				<div className="space-y-2 rounded-xl bg-neutral-50 p-4 text-sm text-neutral-700"><p>{t("general.cloudflareLimit")}</p><p>{t("general.largeFiles")}</p><p>{t("general.largeFilesOthers")}</p></div>
				{status && <p role="status" className="text-sm text-neutral-700">{status}</p>}
				<Button type="submit" disabled={!loaded || saving || !Number.isInteger(maxMb) || maxMb < 1 || maxMb > ceilingMb || !Number.isInteger(directMb) || directMb < 1 || directMb > 25}>{saving ? t("common.saving") : t("general.save")}</Button>
			</form></CardContent>
		</Card>
		<Card className="rounded-3xl border-0 bg-white p-6">
			<CardHeader className="py-0"><CardTitle>{t("general.drive")}</CardTitle></CardHeader>
			<CardContent className="pt-6"><form onSubmit={saveDrive} className="space-y-4">
				<div className="flex items-center gap-3"><Switch id="drive-unlimited" checked={unlimited} onCheckedChange={setUnlimited} disabled={!loaded || driveSaving} /><Label htmlFor="drive-unlimited">{t("general.driveUnlimited")}</Label></div>
				{!unlimited && <div className="space-y-2"><Label htmlFor="drive-limit">{t("general.driveLimit")}</Label><Input id="drive-limit" type="number" min="0.01" max="1000000" step="any" value={limitGb} onChange={(event) => setLimitGb(Number(event.target.value))} disabled={!loaded || driveSaving} className="max-w-40" required /></div>}
				<p className="text-sm text-neutral-500">{t("general.driveHint")}</p>
				{driveStatus && <p role="status" className="text-sm text-neutral-700">{driveStatus}</p>}
				<Button type="submit" disabled={!loaded || driveSaving || (!unlimited && !(limitGb > 0))}>{driveSaving ? t("common.saving") : t("general.save")}</Button>
			</form></CardContent>
		</Card>
		<Card className="rounded-3xl border-0 bg-white p-6">
			<CardHeader className="py-0"><CardTitle>{t("general.sharedFiles")}</CardTitle></CardHeader>
			<CardContent className="pt-6"><form onSubmit={saveShared} className="space-y-4">
				<p className="text-sm text-neutral-500">{t("general.sharedFilesDescribe")}</p>
				<div className="flex items-center gap-3"><Switch id="shared-notice-enabled" checked={sharedNoticeEnabled} onCheckedChange={setSharedNoticeEnabled} disabled={!loaded || sharedSaving} /><Label htmlFor="shared-notice-enabled">{t("general.sharedFilesEnable")}</Label></div>
				<Field label={t("general.sharedFilesText")} htmlFor="shared-notice-text" hint={t("general.sharedFilesTextHint")}><Textarea id="shared-notice-text" rows={2} maxLength={SHARED_NOTICE_MAX_LENGTH} value={sharedNoticeText} onChange={(event) => setSharedNoticeText(event.target.value)} disabled={!loaded || sharedSaving || !sharedNoticeEnabled} placeholder={t("general.sharedFilesTextPlaceholder")} /></Field>
				<Field label={t("general.sharedFilesDays")} htmlFor="shared-link-days" hint={t("general.sharedFilesDaysHint")}><Input id="shared-link-days" type="number" min="1" max="365" step="1" value={sharedLinkDays} onChange={(event) => setSharedLinkDays(Number(event.target.value))} disabled={!loaded || sharedSaving} className="max-w-40" required /></Field>
				<Field label={t("general.sharedFilesLocale")} htmlFor="shared-notice-locale"><Select id="shared-notice-locale" containerClassName="flex w-full max-w-64" value={sharedNoticeLocale} onChange={(event) => setSharedNoticeLocale(event.target.value)} disabled={!loaded || sharedSaving}><option value="">{t("general.sharedFilesLocaleAuto")}</option>{Object.entries(locales).map(([code, entry]) => <option key={code} value={code}>{entry.label}</option>)}</Select></Field>
				<Field label={t("general.sharedFilesStyle")} htmlFor="shared-card-style"><Select id="shared-card-style" containerClassName="flex w-full max-w-64" value={sharedCardStyle} onChange={(event) => setSharedCardStyle(event.target.value === "links" ? "links" : "card")} disabled={!loaded || sharedSaving}><option value="card">{t("general.sharedFilesStyleCard")}</option><option value="links">{t("general.sharedFilesStyleLinks")}</option></Select></Field>
				{sharedStatus && <p role="status" className="text-sm text-neutral-700">{sharedStatus}</p>}
				<Button type="submit" disabled={!loaded || sharedSaving || !Number.isInteger(sharedLinkDays) || sharedLinkDays < 1 || sharedLinkDays > 365}>{sharedSaving ? t("common.saving") : t("general.save")}</Button>
			</form></CardContent>
		</Card>
		<Card className="rounded-3xl border-0 bg-white p-6">
			<CardHeader className="py-0"><CardTitle>{t("general.dav")}</CardTitle></CardHeader>
			<CardContent className="pt-6"><form onSubmit={saveDav} className="space-y-4">
				<div className="flex items-center gap-3"><Switch id="dav-enabled" checked={davEnabled} onCheckedChange={setDavEnabled} disabled={!loaded || davSaving} /><Label htmlFor="dav-enabled">{t("general.davEnabled")}</Label></div>
				<p className="text-sm text-neutral-500">{t("general.davHint")}</p>
				{davStatus && <p role="status" className="text-sm text-neutral-700">{davStatus}</p>}
				<Button type="submit" disabled={!loaded || davSaving}>{davSaving ? t("common.saving") : t("general.save")}</Button>
			</form></CardContent>
		</Card>
	</div>;
}
