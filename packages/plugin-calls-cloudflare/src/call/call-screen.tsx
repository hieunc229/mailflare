"use client";

import { useEffect, useState } from "react";
import { Alert } from "@mailflare/plugin-sdk/host/design-system";
import { Brand } from "./brand";
import { ControlBar } from "./control-bar";
import { SidePanel, type PanelName } from "./side-panel";
import { Stage } from "./stage";
import type { useCall } from "./use-call";

/** Whether this tab is the one in front. Messages that come in while it is not stay unread. */
function useTabVisible(): boolean {
	const [visible, setVisible] = useState(true);
	useEffect(() => {
		const update = () => setVisible(document.visibilityState === "visible");
		update();
		document.addEventListener("visibilitychange", update);
		return () => document.removeEventListener("visibilitychange", update);
	}, []);
	return visible;
}

/** The call itself: tiles on the left that fill the space, a panel on the right when one is open, the bar underneath. */
export function CallScreen({ call, video, link, onLeave, onDelete }: { call: ReturnType<typeof useCall>; video: boolean; link: string; onLeave: () => void; onDelete?: () => Promise<void> }) {
	const [panel, setPanel] = useState<PanelName | null>(null);
	const me = call.people.find((person) => person.self);
	const visible = useTabVisible();
	const [seen, setSeen] = useState(0);
	// Messages are read while the chat is open in the tab in front; the ones from other people after that are unread.
	const reading = panel === "chat" && visible;
	useEffect(() => {
		if (reading) setSeen(call.chat.length);
	}, [reading, call.chat.length]);
	const unread = reading ? 0 : call.chat.slice(seen).filter((line) => !line.mine).length;

	// The tab title tells about new messages while the call is in the background, and goes back once they are read.
	useEffect(() => {
		if (unread === 0) return;
		const original = document.title;
		document.title = `(${unread}) New message · ${original}`;
		return () => {
			document.title = original;
		};
	}, [unread]);

	const togglePanel = (next: PanelName) => setPanel((current) => (current === next ? null : next));

	return (
		<div className="relative flex h-dvh flex-col bg-canvas">
			<header className="flex shrink-0 items-center px-4 pt-3"><Brand /></header>
			{call.error && <Alert tone="danger" role="alert" className="mx-4 mt-2" onClick={call.clearError}>{call.error}</Alert>}
			<div className="relative flex min-h-0 flex-1 gap-2 p-2">
				<Stage people={call.people} />
				{panel && (
					<SidePanel panel={panel} onClose={() => setPanel(null)} video={video} link={link} onDelete={onDelete} people={call.people} chat={call.chat} devices={call.devices} onSend={(text) => void call.sendChat(text)} onChooseDevice={(device) => void call.chooseDevice(device)} onLoadDevices={() => void call.loadDevices()} />
				)}
			</div>
			<ControlBar
				video={video}
				micOn={!!me?.audioEnabled}
				cameraOn={!!me?.videoEnabled}
				sharing={!!me?.screenShareEnabled}
				handUp={!!me?.raised}
				panel={panel}
				peopleCount={call.people.length}
				unread={unread}
				onMic={() => void call.toggleMic()}
				onCamera={() => void call.toggleCamera()}
				onShare={() => void call.toggleShare()}
				onHand={() => void call.toggleHand()}
				onLeave={onLeave}
				onPanel={togglePanel}
			/>
		</div>
	);
}
