"use client";

import { useEffect, useRef } from "react";
import { Alert, Button, Field, Input } from "@mailflare/plugin-sdk/host/design-system";
import { Brand } from "./brand";
import { CameraIcon, CameraOffIcon, MicIcon, MicOffIcon } from "./icons";
import type { Client } from "./use-call";

/** Before joining: see yourself, choose microphone and camera on or off, give a name. Nothing is shared until Join. */
export function Prejoin({ client, video, name, onName, micOn, cameraOn, onMic, onCamera, onJoin, busy, error }: {
	client: Client;
	video: boolean;
	name: string;
	onName: (name: string) => void;
	micOn: boolean;
	cameraOn: boolean;
	onMic: () => void;
	onCamera: () => void;
	onJoin: () => void;
	busy: boolean;
	error: string | null;
}) {
	const preview = useRef<HTMLVideoElement>(null);

	useEffect(() => {
		const element = preview.current;
		if (!element || !cameraOn) return;
		client.self.registerVideoElement(element, true);
		return () => client.self.deregisterVideoElement(element, true);
	}, [client, cameraOn]);

	const toggle = "flex size-12 items-center justify-center rounded-full transition-colors";
	return (
		<main className="relative flex min-h-dvh items-center justify-center bg-surface p-4">
			<div className="absolute left-4 top-3"><Brand /></div>
			<div className="grid w-full max-w-4xl items-center gap-8 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
				<div className="relative aspect-video overflow-hidden rounded-xl bg-surface-strong">
					{video && cameraOn ? <video ref={preview} autoPlay playsInline muted className="h-full w-full -scale-x-100 object-cover" /> : <div className="flex h-full items-center justify-center text-fg-secondary">{video ? "Camera is off" : "Voice call"}</div>}
					<div className="absolute inset-x-0 bottom-4 flex justify-center gap-3">
						<button type="button" aria-label={micOn ? "Turn off microphone" : "Turn on microphone"} onClick={onMic} className={`${toggle} ${micOn ? "bg-surface text-fg hover:bg-surface-muted" : "bg-danger text-on-fill hover:bg-danger-strong"}`}>{micOn ? <MicIcon /> : <MicOffIcon />}</button>
						{video && <button type="button" aria-label={cameraOn ? "Turn off camera" : "Turn on camera"} onClick={onCamera} className={`${toggle} ${cameraOn ? "bg-surface text-fg hover:bg-surface-muted" : "bg-danger text-on-fill hover:bg-danger-strong"}`}>{cameraOn ? <CameraIcon /> : <CameraOffIcon />}</button>}
					</div>
				</div>
				<div className="space-y-4">
					<h1 className="text-2xl font-medium text-fg">Ready to join?</h1>
					{error && <Alert tone="danger" role="alert">{error}</Alert>}
					<Field label="Your name" htmlFor="guest-name" hint={video ? "Your browser will ask to use your camera and microphone." : "Your browser will ask to use your microphone."}>
						<Input id="guest-name" value={name} maxLength={60} autoComplete="name" placeholder="How should others see you?" onChange={(event) => onName(event.target.value)} />
					</Field>
					<Button className="w-full" disabled={busy} onClick={onJoin}>{busy ? "Joining…" : "Join now"}</Button>
				</div>
			</div>
		</main>
	);
}
