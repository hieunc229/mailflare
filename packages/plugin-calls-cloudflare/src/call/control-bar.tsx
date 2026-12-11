"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@mailflare/plugin-sdk/host/design-system";
import { CameraIcon, CameraOffIcon, ChatIcon, HandIcon, InfoIcon, LeaveIcon, MicIcon, MicOffIcon, MoreIcon, PeopleIcon, PresentIcon, SettingsIcon } from "./icons";
import type { PanelName } from "./side-panel";

function Round({ label, on = true, danger = false, active = false, onClick, children, badge }: { label: string; on?: boolean; danger?: boolean; active?: boolean; onClick: () => void; children: ReactNode; badge?: number }) {
	const tone = danger ? "bg-danger text-on-fill hover:bg-danger-strong" : !on ? "bg-danger text-on-fill hover:bg-danger-strong" : active ? "bg-accent-selected text-accent-strong" : "bg-surface-muted text-fg hover:bg-surface-strong";
	return (
		<button type="button" aria-label={label} title={label} aria-pressed={danger ? undefined : active || !on} onClick={onClick} className={`relative flex size-11 items-center md:size-12 justify-center rounded-full transition-colors ${tone}`}>
			{children}
			{badge ? <span className="absolute -right-1 -top-1 flex min-w-5 items-center justify-center rounded-full bg-accent px-1 text-xs text-on-fill">{badge}</span> : null}
		</button>
	);
}

/** One row of the "more" popup (phones only): an icon, its name, and a tick when its panel is the open one. */
function MoreRow({ label, active = false, badge, onClick, children }: { label: string; active?: boolean; badge?: number; onClick: () => void; children: ReactNode }) {
	return (
		<button type="button" onClick={onClick} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm text-fg hover:bg-surface-muted ${active ? "bg-accent-selected" : ""}`}>
			<span className="flex size-6 items-center justify-center">{children}</span>
			<span className="flex-1">{label}</span>
			{badge ? <span className="text-fg-muted">{badge}</span> : null}
		</button>
	);
}

function Clock() {
	const [now, setNow] = useState(() => new Date());
	useEffect(() => {
		const timer = setInterval(() => setNow(new Date()), 15_000);
		return () => clearInterval(timer);
	}, []);
	return <span>{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>;
}

/** The bar along the bottom, like a meeting app's: your devices in the middle, the side panels on the right. */
export function ControlBar({ video, micOn, cameraOn, sharing, handUp, panel, peopleCount, unread, onMic, onCamera, onShare, onHand, onLeave, onPanel }: {
	video: boolean;
	micOn: boolean;
	cameraOn: boolean;
	sharing: boolean;
	handUp: boolean;
	panel: PanelName | null;
	peopleCount: number;
	/** Chat messages from other people that were not read yet. */
	unread: number;
	onMic: () => void;
	onCamera: () => void;
	onShare: () => void;
	onHand: () => void;
	onLeave: () => void;
	onPanel: (panel: PanelName) => void;
}) {
	const [more, setMore] = useState(false);
	const choose = (action: () => void) => () => { setMore(false); action(); };
	return (
		<footer className="flex min-h-20 shrink-0 items-center justify-center gap-x-6 px-4 py-2 text-fg md:justify-between">
			<div className="hidden w-48 truncate text-sm md:block"><Clock /> <span className="mx-1 text-fg-muted">|</span> {video ? "Video call" : "Call"}</div>
			<div className="flex items-center justify-center gap-2 md:flex-1 md:gap-3">
				<Round label={micOn ? "Turn off microphone" : "Turn on microphone"} on={micOn} onClick={onMic}>{micOn ? <MicIcon /> : <MicOffIcon />}</Round>
				{video && <Round label={cameraOn ? "Turn off camera" : "Turn on camera"} on={cameraOn} onClick={onCamera}>{cameraOn ? <CameraIcon /> : <CameraOffIcon />}</Round>}
				<span className="hidden md:block"><Round label={handUp ? "Lower hand" : "Raise hand"} active={handUp} onClick={onHand}><HandIcon /></Round></span>
				{video && <span className="hidden md:block"><Round label={sharing ? "Stop presenting" : "Present now"} active={sharing} onClick={onShare}><PresentIcon /></Round></span>}
				<button type="button" aria-label="Leave call" title="Leave call" onClick={onLeave} className="flex h-11 w-16 items-center justify-center rounded-full bg-danger text-on-fill hover:bg-danger-strong md:h-12"><LeaveIcon /></button>
				<span className="md:hidden"><Round label={unread ? `More, ${unread} unread` : "More"} active={more || !!panel || handUp} badge={unread} onClick={() => setMore(true)}><MoreIcon /></Round></span>
			</div>
			<div className="hidden shrink-0 items-center justify-end gap-1 md:flex md:w-48">
				<Round label="Call details" active={panel === "info"} onClick={() => onPanel("info")}><InfoIcon /></Round>
				<Round label="People" active={panel === "people"} badge={peopleCount} onClick={() => onPanel("people")}><PeopleIcon /></Round>
				<Round label={unread ? `Chat, ${unread} unread` : "Chat"} active={panel === "chat"} badge={unread} onClick={() => onPanel("chat")}><ChatIcon /></Round>
				<Round label="Settings" active={panel === "settings"} onClick={() => onPanel("settings")}><SettingsIcon /></Round>
			</div>
			<Dialog open={more} onOpenChange={setMore}>
				<DialogContent className="bg-surface p-3 text-fg" showCloseButton={false}>
					<DialogHeader className="mb-2 px-3 pt-2"><DialogTitle>More</DialogTitle></DialogHeader>
					<MoreRow label={handUp ? "Lower hand" : "Raise hand"} active={handUp} onClick={choose(onHand)}><HandIcon size={20} /></MoreRow>
					{video && <MoreRow label={sharing ? "Stop presenting" : "Present now"} active={sharing} onClick={choose(onShare)}><PresentIcon size={20} /></MoreRow>}
					<MoreRow label="Call details" active={panel === "info"} onClick={choose(() => onPanel("info"))}><InfoIcon size={20} /></MoreRow>
					<MoreRow label="People" active={panel === "people"} badge={peopleCount} onClick={choose(() => onPanel("people"))}><PeopleIcon size={20} /></MoreRow>
					<MoreRow label="Chat" active={panel === "chat"} badge={unread} onClick={choose(() => onPanel("chat"))}><ChatIcon size={20} /></MoreRow>
					<MoreRow label="Settings" active={panel === "settings"} onClick={choose(() => onPanel("settings"))}><SettingsIcon size={20} /></MoreRow>
				</DialogContent>
			</Dialog>
		</footer>
	);
}
