"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, Input, Select } from "@mailflare/plugin-sdk/host/design-system";
import { CloseIcon, CopyIcon, HandIcon, MicIcon, MicOffIcon, SendIcon } from "./icons";
import type { ChatLine, Devices, Person } from "./use-call";

export type PanelName = "info" | "people" | "chat" | "settings";

const TITLES: Record<PanelName, string> = { info: "Call details", people: "People", chat: "In-call messages", settings: "Settings" };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
	return (
		<section className="space-y-2">
			<h3 className="text-sm font-medium text-fg">{title}</h3>
			{children}
		</section>
	);
}

function DeviceSelect({ label, devices, current, onChoose }: { label: string; devices: MediaDeviceInfo[]; current?: MediaDeviceInfo; onChoose: (device: MediaDeviceInfo) => void }) {
	return (
		<Section title={label}>
			<Select value={current?.deviceId ?? ""} onChange={(event) => { const device = devices.find((entry) => entry.deviceId === event.target.value); if (device) onChoose(device); }} placeholder="Default">
				{devices.map((device, index) => <option key={device.deviceId || index} value={device.deviceId}>{device.label || `${label} ${index + 1}`}</option>)}
			</Select>
		</Section>
	);
}

/** The panel on the right: call details, people, chat, and the microphone, speaker and camera to use. */
export function SidePanel({ panel, onClose, video, link, onDelete, people, chat, devices, onSend, onChooseDevice, onLoadDevices }: {
	panel: PanelName;
	onClose: () => void;
	video: boolean;
	link: string;
	/** Only for the owner of the room: deletes it for everyone. */
	onDelete?: () => Promise<void>;
	people: Person[];
	chat: ChatLine[];
	devices: Devices | null;
	onSend: (text: string) => void;
	onChooseDevice: (device: MediaDeviceInfo) => void;
	onLoadDevices: () => void;
}) {
	const [text, setText] = useState("");
	const [copied, setCopied] = useState(false);
	const [confirming, setConfirming] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const [deleteError, setDeleteError] = useState("");
	const end = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (panel === "settings") onLoadDevices();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [panel]);
	useEffect(() => {
		// A block body on purpose: an effect must return nothing or a cleanup function, never scrollIntoView's result.
		end.current?.scrollIntoView({ block: "end" });
	}, [chat.length, panel]);

	async function remove() {
		if (!onDelete) return;
		setDeleting(true);
		setDeleteError("");
		try {
			await onDelete();
		} catch (caught) {
			setDeleteError(caught instanceof Error ? caught.message : "The room could not be deleted.");
			setDeleting(false);
		}
	}

	function submit(event: FormEvent) {
		event.preventDefault();
		const value = text.trim();
		if (!value) return;
		onSend(value);
		setText("");
	}

	return (
		<aside className="flex h-full w-90 max-w-full shrink-0 flex-col rounded-2xl bg-surface text-fg shadow-xl max-md:absolute max-md:inset-x-2 max-md:bottom-2 max-md:top-2 max-md:z-10 max-md:w-auto">
			<header className="flex items-center justify-between px-5 py-4">
				<h2 className="text-lg font-medium">{TITLES[panel]}</h2>
				<button type="button" aria-label="Close" className="rounded-full p-2 text-fg hover:bg-surface-muted" onClick={onClose}><CloseIcon /></button>
			</header>
			<div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-5">
				{panel === "info" && (
					<>
						<Section title="Joining info">
							<p className="break-all text-sm text-fg-secondary">{link}</p>
							<Button variant="outline" size="sm" onClick={() => { void navigator.clipboard.writeText(link).catch(() => undefined); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
								<CopyIcon size={16} className="mr-2" />{copied ? "Copied" : "Copy joining info"}
							</Button>
						</Section>
						{onDelete && (
							<Section title="Delete room">
								<p className="text-sm text-fg-secondary">Ends the call for everyone and turns the link off. This cannot be undone.</p>
								{deleteError && <p role="alert" className="text-sm text-danger">{deleteError}</p>}
								{confirming ? (
									<div className="flex gap-2">
										<Button variant="destructive" size="sm" disabled={deleting} onClick={() => void remove()}>{deleting ? "Deleting…" : "Yes, delete"}</Button>
										<Button variant="outline" size="sm" disabled={deleting} onClick={() => setConfirming(false)}>Cancel</Button>
									</div>
								) : (
									<Button variant="outline" size="sm" onClick={() => setConfirming(true)}>Delete room</Button>
								)}
							</Section>
						)}
						<Section title="Type of call"><p className="text-sm text-fg-secondary">{video ? "Video call. Anyone with the link can turn their camera on." : "Voice call. Cameras are off."}</p></Section>
					</>
				)}
				{panel === "people" && (
					<ul className="space-y-1">
						{people.map((person) => (
							<li key={person.id} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-surface-subtle">
								<span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-medium text-on-fill">{person.name.slice(0, 1).toUpperCase()}</span>
								<span className="min-w-0 flex-1 truncate text-sm">{person.name}{person.self ? " (You)" : ""}</span>
								{person.raised && <HandIcon size={18} className="text-warning" />}
								{person.audioEnabled ? <MicIcon size={18} className="text-fg-muted" /> : <MicOffIcon size={18} className="text-fg-subtle" />}
							</li>
						))}
					</ul>
				)}
				{panel === "chat" && (
					<div className="space-y-3">
						{chat.length === 0 && <p className="text-sm text-fg-muted">Messages are only visible to people in the call while it lasts.</p>}
						{chat.map((line) => (
							<div key={line.id} className="space-y-0.5">
								<p className="text-xs text-fg-muted"><span className="font-medium text-fg">{line.mine ? "You" : line.name}</span> · {new Date(line.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>
								<p className="whitespace-pre-wrap break-words text-sm">{line.text}</p>
							</div>
						))}
						<div ref={end} />
					</div>
				)}
				{panel === "settings" && (
					<>
						{devices ? (
							<>
								<DeviceSelect label="Microphone" devices={devices.audio} current={devices.current.audio} onChoose={onChooseDevice} />
								{devices.speaker.length > 0 && <DeviceSelect label="Speaker" devices={devices.speaker} current={devices.current.speaker} onChoose={onChooseDevice} />}
								{video && <DeviceSelect label="Camera" devices={devices.video} current={devices.current.video} onChoose={onChooseDevice} />}
							</>
						) : (
							<p className="text-sm text-fg-muted">Looking for your devices…</p>
						)}
					</>
				)}
			</div>
			{panel === "chat" && (
				<form className="flex items-center gap-2 border-t border-line p-3" onSubmit={submit}>
					<Input value={text} maxLength={2000} placeholder="Send a message" aria-label="Message" onChange={(event) => setText(event.target.value)} />
					<button type="submit" aria-label="Send" disabled={!text.trim()} className="rounded-full p-2 text-accent hover:bg-surface-muted disabled:opacity-40"><SendIcon /></button>
				</form>
			)}
		</aside>
	);
}
