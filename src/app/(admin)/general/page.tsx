"use client";

import { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { useLanguage } from "@/components/language-provider";
import { Switch } from "@/components/ui/switch";
import { PageHeader, Section, SectionGroup, SettingRow } from "@/design-system";
import type { GeneralSettings } from "./types";
import { DEFAULT_SHARED_LINK_DAYS } from "@/lib/email/shared-file-notice";
import { UnitInput } from "./unit-input";
import { loadGeneralSettings, saveGeneralSettings } from "./utils";

/** Many mail servers refuse messages above this size, so a higher direct-attach limit gets a warning. */
const SAFE_DIRECT_ATTACH_MB = 20;

export default function GeneralSettingsPage() {
	const { t } = useLanguage();
	const [maxText, setMaxText] = useState("100");
	const [ceilingMb, setCeilingMb] = useState(100);
	const [directText, setDirectText] = useState("20");
	const [linkDaysText, setLinkDaysText] = useState(String(DEFAULT_SHARED_LINK_DAYS));
	const [neverExpire, setNeverExpire] = useState(false);
	const [unlimited, setUnlimited] = useState(true);
	const [limitText, setLimitText] = useState("10");
	const [davEnabled, setDavEnabled] = useState(false);
	const [davContactsEnabled, setDavContactsEnabled] = useState(false);
	const [sendAsEnabled, setSendAsEnabled] = useState(false);
	const [loaded, setLoaded] = useState(false);
	const savedKey = useRef("");
	const saveChain = useRef<Promise<void>>(Promise.resolve());
	const lastToast = useRef("");

	useEffect(() => {
		let active = true;
		void loadGeneralSettings().then((settings) => {
			if (!active) return;
			savedKey.current = JSON.stringify({
				outboundAttachmentMaxMb: settings.outboundAttachmentMaxMb,
				outboundDirectAttachMb: settings.outboundDirectAttachMb,
				sharedFilesLinkDays: settings.sharedFilesLinkDays,
				driveStorageLimitGb: settings.driveStorageLimitGb,
				davEnabled: settings.davEnabled,
				davContactsEnabled: settings.davContactsEnabled,
			});
			setMaxText(String(settings.outboundAttachmentMaxMb));
			setCeilingMb(settings.outboundAttachmentCeilingMb);
			setDirectText(String(settings.outboundDirectAttachMb));
			setNeverExpire(settings.sharedFilesLinkDays === 0);
			setLinkDaysText(String(settings.sharedFilesLinkDays || DEFAULT_SHARED_LINK_DAYS));
			setUnlimited(settings.driveStorageLimitGb === null);
			if (settings.driveStorageLimitGb !== null) setLimitText(String(settings.driveStorageLimitGb));
			setDavEnabled(settings.davEnabled);
			setDavContactsEnabled(settings.davContactsEnabled);
			setSendAsEnabled(settings.sendAs.enabled);
			setLoaded(true);
		}).catch((error) => { if (active) toast.error(error instanceof Error ? error.message : t("general.loadFailed")); });
		return () => { active = false; };
	}, [t]);

	// A switch saves as soon as it changes; a number box saves when it loses focus.
	const toNumber = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));
	const maxMb = toNumber(maxText);
	const directMb = toNumber(directText);
	const limitGb = toNumber(limitText);
	/** A box left empty becomes 0 when it loses focus, never while typing; returns the value to save. */
	function fillEmpty(text: string, setText: (value: string) => void) {
		if (text.trim() === "") setText("0");
		return text.trim() === "" ? 0 : Number(text);
	}
	const linkDays = neverExpire ? 0 : linkDaysText.trim() === "" ? Number.NaN : Number(linkDaysText);
	const current = {
		outboundAttachmentMaxMb: maxMb,
		outboundDirectAttachMb: directMb,
		sharedFilesLinkDays: linkDays,
		driveStorageLimitGb: unlimited ? null : limitGb,
		davEnabled,
		davContactsEnabled,
	};

	function persist(overrides: Partial<typeof current> = {}) {
		const next = { ...current, ...overrides };
		const valid = Number.isInteger(next.outboundAttachmentMaxMb) && next.outboundAttachmentMaxMb >= 1 && next.outboundAttachmentMaxMb <= ceilingMb
			&& Number.isInteger(next.outboundDirectAttachMb) && next.outboundDirectAttachMb >= 1 && next.outboundDirectAttachMb <= 25
			&& Number.isInteger(next.sharedFilesLinkDays) && next.sharedFilesLinkDays >= 0 && next.sharedFilesLinkDays <= 365
			&& (next.driveStorageLimitGb === null || next.driveStorageLimitGb > 0);
		const key = JSON.stringify(next);
		if (!loaded || !valid || key === savedKey.current) return;
		// `savedKey` is what the server will hold once every queued save lands, so flipping back at once still saves.
		const previous = savedKey.current;
		savedKey.current = key;
		// Saves run one after another so an older response can never overwrite a newer change.
		saveChain.current = saveChain.current.then(() => saveGeneralSettings(next)).then(() => {
			toast.dismiss(lastToast.current);
			lastToast.current = toast.success(t("general.saved"));
		}).catch((error) => {
			if (savedKey.current === key) savedKey.current = previous;
			toast.dismiss(lastToast.current);
			lastToast.current = toast.error(error instanceof Error ? error.message : t("general.saveFailed"));
		});
	}

	/** Send as saves on its own, apart from the numbers above, and puts the switch back when the server refuses. */
	function persistSendAs(changes: Pick<GeneralSettings, "sendAsEnabled">, undo: () => void) {
		saveChain.current = saveChain.current.then(() => saveGeneralSettings(changes)).then(() => {
			toast.dismiss(lastToast.current);
			lastToast.current = toast.success(t("general.saved"));
		}).catch((error) => {
			undo();
			toast.dismiss(lastToast.current);
			lastToast.current = toast.error(error instanceof Error ? error.message : t("general.saveFailed"));
		});
	}

	return <div className="space-y-8">
		<PageHeader title={t("general.title")} />
		<SectionGroup>
				<Section title={t("general.attachments")} description={t("general.attachmentsDescribe")}>
					<div className="divide-y divide-line-subtle">
						<SettingRow label={t("general.maxAttachments")} htmlFor="attachment-limit" description={t("general.appliesToMax")}><UnitInput id="attachment-limit" unit={t("general.unitMb")} min="1" max={ceilingMb} step="1" value={maxText} onChange={(event) => setMaxText(event.target.value)} onBlur={() => persist({ outboundAttachmentMaxMb: fillEmpty(maxText, setMaxText) })} disabled={!loaded} required /></SettingRow>
						<SettingRow label={t("general.directAttach")} htmlFor="direct-attach-limit" description={t("general.directAttachHint")}><UnitInput id="direct-attach-limit" unit={t("general.unitMb")} warning={directMb > SAFE_DIRECT_ATTACH_MB ? t("general.directAttachWarning") : undefined} min="1" max="25" step="1" value={directText} onChange={(event) => setDirectText(event.target.value)} onBlur={() => persist({ outboundDirectAttachMb: fillEmpty(directText, setDirectText) })} disabled={!loaded} required /></SettingRow>
						<SettingRow label={t("general.linksExpire")} htmlFor="shared-link-days" description={t("general.linksExpireHint")}>{neverExpire ? <Switch id="shared-link-days" checked={false} onCheckedChange={() => { setNeverExpire(false); setLinkDaysText(String(DEFAULT_SHARED_LINK_DAYS)); persist({ sharedFilesLinkDays: DEFAULT_SHARED_LINK_DAYS }); }} disabled={!loaded} /> : <UnitInput id="shared-link-days" unit={t("general.unitDays")} min="0" max="365" step="1" value={linkDaysText} onChange={(event) => setLinkDaysText(event.target.value)} onBlur={() => { const days = fillEmpty(linkDaysText, setLinkDaysText); if (days === 0) setNeverExpire(true); persist({ sharedFilesLinkDays: days }); }} disabled={!loaded} required />}</SettingRow>
					</div>
				</Section>
				<Section title={t("general.drive")} description={t("general.driveHint")}>
					<div className="divide-y divide-line-subtle">
						<SettingRow label={t("general.driveUnlimited")} htmlFor="drive-unlimited"><Switch id="drive-unlimited" checked={unlimited} onCheckedChange={(checked) => { setUnlimited(checked); persist({ driveStorageLimitGb: checked ? null : limitGb }); }} disabled={!loaded} /></SettingRow>
						{!unlimited && <SettingRow label={t("general.driveLimit")} htmlFor="drive-limit"><UnitInput id="drive-limit" unit={t("general.unitGb")} min="0.01" max="1000000" step="any" value={limitText} onChange={(event) => setLimitText(event.target.value)} onBlur={() => persist({ driveStorageLimitGb: fillEmpty(limitText, setLimitText) })} disabled={!loaded} required /></SettingRow>}
					</div>
				</Section>
				<Section title={t("general.sendAs")} description={t("general.sendAsHint")}>
					<div className="divide-y divide-line-subtle">
						<SettingRow label={t("general.sendAsEnabled")} htmlFor="send-as-enabled"><Switch id="send-as-enabled" checked={sendAsEnabled} onCheckedChange={(checked) => { setSendAsEnabled(checked); persistSendAs({ sendAsEnabled: checked }, () => setSendAsEnabled(!checked)); }} disabled={!loaded} /></SettingRow>
					</div>
				</Section>
				<Section title={t("general.dav")} description={t("general.davHint")}>
					<div className="divide-y divide-line-subtle">
						<SettingRow label={t("general.davEnabled")} htmlFor="dav-enabled"><Switch id="dav-enabled" checked={davEnabled} onCheckedChange={(checked) => { setDavEnabled(checked); persist({ davEnabled: checked }); }} disabled={!loaded} /></SettingRow>
						<SettingRow label={t("general.davContactsEnabled")} htmlFor="dav-contacts-enabled"><Switch id="dav-contacts-enabled" checked={davContactsEnabled} onCheckedChange={(checked) => { setDavContactsEnabled(checked); persist({ davContactsEnabled: checked }); }} disabled={!loaded} /></SettingRow>
					</div>
				</Section>
		</SectionGroup>
	</div>;
}
