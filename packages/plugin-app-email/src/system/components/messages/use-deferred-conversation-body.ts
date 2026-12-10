import { useEffect, useMemo, useState } from "react";
import type { ThreadMessage } from "@mailflare/plugin-sdk/host/hooks/types";
import type { CachedMessageDetail } from "@mailflare/plugin-sdk/host/lib/messages/detail-cache-types";
import { fetchDeferredMessageBody } from "@mailflare/plugin-sdk/host/lib/messages/detail-cache";

export function useDeferredConversationBody(message: ThreadMessage, expanded: boolean) {
	const [loaded, setLoaded] = useState<{ id: string; body: CachedMessageDetail["body"] }>();
	const [attempt, setAttempt] = useState(0);
	const current = loaded?.id === message.id ? loaded : undefined;
	useEffect(() => {
		if (!expanded || !message.bodyDeferred || current) return;
		let active = true;
		void fetchDeferredMessageBody(message.id).then(
			(body) => { if (active) setLoaded({ id: message.id, body }); },
			() => { if (active) setLoaded({ id: message.id, body: null }); },
		);
		return () => { active = false; };
	}, [attempt, current, expanded, message.bodyDeferred, message.id]);

	const inline = useMemo(() => ({ textBody: message.textBody, htmlBody: message.htmlBody }), [message.htmlBody, message.textBody]);
	return {
		value: message.bodyDeferred ? current?.body : inline,
		failed: message.bodyDeferred && current?.body === null,
		retry: () => { setLoaded(undefined); setAttempt((value) => value + 1); },
	};
}
