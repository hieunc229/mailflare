"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type RealtimeKitClient from "@cloudflare/realtimekit";

export type Client = RealtimeKitClient;

/** One tile's worth of what the screen shows about a person. */
export type Person = {
	id: string;
	name: string;
	self: boolean;
	audioEnabled: boolean;
	videoEnabled: boolean;
	screenShareEnabled: boolean;
	raised: boolean;
	speaking: boolean;
	/** The SDK's own object, for the video elements. */
	source: PersonSource;
};

export type PersonSource = {
	registerVideoElement: (element: HTMLVideoElement) => void;
	deregisterVideoElement: (element?: HTMLVideoElement) => void;
	registerScreenshareVideoElement: (element: HTMLVideoElement) => void;
	deregisterScreenshareVideoElement: (element: HTMLVideoElement) => void;
};

export type ChatLine = { id: string; name: string; text: string; time: number; mine: boolean };

export type Devices = { audio: MediaDeviceInfo[]; video: MediaDeviceInfo[]; speaker: MediaDeviceInfo[]; current: { audio?: MediaDeviceInfo; video?: MediaDeviceInfo; speaker?: MediaDeviceInfo } };

type Listener = (...args: unknown[]) => void;
type Emitter = { on: (event: string, listener: Listener) => unknown; off: (event: string, listener: Listener) => unknown };

/** The custom message a raised hand travels in. */
export const HAND_MESSAGE = "mailflare-hand";

const message = (error: unknown) => (error instanceof Error && error.message ? error.message : "That did not work");

/**
 * Everything the call screen reads from a RealtimeKit client, kept in step by the client's own events: who is in the
 * call, whose microphone and camera are on, the chat, raised hands and who is speaking. The actions it returns are
 * the ones the controls call. Browser refusals (no camera, permission denied) come back as `error`, not as exceptions.
 */
