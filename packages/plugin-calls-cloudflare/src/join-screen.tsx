"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Panel, translate, useLanguage } from "@mailflare/plugin-sdk/ui";
import { Spinner } from "@mailflare/plugin-sdk/host/design-system";
import { Brand } from "./call/brand";
import { CallScreen } from "./call/call-screen";
import { Prejoin } from "./call/prejoin";
import { useCall, type Client } from "./call/use-call";
import { isMeetingId } from "./config";
import strings from "./strings.json";

type Phase = "loading" | "prejoin" | "joining" | "call" | "left" | "deleting" | "error";

/** The meeting id is the last part of the address: /calls/<id>?m=…&s=… */
function meetingIdFromAddress(): string | null {
	const last = window.location.pathname.split("/").filter(Boolean).pop();
	return isMeetingId(last) ? last.toLowerCase() : null;
}

/**
 * The page a guest opens from an invitation. It gets a pass from this installation (never from the browser to
 * Cloudflare directly, so the API token stays on the server), shows the "ready to join" screen, then the call.
 * Whether the call has video comes from the signed address, and the server confirms it in its answer.
 */
export default function JoinScreen() {
	const { locale } = useLanguage();
	const text = useCallback((key: string) => translate(strings, locale, key), [locale]);
	const [phase, setPhase] = useState<Phase>("loading");
	const [client, setClient] = useState<Client | null>(null);
	const [video, setVideo] = useState(false);
	const [name, setName] = useState("");
	const [failure, setFailure] = useState("");
	// Set when the visitor is signed in to this installation: their account name is used, and leaving goes back to Calls.
	const [signedIn, setSignedIn] = useState(false);
	// The row of this room in the signed-in visitor's own calls, so only its owner is offered "Delete room".
	const [ownedRoom, setOwnedRoom] = useState<string | null>(null);
	const started = useRef(false);
	const current = useRef<Client | null>(null);
	const call = useCall(client);
	const me = call.people.find((person) => person.self);

	useEffect(() => {
		// A guest has no account and the answer is 401; a signed-in visitor joins under their account name.
		const meetingId = meetingIdFromAddress();
		void (async () => {
			try {
				const response = await fetch("/api/auth/me", { cache: "no-store" });
				if (!response.ok) return;
				const body = (await response.json()) as { user?: { name?: string | null; email?: string | null } };
				const account = body.user?.name?.trim() || body.user?.email?.split("@")[0] || "";
				setSignedIn(true);
				if (account) setName((typed) => typed || account.slice(0, 60));
				const rooms = await fetch("/api/calls/meetings", { cache: "no-store" });
				if (!rooms.ok || !meetingId) return;
				const list = ((await rooms.json()) as { meetings?: { id: string; joinUrl: string }[] }).meetings ?? [];
				setOwnedRoom(list.find((room) => room.joinUrl.toLowerCase().includes(`/calls/${meetingId}`))?.id ?? null);
			} catch {
				// Not signed in, or offline: stay a guest.
			}
		})();
	}, []);

	useEffect(() => {
		// The pass is asked for once, even when the page renders twice in development.
		if (started.current) return;
		started.current = true;
		const meetingId = meetingIdFromAddress();
		if (!meetingId) {
			setFailure(text("join.invalid"));
			setPhase("error");
			return;
		}
		const params = new URLSearchParams(window.location.search);
		void (async () => {
			try {
				const response = await fetch("/api/plugins/calls-cloudflare/join", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ meetingId, name: "Guest", mode: params.get("m"), signature: params.get("s") }) });
				const body = (await response.json().catch(() => null)) as { authToken?: string; video?: boolean; error?: string } | null;
				if (!response.ok || !body?.authToken) throw new Error(body?.error ?? text("join.failed"));
				// Loaded only now: the call client is large and only a guest who joins needs it.
				const { default: RealtimeKit } = await import("@cloudflare/realtimekit");
				const created = await RealtimeKit.init({ authToken: body.authToken, defaults: { audio: false, video: false },
					// Without this the client plays nobody: other people's microphones arrive but make no sound.
					modules: { experimentalAudioPlayback: true } });
				current.current = created;
				setVideo(body.video === true);
				setClient(created);
				setPhase("prejoin");
			} catch (caught) {
				setFailure(caught instanceof Error ? caught.message : text("join.failed"));
				setPhase("error");
			}
		})();
	}, [text]);

	// Leaves the call when the page goes away, so the guest does not stay in the room as a ghost.
	// Closing the tab or reloading does not unmount anything, so `pagehide` is needed for those.
	useEffect(() => {
		const leaveRoom = () => {
			if (current.current?.self.roomJoined) void current.current.leave().catch(() => undefined);
		};
		// A page brought back by the Back button has already left, so it starts over.
		const restart = (event: PageTransitionEvent) => {
			if (event.persisted) window.location.reload();
		};
		window.addEventListener("pagehide", leaveRoom);
		window.addEventListener("pageshow", restart);
		return () => {
			window.removeEventListener("pagehide", leaveRoom);
			window.removeEventListener("pageshow", restart);
			leaveRoom();
		};
	}, []);

	async function join() {
		setPhase("joining");
		call.setName(name.trim() || "Guest");
		await call.join();
		setPhase(client?.self.roomJoined ? "call" : "prejoin");
	}

	async function leave() {
		// The owner of a room who is also its last person takes the room away with them, after saying so.
		const last = call.people.filter((person) => !person.self).length === 0;
		if (ownedRoom && last) {
			setPhase("deleting");
			await call.leave().catch(() => undefined);
			try {
				// Long enough to read the message, then the room is deleted.
				await Promise.all([removeRoom(), new Promise((resolve) => setTimeout(resolve, 2000))]);
				window.location.assign("/calls");
			} catch (caught) {
				setFailure(caught instanceof Error ? caught.message : text("join.deleteFailed"));
				setPhase("error");
			}
			return;
		}
		await call.leave();
		// An account goes back to its calls; a guest has nowhere to go but the "you left" screen.
		if (signedIn) window.location.assign("/calls");
		else setPhase("left");
	}

	/** Asks the server to delete the owner's room. */
	async function removeRoom() {
		if (!ownedRoom) return;
		const response = await fetch(`/api/calls/meetings?id=${encodeURIComponent(ownedRoom)}`, { method: "DELETE" });
		if (!response.ok) {
			const body = (await response.json().catch(() => null)) as { error?: string } | null;
			throw new Error(body?.error ?? text("join.deleteFailed"));
		}
	}

	/** Deletes the room for everyone (its owner only), then leaves for the calls page. */
	async function deleteRoom() {
		await removeRoom();
		await call.leave().catch(() => undefined);
		window.location.assign("/calls");
	}

	if (phase === "call" && client) return <CallScreen call={call} video={video} link={window.location.href} onLeave={() => void leave()} onDelete={ownedRoom ? deleteRoom : undefined} />;
	if (phase === "loading" || phase === "joining" || phase === "deleting") {
		return (
			<main className="relative flex min-h-dvh flex-col items-center justify-center gap-3 bg-surface p-4 text-center text-fg-muted" role="status" aria-live="polite">
				<div className="absolute left-4 top-3"><Brand /></div>
				<Spinner />
				<p>{phase === "deleting" ? text("join.lastOut") : text("join.joining")}</p>
			</main>
		);
	}
	if (phase === "prejoin" && client) {
		return <Prejoin client={client} video={video} name={name} onName={setName} micOn={!!me?.audioEnabled} cameraOn={!!me?.videoEnabled} onMic={() => void call.toggleMic()} onCamera={() => void call.toggleCamera()} onJoin={() => void join()} busy={false} error={call.error} />;
	}

	return (
		<main className="relative flex min-h-dvh items-center justify-center bg-surface p-4">
			<div className="absolute left-4 top-3"><Brand /></div>
			<Panel className="w-full max-w-sm space-y-4">
				{phase === "error" && <Alert tone="danger" role="alert">{failure}</Alert>}
				{phase === "left" && (
					<>
						<h1 className="text-lg font-semibold text-fg">{text("join.left")}</h1>
						<Button className="w-full" onClick={() => window.location.reload()}>{text("join.rejoin")}</Button>
					</>
				)}
			</Panel>
		</main>
	);
}
