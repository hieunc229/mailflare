"use client";

import { useEffect, useState } from "react";
import type { MessageAuthenticationResponse } from "@mailflare/plugin-sdk/host/lib/email/authentication-types";
import { AUTH_SESSION_CHANGED_EVENT } from "@mailflare/plugin-sdk/host/lib/auth/client";
import { fetchMessageAuthentication } from "./message-details-utils";

/** Stored results are immutable, so cache them across the reader. */
const resolved = new Map<string, MessageAuthenticationResponse>();
const pending = new Map<string, Promise<MessageAuthenticationResponse>>();
const queue: Array<() => void> = [];
const MAX_CONCURRENT_REQUESTS = 4;
let activeRequests = 0;
let generation = 0;

if (typeof window !== "undefined") window.addEventListener(AUTH_SESSION_CHANGED_EVENT, () => {
	generation += 1;
	resolved.clear();
	pending.clear();
});

function schedule<T>(task: () => Promise<T>): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const run = () => {
			activeRequests += 1;
			task()
				.then(resolve, reject)
				.finally(() => {
					activeRequests -= 1;
					queue.shift()?.();
				});
		};
		if (activeRequests < MAX_CONCURRENT_REQUESTS) run();
		else queue.push(run);
	});
}

function loadMessageAuthentication(messageId: string): Promise<MessageAuthenticationResponse> {
	const cached = resolved.get(messageId);
	if (cached) return Promise.resolve(cached);
	const inFlight = pending.get(messageId);
	if (inFlight) return inFlight;

	const version = generation;
	const request = schedule(() => {
		if (version !== generation) return Promise.reject(new Error("Message authentication request expired"));
		return fetchMessageAuthentication(messageId);
	})
		.then((result) => {
			if (version !== generation) throw new Error("Message authentication request expired");
			resolved.set(messageId, result);
			return result;
		})
		.finally(() => {
			if (pending.get(messageId) === request) pending.delete(messageId);
		});
	pending.set(messageId, request);
	return request;
}

type AuthenticationState = {
	messageId: string;
	authentication: MessageAuthenticationResponse | null;
	failed: boolean;
};

export type MessageAuthenticationState = {
	authentication: MessageAuthenticationResponse | null;
	failed: boolean;
	loading: boolean;
};

/** Loads authentication once per message, with at most four concurrent requests. */
export function useMessageAuthentication(
	messageId: string | null | undefined,
	direction: string | null | undefined,
	enabled = true,
): MessageAuthenticationState {
	const [state, setState] = useState<AuthenticationState | null>(null);
	const inbound = !!messageId && direction === "inbound";

	useEffect(() => {
		if (!messageId || !inbound || !enabled) return;
		let cancelled = false;
		loadMessageAuthentication(messageId)
			.then((authentication) => {
				if (!cancelled) setState({ messageId, authentication, failed: false });
			})
			.catch(() => {
				if (!cancelled) setState({ messageId, authentication: null, failed: true });
			});
		return () => {
			cancelled = true;
		};
	}, [messageId, inbound, enabled]);

	const current = state?.messageId === messageId ? state : null;
	const authentication = current?.authentication ?? (messageId ? resolved.get(messageId) ?? null : null);
	const failed = current?.failed ?? false;
	return {
		authentication,
		failed,
		loading: inbound && !authentication && !failed,
	};
}