export function useCall(client: Client | null) {
	const [, setVersion] = useState(0);
	const [raised, setRaised] = useState<ReadonlySet<string>>(new Set());
	const [speakerId, setSpeakerId] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [devices, setDevices] = useState<Devices | null>(null);
	const speakerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const bump = useCallback(() => setVersion((value) => value + 1), []);

	useEffect(() => {
		if (!client) return;
		const joined = client.participants.joined as unknown as Emitter;
		const subscriptions: [Emitter, string, Listener][] = [
			...["participantJoined", "participantLeft", "participantsUpdate", "videoUpdate", "audioUpdate", "screenShareUpdate", "participantsCleared"].map((event) => [joined, event, bump] as [Emitter, string, Listener]),
			...["audioUpdate", "videoUpdate", "screenShareUpdate", "deviceUpdate", "deviceListUpdate"].map((event) => [client.self as unknown as Emitter, event, bump] as [Emitter, string, Listener]),
			[client.chat as unknown as Emitter, "chatUpdate", bump],
		];
		const onSpeaker: Listener = (payload) => {
			const { peerId } = payload as { peerId: string };
			setSpeakerId(peerId);
			// Silence for a moment clears the highlight.
			if (speakerTimer.current) clearTimeout(speakerTimer.current);
			speakerTimer.current = setTimeout(() => setSpeakerId(null), 2500);
		};
		const onBroadcast: Listener = (payload) => {
			const { type, payload: data, peerId } = payload as { type: string; payload: { raised?: boolean }; peerId: string };
			if (type !== HAND_MESSAGE) return;
			setRaised((current) => {
				const next = new Set(current);
				if (data?.raised) next.add(peerId);
				else next.delete(peerId);
				return next;
			});
		};
		const everyone = client.participants as unknown as Emitter;
		for (const [emitter, event, listener] of subscriptions) emitter.on(event, listener);
		everyone.on("activeSpeaker", onSpeaker);
		everyone.on("broadcastedMessage", onBroadcast);
		bump();
		return () => {
			for (const [emitter, event, listener] of subscriptions) emitter.off(event, listener);
			everyone.off("activeSpeaker", onSpeaker);
			everyone.off("broadcastedMessage", onBroadcast);
			if (speakerTimer.current) clearTimeout(speakerTimer.current);
		};
	}, [client, bump]);

	// A person who left no longer has a raised hand.
	const others = client ? Array.from(client.participants.joined.values()) : [];
	useEffect(() => {
		const present = new Set(others.map((person) => person.id));
		setRaised((current) => {
			const next = new Set([...current].filter((id) => present.has(id) || id === client?.self.id));
			return next.size === current.size ? current : next;
		});
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [others.map((person) => person.id).join(",")]);

	const people: Person[] = client
		? [
				{ id: client.self.id, name: client.self.name || "You", self: true, audioEnabled: client.self.audioEnabled, videoEnabled: client.self.videoEnabled, screenShareEnabled: client.self.screenShareEnabled, raised: raised.has(client.self.id), speaking: speakerId === client.self.id, source: client.self as unknown as PersonSource },
				...others.map((person) => ({ id: person.id, name: person.name || "Guest", self: false, audioEnabled: person.audioEnabled, videoEnabled: person.videoEnabled, screenShareEnabled: person.screenShareEnabled, raised: raised.has(person.id), speaking: speakerId === person.id, source: person as unknown as PersonSource })),
			]
		: [];

	const run = useCallback(async (action: () => Promise<unknown>) => {
		setError(null);
		try {
			await action();
		} catch (caught) {
			setError(message(caught));
		}
		bump();
	}, [bump]);

	const chat: ChatLine[] = client
		? client.chat.messages.flatMap((entry) => ((entry.type as string) === "text" ? [{ id: entry.id, name: entry.displayName, text: (entry as { message: string }).message, time: entry.time instanceof Date ? entry.time.getTime() : Date.now(), mine: entry.userId === client.self.userId }] : []))
		: [];

	const actions = useMemo(
		() => ({
			toggleMic: () => run(() => (client?.self.audioEnabled ? client.self.disableAudio() : (client?.self.enableAudio() ?? Promise.resolve()))),
			toggleCamera: () => run(() => (client?.self.videoEnabled ? client.self.disableVideo() : (client?.self.enableVideo() ?? Promise.resolve()))),
			toggleShare: () => run(() => (client?.self.screenShareEnabled ? client.self.disableScreenShare() : (client?.self.enableScreenShare() ?? Promise.resolve()))),
			toggleHand: () =>
				run(async () => {
					if (!client) return;
					const next = !raised.has(client.self.id);
					await client.participants.broadcastMessage(HAND_MESSAGE, { raised: next });
					setRaised((current) => {
						const copy = new Set(current);
						if (next) copy.add(client.self.id);
						else copy.delete(client.self.id);
						return copy;
					});
				}),
			sendChat: (text: string) => run(() => client?.chat.sendTextMessage(text) ?? Promise.resolve()),
			setName: (name: string) => client?.self.setName(name),
			join: () => run(async () => { await client?.join(); void client?.self.playAudio?.(); }),
			leave: () => run(async () => { await client?.leave(); }),
			loadDevices: () =>
				run(async () => {
					if (!client) return;
					const [audio, video, speaker] = await Promise.all([client.self.getAudioDevices(), client.self.getVideoDevices(), client.self.getSpeakerDevices().catch(() => [] as MediaDeviceInfo[])]);
					setDevices({ audio, video, speaker, current: client.self.getCurrentDevices() });
				}),
			chooseDevice: (device: MediaDeviceInfo) =>
				run(async () => {
					await client?.self.setDevice(device);
					if (client) setDevices((current) => (current ? { ...current, current: client.self.getCurrentDevices() } : current));
				}),
		}),
		[client, raised, run],
	);

	return { people, chat, devices, error, clearError: () => setError(null), ...actions };
}
