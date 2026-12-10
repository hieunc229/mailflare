"use client";

import { useEffect, useState } from "react";
import { authFetch } from "@mailflare/plugin-sdk/host/lib/auth/client";
import { invalidateFolderCache } from "@mailflare/plugin-sdk/host/lib/folders/client";
import type { LabelChip } from "@mailflare/plugin-sdk/host/lib/labels/types";

async function readError(response: Response, fallback: string) {
	const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
	return typeof body?.error === "string" ? body.error : fallback;
}

/** Puts a label on the conversation of `messageId` or takes it off. The mail stays where it is. */
export async function setConversationLabel(messageId: string, labelId: string, applied: boolean): Promise<LabelChip[]> {
	const response = await authFetch(`/api/messages/${encodeURIComponent(messageId)}/labels`, {
		method: "PUT",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ labelId, applied }),
	});
	if (!response.ok) throw new Error(await readError(response, "Unable to change the label"));
	const { labels } = (await response.json()) as { labels: LabelChip[] };
	window.dispatchEvent(new Event("mailflare:messages-changed"));
	return labels;
}

export async function getConversationLabels(messageId: string): Promise<LabelChip[]> {
	const response = await authFetch(`/api/messages/${encodeURIComponent(messageId)}/labels`, { cache: "no-store" });
	if (!response.ok) return [];
	const { labels } = (await response.json()) as { labels?: LabelChip[] };
	return labels ?? [];
}

/** Deletes a label. Full access is required; it comes off every conversation. */
export async function deleteLabel(labelId: string): Promise<void> {
	const response = await authFetch(`/api/folders?id=${encodeURIComponent(labelId)}`, { method: "DELETE" });
	if (!response.ok) throw new Error(await readError(response, "Unable to delete the label"));
	invalidateFolderCache();
	window.dispatchEvent(new Event("mailflare:folders-changed"));
	window.dispatchEvent(new Event("mailflare:messages-changed"));
}

/** The labels on a conversation, reloaded when one is applied, removed or deleted. */
export function useConversationLabels(messageId: string, enabled: boolean) {
	const [labels, setLabels] = useState<LabelChip[]>([]);
	useEffect(() => {
		if (!enabled) return;
		let cancelled = false;
		const load = () => {
			getConversationLabels(messageId)
				.then((next) => {
					if (!cancelled) setLabels(next);
				})
				.catch(() => {});
		};
		load();
		window.addEventListener("mailflare:messages-changed", load);
		window.addEventListener("mailflare:folders-changed", load);
		return () => {
			cancelled = true;
			window.removeEventListener("mailflare:messages-changed", load);
			window.removeEventListener("mailflare:folders-changed", load);
		};
	}, [messageId, enabled]);
	return { labels, setLabels };
}
