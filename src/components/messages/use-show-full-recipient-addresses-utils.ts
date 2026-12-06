import { AUTH_SESSION_CHANGED_EVENT, authFetch } from "@/lib/auth/client";
import { fetchCurrentUser } from "@/hooks/use-current-user";

let enabled: boolean | undefined;
let pending: Promise<boolean> | undefined;
let generation = 0;
const listeners = new Set<() => void>();

export function peekRecipientAddressPreference() {
	return enabled;
}

export function subscribeRecipientAddressPreference(listener: () => void) {
	listeners.add(listener);
	return () => { listeners.delete(listener); };
}

function publish(value: boolean | undefined) {
	enabled = value;
	for (const listener of listeners) listener();
}

if (typeof window !== "undefined") {
	window.addEventListener(AUTH_SESSION_CHANGED_EVENT, () => {
		generation += 1;
		pending = undefined;
		publish(undefined);
	});
}

type RecipientAddressSettingsResponse = {
	enabled?: boolean;
	error?: string;
};

async function readEnabled(response: Response, fallback: string): Promise<boolean> {
	const data = (await response.json()) as RecipientAddressSettingsResponse;
	if (!response.ok || typeof data.enabled !== "boolean") {
		throw new Error(typeof data.error === "string" ? data.error : fallback);
	}
	return data.enabled;
}

export function loadShowFullRecipientAddresses(): Promise<boolean> {
	if (enabled !== undefined) return Promise.resolve(enabled);
	if (pending) return pending;
	const version = generation;
	const request = fetchCurrentUser().then(async (user) => {
		if (generation !== version) throw new Error("Recipient address settings changed");
		const value = user?.showFullRecipientAddresses
			?? await readEnabled(await authFetch("/api/settings/recipient-addresses"), "Failed to load recipient address settings");
		if (generation !== version) throw new Error("Recipient address settings changed");
		publish(value);
		return value;
	}).finally(() => {
		if (pending === request) pending = undefined;
	});
	pending = request;
	return request;
}

export async function updateShowFullRecipientAddresses(enabled: boolean): Promise<boolean> {
	const version = ++generation;
	pending = undefined;
	const response = await authFetch("/api/settings/recipient-addresses", {
		method: "PATCH",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ enabled }),
	});
	const value = await readEnabled(response, "Failed to update recipient address settings");
	if (generation === version) publish(value);
	return value;
}
