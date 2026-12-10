"use client";

import { useEffect, useState } from "react";
import { Checkbox } from "@/design-system";
import { useLanguage } from "@/components/language-provider";
import { authFetch } from "@/lib/auth/client";

/** Whether the event editor may offer a video call: Video Calls is on and an administrator chose a provider. */
export function useVideoCallsReady(): boolean {
	const [ready, setReady] = useState(false);
	useEffect(() => {
		let active = true;
		// A 404 means the app is off or not in this build: no option, no error.
		authFetch("/api/video-calls/status")
			.then((response) => (response.ok ? (response.json() as Promise<{ ready: boolean }>) : { ready: false }))
			.then((body) => {
				if (active) setReady(body.ready === true);
			})
			.catch(() => undefined);
		return () => {
			active = false;
		};
	}, []);
	return ready;
}

export function VideoCallToggle({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
	const { t } = useLanguage();
	return (
		<label className="flex items-center gap-3 px-1 text-sm text-neutral-700">
			<Checkbox checked={checked} onChange={(event) => onChange(event.target.checked)} />
			{t("calendar.addVideoCall")}
		</label>
	);
}

/** A new request id for one attempt to save an event; kept across retries of that same save. */
export function newVideoRequestId(): string {
	return crypto.randomUUID().replace(/-/g, "");
}
